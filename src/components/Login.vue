<script setup lang="ts">
import { defineAsyncComponent, inject, nextTick, ref } from 'vue'
import SavedAccounts from './SavedAccounts.vue'

const PhoneAccountForm = defineAsyncComponent(() => import('./PhoneAccountForm.vue'))

const props = defineProps<{ embedded?: boolean; initialEmail?: string }>()
const emit = defineEmits<{ (e: 'done'): void; (e: 'cancel'): void }>()

const ctx = inject<any>('ctx')
const auth = ctx.auth

const tab = ref<'pwd' | 'phone' | 'token'>('pwd')
const registering = ref(false)
const phoneBusy = ref(false)
const card = ref<HTMLElement | null>(null)

const email = ref(props.initialEmail || '')
const password = ref('')
const token = ref('')
const err = ref('')
const busy = ref(false)

function showRegistration(value: boolean) {
  registering.value = value
  err.value = ''
  password.value = ''
  token.value = ''
  void nextTick(() => card.value?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true }))
}

function reauthenticate(address: string) {
  if (busy.value || phoneBusy.value) return
  email.value = address
  tab.value = 'pwd'
}

async function withBusy(fn) {
  if (busy.value || phoneBusy.value) return
  err.value = ''
  busy.value = true
  try { await fn(); password.value = ''; token.value = ''; emit('done') } catch (e) { err.value = (e?.message || String(e)) || String(e) } finally { busy.value = false }
}

const doLogin = () => withBusy(() => auth.login(email.value.trim(), password.value))
const doToken = () => withBusy(() => auth.loginWithToken(token.value))
</script>

<template>
  <div ref="card" class="login-card minimal-login" :class="{ embedded }">
    <img v-if="!embedded" class="brand" src="/A.svg" alt="Yaply" />
    <h1 tabindex="-1">{{ registering ? '注册云湖账号' : embedded ? '添加账号' : '登录 Yaply' }}</h1>
    <div v-if="embedded && !registering" class="sub">登录后切换至新账号</div>
    <div v-if="!registering" class="tabs" :data-mode="tab" aria-label="登录方式">
      <button :class="{ on: tab === 'pwd' }" :aria-pressed="tab === 'pwd'" :disabled="busy || phoneBusy" @click="tab = 'pwd'; err = ''">邮箱</button>
      <button :class="{ on: tab === 'phone' }" :aria-pressed="tab === 'phone'" :disabled="busy || phoneBusy" @click="tab = 'phone'; err = ''">手机号</button>
      <button :class="{ on: tab === 'token' }" :aria-pressed="tab === 'token'" :disabled="busy || phoneBusy" @click="tab = 'token'; err = ''">Token</button>
    </div>

    <div class="login-fields" :key="registering ? 'register' : tab">
    <PhoneAccountForm v-if="registering || tab === 'phone'" :key="registering ? 'register' : 'phone'"
                      :mode="registering ? 'register' : 'login'" @busy="phoneBusy = $event" @done="emit('done')" />

    <template v-else-if="tab === 'pwd'">
      <label for="minimal-email">邮箱</label>
      <input id="minimal-email" v-model="email" type="email" autocomplete="username" placeholder="you@example.com" :disabled="busy" @keyup.enter="doLogin" />
      <label for="minimal-password">密码</label>
      <input id="minimal-password" v-model="password" type="password" autocomplete="current-password" placeholder="••••••••" :disabled="busy" @keyup.enter="doLogin" />
      <button class="main" :disabled="busy" @click="doLogin">{{ busy ? '登录中…' : '登录' }}</button>
    </template>

    <template v-else>
      <label for="minimal-token">账号 Token</label>
      <input id="minimal-token" v-model="token" type="password" autocomplete="off" placeholder="粘贴 token" :disabled="busy" @keyup.enter="doToken" />
      <button class="main" :disabled="busy" @click="doToken">{{ busy ? '验证中…' : '进入' }}</button>
    </template>

    </div>
    <div v-if="err || auth.state.error" class="err" role="alert">{{ err || auth.state.error }}</div>
    <button v-if="embedded && !registering" class="ghost" :disabled="busy || phoneBusy" @click="emit('cancel')">取消添加</button>
    <div class="tip account-footer">

      <button type="button" class="register-link" :disabled="busy || phoneBusy" @click="showRegistration(!registering)">{{ registering ? '返回登录' : '注册账号' }}</button>
    </div>
    <details v-if="!embedded && !registering" class="login-switcher">
      <summary>已保存账号</summary>
      <SavedAccounts class="login-saved" @reauth="reauthenticate" />
    </details>
  </div>
