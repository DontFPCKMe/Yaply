<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import Icon from '../console/components/Icon.vue'
import type { TransferManifest } from '../core/md3-split-files'
import type { TransferJob } from '../../transfer-store'
const props=defineProps<{manifest?:TransferManifest;job?:TransferJob;message?:any}>()
const ctx=inject<any>('ctx'),service=ctx.transfers,expanded=ref(false),busy=ref(false),error=ref('')
const metric=computed(()=>props.job?service.metrics(props.job):{loaded:0,speed:0,progress:0,eta:0,active:0})
const label=computed(()=>({staging:'正在暂存并计算校验值',ready:props.job?.direction==='upload'?'等待上传':'等待下载',running:props.job?.direction==='upload'?'正在上传':'正在下载',paused:'已暂停',failed:'需要重试',complete:props.job?.direction==='upload'?'已发送':'已下载并校验',canceled:'已取消',merging:'正在合并文件',verifying:'正在校验文件'}[props.job?.status]||'大文件 · 分块传输'))
function size(n:number){const units=['B','KB','MB','GB','TB'];let i=0;while(n>=1024&&i<4){n/=1024;i++}return `${n.toFixed(i?1:0)} ${units[i]}`}
async function action(fn:()=>Promise<any>){if(busy.value)return;busy.value=true;error.value='';try{await fn()}catch(e:any){error.value=e.message}finally{busy.value=false}}
const running=computed(()=>props.job&&['running','staging','merging','verifying'].includes(props.job.status))
const md3=computed(()=>props.manifest?.format==='md3'||!!props.message?.splitFile)
const finishedParts=computed(()=>props.job?.parts.filter(p=>props.job?.direction==='download'?p.downloaded:md3.value?p.uploaded:p.sent).length||0)
</script>
<template>
  <article class="split-card" :class="{failed:job?.status==='failed'}" data-ui-component="split-file-card" @click.stop @contextmenu.stop>
    <div class="split-heading"><div class="split-icon"><Icon name="file" :size="23" /></div><div class="split-title"><strong :title="manifest?.name || message?.splitFile?.name">{{manifest?.name || message?.splitFile?.name}}</strong><span v-if="manifest">{{size(manifest.size)}} · {{manifest.count}} 个分块</span><span v-else>大文件 · .splitfiles</span></div><button v-if="manifest" class="ghost small" :aria-expanded="expanded" aria-label="传输详情" @click="expanded=!expanded"><Icon name="more" :size="18" /></button></div>
    <div v-if="manifest" class="split-state"><span>{{label}}</span><span v-if="metric.speed">{{size(metric.speed)}}/s</span><span v-else-if="job?.status==='complete' && job.direction==='download'">{{manifest.sha256?'SHA-256':'七牛 ETag'}} ✓</span></div>
    <div v-if="job" class="split-progress" role="progressbar" aria-label="文件传输进度" :aria-valuenow="Math.round((job.status==='complete'?1:metric.progress)*100)" aria-valuemin="0" aria-valuemax="100"><span :style="{ transform: `scaleX(${job.status==='complete'?1:metric.progress})` }" /></div>
    <div v-if="running && manifest" class="split-state dim"><span>{{size(metric.loaded)}} / {{size(manifest.size)}}</span><span v-if="metric.eta">约 {{metric.eta<60?metric.eta+' 秒':Math.ceil(metric.eta/60)+' 分钟'}}</span></div>
    <p v-if="error||job?.error" class="split-error" role="status">{{error||job?.error}}</p>
    <div class="split-actions">
      <template v-if="job">
        <button v-if="running" class="ghost small" @click="action(()=>service.pause(job))">暂停</button>
        <button v-else-if="!['complete','canceled'].includes(job.status)" class="small" :disabled="busy||service.state.discovering" @click="action(()=>service.resume(job))">{{job.status==='failed'?'重试':job.direction==='download'&&job.status==='ready'?'下载文件':'继续'}}</button>
        <button v-if="!['complete','canceled'].includes(job.status)" class="ghost small" @click="action(()=>service.pause(job,true))">取消</button>
        <button v-if="job.status==='complete' || (job.status==='canceled' && job.direction==='download')" class="ghost small" :disabled="busy||service.state.discovering" @click="action(()=>service.downloadCopy(job))">{{job.direction==='upload'?'下载副本':'重新下载'}}</button>
        <button v-if="job.output" class="small" :disabled="busy" @click="action(()=>service.open(job,true))">打开文件</button>
        <button v-if="job.output" class="ghost small" :disabled="busy" @click="action(()=>service.open(job))">所在文件夹</button>
        <span v-if="service.state.discovering&&busy" class="dim small">正在查找分块索引…</span>
      </template>
      <button v-else class="small" :disabled="busy||!message" @click="action(()=>md3?service.openMd3(message):service.ensureDownload(manifest,message))">{{busy?'正在读取清单…':'下载文件'}}</button>
    </div>
    <Transition name="split-details"><div v-if="expanded && manifest" class="split-details">
      <span>{{md3?'.splitfiles':'YH LaoDa'}} · {{size(manifest.chunkSize)}}/块</span><span v-if="job">当前并行 {{metric.active}} · 已{{job.direction==='upload'?'上传':'下载'}} {{finishedParts}}/{{manifest.count}}</span>
      <span v-if="job?.direction==='download'&&!md3">索引 {{job.parts.length}}/{{manifest.count}}</span><code v-if="manifest.sha256">SHA-256 {{manifest.sha256}}</code><code v-if="manifest.md5">MD5 {{manifest.md5}}</code><code>ID {{manifest.id}}</code>
      <button v-if="job?.direction==='download'&&!md3&&!running&&job.status!=='complete'" class="ghost small" :disabled="busy||service.state.discovering" @click="action(()=>service.discover(job))">重新查找分块索引</button>
      <span v-if="job?.cacheCleared" class="dim">传输缓存已自动清理</span><span v-if="job?.cacheError" class="split-error">{{job.cacheError}}</span>
      <span v-if="job?.output" class="dim">{{job.output}}</span>
    </div></Transition>
  </article>
