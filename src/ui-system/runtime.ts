import './telegram.css'
import { frameStyle } from './tracks'
import { appearanceCss } from './appearance'
import { computed, reactive, shallowRef, markRaw, watch, type Directive } from 'vue'
import { assertTree, defaultScheme, validateScheme, validateStyle, validId, validateDesign, DEFAULT_MOTION, type UiDesign, type UiScheme, type UiNodeConfig, type UiMotion, type UiMotionStep, type UiMotionTrigger, type UiPermission, type UiPackage } from './schema'
import { validatePackage, packageHash } from './packages'
import { COMPONENT_CONTROL_MOTION, COMPONENT_FRAME_MOTION, DEFAULT_STEPS, FADE_KEYFRAMES, motionPreview, nodeMotionCss } from './motion'
export interface LiveNode { id: string; label: string; el: HTMLElement; movable: boolean; accepts: boolean; home: string; selector?: string }
const DB = 'yh-ui-system-v1'
export function uiElementToken(source: string) {
  let hash = 2166136261
  for (const character of source) {
    hash ^= character.charCodeAt(0)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}
async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => { const request = indexedDB.open(DB, 1); request.onupgradeneeded = () => request.result.createObjectStore('state'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })
}
async function readStore(): Promise<any> {
  const db = await database()
  try { return await new Promise((resolve, reject) => { const r = db.transaction('state').objectStore('state').get('document'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) }) } finally { db.close() }
}
async function writeStore(value: any, key = 'document') {
  const db = await database()
  try { await new Promise<void>((resolve, reject) => { const tx = db.transaction('state', 'readwrite'); tx.objectStore('state').put(value, key); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('UI 保存中断')) }) } finally { db.close() }
}
import {bindNativeControls} from './behavior/runtime'
import {compose,hasRules} from './behavior/model'
import {checkedPackages} from './packages'
export function createUiRuntime(ctx: any) {
  const state = reactive({ editing: false, preview: false, selected: [] as string[], revision: 0, error: '', saved: false, loaded: false, canUndo: false, canRedo: false, compact: false, medium: false, snap: true, grants: {} as Record<string, UiPermission[]> })
  const scheme = shallowRef<UiScheme>(defaultScheme())
  const schemes = shallowRef<UiScheme[]>([]), live = new Map<string, LiveNode>()
  const componentPreviews = new Map<string, (control: string, trigger: UiMotionTrigger) => void>()
  const hashes = new WeakMap<UiPackage, string>(), readyNodes = new Set<string>(), past: string[] = [], future: string[] = []
  let sheet: HTMLStyleElement | undefined, saveTimer: ReturnType<typeof setTimeout>, disposed = false, generation = 0, pendingSave: Promise<void> = Promise.resolve(), resizeFrame = 0
  let safeMode = new URLSearchParams(location.search).get('ui-safe') === '1'
  const snapshot = () => JSON.stringify({ compactWidth: scheme.value.compactWidth, mediumWidth: scheme.value.mediumWidth, nodes: scheme.value.nodes, name: scheme.value.name, design: scheme.value.design })
  const target = (id: string) => { void state.revision; return live.get(id) }
  const list = computed(() => { void state.revision; return Array.from(live.values()).map(n => ({ id: n.id, label: scheme.value.nodes[n.id]?.label || n.label, parent: scheme.value.nodes[n.id]?.parent || n.home, movable: n.movable, accepts: n.accepts })) })
  const active = () => !safeMode && !ctx.lock?.isLocked && ctx.auth?.state?.status === 'ready'
  const packages=computed(()=>scheme.value.packages)
  const enabled=computed(()=>{void state.revision;return active()||(state.editing&&!ctx.lock?.isLocked&&ctx.auth?.state?.status==="ready")})
  const controls=bindNativeControls(ctx,live,()=>enabled.value,()=>packages.value,async(owner,op)=>{
    const pkg=packages.value.find(p=>p.id===owner)
    return !!pkg&&pkg.permissions.includes(op as UiPermission)&&(await grants(pkg)).includes(op as UiPermission)&&packages.value.includes(pkg)
  },error=>{state.error=error;reset()})
  function previewPackage(raw?:unknown){
    if(!raw){controls.preview.value=undefined;return}
    const pkg=validatePackage(raw)
    controls.preview.value=checkedPackages([...packages.value.filter(p=>p.id!==pkg.id),pkg])
  }
  const design = computed(() => {
    void state.revision
    return active() ? scheme.value.design : undefined
  })
  const interactions = computed(() => design.value?.interactions)
  const ripples = new Set<HTMLElement>()
  function clearRipples() { for (const el of ripples) el.remove(); ripples.clear() }
  function onPress(event: PointerEvent) {
    if (!interactions.value?.ripple || !design.value?.motion.enabled || event.button !== 0 ||
        (state.editing && !state.preview) || matchMedia('(prefers-reduced-motion:reduce)').matches) return
    const el = (event.target as Element)?.closest?.<HTMLElement>('.console button,.conversation-item,.mm-item,.more-item,.rm-item')
    if (!el || el.matches(':disabled,[aria-disabled=true]') || el.closest('[data-ui-editor],.bubble')) return
    const wave = design.value.tracks?.ripple
    if (wave?.duration === 0) return
    const box = el.getBoundingClientRect()
    if (!box.width || !box.height || !design.value.motion.duration) return
    const mask = document.createElement('span'), dot = document.createElement('span')
    mask.setAttribute('aria-hidden','true')
    mask.className = 'yh-touch-wave'
    Object.assign(mask.style, { position:'fixed', pointerEvents:'none', overflow:'hidden', zIndex:'2147483000',
      top:box.y+'px', left:box.x+'px', width:box.width+'px', height:box.height+'px', borderRadius:getComputedStyle(el).borderRadius })
    const size = Math.hypot(box.width,box.height) * 2
    Object.assign(dot.style, { position:'absolute', borderRadius:'50%', pointerEvents:'none', background:getComputedStyle(el).color,
      width:size+'px', height:size+'px', left:event.clientX-box.x-size/2+'px', top:event.clientY-box.y-size/2+'px' })
    mask.append(dot); document.body.append(mask); ripples.add(mask)
    const animation = dot.animate(wave?.frames?.map(frameStyle) ?? [{ transform:'scale(0)', opacity:.18 }, { transform:'scale(.74)', opacity:.16, offset:.62 }, { transform:'scale(1)', opacity:0 }],
      { duration:wave?.duration ?? design.value.motion.duration * 1.6, easing:wave?.easing ?? design.value.motion.easing })
    animation.onfinish = animation.oncancel = () => { mask.remove(); ripples.delete(mask) }
  }
  window.addEventListener('pointerdown',onPress,{capture:true,passive:true})
  const fading=new WeakMap<HTMLElement,number>()
  function showScroll(e:Event){
    const el=e.target
    if(!(el instanceof HTMLElement) || !(design.value as any)?.telegram)return
    el.classList.add('tg-scroll','tg-fade')
    clearTimeout(fading.get(el))
    fading.set(el,window.setTimeout(()=>{el.classList.remove('tg-scroll');fading.delete(el)},1000))
  }
  document.addEventListener('scroll',showScroll,true)
  function render() {
    if (!active() || !scheme.value.design?.interactions?.ripple) clearRipples()
    if (!sheet) { sheet = document.createElement('style'); sheet.dataset.yhUi = 'runtime'; document.head.append(sheet) }
    document.documentElement.setAttribute('data-yh-ui-active', String(active()))
    document.documentElement.toggleAttribute('data-yaply', design.value?.surfaces?.workspace?.['--yh-yaply'] === '1')
    const colors = (design.value as any)?.telegram
    document.documentElement.toggleAttribute('data-tg', !!colors)
    document.documentElement.toggleAttribute('data-tg-full', !!colors && !!interactions.value?.extendedDesktop)
    document.documentElement.toggleAttribute('data-tg-still', !!colors && !design.value?.motion.enabled)
    if (safeMode) { sheet.textContent = ''; return }
    const scope = 'html[data-yh-ui-active="true"]'
    const rules: string[] = [FADE_KEYFRAMES], compact: string[] = [], medium: string[] = []
    if (colors) rules.push('html[data-tg]{'+Object.entries(colors).map(([key,value])=>'--tg-'+key+':'+value).join(';')+'}')
    const selectorFor = (id: string) => scope + ' ' + (scheme.value.nodes[id]?.selector || '[data-ui-id="' + id + '"]')
    const rule = (id: string, values: Record<string, string> = {}) => selectorFor(id) + '{' + Object.entries(values).map(([k, v]) => k + ':' + v + '!important').join(';') + '}'
    for (const [id, config] of Object.entries(scheme.value.nodes)) { rules.push(rule(id, config.style)); compact.push(rule(id, config.compactStyle)); if (config.mediumStyle && Object.keys(config.mediumStyle).length) medium.push(rule(id, config.mediumStyle)) }
    for (const [id, config] of Object.entries(scheme.value.nodes)) {
      if (config.replace && config.kind === 'component' && readyNodes.has(id) && scheme.value.packages.some(p => p.id === config.packageId) && live.get(config.replace)?.movable && !live.get(config.replace)!.el.contains(live.get(id)?.el)) rules.push(rule(config.replace, { display: 'none' }))
    }
    if (scheme.value.design) rules.push(appearanceCss(scheme.value.design, scope, scheme.value.compactWidth))
    // The wallpaper has its own non-interactive layer, above any scheme background.
    rules.push(scope + ' [data-ui-id="messages"] > .messages{background:transparent!important}')
    const nav = scheme.value.nodes.navigation?.style
    if (nav?.['flex-direction'] === 'row') {
      rules.push(scope + ' [data-ui-id="navigation"] :is(.rail-items,.rail-foot){flex-direction:row!important;width:auto!important;min-width:0;overflow-y:visible;overflow-x:auto}')
      rules.push(scope + ' [data-ui-id="navigation"] .rail-btn{flex-shrink:0}' )
      rules.push(scope + ' [data-ui-id="navigation"] .rail-menu{left:auto;right:0;bottom:auto;top:100%}')
    }
    for (const [id, node] of Object.entries(scheme.value.nodes)) {
      const motion = node.kind === 'component' ? { ...motionDefaults(id), ...node.motion } : node.motion
      if (motion) rules.push(nodeMotionCss(id, selectorFor(id), motion))
    }
    const { compactWidth = 760, mediumWidth = 1200 } = scheme.value
    const css = rules.join('\n') +
      `@media (width > ${compactWidth}px) and (width <= ${mediumWidth}px){${medium.join('\n')}}` +
      `@media(max-width:${compactWidth}px){${compact.join('\n')}}`
    if (sheet.textContent !== css) sheet.textContent = css
  }
  function scheduleSave() { state.saved = false; clearTimeout(saveTimer); saveTimer = setTimeout(() => void saveNow(), 700) }
  async function saveNow() {
    clearTimeout(saveTimer)
    const all = schemes.value.map(s => s.id === scheme.value.id ? scheme.value : s)
    if (!all.some(s => s.id === scheme.value.id)) all.push(scheme.value)
    schemes.value = all
    const payload = JSON.parse(JSON.stringify({ version: 1, active: safeMode ? '' : scheme.value.id, schemes: all, grants: state.grants }))
    const gen = generation
    pendingSave = pendingSave.catch(() => {}).then(() => writeStore(payload)).then(() => { if (gen === generation) state.saved = true }).catch(e => { state.error = 'UI 未能保存：' + (e?.message || e); state.saved = false })
    await pendingSave
  }
  function changed() {
    generation++
    schemes.value = [...schemes.value.filter(s => s.id !== scheme.value.id), scheme.value]
    render(); scheduleSave(); state.revision++; state.canUndo = past.length > 0; state.canRedo = future.length > 0
  }
  function commit(mutator: (draft: UiScheme) => void) {
    const before = snapshot(), draft: UiScheme = { ...scheme.value, nodes: JSON.parse(JSON.stringify(scheme.value.nodes)), design: scheme.value.design ? JSON.parse(JSON.stringify(scheme.value.design)) : undefined }
    mutator(draft)
    for (const [id, n] of Object.entries(draft.nodes)) if (live.get(id)?.selector) n.selector = live.get(id).selector
    const checked = validateScheme(draft)
    if (JSON.stringify({ compactWidth: checked.compactWidth, mediumWidth: checked.mediumWidth, nodes: checked.nodes, name: checked.name, design: checked.design }) === before) return
    past.push(before); if (past.length > 60) past.shift(); future.length = 0
    scheme.value = { ...checked, packages: draft.packages }; safeMode = false; changed()
  }
  function patch(id: string, patch: Partial<UiNodeConfig>) {
    if (!validId(id)) throw new Error('图层 ID 无效')
    commit(draft => { draft.nodes[id] = { ...draft.nodes[id], ...patch } })
  }
  function style(ids: string[], value: Record<string, string>, compact = state.compact) {
    const values = validateStyle(value), key = compact ? 'compactStyle' : state.medium ? 'mediumStyle' : 'style'
    commit(draft => { for (const id of ids) { if (!validId(id)) continue; const config = draft.nodes[id] ||= {}; config[key] = { ...config[key], ...values }; for (const k of Object.keys(value)) if (!value[k]) delete config[key][k] } })
  }
  function history(redo = false) {
    const from = redo ? future : past, to = redo ? past : future, next = from.pop(); if (!next) return
    to.push(snapshot()); const parsed = JSON.parse(next); scheme.value = { ...scheme.value, compactWidth: parsed.compactWidth, mediumWidth: parsed.mediumWidth, nodes: parsed.nodes, name: parsed.name, design: parsed.design }; changed()
  }
  function canMove(id: string, parent: string) {
    const n = live.get(id), p = live.get(parent)
    if (!n?.movable || !p?.accepts || id === parent || n.el.contains(p.el)) return false
    try { assertTree({ ...scheme.value.nodes, [id]: { ...scheme.value.nodes[id], parent } }); return true } catch { return false }
  }
  function move(ids: string[], parent: string) {
    if (ids.some(id => !canMove(id, parent))) throw new Error('无法移动到此图层（不能形成循环或移出固定区域）')
    commit(draft => { for (const id of ids) draft.nodes[id] = { ...draft.nodes[id], parent } })
  }
  function portal(id: string): HTMLElement | undefined {
    void state.revision
    const override=controls.portal(id)
    if(override && override!==live.get(id)?.home && canMove(id,override))return live.get(override)?.el
    if (safeMode) return
    const parent = scheme.value.nodes[id]?.parent
    // Returning to a native region's original home must restore its Vue anchor,
    // rather than append it after siblings and silently reorder the chat UI.
    if (parent && parent === live.get(id)?.home) return
    if (parent && canMove(id, parent)) return live.get(parent)?.el
  }
  function register(node: LiveNode) {
    if (!validId(node.id)) return () => {}
    const existing = live.get(node.id)
    if (existing && existing.el !== node.el) { console.warn('[UI] duplicate node', node.id); return () => {} }
    const detach=controls.attach(node.el,node.id)
    live.set(node.id, markRaw(node)); node.el.setAttribute('data-ui-id', node.id); state.revision++
    return () => { detach(); if (live.get(node.id)?.el === node.el) { animations.get(node.el)?.cancel(); animations.delete(node.el); live.delete(node.id); state.revision++ } }
  }
  /** Discover actual controls only while the editor is open; runtime styles use bounded, generated locators. */
  function inspect(el: HTMLElement): string | undefined {
    if (el.closest('[data-ui-editor],.yh-component-frame,iframe') || el.tagName === 'SVG' || !(el instanceof HTMLElement)) return
    if (el.hasAttribute('data-ui-id')) return el.getAttribute('data-ui-id')!
    const parts: string[] = []; let current: HTMLElement | null = el, anchor: HTMLElement | null = null
    for (let i = 0; current && i < 18; i++) {
      const parent = current.parentElement
      if (!parent) return
      parts.unshift(current.tagName.toLowerCase() + ':nth-of-type(' + (Array.from(parent.children).filter(n => n.tagName === current!.tagName).indexOf(current) + 1) + ')')
      if (parent.hasAttribute('data-ui-id') && !parent.getAttribute('data-ui-id')!.startsWith('native:')) { anchor = parent; break }
      current = parent
    }
    if (!anchor) return
    const selector = '[data-ui-id="' + anchor.getAttribute('data-ui-id') + '"] > ' + parts.join(' > ')
    const id = 'native:' + uiElementToken(selector)
    const label = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || el.textContent?.trim().slice(0, 24) || el.tagName.toLowerCase()
    register({ id, label, el, movable: false, accepts: false, home: anchor.getAttribute('data-ui-id')!, selector })
    return id
  }
  function scan() {
    let changed = false
    for (const [id, node] of live) {
      if (!node.selector || node.el.isConnected) continue
      animations.get(node.el)?.cancel()
      animations.delete(node.el)
      live.delete(id)
      changed = true
    }
    const workspace = live.get('workspace')?.el
    const roots = Array.from(live.values()).filter(node => !node.selector && (!node.home || (workspace && !workspace.contains(node.el))))
    const controls = 'button,a,input:not([type=password]),textarea,select,summary,[contenteditable],[role=button],[role=tab],[role=menuitem],header,section,.k-card,.k-body,.k-actions,.contact-tabs,.head-main,.rail-items,.rail-foot'
    for (const root of roots) {
      let count = 0
      for (const el of root.el.querySelectorAll<HTMLElement>(controls)) {
        if (el.hasAttribute('data-ui-id') || el.closest('.history-row,[data-ui-editor],.yh-component-frame')) continue
        inspect(el)
        if (++count >= 500) break
      }
    }
    if (changed) state.revision++
  }
  function reset() {
    previewPackage()
    safeMode = true; state.editing = false; state.preview = false; state.selected = []; scheme.value = defaultScheme(); past.length = future.length = 0; state.canUndo = state.canRedo = false; changed()
    ctx.ui?.toast?.('已恢复默认 UI；保存的方案仍可在 UI 设置中重新打开', 'success')
  }
  function activate(id: string) {
    const next = schemes.value.find(s => s.id === id); if (!next) return
    previewPackage()
    scheme.value = next; safeMode = false; state.selected = []; past.length = future.length = 0; changed()
  }
  function newScheme(name = '我的界面') {
    previewPackage();scheme.value = defaultScheme(name); safeMode = false; state.selected = []; past.length = future.length = 0; changed()
  }
  function importScheme(raw: unknown) {
    const next = validateScheme(raw)
    if (next.packages.length > 30) throw new Error('方案组件包不能超过 30 个')
    next.packages = checkedPackages(next.packages)
    if (new Set(next.packages.map(p => p.id)).size !== next.packages.length) throw new Error('组件包 ID 重复')
    previewPackage();next.id = 'scheme-' + crypto.randomUUID()
    scheme.value = next; safeMode = false; state.selected = []; past.length = future.length = 0; changed()
  }
  function addGroup(ids: string[], parent?: string) {
    if (!ids.length) throw new Error('先选择要分组的图层')
    const home = parent || scheme.value.nodes[ids[0]]?.parent || live.get(ids[0])?.home
    if (!home || ids.some(id => (scheme.value.nodes[id]?.parent || live.get(id)?.home) !== home || !live.get(id)?.movable)) throw new Error('请选择同一父容器中的可移动图层')
    const id = 'group-' + crypto.randomUUID()
    commit(draft => { draft.nodes[id] = { kind: 'group', label: '新建分组', parent: home, style: { display: 'flex', 'flex-direction': 'column', flex: '1', gap: '8px', 'min-width': '0', 'min-height': '0' } }; for (const child of ids) draft.nodes[child] = { ...draft.nodes[child], parent: id } })
    state.selected = [id]; return id
  }
  function remove(ids: string[]) {
    commit(draft => { for (const id of ids) { const c = draft.nodes[id]; if (c?.kind) { for (const n of Object.values(draft.nodes)) if (n.parent === id) n.parent = c.parent; delete draft.nodes[id] } else delete draft.nodes[id] } }); state.selected = []
  }
  function addComponent(pkg: UiPackage, parent = 'chat-main') {
    if(!pkg.entry)throw Error('原生样式与行为已直接应用，无需添加实例')
    if (!live.get(parent)?.accepts) throw new Error('请选择接受子控件的容器')
    const id = 'component-' + crypto.randomUUID(), props = Object.fromEntries(Object.entries(pkg.properties).map(([k, p]) => [k, p.default ?? (p.type === 'boolean' ? false : p.type === 'number' ? 0 : '')]))
    patch(id, { kind: 'component', label: pkg.name, packageId: pkg.id, parent, props, style: { width: '100%', height: '140px', 'min-width': '0', 'flex-shrink': '0' } }); state.selected = [id]; return id
  }
  function importDesign(raw: unknown) {
    const pkg = validatePackage(raw)
    if (!pkg.design) throw new Error('缺少设计数据')
    const layout = pkg.design.layouts.find(p => p.id === pkg.design!.defaultLayout)
    // Isolate a full design from earlier overrides. Validate before changing the active scheme.
    importScheme({ ...defaultScheme(pkg.design.name), design: pkg.design, packages: [pkg], nodes: layout?.nodes || {} })
  }
  function removePackage(id: string) {
    const current = scheme.value, pkg = current.packages.find(p => p.id === id)
    if (!pkg) return
    const nodes = structuredClone(current.nodes)
    const removingDesign = !!pkg.design && current.design?.name === pkg.design.name
    const layouts = removingDesign ? current.design!.layouts : []
    for (const [key, node] of Object.entries(nodes)) {
      if (node.packageId === id) { delete nodes[key]; continue }
      const defaults = layouts.map(p => p.nodes[key]).filter(Boolean)
      if (!defaults.length) continue
      for (const field of ['style','compactStyle','mediumStyle'] as const) {
        const values = node[field] || {}
        for (const prop of Object.keys(values)) if (defaults.some(n => n[field]?.[prop] === values[prop])) delete values[prop]
      }
      if (defaults.some(n => n.parent === node.parent)) delete node.parent
      if (defaults.some(n => JSON.stringify(n.motion) === JSON.stringify(node.motion))) delete node.motion
      if (node.kind === 'group' && defaults.some(n => n.kind === 'group')) {
        for (const child of Object.values(nodes)) if (child.parent === key) delete child.parent
        delete nodes[key]
      }
    }
    const remaining=checkedPackages(current.packages.filter(p=>p.id!==id))
    scheme.value = validateScheme({ ...current, nodes, design: removingDesign ? undefined : current.design, packages:remaining })
    past.length = future.length = 0; state.selected = []; changed()
  }
  function installPackage(raw: unknown) {
    const pkg = validatePackage(raw)
    if (!scheme.value.packages.some(p => p.id === pkg.id) && scheme.value.packages.length >= 30) throw new Error('组件库最多 30 个包')
    const items=scheme.value.packages.slice(),idx=items.findIndex(p=>p.id===pkg.id)
    if(idx>=0){
      if(!pkg.entry&&Object.values(scheme.value.nodes).some(n=>n.packageId===pkg.id))throw Error('现有 HTML 实例仍在使用此入口')
      items[idx]=markRaw(pkg)
    }else items.push(markRaw(pkg))
    compose(items)
    const next={...scheme.value,packages:items}
    if(pkg.design)next.design=pkg.design
    safeMode=false;scheme.value=next;previewPackage()
    past.length=future.length=0
    if(pkg.design&&idx<0)applyDesign(pkg.design)
    changed();return pkg
  }
  function applyDesign(raw: UiDesign) {
    const design = validateDesign(raw)
    commit(draft => {
      draft.design = design
      const initial = design.layouts.find(preset => preset.id === design.defaultLayout)
      for (const [id, node] of Object.entries(initial?.nodes || {})) {
        draft.nodes[id] = { ...draft.nodes[id], ...structuredClone(node), motion: draft.nodes[id]?.motion ?? node.motion }
      }
    })
  }
  function applyLayout(id: string) {
    const layout = scheme.value.design?.layouts.find(p => p.id === id)
    if (!layout) throw new Error('布局预设不存在')
    commit(d => {
      // Remove obsolete groups owned by another preset, restoring children before their target constraints apply.
      for (const preset of d.design!.layouts) for (const [nodeId,n] of Object.entries(preset.nodes)) if (n.kind === 'group' && !layout.nodes[nodeId] && d.nodes[nodeId]?.kind === 'group') {
        for (const child of Object.values(d.nodes)) if (child.parent === nodeId) child.parent = d.nodes[nodeId].parent
        delete d.nodes[nodeId]
      }
      for (const [nodeId,n] of Object.entries(layout.nodes)) d.nodes[nodeId] = { ...d.nodes[nodeId], ...structuredClone(n), motion: d.nodes[nodeId]?.motion ?? n.motion }
    })
  }
  function setMotion(patch: Partial<UiMotion>) {
    commit(d => {
      d.design ||= { name: '自定义设计', surfaces: {}, layouts: [], motion: { ...DEFAULT_MOTION } }
      d.design.motion = { ...d.design.motion, ...patch }
    })
  }
  function motionDefaults(id: string, control?: string) {
    const node = scheme.value.nodes[id]
    if (node?.kind !== 'component') return undefined
    const pkg = scheme.value.packages.find(pkg => pkg.id === node.packageId)
    return control ? { ...COMPONENT_CONTROL_MOTION, ...pkg?.controlMotion?.[control]?.motion } :
      { ...COMPONENT_FRAME_MOTION, ...pkg?.motion }
  }
  function setControlMotion(id: string, trigger: UiMotionTrigger, step?: UiMotionStep, control?: string) {
    commit(draft => {
      const node = draft.nodes[id] ||= {}
      if (control) {
        const pkg = draft.packages.find(pkg => pkg.id === node.packageId)
        if (node.kind !== 'component' || !Object.hasOwn(pkg?.controlMotion || {}, control)) throw new Error('组件包中没有该控件')
      }
      const steps = control ? { ...node.controlMotion?.[control] } : { ...node.motion }
      if (step) steps[trigger] = step
      else delete steps[trigger]
      const configured = Object.keys(steps).length > 0
      if (control) {
        if (configured) (node.controlMotion ||= {})[control] = steps
        else if (node.controlMotion) delete node.controlMotion[control]
      } else {
        node.motion = configured ? steps : undefined
      }
      if (node.controlMotion && !Object.keys(node.controlMotion).length) delete node.controlMotion
    })
  }
  function reorder(id: string, delta: number) {
    const item = live.get(id); if (!item) return
    const siblings = Array.from(item.el.parentElement?.children || []).filter((el: HTMLElement) => el.hasAttribute('data-ui-id')) as HTMLElement[]
    siblings.sort((a,b) => Number(getComputedStyle(a).order) - Number(getComputedStyle(b).order))
    const index = siblings.indexOf(item.el), to = Math.max(0, Math.min(siblings.length - 1, index + delta))
    if (index < 0 || index === to) return
    siblings.splice(index, 1); siblings.splice(to, 0, item.el)
    commit(d => { siblings.forEach((el, i) => { const n = d.nodes[el.dataset.uiId!] ||= {}; n.style = { ...n.style, order: String(i) } }) })
  }
  function deleteScheme(id: string) {
    if (!schemes.value.some(s => s.id === id)) return
    const removingActive = scheme.value.id === id
    schemes.value = schemes.value.filter(s => s.id !== id)
    if (removingActive) { scheme.value = defaultScheme('默认界面'); safeMode = true; state.selected = []; state.editing = state.preview = false; past.length = future.length = 0 }
    changed()
  }
  const animations = new Map<HTMLElement, Animation>()
  function animate(id: string, trigger: UiMotionTrigger, control?: string) {
    if (!active()) return
    if (control) { componentPreviews.get(id)?.(control, trigger); return }
    const defaults = motionDefaults(id)
    const step = scheme.value.nodes[id]?.motion?.[trigger] ?? (defaults ? defaults[trigger] : DEFAULT_STEPS[trigger])
    const el = live.get(id)?.el
    if (!el?.isConnected || !step) return
    animations.get(el)?.cancel()
    const preview = motionPreview(step, trigger, matchMedia('(prefers-reduced-motion:reduce)').matches)
    if (!preview) return
    const animation = el.animate(preview.frames, preview.options)
    animations.set(el, animation)
    animation.onfinish = () => { if (animations.get(el) === animation) animations.delete(el) }
  }
  const stopAuth = watch(() => [ctx.auth?.state?.status, ctx.lock?.isLocked], () => render())
  async function hash(pkg: UiPackage) { if (!hashes.has(pkg)) hashes.set(pkg, await packageHash(pkg)); return hashes.get(pkg)! }
  async function grantKey(pkg:UiPackage){
    if(!hasRules(pkg))return hash(pkg)
    // Bind native-action grants to the exact package composition, including order.
    const ids=await Promise.all(packages.value.filter(hasRules).map(hash))
    return 'native:'+await hash(pkg)+':'+ids.join('.')
  }
  async function grants(pkg: UiPackage) { return state.grants[await grantKey(pkg)] || [] }
  async function setGrant(pkg: UiPackage, permission: UiPermission, allow: boolean) {
    const key = await grantKey(pkg), set = new Set(state.grants[key] || [])
    if(hasRules(pkg)&&!packages.value.includes(pkg))throw Error('组件已更改，请刷新权限')
    if (!pkg.permissions.includes(permission)) throw new Error('组件没有声明此权限')
    allow ? set.add(permission) : set.delete(permission); state.grants[key] = [...set]; scheduleSave()
  }
  function select(id: string, additive = false) { state.selected = additive ? state.selected.includes(id) ? state.selected.filter(x => x !== id) : [...state.selected, id] : [id] }
  function onKey(e: KeyboardEvent) {
    if((e.target as HTMLElement)?.closest?.('.package-editor')&&!(e.ctrlKey&&e.altKey&&e.shiftKey&&e.code==='KeyR'))return
    if (e.ctrlKey && e.altKey && e.shiftKey && e.code === 'KeyR') { e.preventDefault(); e.stopImmediatePropagation(); reset(); return }
    if (!state.editing && interactions.value?.searchShortcut === 'ctrl+k' && e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey && e.code === 'KeyK' && !e.isComposing) {
      const target = e.target as HTMLElement
      if (target.closest?.('textarea,[contenteditable=true],input:not([data-ui-id="conversation-search-input"])') ||
          document.querySelector('[aria-modal=true],dialog[open],.mm,.dlg-mask,.cf-box')) return
      const field = document.querySelector<HTMLInputElement>('[data-ui-id="conversation-search-input"]')
      if (field && field.getBoundingClientRect().right > 0) {
        e.preventDefault(); e.stopPropagation(); field.focus(); field.select()
        return
      }
    }
    if (!state.editing) return
    if (e.key === 'Escape') {
      if (document.querySelector('dialog[open]') || (e.target as HTMLElement)?.closest?.('[role=dialog],[role=menu]')) return
      state.editing = false; state.preview = false; return
    }
    if ((e.target as HTMLElement)?.closest('input,textarea,[contenteditable=true]')) return
    if (e.ctrlKey && e.code === 'KeyZ') { e.preventDefault(); history(e.shiftKey) }
    if (e.ctrlKey && e.code === 'KeyY') { e.preventDefault(); history(true) }
    if (e.key === 'Delete') { e.preventDefault(); remove(state.selected) }
  }
  window.addEventListener('keydown', onKey, true)
  const resize = () => { cancelAnimationFrame(resizeFrame); resizeFrame = requestAnimationFrame(() => state.revision++) }
  window.addEventListener('resize', resize, { passive: true })
  async function load() {
    try {
      const saved = await readStore()
      if (disposed || !saved) return
      try {
        if (![0, 1].includes(saved.version) || !Array.isArray(saved.schemes) || saved.schemes.length > 200) throw new Error('存储版本无效')
        const items = saved.schemes.map(s => { const v = validateScheme(s); v.packages = checkedPackages(v.packages); return v })
        // Edits made while IndexedDB opens must not be replaced by a late startup read.
        const edited = generation > 0
        schemes.value = edited ? [...items.filter(s => !schemes.value.some(current => current.id === s.id)), ...schemes.value] : items
        if (saved.grants && typeof saved.grants === 'object') state.grants = saved.grants
        const selected = items.find(s => s.id === saved.active)
        if (!edited && !safeMode) { if (selected) scheme.value = selected; else safeMode = true }
        render(); state.revision++
      } catch (e) { await writeStore(saved, 'corrupt-backup'); state.error = '方案数据损坏，已使用默认 UI。可重新导入备份。' }
    } catch (e: any) { state.error = 'UI 存储不可用：' + e.message }
    finally {
      // One-time local upgrade. External imports always use the v1 validator.
      try{
        const key='yh.ui.declarative.2'
        const legacy=JSON.parse(localStorage.getItem(key)||'null')
        if(!disposed&&!state.error&&!generation&&Array.isArray(legacy?.list)&&legacy.list.length&&!new URLSearchParams(location.search).has('ui-safe')){
          const list=packages.value.slice()
          for(const old of legacy.list){
            if(old.version!==2||old.format!=='yh-ui-component'||old.entry||old.files||old.design||!hasRules(old))throw Error('旧规则不兼容')
            if(list.some(pkg=>pkg.id===old.id))throw Error('旧规则与现有组件 ID 重复')
            list.push(validatePackage({...old,version:1}))
          }
          const upgraded=checkedPackages(list)
          scheme.value={...scheme.value,packages:upgraded};safeMode=false;changed()
          await saveNow()
          if(state.saved)localStorage.removeItem(key)
        }
      }catch(e:any){state.error='旧规则未迁移，已保留原数据：'+e.message}
      state.loaded=true
    }
  }
  void load()
  const runtime = {
    rules:controls.config,groups:controls.groups,composer:controls.composer,notify:controls.notify,
    attachControl:controls.attach,updateControl:controls.update,previewPackage,packagePreview:controls.preview,
    simulate:controls.simulate,motionStats:controls.motion.stats,
    design, interactions, state, scheme, schemes, list, live, active, target, portal, register, inspect, scan, patch, style, commit, history, move, canMove, addGroup, remove, addComponent, importDesign, removePackage, installPackage, applyDesign, applyLayout, setMotion, setControlMotion, motionDefaults, reorder, deleteScheme, animate, grants, setGrant, reset, activate, newScheme, importScheme, saveNow, select,
    registerComponentPreview(id: string, preview: (control: string, trigger: UiMotionTrigger) => void) {
      componentPreviews.set(id, preview)
      return () => { if (componentPreviews.get(id) === preview) componentPreviews.delete(id) }
    },
    componentReady(id: string, ready: boolean) { ready ? readyNodes.add(id) : readyNodes.delete(id); render() },
    start() { state.editing = true; state.preview = false; state.selected = [] },
    dispose() { controls.dispose(); document.removeEventListener('scroll',showScroll,true);for(const key of ['data-tg','data-tg-full','data-tg-still']) document.documentElement.removeAttribute(key);clearRipples(); window.removeEventListener('pointerdown',onPress,true); disposed = true; stopAuth(); for (const a of animations.values()) a.cancel(); animations.clear(); componentPreviews.clear(); document.documentElement.removeAttribute('data-yh-ui-active'); clearTimeout(saveTimer); cancelAnimationFrame(resizeFrame); window.removeEventListener('keydown', onKey, true); window.removeEventListener('resize', resize); sheet?.remove(); live.clear() },
  }
  return runtime
}
export type UiRuntime = ReturnType<typeof createUiRuntime>

/** Fine controls remain in their original Vue parent; structural regions use UiNode Teleport. */
export const uiEditable: Directive<HTMLElement, string | { id: string; label?: string }> = {
  mounted(el, binding) {
    const runtime: UiRuntime = binding.instance?.$?.appContext.provides['uiRuntime']
    if (!runtime) return
    const value = typeof binding.value === 'string' ? { id: binding.value } : binding.value
    if (!value?.id) return
    const home = el.parentElement?.closest('[data-ui-id]')?.getAttribute('data-ui-id') || ''
    ;(el as any).__uiOff = runtime.register({ id: value.id, label: value.label || el.getAttribute('aria-label') || el.getAttribute('title') || value.id, el, movable: false, accepts: false, home })
  },
  unmounted(el) { (el as any).__uiOff?.() },
}