</template>

<style scoped>
.login-saved { margin-top: 12px; max-height: min(36vh, 300px); overflow-y: auto; scrollbar-gutter: stable; padding-right: 4px; }
.login-card.embedded { width: 100%; max-width: 500px; padding: 20px; background: var(--card); border: 1px solid var(--line); border-radius: 10px; box-shadow: none; margin: 0; }
.embedded h1 { font-size: 17px; margin-top: 0; text-align: left; }
.account-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 12px; margin-top: 12px; }
.register-link { padding: 3px 8px; min-height: 28px; border: 0; border-radius: 6px; background: none; box-shadow: none; color: var(--link, var(--acc)); font: inherit; font-size: 13px; font-weight: 500; }
.register-link:hover:not(:disabled) { background: var(--acc-soft); text-decoration: none; }
.login-card h1:focus { outline: none; }
</style>

<style>
/* macOS Flat 登录窗体（默认激活；自定义 data-tg 主题包走下方分支） */
html:not([data-tg]) body .login-wrap:has(> .minimal-login) {
  background: var(--bg);
  padding: 24px 16px;
  box-sizing: border-box;
  overflow: auto;
}
html:not([data-tg]) body .login-wrap > .login-card.minimal-login {
  width: min(100%, 384px);
  max-width: 100%;
  margin: auto;
  padding: 28px 26px 22px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--card);
  box-shadow: var(--shadow);
  box-sizing: border-box;
}
html:not([data-tg]) body .minimal-login.login-card {
  color: var(--fg);
  text-align: left;
}
html:not([data-tg]) body .minimal-login.login-card .brand {
  display: block;
  width: 58px;
  height: 58px;
  object-fit: cover;
  margin: 0 auto 14px;
  border-radius: 14px;
  border: 1px solid var(--line);
  background: var(--card2);
  box-shadow: var(--shadow-sm);
}
html:not([data-tg]) body .minimal-login.login-card:not(.embedded) h1 {
  text-align: center;
  font-size: 19px;
  line-height: 1.3;
  font-weight: 600;
  letter-spacing: -0.015em;
  margin: 0 0 18px;
}
html:not([data-tg]) .minimal-login .sub {
  text-align: left;
  margin-bottom: 14px;
}

/* macOS NSSegmentedControl 滑块分段器 */
html:not([data-tg]) body .minimal-login.login-card .tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0;
  position: relative;
  background: var(--card2);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 3px;
  margin: 0 0 18px;
}
html:not([data-tg]) .minimal-login .tabs::before {
  content: '';
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 3px;
  width: calc((100% - 6px) / 3);
  border-radius: 6px;
  background: var(--card);
  border: 1px solid color-mix(in srgb, var(--line) 85%, transparent);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.09);
  pointer-events: none;
}
html:not([data-tg]) .minimal-login .tabs[data-mode=phone]::before { transform: translateX(100%); }
html:not([data-tg]) .minimal-login .tabs[data-mode=token]::before { transform: translateX(200%); }
html:not([data-tg]) body .minimal-login.login-card .tabs button {
  position: relative;
  z-index: 1;
  background: transparent;
  box-shadow: none;
  border: 0;
  border-radius: 6px;
  color: var(--fg2);
  font-size: 12.5px;
  font-weight: 500;
  height: 28px;
  padding: 0 8px;
}
html:not([data-tg]) body .minimal-login.login-card .tabs button:hover:not(:disabled) {
  color: var(--fg);
}
html:not([data-tg]) body .minimal-login.login-card .tabs button.on {
  color: var(--fg);
  font-weight: 600;
}

