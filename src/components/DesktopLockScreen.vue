<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import Icon from '../console/components/Icon.vue'
import { desktopSecurity, type DesktopSecurityStatus } from '../core/desktop-security'

const emit = defineEmits<{ unlocked: [status: DesktopSecurityStatus] }>()
const props = defineProps<{ status?: DesktopSecurityStatus; startupError?: string }>()
const upgrade = ref(!!props.status?.needsUpgrade)
const pin = ref('')
const confirmation = ref('')
const error = ref('')
const busy = ref(false)
const waitUntil = ref(Date.now() + (props.status?.retryMs || 0))
const now = ref(Date.now())
const seconds = computed(() => Math.max(0, Math.ceil((waitUntil.value - now.value) / 1000)))
const length = computed(() => upgrade.value ? 6 : 4)
const ready = computed(() => !busy.value && pin.value.length >= length.value && (!upgrade.value || confirmation.value.length >= length.value) && !seconds.value)
const input = ref<HTMLInputElement>()
const timer = window.setInterval(() => { now.value = Date.now() }, 250)
onMounted(() => input.value?.focus())
onUnmounted(() => window.clearInterval(timer))

async function submit() {
  if (!ready.value) return
  if (upgrade.value && pin.value !== confirmation.value) { error.value = '两次输入的 PIN 不一致'; return }
  busy.value = true
  error.value = ''
  try {
    const status = await desktopSecurity({ action: upgrade.value ? 'setPin' : 'unlock', pin: pin.value })
    if (!status.locked) { emit('unlocked', status); return }
    upgrade.value = status.needsUpgrade
  } catch (reason) {
    error.value = String(reason instanceof Error ? reason.message : reason)
    const status = await desktopSecurity({ action: 'status' }).catch(() => undefined)
    if (status) waitUntil.value = Date.now() + status.retryMs
  } finally {
    pin.value = ''
    confirmation.value = ''
    busy.value = false
    input.value?.focus()
  }
}

const repairable = computed(() => props.startupError?.startsWith('旧版 JSON 文件损坏：'))
const confirming = ref(false)
async function repair() {
  if (busy.value || !repairable.value) return
  if (!confirming.value) { confirming.value = true; return }
  busy.value = true
  try {
    await desktopSecurity({ action: 'repairLegacy' })
    reload()
  } catch (reason) {
    error.value = String(reason instanceof Error ? reason.message : reason)
    confirming.value = false
    busy.value = false
  }
}

function reload() { location.reload() }

function tap(digit: string) {
  if (busy.value || seconds.value || pin.value.length >= 12) return
  pin.value += digit
}
</script>

<template>
  <main class="desktop-lock">
    <section class="lock-panel" aria-labelledby="desktop-lock-title">
      <span class="lock-icon"><Icon name="lock" :size="24" /></span>
      <h1 id="desktop-lock-title">{{ startupError ? '安全存储暂不可用' : upgrade ? '更新锁屏 PIN' : '设备已锁定' }}</h1>
      <template v-if="startupError">
        <p role="alert">{{ startupError }}</p>
        <div class="recovery">
          <p v-if="repairable">仅移除上面列出的文件，原目录保留 .damaged 备份。其余数据继续迁移。请先关闭旧版客户端。</p>
          <p v-if="error" class="lock-error" role="alert">{{ error }}</p>
          <button v-if="repairable && !error" class="remove" :disabled="busy" @click="repair">
            {{ busy ? '正在重新校验…' : confirming ? '确认移除并重试' : '一键清理损坏文件' }}
          </button>
          <button class="primary" :disabled="busy" @click="confirming ? confirming = false : reload()">{{ confirming ? '取消' : '重新检查' }}</button>
        </div>
      </template>
      <form v-else class="lock-form" @submit.prevent="submit">
        <p>{{ upgrade ? '旧 PIN 已验证。请设置 6–12 位数字 PIN 后继续。' : '输入本机 PIN，解锁后继续聊天。' }}</p>
        <input ref="input" v-model="pin" :aria-label="upgrade ? '新 PIN' : '锁屏 PIN'" type="password" inputmode="numeric"
               :autocomplete="upgrade ? 'new-password' : 'current-password'" maxlength="12" pattern="[0-9]+" :readonly="busy"
               :placeholder="upgrade ? '6–12 位数字 PIN' : '锁屏 PIN'" />
        <input v-if="upgrade" v-model="confirmation" aria-label="确认 PIN" type="password" inputmode="numeric"
               autocomplete="new-password" maxlength="12" pattern="[0-9]+" :readonly="busy" placeholder="再次输入新 PIN" />
        <div v-else class="lock-pad" aria-label="数字键盘">
          <button v-for="n in [1,2,3,4,5,6,7,8,9]" :key="n" type="button" :disabled="busy || !!seconds" @click="tap(String(n))">{{ n }}</button>
          <button type="button" :disabled="busy || !pin" @click="pin = ''">清空</button>
          <button type="button" :disabled="busy || !!seconds" @click="tap('0')">0</button>
          <button type="button" aria-label="退格" :disabled="busy || !pin" @click="pin = pin.slice(0, -1)"><Icon name="undo" :size="18" /></button>
        </div>
        <p v-if="error" class="lock-error" role="alert">{{ error }}</p>
        <button type="submit" class="primary" :disabled="!ready">{{ seconds ? `等待 ${seconds} 秒` : busy ? '验证中…' : upgrade ? '保存并解锁' : '解锁' }}</button>
      </form>
    </section>
  </main>
