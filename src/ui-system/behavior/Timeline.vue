<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {plan, offsets, physical} from './timeline'
const props=defineProps<{motion:any}>()
const emit=defineEmits<{update:[changes:any]}>()
const preview=ref<HTMLElement>(),position=ref(0),playing=ref(false),selected=ref(0),warning=ref('')
const draft=ref<number[]>(),control=ref<number[]>()
const points=computed(()=>draft.value||offsets(props.motion))
const handles=computed(()=>{
 const m=String(props.motion.easing||'').match(/^cubic-bezier\((.*)\)$/)
 const values=m?.[1].split(',').map(Number)
 return control.value||(values?.length===4&&values.every(Number.isFinite)?values:[.2,0,0,1])
})
const path=computed(()=>{
 if(physical(props.motion)){
 const samples=plan(props.motion).samples||[]
 return samples.map((n,i)=>(i?'L':'M')+(12+200*i/(samples.length-1))+','+(132-100*n)).join(' ')
 }
 const [x,y,u,v]=handles.value
 return 'M12 132 C'+[12+200*x,132-100*y,12+200*u,132-100*v,212,32].join(' ')
})
const ms=computed(()=>Math.round(plan(props.motion).duration))
let animation:Animation,frame=0
function stop(){cancelAnimationFrame(frame);animation?.cancel();playing.value=false}
function seek(n:number,run=false){
 stop()
 position.value=Math.min(1,Math.max(0,n))
 if(!preview.value)return
 try{
 const a=plan(props.motion)
 const frames=a.frames.map(f=>Object.fromEntries(Object.entries(f).filter(([k])=>!['position','zIndex','inset','pointerEvents'].includes(k))))
 animation=preview.value.animate(frames,{duration:Math.max(1,a.duration),easing:a.easing,fill:'both'})
 animation.pause();animation.currentTime=position.value*Math.max(1,a.duration)
 warning.value=''
 if(!run||matchMedia('(prefers-reduced-motion:reduce)').matches)return
 animation.play();playing.value=true
 const tick=()=>{position.value=Number(animation.currentTime)/Math.max(1,a.duration)
 if(animation.playState==='running')frame=requestAnimationFrame(tick);else playing.value=false}
 frame=requestAnimationFrame(tick)
 }catch{warning.value='当前帧或曲线无效，无法预览'}
}
function toggle(){seek(position.value>=.999?0:position.value,!playing.value)}
watch(()=>props.motion,()=>{selected.value=Math.min(selected.value,points.value.length-1);seek(position.value)},{immediate:true,flush:'post'})
onBeforeUnmount(stop)
const round=(n:number)=>Math.round(n*1000)/1000
function move(e:PointerEvent,i:number,curve:boolean){
 const el=e.currentTarget as HTMLElement
 if(!el.hasPointerCapture(e.pointerId))return
 const box=el.parentElement!.getBoundingClientRect()
 const x=(e.clientX-box.left)/box.width,y=(e.clientY-box.top)/box.height
 if(curve){
 const data=[...handles.value]
 data[i]=round(Math.min(1,Math.max(0,(224*x-12)/200)))
 data[i+1]=round(Math.min(1.3,Math.max(-.3,(132-164*y)/100)))
 control.value=data
 }else{
 const data=[...points.value]
 if(!i||i===data.length-1)return
 data[i]=round(Math.max(data[i-1]+.005,Math.min(data[i+1]-.005,x)))
 draft.value=data;seek(data[i])
 }
}
function begin(e:PointerEvent,i:number,curve=false){
 if(e.button!==0)return
 const el=e.currentTarget as HTMLElement
 el.setPointerCapture(e.pointerId)
 if(!curve){selected.value=i;seek(points.value[i])}
}
function commit(){
 if(control.value)emit('update',{easing:'cubic-bezier('+control.value.join(',')+')'})
 if(draft.value)emit('update',{offsets:draft.value})
 discard()
}
function discard(){draft.value=undefined;control.value=undefined}
function edit(add:boolean){
 const frames=[...props.motion.frames],times=[...points.value]
 const i=selected.value
 if(add){
 const j=Math.min(i,frames.length-2),at=round((times[j]+times[j+1])/2)
 if(at-times[j]<.005||times[j+1]-at<.005)return
 frames.splice(j+1,0,{...frames[j]});times.splice(j+1,0,at);selected.value=j+1
 }else{
 if(!i||i>=frames.length-1)return
 frames.splice(i,1);times.splice(i,1);selected.value=i-1
 }
 emit('update',{frames,offsets:times})
}
</script>
<template>
<div class="timeline">
<div class="stage"><span ref="preview">Aa</span></div>
<div class="controls"><button @click="toggle">{{playing?'暂停':'播放'}}</button><button @click="seek(0)">归零</button><output>{{Math.round(position*ms)}} / {{ms}} ms</output></div>
<div class="track" v-if="motion.frames?.length>=2">
 <button v-for="(n,i) in points" :key="i" :class="{picked:selected===i}" :style="{left:n*100+'%'}" :aria-label="'关键帧 '+(i+1)" :title="Math.round(n*ms)+' ms'" @pointerdown="begin($event,i)" @pointermove="move($event,i,false)" @pointerup="commit" @pointercancel="discard" @lostpointercapture="discard" @keydown.enter="selected=i;seek(n)"></button>