</template>
<style scoped>
.split-card{width:340px;max-width:100%;box-sizing:border-box;padding:15px;border:1px solid var(--line);border-radius:var(--radius,12px);background:var(--card);color:var(--fg);display:grid;gap:10px;text-align:left;animation:split-in 180ms var(--ease-out,cubic-bezier(0.23,1,0.32,1))}
.split-heading{display:flex;align-items:center;gap:11px;min-width:0}.split-icon{width:43px;height:43px;flex-shrink:0;display:grid;place-items:center;border-radius:12px;background:color-mix(in srgb,var(--acc) 13%,transparent);color:var(--acc)}.split-title{flex:1;min-width:0;display:grid;gap:5px}.split-title strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}.split-title span,.split-state{font-size:11px;color:var(--fg2)}.split-state{display:flex;justify-content:space-between;gap:10px}.split-state:first-of-type{color:var(--fg)}.split-progress{height:5px;border-radius:8px;overflow:hidden;background:var(--card2)}.split-progress span{display:block;height:100%;background:var(--acc);transform-origin:left;transition:transform 200ms linear}.split-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.split-details{display:grid;gap:8px;font-size:11px;border-top:1px solid var(--line);padding-top:10px;overflow-wrap:anywhere}.split-details code{font-size:10px;white-space:normal}.split-error{font-size:11px;color:var(--warn,#d76542);margin:0;overflow-wrap:anywhere}.failed{border-color:var(--warn,#d76542)}.split-details-enter-active,.split-details-leave-active{transition:opacity 160ms var(--ease-out,cubic-bezier(0.23,1,0.32,1)),transform 160ms var(--ease-out,cubic-bezier(0.23,1,0.32,1))}.split-details-enter-from,.split-details-leave-to{opacity:0;transform:translateY(-4px)}@keyframes split-in{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}@media(prefers-reduced-motion:reduce){.split-card{animation:none}.split-progress span,.split-details-enter-active,.split-details-leave-active{transition:none}}
</style>
