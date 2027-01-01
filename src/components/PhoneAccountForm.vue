<script setup lang="ts">
import { inject, onUnmounted, ref, watch } from 'vue'
import PhoneCaptcha from './PhoneCaptcha.vue'
import { readPhoneCaptcha, validMobile, validSms, type CaptchaAnswer, type PhoneAuthMode, type PhoneCaptcha as Question } from '../core/phone-auth'

const props = defineProps<{ mode: PhoneAuthMode }>()
const emit = defineEmits<{ done: []; busy: [boolean] }>()
const ctx = inject<any>('ctx')
const mobile = ref('')
const code = ref('')
const nickname = ref('')
const inviteCode = ref('')
const consent = ref(false)
const question = ref<Question | null>(null)
const answer = ref<CaptchaAnswer | null>(null)
const sentTo = ref('')
const pending = ref<'captcha' | 'sms' | 'auth' | ''>('')
const remaining = ref(0)
const error = ref('')
const status = ref('')
const controller = new AbortController()
let timer: ReturnType<typeof setInterval> | undefined

function clearQuestion() { question.value = null; answer.value = null }
watch(mobile, () => {
  clearQuestion()
  sentTo.value = ''
  code.value = ''
  status.value = ''
  error.value = ''
})
onUnmounted(() => { controller.abort(); clearInterval(timer) })

function beginCooldown() {
  clearInterval(timer)
  const until = Date.now() + 60000
  remaining.value = 60
  timer = setInterval(() => {
    remaining.value = Math.max(0, Math.ceil((until - Date.now()) / 1000))
    if (!remaining.value) clearInterval(timer)
  }, 500)
}
async function run(action: typeof pending.value, work: () => Promise<void>) {
  if (pending.value) return
  error.value = ''
  status.value = ''
  pending.value = action
  emit('busy', true)
  try { await work() }
  catch (cause: any) {
    if (!controller.signal.aborted) error.value = cause?.message || '操作失败，请重试'
  } finally {
    pending.value = ''
    if (!controller.signal.aborted) emit('busy', false)
  }
}
function checkMobile() {
  if (!validMobile(mobile.value)) throw new Error('请输入 11 位中国大陆手机号')
  if (props.mode === 'register' && !consent.value) throw new Error('请先阅读并同意云湖协议')
}
function getChallenge() {
  void run('captcha', async () => {
    checkMobile()
    clearQuestion()
    const data = await ctx.api.phoneCaptcha(controller.signal)
    const decoded = await readPhoneCaptcha(data)
    if (!controller.signal.aborted) question.value = decoded
  })
}
function sendSms() {
  void run('sms', async () => {
    checkMobile()
    const q = question.value, solution = answer.value
    if (!q || !solution || remaining.value) return
    clearQuestion()
    await ctx.api.sendPhoneCode(mobile.value, q.id, q.type, solution, props.mode, controller.signal)
    if (controller.signal.aborted) return
    sentTo.value = mobile.value
    code.value = ''
    status.value = '短信验证码已发送'
    beginCooldown()
  })
}
function submit() {
  void run('auth', async () => {
    checkMobile()
    if (sentTo.value !== mobile.value) throw new Error('请先获取当前手机号的短信验证码')
    if (!validSms(code.value)) throw new Error('请输入收到的短信验证码')
    await ctx.auth.loginWithPhone(props.mode, mobile.value, code.value, nickname.value.trim(), inviteCode.value.trim())
    code.value = ''
    emit('done')
  })
}
</script>

<template>
  <form class="phone-form" @submit.prevent="submit">
    <label for="account-mobile">手机号</label>
    <input id="account-mobile" v-model.trim="mobile" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="11" placeholder="请输入手机号" :disabled="!!pending" />
    <template v-if="mode === 'register'">
      <div class="registration-fields">
        <div><label for="registration-nickname">昵称（可选）</label><input id="registration-nickname" v-model="nickname" autocomplete="nickname" :disabled="!!pending" /></div>
        <div><label for="registration-invite">邀请码（可选）</label><input id="registration-invite" v-model="inviteCode" autocomplete="off" :disabled="!!pending" /></div>
      </div>
      <div class="phone-consent">
        <input id="registration-consent" v-model="consent" type="checkbox" :disabled="!!pending" />
        <div><label for="registration-consent">我已阅读并同意</label><a href="https://www.yhchat.com/support/agreement" target="_blank" rel="noopener noreferrer">云湖用户协议</a>和<a href="https://www.yhchat.com/support/privacy_policy" target="_blank" rel="noopener noreferrer">隐私政策</a></div>
      </div>
    </template>
    <label for="account-sms">短信验证码</label>
    <div class="sms-row">
      <input id="account-sms" v-model.trim="code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="输入验证码" :disabled="!!pending" />
      <button type="button" class="ghost small" :disabled="!!pending || !!remaining" @click="getChallenge">
        {{ pending === 'captcha' ? '正在获取…' : pending === 'sms' ? '正在发送…' : remaining ? `${remaining} 秒后重发` : question ? '更换验证题目' : '获取验证码' }}
      </button>
    </div>
    <Transition name="auth-page">
      <section v-if="question" class="sms-challenge" aria-label="人机验证">
        <PhoneCaptcha :key="question.id" :question="question" @answer="answer = $event" />
        <button type="button" class="primary small" :disabled="!answer || !!pending" @click="sendSms">验证并发送短信</button>
      </section>
    </Transition>
    <div v-if="error" class="err" role="alert">{{ error }}</div>
    <div v-if="status" class="sms-status" role="status">{{ status }}</div>
    <button class="main" type="submit" :disabled="!!pending">{{ pending === 'auth' ? '正在提交…' : mode === 'register' ? '注册并登录' : '登录' }}</button>
  </form>
</template>

<style scoped>
.registration-fields, .sms-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: center; }
.registration-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.phone-consent { display: flex; gap: 8px; align-items: flex-start; margin-top: 12px; color: var(--fg2); font-size: 12px; line-height: 1.55; }
.phone-consent input { width: 15px; height: 15px; margin: 2px 0 0; flex-shrink: 0; }
.phone-consent label { display: inline; margin: 0; color: var(--fg2); }
.phone-consent a { margin-inline: 2px; }
.sms-row button { margin: 0; height: 36px; padding: 0 12px; border-radius: 8px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.sms-challenge { display: grid; gap: 10px; margin-top: 12px; padding: 10px; border-radius: 10px; border: 1px solid var(--line); background: var(--card2); }
.sms-challenge > button { justify-self: end; }
.sms-status { margin-top: 10px; font-size: 12px; color: var(--ok); }
.auth-page-enter-active, .auth-page-leave-active { transition: opacity 160ms cubic-bezier(0.16, 1, 0.3, 1), transform 160ms cubic-bezier(0.16, 1, 0.3, 1); }
.auth-page-enter-from, .auth-page-leave-to { opacity: 0; transform: translateY(-4px) scale(0.985); }
@media (prefers-reduced-motion: reduce) { .auth-page-enter-active, .auth-page-leave-active { transition: none; } }
</style>
