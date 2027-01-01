<script setup lang="ts">
import ThemedSelect from '../../components/ThemedSelect.vue'
import UiNode from '../../ui-system/UiNode.vue'
import { computed, inject, nextTick, onUnmounted, ref, watch, defineAsyncComponent } from 'vue'
import AccountPage from './AccountPage.vue'
import ConfigPage from './ConfigPage.vue'
import MediaDevicesPage from './MediaDevicesPage.vue'
import Icon from '../components/Icon.vue'
import { searchSettings, settingsCategories, settingsFeatures, pluginSettingFeatures } from '../../core/settings-catalog'

const UiSettings = defineAsyncComponent(() => import('../../ui-system/UiSettings.vue'))
const ctx = inject<any>('ctx')
const selected = ref(ctx.console.state.currentPage === '/config' ? 'advanced' : 'general')
const query = ref(''), highlight = ref('')
const content = ref<HTMLElement | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
const externalPath: Record<string, string> = { appearance: '/theme', plugins: '/plugins' }
const external = computed(() => ctx.console.pages.find((p: any) => p.path === externalPath[selected.value])?.component)
const categories = computed(() => settingsCategories.filter(c => c.id !== 'plugins' || ctx.console.pages.some((p: any) => p.path === '/plugins')))
const results = computed(() => searchSettings(query.value, [...settingsFeatures, ...pluginSettingFeatures(ctx.app?.schemas?.() || [])]).filter(r => categories.value.some(c => c.id === r.category)))
function positionSetting() {
  const target = highlight.value ? content.value?.querySelector<HTMLElement>(`[data-setting-id="${highlight.value}"]`) : null
  if (target) {
    target.classList.add('settings-target'); target.setAttribute('tabindex', '-1')
    target.scrollIntoView({ block: 'center', behavior: 'smooth' }); target.focus({ preventScroll: true })
    clearTimeout(timer)
    timer = setTimeout(() => { target.classList.remove('settings-target'); highlight.value = '' }, 2200)
  }
}
async function choose(category: string, anchor = '') {
  clearTimeout(timer)
  content.value?.querySelectorAll('.settings-target').forEach(el => el.classList.remove('settings-target'))
  query.value = ''; selected.value = category; highlight.value = anchor
  await nextTick()
  positionSetting()
  if (!anchor) content.value?.querySelector('.k-body')?.scrollTo({ top: 0 })
}
watch(() => ctx.console.state.currentPage, p => { if (p === '/config') choose('advanced') })
watch(() => ctx.console.state.settingsCategory, category => {
  if (category === 'media' || category === 'ui') {
    ctx.console.state.settingsCategory = ''
    void choose(category)
  }
}, { immediate: true })
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <UiNode id="settings-shell" label="设置布局" fixed class="settings-shell">
    <UiNode tag="aside" id="settings-sidebar" home="settings-shell" label="分类侧栏" class="settings-sidebar">
      <div class="settings-heading"><h1>设置</h1></div>
      <div class="compact-category">
        <ThemedSelect label="切换设置分类" :model-value="query ? '' : selected" placeholder="设置分类"
          :options="categories.map(c => ({ value:c.id, label:c.title }))" @update:model-value="choose(String($event))"/>
      </div>
      <label class="settings-search"><Icon name="search" :size="17" /><input v-model="query" aria-label="搜索设置与功能" placeholder="搜索设置与功能" @keydown.esc="query = ''" /><button v-if="query" class="ghost" aria-label="清空搜索" @click="query = ''">×</button></label>
      <nav class="settings-nav" aria-label="设置分类">
        <template v-for="group in new Set(categories.map(c => c.group))" :key="group">
          <p class="settings-group">{{ group }}</p>
          <button v-for="category in categories.filter(c => c.group === group)" :key="category.id" class="settings-nav-item"
            :class="{ on: selected === category.id && !query }" :aria-current="selected === category.id && !query ? 'page' : undefined" @click="choose(category.id)">
            <Icon :name="category.icon" :size="18" /><span>{{ category.title }}</span>
          </button>
        </template>
      </nav>
    </UiNode>
    <UiNode tag="section" id="settings-content" home="settings-shell" label="功能内容区" :ref="(node: any) => content = node?.element" class="settings-content" :data-highlight="highlight" aria-label="设置内容">
      <div v-if="query.trim()" class="settings-results">
        <h2>搜索结果 <span>{{ results.length }}</span></h2>
        <p class="dim small">点击功能项直接定位到对应设置。</p>
        <button v-for="result in results" :key="result.category + ':' + result.anchor + ':' + result.title + ':' + result.keywords" class="settings-result" @click="choose(result.category, result.anchor)">
          <Icon :name="categories.find(c => c.id === result.category)?.icon" :size="20" />
          <span><small>{{ result.categoryTitle }}</small><strong>{{ result.title }}</strong><span>{{ result.description }}</span></span>
          <Icon name="forward" :size="17" />
        </button>
        <p v-if="!results.length" class="settings-no-results">没有找到相关功能，试试“通知”“账号”或“表情”。</p>
      </div>
      <div v-show="!query.trim()" class="settings-page" :data-settings-section="selected">
      <Transition name="settings-fade" mode="out-in" @after-enter="positionSetting">
        <ConfigPage v-if="selected === 'advanced'" key="advanced" />
        <UiSettings v-else-if="selected === 'ui'" key="ui" />
        <MediaDevicesPage v-else-if="selected === 'media'" key="media" :active="selected === 'media' && !query.trim()" />
        <component v-else-if="external" :is="external" :key="selected" />
        <AccountPage v-else :key="selected" :section="selected" />
      </Transition>
      </div>
    </UiNode>
  </UiNode>
