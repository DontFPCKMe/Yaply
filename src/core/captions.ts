export type Cue = {start:number,end:number,text:string}
export const rate = 16000
export function wav(audio:Float32Array) {
  const bytes = new Uint8Array(44 + audio.length*2), view = new DataView(bytes.buffer)
  const label = (at:number,s:string)=>bytes.set(new TextEncoder().encode(s),at)
  label(0,'RIFF'); view.setUint32(4,bytes.length-8,true); label(8,'WAVEfmt ')
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true)
  view.setUint32(24,rate,true); view.setUint32(28,rate*2,true)
  view.setUint16(32,2,true); view.setUint16(34,16,true); label(36,'data')
  view.setUint32(40,audio.length*2,true)
  audio.forEach((n,i)=>view.setInt16(44+i*2,Math.max(-1,Math.min(1,n))*32767,true))
  let raw=''
  for(let i=0;i<bytes.length;i+=8192) raw+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(raw)
}
export function cues(data:any,start:number,end:number):Cue[] {
  const rows:Cue[] = []
  for(const item of data.segments || data.chunks || []) {
    const a=Math.max(start,start+Number(item.start ?? item.timestamp?.[0]))
    const b=Math.min(end,start+Number(item.end ?? item.timestamp?.[1] ?? end-start))
    if(b>a && item.text?.trim()) rows.push({start:a,end:b,text:item.text.trim()})
  }
  if(rows.length) return rows.sort((a,b)=>a.start-b.start)
  const text=String(data.text||'').trim()
  return text ? [{start,end,text}] : []
}
export async function openAudio(url:string, signal:AbortSignal) {
  const {Input,UrlSource,ALL_FORMATS,AudioBufferSink}=await import('mediabunny')
  signal.throwIfAborted()
  const input=new Input({formats:ALL_FORMATS,source:new UrlSource(url,{
    maxCacheSize:12*1024*1024,getRetryDelay:n=>n<2?0.5:null,requestInit:{credentials:'same-origin'}
  })})
  signal.addEventListener('abort',()=>input.dispose(),{once:true})
  const track=await input.getPrimaryAudioTrack()
  if(!track || !await track.canDecode()) throw Error('没有可解码的音轨')
  const sink=new AudioBufferSink(track)
  return async(start:number,end:number)=>{
    const context=new OfflineAudioContext(1,Math.max(1,Math.round((end-start)*rate)),rate)
    for await(const {buffer,timestamp} of sink.buffers(start,end)) {
      signal.throwIfAborted()
      const offset=Math.max(0,start-timestamp)
      if(offset>=buffer.duration) continue
      const node=context.createBufferSource()
      node.buffer=buffer
      node.connect(context.destination)
      node.start(Math.max(0,timestamp-start),offset)
    }
    return (await context.startRendering()).getChannelData(0)
  }
}

export function parseTrack(raw:string):Cue[] {
  const time=(s:string)=>s.replace(',','.').split(':').reduce((v,x)=>v*60+Number(x),0)
  const rows:Cue[]=[]
  for(const block of raw.replace(/\r/g,'').split(/\n[ \t]*\n/)) {
    const lines=block.split('\n')
    const i=lines.findIndex(s=>s.includes('-->'))
    if(i<0) continue
    const [a,b]=lines[i].trim().split(/\s*-->\s*/)
    const start=time(a),end=time(b.split(/\s/)[0])
    const text=lines.slice(i+1).join('\n').replace(/<[^>]*>/g,'').trim()
    if(start>=0 && end>start && Number.isFinite(end) && text) rows.push({start,end,text})
  }
  return rows.sort((a,b)=>a.start-b.start)
}
export function validateEndpoint(address:string) {
  let url:URL
  try { url=new URL(address) } catch { throw Error('请填写完整的 STT 接口地址') }
  if(url.username||url.password||url.hash||url.search||
    !(url.protocol==='https:' || (url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))))
    throw Error('请使用 HTTPS 或本机 HTTP 地址，密钥请单独填写')
  return url.href
}
export async function transcribe(audio:Float32Array,config:{url:string,model:string,key:string,language:string,verbose:boolean},signal:AbortSignal) {
  const invoke=(window as any).__TAURI__?.core?.invoke
  if(!invoke) throw Error('请在 Windows 客户端使用 STT')
  const capability=await invoke('ai_bridge_token')
  const response=await fetch('/bot-ai/request',{method:'POST',signal,
    headers:{'content-type':'application/json','x-yh-bot-capability':capability},
    body:JSON.stringify({format:'stt',url:validateEndpoint(config.url),key:config.key,method:'POST',timeoutMs:45000,
      payload:{audio:wav(audio),model:config.model,language:config.language,verbose:config.verbose}})})
  const result=await response.json()
  if(!response.ok) throw Error('STT 连接失败，请检查服务是否启动、地址及网络')
  if(result.status<200 || result.status>=300) throw Error('STT 请求失败 HTTP '+result.status+'，请检查密钥、模型和返回格式')
  const data=result.data
  if(typeof data?.text!=='string' && !Array.isArray(data?.segments)) throw Error('STT 未返回 text 或 segments')
  return data
}
