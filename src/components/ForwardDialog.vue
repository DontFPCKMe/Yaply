<script setup lang="ts">
import { computed, inject, watch } from 'vue'
import Icon from '../console/components/Icon.vue'
import ConversationPicker from './ConversationPicker.vue'
import { conversationTargetKey, conversationTargets } from '../core/conversation-targets'

const ctx = inject<any>('ctx')
const ma = ctx.messageActions
const list = computed(() => conversationTargets(ctx.chat.state.conversations, ctx.social?.state?.book?.users))
const selected = computed(() => new Set<string>(ma.state.targets.map(conversationTargetKey)))
watch(() => ma.state.forwardOpen, (open) => { if (open) void ctx.social?.loadBook?.() })
</script>

<template>
  <Transition name="forward">
    <div v-if="ma.state.forwardOpen" class="fd-mask" @click.self="ma.closeForward()" @keydown.esc.stop="ma.closeForward()">
      <section class="fd" role="dialog" aria-modal="true" aria-label="转发消息">
        <header>
          <div><b>转发消息</b><small>选择 {{ ma.state.forwardIds.length }} 条消息的接收会话</small></div>
          <button class="ghost small" aria-label="关闭" @click="ma.closeForward()"><Icon name="close" :size="18" /></button>
        </header>
        <ConversationPicker class="fd-picker" :targets="list" :selected="selected" :disabled="ma.state.forwarding" @choose="ma.toggleTarget" />
        <footer>
          <span class="dim small">已选 {{ ma.state.targets.length }} 个目标</span>
          <button :disabled="!ma.state.targets.length || ma.state.forwarding" @click="ma.confirmForward()">{{ ma.state.forwarding ? '正在转发…' : '确认转发' }}</button>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.fd-mask { position:fixed; inset:0; background:#0007; display:grid; place-items:center; z-index:120; }
.fd { width:min(460px,92vw); max-height:88dvh; display:flex; flex-direction:column; background:var(--card); border:1px solid var(--line); border-radius:16px; box-shadow:var(--shadow); overflow:auto; }
.fd header,.fd footer { display:flex; align-items:center; justify-content:space-between; padding:14px 16px; gap:8px; }
.fd header { border-bottom:1px solid var(--line); }
.fd header small { display:block; color:var(--fg2); margin-top:4px; }
.fd-picker { padding:12px 16px; }
.fd footer { border-top:1px solid var(--line); }
.forward-enter-active,.forward-leave-active { transition:opacity 160ms cubic-bezier(.23,1,.32,1); }
.forward-enter-active .fd,.forward-leave-active .fd { transition:transform 160ms cubic-bezier(.23,1,.32,1); }
.forward-enter-from,.forward-leave-to { opacity:0; }
.forward-enter-from .fd,.forward-leave-to .fd { transform:translateY(6px); }
@media (prefers-reduced-motion:reduce) { .forward-enter-active,.forward-leave-active,.forward-enter-active .fd,.forward-leave-active .fd { transition:none; } }
</style>