</div>
<input type="range" aria-label="动画进度" min="0" max="1000" :value="position*1000" @input="seek(Number(($event.target as HTMLInputElement).value)/1000)">
<div v-if="motion.frames?.length>=2" class="controls"><button @click="edit(true)" :disabled="points.length>=60">插入帧</button><button @click="edit(false)" :disabled="!selected||selected===points.length-1">移除帧</button></div>
<label>运动方式<select :value="physical(motion)?motion.type||'spring':motion.type||'tween'" @change="emit('update',{type:($event.target as HTMLSelectElement).value})"><option value="tween">补间</option><option value="keyframes">关键帧</option><option value="spring">弹簧</option><option value="decay">衰减</option></select></label>
<svg v-if="physical(motion)||['tween','keyframes',undefined].includes(motion.type)" viewBox="0 0 224 164" :aria-label="physical(motion)?'物理位移曲线':'贝塞尔编辑器'">
 <path d="M12 32H212V132H12Z M12 82H212 M112 32V132" stroke="currentColor" opacity=".15" fill="none"/>
 <path :d="path" fill="none" stroke="currentColor" stroke-width="2.5"/>
 <template v-if="!physical(motion)">
 <line v-for="i in [0,2]" :x1="i?212:12" :y1="i?32:132" :x2="12+200*handles[i]" :y2="132-100*handles[i+1]" stroke="currentColor" opacity=".55" stroke-dasharray="3 3"/>
 <circle v-for="i in [0,2]" :cx="12+200*handles[i]" :cy="132-100*handles[i+1]" r="7" fill="currentColor" @pointerdown="begin($event,i,true)" @pointermove="move($event,i,true)" @pointerup="commit" @pointercancel="discard" @lostpointercapture="discard"/>
 </template>
</svg>
<small v-if="warning">{{warning}}</small>
</div>
</template>
<style scoped>
.timeline{display:grid;gap:8px;min-width:0;padding:10px;background:color-mix(in srgb,currentColor 4%,transparent);border-radius:12px}
.stage{display:grid;place-items:center;height:88px;contain:strict;isolation:isolate;overflow:hidden;background:color-mix(in srgb,currentColor 6%,transparent);border-radius:9px}
.stage span{padding:8px 14px;background:#2766c2;color:white;border-radius:12px;font-size:18px;pointer-events:none!important}
.controls,label{display:flex;align-items:center;gap:4px;justify-content:space-between;flex-wrap:wrap}output{font:11px monospace}
.track{position:relative;margin:12px;height:3px;background:color-mix(in srgb,currentColor 20%,transparent)}
.track button{position:absolute;top:50%;transform:translate(-50%,-50%) rotate(45deg);background:var(--bg,#fff);padding:0;width:14px;min-width:0;height:14px;min-height:0;border:2px solid #367be2;border-radius:3px;touch-action:none;cursor:ew-resize}
.track .picked{background:#367be2}svg,input{display:block;width:100%;min-width:0}svg{color:#4084da}circle{touch-action:none;cursor:grab}button,circle{transition:opacity .15s,background .15s}button:hover,circle:hover{opacity:.72}
</style>
