<script setup lang="ts">
import { inject, ref } from 'vue'
import {saveUploadLimit,uploadLimit} from '../core/upload-limit'
const attachments=ref(uploadLimit())
import SplitFileCard from './SplitFileCard.vue'
const ctx=inject<any>('ctx'),service=ctx.transfers,busy=ref(false),error=ref('')
async function save(){error.value='';try{await service.saveSettings({...service.state.settings})}catch(e:any){error.value=e.message}}
async function clean(){busy.value=true;error.value='';try{for(const j of [...service.state.jobs])if(['complete','canceled'].includes(j.status))await service.clear(j)}catch(e:any){error.value=e.message}finally{busy.value=false}}
</script>
<template>
  <div v-if="service" class="transfer-settings" data-setting-id="split-transfers">
    <label><span>同时上传附件数</span><select v-model.number="attachments" @change="saveUploadLimit(attachments)"><option v-for="n in 6" :key="n" :value="n">{{n}} 个</option></select></label>
    <p class="dim small">每批普通附件并行上传，按选择顺序发送。下一批生效。超过 40 MiB 的文件由下方大文件任务设置管理。</p>
    <p class="dim small">超过 40 MiB 的附件自动分块。上传完成后，会话中只发送一个 .splitfiles 文件，Yhchat MD3 可以直接下载并合并。</p>
    <p v-if="!service.state.available" class="error">{{service.state.error||'请先登录 Windows 客户端以使用大文件传输。'}}</p>
    <label><span>自动分块发送大文件</span><input type="checkbox" v-model="service.state.settings.enabled" @change="save" /></label>
    <label><span>新任务分块大小</span><select v-model.number="service.state.settings.chunkMiB" @change="save"><option v-for="n in [1,2,4,8,16,32,40]" :value="n" :key="n">{{n}} MiB</option></select></label>
    <label><span>自动调整并发</span><input type="checkbox" v-model="service.state.settings.autoConcurrency" @change="save" /></label>
    <label><span>分片上传并发上限</span><input type="number" min="1" max="8" v-model.number="service.state.settings.uploadConcurrency" @change="save" /></label>
    <label><span>下载并发上限</span><input type="number" min="1" max="8" v-model.number="service.state.settings.downloadConcurrency" @change="save" /></label>
    <p class="dim small">自动模式会逐步提高并发，遇到失败后降低。分块缓冲按每个方向最多 64 MiB 限制并发；设置上限可即时生效。</p>
    <label><span>同时运行的大文件数</span><input type="number" min="1" max="4" v-model.number="service.state.settings.maxTasks" @change="save" /></label>
    <label><span>每个方向平均带宽上限（MiB/s，0 不限）</span><input type="number" min="0" max="1024" step="0.5" v-model.number="service.state.settings.bandwidthMiB" @change="save" /></label>
    <label><span>保留下载断点</span><input type="checkbox" v-model="service.state.settings.resume" @change="save" /></label>
    <label><span>传完文件自动清除缓存</span><input type="checkbox" v-model="service.state.settings.autoClearCache" @change="save" /></label>
    <p class="dim small">默认关闭。开启后，上传完成或下载合并校验成功后自动清理暂存原文件与分块缓存，保留已合并文件和传输记录；暂停或失败的任务保留断点。</p>
    <label><span>额外校验旧协议文件 MD5</span><input type="checkbox" v-model="service.state.settings.verify" @change="save" /></label>
    <p class="dim small">.splitfiles 下载时逐块校验七牛 ETag 并核对合并大小。旧协议使用 SHA-256。重启与账号切换后任务暂停，点击继续可恢复。关闭断点后，下次登录会清除未完成的下载块。</p>
    <label><span>自动下载识别到的大文件</span><input type="checkbox" v-model="service.state.settings.autoDownload" @change="save" /></label>
    <p class="dim small">默认由你点击下载；开启后可能自动下载数 GB 文件。下载目录与上方设置共用，合并时保留同名文件。</p>
    <p v-if="error" class="error" role="status">{{error}}</p>
    <div class="transfer-task-head"><strong>传输任务 · {{service.state.jobs.length}}</strong><button class="ghost small" :disabled="busy" @click="clean">清理已完成与已取消缓存</button></div>
    <div class="transfer-tasks"><SplitFileCard v-for="j in service.state.jobs.filter(j=>j.manifest)" :key="j.key" :manifest="j.manifest" :job="j" /></div>
    <div v-for="j in service.state.jobs.filter(j=>!j.manifest)" :key="j.key" class="staging"><span>{{j.name}} · {{j.status==='failed'?j.error:'正在暂存并计算校验值'}}</span><button class="ghost small" @click="service.pause(j,true)">取消</button></div>
  </div>
</template>
<style scoped>
.transfer-settings{display:grid;gap:14px}.transfer-settings>label{display:flex;align-items:center;justify-content:space-between;gap:20px;font-size:13px}.transfer-settings input[type=number]{width:80px}.transfer-settings :is(input[type=number],select){padding:6px 9px;color:var(--fg);background:var(--card2);border:1px solid var(--line);border-radius:6px}.transfer-settings p{margin:0;line-height:1.6}.transfer-task-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:16px}.transfer-tasks{display:flex;flex-wrap:wrap;gap:12px}.error{color:var(--warn)}.staging{display:flex;gap:8px;justify-content:space-between;overflow-wrap:anywhere}
</style>
