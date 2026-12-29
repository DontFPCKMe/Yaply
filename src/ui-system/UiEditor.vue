<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { UiRuntime } from './runtime'
import { validateStyle } from './schema'
import PackageFields from './behavior/PackageFields.vue'
const fields=ref<{source?:any}>()
import UiControlMotion from './UiControlMotion.vue'
import ImportButton from './ImportButton.vue'
import { importPackage } from './packages'
import Icon from '../console/components/Icon.vue'
const rt = inject<UiRuntime>('uiRuntime')!, ctx = inject<any>('ctx'), query = ref(''), tab = ref('layers'), hidden = ref(false), notice = ref(''), cssText = ref(''), clip = ref(''), guides = ref<{ x?: number; y?: number }>({})
const boxes = ref<{ id: string; x: number; y: number; w: number; h: number }[]>([]), property = ref('background-color'), value = ref(''), parent = ref(''), dragLayer = ref('')
const toolbar = ref<HTMLElement>(), toolbarOffset = ref({ x: 0, y: 0 }), toolbarDragging = ref(false)
let toolbarDrag: { pointer: number; x: number; y: number; left: number; top: number; offset: { x: number; y: number } } | undefined
function clampToolbar() {
  const r = toolbar.value?.getBoundingClientRect(); if (!r) return
  toolbarOffset.value = { x: toolbarOffset.value.x + Math.max(-r.left, Math.min(0, innerWidth - r.right)),
    y: toolbarOffset.value.y + Math.max(-r.top, Math.min(0, innerHeight - r.bottom)) }
}
function beginToolbar(event: PointerEvent) {
  if (event.button !== 0 || (event.target as HTMLElement).closest('button,input,select,textarea,a,[role=button]')) return
  const r = toolbar.value!.getBoundingClientRect()
  toolbarDrag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: r.left, top: r.top, offset: { ...toolbarOffset.value } }
  toolbarDragging.value = true; toolbar.value!.setPointerCapture(event.pointerId)
  event.preventDefault(); event.stopPropagation()
}
function endToolbar() {
  const pointer = toolbarDrag?.pointer; toolbarDrag = undefined; toolbarDragging.value = false
  if (pointer != null && toolbar.value?.hasPointerCapture(pointer)) toolbar.value.releasePointerCapture(pointer)
}
const styleKey = computed(() => rt.state.compact ? 'compactStyle' : rt.state.medium ? 'mediumStyle' : 'style')
function device(mode: string) {
  rt.state.compact = mode === 'compact'
  rt.state.medium = mode === 'medium'
}
function breakpoint(event: Event, key: 'compactWidth' | 'mediumWidth') {
  const input = event.target as HTMLInputElement
  attempt(() => rt.commit(d => { d[key] = input.valueAsNumber }))
  input.value = String(rt.scheme.value[key] ?? (key === 'compactWidth' ? 760 : 1200))
}
const focus = computed(() => rt.state.selected[0]), current = computed(() => rt.scheme.value.nodes[focus.value] || {}), modeStyle = computed(() => (current.value[styleKey.value]) || {})
const internalControl = ref('')
const activePackage = computed(() => current.value.kind === 'component'
  ? rt.scheme.value.packages.find(pkg => pkg.id === current.value.packageId)
  : undefined)
