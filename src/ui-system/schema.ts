import { tracks, readTrack } from './tracks'
import { UI_SURFACES, type UiSurface } from './surfaces'
/** Portable, data-only UI format. Never persist services, credentials or DOM nodes. */
export const UI_VERSION = 1
export type UiStyle = Record<string, string>
export type UiPermission = import('./actions').NativePermission | 'conversations.read' | 'messages.read' | 'chat.navigate' | 'composer.write' | 'messages.send' | 'navigation.open'
export interface UiProperty { type: 'string' | 'number' | 'boolean' | 'color'; default?: string | number | boolean; label?: string }
export interface UiPackage extends Omit<import('./behavior/model').Pack,'format'|'version'|'name'|'id'|'permissions'> {
  format: 'yh-ui-component'; version: 1; id: string; name: string; entry?: string
  permissions: UiPermission[]; properties: Record<string, UiProperty>
  files: Record<string, string>; description?: string; design?: UiDesign
  motion?: UiNodeMotion
  controlMotion?: Record<string, { label?: string; motion?: UiNodeMotion }>
}
export interface UiNodeConfig {
  label?: string; parent?: string; style?: UiStyle; compactStyle?: UiStyle; mediumStyle?: UiStyle
  selector?: string; motion?: UiNodeMotion
  controlMotion?: Record<string, UiNodeMotion>
  kind?: 'group' | 'component'; packageId?: string; props?: Record<string, string | number | boolean>
  replace?: string
}
export interface UiScheme {
  format: 'yh-ui-scheme'; version: 1; id: string; name: string
  compactWidth?: number; mediumWidth?: number
  nodes: Record<string, UiNodeConfig>; packages: UiPackage[]; design?: UiDesign
}
export interface UiDocument { version: 1; active: string; schemes: UiScheme[] }
export const UI_PERMISSIONS: UiPermission[] = ['conversations.read', 'messages.read', 'chat.navigate', 'composer.write', 'messages.send', 'navigation.open']
export const validId = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z][\w.:-]{0,119}$/.test(s) && !['__proto__', 'constructor', 'prototype'].includes(s)
export const validSelector = (s: unknown): s is string => typeof s === 'string' && /^\[data-ui-id="[a-zA-Z][\w.:-]{0,119}"\](?: > [a-z][a-z0-9-]*:nth-of-type\([1-9]\d{0,3}\)){1,18}$/.test(s)
const CSS_KEYS = new Set(('display position left top right bottom width height min-width max-width min-height max-height flex flex-direction flex-wrap flex-grow flex-shrink flex-basis justify-content align-items align-self align-content gap row-gap column-gap order grid-template-columns grid-template-rows grid-template-areas grid-area grid-column grid-row grid-auto-flow grid-auto-columns grid-auto-rows place-items place-content padding padding-left padding-right padding-top padding-bottom margin margin-left margin-right margin-top margin-bottom border border-width border-style border-color border-radius background background-color color font-family font-size font-weight line-height letter-spacing text-align opacity box-shadow overflow overflow-x overflow-y box-sizing outline outline-offset outline-color border-bottom border-top border-left border-right accent-color transform transform-origin transition transition-duration transition-timing-function cursor visibility white-space text-overflow text-decoration word-break overflow-wrap object-fit background-size background-position background-repeat background-image text-shadow font-style font-variant-numeric outline-style outline-width border-top-left-radius border-top-right-radius border-bottom-left-radius border-bottom-right-radius stroke-width stroke fill scrollbar-color scrollbar-width aspect-ratio object-position text-transform text-indent text-decoration-color text-underline-offset align-content justify-self justify-items place-self column-count column-width padding-inline padding-block margin-inline margin-block inset inset-inline inset-block border-inline border-block border-spacing box-sizing isolation rotate translate scale transition-delay scroll-padding scroll-margin scrollbar-gutter overscroll-behavior resize writing-mode text-wrap text-shadow').split(' '))
export function validateStyle(value: unknown): UiStyle {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('样式必须为 CSS 属性对象')
  const out: UiStyle = Object.create(null)
  if (Object.keys(value).length > 100) throw new Error('样式属性过多')
  for (const [key, raw] of Object.entries(value)) {
    if (!CSS_KEYS.has(key) && !/^--yh-[\w-]{1,60}$/.test(key)) throw new Error('不支持的样式属性：' + key)
    if (typeof raw !== 'string' || raw.length > 500 || /[<>{};\\]|\/\*|(?:url|src|image|image-set|cross-fade)\s*\(|expression|@import|javascript|!important/i.test(raw)) throw new Error('不安全或无效的样式：' + key)
    if (raw) out[key] = raw
  }
  return out
}
export function defaultScheme(name = '我的界面'): UiScheme {
  return { format: 'yh-ui-scheme', version: 1, id: 'scheme-' + crypto.randomUUID(), name, nodes: {}, packages: [] }
}
export function assertTree(nodes: Record<string, UiNodeConfig>) {
  for (const [id, config] of Object.entries(nodes)) {
    const seen = new Set([id]); let parent = config.parent
    while (parent) {
      if (seen.has(parent)) throw new Error('布局中存在循环嵌套')
      seen.add(parent); parent = nodes[parent]?.parent
      if (seen.size > 24) throw new Error('布局嵌套不能超过 24 层')
    }
  }
}
export function validateScheme(raw: any): UiScheme {
  if (!raw || raw.format !== 'yh-ui-scheme' || ![0, 1].includes(raw.version)) throw new Error('不支持的 UI 方案版本')
  if (!validId(raw.id) || typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 100) throw new Error('方案标识或名称无效')
  if (!raw.nodes || typeof raw.nodes !== 'object' || Array.isArray(raw.nodes) || Object.keys(raw.nodes).length > 600) throw new Error('布局节点无效或过多')
  const nodes: Record<string, UiNodeConfig> = Object.create(null)
  for (const [id, n] of Object.entries(raw.nodes) as [string, any][]) {
    if (!validId(id) || !n || typeof n !== 'object') throw new Error('节点无效')
    if (n.parent !== undefined && !validId(n.parent)) throw new Error('父图层标识无效')
    if (n.kind && !['component', 'group'].includes(n.kind)) throw new Error('未知节点类型')
    const props: UiNodeConfig['props'] = Object.create(null)
    for (const [k, v] of Object.entries(n.props || {})) {
      if (!validId(k) || !['string', 'number', 'boolean'].includes(typeof v) || String(v).length > 4000) throw new Error('组件属性无效')
      props[k] = v as any
    }
    if (Object.keys(props).length > 100) throw new Error('组件属性过多')
    if (n.packageId && !validId(n.packageId)) throw new Error('组件包标识无效')
    if (n.replace && !validId(n.replace)) throw new Error('替换目标无效')
    if (n.selector !== undefined && (!id.startsWith('native:') || !validSelector(n.selector))) throw new Error('原生控件定位器无效')
    nodes[id] = { motion: n.motion === undefined ? undefined : validateNodeMotion(n.motion), label: n.label === undefined ? undefined : String(n.label).slice(0, 100), selector: n.selector, parent: n.parent, kind: n.kind, packageId: n.packageId, replace: n.replace, style: validateStyle(n.style || {}), compactStyle: validateStyle(n.compactStyle || {}), mediumStyle: validateStyle(n.mediumStyle || {}), props }
    if (n.controlMotion !== undefined) {
      if (n.kind !== 'component') throw new Error('只有组件实例可设置包内控件动画')
      nodes[id].controlMotion = validateControlMotions(n.controlMotion, validateNodeMotion)
    }
  }
  assertTree(nodes)
  const compactWidth = raw.compactWidth ?? 760, mediumWidth = raw.mediumWidth ?? 1200
  if (!Number.isInteger(compactWidth) || !Number.isInteger(mediumWidth) ||
    compactWidth < 320 || mediumWidth > 3840 || compactWidth >= mediumWidth) throw Error('断点需满足 320 ≤ 窄屏 < 中屏 ≤ 3840')
  return { format: 'yh-ui-scheme', version: 1, compactWidth, mediumWidth, id: raw.id, name: raw.name, nodes, design: raw.design === undefined ? undefined : validateDesign(raw.design), packages: Array.isArray(raw.packages) ? raw.packages : [] }
}

export interface UiMotion {
  enabled: boolean; duration: number; easing: string
  enter: 'none' | 'fade' | 'rise' | 'scale'; hover: boolean; press: boolean
}
export const MOTION_EFFECTS = {
  enter: ['none', 'fade', 'rise', 'drop', 'fromLeft', 'fromRight', 'scale', 'grow'],
  hover: ['none', 'brighten', 'dim', 'lift', 'grow', 'scale'],
  press: ['none', 'scale', 'grow', 'sink', 'brighten', 'dim'],
  focus: ['none', 'brighten', 'lift', 'grow', 'scale'],
} as const
export type UiMotionTrigger = keyof typeof MOTION_EFFECTS
export type UiMotionEffect = typeof MOTION_EFFECTS[UiMotionTrigger][number]
export interface UiMotionStep {
  effect: UiMotionEffect
  duration: number
  delay: number
  easing: string
  amount: number
}
export type UiNodeMotion = Partial<Record<UiMotionTrigger, UiMotionStep>>
export const MOTION_LIMITS = { duration: 1000, delay: 500, amount: 40 }
export function validateEasing(easing: unknown): easing is string {
  if (typeof easing !== 'string' || easing.length > 100) return false
  if (['ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear'].includes(easing)) return true
  if (!/^cubic-bezier\([\s,0-9.\-]+\)$/.test(easing)) return false
  const points = easing.slice(13, -1).split(',').map(point => point.trim())
  if (points.length !== 4 || !points.every(point => /^-?(?:\d*\.\d+|\d+)$/.test(point))) return false
  const [x1, y1, x2, y2] = points.map(Number)
  return x1 >= 0 && x1 <= 1 && x2 >= 0 && x2 <= 1 && Math.abs(y1) <= 5 && Math.abs(y2) <= 5
}
export function validateControlMotions<T>(raw: unknown, read: (raw: unknown) => T): Record<string, T> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('组件内部动画配置无效')
  const entries = Object.entries(raw)
  if (entries.length > 100) throw new Error('组件最多声明 100 个动画控件')
  return Object.fromEntries(entries.map(([id, value]) => {
    if (!validId(id)) throw new Error('动画控件 ID 无效')
    return [id, read(value)]
  }))
}
export function validateNodeMotion(raw: any): UiNodeMotion {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('控件动画无效')
  if (Object.hasOwn(raw, 'enabled')) {
    const old = validateMotion(raw)
    return {
      enter: { effect: old.enabled ? old.enter : 'none', duration: old.duration, delay: 0, easing: old.easing, amount: old.enter === 'rise' ? 8 : 3 },
      hover: { effect: old.enabled && old.hover ? 'brighten' : 'none', duration: old.duration, delay: 0, easing: old.easing, amount: 4 },
      press: { effect: old.enabled && old.press ? 'scale' : 'none', duration: 120, delay: 0, easing: old.easing, amount: 2 },
    }
  }
  const result: UiNodeMotion = {}
  for (const [key, step] of Object.entries(raw) as [UiMotionTrigger, UiMotionStep][]) {
    if (!Object.hasOwn(MOTION_EFFECTS, key) || !step || !(MOTION_EFFECTS[key] as readonly string[]).includes(step.effect)) throw new Error('未知控件动画')
    for (const field of ['duration', 'delay', 'amount'] as const) {
      if (!Number.isFinite(step[field]) || step[field] < 0 || step[field] > MOTION_LIMITS[field]) throw new Error('动画数值超出范围')
    }
    if (!validateEasing(step.easing)) throw new Error('动画曲线无效')
    result[key] = { effect: step.effect, duration: step.duration, delay: step.delay, easing: step.easing, amount: step.amount }
  }
  return result
}
export interface UiLayoutPreset { id: string; name: string; nodes: Record<string, UiNodeConfig> }
export const STYLE_STATES = ['dark','compact','hover','focus','selected','press','disabled'] as const
export type UiStateStyles = Partial<Record<typeof STYLE_STATES[number], UiStyle>>
export const PALETTE_KEYS = ['bg','rail','card','card2','line','line2','fg','fg2','acc','acc2','acc-soft','on-acc','bubble','link','ok','err','warn'] as const
export type UiPalette = Partial<Record<typeof PALETTE_KEYS[number], string>>
export interface UiInteractions {
  messageMeta?: 'inside' | 'above'
  messageDoubleClick?: 'reply' | 'select' | 'default'
  chatHeaderClick?: 'details' | 'search' | 'default'
  searchShortcut?: 'ctrl+k' | 'default'
  navigation?: 'drawer' | 'rail'
  composer?: 'inline' | 'stacked'
  focusOnChat?: boolean
  showChatSearch?: boolean
  desktopControls?: boolean
  extendedDesktop?: boolean
  ripple?: boolean
}
export interface UiAppearance {
  tracks?: import('./tracks').Tracks
  palette?: UiPalette
  darkPalette?: UiPalette
  states?: Partial<Record<UiSurface, UiStateStyles>>
  surfaceMotion?: Partial<Record<UiSurface, UiNodeMotion>>
  icons?: Record<string, string>
  interactions?: UiInteractions
}
// Paths only descend from host-owned targets. Never interpolate raw selectors.
export const PART_STATES = ['hover','press','focus','focusVisible','selected','disabled','checked','empty','first','last','odd','even'] as const
export const PART_TOKEN = /^(?:[.][A-Za-z_][A-Za-z0-9_-]{0,79}|button|input|textarea|select|label|form|header|footer|nav|aside|article|section|main|div|span|strong|small|b|i|em|p|a|img|svg|path|video|audio|li|ul|ol|pre|code|h[1-6]|table|th|tr|td|time)$/
export interface PartRule {
  target:UiSurface | `node:${string}`
  path?:string[]
  direct?:boolean
  state?:typeof PART_STATES[number]
  theme?:'light'|'dark'
  minWidth?:number
  maxWidth?:number
  style?:UiStyle
  motion?:UiNodeMotion
}
function readParts(raw:any):PartRule[] {
  if (!Array.isArray(raw) || raw.length > 800) throw Error('局部样式最多 800 条')
  return raw.map((r,i) => {
    const fail = () => { throw Error('局部样式第 '+(i+1)+' 条无效') }
    if (!r || typeof r.target !== 'string' || (!Object.hasOwn(UI_SURFACES,r.target) && !(r.target.startsWith('node:') && validId(r.target.slice(5))))) fail()
    if (r.path !== undefined && (!Array.isArray(r.path) || r.path.length > 8 ||
        r.path.some((v:any) => typeof v !== 'string' || !PART_TOKEN.test(v)))) fail()
    if (r.direct !== undefined && typeof r.direct !== 'boolean') fail()
    if (r.state !== undefined && !PART_STATES.includes(r.state)) fail()
    if (r.theme !== undefined && !['light','dark'].includes(r.theme)) fail()
    for (const n of [r.minWidth,r.maxWidth]) if (n !== undefined && (!Number.isInteger(n) || n < 0 || n > 16384)) fail()
    if (r.minWidth > r.maxWidth || (r.style === undefined && r.motion === undefined)) fail()
    return { target:r.target,path:r.path,direct:r.direct,state:r.state,theme:r.theme,minWidth:r.minWidth,maxWidth:r.maxWidth,
      style:r.style === undefined ? undefined : validateStyle(r.style),
      motion:r.motion === undefined ? undefined : validateNodeMotion(r.motion) }
  })
}
export interface UiDesign extends UiAppearance {
  parts?:PartRule[]
  telegram?: Record<string,string>
  name: string; surfaces: Partial<Record<UiSurface, UiStyle>>
  motion: UiMotion; layouts: UiLayoutPreset[]; defaultLayout?: string
}
export const DEFAULT_MOTION: UiMotion = { enabled: true, duration: 200, easing: 'cubic-bezier(0.23,1,0.32,1)', enter: 'rise', hover: true, press: true }
export function validateMotion(raw: any): UiMotion {
  if (!raw || typeof raw !== 'object' || !Number.isFinite(raw.duration) || raw.duration < 0 || raw.duration > 500) throw new Error('动画时长必须在 0–500ms 之间')
  if (!['none', 'fade', 'rise', 'scale'].includes(raw.enter)) throw new Error('未知入场动画')
  if (!validateEasing(raw.easing)) throw new Error('动画曲线无效')
  for (const k of ['enabled','hover','press']) if (typeof raw[k] !== 'boolean') throw new Error('动画开关无效')
  return { enabled: raw.enabled, duration: raw.duration, easing: raw.easing, enter: raw.enter, hover: raw.hover, press: raw.press }
}
export function validateDesign(raw: any): UiDesign {
  if (!raw || typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > 100) throw new Error('设计包名称无效')
  if (!raw.surfaces || typeof raw.surfaces !== 'object' || Array.isArray(raw.surfaces)) throw new Error('界面样式无效')
  const surfaces: UiDesign['surfaces'] = Object.create(null)
  for (const [key, value] of Object.entries(raw.surfaces)) {
    if (!Object.hasOwn(UI_SURFACES, key)) throw new Error('未知界面样式目标：' + key)
    surfaces[key] = validateStyle(value)
  }
  if (!Array.isArray(raw.layouts) || raw.layouts.length > 16) throw new Error('布局预设最多 16 个')
  const ids = new Set<string>()
  const layouts = raw.layouts.map((p: any) => {
    if (!validId(p?.id) || ids.has(p.id) || typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80) throw new Error('布局预设标识或名称无效')
    ids.add(p.id)
    const nodes = validateScheme({ format: 'yh-ui-scheme', version: 1, id: p.id, name: p.name, nodes: p.nodes, packages: [] }).nodes
    if (Object.values(nodes).some(n => n.kind === 'component')) throw new Error('布局预设请使用原生区域和分组；组件实例放在方案 nodes 中')
    return { id: p.id, name: p.name, nodes }
  })
  if (raw.defaultLayout !== undefined && !ids.has(raw.defaultLayout)) throw new Error('默认布局不存在')
  const telegram: Record<string,string> = {}
  if (raw.telegram) {
    for (const [key,color] of Object.entries(raw.telegram)) {
      if (!/^[a-zA-Z0-9]{1,20}$/.test(key) || typeof color !== 'string' ||
          (!/^#[a-fA-F0-9]{6}$/.test(color) && color !== 'rgba(0,0,0,.45)')) throw Error('无效主题颜色')
      telegram[key] = color
    }
  }
  return { ...(raw.parts !== undefined ? {parts:readParts(raw.parts)} : {}), ...(raw.telegram ? {telegram} : {}), ...validateAppearance(raw), name: raw.name, surfaces, layouts, motion: validateMotion(raw.motion), defaultLayout: raw.defaultLayout }
}

function checkedMap<T>(raw: unknown, allowed: readonly string[], read: (v: any) => T, label: string) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(label + '格式无效')
  return Object.fromEntries(Object.entries(raw).map(([key, value]) => {
    if (!allowed.includes(key)) throw new Error('未知' + label + '：' + key)
    return [key, read(value)]
  }))
}
function validateAppearance(raw: any): UiAppearance {
  const out: UiAppearance = {}
  for (const key of ['palette','darkPalette'] as const) if (raw[key] !== undefined) {
    out[key] = checkedMap(raw[key], PALETTE_KEYS, value => {
      if (typeof value !== 'string' || !/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)) throw new Error('色板需要十六进制颜色')
      return value
    }, '色板变量')
  }
  if (raw.tracks !== undefined) out.tracks = checkedMap(raw.tracks, Object.keys(tracks), t => readTrack(t,validateEasing), '动画轨道')
  if (raw.states !== undefined) out.states = checkedMap(raw.states, Object.keys(UI_SURFACES),
    item => checkedMap(item, STYLE_STATES, validateStyle, '控件状态'), '状态目标')
  if (raw.surfaceMotion !== undefined) out.surfaceMotion = checkedMap(raw.surfaceMotion, Object.keys(UI_SURFACES), validateNodeMotion, '动画目标')
  if (raw.icons !== undefined) {
    if (!raw.icons || typeof raw.icons !== 'object' || Array.isArray(raw.icons) || Object.keys(raw.icons).length > 128) throw new Error('图标集无效')
    out.icons = Object.create(null)
    for (const [name, path] of Object.entries(raw.icons)) {
      if (!validId(name) || typeof path !== 'string' || path.length > 4096 || !/^[Mm][MmZzLlHhVvCcSsQqTtAa0-9., +\-]+$/.test(path)) throw new Error('仅接受 SVG 路径数据')
      out.icons![name] = path
    }
  }
  if (raw.interactions !== undefined) {
    const options: Record<keyof UiInteractions, readonly unknown[]> = {
      messageMeta: ['inside','above'], messageDoubleClick: ['reply','select','default'], chatHeaderClick: ['details','search','default'],
      searchShortcut: ['ctrl+k','default'], navigation: ['drawer','rail'], composer: ['inline','stacked'],
      focusOnChat: [true,false], showChatSearch: [true,false], desktopControls: [true,false], extendedDesktop: [true,false], ripple: [true,false],
    }
    const input = checkedMap(raw.interactions, Object.keys(options), v => v, '交互')
    for (const [key, value] of Object.entries(input)) {
      if (!options[key as keyof UiInteractions].includes(value)) throw new Error('交互设置无效：' + key)
    }
    out.interactions = input
  }
  return out
}
