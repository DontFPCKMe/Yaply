<script setup lang="ts">
import { routeChatMedia } from '../core/media-devices'
/**
 * A2UI（content_type=14）组件递归渲染。
 *
 * 云湖的 A2UI 是 v0.9 扁平组件协议：{ id, component:"Button", ...props }，
 * 由 parseA2ui 还原成 surface（components: Map + root），这里按 root 递归展开。
 *
 * 支持的组件：Column/Row/Card/List/Text/Icon/Button/TextField/.../AudioPlayer/Video/Tabs
 * Button 点击 → emit('action') → 最终由 MessageItem 调 api.a2uiFormReport 回传给机器人。
 */
import { computed, ref } from 'vue'
import Icon from '../console/components/Icon.vue'
import { resolveValue, getPath, resolveA2uiContext, writeA2uiBinding } from '../satori/a2ui'
import type { A2uiSurface, A2uiComponent, A2uiAction } from '../satori/a2ui'
import { resUrl } from '../core/res'
import { linkify, renderMarkdown } from '../core/render'

defineOptions({ name: 'A2uiNode' })

const props = defineProps<{
  id: string
  surface: A2uiSurface
  itemData?: Record<string, any> | null
  ancestors?: string[]
  itemPath?: string
}>()
const emit = defineEmits<{ action: [A2uiAction]; link: [string] }>()

const comp = computed<A2uiComponent | undefined>(() => props.surface?.components?.get(props.id))
const type = computed(() => comp.value?.component || 'Unknown')
const ancestors = computed(() => [...(props.ancestors || []), props.id])
const safe = computed(() => !props.ancestors?.includes(props.id) && ancestors.value.length <= 20)
const busy = ref(false)
const activeTab = ref(0)
const tabs = computed(() => Array.isArray(comp.value?.tabs) ? comp.value.tabs.slice(0, 25) : [])
const choiceName = crypto.randomUUID()

const data = computed<Record<string, any>>(() =>
  props.itemData ? { ...props.surface.data, ...props.itemData } : props.surface.data)

/** 取值：支持字面量 / {path} / 直接字符串 */
function scoped(binding: any) {
  if (props.itemPath && typeof binding?.path === 'string' && !binding.path.startsWith('/')) {
    return { path: props.itemPath + '/' + binding.path }
  }
  return binding
}
function v(x: any): any {
  const binding = scoped(x)
  return resolveValue(binding, typeof binding?.path === 'string' && binding.path.startsWith('/') ? props.surface.data : data.value)
}
function write(binding: any, value: unknown) { writeA2uiBinding(props.surface, scoped(binding), value) }
function onText(event: Event) {
  const input = event.target as HTMLInputElement
  write(comp.value?.text ?? comp.value?.value, input.type === 'number' && input.value ? input.valueAsNumber : input.value)
}
function runAction() {
  if (busy.value) return
  if (linkUrl.value) { emit('link', linkUrl.value); return }
  const action = comp.value?.action?.event ?? comp.value?.action
  const name = v(action?.name)
  if (busy.value || typeof name !== 'string' || !name) return
  const raw = action?.context
  const scopedContext = Array.isArray(raw) ? raw.map(item => ({ key: item?.key, value: scoped(item?.value) }))
    : raw && typeof raw === 'object' ? Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, scoped(value)])) : raw
  busy.value = true
  emit('action', { name, surfaceId: props.surface.id, sourceComponentId: props.id,
    context: resolveA2uiContext(scopedContext, props.surface.data), done: () => { busy.value = false },
  })
}
function choose(value: unknown, checked: boolean) {
  const binding = comp.value?.selections ?? comp.value?.value
  const current = v(binding)
  if (comp.value?.maxAllowedSelections === 1) write(binding, checked ? [value] : [])
  else {
    const selected = Array.isArray(current) ? current.filter(item => item !== value) : []
    if (checked && selected.length < (comp.value?.maxAllowedSelections || Infinity)) selected.push(value)
    write(binding, selected)
  }
}
const str = (x: any, fb = '') => {
  const r = v(x)
  return r === undefined || r === null ? fb : String(r)
}

const linkUrl = computed(() => {
  const component = comp.value
  if (!component) return ''
  const action = component.action?.event ?? component.action
  const explicit = action?.openUrl ?? action?.openLink
  const named = /^(?:open[-_]?url|open[-_]?link|navigate|url|link)$/i.test(String(action?.type ?? action?.name ?? ''))
  return str(component.href ?? component.url ?? explicit?.url ?? explicit?.href ??
    (typeof explicit === 'string' ? explicit : undefined) ??
    (named ? action?.url ?? action?.href ?? action?.context?.url : undefined)).trim()
})
const textHtml = computed(() => {
  const text = str(comp.value?.text)
  return /\[[^\]]*\]\(|<a\b/i.test(text) ? renderMarkdown(text) : linkify(text)
})