const internalControls = computed(() => Object.entries(activePackage.value?.controlMotion || {}))
watch([focus, activePackage], () => { internalControl.value = '' })
const layers = computed(() => {
  const all = rt.list.value, found = all.filter(n => (n.id + ' ' + n.label).toLowerCase().includes(query.value.toLowerCase()))
  const depth = (id: string) => { let n = all.find(n => n.id === id), d = 0, seen = new Set<string>(); while (n?.parent && !seen.has(n.parent)) { seen.add(n.parent); d++; n = all.find(p => p.id === n.parent) }; return Math.min(d, 8) }
  const sorted: typeof all = [], seen = new Set<string>()
  const walk = (n: typeof all[number]) => { if (seen.has(n.id)) return; seen.add(n.id); sorted.push(n); for (const child of all) if (child.parent === n.id) walk(child) }
  for (const n of all) if (!n.parent || !all.some(p => p.id === n.parent)) walk(n)
  for (const n of all) walk(n)
  return sorted.filter(n => found.includes(n)).map(n => ({ ...n, depth: depth(n.id) }))
})
const containers = computed(() => rt.list.value.filter(n => n.accepts && !rt.state.selected.includes(n.id)))
function attempt(fn: () => any) { try { const result = fn(); if (result?.catch) result.catch((e: any) => notice.value = e.message); else notice.value = '' } catch (e: any) { notice.value = e.message } }
function updateBoxes() {
  boxes.value = rt.state.selected.map(id => { const el = rt.target(id)?.el, r = el?.getBoundingClientRect(); return r ? { id, x: r.x, y: r.y, w: r.width, h: r.height } : undefined }).filter(Boolean)
}
let observer: ResizeObserver, mutations: MutationObserver, frame = 0, scanFrame = 0
const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(updateBoxes) }
watch(() => [rt.scheme.value, rt.state.selected, rt.state.revision, rt.state.preview], () => { void nextTick(schedule) }, { deep: false })
watch([focus, styleKey, () => rt.scheme.value], () => { cssText.value = JSON.stringify(modeStyle.value, null, 2); parent.value = current.value.parent || rt.target(focus.value)?.home || '' })
function applyCss() { attempt(() => { const parsed = validateStyle(JSON.parse(cssText.value)); rt.commit(d => { for (const id of rt.state.selected) { const n = d.nodes[id] ||= {}; n[styleKey.value] = { ...parsed } } }) }) }
function setStyle(key: string, val: string) { attempt(() => rt.style(rt.state.selected, { [key]: val })) }
function setLayout(layout: string) {
  setStyle('display', layout === 'free' ? 'block' : layout)
  if (layout === 'free') setStyle('position', 'relative')
  if (layout === 'grid') setStyle('grid-template-columns', 'repeat(2,minmax(0,1fr))')
}
function align(direction: string) {
  const selected = rt.state.selected.map(id => rt.target(id)).filter(Boolean)
  if (!selected.length) return
    const bounds = selected.length > 1 ? selected.map(n => n.el.getBoundingClientRect()) : [selected[0].el.parentElement!.getBoundingClientRect()]
  const left = Math.min(...bounds.map(r => r.left)), right = Math.max(...bounds.map(r => r.right)), top = Math.min(...bounds.map(r => r.top)), bottom = Math.max(...bounds.map(r => r.bottom))
  rt.commit(d => { for (const n of selected) { const rect = n.el.getBoundingClientRect(), config = d.nodes[n.id] ||= {}, key = styleKey.value, style = config[key] ||= {}, matrix = new DOMMatrix(getComputedStyle(n.el).transform); let dx = 0, dy = 0
    if (direction === 'left') dx = left - rect.left; if (direction === 'center') dx = (left + right - rect.width) / 2 - rect.left; if (direction === 'right') dx = right - rect.right
    if (direction === 'top') dy = top - rect.top; if (direction === 'middle') dy = (top + bottom - rect.height) / 2 - rect.top; if (direction === 'bottom') dy = bottom - rect.bottom
    style.transform = 'translate(' + (matrix.m41 + dx) + 'px,' + (matrix.m42 + dy) + 'px)' } })
}
interface DragItem { id: string; el: HTMLElement; r: DOMRect; css: string; tx: number; ty: number }
let drag: { x: number; y: number; mode: string; pointer: number; items: DragItem[]; dx: number; dy: number } | undefined
function begin(event: PointerEvent, mode = 'move') {
  if (event.button !== 0 || rt.state.preview) return
  const nodes = rt.state.selected.map(id => rt.target(id)).filter(Boolean)
  drag = { x: event.clientX, y: event.clientY, pointer: event.pointerId, mode, dx: 0, dy: 0, items: nodes.map(n => { const t = getComputedStyle(n.el).transform, m = new DOMMatrix(t === 'none' ? undefined : t); return { id: n.id, el: n.el, r: n.el.getBoundingClientRect(), css: n.el.style.cssText, tx: m.m41, ty: m.m42 } }) }
  event.preventDefault(); event.stopImmediatePropagation()
}
function pick(event: PointerEvent) {
  const el = event.target as HTMLElement
  if (rt.state.preview || el.closest('[data-ui-editor]')) return
    const chosen = el.closest<HTMLElement>('button,input,select,textarea,header,section,article,[role=button]') || el
    const id = rt.inspect(chosen) || el.closest('[data-ui-id]')?.getAttribute('data-ui-id')
  if (!id) return
  event.preventDefault(); event.stopImmediatePropagation()
  if (!rt.state.selected.includes(id) || event.shiftKey) rt.select(id, event.shiftKey)
  updateBoxes(); begin(event)
}
function moving(e: PointerEvent) {
  if (toolbarDrag?.pointer === e.pointerId) {
    const r = toolbar.value!.getBoundingClientRect(), d = toolbarDrag
    const left = Math.max(0, Math.min(innerWidth - r.width, d.left + e.clientX - d.x))
    const top = Math.max(0, Math.min(innerHeight - r.height, d.top + e.clientY - d.y))
    toolbarOffset.value = { x: d.offset.x + left - d.left, y: d.offset.y + top - d.top }
    e.preventDefault(); return
  }
  if (!drag || e.pointerId !== drag.pointer) return
  let dx = e.clientX - drag.x, dy = e.clientY - drag.y
  if (e.shiftKey) Math.abs(dx) >= Math.abs(dy) ? dy = 0 : dx = 0
  guides.value = {}
  if (rt.state.snap && !e.altKey) {
    dx = Math.round(dx / 8) * 8; dy = Math.round(dy / 8) * 8
    const r = drag.items[0]?.r
    if (r && drag.mode === 'move') {
      const peers = rt.list.value.filter(n => !rt.state.selected.includes(n.id)).slice(0, 150)
      outer: for (const peer of peers) { const b = rt.target(peer.id)?.el.getBoundingClientRect(); if (!b || !b.width) continue
        for (const a of [0, r.width / 2, r.width]) for (const x of [b.left, b.left + b.width / 2, b.right]) if (Math.abs(r.left + dx + a - x) < 5) { dx = x - r.left - a; guides.value.x = x; break outer } }
      outerY: for (const peer of peers) { const b = rt.target(peer.id)?.el.getBoundingClientRect(); if (!b || !b.height) continue
        for (const a of [0, r.height / 2, r.height]) for (const y of [b.top, b.top + b.height / 2, b.bottom]) if (Math.abs(r.top + dy + a - y) < 5) { dy = y - r.top - a; guides.value.y = y; break outerY } }
    }
  }
  drag.dx = dx; drag.dy = dy
  for (const n of drag.items) {
    if (drag.mode === 'resize') { n.el.style.setProperty('width', Math.max(24, n.r.width + dx) + 'px', 'important'); n.el.style.setProperty('height', Math.max(24, n.r.height + dy) + 'px', 'important'); n.el.style.setProperty('flex-shrink', '0', 'important') }
    else n.el.style.setProperty('transform', 'translate(' + (n.tx + dx) + 'px,' + (n.ty + dy) + 'px)', 'important')
  }
  schedule()
}
function end(cancel = false) {
  if (!drag) return
  const last = drag; drag = undefined; guides.value = {}
  for (const n of last.items) n.el.style.cssText = n.css
  if (!cancel && (Math.abs(last.dx) > 1 || Math.abs(last.dy) > 1)) attempt(() => rt.commit(d => { for (const n of last.items) { const c = d.nodes[n.id] ||= {}, key = styleKey.value, s = c[key] ||= {}; if (last.mode === 'resize') { s.width = Math.round(Math.max(24, n.r.width + last.dx)) + 'px'; s.height = Math.round(Math.max(24, n.r.height + last.dy)) + 'px'; s['flex-shrink'] = '0' } else s.transform = 'translate(' + (n.tx + last.dx) + 'px,' + (n.ty + last.dy) + 'px)' } }))
  schedule()
}
function blockClick(e: MouseEvent) { if (!rt.state.preview && !(e.target as HTMLElement)?.closest('[data-ui-editor]')) { e.preventDefault(); e.stopImmediatePropagation() } }
function key(e: KeyboardEvent) {
  if(fields.value)return
  if (e.ctrlKey && e.altKey && e.code === 'KeyI') {
    e.preventDefault()
    e.stopImmediatePropagation()
    rt.state.preview = !rt.state.preview
    return
  }
  if ((e.target as HTMLElement)?.closest('input,textarea,[contenteditable=true]')) return
  if (e.ctrlKey && e.code === 'KeyG') { e.preventDefault(); attempt(() => rt.addGroup(rt.state.selected)) }
  if (e.ctrlKey && e.code === 'KeyC') { e.preventDefault(); copy() }
  if (e.ctrlKey && e.code === 'KeyV') { e.preventDefault(); paste() }
  if (e.ctrlKey && e.code === 'KeyD') { e.preventDefault(); copy(); paste() }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); const amount = e.shiftKey ? 8 : 1; attempt(() => rt.commit(d => { for (const id of rt.state.selected) { const n = rt.target(id); if (!n) continue; const t = getComputedStyle(n.el).transform, m = new DOMMatrix(t === 'none' ? undefined : t), c = d.nodes[id] ||= {}, s = c[styleKey.value] ||= {}; s.transform = 'translate(' + (m.m41 + (e.key === 'ArrowRight' ? amount : e.key === 'ArrowLeft' ? -amount : 0)) + 'px,' + (m.m42 + (e.key === 'ArrowDown' ? amount : e.key === 'ArrowUp' ? -amount : 0)) + 'px)' } })) }
}
function copy() { clip.value = JSON.stringify(rt.state.selected.map(id => ({ id, config: rt.scheme.value.nodes[id] || {} }))); notice.value = '已复制图层配置；原生控件粘贴样式，自定义控件复制实例' }
function paste() {
  if (!clip.value) return
  attempt(() => rt.commit(d => { const values = JSON.parse(clip.value); for (let i = 0; i < values.length; i++) { const n = values[i]; if (n.config.kind === 'component') { d.nodes['component-' + crypto.randomUUID()] = { ...n.config, label: (n.config.label || '组件') + ' 副本' } } else { const id = rt.state.selected[i]; if (id) d.nodes[id] = { ...d.nodes[id], style: { ...n.config.style }, compactStyle: { ...n.config.compactStyle }, mediumStyle: { ...n.config.mediumStyle }, motion: n.config.motion } } } }))
}
async function upload(file: File) {
  if (!rt) return
  try {
    const raw = await importPackage(file)
    if (raw.format === 'yh-ui-scheme') {
      rt.importScheme(raw)
      notice.value = '界面方案已应用。'
    } else if (raw.design) {
      rt.importDesign(raw)
      notice.value = '全界面设计包已应用：布局、图标、交互和动画已更新。'
    } else {
      const pkg=rt.installPackage(raw)
      notice.value=pkg.entry?'已加入组件库。':'已应用组件样式与行为。'
    }
    tab.value = 'library'
    await rt.saveNow()
    if (!rt.state.saved) notice.value = rt.state.error
  } catch (e) {
    notice.value = '导入失败：' + (e instanceof Error ? e.message : String(e))
  }
}
function add(pkg: any, parent?: string) { attempt(() => rt.addComponent(pkg, parent || (rt.target(focus.value)?.accepts ? focus.value : rt.target('chat-main') ? 'chat-main' : 'page-area'))) }
function dropLayer(parent: string) { if (dragLayer.value.startsWith('pkg:')) { const pkg = rt.scheme.value.packages.find(p => p.id === dragLayer.value.slice(4)); if (pkg) add(pkg, parent) } else attempt(() => rt.move([dragLayer.value], parent)); dragLayer.value = '' }
function dropCanvas(e: DragEvent) {
  if ((e.target as HTMLElement).closest('[data-ui-editor]')) return
  let el = (e.target as HTMLElement).closest<HTMLElement>('[data-ui-id]')
  while (el && !rt.target(el.getAttribute('data-ui-id')!)?.accepts) el = el.parentElement?.closest('[data-ui-id]')
  if (el) { e.preventDefault(); dropLayer(el.getAttribute('data-ui-id')!) }
}
function dragOver(e: DragEvent) { if (dragLayer.value && !(e.target as HTMLElement).closest('[data-ui-editor]')) e.preventDefault() }
onMounted(() => {
  rt.scan()
  mutations = new MutationObserver(records => { if (records.some(r => !(r.target as HTMLElement).closest?.('[data-ui-editor]'))) { cancelAnimationFrame(scanFrame); scanFrame = requestAnimationFrame(() => rt.scan()) } })
  mutations.observe(document.body, { childList: true, subtree: true })
  document.addEventListener('pointerdown', pick, true); document.addEventListener('pointermove', moving, true); document.addEventListener('pointerup', pointerUp, true); document.addEventListener('pointercancel', pointerCancel, true); window.addEventListener('blur', pointerCancel)
  document.addEventListener('click', blockClick, true); document.addEventListener('keydown', key, true); document.addEventListener('scroll', schedule, true); window.addEventListener('resize', schedule); window.addEventListener('resize', clampToolbar); document.addEventListener('drop', dropCanvas, true); document.addEventListener('dragover', dragOver, true)
  observer = new ResizeObserver(schedule); for (const node of rt.live.values()) observer.observe(node.el); updateBoxes()
})
function pointerUp() { endToolbar(); end() }
function pointerCancel() { endToolbar(); end(true) }
onBeforeUnmount(() => {
  endToolbar(); end(true); observer?.disconnect(); mutations?.disconnect(); cancelAnimationFrame(frame); cancelAnimationFrame(scanFrame)
  document.removeEventListener('pointerdown', pick, true); document.removeEventListener('pointermove', moving, true); document.removeEventListener('pointerup', pointerUp, true); document.removeEventListener('pointercancel', pointerCancel, true); window.removeEventListener('blur', pointerCancel)
  document.removeEventListener('click', blockClick, true); document.removeEventListener('keydown', key, true); document.removeEventListener('scroll', schedule, true); window.removeEventListener('resize', schedule); window.removeEventListener('resize', clampToolbar); document.removeEventListener('drop', dropCanvas, true); document.removeEventListener('dragover', dragOver, true)
})
</script>
<template>
  <Teleport to="body"><div class="yh-studio" data-ui-editor="true" :class="{ 'yh-studio-preview': rt.state.preview }" @click.stop>
    <PackageFields v-if="fields" :key="fields.source?.id||'create'" :source="fields.source" :runtime="rt" @close="fields=undefined"/>
    <header ref="toolbar"  class="yh-studio-top" :class="{ dragging: toolbarDragging }" :style="{ transform: `translate(${toolbarOffset.x}px, ${toolbarOffset.y}px)` }" @pointerdown="beginToolbar" @lostpointercapture="endToolbar"><div class="yh-studio-brand"><Icon name="sliders" :size="18" /><strong>UI Studio</strong><span>LIVE</span></div><input aria-label="方案名称" :value="rt.scheme.value.name" @change="attempt(() => rt.commit(d => d.name = ($event.target as HTMLInputElement).value))" /><select aria-label="编辑页面" :value="ctx.console.state.currentPage" @change="ctx.console.goto(($event.target as HTMLSelectElement).value)"><option v-for="page in ctx.console.pages" :key="page.path" :value="page.path">{{ page.name }}</option></select><div class="yh-studio-actions"><button aria-label="撤销 UI 修改" :disabled="!rt.state.canUndo" @click="rt.history()"><Icon name="undo" :size="16" /></button><button aria-label="重做 UI 修改" :disabled="!rt.state.canRedo" @click="rt.history(true)"><Icon name="redo" :size="16" /></button><button :class="{ on: rt.state.preview }" title="Ctrl+Alt+I 切换编辑与预览" @click="rt.state.preview = !rt.state.preview">{{ rt.state.preview ? '返回编辑' : '交互预览' }}</button><button @click="hidden = !hidden">{{ hidden ? '显示面板' : '收起面板' }}</button><button @click="rt.saveNow()">{{ rt.state.saved ? '已保存' : '保存方案' }}</button><button class="yh-studio-done" @click="rt.state.editing = false; rt.state.preview = false">完成编辑</button></div></header>
    <aside v-if="!hidden && !rt.state.preview" class="yh-studio-layers"><div class="yh-studio-tabs"><button :class="{ on: tab === 'layers' }" @click="tab = 'layers'">图层</button><button :class="{ on: tab === 'library' }" @click="tab = 'library'">组件库</button></div><template v-if="tab === 'layers'"><input v-model="query" aria-label="搜索 UI 图层" placeholder="搜索界面中的图层…" /><div class="yh-layer-list"><button v-for="n in layers" :key="n.id" class="yh-layer" :class="{ selected: rt.state.selected.includes(n.id) }" :style="{ paddingLeft: 10 + n.depth * 10 + 'px' }" :title="n.id" :draggable="n.movable" @dragstart="dragLayer = n.id" @dragend="dragLayer = ''" @dragover.prevent @drop.prevent="dropLayer(n.id)" @click="rt.select(n.id, $event.shiftKey)"><Icon :name="n.accepts ? 'grid' : 'page'" :size="14" /><span>{{ n.label }}</span><small v-if="!n.movable">固定</small></button></div><div class="yh-layer-tools"><button @click="attempt(() => rt.addGroup(rt.state.selected))">分组</button><button @click="copy">复制</button><button @click="paste">粘贴</button></div></template><template v-else><div v-if="rt.scheme.value.design?.layouts.length" class="yh-studio-help"><strong>设计包布局</strong><button v-for="layout in rt.scheme.value.design.layouts" :key="layout.id" @click="attempt(() => rt.applyLayout(layout.id))">{{ layout.name }}</button></div><p class="yh-studio-help">拖动组件到真实容器或图层上。HTML、Web Components 与已构建 Vue 包均在沙箱中运行。</p><ImportButton class="yh-studio-import" @select="upload" ><Icon name="plus" :size="16" /> 导入组件或方案</ImportButton><button @click="fields={}">新建组件包</button><div v-for="pkg in rt.scheme.value.packages"  :key="pkg.id" class="yh-library-item" :draggable="!!pkg.entry" @dragstart="dragLayer = 'pkg:' + pkg.id" @dragend="dragLayer = ''"><Icon name="puzzle" :size="20" /><div><strong>{{ pkg.name }}</strong><small>{{ pkg.description || pkg.id }}</small></div><button :aria-label="'编辑组件 '+pkg.name" @click="fields={source:pkg}">编辑</button><button v-if="pkg.entry" :aria-label="'添加组件 ' + pkg.name"  @click="add(pkg)">+</button></div><p v-if="!rt.scheme.value.packages.length" class="yh-studio-help">可新建样式与交互规则，或导入现有组件包。</p></template></aside>
    <aside v-if="!hidden && !rt.state.preview" class="yh-studio-properties"><header><strong>设计属性</strong><small>{{ rt.state.selected.length }} 个选中图层</small></header><div class="yh-studio-device">
      <button :class="{on:styleKey==='style'}" @click="device('base')">基础</button>
      <button :class="{on:rt.state.medium}" @click="device('medium')">中屏</button>
      <button :class="{on:rt.state.compact}" @click="device('compact')">窄屏</button>
    </div>
    <div class="yh-breaks">
      <label>窄屏上限<input type="number" min="320" :max="(rt.scheme.value.mediumWidth || 1200)-1" :value="rt.scheme.value.compactWidth || 760" @change="breakpoint($event,'compactWidth')"></label>
      <label>中屏上限<input type="number" :min="(rt.scheme.value.compactWidth || 760)+1" max="3840" :value="rt.scheme.value.mediumWidth || 1200" @change="breakpoint($event,'mediumWidth')"></label>
    </div>
    <p class="yh-studio-help">单位为 px。中屏和窄屏分别覆盖基础样式，调整窗口宽度即可预览。</p>
    <button v-if="focus && styleKey !== 'style'" @click="attempt(() => rt.commit(d => { for(const id of rt.state.selected) if(d.nodes[id]) delete d.nodes[id][styleKey] }))">清除此档所选覆盖</button>
    <template v-if="focus"><label>图层名称<input :value="current.label || rt.target(focus)?.label" @change="attempt(() => rt.patch(focus, { label: ($event.target as HTMLInputElement).value }))" /></label>
      <label v-if="internalControls.length">动画控件
        <select v-model="internalControl">
          <option value="">组件容器</option>
          <option v-for="[id, control] in internalControls" :key="id" :value="id">{{ control.label || id }}</option>
        </select>
      </label>
      <UiControlMotion :key="focus + ':' + internalControl"
        :motion="internalControl ? current.controlMotion?.[internalControl] : current.motion"
        :fallback="rt.motionDefaults(focus, internalControl || undefined)"
        @change="(trigger, step) => attempt(() => rt.setControlMotion(focus, trigger, step, internalControl || undefined))"
        @preview="trigger => attempt(() => { rt.state.preview = true; rt.animate(focus, trigger, internalControl || undefined) })" />
      <section><h3>布局与约束</h3><div class="yh-studio-device"><button aria-label="图层向前排列" @click="attempt(() => rt.reorder(focus,-1))">向前排列</button><button aria-label="图层向后排列" @click="attempt(() => rt.reorder(focus,1))">向后排列</button></div><div class="yh-studio-device"><button @click="setLayout('flex')">Flex</button><button @click="setLayout('grid')">Grid</button><button @click="setLayout('free')">自由</button></div><div class="yh-field-grid"><label v-for="[k, label] in [['width','宽度'],['height','高度'],['gap','间距'],['padding','内边距'],['border-radius','圆角'],['opacity','透明度'],['grid-template-columns','Grid 列'],['grid-template-rows','Grid 行'],['grid-column','列位置'],['grid-row','行位置'],['order','排列顺序'],['flex','弹性比例']]" :key="k">{{ label }}<input :aria-label="'UI ' + label" :value="modeStyle[k] || ''" :placeholder="k === 'opacity' ? '1' : 'auto'" @change="setStyle(k, ($event.target as HTMLInputElement).value)" /></label></div><label>方向<select :value="modeStyle['flex-direction'] || 'row'" @change="setStyle('flex-direction', ($event.target as HTMLSelectElement).value)"><option value="row">水平</option><option value="column">垂直</option><option value="row-reverse">水平反向</option><option value="column-reverse">垂直反向</option></select></label><label>定位<select :value="modeStyle.position || 'relative'" @change="setStyle('position', ($event.target as HTMLSelectElement).value)"><option>relative</option><option>absolute</option><option>static</option></select></label><label>父容器<select v-model="parent" :disabled="!rt.target(focus)?.movable" @change="attempt(() => rt.move(rt.state.selected, parent))"><option value="">原始位置</option><option v-for="c in containers" :key="c.id" :value="c.id">{{ c.label }}</option></select></label><div class="yh-align"><button v-for="[dir, label] in [['left','左'],['center','水平中'],['right','右'],['top','上'],['middle','垂直中'],['bottom','下']]" :key="dir" :aria-label="'对齐' + label" @click="attempt(() => align(dir))">{{ label }}</button></div></section><section><h3>外观</h3><label v-for="[k, label] in [['background-color','背景色'],['color','文字颜色'],['font-family','字体'],['font-size','字号']]" :key="k">{{ label }}<input :aria-label="'UI ' + label" :value="modeStyle[k] || ''" placeholder="继承" @change="setStyle(k, ($event.target as HTMLInputElement).value)" /></label><label>CSS 属性<input v-model="property" placeholder="grid-template-columns" /></label><div class="yh-style-entry"><input v-model="value" aria-label="CSS 属性值" @keydown.enter="setStyle(property, value)" /><button @click="setStyle(property, value)">应用</button></div></section><section v-if="current.kind === 'component'"><h3>组件属性</h3><label v-for="(p, key) in rt.scheme.value.packages.find(p => p.id === current.packageId)?.properties || {}" :key="key">{{ p.label || key }}<input :type="p.type === 'boolean' ? 'checkbox' : p.type === 'number' ? 'number' : 'text'" :checked="!!current.props?.[key]" :value="current.props?.[key]" @change="attempt(() => rt.patch(focus, { props: { ...current.props, [key]: p.type === 'boolean' ? ($event.target as HTMLInputElement).checked : p.type === 'number' ? Number(($event.target as HTMLInputElement).value) : ($event.target as HTMLInputElement).value } }))" /></label><label>替换原生区域<select :value="current.replace || ''" @change="attempt(() => rt.patch(focus, { replace: ($event.target as HTMLSelectElement).value || undefined }))"><option value="">作为附加组件</option><option v-for="n in rt.list.value.filter(n => !rt.scheme.value.nodes[n.id]?.kind && n.movable && !rt.target(n.id)?.el.contains(rt.target(focus)?.el!))" :key="n.id" :value="n.id">{{ n.label }}</option></select></label><p class="yh-studio-help">替换会保留原组件状态。业务权限在设置 → UI 设置中授权。</p></section><details><summary>CSS JSON</summary><textarea v-model="cssText" aria-label="图层 CSS JSON" spellcheck="false" /><button @click="applyCss">应用 CSS JSON</button></details><button class="yh-studio-reset" @click="attempt(() => rt.remove(rt.state.selected))">{{ current.kind ? '删除 / 取消分组' : '重置选中图层' }}</button></template><p v-else class="yh-studio-help">点击真实界面或图层树选择控件。Shift 多选，拖动调整位置，角点调整尺寸。</p></aside>
    <template v-if="!rt.state.preview"><div v-for="b in boxes" :key="b.id" class="yh-selection" :style="{ left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' }"><span>{{ rt.target(b.id)?.label }} · {{ Math.round(b.w) }} × {{ Math.round(b.h) }}</span><button aria-label="调整图层大小" @pointerdown="begin($event, 'resize')" /></div><div v-if="guides.x !== undefined" class="yh-guide vertical" :style="{ left: guides.x + 'px' }" /><div v-if="guides.y !== undefined" class="yh-guide horizontal" :style="{ top: guides.y + 'px' }" /></template>
    <footer class="yh-studio-footer"><span :class="{ error: notice || rt.state.error }">{{ notice || rt.state.error || (rt.state.preview ? '交互预览 · 所有原有功能可正常操作' : '正在编辑实际界面 · Shift 多选 / 约束轴 · Alt 暂停吸附') }}</span><label><input type="checkbox" v-model="rt.state.snap" /> 8px 吸附</label><button @click="rt.reset()">恢复默认</button><small>Esc 退出 · Ctrl+Alt+Shift+R 恢复</small></footer>
  </div></Teleport>
