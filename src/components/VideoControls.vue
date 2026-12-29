<script setup lang="ts">
import {ref,watch,onUnmounted} from 'vue'
import VideoCaptions from './VideoCaptions.vue'
import Icon from '../console/components/Icon.vue'
const props=defineProps<{player?:HTMLVideoElement,zoom:number,full:boolean,mini:boolean,name:string}>()
const emit=defineEmits(['close','full','mini','reset','zoom','save'])
const fit=defineModel<string>('fit')
const wheel=defineModel<boolean>('volumeWheel')
const paused=ref(true), ended=ref(false), time=ref(0), duration=ref(0), volume=ref(1), speed=ref(1)
const hidden=ref(false), settings=ref(false), captions=ref(false), hold=ref(false)
let timer:ReturnType<typeof setTimeout>
function wake(){
  hidden.value=false
  clearTimeout(timer)
  timer=setTimeout(()=>{hidden.value=true},2300)
}
function toggle(){
  const v=props.player
  if(!v)return
  if(v.paused) void v.play().catch(()=>{})
  else v.pause()
  wake()
}
const pip=document.pictureInPictureEnabled
async function nativePip(){
  try {
    if(document.pictureInPictureElement) await document.exitPictureInPicture()
    else await props.player?.requestPictureInPicture()
  } catch { if(!props.mini)emit("mini") }
  settings.value=false
}
function clock(t:number){
  return Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
}
function key(e:KeyboardEvent){
  if(e.defaultPrevented || (props.mini && !(e.target as HTMLElement)?.closest?.('.video-mini')))return
  if(e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable=true],.captions section'))return
  if(!['Space','ArrowLeft','ArrowRight'].includes(e.code))return
  e.preventDefault()
  if(e.code==='Space') toggle()
  else if(props.player) props.player.currentTime=Math.max(0,Math.min(duration.value,time.value+(e.code==='ArrowLeft'?-5:5)))
  wake()
}
watch(()=>props.player,(v,_,cleanup)=>{
  if(!v)return
  const controller=new AbortController()
  const opts={signal:controller.signal}
  const sync=()=>{
    time.value=v.currentTime
    duration.value=Number.isFinite(v.duration)?v.duration:0
    paused.value=v.paused
    ended.value=v.ended
    volume.value=v.muted?0:v.volume
    speed.value=v.playbackRate
  }
  for(const event of ['play','pause','ended','durationchange','volumechange','ratechange','timeupdate','seeked']) v.addEventListener(event,sync,opts)
  v.closest('.viewer-mask')?.addEventListener('pointermove',wake,opts)
  window.addEventListener('keydown',key,opts)
  window.addEventListener('pointerup',()=>{hold.value=false;wake()},opts)
  cleanup(()=>controller.abort())
  sync();wake()
},{immediate:true})
onUnmounted(()=>clearTimeout(timer))
defineExpose({toggle,wake})
</script>
<template>
  <div v-ui-editable="{id:'MediaViewerMotion',label:'播放器控件动效'}" class="controls" :class="{idle:hidden && !paused && !settings && !captions && !hold}" @wheel.stop>
    <header v-ui-editable="{id:'VideoMiniPlayer',label:'视频窗口标题栏'}"><button title="关闭" @click="emit('close')"><Icon name="chevronLeft" :size="18"/></button><strong>{{name}}</strong><button title="下载视频" @click="emit('save')">下载</button></header>
    <button v-if="ended" class="replay" @click="toggle">↻ 重播</button>
    <footer class="viewer-bar" v-ui-editable="{id:'VideoControlBar',label:'播放器控制栏'}" @pointerdown="hold=true">
      <input v-ui-editable="{id:'VideoProgressBar',label:'视频进度条'}" class="seek" type="range" min="0" :max="duration" step=".01" :value="time" aria-label="播放进度" @input="player && (player.currentTime=Number(($event.target as HTMLInputElement).value))"/>
      <button :title="paused?'播放':'暂停'" @click="toggle"><Icon :name="paused?'play':'pause'" :size="18"/></button>
      <span>{{clock(time)}} / {{clock(duration)}}</span>
      <button title="静音或恢复" @click="player && (player.muted=!player.muted)">{{volume?Math.round(volume*100)+'%':'静音'}}</button>
      <input class="volume" aria-label="音量" type="range" min="0" max="1" step=".01" :value="volume" @input="player && (player.muted=false,player.volume=Number(($event.target as HTMLInputElement).value))"/>
      <select aria-label="播放速度" :value="speed" @change="player && (player.playbackRate=Number(($event.target as HTMLSelectElement).value))"><option v-for="v in [.5,.75,1,1.25,1.5,2,3]" :key="v" :value="v">{{v}}×</option></select>
      <button v-ui-editable="{id:'VideoZoomController',label:'视频缩放'}" class="viewer-zoom" title="还原" @click="emit('reset')">{{Math.round(zoom*100)}}%</button>
      <VideoCaptions :player="player" @panel="v=>{captions=v;if(v)settings=false;wake()}"/>
      <button title="播放设置" @click="settings=!settings"><Icon name="settings" :size="17"/></button>
      <button title="小窗播放" @click="emit('mini')">{{mini?'还原窗口':'小窗'}}</button>
      <button :title="full?'退出软件内全屏':'在软件内全屏'" @click="emit('full')">{{full?'退出':'全屏'}}</button>
    </footer>
    <aside v-if="settings">
      <button v-if="pip" @click="nativePip">系统画中画</button>
      <label>画面 <select v-model="fit" @change="emit('reset')"><option value="contain">适应窗口</option><option value="cover">填充窗口</option><option value="none">原始尺寸</option></select></label>
      <label>缩放 <input aria-label="自定义缩放" type="range" min=".2" max="8" step=".05" :value="zoom" @input="emit('zoom',Number(($event.target as HTMLInputElement).value))"/></label>
      <label><input v-model="wheel" type="checkbox"/> 滚轮调整音量</label>
    </aside>
  </div>