/** children 支持：数组 | {componentId, path} 模板 | 单个 child 字段 */
const kids = computed<Array<{ id: string; item?: any; path?: string }>>(() => {
  const c = comp.value
  if (!c) return []
  const children = c.children
  const list = Array.isArray(children) ? children : children?.explicitList
  if (Array.isArray(list)) {
    return [...new Set(list.filter((id): id is string => typeof id === 'string'))].slice(0, 60).map(id => ({ id }))
  }
  const template = children?.template ?? children
  if (typeof template?.componentId === 'string' && typeof template.path === 'string') {
    const path = scoped({ path: template.path }).path
    const items = getPath(props.surface.data, path)
    if (Array.isArray(items)) return items.slice(0, 50).map((item, index) => ({ id: template.componentId, item, path: path.replace(/\/$/, '') + '/' + index }))
  }
  return typeof c.child === 'string' ? [{ id: c.child }] : []
})
</script>

<template>
  <template v-if="safe && comp">
    <!-- 布局 -->
    <div v-if="type === 'Column'" class="a2-col"
         :style="{ alignItems: comp.alignment === 'center' ? 'center' : (comp.alignment === 'end' ? 'flex-end' : 'stretch') }">
      <A2uiNode v-for="k in kids" :key="k.id + (k.path || '')" :id="k.id"
                :surface="surface" :item-data="k.item ?? itemData" :item-path="k.path ?? itemPath" :ancestors="ancestors" @action="e => emit('action', e)" @link="url => emit('link', url)" />
    </div>
    <div v-else-if="type === 'Row'" class="a2-row"
         :style="{ justifyContent: comp.distribution === 'spaceBetween' ? 'space-between' : (comp.alignment || 'flex-start') }">
      <A2uiNode v-for="k in kids" :key="k.id + (k.path || '')" :id="k.id"
                :surface="surface" :item-data="k.item ?? itemData" :item-path="k.path ?? itemPath" :ancestors="ancestors" @action="e => emit('action', e)" @link="url => emit('link', url)" />
    </div>
    <div v-else-if="type === 'List'" class="a2-list">
      <A2uiNode v-for="(k, i) in kids" :key="k.id + i" :id="k.id"
                :surface="surface" :item-data="k.item ?? itemData" :item-path="k.path ?? itemPath" :ancestors="ancestors" @action="e => emit('action', e)" @link="url => emit('link', url)" />
    </div>
    <div v-else-if="type === 'Card'" class="a2-card">
      <A2uiNode v-for="k in kids" :key="k.id + (k.path || '')" :id="k.id"
                :surface="surface" :item-data="k.item ?? itemData" :item-path="k.path ?? itemPath" :ancestors="ancestors" @action="e => emit('action', e)" @link="url => emit('link', url)" />
    </div>
    <hr v-else-if="type === 'Divider'" class="a2-hr" />

    <!-- 文本 / 媒体 -->
    <component v-else-if="type === 'Text'"
               :is="['h1','h2','h3','h4','h5'].includes(comp.usageHint) ? comp.usageHint : 'p'"
               class="a2-text" :class="'a2-' + (comp.usageHint || 'body')">
      <span v-if="ancestors.length > 1 && surface.components.get(ancestors.at(-2) || '')?.component === 'Button'">{{ str(comp.text) }}</span>
      <a v-else-if="linkUrl" :href="linkUrl">{{ str(comp.text, linkUrl) }}</a>
      <span v-else v-html="textHtml"></span>
    </component>
    <a v-else-if="type === 'Link' && linkUrl" :href="linkUrl">{{ str(comp.label ?? comp.text, linkUrl) }}</a>
    <img v-else-if="type === 'Image'" class="a2-img" :src="resUrl(str(comp.url))" :alt="comp.alt || ''" loading="lazy" />
    <video v-else-if="type === 'Video'" class="a2-video" :src="resUrl(str(comp.url))" controls preload="metadata" @play="routeChatMedia" />
    <div v-else-if="type === 'AudioPlayer'" class="a2-audio">
      <audio :src="resUrl(str(comp.url))" controls preload="metadata" @play="routeChatMedia"></audio>
      <span v-if="comp.description" class="a2-audio-desc">{{ str(comp.description) }}</span>
    </div>
    <span v-else-if="type === 'Icon'" class="a2-icon">{{ str(comp.name) }}</span>

    <!-- 交互 -->
    <button v-else-if="type === 'Button'" type="button" class="a2-btn" :class="{ primary: comp.primary !== false }"
            :aria-busy="busy || undefined" :disabled="busy || !!v(comp.disabled)" @click="runAction">
      <A2uiNode v-if="kids.length" :id="kids[0].id" :surface="surface" :item-data="itemData" :item-path="itemPath" :ancestors="ancestors" @action="e => emit('action', e)" @link="url => emit('link', url)" />
      <template v-else>{{ str(comp.label, '按钮') }}</template>
      <span v-if="busy" class="a2-pending" role="status">提交中…</span>
    </button>

    <label v-else-if="type === 'TextField'" class="a2-field">
      <span v-if="comp.label" class="a2-label">{{ str(comp.label) }}</span>
      <textarea v-if="comp.textFieldType === 'longText' || comp.variant === 'longText'"
                :value="str(comp.text ?? comp.value)" :placeholder="str(comp.placeholder)" @input="onText" />
      <input v-else :type="comp.textFieldType === 'number' || comp.variant === 'number' ? 'number' : 'text'"
             :value="str(comp.text ?? comp.value)" :placeholder="str(comp.placeholder)" @input="onText" />
    </label>

    <label v-else-if="type === 'CheckBox' || type === 'Checkbox'" class="a2-field a2-inline">
      <input type="checkbox" :checked="!!v(comp.value)" @change="write(comp.value, ($event.target as HTMLInputElement).checked)" />
      <span>{{ str(comp.label) }}</span>
    </label>

    <label v-else-if="type === 'Slider'" class="a2-field">
      <span v-if="comp.label" class="a2-label">{{ str(comp.label) }}</span>
      <input type="range" :min="comp.minValue ?? 0" :max="comp.maxValue ?? 100" :value="v(comp.value) ?? 0" @input="write(comp.value, ($event.target as HTMLInputElement).valueAsNumber)" />
    </label>

    <div v-else-if="type === 'MultipleChoice'" class="a2-field">
      <span v-if="comp.label" class="a2-label">{{ str(comp.label) }}</span>
      <div class="a2-options">
        <label v-for="(o, i) in (comp.options || [])" :key="i" class="a2-inline">
          <input :type="comp.maxAllowedSelections === 1 ? 'radio' : 'checkbox'" :name="choiceName"
                 :checked="Array.isArray(v(comp.selections ?? comp.value)) && v(comp.selections ?? comp.value).includes(v(o.value))"
                 @change="choose(v(o.value), ($event.target as HTMLInputElement).checked)" />
          <span>{{ str(o.label) }}</span>
        </label>
      </div>
    </div>

    <label v-else-if="type === 'DateTimeInput'" class="a2-field">
      <span v-if="comp.label" class="a2-label">{{ str(comp.label) }}</span>
      <input type="datetime-local" :value="str(comp.value)" @change="write(comp.value, ($event.target as HTMLInputElement).value)" />
    </label>

    <div v-else-if="type === 'Tabs'" class="a2-tabs">
      <div class="a2-tab-titles">
        <button v-for="(t, i) in tabs" :key="i" type="button" class="a2-tab-title"
                :aria-pressed="i === activeTab" :class="{ on: i === activeTab }" @click="activeTab = i">{{ str(t.title) }}</button>
      </div>
      <A2uiNode v-if="tabs[activeTab]?.child" :id="tabs[activeTab].child" :surface="surface" :item-data="itemData" :item-path="itemPath" :ancestors="ancestors" @action="e => emit('action', e)" @link="url => emit('link', url)" />
    </div>

    <!-- 兜底：把组件名和属性显示出来，方便排错 -->
    <div v-else class="a2-unknown">
      <b>{{ type }}</b>
      <pre>{{ JSON.stringify({ ...comp, component: undefined }, null, 0).slice(0, 300) }}</pre>
    </div>
  </template>