</template>
<style scoped>
.yh-studio-properties :deep(.yh-control-motion label){display:grid;gap:5px;margin:8px 0;color:var(--fg2);font-size:11px}
.yh-studio-properties :deep(.yh-control-motion :is(input,select)){width:100%;min-width:0;color:var(--fg);background:var(--bg);border:1px solid var(--line);border-radius:7px;padding:6px 8px;font:inherit}
.yh-studio-properties :deep(.yh-control-motion button){font:inherit;color:var(--fg);background:transparent;border:1px solid transparent;border-radius:7px;padding:5px 6px;cursor:pointer}
.yh-studio-properties :deep(.yh-control-motion button.on){color:var(--acc);background:var(--acc-soft)}
.yh-studio-properties :deep(.yh-control-motion button:disabled){opacity:.4;cursor:default}
.yh-studio-properties :deep(.yh-control-motion .yh-studio-device){display:flex;gap:2px;padding:3px;border-radius:8px;background:var(--bg)}
.yh-studio-properties :deep(.yh-control-motion .yh-studio-device button){flex:1}
.yh-studio-properties :deep(.yh-control-motion .yh-field-grid){display:grid;grid-template-columns:1fr 1fr;gap:0 8px}
.yh-studio-properties :deep(.yh-control-motion .yh-motion-preview){border-color:var(--line);margin-top:2px;width:100%}

