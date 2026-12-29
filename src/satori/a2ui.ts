/**
 * A2UI v0.9 渲染器
 * ------------------------------------------------------------------
 * 云湖把 A2UI 消息(content_type=14)放在 MsgContent.text 里，形如：
 *
 * ```json
 * {"version":"v0.9","createSurface":{"surfaceId":"xxx","catalogId":"…basic_catalog.json"}}
 * ```
 * ```json
 * {"version":"v0.9","updateComponents":{"surfaceId":"xxx","components":[
 *    {"id":"root","component":"Column","children":["player"]},
 *    {"id":"player","component":"AudioPlayer","url":"…","description":"…"}
 * ]}}
 * ```
 *
 * 要点：
 *   · 消息类型：createSurface / updateComponents / updateDataModel / beginRendering / deleteSurface
 *   · 组件是「扁平」的：{ id, component: "Column", ...props }（不是 {Column:{…}}）
 *   · 属性值可以是字面量，也可以是数据绑定 { path: "/a/b" }
 *   · 有些机器人会直接把 HTML 塞进 type=14，需要兜底
 */

import { V0Point8Adapter, V0Point9Adapter } from '@a2ui/web_core/adapters'
import { DataModel } from '@a2ui/web_core/state'

export interface A2uiAction {
  name: string
  sourceComponentId: string
  surfaceId?: string
  context?: Record<string, unknown>
  done?: () => void
}

export interface A2uiComponent {
  id: string
  component: string
  [key: string]: any
}
export interface A2uiSurface {
  id: string
  root: string | null
  components: Map<string, A2uiComponent>
  data: Record<string, any>
}

const fencePattern = /```(?:jsonl?|a2ui)?[ \t]*\r?\n?([\s\S]*?)```/gi
const actions = ['createSurface', 'updateComponents', 'updateDataModel', 'beginRendering',
  'deleteSurface', 'surfaceUpdate', 'dataModelUpdate'] as const
const legacyAdapter = new V0Point8Adapter()
const adapter = new V0Point9Adapter()

function isMessage(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && actions.some(key => Object.hasOwn(value, key))
}

function balancedJsonBlocks(text: string): string[] {
  const blocks: string[] = []
  let start = 0, depth = 0, quoted = false, escaped = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (!depth) {
      if (char === '{') { start = i; depth = 1 }
      continue
    }
    if (escaped) { escaped = false; continue }
    if (quoted && char === '\\') { escaped = true; continue }
    if (char === '"') { quoted = !quoted; continue }
    if (quoted) continue
    if (char === '{') depth++
    else if (char === '}' && --depth === 0) blocks.push(text.slice(start, i + 1))
  }
  return blocks
}

export function extractA2uiMessages(text: string): Record<string, any>[] {
  if (!text || text.length > 512_000) return []
  try {
    const value = JSON.parse(text)
    return (Array.isArray(value) ? value : [value]).filter(isMessage)
  } catch {
    return balancedJsonBlocks(text).flatMap(block => {
      try { const value = JSON.parse(block); return isMessage(value) ? [value] : [] }
      catch { return [] }
    })
  }
}

function legacyData(contents: any): unknown {
  if (!Array.isArray(contents)) return contents
  const entries = contents.filter(item => typeof item?.key === 'string').map(item => [item.key,
    item.valueMap ? legacyData(item.valueMap) : item.valueString ?? item.valueNumber ?? item.valueBoolean
      ?? item.valueObject ?? item.valueArray ?? item.value ?? '',
  ])
  return Object.fromEntries(entries)
}

function setSurfaceData(surface: A2uiSurface, path: string | undefined, value: unknown, mergeRoot = false) {
  try {
    const model = new DataModel(surface.data)
    if ((!path || path === '/') && mergeRoot && value && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) {
        if (!forbidden.has(key)) model.set('/' + key.replaceAll('~', '~0').replaceAll('/', '~1'), item, true)
      }
    } else {
      model.set(path || '/', value, true)
      if (!path || path === '/') surface.data = model.get('/') ?? {}
    }
  } catch { /* An invalid binding must not affect the rest of the card. */ }
}

export function writeA2uiBinding(surface: A2uiSurface, binding: any, value: unknown) {
  if (typeof binding?.path === 'string' && binding.path) setSurfaceData(surface, binding.path, value)
}