</template>

<style scoped>
.settings-shell { height: 100%; min-height: 0; display: grid; grid-template-columns: 224px minmax(0, 1fr); background: var(--bg); }
.settings-sidebar { padding: 14px 10px; border-right: 1px solid var(--line); background: var(--rail); display: flex; flex-direction: column; overflow: hidden; }
.settings-heading { display: flex; align-items: center; justify-content: space-between; padding: 0 8px 10px; flex: none; }
.settings-heading h1 { font-size: 16px; font-weight: 600; margin: 0; letter-spacing: -.015em; }
.settings-heading > span { font-size: 11px; color: var(--fg2); }
.settings-search { display: flex; gap: 7px; align-items: center; border: 1px solid var(--line); border-radius: 8px; padding: 0 9px; height: 32px; box-sizing: border-box; background: var(--card2); color: var(--fg2); flex: none; transition: border-color .14s cubic-bezier(.16,1,.3,1), box-shadow .14s, background-color .14s; }
.settings-search:focus-within { background: var(--card); border-color: var(--acc); box-shadow: 0 0 0 3px var(--acc-soft); }
.settings-search input { padding: 4px 0; background: none; box-shadow: none; border: 0; min-width: 0; width: 100%; font-size: 12.5px; }
.settings-search button { padding: 0 3px; border: 0; background: transparent; }
.settings-nav { overflow: auto; min-height: 0; scrollbar-width: thin; padding-right: 2px; margin-top: 4px; }
.settings-group { color: var(--fg2); font-size: 11px; font-weight: 600; letter-spacing: .02em; margin: 14px 10px 4px; }
.settings-nav-item { display: flex; align-items: center; gap: 9px; width: 100%; border: 0; border-radius: 7px; background: transparent; color: var(--fg); padding: 7px 10px; margin: 1px 0; text-align: left; font-size: 13px; font-weight: 450; transition: background-color .12s cubic-bezier(.16,1,.3,1), color .12s; }
.settings-nav-item svg { flex: none; color: var(--acc); transition: color .12s; }
.settings-nav-item:hover:not(.on) { background: var(--card2); }
.settings-nav-item.on { background: var(--acc); color: var(--on-acc, #fff); font-weight: 550; box-shadow: none; }
.settings-nav-item.on svg { color: var(--on-acc, #fff); }
.settings-content { min-width: 0; min-height: 0; overflow: hidden; background: var(--bg); }
.settings-page, .settings-page > :deep(.k-layout) { height: 100%; min-height: 0; }
.settings-content :deep(.k-header) { padding: 22px 28px 16px; flex-shrink: 0; }
.settings-content :deep(.k-body) { padding: 6px 28px 28px; flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; scrollbar-gutter: stable; }
.settings-content :deep(.k-body > *) { flex-shrink: 0; }
.settings-results { height: 100%; overflow: auto; padding: 26px 28px; }
.settings-results h2 { font-size: 18px; font-weight: 600; margin: 0 0 6px; letter-spacing: -.015em; }
.settings-results h2 span { font-size: 12px; color: var(--fg2); margin-left: 8px; font-variant-numeric: tabular-nums; }
.settings-result { display: flex; align-items: center; gap: 13px; width: 100%; padding: 14px 16px; text-align: left; margin: 8px 0; border: 1px solid var(--line); background: var(--card); color: var(--fg); border-radius: 10px; transition: border-color .14s cubic-bezier(.16,1,.3,1), background-color .14s; }
.settings-result:hover { border-color: var(--acc); background: var(--card2); }
.settings-result > span { flex: 1; display: grid; gap: 3px; }
.settings-result small, .settings-result span > span { font-size: 12px; color: var(--fg2); }
.settings-result strong { font-size: 13.5px; font-weight: 600; }
.settings-no-results { color: var(--fg2); padding: 40px 0; }
.settings-content :deep(.settings-target) { animation: setting-glow 1.8s ease-out; outline: none; }
@keyframes setting-glow { from { box-shadow: 0 0 0 2px var(--acc); } to { box-shadow: 0 0 0 2px transparent; } }
.compact-category { display: none; }
@media (max-width: 760px) {
  .settings-shell { grid-template-columns: 1fr; grid-template-rows: auto minmax(0, 1fr); }
  .settings-sidebar { padding: 10px; border-right: 0; border-bottom: 1px solid var(--line); overflow: hidden; }
  .settings-shell .settings-sidebar { display: grid !important; grid-template-columns: minmax(0, auto) minmax(0, 1fr); align-items: center; gap: 8px; padding: 8px 10px !important; }
  .settings-shell .settings-heading, .settings-shell .settings-nav { display: none !important; }
  .settings-shell .settings-search { min-width: 0; margin: 0 !important; height: 34px; box-sizing: border-box; }
  .compact-category { display: block; max-width: 45vw; }
  .compact-category :deep(button) { height: 34px; max-width: 100%; border-radius: 8px; background: var(--card); border: 1px solid var(--line); color: var(--fg); transition: background-color .14s, transform .12s; }
  .compact-category :deep(button:active) { transform: scale(.98); }
  .settings-group { display: none; }
  .settings-nav-item { width: auto; white-space: nowrap; padding: 7px 10px; }
  .settings-content :deep(.k-header) { padding: 16px 16px 12px; }
  .settings-content :deep(.k-body), .settings-results { padding: 10px 16px; }
}
@media (min-width: 761px) {
  .settings-sidebar { min-height: 0; }
  .settings-nav { scrollbar-color: var(--line2) transparent; }
}
@media (prefers-reduced-motion: reduce) { *, :deep(*) { animation: none !important; transition: none !important; scroll-behavior: auto !important; } }
</style>
