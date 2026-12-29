<script setup lang="ts">
import {preparing} from '../core/offline-speech'
import {computed,inject,ref} from 'vue'
import {transcriptKey,transcript,startTranscript,dismissTranscript} from '../core/voice-text'
const props=defineProps<{msg:any,src:string}>()
const ctx=inject<any>('ctx')
const id=computed(()=>transcriptKey(ctx,props.msg,props.src))
const job=computed(()=>transcript(id.value))
const busy=computed(()=>['loading','recognizing'].includes(job.value?.phase))
const copied=ref(false)
function retry(){
  dismissTranscript(id.value)
  void startTranscript(id.value,props.src)
}
async function copy(){
  try{
    await navigator.clipboard.writeText(job.value.text)
    copied.value=true
    setTimeout(()=>copied.value=false,1400)
  }catch{ctx.ui.toast('请选中文字后复制','warn')}
}
</script>
<template>
  <Transition name="voice">
    <section v-if="job" class="voice-text" @click.stop>
      <div class="inside">
        <header>
          <span class="wave" :class="{busy}" aria-hidden="true"><i v-for="n in 5" :key="n" :style="{animationDelay:(-n*.14)+'s'}"></i></span>
          <span role="status">{{job.phase==='loading'?'读取语音…':busy && preparing?'准备语音包，首次约 48 MB…':busy?'离线识别中'+(job.progress?' '+job.progress+'%':'…'):job.phase==='done'?'语音转文字':'识别失败'}}</span>
          <button v-if="job.phase==='failed'" @click="retry">重试</button>
          <button v-if="job.phase==='done'" @click="copy">{{copied?'已复制':'复制'}}</button>
          <button @click="dismissTranscript(id)">{{busy?'取消':'收起'}}</button>
        </header>
        <Transition name="words" mode="out-in"><p v-if="job.text" :key="job.phase==='failed'?1:0">{{job.text}}</p></Transition>
      </div>
    </section>
  </Transition>
</template>
<style scoped>
.voice-text{display:grid;grid-template-rows:1fr;width:min(300px,100%);max-width:100%;white-space:normal}
.inside{overflow:hidden;min-height:0}
header{display:flex;gap:6px;align-items:center;font-size:12px;margin-top:7px;padding-top:7px;border-top:1px solid color-mix(in srgb,currentColor 15%,transparent)}
[role=status]{flex:1;opacity:.82}
button{border:0;background:transparent;color:inherit;cursor:pointer;padding:4px 6px;border-radius:7px;font:inherit;transition:background .16s,transform .16s}
button:hover{background:color-mix(in srgb,currentColor 12%,transparent)}
button:active{transform:scale(.92)}
p{user-select:text;cursor:text;margin:6px 0 2px;line-height:1.55;overflow-wrap:anywhere}
.wave{display:flex;gap:2px;align-items:center;height:16px}
.wave i{width:2px;height:6px;border-radius:3px;background:currentColor}
.wave i:nth-child(even){height:10px}.wave i:nth-child(3){height:14px}
.busy i{animation:listen .72s ease-in-out infinite alternate}
@keyframes listen{from{transform:scaleY(.35)}to{transform:scaleY(1.1)}}
.voice-enter-active,.voice-leave-active,.words-enter-active,.words-leave-active{transition:opacity .19s,transform .22s,grid-template-rows .22s}
.voice-enter-from,.voice-leave-to,.words-enter-from,.words-leave-to{opacity:0;transform:translateY(-4px);grid-template-rows:0fr}
@media(prefers-reduced-motion:reduce){*,.busy i{transition:none!important;animation:none!important}}
</style>
