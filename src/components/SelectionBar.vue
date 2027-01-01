<script setup lang="ts">
/**
 * 多选工具栏（选中消息后浮在底部）。
 * 按钮不写死：来自 chat.menu('selection', [...]) 的插件注册，
 * 所以卸载 message-actions 后这整条就空了。
 */
import { inject, computed } from 'vue'

const ctx = inject<any>('ctx')
const chat = ctx.chat

const items = computed(() => chat.menuOf('selection'))
const count = computed(() => chat.state.selected.length)
const total = computed(() => chat.state.messages.length)
</script>

<template>
  <div class="selbar" v-if="chat.state.selecting">
    <span class="sel-count">已选 <b>{{ count }}</b> / {{ total }}</span>
    <div class="sel-actions">
      <button v-for="it in items" :key="it.id" class="ghost small"
              :class="{ danger: it.danger }" :disabled="chat.actionDisabled?.(it.id, {})" @click="chat.run(it.id, {})">
        {{ it.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.selbar {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 7px 14px; background: var(--card2); border-bottom: 1px solid var(--line);
  animation: sel-in 150ms cubic-bezier(.16, 1, .3, 1);
}
@keyframes sel-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
.sel-count { font-size: 12.5px; color: var(--fg2); font-variant-numeric: tabular-nums; }
.sel-count b { color: var(--fg); font-weight: 600; }
.sel-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.ghost.danger { color: var(--err); border-color: color-mix(in srgb, var(--err) 32%, var(--line)); }
.ghost.danger:hover { background: color-mix(in srgb, var(--err) 12%, transparent); color: var(--err); }
@media (prefers-reduced-motion: reduce) { .selbar { animation: none; } }
</style>