html:not([data-tg]) body .minimal-login.login-card .login-fields label {
  margin: 12px 0 5px;
  font-size: 12px;
  font-weight: 500;
  color: var(--fg2);
}
html:not([data-tg]) body .minimal-login.login-card .login-fields label:first-child {
  margin-top: 2px;
}
html:not([data-tg]) body .minimal-login.login-card .login-fields input:not([type=checkbox]) {
  background: var(--card2);
  border: 1px solid var(--line);
  border-radius: 8px;
  color: var(--fg);
  padding: 0 11px;
  box-sizing: border-box;
  height: 36px;
  font-size: 13.5px;
  min-width: 0;
}
html:not([data-tg]) body .minimal-login.login-card .login-fields input:not([type=checkbox]):focus {
  background: var(--card);
  border-color: var(--acc);
  box-shadow: 0 0 0 3px var(--acc-soft);
  outline: none;
}
html:not([data-tg]) body .minimal-login.login-card button.main {
  background: var(--acc);
  color: var(--on-acc, #ffffff);
  border: 1px solid transparent;
  border-radius: 8px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
  height: 38px;
  margin-top: 18px;
  font-size: 13.5px;
  font-weight: 550;
}
html:not([data-tg]) body .minimal-login.login-card button.main:hover:not(:disabled) {
  background: var(--acc2);
}
html:not([data-tg]) .minimal-login .login-switcher {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line);
}
html:not([data-tg]) .minimal-login .login-switcher summary {
  color: var(--fg2);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  list-style: none;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  line-height: 28px;
  border-radius: 6px;
  user-select: none;
}
html:not([data-tg]) .minimal-login .login-switcher summary::-webkit-details-marker { display: none; }
html:not([data-tg]) .minimal-login .login-switcher summary::after {
  content: '▾';
  font-size: 11px;
  transition: transform 160ms cubic-bezier(0.16, 1, 0.3, 1);
}
html:not([data-tg]) .minimal-login .login-switcher[open] summary::after {
  transform: rotate(180deg);
}
html:not([data-tg]) .minimal-login .login-switcher summary:hover {
  color: var(--fg);
  background: var(--card2);
}

/* 兼容自定义 data-tg 主题包 */
html[data-tg] body .login-wrap:has(> .minimal-login){background:var(--tg-sidebar,var(--card));padding:24px 16px;box-sizing:border-box;overflow:auto}
html[data-tg] body .login-wrap>.login-card.minimal-login,html[data-tg] body .login-card.minimal-login.embedded{width:min(100%,328px);max-width:100%;margin:auto;padding:0;border:0;box-shadow:none;background:none;border-radius:0;box-sizing:border-box}
html[data-tg] .minimal-login.login-card{--blue:var(--yh-login-blue,#62b5f5);color:var(--fg);text-align:left}
html[data-tg] body .minimal-login.login-card .brand{display:block;width:76px;height:76px;object-fit:cover;margin:0 auto 20px;border-radius:0;box-shadow:none;border:none}
html[data-tg] body .minimal-login.login-card h1{text-align:center;font-size:23px;line-height:1.3;font-weight:600;margin:0 0 22px}
html[data-tg] body .minimal-login.login-card .tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:0;position:relative;background:none;padding:0;margin:0 0 22px;border:none;border-bottom:1px solid var(--line);border-radius:0}
html[data-tg] body .minimal-login.login-card .tabs button{background:none;box-shadow:none;border:0;color:var(--fg2);font-size:14px;height:40px;padding:0}
html[data-tg] body .minimal-login.login-card .tabs button:is(.on,:hover){color:var(--blue)}
html[data-tg] .minimal-login .tabs::after{content:'';position:absolute;bottom:-1px;left:0;width:33.333%;height:2px;background:var(--blue);border-radius:2px}
html[data-tg] .minimal-login .tabs[data-mode=phone]::after{transform:translateX(100%)}
html[data-tg] .minimal-login .tabs[data-mode=token]::after{transform:translateX(200%)}
html[data-tg] body .minimal-login.login-card .login-fields input:not([type=checkbox]){background:none;border:0;border-radius:0;border-bottom:1px solid var(--line2);color:var(--fg);padding:7px 0;box-sizing:border-box;height:39px;font-size:15px;box-shadow:none;min-width:0}
html[data-tg] body .minimal-login.login-card .login-fields input:not([type=checkbox]):focus{border-color:var(--blue);box-shadow:0 1px var(--blue);outline:none}
html[data-tg] body .minimal-login.login-card button.main{background:var(--yh-login-action,#238acb);color:white;border:0;border-radius:8px;box-shadow:none;height:45px;margin-top:26px;font-weight:600}

@media (prefers-reduced-motion: no-preference) {
  html:not([data-tg-still]) .minimal-login .tabs::before,
  html:not([data-tg-still]) .minimal-login .tabs::after {
    transition: transform 180ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  html:not([data-tg-still]) .minimal-login :is(.login-fields, .err, .login-switcher[open] .login-saved) {
    animation: tide-in 160ms cubic-bezier(0.16, 1, 0.3, 1);
  }
}
@media (max-height: 580px) {
  html body .minimal-login.login-card .brand { width: 46px; height: 46px; margin-bottom: 10px; }
  html body .minimal-login.login-card h1 { margin-bottom: 12px; font-size: 17px; }
}
</style>
