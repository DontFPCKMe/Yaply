<script setup lang="ts">
import { inject, ref, onMounted } from 'vue'
import KCard from '../console/components/KCard.vue'
const ctx = inject<any>('ctx')
const invoke = (window as any).__TAURI__?.core?.invoke
const mode = ref<number>(), busy = ref(false), error = ref('')
async function tray(bit = 0) {
  busy.value = true
  error.value = ''
  try { mode.value = await invoke('tray_preferences', { mode: bit ? (mode.value || 0) ^ bit : null }) }
  catch { error.value = '无法读取或保存托盘设置，请检查客户端版本和系统托盘。' }
  finally { busy.value = false }
}
onMounted(() => { if (invoke) void tray() })
</script>
<template>
  <KCard v-if="invoke" title="系统托盘" class="mt" data-setting-id="tray">
    
    <button v-for="(label,index) in ['关闭窗口时隐藏到托盘','最小化时隐藏到托盘']" :key="label" class="tray-row"
      role="switch" :aria-checked="!!((mode || 0) & (index+1))" :disabled="busy || mode === undefined" @click="tray(index+1)">
      {{ label }}<i aria-hidden="true"/>
    </button>
    <p class="dim small">隐藏后保留收信和通知，停止通话、机器人、语音识别及分块传输。单击托盘图标恢复，右键选择“退出”完全关闭。</p>
    <p class="dim small" v-if="ctx.ui?.state.notificationMode === 'in-app'">当前仅在应用内提醒。需要桌面弹窗时，请在“通知”中开启系统通知。</p>
    <p class="dim small" v-if="error" role="alert">{{ error }}</p>
  </KCard>
</template>
<style scoped>
.tray-row{align-items:center;text-align:left;gap:12px;transition:background .15s,transform .14s}
.tray-row:hover{background:var(--card2)}
.tray-row:active{transform:scale(.99)}
.tray-row i{flex:none}
button.tray-row{display:flex;justify-content:space-between;width:100%;padding:10px 4px;background:transparent;color:var(--fg);border:none;font-size:14px}
.tray-row i{width:34px;height:16px;border-radius:16px;background:var(--fg2);position:relative;transition:background .18s}
.tray-row i:after{content:"";position:absolute;left:-1px;top:-2px;border-radius:50%;width:20px;height:20px;background:var(--card);border:2px solid var(--fg2);box-sizing:border-box;transition:transform .18s,border-color .18s}
.tray-row[aria-checked=true] i{background:var(--acc)}.tray-row[aria-checked=true] i:after{transform:translateX(16px);border-color:var(--acc)}
p[role=alert]{color:var(--fg)}
@media(prefers-reduced-motion:reduce){.tray-row i,.tray-row i:after{transition:none}}
</style>
