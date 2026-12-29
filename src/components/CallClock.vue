<script setup lang="ts">
import {ref,onBeforeUnmount,watch} from 'vue'
const props=defineProps<{since:number}>()
const duration=ref('')
let timer:ReturnType<typeof setInterval>
function tick(){
  const seconds=Math.max(0,Math.floor((Date.now()-props.since)/1000))
  duration.value=[...(seconds>=3600?[Math.floor(seconds/3600)]:[]),Math.floor(seconds/60)%60,seconds%60]
    .map(n=>String(n).padStart(2,'0')).join(':')
}
watch(()=>props.since,()=>{clearInterval(timer); tick(); timer=setInterval(tick,1000)},{immediate:true})
onBeforeUnmount(()=>clearInterval(timer))
</script>
<template><time class="call-clock" aria-label="通话时长">{{ duration }}</time></template>
<style scoped>
.call-clock{font-size:12px;font-variant-numeric:tabular-nums;color:var(--fg);white-space:nowrap}
</style>
