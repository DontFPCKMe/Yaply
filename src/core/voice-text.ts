import {shallowReactive,reactive} from 'vue'
import {mediaUrl} from './res'
import {offlineSpeech} from './offline-speech'

interface Transcript {
  controller:AbortController
  phase:'loading'|'recognizing'|'done'|'failed'
  text:string
  progress:number
}
const jobs=shallowReactive(new Map<string,Transcript>())
export function voiceSource(msg:any):string {
  return !msg?.recalled && msg?.elements?.find((e:any)=>e.type==='audio' && e.attrs?.src)?.attrs.src || ''
}
export function transcriptKey(ctx:any,msg:any,src:string){
  const room=ctx.chat.state.current
  return JSON.stringify([ctx.auth?.state?.user?.id,room?.type,room?.id,msg?.id,src])
}
export const transcript=(id:string)=>jobs.get(id)
export function dismissTranscript(id:string){
  jobs.get(id)?.controller.abort()
  jobs.delete(id)
}
async function readVoice(src:string,signal:AbortSignal){
  const response=await fetch(mediaUrl(src,'audio'),{signal,credentials:'same-origin'})
  if(!response.ok) throw Error('语音下载失败')
  const limit=20*1024*1024
  const stream=response.body?.getReader()
  if(!stream) throw Error('无法读取语音')
  const buffers:Uint8Array<ArrayBuffer>[]=[]
  let total=0
  while(true){
    const {value,done}=await stream.read()
    if(done) break
    total+=value.length
    if(total>limit){await stream.cancel();throw Error('语音文件过大')}
    buffers.push(new Uint8Array(value))
  }
  const decoder=new OfflineAudioContext(1,1,16000)
  const audio=await decoder.decodeAudioData(await new Blob(buffers).arrayBuffer())
  signal.throwIfAborted()
  if(audio.duration>600) throw Error('语音超过 10 分钟')
  if(audio.numberOfChannels===1) return audio.getChannelData(0)
  const mono=new Float32Array(audio.length)
  for(let c=0;c<audio.numberOfChannels;c++){
    const samples=audio.getChannelData(c)
    for(let i=0;i<samples.length;i++) mono[i]+=samples[i]/audio.numberOfChannels
  }
  return mono
}
export async function startTranscript(id:string,src:string){
  if(!src || jobs.has(id)) return
  if(jobs.size>=32) dismissTranscript(jobs.keys().next().value)
  const controller=new AbortController(),signal=controller.signal
  const job=reactive<Transcript>({phase:'loading',progress:0,text:'',controller})
  jobs.set(id,job)
  const timeout=setTimeout(()=>controller.abort(),45000)
  try{
    const samples=await readVoice(src,signal)
    clearTimeout(timeout)
    job.phase='recognizing'
    const size=16000*12
    for(let i=0;i<samples.length;i+=size){
      const part=samples.subarray(i,i+size)
      const {text}=await offlineSpeech(part,signal)
      signal.throwIfAborted()
      if(text) job.text+=(job.text?'，':'')+text
      job.progress=Math.round((i+part.length)*100/samples.length)
    }
    if(!job.text) throw Error('未识别到清晰的中文语音')
    job.phase='done'
  }catch(e:any){
    if(jobs.get(id)!==job) return
    job.phase='failed'
    job.text=signal.aborted?'语音加载超时':/^(语音|中文模型|本机识别|未识别)/.test(e.message)?e.message:'无法读取语音，请检查网络或音频格式'
  }finally{clearTimeout(timeout)}
}

export function clearTranscripts(){
  for(const key of jobs.keys()) dismissTranscript(key)
}
