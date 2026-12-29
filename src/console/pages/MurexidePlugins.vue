<script setup lang="ts">
import { computed, inject, onUnmounted, ref, watch } from 'vue'
import ImportButton from '../../ui-system/ImportButton.vue'
import KCard from '../components/KCard.vue'
import Icon from '../components/Icon.vue'
import MurexideWidget from '../../components/MurexideWidget.vue'
import type { createMurexideHost } from '../../plugins/murexide/host'
import type { LuaPage } from '../../plugins/murexide/package'
import type { Interaction } from '../../plugins/murexide/bridge'

const ctx = inject<any>('ctx')
const host = ctx.market?.murexide as Awaited<ReturnType<typeof createMurexideHost>> | null
const pickerError = ref('')
const selected = ref<{ id: string; page: LuaPage; session: string }>()
const busy = ref(false), error = ref('')
const current = computed(() => {
  const item = selected.value
  return item && host?.state.views[host.viewKey(item.id, item.session)]?.view.page
})
async function choose(file: File) {
  if (!host || host.state.busy) return
  pickerError.value = ''
  if (!/\.zip$/i.test(file.name)) {
    pickerError.value = '请选择 Murexide ZIP 插件包'
    return
  }
  try { await host.importZip(file) }
  catch (e) { pickerError.value = e instanceof Error ? e.message : String(e) }
}
function close() {
  const item = selected.value
  if (item) host?.closePage(item.id, item.session)
  selected.value = undefined
  error.value = ''; busy.value = false
}
async function open(id: string, page: LuaPage) {
  if (!host) return
  close()
  const session = host.nextSession()
  selected.value = { id, page, session }
  busy.value = true
  try { await host.openPage(id, page, session) }
  catch (e: any) { if (selected.value?.session === session) error.value = e.message }
  finally { if (selected.value?.session === session) busy.value = false }
}
async function interact(action: Interaction) {
  const item = selected.value
  if (!host || !item || busy.value) return
  busy.value = true; error.value = ''
  try { await host.interact(item.id, item.session, action, item.page.id) }
  catch (e: any) { if (selected.value?.session === item.session) error.value = e.message }
  finally { if (selected.value?.session === item.session) busy.value = false }
}
watch(() => host?.state.plugins.find(p => p.id === selected.value?.id && p.enabled), (active, prior) => {
  if (!active || (prior && active !== prior)) close()
})
onUnmounted(close)
</script>
<template>
  <KCard title="Murexide 插件" class="lua-market">
    <template v-if="host">
      <ImportButton zip-only class="lua-import" :disabled="host.state.busy" @select="choose">
        <Icon name="download" :size="16" />{{ host.state.busy ? '处理中…' : '导入 Murexide ZIP' }}
      </ImportButton>
      <p v-if="pickerError || host.state.error" class="lua-error" role="alert">{{ pickerError || host.state.error }}</p>
      <p v-if="!host.state.plugins.length" class="dim">选择包含 manifest.json 的 Murexide 插件包。</p>
      <section v-for="p in host.state.plugins" :key="p.id" class="lua-plugin">
        <div class="lua-toolbar">
          <strong>{{ p.name }}</strong><small>{{ p.enabled ? '已启用' : '已禁用' }} · v{{ p.version }}</small>
          <button type="button" class="ghost small" :disabled="host.state.busy" @click="host.toggle(p.id)">{{ p.enabled ? '禁用' : '启用' }}</button>
          <button type="button" class="ghost small danger" :disabled="host.state.busy" @click="host.remove(p.id)">卸载</button>
        </div>
        <p v-if="p.description" class="dim">{{ p.description }}</p>
        <details class="lua-log">
          <summary>权限与调用记录 · {{ host.state.traces[p.id]?.length || 0 }}</summary>
          <p>{{ p.author || '未署名' }} · {{ p.permissions.join('、') || '无额外权限' }}</p>
          <p class="dim">本次运行最近 80 次宿主调用，不记录参数和返回内容。</p>
          <button v-if="host.state.traces[p.id]?.length" class="ghost small" @click="delete host.state.traces[p.id]">清空记录</button>
          <div v-for="(item,i) in host.state.traces[p.id]" :key="i">{{ new Date(item.time).toLocaleTimeString() }} · {{ item.event }} · {{ item.name }} · {{ item.ok ? '完成' : '失败' }}{{ item.detail ? ' · '+item.detail : '' }}</div>
        </details>
        <p v-if="host.state.errors[p.id]" class="lua-error" role="alert">{{ host.state.errors[p.id] }}</p>
        <div v-if="p.enabled && p.pages.length" class="lua-toolbar">
          <button v-for="page in p.pages" :key="page.id" type="button" class="ghost small" @click="open(p.id, page)">{{ page.title }}<small v-if="page.subtitle"> · {{ page.subtitle }}</small></button>
        </div>
      </section>
      <Transition name="lua-view">
        <section v-if="selected" class="lua-page" :aria-busy="busy">
          <header class="lua-toolbar"><h3>{{ selected.page.title }}</h3><button type="button" class="ghost small" @click="close">关闭页面</button></header>
          <p v-if="error" role="alert" class="lua-error">{{ error }}</p>
          <MurexideWidget v-if="current" :widget="current" :busy="busy" @interact="interact" />
          <p v-else-if="busy" role="status">正在打开…</p>
          <p v-else-if="!error" class="dim">此页面没有可显示的组件。</p>
        </section>
      </Transition>
    </template>
    <p v-else role="alert">Murexide 插件存储暂不可用。</p>
  </KCard>
</template>
<style scoped>
.lua-import { width:fit-content;max-width:100% }
.lua-market { margin-block:14px; }
.lua-toolbar { display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
.lua-toolbar button { display:inline-flex; align-items:center; gap:6px; transition:background .16s,transform .16s; }
.lua-toolbar button:active { transform:scale(.96); }
.lua-toolbar h3 { margin:0; flex:1; }
.lua-toolbar small { color:var(--fg2); margin-inline-end:auto; }
.lua-plugin,.lua-page { margin-top:12px; padding-top:12px; border-top:1px solid var(--line); }
.lua-page { display:grid; gap:12px; }
.lua-error { color:var(--err); overflow-wrap:anywhere; }
.lua-view-enter-active,.lua-view-leave-active { transition:opacity .18s,transform .18s; }
.lua-view-enter-from,.lua-view-leave-to { opacity:0; transform:translateY(6px); }
@media (prefers-reduced-motion:reduce) { .lua-toolbar button,.lua-view-enter-active,.lua-view-leave-active { transition:none; } }
.lua-log{font-size:12px;max-height:220px;overflow:auto;line-height:1.8;margin:10px 0;overflow-wrap:anywhere}
.lua-log summary{cursor:pointer;transition:color .16s}
.lua-log summary:hover{color:var(--acc)}
@media(prefers-reduced-motion:reduce){.lua-log summary{transition:none}}
</style>
