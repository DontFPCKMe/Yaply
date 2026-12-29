import { issue } from '../drop-grants.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, rm, writeFile, readFile, stat, mkdir, open, readdir } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash, createHmac } from 'node:crypto'
import { Readable } from 'node:stream'
import { createServer } from 'node:http'
import { reactive } from 'vue'
import { TransferStore, resourceTarget, cloudFile } from '../transfer-store.ts'
import { handleTransfers } from '../transfer-http.ts'
import { createTransferService } from '../src/plugins/transfers.ts'
import { MiB, parseSplitText, validateManifest, partName, splitDefaults, adaptiveSlots, serializeSplitManifest, splitPartFromMessage, normalizeSplitSettings } from '../src/core/split-files.ts'
import { MD3_PROTOCOL, md3ResourceTarget, validateMd3Manifest } from '../src/core/md3-split-files.ts'
const id='a'.repeat(32),hash=(x:any,alg='sha256')=>createHash(alg).update(x).digest('hex')
const sample=Buffer.alloc(3*MiB+37,79)
const manifest=validateManifest({type:'split_files',protocol:'yh-laoda',version:1,event:'manifest',id,name:'测试 archive.zip',size:sample.length,mime:'application/zip',chunkSize:MiB,count:4,sha256:hash(sample),md5:hash(sample,'md5')})
const wait=async(fn:()=>boolean,label:string,ms=20000)=>{const end=Date.now()+ms;while(!fn()){if(Date.now()>end)throw new Error('timeout '+label);await new Promise(r=>setTimeout(r,30))}}
const directory=await mkdtemp(join(tmpdir(),'yh-split-'))
function indexOf(i:number){const bytes=sample.subarray(i*MiB,(i+1)*MiB);return {index:i,size:bytes.length,sha256:hash(bytes),key:`part-${i}.bin`,messageId:String(i).repeat(32)}}
function qiniuETag(bytes: Buffer) {
  const pieces: Buffer[] = []
  for (let offset=0;offset<bytes.length;offset+=4*MiB) pieces.push(createHash('sha1').update(bytes.subarray(offset,offset+4*MiB)).digest())
  const digest=pieces.length===1?pieces[0]:createHash('sha1').update(Buffer.concat(pieces)).digest()
  return Buffer.concat([Buffer.from([pieces.length===1?0x16:0x96]),digest]).toString('base64url')
}
try{
await test('strict protocol validation rejects unsafe names, versions, sizes, URLs, oversized or conflicting indexes',async()=>{
  assert.ok(parseSplitText(JSON.stringify(manifest)))
  for(const patch of [{name:'../evil.exe'},{name:'CON.txt'},{name:'bad\0.exe'},{name:'bad.'},{version:2},{count:3},{size:Infinity},{chunkSize:40*MiB},{sha256:'x'.repeat(64)}]) assert.equal(parseSplitText(JSON.stringify({...manifest,...patch})),null)
  assert.equal(parseSplitText(JSON.stringify({...manifest,type:'ordinary'})),null)
  assert.equal(parseSplitText('x'.repeat(13000)),null)
  assert.throws(()=>resourceTarget('https://127.0.0.1/private'))
  assert.throws(()=>resourceTarget('../source'))
  await assert.rejects(()=>cloudFile('https://127.0.0.1/private'),/禁止/)
  const envelope={type:'split_files',protocol:'yh-laoda',version:1,event:'index',id,manifest,parts:[0,1,2,3].map(indexOf),page:0,pages:1}
  assert.ok(parseSplitText(JSON.stringify(envelope)))
  assert.equal(parseSplitText(JSON.stringify({...envelope,parts:[indexOf(1)]})),null)
  assert.equal(parseSplitText(JSON.stringify({...envelope,parts:[{...indexOf(0),key:'https://evil.test/f'}]})),null)
  assert.equal(adaptiveSlots({...splitDefaults,chunkMiB:32,autoConcurrency:false,uploadConcurrency:8},'upload',99),2)
  assert.equal(adaptiveSlots(splitDefaults,'upload',0),1)
  assert.ok(adaptiveSlots(splitDefaults,'upload',9)>1)
})
await test('compact header round-trips, rejects unsafe input and reads indexes from validated file messages',async()=>{
  const text=serializeSplitManifest(manifest), compact=JSON.parse(text)
  assert.deepEqual(parseSplitText(text)?.manifest,manifest)
  assert.ok(text.length<JSON.stringify(manifest).length)
  assert.equal(compact.v,2);assert.equal(compact.event,undefined);assert.equal(compact.protocol,undefined);assert.equal(compact.count,undefined)
  for(const patch of [{v:3},{chunk:0},{chunk:40*MiB},{name:'../evil.bin'},{sha256:'x'},{size:0},{mime:17}])assert.equal(parseSplitText(JSON.stringify({...compact,...patch})),null)
  const p=indexOf(0),message={id:p.messageId,content:{file_name:partName(manifest,0,p.sha256),file_size:p.size,file_url:p.key}}
  assert.deepEqual(splitPartFromMessage(message,manifest),p)
  assert.deepEqual(splitPartFromMessage({id:p.messageId,elements:[{type:'file',attrs:{name:message.content.file_name,size:p.size,src:p.key}}]},manifest),p)
  assert.equal(splitPartFromMessage({...message,content:{...message.content,file_url:'https://127.0.0.1/secret'}},manifest),null)
  assert.equal(splitPartFromMessage({...message,recalled:true},manifest),null)
  assert.equal(splitPartFromMessage({...message,id:'invalid'},manifest),null)
  assert.equal(splitPartFromMessage({...message,content:{...message.content,file_size:1}},manifest),null)
  assert.equal(normalizeSplitSettings().autoClearCache,false)
  assert.equal(normalizeSplitSettings({autoClearCache:true}).autoClearCache,true)
})
await test('stream stage produces correct whole and chunk hashes; checkpoints survive restart; duplicate IDs and conflicting indexes rejected',async()=>{
  const store=new TransferStore(join(directory,'unit'));await store.init()
  const upload=await store.create('alice',{direction:'upload',name:manifest.name,size:sample.length,chunkMiB:1,chatId:'group',chatType:2})
  await store.stage(upload,Readable.from([sample.subarray(0,MiB+7),sample.subarray(MiB+7)]),new AbortController().signal)
  assert.equal(upload.manifest!.sha256,manifest.sha256);assert.equal(upload.manifest!.md5,manifest.md5)
  assert.equal(upload.parts.length,4)
  for(const p of upload.parts)assert.equal(p.sha256,indexOf(p.index).sha256)
  upload.parts[1].sent=true;await store.save(upload)
  const restarted=new TransferStore(store.root);await restarted.init();assert.equal(restarted.jobs.get(upload.key)!.parts[1].sent,true);assert.equal(restarted.jobs.get(upload.key)!.status,'paused')
  const receive=await store.create('bob',{direction:'download',manifest,chatId:'group',chatType:2,sender:'alice'})
  assert.equal((await store.create('bob',{direction:'download',manifest,chatId:'group',chatType:2,sender:'alice'})).key,receive.key)
  await assert.rejects(()=>store.create('bob',{direction:'download',manifest:{...manifest,name:'different.zip'},chatId:'group',chatType:2,sender:'alice'}),/冲突/)
  await store.ingest(receive,[indexOf(2),indexOf(0)]);await store.ingest(receive,[indexOf(2)])
  assert.equal(receive.parts.length,2)
  await assert.rejects(()=>store.ingest(receive,[{...indexOf(2),sha256:'0'.repeat(64)}]),/冲突/)
  assert.equal(receive.parts[1].sha256,indexOf(2).sha256)
  const other=await store.create('bob',{direction:'download',manifest,chatId:'private',chatType:1,sender:'alice'});assert.notEqual(receive.key,other.key)
})
await test('parallel out-of-order downloads resume real partial bytes, reject corruption, merge and preserve same-name files',async()=>{
  let inFlight=0,maximum=0;const ranges:string[]=[]
  let corrupt=true;const completed:number[]=[]
  const store=new TransferStore(join(directory,'download'),async(url,options:any)=>{
    const index=Number(/part-(\d)/.exec(url)![1]),range=options.headers?.Range||'';ranges.push(range)
    const begin=range?Number(/bytes=(\d+)/.exec(range)![1]):0
    let bytes=sample.subarray(index*MiB+begin,(index+1)*MiB)
    if(index===2&&corrupt){bytes=Buffer.from(bytes);bytes[0]^=1;corrupt=false}
    inFlight++;maximum=Math.max(maximum,inFlight)
    await new Promise(r=>setTimeout(r,index===0?100:20))
    const stream=new ReadableStream({start(controller){controller.enqueue(bytes);controller.close();inFlight--;completed.push(index)}})
    return new Response(stream,{status:begin?206:200,headers:begin?{'content-range':`bytes ${begin}-${indexOf(index).size-1}/${indexOf(index).size}`}:{}})
  });await store.init()
  const job=await store.create('bob',{direction:'download',manifest,chatId:'group',chatType:2,sender:'alice'})
  await store.ingest(job,[0,1,2,3].map(indexOf))
  await writeFile(join(store.folder(job),'1.part.tmp'),sample.subarray(MiB,MiB+100001))
  const results=await Promise.allSettled([3,2,1,0].map(i=>store.download(job,i,new AbortController().signal)))
  assert.ok(maximum>=3,`actual overlapping downloads = ${maximum}`);assert.equal(results.filter(r=>r.status==='rejected').length,1)
  assert.ok(ranges.includes('bytes=100001-'));assert.notEqual(completed[0],0)
  assert.equal(job.parts[2].downloaded,undefined)
  await store.download(job,2,new AbortController().signal)
  const out=join(directory,'result');await mkdir(out);await writeFile(join(out,manifest.name),'keep me')
  await store.assemble(job,out,new AbortController().signal,true)
  assert.equal(job.status,'complete');assert.equal(hash(await readFile(job.output!)),manifest.sha256)
  assert.equal(await readFile(join(out,manifest.name),'utf8'),'keep me')
  assert.ok(job.output!.includes('(1) '))
  const canceledDir=join(directory,'canceled-output'),controller=new AbortController();controller.abort()
  await assert.rejects(()=>store.assemble(job,canceledDir,controller.signal,true),/abort/i)
  assert.deepEqual(await readdir(canceledDir),[],'canceling a merge never publishes a partial file')
  // Local cache corruption is attributed to the exact piece and can be repaired independently.
  job.status='paused';await writeFile(join(store.folder(job),'0.part'),Buffer.alloc(MiB))
  await assert.rejects(()=>store.assemble(job,out,new AbortController().signal,true),/第 1 块/)
  assert.equal(job.parts[0].downloaded,false)
  await store.download(job,0,new AbortController().signal);await store.assemble(job,out,new AbortController().signal,true)
  assert.equal(hash(await readFile(job.output!)),manifest.sha256)
})
await test('interrupted stream leaves a usable Range checkpoint; cancellation prevents merge publishing',async()=>{
  let cut=true,range=''
  const store=new TransferStore(join(directory,'cut'),async(_url,options:any)=>{
    range=options.headers?.Range||'';const start=range?Number(range.match(/\d+/)![0]):0
    const stream=new ReadableStream({async start(c){c.enqueue(sample.subarray(start,400000));await new Promise(r=>setTimeout(r,40));if(cut){cut=false;c.error(Error('network lost'))}else{c.enqueue(sample.subarray(400000,MiB));c.close()}}})
    return new Response(stream,{status:start?206:200,headers:start?{'content-range':`bytes ${start}-${MiB-1}/${MiB}`}:{}})
  });await store.init();const j=await store.create('bob',{direction:'download',manifest,chatId:'group',chatType:2,sender:'alice'});await store.ingest(j,[indexOf(0)])
  await assert.rejects(()=>store.download(j,0,new AbortController().signal),/network/)
  assert.equal((await stat(join(store.folder(j),'0.part.tmp'))).size,400000)
  await store.download(j,0,new AbortController().signal);assert.equal(range,'bytes=400000-');assert.equal(j.parts[0].downloaded,true)
  const controller=new AbortController();controller.abort();await assert.rejects(()=>store.assemble(j,join(directory,'cancel'),controller.signal,true),/尚未收齐/)
})
await test('MD3 Android manifest accepts disk keys and short-read boundaries, verifies ETags and persists across restart',async()=>{
  assert.equal(qiniuETag(Buffer.from('abc')), 'FqmZPjZHBoFquj4lcXhQwmyc0Nid')
  const bytes=[Buffer.alloc(5*MiB+13,37),Buffer.from('Android 文档')]
  const keys=bytes.map(chunk=>'disk/'+hash(chunk,'md5')+'.dat')
  const parts=bytes.map((chunk,index)=>({index,key:keys[index],hash:qiniuETag(chunk),size:chunk.length})).reverse()
  const android={protocol:MD3_PROTOCOL,version:1,name:'Android 文档.zip',size:bytes[0].length+bytes[1].length,
    chunkSize:5*MiB,count:2,parts,createdAt:1}
  assert.equal(validateMd3Manifest(android).parts[0].index,0)
  for(const invalid of [{...android,version:2},{...android,name:'../bad'},{...android,size:1},
    {...android,parts:[parts[0],parts[0]]},{...android,parts:[parts[0],{...parts[1],key:'https://example.org/part'}]}]){
    assert.throws(()=>validateMd3Manifest(invalid))
  }
  for(const key of ['https://chat-file.jwznb.com@evil.test/file','https://chat-file.jwznb.com/disk/%2e%2e', '../file']){
    assert.throws(()=>md3ResourceTarget(key))
  }
  const folder=join(directory,'md3-android')
  let corrupt=true
  const cloud=async(url:string)=>{
    const key=new URL(url).pathname.slice(1)
    if(key==='disk/manifest.splitfiles')return new Response(JSON.stringify(android,null,2))
    const index=keys.indexOf(key)
    assert.ok(index>=0)
    const part=Buffer.from(bytes[index])
    if(index===0&&corrupt){part[0]^=1;corrupt=false}
    return new Response(part)
  }
  const signal=new AbortController().signal
  const store=new TransferStore(folder,cloud);await store.init()
  const input={anchor:'android-message',resource:'https://chat-file.jwznb.com/disk/manifest.splitfiles',chatId:'room',chatType:2,sender:'android'}
  const job=await store.importMd3('windows',input,signal)
  assert.equal((await store.importMd3('windows',input,signal)).key,job.key)
  await assert.rejects(()=>store.download(job,0,signal),/第 1 块校验失败/)
  await store.download(job,1,signal)
  const restarted=new TransferStore(folder,cloud);await restarted.init()
  const resumed=restarted.jobs.get(job.key)!
  assert.ok(resumed.parts[1].downloaded)
  await restarted.download(resumed,0,signal)
  await restarted.assemble(resumed,join(folder,'output'),signal,true)
  assert.deepEqual(await readFile(resumed.output!),Buffer.concat(bytes))
})
await test('real HTTP scheduler: cloud-only parts, single MD3 manifest, retry without duplicate messages, receiver download and account isolation',async()=>{
  const root=join(directory,'http');await mkdir(root)
  let current='alice';const tokenFor=(a:string)=>'test-'+a
  const setSession=async(a:string)=>{current=a;await writeFile(join(root,'session.json'),JSON.stringify({token:tokenFor(a),user:{id:a}}))}
  await setSession('alice')
  const cloud=new Map<string,Buffer>(),messages:any[]=[];let downloads=0,maxDownloads=0
  const makeStore=(path:string)=>new TransferStore(path,async(url,options:any)=>{
    const key=decodeURIComponent(new URL(url).pathname.slice(1)),buffer=cloud.get(key)!;assert.ok(buffer)
    const offset=options.headers?.Range?Number(options.headers.Range.match(/\d+/)[0]):0
    downloads++;maxDownloads=Math.max(maxDownloads,downloads)
    await new Promise(r=>setTimeout(r,70))
    return new Response(new ReadableStream({start(c){c.enqueue(buffer.subarray(offset));c.close();downloads--}}),{status:offset?206:200,headers:offset?{'content-range':`bytes ${offset}-${buffer.length-1}/${buffer.length}`}:{}})
  })
  const server=createServer((req,res)=>void handleTransfers(req,res,root,()=>join(root,'out'),async()=>{},makeStore));await new Promise<void>(r=>server.listen(0,'127.0.0.1',r))
  const url='http://127.0.0.1:'+(server.address()as any).port,originalFetch=globalThis.fetch
  globalThis.fetch=((input:any,options:any)=>originalFetch(typeof input==='string'&&input.startsWith('/')?url+input:input,options))as any
  const auth=reactive({user:{id:'alice'}}),chat=reactive({state:{current:{id:'group',type:2},messages:[]as any[]}})
  let active=0,maxUploads=0,ackLost=true;let manifestUploads=0
  const ctx:any={auth:{state:auth},chat,ui:{toast(){}},api:{get token(){return tokenFor(current)},
    async uploadFile(file:File,_kind:any,onProgress:any,options:any){
      active++;maxUploads=Math.max(maxUploads,active);const isManifest=file.name.endsWith('.splitfiles')
      const key=isManifest?`manifest-${++manifestUploads}.splitfiles`:'cloud-'+file.name
      try{await new Promise<void>((resolve,reject)=>{const t=setTimeout(resolve,200);options.signal.addEventListener('abort',()=>{clearTimeout(t);reject(Error('aborted'))},{once:true})});options.signal.throwIfAborted();const buffer=Buffer.from(await file.arrayBuffer());cloud.set(key,buffer);onProgress?.(buffer.length,buffer.length);return{key,hash:qiniuETag(buffer),size:buffer.length}}
      finally{active--}
    },
    async send(chatId:string,chatType:number,type:number,content:any,{msgId,signal}:any){signal.throwIfAborted();if(!messages.some(m=>m.id===msgId))messages.push({id:msgId,chatId,chatType,type,content,senderId:current,sender:current,ts:Date.now()});if(type===4&&ackLost){ackLost=false;throw Error('reply lost after accepted')}return msgId},
    async messagesAround(_c:any,_t:any,id:any){const index=messages.findIndex(m=>m.id===id);return index<0?[]:messages.slice(Math.max(0,index-50),index+51)},
    async messages(){return [...messages].slice(-100)},async messagesBefore(_c:any,_t:any,id:any){const n=messages.findIndex(m=>m.id===id);return messages.slice(Math.max(0,n-100),n)}
  }}
  let service=createTransferService(ctx);ctx.transfers=service
  try{
    await wait(()=>service.state.available,'service ready');await service.saveSettings({...splitDefaults,chunkMiB:1,uploadConcurrency:3,downloadConcurrency:4,autoConcurrency:false})
    const path=join(root,'large.bin');const bytes=Buffer.alloc(13*MiB+41,71);await writeFile(path,bytes)
    const file=new File([],'large.bin',{type:'application/octet-stream'});Object.defineProperty(file,'size',{value:bytes.length});(file as any).yhDropTicket=issue('alice',await open(path,'r'),bytes.length).ticket
    const j=await service.create(file,{id:'group',type:2})
    await wait(()=>j.parts.some(p=>p.uploaded),'first uploaded')
    assert.equal(messages.length,0,'uploaded chunks do not become chat messages')
    const competing=await originalFetch(url+'/transfers/'+j.key+'/claim',{method:'POST',headers:{token:tokenFor('alice'),'x-yh-account':'alice','x-yh-transfer-client':'c'.repeat(32)}}).then(r=>r.json())
    assert.equal(competing.owned,false,'a second window cannot run the same upload')
    await service.pause(j)
    const stale=await originalFetch(url+'/transfers/'+j.key+'/checkpoint',{method:'POST',headers:{token:tokenFor('alice'),'x-yh-account':'alice','content-type':'application/json'},body:JSON.stringify({epoch:0,status:'running'})})
    assert.equal(stale.status,400,'late work cannot undo a pause from another window')
    const lateDownload=await originalFetch(url+'/transfers/'+j.key+'/download/0',{method:'POST',headers:{token:tokenFor('alice'),'x-yh-account':'alice','x-yh-transfer-epoch':'0'}})
    assert.equal(lateDownload.status,400,'a late download request cannot undo pause or cancel')
    const sent=j.parts.filter(p=>p.uploaded).length;assert.ok(sent>0&&sent<j.parts.length)
    await wait(()=>active===0,'paused workers');await new Promise(r=>setTimeout(r,100))
    assert.equal(j.status,'paused')
    assert.ok((await stat(join(root,'transfers',j.key,'source'))).size===bytes.length,'unfinished tasks retain their resume cache')
    service.dispose();service=createTransferService(ctx);ctx.transfers=service;await wait(()=>service.state.available,'reload')
    const restored=service.state.jobs.find(x=>x.key===j.key)!;assert.equal(restored.status,'paused');assert.equal(restored.parts.filter(p=>p.uploaded).length,sent)
    await service.saveSettings({...service.state.settings,autoClearCache:true})
    await service.resume(restored)
    ;(file as any).yhDropTicket=issue('alice',await open(path,'r'),bytes.length).ticket
    const second=await service.create(file,{id:'group',type:2});assert.notEqual(restored.manifest!.id,second.manifest!.id)
    await wait(()=>[restored,second].some(job=>job.status==='failed'),'accepted message lost its reply',30000)
    const dropped=[restored,second].find(job=>job.status==='failed')!
    assert.ok(dropped.manifestUpload);assert.ok(messages.some(m=>m.id===dropped.headerId))
    await service.resume(dropped)
    await wait(()=>restored.status==='complete'&&second.status==='complete','two file completion',40000)
    assert.ok(maxUploads>=2,`actual parallel uploads = ${maxUploads}`);assert.ok(maxUploads<=3)
    assert.equal(messages.length,2)
    assert.equal(manifestUploads,2,'retry reuses the uploaded manifest')
    assert.equal(new Set(messages.map(m=>m.id)).size,messages.length)
    for(const job of [restored,second]){
      const header=messages.find(m=>m.id===job.headerId)
      assert.equal(header.type,4);assert.equal(header.content.file_name,'large.bin.splitfiles')
      const wire=JSON.parse(cloud.get(header.content.file_url)!.toString('utf8'))
      assert.equal(wire.protocol,'yhchat-splitfiles');assert.equal(wire.version,1)
      assert.equal(wire.name,file.name);assert.equal(wire.size,bytes.length)
      assert.equal(wire.count,job.parts.length);assert.equal(wire.chunkSize,MiB)
      const merged=Buffer.concat(wire.parts.sort((a:any,b:any)=>a.index-b.index).map((part:any)=>{
        const chunk=cloud.get(part.key)!
        assert.equal(part.hash,qiniuETag(chunk));assert.equal(part.size,chunk.length)
        return chunk
      }))
      assert.deepEqual(merged,bytes,'the Android reader can reconstruct using the manifest alone')
      assert.equal(job.cacheCleared,true)
      assert.deepEqual(await readdir(join(root,'transfers',job.key)),['job.json'])
    }
    assert.equal(hash(await readFile(path)),hash(bytes),'automatic cleanup preserves the original selected file')
    const aggregate=service.aggregate(messages,{id:'group',type:2});assert.equal(aggregate.length,2);assert.ok(aggregate.every(m=>m.splitManifest))
    assert.ok(service.aggregate([{id:'plain',type:4,senderId:'mallory',content:{file_name:partName(restored.manifest!,0,restored.parts[0].sha256),file_size:MiB}}],{id:'group',type:2})[0].splitManifest===undefined,'untrusted unmatched file stays ordinary')
    const selfCopy=await service.downloadCopy(second)
    await wait(()=>selfCopy.status==='complete','sender downloads own file')
    assert.equal(hash(await readFile(selfCopy.output!)),hash(bytes))
    await service.clear(selfCopy);await service.clear(second)
    const clearedCard=service.aggregate(messages,{id:'group',type:2}).find(m=>m.id===second.headerId)!
    assert.equal(clearedCard.splitJob,undefined)
    const reloadedCopy=await service.openMd3(clearedCard)
    await wait(()=>reloadedCopy.status==='complete','download after cache cleanup',30000)
    assert.equal(hash(await readFile(reloadedCopy.output!)),hash(bytes))
    const r=await originalFetch(url+'/transfers',{headers:{token:'wrong','x-yh-account':'alice'}});assert.equal(r.status,400)
    const cross=await originalFetch(url+'/transfers',{headers:{token:tokenFor('alice'),'x-yh-account':'alice',origin:'https://evil.test'}});assert.equal(cross.status,400)
    const previousSecret=process.env.YH_BOT_BRIDGE_SECRET
    try {
      process.env.YH_BOT_BRIDGE_SECRET='desktop-process-secret'
      await rm(join(root,'session.json'))
      const proof=createHmac('sha256','desktop-process-secret').update('yh-split-v1\0alice\0'+hash(tokenFor('alice'))).digest('hex')
      const allowed=await originalFetch(url+'/transfers',{headers:{token:tokenFor('alice'),'x-yh-account':'alice','x-yh-transfer-proof':proof}})
      assert.equal(allowed.status,200,'Windows proof works without a plaintext session file')
      const denied=await originalFetch(url+'/transfers',{headers:{token:tokenFor('alice'),'x-yh-account':'bob','x-yh-transfer-proof':proof}})
      assert.equal(denied.status,400,'proof cannot cross accounts')
      assert.equal((await originalFetch(url+'/transfers',{headers:{token:tokenFor('alice'),'x-yh-account':'alice'}})).status,400,'desktop requires the vault proof')
    } finally {if(previousSecret===undefined)delete process.env.YH_BOT_BRIDGE_SECRET;else process.env.YH_BOT_BRIDGE_SECRET=previousSecret;await setSession('alice')}
    service.dispose();await setSession('bob');auth.user={id:'bob'};service=createTransferService(ctx);ctx.transfers=service;await wait(()=>service.state.available,'receiver ready');assert.equal(service.state.jobs.length,0)
    await service.saveSettings({...splitDefaults,chunkMiB:1,autoClearCache:true})
    const header=messages.find(m=>m.id===second.headerId)!
    chat.state.messages=[header]
    const card=service.aggregate(chat.state.messages,chat.state.current)[0]
    assert.equal(card.splitFile.name,'large.bin.splitfiles');assert.equal(service.state.jobs.length,0)
    const received=await service.openMd3(card)
    assert.equal(received.parts.length,second.parts.length)
    await service.ingestMessage({id:'f'.repeat(32),senderId:'older-user',content:{text:serializeSplitManifest(manifest)}},chat.state.current)
    assert.ok(service.state.jobs.some(job=>job.manifest?.id===manifest.id),'old message format remains recognized')
    await wait(()=>received.status==='complete','receiver complete',30000)
    assert.ok(maxDownloads>=2,`actual parallel downloads = ${maxDownloads}`);assert.ok(maxDownloads<=4)
    assert.equal(hash(await readFile(received.output!)),hash(bytes));assert.equal(received.manifest!.format,'md3')
    assert.equal(received.cacheCleared,true);assert.deepEqual(await readdir(join(root,'transfers',received.key)),['job.json'])
    assert.equal((await originalFetch(url+'/transfers/'+j.key,{headers:{token:tokenFor('bob'),'x-yh-account':'bob'}})).status,404)
    const raw=await readFile(join(root,'transfers',received.key,'job.json'),'utf8');assert.ok(!raw.includes(tokenFor('bob')))
    console.log(JSON.stringify({maxUploads,maxDownloads,pieces:restored.parts.length,uniqueMessages:messages.length,recoveredAcceptedMessage:true}))
  }finally{service.dispose();globalThis.fetch=originalFetch;server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()))}
})
await test('sparse 257 MiB source is staged and hashed in bounded streaming buffers',async()=>{
  const source=join(directory,'sparse'),fd=await open(source,'w');await fd.truncate(257*MiB+13);await fd.close()
  const store=new TransferStore(join(directory,'large'));await store.init();const j=await store.create('large',{direction:'upload',name:'sparse.bin',size:257*MiB+13,chunkMiB:8,chatId:'group',chatType:2})
  const before=process.memoryUsage().rss;let peak=before;const timer=setInterval(()=>peak=Math.max(peak,process.memoryUsage().rss),10)
  try{await store.stage(j,createReadStream(source),new AbortController().signal)}finally{clearInterval(timer)}
  assert.equal(j.parts.length,33);assert.equal(j.manifest!.size,257*MiB+13)
  assert.ok(peak-before<100*MiB,`stream staging RSS increase ${Math.round((peak-before)/MiB)} MiB`)
  console.log('257 MiB stream stage RSS increase MiB:',Math.round((peak-before)/MiB))
})
}finally{await rm(directory,{recursive:true,force:true})}