export function parseA2ui(input: unknown): A2uiSurface[] | null {
  const messages = typeof input === 'string' ? extractA2uiMessages(input)
    : (Array.isArray(input) ? input : [input]).filter(isMessage)
  const surfaces = new Map<string, A2uiSurface>()
  const get = (id: string) => {
    if (!surfaces.has(id)) surfaces.set(id, { id, root: null, components: new Map(), data: Object.create(null) })
    return surfaces.get(id)!
  }
  function addComponents(surface: A2uiSurface, components: unknown) {
    if (!Array.isArray(components)) return
    for (const c of components.slice(0, 500)) {
      if (typeof c?.id === 'string' && typeof c.component === 'string' && surface.components.size < 500) {
        surface.components.set(c.id, c)
      }
    }
  }
  for (const msg of messages.slice(0, 1000)) {
    for (const key of actions) {
      const payload = msg[key]
      if (!payload) continue
      const old = key === 'surfaceUpdate' || key === 'dataModelUpdate' || key === 'beginRendering'
      const version = msg.version === 'v0.9.1' ? msg.version : 'v0.9'
      try {
        for (const op of (old ? legacyAdapter : adapter).extractOperations({ ...(old ? {} : { version }), [key]: payload })) {
          if (!('surfaceId' in op) || !op.surfaceId) continue
          if (op.type === 'deleteSurface') { surfaces.delete(op.surfaceId); continue }
          const surface = get(op.surfaceId)
          if (op.type === 'createSurface') {
            if (op.rootId) surface.root = op.rootId
            addComponents(surface, op.components)
            if (op.dataModel) setSurfaceData(surface, '/', op.dataModel, true)
          } else if (op.type === 'updateComponents') addComponents(surface, op.components)
          else if (op.type === 'updateDataModel' && !(key === 'updateDataModel' && 'contents' in payload)) {
            setSurfaceData(surface, op.path, op.value)
          }
        }
      } catch { /* Some Yunhu clients send partial or combined envelopes. */ }
      const sid = typeof payload === 'string' && key === 'createSurface' ? payload : payload?.surfaceId
      if (typeof sid !== 'string' || !sid) continue
      if (key === 'deleteSurface') { surfaces.delete(sid); continue }
      const surface = get(sid)
      if (key === 'createSurface' || key === 'beginRendering') {
        if (typeof payload.root === 'string') surface.root = payload.root
        if (key === 'createSurface') addComponents(surface, payload.components)
      } else if (key === 'updateDataModel' && 'contents' in payload) {
        setSurfaceData(surface, payload.path, legacyData(payload.contents), true)
      }
    }
  }

  const result = [...surfaces.values()].filter(s => s.components.size)
  for (const s of result) {
    if (!s.root || !s.components.has(s.root)) s.root = s.components.has('root') ? 'root' : s.components.keys().next().value!
  }
  return result.length ? result : null
}

const forbidden = new Set(['__proto__', 'constructor', 'prototype'])

export function resolveA2uiContext(context: any, data: Record<string, any>): Record<string, unknown> {
  if (!context || typeof context !== 'object') return {}
  const entries = Array.isArray(context) ? context.map(item => [item?.key, item?.value]) : Object.entries(context)
  return Object.fromEntries(entries.filter(([key]) => typeof key === 'string' && !forbidden.has(key))
    .map(([key, value]) => [key, value && typeof value === 'object' && 'path' in value
      ? resolveValue(value, data) : resolveValue(value, data) ?? value]))
}

/** 解析属性值：字面量 / {path} / {literalString…} */
export function resolveValue(v: any, data: Record<string, any>): any {
  if (v === null || v === undefined) return undefined
  if (typeof v !== 'object') return v
  if (Array.isArray(v)) return v
  if ('literalString' in v) return v.literalString
  if ('literalNumber' in v) return v.literalNumber
  if ('literalBoolean' in v) return v.literalBoolean
  if ('literalArray' in v) return v.literalArray
  if ('path' in v) return getPath(data, v.path)
  if ('value' in v) return v.value
  return undefined
}

export function getPath(data: Record<string, any>, path: string): any {
  if (!path) return undefined
  if (path === '/') return data
  const parts = String(path).replace(/^\//, '').split('/').map(part => part.replaceAll('~1', '/').replaceAll('~0', '~'))
  let cur: any = data
  for (const p of parts) {
    if (cur == null || forbidden.has(p) || !Object.hasOwn(cur, p)) return undefined
    cur = cur[p]
  }
  return cur
}

/** 看起来像 HTML 片段（有些机器人直接往 type=14 塞 HTML） */
export function looksLikeHtml(text: string): boolean {
  return /^\s*<(\w+)(\s|>)/.test(String(text || ''))
}

/**
 * 把 A2UI 内容还原成「可展示」的东西：
 *   { kind: 'a2ui', surfaces } | { kind: 'html', html } | { kind: 'text', text } | null
 */
export function analyzeA2ui(raw: any):
  | { kind: 'a2ui'; surfaces: A2uiSurface[]; rest: string }
  | { kind: 'html'; html: string }
  | { kind: 'text'; text: string }
  | null {
  if (raw === null || raw === undefined || raw === '') return null
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw)
  const surfaces = parseA2ui(text)
  if (surfaces) {
    // 去掉承载 A2UI 的部分：
    //   1) 有 json 围栏的，整块删掉
    //   2) 整段本身就是一条 JSON（没有围栏）的，也别把原文再渲染一遍
    const wholeIsJson = (() => {
      try { const j = JSON.parse(text.trim()); return j && typeof j === 'object' } catch { return false }
    })()
    let rest = wholeIsJson ? '' : text
      .replace(fencePattern, (block) => (extractA2uiMessages(block).length ? '' : block))
    if (!wholeIsJson) {
      // 再把「无围栏」的 A2UI JSON 块也从正文里抠掉，避免卡片后面还跟着一坨原文
      for (const blk of balancedJsonBlocks(rest)) {
        if (extractA2uiMessages(blk).length) rest = rest.replace(blk, '')
      }
    }
    rest = rest.trim()
    return { kind: 'a2ui', surfaces, rest }
  }
  if (looksLikeHtml(text)) return { kind: 'html', html: text }
  // 注意：很多机器人把「普通 markdown 文本」也当 type=14 发，这里必须按 markdown 渲染，
  // 否则用户看到的就是一坨没渲染的原文
  return { kind: 'text', text }
}