</template>

<style scoped>
.desktop-lock {
  position: fixed;
  inset: 0;
  padding: 20px;
  display: grid;
  place-items: center;
  overflow: auto;
  background: var(--bg);
  color: var(--fg);
}
.lock-panel {
  width: min(100%, 364px);
  padding: 26px 24px 24px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--card);
  box-shadow: var(--shadow);
  text-align: center;
  animation: lock-in 160ms cubic-bezier(0.16, 1, 0.3, 1);
}
.lock-icon {
  display: inline-grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: 12px;
  background: var(--acc-soft);
  color: var(--link, var(--acc));
  border: 1px solid color-mix(in srgb, var(--acc) 22%, var(--line));
}
.lock-panel h1 { margin: 12px 0 6px; font-size: 18px; font-weight: 600; letter-spacing: -0.015em; }
.recovery { display: grid; gap: 10px; margin-top: 16px; }
.recovery p { font-size: 13px; text-align: left; }
.lock-panel button.remove { color: #ffffff; background: var(--err); border-color: transparent; }
.lock-panel p { overflow-wrap: anywhere; line-height: 1.55; margin: 4px 0; color: var(--fg2); font-size: 13px; }
.lock-form { display: grid; gap: 12px; margin-top: 6px; }
.lock-form input {
  width: 100%;
  height: 38px;
  color: var(--fg);
  background: var(--card2);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 0 12px;
  text-align: center;
  font-size: 15px;
  letter-spacing: 0.16em;
  font-variant-numeric: tabular-nums;
}
.lock-form input:focus {
  background: var(--card);
  border-color: var(--acc);
  box-shadow: 0 0 0 3px var(--acc-soft);
}
.lock-pad { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.lock-panel button {
  display: grid;
  place-items: center;
  min-height: 36px;
  border-radius: 8px;
  background: var(--card2);
  color: var(--fg);
  border: 1px solid var(--line);
  box-shadow: none;
  font-variant-numeric: tabular-nums;
  transition:
    background-color 140ms cubic-bezier(0.16, 1, 0.3, 1),
    border-color 140ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
}
.lock-panel button:enabled:hover { background: color-mix(in srgb, var(--fg) 8%, var(--card2)); border-color: var(--line2); }
.lock-panel button.primary {
  background: var(--acc);
  color: var(--on-acc, #ffffff);
  border-color: transparent;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
  padding: 0 15px;
  min-height: 38px;
  font-weight: 550;
  justify-self: stretch;
}
.lock-panel button.primary:enabled:hover { background: var(--acc2); }
.lock-panel button:enabled:active { transform: scale(0.97); }
.lock-panel button:disabled { opacity: 0.45; }
.lock-panel .lock-error { color: var(--err); font-size: 12.5px; }
@keyframes lock-in { from { opacity: 0; transform: scale(0.98) translateY(6px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .lock-panel, .lock-panel button { animation: none; transition: none; } }
</style>
