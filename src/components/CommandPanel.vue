<script setup lang="ts">
import VirtualRows from './VirtualRows.vue'
/**
 * 机器人指令面板（输入框打 / 或在标题栏点「指令」唤起）。
 *
 * 数据：/v1/group/instruction-list（群聊，返回自带 botId/botName，所以能按机器人分组）
 *       /v1/instruction/web-list（私聊/机器人）
 * 交互：按机器人归类成「指令机器人」分组 · 支持搜索 · 右上角 X 关闭
 * 选中一条交给 commands.use() 处理：普通指令往输入框塞「/指令名 」，直发指令直接发。
 */
import { onUnmounted, inject, computed, ref, watch, nextTick } from 'vue'

const ctx = inject<any>('ctx')
const cm = ctx.commands
const s = cm.state

/** 按机器人分组 */
const groups = computed(() => {
  const map = new Map<string, { botId: string; botName: string; list: any[] }>()
  for (const it of s.list) {
    const k = it.botId || 'unknown'
    if (!map.has(k)) map.set(k, { botId: k, botName: it.botName || k, list: [] })
    map.get(k)!.list.push(it)
  }
  const kw = s.keyword.trim().toLowerCase()
  let arr = [...map.values()]
  if (kw) arr = arr.map((g) => ({ ...g, list: g.list.filter((i: any) => (i.name + i.desc).toLowerCase().includes(kw)) })).filter((g) => g.list.length)
  return arr
})

const total = computed(() => groups.value.reduce((n, g) => n + g.list.length, 0))
const options=computed(()=>groups.value.flatMap(g=>g.list).filter(it=>it.auth!==1))
const cursor=ref(-1)
watch([options,()=>s.panelOpen],()=>cursor.value=-1)
function navigate(e:KeyboardEvent){
  if(!s.panelOpen || !options.value.length || e.isComposing || !(e.target as HTMLElement)?.matches('.composer textarea,.cmd input'))return
  const n=options.value.length
  if(e.key==='ArrowDown')cursor.value=(cursor.value+1)%n
  else if(e.key==='ArrowUp')cursor.value=cursor.value<0?n-1:(cursor.value+n-1)%n
  else if(e.key==='Enter' && cursor.value>=0)cm.use(options.value[cursor.value])
  else return
  e.preventDefault();e.stopPropagation()
  nextTick(()=>document.querySelector('.cmd .key-focus')?.scrollIntoView({block:'nearest'}))
}
document.addEventListener('keydown',navigate,true)
onUnmounted(()=>document.removeEventListener('keydown',navigate,true))
const search = ref<HTMLInputElement>()
watch(() => s.panelOpen && s.mode === 'browse', active => {
  if (active) void nextTick(() => search.value?.focus())
})

function authLabel(a: number) {
  return a === 1 ? '已禁用' : a === 2 ? '仅群主' : a === 3 ? '群管可用' : ''
}
</script>

<template>
  <Transition name="cmd-picker">
  <div v-if="s.panelOpen" class="cmd-mask" @keydown.esc.stop="cm.close()">
    <section class="cmd" aria-label="机器人指令">
      <header>
        <b>指令</b>
        <span class="dim small">{{ total }} 条 · {{ groups.length }} 个机器人</span>
        <span class="grow"></span>
        <input v-if="s.mode === 'browse'" ref="search" v-model="s.keyword" aria-label="搜索指令" placeholder="搜索指令…" />
        <button class="ghost small" @click="cm.load(true).catch(() => {})">刷新</button>
        <!-- X 关闭按钮 -->
        <button class="cmd-x" title="关闭" @click="cm.close()">×</button>
      </header>

      <div class="cmd-body">
        <div v-for="g in groups" :key="g.botId" class="grp">
          <div class="grp-head">
            <span class="bot">{{ g.botName }}</span>
            <span class="dim small">{{ g.list.length }} 条</span>
          </div>
          <div class="items">
            <VirtualRows :items="g.list" :item-key="it => it.id" :estimate="40" scroll-root=".cmd-body" v-slot="{ item: it, measure }">
            <button :ref="measure" class="item" :class="{'key-focus':options[cursor]===it}" :disabled="it.auth === 1" @mousedown.prevent @click="cm.use(it)">
              <span class="nm">/{{ it.name }}</span>
              <span class="ds dim small">{{ it.desc }}</span>
              <em v-if="authLabel(it.auth)" class="bad">{{ authLabel(it.auth) }}</em>
            </button>
            </VirtualRows>
          </div>
        </div>
        <p v-if="!total" class="dim center">
          {{ s.loading ? '加载中…' : s.error || (s.list.length ? '没有匹配的指令' : '这个会话里还没有机器人注册指令') }}
        </p>
      </div>

      <footer class="dim small">
        普通指令可填写参数，直发指令会立即发送，表单指令会打开填写窗口。
      </footer>
    </section>
  </div>
  </Transition>
</template>

<style scoped>
.cmd .item.key-focus{background:var(--acc-soft);outline:1px solid var(--acc)}
.cmd-mask { position: absolute; inset: auto 8px calc(100% + 6px); z-index: 60; display: flex; justify-content: center; }
.cmd { width: 760px; max-width: 100%; max-height: min(46vh, 390px); display: flex; flex-direction: column; background: var(--card); border: 1px solid var(--line); border-radius: 14px; box-shadow: var(--shadow); overflow: hidden; }
.cmd > header { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--line); }
.cmd > header .grow { flex: 1; }
.cmd input { min-width:0; width: min(30vw, 150px); }
.cmd-x { background: transparent; color: var(--fg2); font-size: 20px; line-height: 1; padding: 0 8px; }
.cmd-x:hover { color: var(--fg); }
.cmd-body { overflow: auto; padding: 12px 14px; }
.grp + .grp { margin-top: 14px; }
.grp-head { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.grp-head .bot { font-size: 12.5px; color: var(--fg2); border: 1px solid var(--line); border-radius: 999px; padding: 1px 9px; }
.items { display: flex; flex-direction: column; gap: 2px; }
.item { display: flex; align-items: baseline; gap: 10px; width: 100%; text-align: left; background: transparent; border: 0; padding: 7px 10px; border-radius: 8px; cursor: pointer; color: var(--fg); }
.item:disabled { opacity:.55; cursor:default; }
.item:not(:disabled):hover { background: var(--card2); }
.item .nm { font-size: 13.5px; font-weight: 500; flex: 0 0 auto; }
.item .ds { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item .bad { font-style: normal; font-size: 10.5px; color: var(--warn); }
.cmd > footer { padding: 8px 14px; border-top: 1px solid var(--line); }
.center { text-align: center; padding: 20px 0; }
.cmd-picker-enter-active, .cmd-picker-leave-active { transition: opacity 140ms, transform 160ms cubic-bezier(.2,.8,.2,1); }
.cmd-picker-enter-from, .cmd-picker-leave-to { opacity:0; transform:translateY(4px); }
@media (prefers-reduced-motion: reduce) {
  .cmd-picker-enter-active, .cmd-picker-leave-active { transition: opacity 70ms; }
  .cmd-picker-enter-from, .cmd-picker-leave-to { transform:none; }
}
</style>
