<script setup lang="ts">
import {computed,ref,reactive,watch,onBeforeUnmount} from 'vue'
import {offlineSpeech,preparing} from '../core/offline-speech'
import {cues,openAudio,parseTrack,transcribe,validateEndpoint,type Cue} from '../core/captions'

const props=defineProps<{player?:HTMLVideoElement}>()
const defaults={size:23,opacity:100,background:68,position:10,color:'#ffffff',
  local:'http://127.0.0.1:8000/v1/audio/transcriptions',remote:'',model:'whisper-1',language:'zh',verbose:true}
const pref=reactive({...defaults})
try {
  const saved=JSON.parse(localStorage.getItem('yh.video.captions')||'{}')
  for(const k of Object.keys(defaults)) if(typeof saved[k]===typeof defaults[k]) pref[k]=saved[k]
} catch {}
watch(pref,()=>{
  const clean={...pref}
  for(const k of ['local','remote'] as const) {
    try { validateEndpoint(clean[k]) } catch { clean[k]=defaults[k] }
  }
  try{localStorage.setItem('yh.video.captions',JSON.stringify(clean))}catch{}
})
const source=ref<'offline'|'silicon'|'local'|'remote'|'file'>('offline')
const endpoint=computed({get:()=>source.value==='remote'?pref.remote:pref.local,set:v=>{
  key.value=''
  if(source.value==='remote') pref.remote=v.trim()
  else pref.local=v.trim()
}})
const key=ref(''),delay=ref(0),panel=ref(false),active=ref(false),line=ref(''),status=ref(''),fileName=ref('')
const emit=defineEmits<{panel:[value:boolean]}>()
watch(panel,v=>emit('panel',v))
const generated=new Map<number,Cue[]>()
const progress=ref(0)
function exportVtt(){
  const rows=source.value==='file'?track:[...generated.values()].flat().sort((a,b)=>a.start-b.start)
  if(!rows.length){status.value='暂无可导出的字幕';return}
  const stamp=(t:number)=>new Date(Math.max(0,t+delay.value)*1000).toISOString().slice(11,23)
  const blob=new Blob(['WEBVTT\n\n'+rows.map(c=>stamp(c.start)+' --> '+stamp(c.end)+'\n'+c.text).join('\n\n')],{type:'text/vtt'})
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob);a.download='字幕.vtt';a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
const sync=ref(false)
let track:Cue[]=[]
let stopSession:(resume:boolean)=>void
function stop(resume=true) {
  stopSession?.(resume)
  stopSession=undefined
  active.value=false
  status.value=line.value=''
  sync.value=false
}
watch(()=>props.player,()=>stop(false))
onBeforeUnmount(()=>stop(false))
watch(source,()=>{stop();key.value='';generated.clear();progress.value=0})
async function loadFile(event:Event) {
  const file=(event.target as HTMLInputElement).files?.[0]
  stop()
  track=[]; fileName.value=''
  if(!file) return
  if(file.size>5*1024*1024){status.value='字幕文件不能超过 5 MB';return}
  try { track=parseTrack(await file.text()) } catch {}
  if(!track.length) status.value='未读到有效的 SRT 或 VTT 字幕'
  else fileName.value=file.name
}
function start() {
  const video=props.player
  if(!video) return
  const file=source.value==='file', builtin=source.value==='offline', silicon=source.value==='silicon'
  try {
    if(file && !track.length) throw Error('请选择 SRT 或 VTT 文件')
    if(silicon && !key.value.trim()) throw Error('请填写硅基流动 API Key')
    if(!file && !builtin && !silicon) {
      const host=new URL(validateEndpoint(endpoint.value)).hostname
      if(source.value==='local' && !['127.0.0.1','localhost','[::1]'].includes(host)) throw Error('本机模式只支持回环地址')
      if(!pref.model.trim()) throw Error('请填写模型名称')
    }
  } catch(e:any) {status.value=e.message;panel.value=true;return}
  const config=silicon ? {url:'https://api.siliconflow.cn/v1/audio/transcriptions',key:key.value.trim(),model:'FunAudioLLM/SenseVoiceSmall',language:'',verbose:false} : {url:endpoint.value,key:key.value,model:pref.model.trim(),language:pref.language.trim(),verbose:pref.verbose}
  active.value=true; panel.value=false; status.value=''
  const lifetime=new AbortController()
  generated.clear();progress.value=0
  const cache=generated
  let read:Awaited<ReturnType<typeof openAudio>>
  let pending:AbortController,job=-1,held=false,frame=0,last:Cue[],shown:Cue
  const step=4
  // Fold a sub-second tail into the preceding request, including container padding.
  const finalIndex=()=>Math.max(0,Math.floor((video.duration-0.75)/step))
  function release() {
    if(held && !video.ended) void video.play().catch(()=>{})
    held=false;sync.value=false
  }
  stopSession=(resume)=>{
    lifetime.abort();pending?.abort();cancelAnimationFrame(frame)
    if(resume) release()
  }
  function fail(message:string) {
    if(lifetime.signal.aborted) return
    stop();status.value=message;panel.value=true
  }
  async function generate(index:number) {
    const task=pending=new AbortController()
    job=index
    const start=index*step,end=index===finalIndex()?video.duration:start+step
    const timeout=setTimeout(()=>{
      if(!task.signal.aborted) fail('字幕处理超时，请检查接口后重试')
    },builtin?620000:60000)
    try {
      const audio=await read(start,end)
      if(task.signal.aborted) return
      const result=audio.some(x=>Math.abs(x)>0.0005) ? (builtin ? await offlineSpeech(audio,task.signal) : await transcribe(audio,config,task.signal)) : {text:''}
      if(task.signal.aborted) return
      cache.set(index,cues(result,start,end))
      progress.value=Math.round(cache.size*100/(finalIndex()+1))
    } catch(e:any) {
      if(!task.signal.aborted) fail(/^(STT|本机识别|中文模型)/.test(e.message)?e.message:'音轨解码或识别失败，请检查视频及接口')
    } finally { clearTimeout(timeout); if(pending===task) job=-1 }
  }
  function tick(){
    if(lifetime.signal.aborted) return
    frame=requestAnimationFrame(tick)
    const time=video.currentTime-delay.value
    if(video.ended || video.seeking || !Number.isFinite(video.duration) || time>=video.duration){
      line.value='';shown=undefined
      if(!video.seeking) release()
      return
    }
    const index=Math.min(finalIndex(),Math.max(0,Math.floor(time/step)))
    const rows=file?track:cache.get(index)
    if(!file){
      if(!rows) {
        sync.value=true
        if(!video.paused){held=true;video.pause()}
      } else release()
      if(job!==-1 && (job<index || job>index+2 || (!rows && job!==index))) {
        pending.abort();job=-1
      }
      if(read && job===-1) {
        for(let i=index;i<=index+2 && i<=finalIndex();i++) {
          if(!cache.has(i)){void generate(i);break}
        }
      }
    }
    if(rows!==last || !shown || time<shown.start || time>=shown.end){
      last=rows
      let lo=0,hi=rows?.length||0
      while(lo<hi){
        const mid=(lo+hi)>>>1
        if(rows[mid].start<=time) lo=mid+1
        else hi=mid
      }
      shown=lo && rows[lo-1].end>time ? rows[lo-1] : undefined
      line.value=shown?.text||''
    }
  }
  video.addEventListener('error',()=>fail('视频加载失败，已停止字幕'),{signal:lifetime.signal})
  tick()
  if(!file) {
    const timeout=setTimeout(()=>fail('音轨加载超时，请重试'),30000)
    lifetime.signal.addEventListener('abort',()=>clearTimeout(timeout))
    openAudio(video.currentSrc||video.src,lifetime.signal).then(fn=>{clearTimeout(timeout);read=fn})
      .catch(()=>fail('无法读取音轨，请检查视频格式或改用字幕文件'))
  }
}
</script>
<template>
  <div class="captions" @wheel.stop @click.stop @keydown.esc.stop="panel=false">
    <div v-ui-editable="{id:'VideoSubtitleOverlay',label:'字幕渲染层'}" class="line" v-if="active && line" :style="{bottom:'calc(100% + '+pref.position+'vh)'}">
      <span :key="line" :style="{fontSize:pref.size+'px',color:pref.color,opacity:pref.opacity/100,background:'rgba(0,0,0,'+pref.background/100+')'}">{{line}}</span>
    </div>
    <button title="字幕开关" :aria-pressed="active" @click="active?stop():source==='offline'||source==='file'?start():panel=true">CC</button>
    <button title="字幕设置" :aria-expanded="panel" @click="panel=!panel">⌄</button>
    <small v-if="sync || status" role="status">{{sync?(preparing && source==='offline'?'准备中文语音包，首次约 48 MB…':'正在同步字幕…'):active?(source==='offline'?'离线中文':source==='file'?'本地字幕':source==='local'?'本机转写':'云端转写'):status}}</small>
    <Transition>
      <section v-ui-editable="{id:'VideoSubtitleSettings',label:'字幕设置'}" v-if="panel" aria-label="字幕设置">
        <header><strong>字幕设置</strong><button aria-label="关闭字幕设置" @click="panel=false">×</button></header>
        <label>字幕来源<select v-model="source"><option value="offline">免费离线识别 · 中文</option><option value="silicon">硅基流动 · SenseVoice</option><option value="local">本机 STT</option><option value="remote">自定义 STT API</option><option value="file">导入 SRT / VTT</option></select></label>
        <p v-if="source==='offline'">首次使用会下载约 48 MB 的中文语音包，也可提前解压离线包。之后本机免费识别，无需密钥，音频不上传。</p>
        <template v-else-if="source==='silicon'">
          <label>API Key<input :disabled="active" type="password" v-model="key" autocomplete="off" placeholder="仅本次查看"></label>
          <p>开启后，音频片段将发往 api.siliconflow.cn 的 SenseVoiceSmall 服务，费用以平台为准。</p>
        </template>
        <template v-else-if="source!=='file'">
          <fieldset :disabled="active">
            <label>接口地址<input v-model="endpoint" placeholder="https://…/v1/audio/transcriptions"></label>
            <label>模型<input v-model="pref.model"></label>
            <label>API Key<input type="password" autocomplete="off" placeholder="仅本次查看，可留空" v-model="key"></label>
            <label>语言<input placeholder="留空自动识别" v-model="pref.language"></label>
            <label>返回格式<select v-model="pref.verbose"><option :value="true">分段时间戳 · verbose_json</option><option :value="false">纯文本字段 · json</option></select></label>
          </fieldset>
          <p>{{source==='local'?'需要已启动的本机 OpenAI 兼容转写服务。':'开启后会将分段音频发往上述服务，可能产生费用。'}} 每段 4 秒，提前识别两段。等待时可关闭字幕继续播放。</p>
        </template>
        <template v-else><input type="file" accept=".srt,.vtt" @change="loadFile"><p>{{fileName||'文件仅在本机读取'}}</p></template>
        <div class="sample" :style="{color:pref.color,fontSize:pref.size+'px',opacity:pref.opacity/100,background:'rgba(0,0,0,'+pref.background/100+')'}">字幕预览</div>
        <label>字号<input type="range" min="12" max="52" v-model.number="pref.size">{{pref.size}} px</label>
        <label>文字不透明度<input type="range" min="10" max="100" v-model.number="pref.opacity">{{pref.opacity}}%</label>
        <label>背景不透明度<input type="range" min="0" max="100" v-model.number="pref.background">{{pref.background}}%</label>
        <label>底部距离<input type="range" min="0" max="50" v-model.number="pref.position">{{pref.position}}%</label>
        <label>时间偏移<input type="range" min="-5" max="5" step=".1" v-model.number="delay">{{delay.toFixed(1)}} s</label>
        <label>文字颜色<input type="color" v-model="pref.color"></label>
        <p v-if="status" class="error">{{status}}</p>
        <p v-if="source!=='file'">已识别 {{progress}}% · 仅导出已生成的部分</p>
        <button @click="exportVtt">导出 VTT</button>
        <button class="primary" @click="active?stop():start()">{{active?'关闭字幕':'开启字幕'}}</button>
      </section>
    </Transition>
  </div>
