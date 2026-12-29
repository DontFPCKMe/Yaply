<script setup lang="ts">
import { computed, inject, reactive } from 'vue'
import MurexideWidget from './MurexideWidget.vue'
import type { createMurexideHost } from '../plugins/murexide/host'
import type { Interaction } from '../plugins/murexide/bridge'

const ctx = inject<any>('ctx')
const host = ctx.market?.murexide as Awaited<ReturnType<typeof createMurexideHost>>
const busy = reactive(new Set<string>())
const views = computed(() => !host || ctx.lock?.isLocked ? [] : Object.values(host.state.views).flatMap(
  ({ plugin, session, view }) => view.floating.map(item => ({ ...item, plugin, session, key: plugin + ':' + session + ':' + item.id }))))
function position(view: typeof views.value[number]) {
  const edges = view.gravity.toLowerCase().split('|')
  const center = edges.includes('center')
  const y = edges.includes('bottom') ? 'bottom' : center || edges.includes('center_vertical') ? 'center' : 'top'
  const x = edges.includes('start') || edges.includes('left') ? 'left' : center || edges.includes('center_horizontal') ? 'center' : 'right'
  const offset = (value?: number) => Number.isFinite(value) ? Math.min(600, Math.max(-600, value!)) : 0
  return { [y === 'center' ? 'top' : y]: y === 'center' ? '50%' : 16 + offset(view.y) + 'px',
    [x === 'center' ? 'left' : x]: x === 'center' ? '50%' : 16 + offset(view.x) + 'px',
    translate: (x === 'center' ? '-50%' : '0') + ' ' + (y === 'center' ? '-50%' : '0') }
}
async function interact(view: typeof views.value[number], action: Interaction) {
  const key = host.viewKey(view.plugin, view.session)
  if (busy.has(key)) return
  busy.add(key)
  try { await host.interact(view.plugin, view.session, action) }
  catch (e: any) { ctx.ui.toast(e.message, 'error') }
  finally { busy.delete(key) }
}
</script>
<template>
  <Teleport to="body">
    <TransitionGroup name="lua-float">
      <aside v-for="view in views" :key="view.key" class="lua-floating" :style="position(view)" aria-label="插件浮窗">
        <MurexideWidget :widget="view.widget" :busy="busy.has(host.viewKey(view.plugin, view.session))" @interact="interact(view, $event)" />
      </aside>
    </TransitionGroup>
  </Teleport>
</template>
<style scoped>
.lua-floating { position:fixed; z-index:100; max-width:min(360px,90vw); max-height:65vh; overflow:auto; background:var(--card); color:var(--fg); border:1px solid var(--line); border-radius:14px; padding:12px; box-shadow:0 4px 18px #0003; }
.lua-float-enter-active,.lua-float-leave-active { transition:opacity .16s,transform .16s; }
.lua-float-enter-from,.lua-float-leave-to { opacity:0; transform:translateY(6px); }
@media (prefers-reduced-motion:reduce) { .lua-float-enter-active,.lua-float-leave-active { transition:none; } }
</style>
