import { nextTick,ref } from 'vue'
import {clearPosters} from './video-posters'
import {floatingVideo} from './video-pip'
import {clearTranscripts} from './voice-text'
import {releaseSpeech} from './offline-speech'

export const trayHidden=ref(false)
// The desktop WebView owns the authenticated socket. Keep its receive path,
// native notification dispatcher, account storage and lock enforcement alive.
const keep=new Set(['config','storage','console','ui','api','auth','adapter','chat','ws','lock'])
export function installTrayReceiver(ctx:any){
  const registry=ctx.app.registry
  let requested=false,asleep=false
  let suspended:string[]=[]
  let serial=Promise.resolve()
  async function reconcile(){
    while(requested!==asleep){
      if(requested){
        trayHidden.value=true
        await nextTick()
        if(!requested){trayHidden.value=false;return}
        clearTranscripts()
        releaseSpeech()
        clearPosters()
        floatingVideo.value=null
        suspended=registry.filter((r:any)=>r.fiber && !keep.has(r.key)
          && !(r.key==='community' && ctx.community?.state.editor)).map((r:any)=>r.key)
        for(const key of [...suspended].reverse())ctx.app.unmount(key)
        asleep=true
      }else{
        for(const key of suspended) if(!ctx.app.get(key)?.fiber)ctx.app.mount(key)
        await new Promise(resolve=>setTimeout(resolve,0))
        asleep=false
        if(!requested)trayHidden.value=false
      }
    }
  }
  function handle(event:Event){
    const value=(event as CustomEvent).detail
    if(typeof value!=='boolean' || requested===value)return
    requested=value
    serial=serial.then(reconcile).catch(error=>{
      console.error('托盘服务切换失败',error)
      if(!requested)trayHidden.value=false
    })
  }
  window.addEventListener('yh-tray',handle)
  return ()=>window.removeEventListener('yh-tray',handle)
}
