<script setup lang="ts">
/**
 * ConfirmDialog —— 统一 web 确认框（替代 window.confirm，避免原生框与 web UI 割裂）
 * 用法：const ok = await ctx.ui.confirm('标题', '正文')
 * 全局单例，通过 Teleport 放在资料面板与消息菜单之上。
 */
import { uiEditable as vUiEditable } from '../../ui-system/runtime'
import { inject, computed, ref, watchPostEffect } from 'vue'

const ctx = inject<any>('ctx')
const ui = ctx.ui

const req = computed(() => ui?.state?.confirmReq || null)
const dialog = ref<HTMLDialogElement>()
watchPostEffect(() => {
  if (req.value && dialog.value && !dialog.value.open) dialog.value.showModal()
  else if (!req.value && dialog.value?.open) dialog.value.close()
})

function answer(ok: boolean) {
  ui?.resolveConfirm?.(ok)
}
</script>

<template>
  <Teleport to="body">
  <dialog ref="dialog" class="cf-mask" :aria-label="req?.title" @cancel.prevent="answer(false)" @click.self="answer(false)">
    <div v-if="req" v-ui-editable="{ id: 'confirm-dialog', label: '确认弹窗' }" class="cf-box">
      <div class="cf-title">{{ req.title }}</div>
      <div v-if="req.message" class="cf-msg">{{ req.message }}</div>
      <div class="cf-row">
        <button class="cf-btn" autofocus @click="answer(false)">{{ req.cancelText || '取消' }}</button>
        <button class="cf-btn ok" :class="{ danger: req.danger }" @click="answer(true)">
          {{ req.okText || '确定' }}
        </button>
      </div>
    </div>
  </dialog>
  </Teleport>
</template>

<style scoped>
.cf-mask {
  z-index: 20000;
  border: 0;
  background: transparent;
  padding: 0;
  color: var(--fg);
}
.cf-mask::backdrop {
  background: rgba(0, 0, 0, 0.34);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}
.cf-box {
  width: min(356px, 90vw);
  background: var(--popover-bg, var(--card));
  backdrop-filter: saturate(180%) blur(22px);
  -webkit-backdrop-filter: saturate(180%) blur(22px);
  border: 1px solid var(--line);
  border-radius: 12px;
  box-shadow: var(--shadow);
  padding: 18px 18px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.cf-title { font-size: 14.5px; font-weight: 600; letter-spacing: -0.01em; color: var(--fg); }
.cf-msg {
  font-size: 12.5px;
  color: var(--fg2);
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 44vh;
  overflow: auto;
}
.cf-row { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
.cf-btn {
  padding: 6px 16px;
  min-width: 72px;
  border-radius: 7px;
  border: 1px solid var(--line);
  background: var(--card);
  color: var(--fg);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  box-shadow: var(--shadow-sm);
  transition:
    background-color 140ms cubic-bezier(0.16, 1, 0.3, 1),
    border-color 140ms cubic-bezier(0.16, 1, 0.3, 1),
    transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
}
.cf-btn:hover { background: var(--card2); border-color: var(--line2); }
.cf-btn:active { transform: scale(0.98); }
.cf-btn.ok {
  background: var(--acc);
  border-color: transparent;
  color: var(--on-acc, #ffffff);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
}
.cf-btn.ok:hover { background: var(--acc2); }
.cf-btn.ok.danger { background: var(--err); color: #ffffff; }
.cf-btn.ok.danger:hover { filter: brightness(1.06); }
@media (prefers-reduced-motion: reduce) { .cf-btn { transition: none; } }
</style>
