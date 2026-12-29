import {ref} from 'vue'
import type { Model } from 'vosk-browser'
import type { Cue } from './captions'

let loading:Promise<Model> | undefined
let idle:ReturnType<typeof setTimeout>
let clients=0

export const preparing=ref(false)
let download:AbortController
export function releaseSpeech(){
  clearTimeout(idle)
  download?.abort()
  const previous=loading
  loading=undefined
  void previous?.then(model=>model.terminate(),()=>{})
}
async function init(){
  preparing.value=true
  const request=download=new AbortController()
  try{
    const r=await fetch('/speech/prepare',{method:'POST',headers:{'x-yh-speech':'1'},signal:request.signal})
    if(!r.ok) throw Error()
    const js=await r.arrayBuffer()
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',js)),n=>n.toString(16).padStart(2,'0')).join('')
    if(digest!=='29504515526e974f4cb053cf08811c4de5fb2a74007c0a5a957db50eaa8d5d0c') throw Error()
    request.signal.throwIfAborted()
    if(!(window as any).Vosk){
      const url=URL.createObjectURL(new Blob([js],{type:'text/javascript'}))
      const script=document.createElement('script')
      try{await new Promise<void>((ok,fail)=>{
        script.onload=()=>ok();script.onerror=fail;script.src=url;document.head.append(script)
      })}finally{script.remove();URL.revokeObjectURL(url)}
    }
  }catch{throw Error('中文模型准备失败，请重试或将离线包解压至安装目录')}
  finally{if(download===request)preparing.value=false}
  const {Model}=(window as any).Vosk as typeof import('vosk-browser')
  return new Promise<Model>((resolve,reject)=>{
    const model=new Model(new URL('/speech/cn-0.22.tar.gz',location.href).href,-2)
    const timer=setTimeout(fail,45000)
    function fail(){
      clearTimeout(timer)
      model.terminate()
      reject(Error('中文模型加载失败，请重新打开查看器或重试'))
    }
    model.on('error',fail)
    model.on('load',(msg:any)=>{
      if(!msg.result) return fail()
      clearTimeout(timer)
      resolve(model)
    })
  })
}
function segments(words:any[],duration:number){
  const rows:Cue[]=[]
  for(const w of words||[]){
    if(!w.word || !(w.end>w.start)) continue
    const prev=rows.at(-1)
    if(prev && w.start-prev.end<.45 && prev.text.length+w.word.length<=18 && w.end-prev.start<=3.6){
      prev.end=w.end
      prev.text+=w.word
    }else rows.push({start:w.start,end:w.end,text:w.word})
  }
  rows.forEach((c,i)=>c.end=Math.min(duration,rows[i+1]?.start??duration,Math.max(c.end+.16,c.start+.65)))
  return rows
}
// A single accept returns either an endpoint result or a partial requiring a flush.
export async function offlineSpeech(audio:Float32Array,signal:AbortSignal){
  signal.throwIfAborted()
  clearTimeout(idle)
  clients++
  try {
    if(!loading){
      const attempt=loading=init()
      void attempt.catch(()=>{if(loading===attempt) loading=undefined})
    }
    const shared=loading
    const cancel=()=>{if(clients===1 && shared===loading) download?.abort()}
    signal.addEventListener('abort',cancel,{once:true})
    const model=await shared.finally(()=>signal.removeEventListener('abort',cancel))
    signal.throwIfAborted()
    return await new Promise<{text:string,segments:Cue[]}>((resolve,reject)=>{
      const rec=new model.KaldiRecognizer(16000)
      const cancel=()=>finish(Error('已取消'))
      const timer=setTimeout(()=>finish(Error('本机识别超时，请重试')),40000)
      let done=false
      function finish(error?:Error,result?:any){
        if(done) return
        done=true
        clearTimeout(timer)
        signal.removeEventListener('abort',cancel)
        rec.remove()
        if(error) reject(error)
        else resolve({text:String(result?.text||'').replace(/\s+/g,''),segments:segments(result?.result,audio.length/16000)})
      }
      signal.addEventListener('abort',cancel,{once:true})
      rec.on('error',()=>finish(Error('本机识别失败，请重试')))
      rec.on('partialresult',()=>rec.retrieveFinalResult())
      rec.on('result',(msg:any)=>finish(undefined,msg.result))
      rec.setWords(true)
      rec.acceptWaveformFloat(audio,16000)
    })
  }finally{
    if(--clients===0 && loading) idle=setTimeout(releaseSpeech,90000)
  }
}
