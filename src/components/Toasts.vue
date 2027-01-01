<script setup lang="ts">
/**
 * 全局轻提示。
 * 数据来自 ui 服务的 state.toasts；任何插件调 ctx.ui.toast(...) 都会到这里，
 * 所以它必须挂在最外层（App.vue），不能放在某个页面里。
 */
import { inject } from 'vue'
import { resUrl } from '../core/res'

const ctx = inject<any>('ctx')
const ui = ctx.ui
</script>

<template>
  <TransitionGroup name="toast" tag="div" class="toasts" aria-live="polite" aria-relevant="additions text">
    <div v-for="t in ui.state.toasts" :key="t.id" class="toast" :class="t.type">
      <img v-if="t.avatar" class="toast-avatar" :src="resUrl(t.avatar)" alt="" @error="(e: any) => e.target.style.display = 'none'" />
      <button v-if="t.onClick" class="toast-action" @click="ui.activate(t.id)">
        <strong v-if="t.title">{{ t.title }}</strong>
        <span>{{ t.text }}</span>
        <small>{{ t.actionLabel || '点击查看消息' }}</small>
      </button>
      <span v-else class="toast-text" @click="ui.dismiss(t.id)">{{ t.text }}</span>
      <button class="toast-close" title="关闭通知" aria-label="关闭通知" @click="ui.dismiss(t.id)">×</button>
    </div>
  </TransitionGroup>
</template>

<style scoped>
.toasts { width: min(356px, calc(100vw - 32px)); pointer-events: none; }
.toast { display: flex; align-items: center; gap: 10px; min-width: 0; max-width: 100%; pointer-events: auto; }
.toast:has(.toast-avatar)::before { display: none; }
.toast-avatar { width: 34px; height: 34px; border-radius: 8px; object-fit: cover; flex: 0 0 34px; border: 1px solid var(--line); }
.toast-action {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 0;
  background: none;
  box-shadow: none;
  color: inherit;
  text-align: left;
  font-weight: 400;
  border: 0;
}
.toast-action:hover { background: none; filter: none; }
.toast-action strong { font-size: 13px; font-weight: 600; }
.toast-action strong, .toast-action span, .toast-text { overflow-wrap: anywhere; }
.toast-text { flex: 1; line-height: 1.45; }
.toast-action span { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; font-size: 12.5px; color: var(--fg2); }
.toast-action small { color: var(--link, var(--acc)); font-size: 11.5px; font-weight: 500; }
.toast-close {
  flex-shrink: 0;
  padding: 0;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 0;
  background: transparent;
  box-shadow: none;
  color: var(--fg2);
  font-size: 16px;
  display: inline-grid;
  place-items: center;
}
.toast-close:hover { background: color-mix(in srgb, var(--fg) 10%, transparent); color: var(--fg); }
.toast-action:focus-visible, .toast-close:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
.toast-enter-active, .toast-leave-active {
  transition: opacity 160ms cubic-bezier(0.16, 1, 0.3, 1), transform 160ms cubic-bezier(0.16, 1, 0.3, 1);
}
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateX(16px) scale(0.97); }
@media (prefers-reduced-motion: reduce) {
  .toast-enter-active, .toast-leave-active { transition: none; }
}
</style>
