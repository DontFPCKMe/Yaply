<script setup lang="ts">
import { inject, ref, watch } from 'vue'
const ctx = inject<any>('ctx'), lock = ctx.lock
const oldPin = ref(''), changing = ref(false)
const pin = ref(''), repeat = ref(''), minutes = ref(lock.state.preferences.blurMinutes || 5), error = ref('')
const busy = ref(false)
const desktop = lock.desktop
const pinLength = desktop ? 12 : 6
const requirement = desktop ? '6–12 位数字 PIN' : '4–6 位数字 PIN'
watch(() => lock.state.preferences.blurMinutes, value => { if (value > 0) minutes.value = value })
async function save(patch: any) {
  try { error.value = ''; await lock.setAutoLock(patch) }
  catch (e) { error.value = String(e instanceof Error ? e.message : e) }
}
async function createPin() {
  if (busy.value) return
  const pattern = desktop ? /^\d{6,12}$/ : /^\d{4,6}$/
  if (pin.value !== repeat.value || !pattern.test(pin.value)) {
    error.value = '请填写两次相同的 ' + requirement
    return
  }
  busy.value = true
  try {
    if (!desktop && lock.state.hasPin && !(await lock.checkPin(oldPin.value))) { error.value = '原 PIN 不正确'; return }
    if (await lock.setPin(pin.value, oldPin.value || undefined)) {
      pin.value = ''; repeat.value = ''; changing.value = false; error.value = ''
      ctx.ui?.toast?.('锁定 PIN 已设置', 'success')
    }
  } catch (e) { error.value = String(e instanceof Error ? e.message : e) }
  finally { oldPin.value = ''; busy.value = false }
}
function toggleChange() {
  changing.value = !changing.value
  pin.value = ''; repeat.value = ''; oldPin.value = ''; error.value = ''
}
</script>
<template>
  <div class="auto-lock-settings">
    <button v-if="lock.state.hasPin" class="ghost small" :disabled="busy" @click="toggleChange">{{ changing ? '取消修改' : '修改 PIN' }}</button>
    <form v-if="!lock.state.hasPin || changing" class="pin-fields" @submit.prevent="createPin">
      <input v-if="lock.state.hasPin" v-model="oldPin" type="password" inputmode="numeric" :maxlength="pinLength"
             autocomplete="current-password" aria-label="原 PIN" placeholder="原 PIN" :disabled="busy" />
      <input v-model="pin" type="password" inputmode="numeric" :maxlength="pinLength" autocomplete="new-password"
             aria-label="设置锁定 PIN" :placeholder="requirement" :disabled="busy" />
      <input v-model="repeat" type="password" inputmode="numeric" :maxlength="pinLength" autocomplete="new-password"
             aria-label="确认锁定 PIN" placeholder="再次输入 PIN" :disabled="busy" />
      <button class="ghost small" type="submit" :disabled="busy">{{ busy ? '保存中…' : '设置 PIN' }}</button>
    </form>
    <p v-if="desktop" class="dim small">设置 PIN 后，每次启动都需解锁。锁定期间暂停聊天连接和本地机器人。请妥善保存 PIN。</p>
    <label v-else class="auto-lock-row"><span>软件启动时锁定</span><input type="checkbox" :disabled="!lock.state.hasPin" :checked="lock.state.preferences.startup" @change="save({ startup: ($event.target as HTMLInputElement).checked })" /></label>
    <label class="auto-lock-row"><span>反截屏（Windows 桌面版）</span><input type="checkbox" :disabled="!ctx.lock.captureSupported" :checked="lock.state.preferences.captureProtection" @change="save({ captureProtection: ($event.target as HTMLInputElement).checked })" /></label>
    <p class="dim small">反截屏对支持的系统截图与录屏工具隐藏窗口内容，无法阻止外部拍摄。锁定期间暂停消息 Toast，并清除已有消息通知；解锁后恢复新通知。</p>
    <label class="auto-lock-row"><span>最小化时锁定</span><input type="checkbox" :disabled="!lock.state.hasPin" :checked="lock.state.preferences.minimize" @change="save({ minimize: ($event.target as HTMLInputElement).checked })" /></label>
    <label class="auto-lock-row"><span>失去焦点后自动锁定</span><input type="checkbox" :disabled="!lock.state.hasPin" :checked="lock.state.preferences.blurMinutes > 0" @change="save({ blurMinutes: ($event.target as HTMLInputElement).checked ? minutes : 0 })" /></label>
    <label v-if="lock.state.preferences.blurMinutes > 0" class="auto-lock-row"><span>失去焦点后等待（分钟）</span><input v-model.number="minutes" aria-label="失焦锁定等待分钟数" type="number" min="1" max="1440" step="1" @change="minutes = Math.max(1, Math.min(1440, Math.round(Number(minutes) || 1))); save({ blurMinutes: minutes })" /></label>
    <p class="dim small">返回软件会取消未到期的计时；已超过等待时间则保持锁定。浏览器版本在页面隐藏时按最小化处理。</p><p v-if="error" class="err small" role="alert">{{ error }}</p>
  </div>
</template>
<style scoped>
.auto-lock-row { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 10px 0; font-size: 13px; }
.auto-lock-row input[type=number] { width: 85px; }.pin-fields { margin-top: 8px; display: flex; flex-wrap: wrap; gap: 8px; }.pin-fields input { min-width: 100px; width: 150px; }.auto-lock-settings p { line-height: 1.7; }
.auto-lock-settings button, .auto-lock-settings input { transition: background-color .16s, transform .16s; }
.auto-lock-settings button:enabled:active { transform: scale(.98); }
@media (prefers-reduced-motion: reduce) { .auto-lock-settings button, .auto-lock-settings input { transition: none; } }
</style>