</template>

<style scoped>
.a2-text { margin: 2px 0; }
.a2-h1 { font-size: 20px; } .a2-h2 { font-size: 18px; } .a2-h3 { font-size: 16px; }
.a2-h4, .a2-h5 { font-size: 15px; }
.a2-caption { font-size: 12px; opacity: .75; }
.a2-img, .a2-video { max-width: 100%; border-radius: 10px; display: block; }
.a2-video { max-height: 320px; }
.a2-audio { display: flex; flex-direction: column; gap: 4px; min-width: 220px; }
.a2-audio audio { width: 100%; }
.a2-audio-desc { font-size: 12px; color: var(--fg2); }
.a2-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.a2-col, .a2-list { display: flex; flex-direction: column; gap: 6px; }
.a2-card { border: 1px solid var(--line); border-radius: 12px; padding: 12px; background: var(--bg2); }
.a2-hr { border: 0; border-top: 1px solid var(--line); margin: 8px 0; width: 100%; }
.a2-btn { background: var(--bg3); color: var(--fg); font-weight: 500; }
.a2-btn.primary { background: var(--acc); color: var(--on-acc, #fff); }
.a2-pending { margin-left:6px; font-size:11px; }
.a2-field { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
.a2-inline { flex-direction: row; align-items: center; gap: 6px; display: flex; }
.a2-label { color: var(--fg2); font-size: 12px; }
.a2-options { display: flex; flex-direction: column; gap: 4px; }
.a2-icon { font-size: 18px; }
.a2-tabs { display: flex; flex-direction: column; gap: 6px; }
.a2-tab-titles { display: flex; gap: 10px; border-bottom: 1px solid var(--line); }
.a2-tab-title { border-radius:0; background:transparent; font-size: 12.5px; color: var(--fg2); padding-bottom: 4px; }
.a2-tab-title.on { color: var(--acc); border-bottom: 2px solid var(--acc); }
.a2-unknown { font-size: 11.5px; color: var(--fg2); }
.a2-unknown pre { white-space: pre-wrap; word-break: break-all; margin: 2px 0 0; }
</style>
