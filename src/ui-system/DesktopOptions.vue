<script setup lang="ts">
import { ref } from 'vue'
import { fontName, localFont } from './local-font'
const fontError = ref(''), importing = ref(false)
const input = ref<HTMLInputElement>()
async function change(file?: File | null) {
  if (file === undefined) return
  importing.value = true
  fontError.value = ''
  try { await localFont(file) }
  catch { fontError.value = '无法读取或保存字体，请检查文件格式、大小和剩余空间。' }
  finally { importing.value = false; if (input.value) input.value.value = '' }
}
</script>
<template>
  <section class="yh-ui-card" data-setting-id="local-font">
    <h3>界面字体</h3>
    <div class="font-line"><span :title="fontName">{{ fontName || '系统默认' }}</span>
      <input ref="input" hidden type="file" accept=".ttf,.otf,.woff,.woff2" @change="change(input?.files?.[0])">
      <div class="font-actions"><button :disabled="importing" @click="input?.click()">{{ fontName ? '更换字体' : '导入字体' }}</button>
      <button v-if="fontName" :disabled="importing" @click="change(null)">恢复默认字体</button></div>
    </div>
    <p>TTF、OTF、WOFF、WOFF2，最大 32 MiB。字体只保存在本机，随方案切换保留。</p>
    <p v-if="fontError" role="alert">{{ fontError }}</p>
  </section>
</template>
<style scoped>
.yh-ui-card{container-type:inline-size;min-width:0}
.font-line{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px}
.font-line span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.font-line input[hidden]{display:none!important}
.font-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.font-actions button{min-height:34px;font-size:13px;transition:transform .15s,background .15s}
.font-actions button:active{transform:scale(.98)}
@container(max-width:440px){.font-line{grid-template-columns:minmax(0,1fr);gap:8px}}
@media(prefers-reduced-motion:reduce){.font-actions button{transition:none;transform:none}}
</style>