.yh-studio-top { cursor: grab; touch-action: none; user-select: none; z-index: 2; }
.yh-studio-top.dragging { cursor: grabbing; }
.yh-studio-top :is(button,input,select) { cursor: auto; touch-action: auto; }

.yh-studio{position:fixed;inset:0;pointer-events:none;z-index:2147483600;color:var(--fg);font:12px/1.45 system-ui}.yh-studio *{box-sizing:border-box}.yh-studio-top,.yh-studio-layers,.yh-studio-properties,.yh-studio-footer{pointer-events:auto;background:var(--card);border:1px solid var(--line);box-shadow:0 4px 24px #0002}.yh-studio button{color:var(--fg);background:transparent;border:1px solid transparent;padding:6px 9px;border-radius:7px;font:inherit;cursor:pointer;transition:background 140ms ease,transform 120ms cubic-bezier(.23,1,.32,1)}.yh-studio button:hover{background:var(--card2)}.yh-studio button:active{transform:scale(.97)}.yh-studio button:disabled{opacity:.35;cursor:default}.yh-studio button.on{color:var(--acc);background:var(--acc-soft)}.yh-studio input,.yh-studio select,.yh-studio textarea{min-width:0;max-width:100%;padding:7px 8px;border:1px solid var(--line);border-radius:7px;background:var(--bg);color:var(--fg);font:inherit}.yh-studio input:focus,.yh-studio textarea:focus{outline:1px solid var(--acc);outline-offset:1px}.yh-studio-top{position:absolute;inset:8px 10px auto;height:50px;border-radius:12px;display:flex;align-items:center;gap:18px;padding:6px 10px}.yh-studio-brand{display:flex;align-items:center;gap:8px;white-space:nowrap}.yh-studio-brand span{font-size:9px;letter-spacing:1px;background:var(--acc-soft);color:var(--acc);padding:3px 5px;border-radius:5px}.yh-studio-top>select{max-width:150px}.yh-studio-top>input{width:140px;background:transparent;border-color:transparent}.yh-studio-actions{display:flex;gap:4px;margin-left:auto;align-items:center}.yh-studio-actions>button:first-child,.yh-studio-actions>button:nth-child(2){display:grid;place-items:center}.yh-studio button.yh-studio-done{background:var(--acc);color:var(--on-acc,var(--bg));padding:8px 13px}.yh-studio-layers,.yh-studio-properties{position:absolute;top:68px;bottom:48px;width:232px;border-radius:12px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}.yh-studio-layers{left:10px;display:flex;flex-direction:column;padding:10px 0}.yh-studio-tabs{display:flex;padding:0 10px 12px;gap:6px}.yh-studio-layers>input{margin:0 10px 10px}.yh-layer-list{flex:1;overflow:auto}.yh-layer{display:flex;align-items:center;gap:6px;width:100%;text-align:left;border-radius:0!important;min-height:32px}.yh-layer span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}.yh-layer small{font-size:9px;color:var(--fg2)}.yh-layer.selected{background:var(--acc-soft)!important;color:var(--acc)!important;border-left:2px solid var(--acc)}.yh-layer-tools{border-top:1px solid var(--line);padding:8px 8px 0;display:flex;justify-content:space-between}.yh-studio-properties{right:10px;width:268px;padding:15px}.yh-studio-properties>header{display:flex;align-items:center;justify-content:space-between;margin-bottom:16px}.yh-studio small,.yh-studio-help{color:var(--fg2)}.yh-studio-properties label{display:grid;gap:5px;margin:10px 0;color:var(--fg2);font-size:11px}.yh-studio-properties label input,.yh-studio-properties select{width:100%;color:var(--fg)}.yh-studio-properties input[type=checkbox]{width:auto;justify-self:start}.yh-studio-properties h3{font-size:11px;letter-spacing:.4px;margin:0 0 10px}.yh-studio-properties section{border-top:1px solid var(--line);padding-top:14px;margin-top:16px}.yh-studio-device{display:flex;gap:4px;background:var(--bg);border-radius:8px;padding:3px}.yh-studio-device>button{flex:1;padding:5px}.yh-field-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 10px}.yh-align{display:grid;grid-template-columns:repeat(3,1fr);gap:3px}.yh-align button{border:1px solid var(--line)}.yh-studio-help{padding:8px 12px;font-size:11px;line-height:1.7}.yh-studio-properties .yh-studio-help{padding:0}.yh-style-entry{display:flex;gap:5px}.yh-style-entry>input{width:100%}.yh-studio details{margin-top:18px}.yh-studio summary{cursor:pointer;color:var(--fg2)}.yh-studio textarea{width:100%;min-height:170px;margin:8px 0;font:11px/1.5 monospace;resize:vertical}.yh-studio-reset{color:var(--danger,#dc6575)!important;margin-top:18px;border:1px solid var(--line)!important;width:100%}.yh-library-item{padding:14px 12px;display:flex;gap:8px;border-bottom:1px solid var(--line);cursor:grab}.yh-library-item>div{display:grid;gap:4px;flex:1;min-width:0}.yh-library-item small{font-size:10px;overflow-wrap:anywhere}.yh-studio-import{margin:8px 12px;display:block;padding:0;border:1px dashed var(--acc);border-radius:8px;cursor:pointer;color:var(--acc)}.yh-studio-import input{display:none}.yh-selection{position:fixed;border:1.5px solid #8b7aff;pointer-events:none;z-index:-1}.yh-selection>span{position:absolute;bottom:100%;left:0;background:#7161da;color:#fff;font-size:10px;white-space:nowrap;padding:2px 5px}.yh-selection button{position:absolute;bottom:-4px;right:-4px;width:9px;height:9px;min-height:0;border:1px solid #7161da;background:#fff!important;border-radius:0;padding:0;pointer-events:auto;cursor:nwse-resize}.yh-guide{position:fixed;background:#e450a1;pointer-events:none;z-index:-1}.yh-guide.vertical{width:1px;inset-block:58px 40px}.yh-guide.horizontal{height:1px;inset-inline:0}.yh-studio-footer{position:absolute;bottom:8px;left:10px;right:10px;height:32px;display:flex;gap:12px;align-items:center;border-radius:8px;padding:4px 10px;font-size:10px}.yh-studio-footer>span{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.yh-studio-footer .error{color:var(--danger,#dc6575)}.yh-studio-footer label{display:flex;align-items:center;gap:4px}.yh-studio-footer input{margin:0}.yh-studio-preview .yh-studio-top{opacity:.92}@media(max-width:900px){.yh-studio-layers{width:190px}.yh-studio-properties{width:235px}.yh-studio-brand>span,.yh-studio-top>input,.yh-studio-footer>small{display:none}.yh-studio-top{gap:6px}.yh-studio-actions{gap:0}.yh-studio button{padding:6px}.yh-studio-brand strong{font-size:11px}}@media(max-width:600px){.yh-studio-layers{width:155px}.yh-studio-properties{width:190px}.yh-studio-brand{display:none}.yh-studio-top{height:auto;min-height:46px}.yh-studio-actions{flex-wrap:wrap;margin:0}.yh-studio-footer>label{display:none}.yh-studio-properties{padding:9px}}@media(prefers-reduced-motion:reduce){.yh-studio button{transition:none}}
.yh-studio .yh-studio-device{display:grid;grid-template-columns:repeat(3,1fr)}
.yh-breaks{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.yh-breaks label,.yh-breaks input{min-width:0;width:100%}
.yh-studio .yh-breaks label{display:grid;grid-template-columns:1fr;gap:4px}
.yh-breaks input{transition:border-color .16s,box-shadow .16s}
.yh-breaks input:focus{box-shadow:0 0 0 2px var(--acc-soft)}
@media(prefers-reduced-motion:reduce){.yh-breaks input{transition:none}}
</style>