</template>
<style scoped>
.captions{display:flex;align-items:center;justify-content:center;gap:8px;color:#fff;cursor:default;z-index:3;font-size:13px;color-scheme:dark;padding:0;gap:2px}
.line{pointer-events:none;position:absolute;left:5%;right:5%;text-align:center;white-space:pre-line;overflow-wrap:anywhere;line-height:1.55;max-height:45vh;overflow:hidden;text-shadow:0 1px 3px black}
.line span,.sample{padding:.1em .32em;border-radius:.25em;box-decoration-break:clone;-webkit-box-decoration-break:clone;transition:background .15s,opacity .15s}
.sample{text-align:center;margin:10px 0}
section{position:absolute;bottom:100%;right:16px;width:min(355px,92vw);max-height:calc(100vh - 148px);padding:16px;overflow:auto;border-radius:18px;background:#20242d;box-shadow:0 12px 48px #0009;border:1px solid #ffffff24;box-sizing:border-box}
header,label{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:9px}
fieldset{border:0;padding:0;margin:0;min-width:0}
p,small{color:#bdc8da;line-height:1.55;max-width:100%}
.error{color:#ffab99}
input,select,button{border:none;color:inherit;background:#ffffff14;accent-color:#87caff;padding:7px 10px;border-radius:9px;transition:background .16s,transform .16s,box-shadow .16s;min-width:0}
input:not([type=color]),select{width:65%;box-sizing:border-box}
input[type=range]{width:42%;padding:0;cursor:pointer}
option{background:#20242d}
button,select{cursor:pointer}
button:hover,input:hover,select:hover{background:#ffffff28}
button:active{transform:scale(.95)}
input:focus,select:focus{box-shadow:0 0 0 2px #87caff}
.primary,button[aria-pressed=true]{background:#95d3ff;color:#102634}
.primary{width:100%}
.primary:hover{background:#b9e2ff}
.v-enter-active,.v-leave-active{transition:opacity .18s,transform .18s}
.v-enter-from,.v-leave-to{opacity:0;transform:translateY(8px)}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
@media(prefers-reduced-motion:no-preference){
.line span{animation:subtitle-in .14s ease-out}
small[role=status]:not(:empty){animation:subtitle-in .2s ease-out}
@keyframes subtitle-in{from{opacity:0;filter:blur(2px)}}
}
</style>
