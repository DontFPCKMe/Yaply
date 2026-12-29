import {nativeFields,hasRules,methods,compose} from './behavior/model'
import { UI_PERMISSIONS, validId, validateDesign, validateNodeMotion, validateControlMotions, type UiPackage } from './schema'
import { componentMotionCss } from './motion'
const MAX_FILE = 4 * 1024 * 1024, MAX_TOTAL = 16 * 1024 * 1024
export function safePath(path: string) {
  if (!path || path.length > 200 || /[\\:#?\x00]/.test(path) || path.startsWith('/') || path.split('/').some(p => !p || p === '.' || p === '..')) throw new Error('资源路径不安全：' + path)
  return path
}
export function validatePackage(raw: any): UiPackage {
  if (!raw || raw.format !== 'yh-ui-component' || raw.version !== 1 || !validId(raw.id) || typeof raw.name !== 'string' || !raw.name.trim()) throw new Error('组件 manifest 无效')
  const extra=nativeFields(raw)
  const headless=!raw.entry&&(hasRules(raw)||raw.design)
  if(headless)raw={...raw,files:raw.files||{}}
  const files: Record<string, string> = Object.create(null); let total = 0
  if (!raw.files || typeof raw.files !== 'object' || Object.keys(raw.files).length > 200) throw new Error('组件资源数量无效')
  for (const [p, content] of Object.entries(raw.files)) {
    safePath(p)
    if (typeof content !== 'string' || content.length > MAX_FILE || (total += content.length) > MAX_TOTAL) throw new Error('组件资源超过限制')
    files[p] = content
  }
  if (!headless && !files[safePath(raw.entry)]) throw new Error('未找到 HTML 入口')
  if (!headless && !/\.html?$/i.test(raw.entry)) throw new Error('组件入口必须是 HTML；Vue SFC 请先构建')
  const permissions = raw.permissions || []
  if (!Array.isArray(permissions) || permissions.some(p => !UI_PERMISSIONS.includes(p)&&!(hasRules(raw)&&methods.includes(p)&&!/^animation\.|^state\.|^cancel$/.test(p)))) throw new Error('未知组件权限')
  const properties: UiPackage['properties'] = Object.create(null)
  if (Object.keys(raw.properties || {}).length > 100) throw new Error('组件属性过多')
  for (const [key, prop] of Object.entries(raw.properties || {}) as [string, any][]) {
    if (!validId(key) || !['string', 'number', 'boolean', 'color'].includes(prop?.type)) throw new Error('属性规范无效')
    if (prop.default !== undefined && (typeof prop.default !== (prop.type === 'color' ? 'string' : prop.type) || String(prop.default).length > 4000)) throw new Error('默认属性类型无效')
    properties[key] = { type: prop.type, default: prop.default, label: String(prop.label || key).slice(0, 80) }
  }
  const controlMotion = raw.controlMotion === undefined ? undefined : validateControlMotions(raw.controlMotion, (control: any) => {
    if (!control || typeof control !== 'object' || Array.isArray(control)) throw new Error('动画控件配置无效')
    return {
      label: control.label === undefined ? undefined : String(control.label).slice(0, 80),
      motion: control.motion === undefined ? undefined : validateNodeMotion(control.motion),
    }
  })
  return {
    format: 'yh-ui-component', version: 1, id: raw.id, name: raw.name.slice(0, 100), description: String(raw.description || '').slice(0, 1000),
    ...extra, entry: raw.entry||undefined, permissions: [...new Set(permissions)] as any, properties, files,
    design: raw.design === undefined ? undefined : validateDesign(raw.design),
    motion: raw.motion === undefined ? undefined : validateNodeMotion(raw.motion), controlMotion,
  }
}
export function checkedPackages(items:any[]):UiPackage[]{
 if(items.length>30)throw Error('组件库最多 30 个包')
 const list=items.map(validatePackage)
 if(new Set(list.map(p=>p.id)).size!==list.length)throw Error('组件包 ID 重复')
 compose(list)
 return list
}
export async function importPackage(file: File): Promise<UiPackage | any> {
  if (file.size > 8 * 1024 * 1024) throw new Error('导入文件不能超过 8 MiB')
  if (/\.json$/i.test(file.name)) return JSON.parse(await file.text())
  if (/\.html?$/i.test(file.name)) return validatePackage({ format: 'yh-ui-component', version: 1, id: 'html-' + crypto.randomUUID(), name: file.name, entry: 'index.html', files: { 'index.html': await file.text() } })
  if (!/\.zip$/i.test(file.name)) throw new Error('支持 ZIP、JSON 和独立 HTML；外部库请使用适配包')
  const { unzipSync, strFromU8 } = await import('fflate')
  let size = 0
  const result = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: item => {
    if (item.name.endsWith('/')) return false
    safePath(item.name)
    if (item.originalSize > MAX_FILE || (size += item.originalSize) > MAX_TOTAL) throw new Error('解压资源超过 16 MiB 限制')
    return true
  } })
  if (Object.keys(result).length > 200) throw new Error('组件资源最多 200 个')
  const names = Object.keys(result), manifests = names.filter(n => /(^|\/)manifest.json$/.test(n))
  if (manifests.length > 1) throw new Error('ZIP 中只能有一个 manifest.json')
  const manifestPath = manifests[0], base = manifestPath ? manifestPath.slice(0, -'manifest.json'.length) : ''
  const files: Record<string, string> = Object.create(null)
  for (const [name, bytes] of Object.entries(result)) {
    if (!name.startsWith(base)) continue
    const key = name.slice(base.length)
    if (/\.(html?|css|js|mjs|json|svg|txt)$/i.test(key)) files[key] = strFromU8(bytes)
    else if (/\.(png|jpe?g|gif|webp|woff2?)$/i.test(key)) {
      const mime = /\.woff2?$/.test(key) ? 'font/' + (key.endsWith('2') ? 'woff2' : 'woff') : 'image/' + (key.endsWith('.jpg') ? 'jpeg' : key.split('.').pop())
      let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
      files[key] = 'data:' + mime + ';base64,' + btoa(binary)
    }
  }
  const raw = manifestPath ? JSON.parse(strFromU8(result[manifestPath])) : { format: 'yh-ui-component', version: 1, id: 'html-' + crypto.randomUUID(), name: file.name.replace(/\.zip$/i, ''), entry: names.find(n => /(^|\/)index.html$/.test(n)) || names.find(n => /\.html?$/.test(n)) }
  if (raw.format === 'yh-ui-component' && raw.version===1) {
    for(const [k,path] of Object.entries<any>(raw.lotties||{})){
      if(typeof path!=='string')continue
      if(!/\.json$/i.test(path)||!Object.hasOwn(files,safePath(path)))throw Error('矢量动画文件缺失 '+k)
      raw.lotties[k]=JSON.parse(files[path])
    }
    for(const [k,path] of Object.entries<string>(raw.resources||{})){
      if(typeof path!=='string')throw Error('无效资源 '+k)
      if(path.startsWith('data:'))continue
      const value=files[safePath(path)]
      if(!value?.startsWith('data:'))throw Error('资源缺失或格式错误 '+k)
      raw.resources[k]=value
    }
    if(!raw.entry)return validatePackage(raw)
  }
  if (raw.format === 'yh-ui-scheme') return raw
  return validatePackage({ ...raw, files })
}
export async function packageHash(pkg: UiPackage) {
  const bytes = new TextEncoder().encode(JSON.stringify(pkg))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

/** Offline resource adapter. The resulting document always has an opaque origin. */
export function componentDocument(pkg: UiPackage): string {
  const resolve = (path: string, from: string) => {
    const parts = from.split('/').slice(0, -1)
    for (const p of path.replace(/^\.\//, '').split('/')) { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p) }
    return safePath(parts.join('/'))
  }
  const data = (path: string, from: string) => {
    if (path.startsWith('data:')) return path
    const key = resolve(path, from), value = pkg.files[key]
    if (value === undefined) throw new Error('缺少资源：' + key)
    if (value.startsWith('data:')) return value
    const mime = key.endsWith('.svg') ? 'image/svg+xml' : 'text/plain'
    return 'data:' + mime + ';charset=utf-8,' + encodeURIComponent(value)
  }
  const css = (value: string, from: string) => value.replace(/@import\s+[^;]+;?/gi, '').replace(/url\(\s*['"]?([^'"\)]+)['"]?\s*\)/g, (_, path) => 'url("' + data(path.trim(), from) + '")')
  const doc = new DOMParser().parseFromString(pkg.files[pkg.entry], 'text/html')
  doc.querySelectorAll('base,meta[http-equiv],iframe,object,embed,form').forEach(el => el.remove())
  doc.querySelectorAll('script[src]').forEach(el => {
    const path = resolve(el.getAttribute('src')!, pkg.entry), value = pkg.files[path]
    if (value === undefined) throw new Error('缺少脚本：' + path)
    el.removeAttribute('src'); el.textContent = value
  })
  doc.querySelectorAll('link').forEach(el => {
    if (el.getAttribute('rel') === 'stylesheet') { const key = resolve(el.getAttribute('href')!, pkg.entry); if (!pkg.files[key]) throw new Error('缺少样式：' + key); const s = doc.createElement('style'); s.textContent = css(pkg.files[key], key); el.replaceWith(s) }
    else el.remove()
  })
  doc.querySelectorAll('style').forEach(el => { el.textContent = css(el.textContent || '', pkg.entry) })
  doc.querySelectorAll('img,source,audio,video').forEach(el => {
    for (const attr of ['src', 'poster']) if (el.hasAttribute(attr)) el.setAttribute(attr, data(el.getAttribute(attr)!, pkg.entry))
    el.removeAttribute('srcset'); el.removeAttribute('autoplay')
  })
  const meta = doc.createElement('meta'); meta.httpEquiv = 'Content-Security-Policy'
  meta.content = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
  doc.head.prepend(meta)
  const motion = doc.createElement('style')
  motion.id = 'yh-host-motion'
  motion.textContent = componentMotionCss(pkg)
  meta.after(motion)
  const bridge = doc.createElement('script'); bridge.textContent = '(' + sandboxBootstrap.toString() + ')()'
  motion.after(bridge)
  return '<!doctype html>' + doc.documentElement.outerHTML
}
/** A trusted outer frame constrains the untrusted frame's *own* navigations too.
 * CSP inside a component alone does not block location.href network exfiltration. */
export function isolatedComponentDocument(pkg: UiPackage): string {
  const content = componentDocument(pkg).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; script-src &#39;unsafe-inline&#39;; style-src &#39;unsafe-inline&#39;; frame-src about:; connect-src &#39;none&#39;; base-uri &#39;none&#39;; form-action &#39;none&#39;"><style>html,body,iframe{margin:0;width:100%;height:100%;border:0;display:block;overflow:hidden}</style><script>(' + outerBootstrap.toString() + ')()</script></head><body><iframe id="widget" title="组件内容" sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="' + content + '"></iframe></body></html>'
}
function outerBootstrap() {
  let connected = false, loaded = false
  document.addEventListener('load', event => {
    if ((event.target as HTMLElement)?.id !== 'widget') return
    if (loaded) parent.postMessage({ type: 'yh-ui-frame-error', message: '组件尝试离开离线沙箱，已暂停' }, '*')
    loaded = true
  }, true)
  addEventListener('message', event => {
    const child = document.getElementById('widget') as HTMLIFrameElement
    if (event.source === child?.contentWindow && event.data?.type === 'yh-ui-ready' && !connected) parent.postMessage({ type: 'yh-ui-ready' }, '*')
    if (event.source === parent && event.data?.type === 'yh-ui-connect' && event.ports[0] && !connected) { connected = true; child.contentWindow!.postMessage({ type: 'yh-ui-connect' }, '*', [event.ports[0]]) }
  })
}
function sandboxBootstrap() {
  let port: MessagePort, serial = 0, lastError = ''
  let motionPreview: Animation | undefined
  const hostMotion = document.getElementById('yh-host-motion')!
  const waiting = new Map<number, { resolve: Function; reject: Function; timer: any }>(), events = new Map<string, Set<Function>>()
  let resolveReady: Function
  const ready = new Promise<void>(resolve => resolveReady = resolve)
  const api = {
    ready, props: {}, theme: {},
    async call(method: string, params: any = {}) {
      await ready
      if (waiting.size > 16) throw new Error('请求过多')
      return new Promise((resolve, reject) => { const id = ++serial; const timer = setTimeout(() => { waiting.delete(id); reject(new Error('UI SDK 请求超时')) }, 30000); waiting.set(id, { resolve, reject, timer }); port.postMessage({ id, method, params }) })
    },
    on(event: string, callback: Function) { if (!events.has(event)) events.set(event, new Set()); events.get(event)!.add(callback); return () => events.get(event)?.delete(callback) },
  }
  ;(window as any).yhUI = api
  addEventListener('message', function init(event) {
    if (event.source !== parent || event.data?.type !== 'yh-ui-connect' || !event.ports[0] || port) return
    port = event.ports[0]
    port.onmessage = e => {
      const d = e.data
      if (d.type === 'state') { api.props = d.props; api.theme = d.theme; for (const [k, v] of Object.entries(d.theme || {})) document.documentElement.style.setProperty(k, String(v)); for (const cb of events.get('update') || []) cb(d); resolveReady(); return }
      if (d.type === 'motion-style') { if (hostMotion.textContent !== d.css) hostMotion.textContent = d.css; return }
      if (d.type === 'motion-preview') {
        motionPreview?.cancel()
        const control = document.querySelector('[data-yh-motion="' + CSS.escape(d.control) + '"]')
        motionPreview = control?.animate(d.frames, d.options)
        return
      }
      if (d.type === 'dispose') { for (const cb of events.get('dispose') || []) cb(); port.close(); return }
      if (d.type === 'event') { for (const cb of events.get(d.event) || []) cb(d.data); return }
      const item = waiting.get(d.id); if (item) { clearTimeout(item.timer); waiting.delete(d.id); d.error ? item.reject(new Error(d.error)) : item.resolve(d.result) }
    }
    port.start()
    if (lastError) port.postMessage({ type: 'component-error', message: lastError })
  })
  addEventListener('error', event => { lastError = String(event.message || '组件脚本出错').slice(0, 200); port?.postMessage({ type: 'component-error', message: lastError }) })
  parent.postMessage({ type: 'yh-ui-ready' }, '*')
  addEventListener('pagehide', () => { for (const item of waiting.values()) { clearTimeout(item.timer); item.reject(new Error('组件已卸载')) }; waiting.clear(); port?.close() })
}
