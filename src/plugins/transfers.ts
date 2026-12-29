import { reactive, watch } from 'vue'
import type { Context } from '../core/context'
import { newMsgId } from './api'
import { adaptiveSlots, INDEX_PAGE_SIZE, normalizeSplitSettings, parseSplitText, parsePartName, partName, partSize, serializeSplitManifest, splitPartFromMessage, splitDefaults, type SplitManifest, type SplitSettings } from '../core/split-files'
import { MD3_PROTOCOL, md3FileName, md3MessageFile, validateMd3Manifest } from '../core/md3-split-files'
import type { TransferJob, TransferPart } from '../../transfer-store'

export function createTransferService(ctx: any) {
  const state = reactive({ jobs: [] as TransferJob[], settings: { ...splitDefaults }, available: false, error: '', details: '', discovering: false })
  const live = reactive<Record<string, { loaded: number; speed: number; time: number; prior: number }>>({})
  const controllers = new Map<string, AbortController>()
  const metadataBusy = new Set<string>(), active = new Set<string>()
  const seen = new Set<string>(), ingesting = new Set<string>()
  const md3Imports = new Map<string, Promise<TransferJob>>()
  const allowedRun=new Set<string>();let refreshAt=0,refreshing=false
  const clientId=newMsgId(), claims=new Map<string,{epoch:number,time:number}>(), claiming=new Set<string>()
  let proof=''
  let disposed = false, account = '', generation = 0, round = 0, healthy = {upload:3,download:6}
  let timer: ReturnType<typeof setTimeout>, runningPump = false
  const accountId = () => String(ctx.auth.state.user?.id || '')
  const assertAccount = (a: string, g: number) => { if (disposed || a !== accountId() || a !== account || g !== generation) throw new Error('账号已切换，传输已暂停') }
  function headers() { return { token: ctx.api.token || '', 'x-yh-account': account, 'x-yh-transfer-client':clientId, ...(proof?{'x-yh-transfer-proof':proof}:{}) } }
  async function request(path = '', body?: any, signal?: AbortSignal, method?: string) {
    const a = account, g = generation
    const r = await fetch('/transfers' + path, { method: method || (body === undefined ? 'GET' : 'POST'), headers: { ...headers(), 'content-type': 'application/json' }, ...(body !== undefined ? {body:JSON.stringify(body)} : {}), signal })
    if (path === '/read-drop' && r.ok) {
      const blob = await r.blob(); assertAccount(a,g); return blob
    }
    const data = await r.json(); assertAccount(a,g)
    if (!r.ok || data.error) throw new Error(data.error || '传输服务不可用')
    return data
  }
  function adopt(job: TransferJob) {
    const old = state.jobs.find(j => j.key === job.key)
    if (old) { if (old.updated <= job.updated) Object.assign(old, job); return old }
    state.jobs.push(job); return state.jobs[state.jobs.length-1]
  }
  async function checkpoint(j: TransferJob, body: any, signal?: AbortSignal) { return adopt(await request('/'+j.key+'/checkpoint',{...body,epoch:claims.get(j.key)?.epoch},signal)) }
  async function load() {
    const a = accountId()
    if (!a || disposed) return
    const g = generation; account = a
    try {
      const invoke=(globalThis as any).window?.__TAURI__?.core?.invoke
      if(invoke) { const signed=await invoke('transfer_session_proof',{account:a});assertAccount(a,g);proof=signed }
      const [jobs, settings] = await Promise.all([request(), request('/settings')]); assertAccount(a,g)
      state.jobs = jobs
      for(const j of state.jobs.filter(j=>['ready','running','staging','merging','verifying'].includes(j.status))){
        if(j.direction==='upload'||j.status!=='ready') adopt(await request('/'+j.key+'/recover',{}))
      }
      Object.assign(state.settings, normalizeSplitSettings(settings)); state.available = true; state.error = ''
      if (!state.settings.resume) for (const j of state.jobs.filter(j=>j.direction==='download' && j.status!=='complete' && j.status!=='canceled')) await request('/'+j.key+'/restart-download',{})
      // Restarted tasks stay paused until the user explicitly continues them.
    } catch (e:any) { state.available = false; state.error = e.message }
  }
  function abortAll() {
    for(const j of state.jobs) if(claims.has(j.key))void fetch('/transfers/'+j.key+'/release',{method:'POST',headers:headers()}).catch(()=>{})
    claims.clear();claiming.clear();allowedRun.clear()
    generation++; for (const c of controllers.values()) c.abort(); controllers.clear(); active.clear(); metadataBusy.clear(); seen.clear(); ingesting.clear(); md3Imports.clear()
    proof='';state.jobs = []; state.available = false; account = ''; for (const key of Object.keys(live)) delete live[key]
  }
  const unwatch = watch(() => ctx.auth.state.user?.id, () => { abortAll(); if (accountId()) void load() }, {immediate:true})
  function updateProgress(key: string, n: number) {
    const now = performance.now(), l = live[key] ||= {loaded:0,speed:0,time:now,prior:0}
    if (now - l.time >= 400) { l.speed = Math.max(0,(n-l.prior)*1000/(now-l.time)); l.time=now; l.prior=n }
    l.loaded=n
  }
  async function create(file: File, channel: any, onProgress?: (loaded:number,total:number)=>void) {
    if (!state.available) await load()
    if (!state.settings.enabled) throw new Error('文件超过 40 MiB，请在“文件与下载”中开启自动分块')
    if (!state.available) throw new Error(state.error || '桌面传输服务不可用')
    const a=account,g=generation
    const j = adopt(await request('/create',{direction:'upload',wire:'md3',chatId:channel.id,chatType:channel.type,name:file.name,size:file.size,mime:file.type||'application/octet-stream',chunkMiB:state.settings.chunkMiB}))
    const c = new AbortController(); controllers.set(j.key+':stage',c)
    try {
      const dropTicket = (file as any).yhDropTicket
      if (dropTicket) adopt(await request('/'+j.key+'/stage-path',{ticket:dropTicket},c.signal))
      else {
        const result = await new Promise<TransferJob>((resolve,reject)=>{
          const xhr = new XMLHttpRequest(); xhr.open('PUT','/transfers/'+j.key+'/source'); for(const [key,value] of Object.entries(headers())) xhr.setRequestHeader(key,value)
          const abort=()=>xhr.abort(); c.signal.addEventListener('abort',abort,{once:true}); xhr.onloadend=()=>c.signal.removeEventListener('abort',abort)
          xhr.upload.onprogress=e=>{ if(e.lengthComputable)onProgress?.(e.loaded,e.total) }
          xhr.onerror=()=>reject(new Error('本地文件暂存失败')); xhr.onabort=()=>reject(new Error('暂存已暂停，请重新选择文件'))
          xhr.onload=()=>{ try{const d=JSON.parse(xhr.responseText);xhr.status===200&&!d.error?resolve(d):reject(new Error(d.error||'暂存失败'))}catch{reject(new Error('暂存响应异常'))} }
          if(c.signal.aborted) reject(new Error('暂存已暂停')); else xhr.send(file)
        }); assertAccount(a,g); adopt(result)
      }
      await checkpoint(j,{status:'running'},c.signal);allowedRun.add(j.key)
      return j
    } catch(e:any) { if (a===account && g===generation) {j.status='failed';j.error=e.message} throw e }
    finally {controllers.delete(j.key+':stage')}
  }
  async function pause(j: TransferJob, cancel=false) {
    for(const [key,c] of controllers) if(key.startsWith(j.key+':'))c.abort()
    j.status=cancel?'canceled':'paused'
    adopt(await request('/'+j.key+(cancel?'/cancel':'/pause'),{}))
  }
  async function resume(j: TransferJob) {
    if(j.direction==='upload'&&!j.sourceReady)throw new Error('暂存未完成，请取消该任务并重新选择原文件')
    if(j.direction==='download'&&j.manifest?.format!=='md3'&&j.parts.length<j.manifest!.count)await discover(j)
    claims.delete(j.key);allowedRun.add(j.key);await request('/'+j.key+'/checkpoint',{status:'running',error:''}).then(adopt)
  }
  async function send(j: TransferJob, type:number, content:any, messageId:string, signal:AbortSignal) {
    // Stable IDs are persisted BEFORE sending. On resume query the exact ID before replay.
    const a=account,g=generation
    let exists=false
    if(j.attemptedIds?.includes(messageId)){
      const around=await ctx.api.messagesAround(j.chatId,j.chatType,messageId,10,0,{signal,timeout:10000})
      assertAccount(a,g);signal.throwIfAborted();exists=around.some((m:any)=>m.id===messageId)
    }else await checkpoint(j,{attemptedId:messageId},signal)
    if (!exists) await ctx.api.send(j.chatId,j.chatType,type,content,{msgId:messageId,signal})
    assertAccount(a,g); signal.throwIfAborted()
  }
  async function metadata(j: TransferJob, finishing=false) {
    if(metadataBusy.has(j.key))return
    metadataBusy.add(j.key)
    const c=new AbortController(); controllers.set(j.key+':metadata',c)
    const uploadSlot=j.wire==='md3'&&!j.headerSent&&!j.manifestUpload ? j.key+':manifest-upload' : ''
    if(uploadSlot)active.add(uploadSlot)
    try {
      if(!j.headerSent) {
        if(j.wire==='md3') {
          const name=md3FileName(j.name)
          if(!j.manifestUpload) {
            const manifest=validateMd3Manifest({protocol:MD3_PROTOCOL,version:1,name:j.name,size:j.size,
              chunkSize:j.chunkSize,count:j.manifest!.count,mime:j.mime,createdAt:j.createdAt,parts:j.parts})
            const file=new File([JSON.stringify(manifest)],name,{type:'application/json'})
            const result=await ctx.api.uploadFile(file,'file',undefined,{signal:c.signal})
            await checkpoint(j,{manifestUpload:{key:result.key,size:file.size}},c.signal)
          }
          const upload=j.manifestUpload!
          await send(j,4,{file_url:upload.key,file_name:name,file_size:upload.size},j.headerId,c.signal)
        } else {
          await send(j,1,{text:serializeSplitManifest(j.manifest as SplitManifest)},j.headerId,c.signal)
        }
        await checkpoint(j,{headerSent:true},c.signal)
      }
      if(finishing) await checkpoint(j,{status:'complete',error:''},c.signal)
    }catch(e:any){if(!c.signal.aborted)await fail(j,e)}
    finally{if(uploadSlot)active.delete(uploadSlot);metadataBusy.delete(j.key);controllers.delete(j.key+':metadata')}
  }
  async function fail(j: TransferJob, e:any) {
    allowedRun.delete(j.key);for(const [key,c]of controllers)if(key.startsWith(j.key+':'))c.abort()
    j.status='failed';j.error=e.message||String(e)
    try{await checkpoint(j,{status:'failed',error:j.error})}catch{}
  }
  async function piece(j: TransferJob, p: TransferPart) {
    const key=j.key+':'+p.index, c=new AbortController(), direction=j.direction
    active.add(key);controllers.set(key,c); const started=performance.now()
    try {
      for(let attempt=0;attempt<4;attempt++) {
        try {
          if(direction==='upload') {
            if(!p.key) {
              const response=await fetch('/transfers/'+j.key+'/source/'+p.index,{headers:headers(),signal:c.signal});if(!response.ok)throw new Error('读取分块失败')
              const blob=await response.blob();c.signal.throwIfAborted()
              // Max 64 MiB aggregate source buffers; backend never loads the original file whole.
              const name=partName(j.manifest!,p.index,p.sha256),file=new File([blob],name,{type:'application/octet-stream'})
              const result=await ctx.api.uploadFile(file,'file',(n:number)=>updateProgress(key,n),{signal:c.signal})
              await checkpoint(j,{index:p.index,key:result.key,hash:result.hash},c.signal);p=j.parts.find(x=>x.index===p.index)!
            }
            if(j.wire!=='md3'&&!p.sent){await send(j,4,{file_url:p.key,file_name:partName(j.manifest!,p.index,p.sha256),file_size:p.size},p.messageId!,c.signal);await checkpoint(j,{index:p.index,sent:true},c.signal)}
          } else {
            const response=await fetch('/transfers/'+j.key+'/download/'+p.index,{method:'POST',headers:{...headers(),'x-yh-transfer-epoch':String(claims.get(j.key)?.epoch||0)},signal:c.signal})
            if(!response.ok)throw new Error((await response.json()).error||'下载失败')
            const reader=response.body!.getReader(),decoder=new TextDecoder();let buffered='',done=false
            for(;;){const part=await reader.read();if(part.done)break;buffered+=decoder.decode(part.value,{stream:true});let n
              while((n=buffered.indexOf('\n'))>=0){const row=JSON.parse(buffered.slice(0,n));buffered=buffered.slice(n+1);if(row.error)throw new Error(row.error);if(row.loaded!=null)updateProgress(key,row.loaded);if(row.done){adopt(row.job);done=true}}
            }
            if(!done)throw new Error('下载连接中断，已保留断点')
          }
          healthy[direction]++; break
        } catch(e:any) {
          healthy[direction]=0;c.signal.throwIfAborted()
          if(attempt===3)throw e
          // Message failures are recovered with the same persisted ID, never a fresh message.
          await new Promise<void>((resolve,reject)=>{const abort=()=>{clearTimeout(t);reject(new Error('传输已暂停'))};const t=setTimeout(()=>{c.signal.removeEventListener('abort',abort);resolve()},Math.min(8000,500*2**attempt)+Math.random()*300);c.signal.addEventListener('abort',abort,{once:true})})
        }
      }
      // Per-lane pacing enforces a shared approximate transfer bandwidth budget.
      const cap=state.settings.bandwidthMiB*1024*1024
      if(cap){const lanes=direction==='upload'?state.settings.uploadConcurrency:state.settings.downloadConcurrency;const wait=p.size*lanes*1000/cap-(performance.now()-started);if(wait>0)await new Promise<void>(r=>{const t=setTimeout(r,Math.min(wait,2147483647));c.signal.addEventListener('abort',()=>{clearTimeout(t);r()},{once:true})})}
    }catch(e:any){if(!c.signal.aborted)await fail(j,e)}
    finally{active.delete(key);controllers.delete(key);delete live[key]}
  }
  async function merge(j: TransferJob) {
    if(metadataBusy.has(j.key))return
    metadataBusy.add(j.key);const c=new AbortController();controllers.set(j.key+':merge',c);j.status='merging'
    try{adopt(await request('/'+j.key+'/assemble',{verify:state.settings.verify},c.signal))}
    catch(e:any){if(!c.signal.aborted)await fail(j,e)}finally{metadataBusy.delete(j.key);controllers.delete(j.key+':merge')}
  }
  function pieceComplete(job: TransferJob, part: TransferPart) {
    return job.direction==='download' ? part.downloaded : job.wire==='md3' ? part.uploaded : part.sent
  }
  async function pump() {
    if(disposed||runningPump||!state.available||!account)return
    runningPump=true
    try {
      for(const [key,claim] of claims) if(performance.now()-claim.time>1500&&!claiming.has(key)) {
        claiming.add(key)
        void request('/'+key+'/claim',{}).then(result=>{
          const job=adopt(result.job)
          if(!result.owned||claim.epoch!==(job.leaseEpoch||0)||['paused','canceled','failed'].includes(job.status)){
            for(const [operation,c]of controllers)if(operation.startsWith(key+':'))c.abort()
            claims.delete(key)
          }else claim.time=performance.now()
        }).catch(()=>{for(const [operation,c]of controllers)if(operation.startsWith(key+':'))c.abort();claims.delete(key)}).finally(()=>claiming.delete(key))
      }
      if(performance.now()-refreshAt>2000&&!refreshing){refreshAt=performance.now();refreshing=true;void request().then(jobs=>{for(const job of jobs)adopt(job);const keys=new Set(jobs.map(j=>j.key));state.jobs=state.jobs.filter(j=>keys.has(j.key))}).catch(()=>{}).finally(()=>refreshing=false)}
      const runnable=state.jobs.filter(j=>allowedRun.has(j.key)&&['ready','running'].includes(j.status)&&j.manifest)
      // Rotate the start each tick so multiple files share the same global direction budgets.
      const rotate=runnable.length?round++%runnable.length:0
      const engaged=new Set([...active].map(k=>k.split(':')[0]).concat([...metadataBusy]))
      const rotated=[...runnable.slice(rotate),...runnable.slice(0,rotate)]
      const jobs=[...rotated.filter(j=>engaged.has(j.key)),...rotated.filter(j=>!engaged.has(j.key))].slice(0,Math.max(engaged.size,state.settings.maxTasks))
      for(const j of jobs) if(!claims.has(j.key)&&!claiming.has(j.key)) {
        claiming.add(j.key)
        void request('/'+j.key+'/claim',{}).then(result=>{adopt(result.job);if(result.owned)claims.set(j.key,{epoch:result.job.leaseEpoch||0,time:performance.now()})}).catch(()=>{}).finally(()=>claiming.delete(j.key))
      }
      let freeUploadSlots=0
      for(const direction of ['upload','download'] as const){
        const maxChunk=Math.max(state.settings.chunkMiB,...jobs.filter(j=>j.direction===direction).map(j=>j.chunkSize/1024/1024))
        const settings={...state.settings,chunkMiB:maxChunk}
        let slots=adaptiveSlots(settings,direction,healthy[direction],(navigator as any).deviceMemory||4)-[...active].filter(k=>state.jobs.find(j=>k.startsWith(j.key+':'))?.direction===direction).length
        let allocated=true
        while(slots>0&&allocated){allocated=false;for(const j of jobs.filter(j=>j.direction===direction)){
          if(metadataBusy.has(j.key)||!claims.has(j.key))continue
          if(direction==='upload'&&j.wire!=='md3'&&!j.headerSent){void metadata(j);continue}
          const p=j.parts.find(p=>!pieceComplete(j,p)&&!active.has(j.key+':'+p.index))
          if(p){void piece(j,p);slots--;allocated=true;if(slots<=0)break}
        }}
        if(direction==='upload')freeUploadSlots=slots
      }
      for(const j of jobs){
        if(!claims.has(j.key)||metadataBusy.has(j.key)||[...active].some(k=>k.startsWith(j.key+':')))continue
        if(j.parts.length!==j.manifest!.count||!j.parts.every(p=>pieceComplete(j,p)))continue
        if(j.direction==='download'){void merge(j);continue}
        if(j.wire==='md3'&&!j.headerSent&&!j.manifestUpload){
          if(freeUploadSlots<=0)continue
          freeUploadSlots--
        }
        void metadata(j,true)
      }
    } finally{runningPump=false}
  }
  function schedule(){if(disposed)return;void pump();timer=setTimeout(schedule,200)}schedule()
  function manifestOfMessage(m:any){return parseSplitText(m.content?.text || (m.elements?.length===1&&m.elements[0].type==='text'?m.elements[0].attrs?.content:''))}
  function identity(chatId:string,chatType:number,sender:string,id:string){return `${chatType}:${chatId}:${sender}:${id}`}
  function matching(m:SplitManifest,sender:string,chatId:string,chatType:number){const jobs=state.jobs.filter(j=>j.manifest?.id===m.id&&j.sender===sender&&j.chatId===chatId&&j.chatType===chatType);return jobs.find(j=>j.direction==='download')||jobs[0]}
  function md3Job(message: any, channel: any, direction: TransferJob['direction']) {
    return state.jobs.find(j=>j.direction===direction&&j.manifest?.format==='md3'&&j.sender===String(message.senderId)&&
      j.chatId===String(channel?.id)&&j.chatType===Number(channel?.type)&&(direction==='download'?j.anchor:j.headerId)===message.id)
  }
  async function openMd3(message: any, restart = false, channel = message.splitChannel || ctx.chat.state.current) {
    const file=md3MessageFile(message)
    if(!file||!channel||!message.senderId||!message.id)throw new Error('无法读取分块文件消息，请重新加载聊天记录')
    if(!state.available)throw new Error(state.error||'桌面传输服务不可用')
    const key='md3:'+generation+':'+JSON.stringify([channel.type,channel.id,message.senderId,message.id])
    const pending=md3Imports.get(key)
    if(pending)return pending
    const c=new AbortController()
    controllers.set(key,c)
    const open=async()=>{
      const job=md3Job(message,channel,'download')||adopt(await request('/import-md3',{
        anchor:message.id,resource:file.key,chatId:channel.id,chatType:channel.type,sender:String(message.senderId),
      },c.signal))
      if(restart&&['complete','canceled'].includes(job.status))adopt(await request('/'+job.key+'/restart-download',{},c.signal))
      if(['ready','paused','failed'].includes(job.status))await resume(job)
      return job
    }
    const task=open().finally(()=>{md3Imports.delete(key);controllers.delete(key)})
    md3Imports.set(key,task)
    return task
  }
  async function ingestMessage(message:any,channel:any) {
    if(!channel||!message.senderId||message.recalled)return
    if(md3MessageFile(message)){
      if(state.settings.autoDownload&&String(message.senderId)!==account&&!md3Job(message,channel,'download')){
        const key='md3-auto:'+JSON.stringify([channel.type,channel.id,message.senderId,message.id])
        if(!seen.has(key)){
          seen.add(key)
          if(seen.size>20000)seen.delete(seen.values().next().value!)
          await openMd3(message,false,channel).catch(()=>{/* The manual download action can retry. */})
        }
      }
      return
    }
    const parsed=manifestOfMessage(message), file=message.elements?.find((e:any)=>e.type==='file')
    const named=parsed?null:parsePartName(message.content?.file_name||file?.attrs?.name)
    if(!parsed&&!named)return
    const manifest=parsed?.manifest||matching({id:named!.id} as SplitManifest,String(message.senderId),String(channel.id),Number(channel.type))?.manifest
    if(!manifest||manifest.format==='md3')return // Unmatched files remain ordinary file messages until a header is loaded.
    const part=parsed?null:splitPartFromMessage(message,manifest)
    if(!parsed&&!part)return
    const a=account,g=generation,cacheKey=identity(channel.id,channel.type,message.senderId,manifest.id)+':'+message.id
    if(seen.has(cacheKey)||ingesting.has(cacheKey))return
    ingesting.add(cacheKey)
    try{
      let j=matching(manifest,String(message.senderId),String(channel.id),Number(channel.type))
      if(!j){j=adopt(await request('/create',{direction:'download',manifest,chatId:channel.id,chatType:channel.type,sender:String(message.senderId),anchor:message.id}))}
      assertAccount(a,g)
      if(JSON.stringify(j.manifest)!==JSON.stringify(manifest))throw new Error('同一传输清单冲突')
      const parts=part?[part]:parsed?.envelope.event==='index'?parsed.envelope.parts:undefined
      if(parts&&j.direction==='download')adopt(await request('/'+j.key+'/ingest',{parts}))
      seen.add(cacheKey);if(seen.size>20000)seen.delete(seen.values().next().value!)
      // Auto-download starts only when all file messages have arrived.
      if(state.settings.autoDownload&&j.direction==='download'&&j.status==='ready'&&j.parts.length===manifest.count)await resume(j)
    }catch(e:any){if(account===a&&generation===g)state.error=e.message}finally{ingesting.delete(cacheKey)}
  }
  async function ingestMessages(messages:any[],channel:any) {
    // Process headers first even when the API returns newest-first or pieces finish out of order.
    const a=account,g=generation
    for(const message of messages)if(manifestOfMessage(message)){assertAccount(a,g);await ingestMessage(message,channel)}
    for(const message of messages)if(!manifestOfMessage(message)){assertAccount(a,g);await ingestMessage(message,channel)}
  }
  let ingestQueue=Promise.resolve()
  const stopMessages=watch(()=>[state.available,ctx.chat.state.current,ctx.chat.state.messages.map((m:any)=>m.id+':'+(m.edited||''))],()=>{
    if(!state.available)return
    const channel=ctx.chat.state.current,messages=[...(ctx.chat.state.messages||[])],a=account,g=generation
    ingestQueue=ingestQueue.then(()=>{assertAccount(a,g);return ingestMessages(messages,channel)}).catch(()=>{})
  },{deep:true})
  async function ensureDownload(manifest:SplitManifest,message:any,source?:TransferJob){
    if(!message?.senderId)throw new Error('文件缺少发送者信息，请重新加载聊天记录')
    const chatId=message.chatId||ctx.chat.state.current?.id,chatType=message.chatType||ctx.chat.state.current?.type
    const j=adopt(await request('/create',{direction:'download',manifest,chatId,chatType,sender:String(message.senderId),anchor:message.id}))
    if(j.status==='complete'||j.status==='canceled')adopt(await request('/'+j.key+'/restart-download',{}))
    // A cleared local cache must not make history metadata permanently invisible to the scanner.
    seen.clear()
    if(source?.direction==='upload')for(let n=0;n<source.parts.length;n+=INDEX_PAGE_SIZE){
      const parts=source.parts.slice(n,n+INDEX_PAGE_SIZE).map(({index,size,sha256,key,messageId})=>({index,size,sha256,key,messageId}))
      adopt(await request('/'+j.key+'/ingest',{parts}))
    }
    await resume(j);return j
  }
  async function downloadCopy(j:TransferJob){
    if(j.manifest?.format==='md3'){
      if(j.direction==='download'){
        adopt(await request('/'+j.key+'/restart-download',{}))
        await resume(j)
        return j
      }
      return openMd3({id:j.headerId,senderId:j.sender,content:{file_name:md3FileName(j.name),file_url:j.manifestUpload?.key}},true,{id:j.chatId,type:j.chatType})
    }
    return ensureDownload(j.manifest as SplitManifest,{senderId:j.sender,chatId:j.chatId,chatType:j.chatType,id:j.direction==='upload'?j.headerId:j.anchor},j.direction==='upload'?j:undefined)
  }
  async function discover(j:TransferJob){
    if(state.discovering)return
    state.discovering=true
    const c=new AbortController();controllers.set(j.key+':discover',c)
    try{
      let list=await ctx.api.messagesAround(j.chatId,j.chatType,j.anchor||j.headerId,100,0,{signal:c.signal})
      const channel={id:j.chatId,type:j.chatType}
      await ingestMessages(list,channel)
      // Start from the newest messages too: the manifest can precede a multi-hour upload.
      list=await ctx.api.messages(j.chatId,j.chatType,100,{signal:c.signal})
      const visited=new Set<string>();let pages=0
      while(list.length&&j.parts.length<j.manifest!.count&&pages++<1000){
        await ingestMessages(list,channel)
        const first=list[0]?.id;if(!first||visited.has(first))break;visited.add(first)
        list=await ctx.api.messagesBefore(j.chatId,j.chatType,first,100,{signal:c.signal})
      }
      if(j.parts.length<j.manifest!.count)throw new Error(`分块尚未收齐（${j.parts.length}/${j.manifest!.count}），请等待发送方完成或重试查找`)
    }finally{state.discovering=false;controllers.delete(j.key+':discover')}
  }
  function isAuxiliary(message:any,channel:any){
    const parsed=manifestOfMessage(message)
    if(parsed)return parsed.envelope.event!=='manifest'
    const file=message.elements?.find((e:any)=>e.type==='file'),part=parsePartName(message.content?.file_name||file?.attrs?.name)
    if(!part||!channel)return false
    const known=state.jobs.find(j=>j.manifest?.id===part.id&&j.sender===message.senderId&&j.chatId===String(channel.id)&&j.chatType===Number(channel.type))?.manifest
      || (ctx.chat.state.current?.id===channel.id?ctx.chat.state.messages.map((m:any)=>m.senderId===message.senderId?manifestOfMessage(m)?.manifest:null).find((m:any)=>m?.id===part.id):null)
    return !!known&&part.index>=0&&part.index<known.count&&Number(message.content?.file_size||file?.attrs?.size)===partSize(known,part.index)
  }
  function aggregate(messages:any[],channel:any){
    if(!channel)return messages
    const groups=new Map<string,{manifest:SplitManifest,msg:any}>(),hidden=new Set<string>()
    for(const m of messages){if(m.recalled)continue;const parsed=manifestOfMessage(m);if(!parsed)continue
      const key=identity(channel.id,channel.type,m.senderId,parsed.manifest.id),old=groups.get(key)
      if(old){if(JSON.stringify(old.manifest)===JSON.stringify(parsed.manifest))hidden.add(m.id)}else groups.set(key,{manifest:parsed.manifest,msg:m})
    }
    for(const m of messages){if(m.recalled)continue;const content=m.content||{},f=m.elements?.find((e:any)=>e.type==='file'),parsed=parsePartName(content.file_name||f?.attrs?.name)
      if(!parsed)continue
      const groupKey=identity(channel.id,channel.type,m.senderId,parsed.id),group=groups.get(groupKey),job=state.jobs.find(j=>j.manifest?.id===parsed.id&&j.sender===m.senderId&&j.chatId===channel.id&&j.chatType===channel.type)
      const manifest=group?.manifest||job?.manifest
      if(manifest?.format==='md3')continue
      if(manifest&&parsed.index>=0&&parsed.index<manifest.count&&Number(content.file_size||f?.attrs?.size)===partSize(manifest,parsed.index)){
        if(group)hidden.add(m.id)
        else{groups.set(groupKey,{manifest,msg:m})}
      }
    }
    const cards=new Map([...groups.values()].map(g=>[g.msg.id,g]))
    return messages.filter(m=>!hidden.has(m.id)).map(m=>{
      const file=md3MessageFile(m)
      if(file){
        const job=md3Job(m,channel,'download')||md3Job(m,channel,'upload')
        return {...m,splitFile:file,splitChannel:{id:channel.id,type:channel.type},splitManifest:job?.manifest,splitJob:job}
      }
      const g=cards.get(m.id)
      return g?{...m,splitManifest:g.manifest,splitJob:matching(g.manifest,String(m.senderId),String(channel.id),Number(channel.type))}:m
    })
  }
  function metrics(j:TransferJob){
    let loaded=0,speed=0
    for(const p of j.parts){
      if(pieceComplete(j,p)){loaded+=p.size;continue}
      const value=live[j.key+':'+p.index]
      if(value){loaded+=Math.min(p.size,value.loaded);speed+=value.speed}
    }
    loaded=Math.min(j.size,loaded)
    return{loaded,speed,progress:j.size?loaded/j.size:0,eta:speed?Math.ceil((j.size-loaded)/speed):0,active:[...active].filter(k=>k.startsWith(j.key+':')).length}
  }
  async function saveSettings(value:SplitSettings){Object.assign(state.settings,normalizeSplitSettings(value));Object.assign(state.settings,await request('/settings',state.settings,undefined,'PUT'))}
  async function clear(j:TransferJob){await request('/'+j.key+'/clear',{});state.jobs=state.jobs.filter(x=>x.key!==j.key)}
  return {state,live,create,pause,resume,discover,aggregate,ingestMessage,metrics,request,load,saveSettings,clear,isAuxiliary,ensureDownload,openMd3,downloadCopy,
    open:(j:TransferJob,direct=false)=>request('/'+j.key+(direct?'/open-file':'/open'),{}),
    dispose(){disposed=true;clearTimeout(timer);unwatch();stopMessages();abortAll()} }
}
export const transfersPlugin={name:'transfers',inject:['api','auth','chat','ui'],provide:['transfers'],apply(ctx:Context){const service=createTransferService(ctx);ctx.set('transfers',service);ctx.effect(()=>()=>service.dispose())}}
