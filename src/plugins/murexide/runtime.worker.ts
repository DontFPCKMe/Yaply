import { LuaFactory, type LuaEngine } from 'wasmoon'
import wasmUrl from 'wasmoon/dist/glue.wasm?url'
import bootstrap from './bootstrap.lua?raw'
import { compileLua } from './syntax'
import type { Task, View } from './bridge'

const factory = new LuaFactory(wasmUrl)
const sessions = new Map<string, LuaEngine>()
const calls = new Map<number, (value: any) => void>()
let callId = 0, activeTask = 0
let queue = Promise.resolve()

async function host(name: string, args: unknown) {
  const response = await new Promise<any>(resolve => {
    const call = ++callId
    calls.set(call, resolve)
    self.postMessage({ call, task: activeTask, name, args })
  })
  if (!response.ok) throw Error(response.error)
  return response.value
}
async function engine() {
  const lua = await factory.createEngine({ injectObjects: false, enableProxy: false, traceAllocations: true, functionTimeout: 500 })
  try {
    lua.global.setMemoryMax(8 * 1024 * 1024)
    lua.global.set('_yhHost', host)
    lua.doStringSync(bootstrap)
    return lua
  } catch (e) { lua.global.close(); throw e }
}
function close(key: string) {
  sessions.get(key)?.global.close()
  sessions.delete(key)
}
async function run(task: Task) {
  const key = task.session || ''
  if (task.kind === 'close') { close(key); return }
  if (task.kind === 'validate') {
    const lua = await engine()
    try {
      for (const [file, source] of Object.entries(task.source || {})) {
        lua.global.set('_yhSource', compileLua(source))
        lua.global.set('_yhFile', file)
        lua.doStringSync('__yhCompile(_yhSource, _yhFile)')
      }
    } finally { lua.global.close() }
    return
  }
  if (task.kind === 'run' && key.startsWith('event:')) close(key)
  if (task.kind === 'interact' && !sessions.has(key)) throw Error('插件页面已关闭')
  const lua = sessions.get(key) || await engine()
  let retain = false
  try {
    const env = task.context || {}
    const { identity, ...visible } = env
    lua.global.set('context', visible)
    for (const name of ['event', 'extra', 'time', 'app', 'plugin', 'network', 'ws', 'account']) lua.global.set(name, env[name])
    lua.global.set('page', env.page?.id)
    lua.global.set('currentPage', env.page?.id)
    lua.global.set('pageId', env.page?.pluginPageId)
    if (task.kind === 'run') {
      lua.global.set('_yhSource', compileLua(task.source?.[task.file!] || ''))
      lua.global.set('_yhFile', task.file)
      await lua.doString('local source, name = _yhSource, _yhFile; _yhSource, _yhFile = nil, nil; __yhCompile(source, name)()')
    } else {
      if (task.model) await host('setValue', { name: task.model, value: task.value })
      lua.global.set('_yhIndex', task.callback || 0)
      await lua.doString('__yhCallback(_yhIndex)')
    }
    const raw = await lua.doString('return __yhRender()')
    const view: View = { page: raw?.page, floating: Array.isArray(raw?.floating) ? raw.floating : [] }
    retain = !!key && (!!view.page || !!view.floating.length)
    if (retain) sessions.set(key, lua)
    return view
  } finally {
    if (!retain) { sessions.delete(key); lua.global.close() }
  }
}

self.addEventListener('message', ({ data }) => {
  const { id, reply, value, task } = data
  if (reply) { calls.get(reply)?.(value); calls.delete(reply); return }
  queue = queue.then(async () => {
    activeTask = id
    try { self.postMessage({ id, view: await run(task) }) }
    catch (e: any) { self.postMessage({ id, error: e?.message || String(e) }) }
  })
})
