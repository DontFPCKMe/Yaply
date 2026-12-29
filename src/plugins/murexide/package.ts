import { unzipSync } from 'fflate'

export const compatibilityVersion = 4
const knownPermissions = new Set('network clipboard notification vibrate readSettings readAccount openChat startActivity restartApp openUrl storage log share user_bot all'.split(' '))
const idPattern = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,79}$/
const eventPattern = /^onEvent\/([A-Za-z_][\w.$]*)\/(on[A-Za-z]\w*)\.lua$/
export const maxZipSize = 32 * 1024 * 1024
export interface LuaPage { id: string; title: string; subtitle?: string; icon?: string; file: string }
export interface LuaPlugin {
  id: string
  name: string
  author: string
  description: string
  version: number
  enabled: boolean
  permissions: string[]
  scripts: Record<string, string>
  pages: LuaPage[]
  events: { scope: string; name: string; file: string }[]
}
export function readPackage(bytes: Uint8Array): LuaPlugin {
  if (bytes.length > maxZipSize) throw Error('插件 ZIP 超过 32 MiB')
  const paths = new Set<string>()
  let total = 0
  const files = unzipSync(bytes, { filter({ name, originalSize }) {
    total += originalSize
    if (paths.size >= 2048 || total > maxZipSize) throw Error('插件解压大小或文件数超过限制')
    if (name.startsWith('/') || /[\\:\x00-\x1f]/.test(name) || paths.has(name)
      || name.replace(/\/$/, '').split('/').some(part => !part || part === '.' || part === '..')) throw Error('插件 ZIP 包含非法或重复路径')
    paths.add(name)
    return name === 'manifest.json' || /^on(?:Installed|Launched)\.lua$/.test(name)
      || /^(?:pages|pluginPage)\/(?:[\w.-]+\.lua|pages?\.json)$/.test(name) || eventPattern.test(name)
  } })
  const decoder = new TextDecoder('utf-8', { fatal: true })
  if (!files['manifest.json']) throw Error('ZIP 根目录缺少 manifest.json')
  const manifest = JSON.parse(decoder.decode(files['manifest.json']))
  if (typeof manifest?.id !== 'string' || !idPattern.test(manifest.id)) throw Error('插件 ID 无效')
  const version = Number(manifest.version ?? 1), minVersion = Number(manifest.minVersion ?? 0)
  if (!Number.isSafeInteger(version) || version < 0 || !Number.isSafeInteger(minVersion) || minVersion < 0) throw Error('插件版本号无效')
  if (minVersion > compatibilityVersion) throw Error('此插件需要更新的 Murexide 插件接口')
  const scripts: Record<string, string> = Object.create(null)
  const events: LuaPlugin['events'] = []
  for (const name of Object.keys(files).sort()) {
    if (!name.endsWith('.lua')) continue
    scripts[name] = decoder.decode(files[name])
    const event = eventPattern.exec(name)
    if (event) events.push({ scope: event[1], name: event[2], file: name })
  }
  const base = [...paths].some(path => path.startsWith('pages/')) ? 'pages' : 'pluginPage'
  const registration = files[base + '/pages.json'] ?? files[base + '/page.json']
  const pages: LuaPage[] = []
  if (registration) {
    const raw = JSON.parse(decoder.decode(registration))
    const list = Array.isArray(raw) ? raw : raw?.pages ?? [raw]
    if (!Array.isArray(list)) throw Error('插件页面清单格式无效')
    const used = new Set<string>()
    for (const item of list) {
      if (typeof item?.id !== 'string' || !idPattern.test(item.id) || used.has(item.id)) throw Error('插件页面 ID 无效或重复')
      used.add(item.id)
      const file = base + '/' + item.id + '.lua'
      if (Object.hasOwn(scripts, file)) pages.push({ id: item.id, title: String(item.title || item.id), subtitle: String(item.subtitle || ""), icon: String(item.icon || "Build"), file })
    }
  }
  return { id: manifest.id, name: String(manifest.name || manifest.id), author: String(manifest.author || ''),
    description: String(manifest.description || ''), version, enabled: manifest.enabled !== false, scripts, events, pages,
    permissions: [...new Set<string>(Array.isArray(manifest.permissions) ? manifest.permissions.filter(p => knownPermissions.has(p)) : [])] }
}
