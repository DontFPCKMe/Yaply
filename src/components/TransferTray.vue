<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import UiNode from '../ui-system/UiNode.vue'
import SplitFileCard from './SplitFileCard.vue'
const ctx=inject<any>('ctx'),open=ref(false)
const jobs=computed(()=>ctx.transfers?.state.jobs.filter((j:any)=>!['complete','canceled'].includes(j.status))||[])
</script>
<template><UiNode v-if="jobs.length" id="file-transfers" label="文件传输" home="chat-main" :accepts="false" class="transfer-tray"><button class="ghost small transfer-summary" :aria-expanded="open" @click="open=!open"><span>文件传输 · {{jobs.length}}</span><span>{{open?'收起':'查看任务'}}</span></button><div v-if="open" class="transfer-list"><template v-for="j in jobs" :key="j.key"><SplitFileCard v-if="j.manifest" :manifest="j.manifest" :job="j"/><div v-else class="transfer-staging">{{j.name}} · {{j.error||'正在暂存与计算校验值'}}<button class="ghost small" @click="ctx.transfers.pause(j,true)">取消</button></div></template></div></UiNode></template>
<style scoped>.transfer-tray{flex:0 0 auto;max-height:45%;overflow:auto;border-top:1px solid var(--line);background:var(--card);z-index:2}.transfer-summary{display:flex;justify-content:space-between;width:100%;padding:8px 14px}.transfer-list{display:flex;flex-wrap:wrap;gap:10px;padding:10px}.transfer-staging{font-size:12px;display:flex;gap:8px;align-items:center}</style>