</template>
<style scoped>
.controls{position:absolute;inset:0;pointer-events:none;color:#fff;font-size:13px;font-variant-numeric:tabular-nums;color-scheme:dark}
header,footer,aside,.replay{position:absolute;pointer-events:auto;display:flex;align-items:center;gap:7px;background:#10141beb;border-radius:12px;padding:7px 12px;transition:opacity .18s,transform .18s}
header,footer{left:2%;right:2%}
header{top:10px;background:linear-gradient(#0009,transparent)}
strong{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
footer{bottom:12px;flex-wrap:wrap;justify-content:center}
.seek{width:100%;height:8px}.volume{width:72px;margin-right:auto}
input{accent-color:var(--acc);cursor:pointer}
button,select{color:white;background:transparent;border:none;display:grid;place-items:center;padding:7px;border-radius:7px;cursor:pointer;transition:background .1s,transform .12s;font-size:13px}
option{background:#17212b}
button:hover,select:hover{background:#ffffff24}button:active{transform:scale(.94)}
.replay{top:50%;left:50%;translate:-50% -50%;background:#171d29de;padding:12px 20px}
aside{right:2%;bottom:106px;flex-direction:column;align-items:stretch;padding:15px;gap:12px}
label{display:flex;align-items:center;gap:10px}
.idle:not(:has(:focus-visible)) header:not(:hover),.idle:not(:has(:focus-visible)) footer:not(:hover)>:not(.captions),.idle:not(:has(:focus-visible)) footer:not(:hover) :deep(.captions>button){opacity:0;pointer-events:none}.idle:not(:has(:focus-visible)) footer:not(:hover){background:transparent;pointer-events:none}
@media(max-width:700px){.volume{display:none}footer{gap:2px}button{padding:5px}}
@media(prefers-reduced-motion:reduce){*{transition:none}}
</style>
