import { controlFetch } from '../../core/control-fetch'
import { isWindowsDesktop } from '../../core/desktop-security'
import { reactive, toRaw, watch } from 'vue'
import { idbAll, idbDel, idbPut } from '../../core/idb'
import type { Context } from '../../core/context'
import { openLink } from '../../core/links'
import { compatibilityVersion, maxZipSize, readPackage, type LuaPage, type LuaPlugin } from './package'
import type { Interaction, Task, View } from './bridge'

const prefix = 'murexide:'
const main = 'com.juhao.murexide.MainActivity'
const chat = 'com.juhao.murexide.ui.chat.ChatActivity'
const settings = 'com.juhao.murexide.ui.settings.SettingsActivity'
const detail = 'com.juhao.murexide.ui.conversationdetail.ConversationDetailActivity'
const manager = 'com.juhao.murexide.plugin.PluginManagerActivity'
const pageActivity = 'com.juhao.murexide.plugin.PluginFunctionActivity'
const activities = new Map([[main, '/'], [chat, '/'], [detail, '/'], [settings, '/account'], [manager, '/market'], [pageActivity, '/market']])
const permit = new Map(Object.entries({
  Copy: 'clipboard', Paste: 'clipboard', ReadClipboard: 'clipboard', Share: 'share', OpenUrl: 'openUrl', Notify: 'notification', Vibrate: 'vibrate',
  Log: 'log', OpenChat: 'openChat', Http: 'network', readData: 'storage', writeData: 'storage',
  sendMessage: 'user_bot', recallMessage: 'user_bot', StartActivity: 'startActivity', RestartApp: 'restartApp',
}))
const allows = (p: LuaPlugin, key: string) => p.permissions.includes(key) || p.permissions.includes('all')
const str = (value: unknown) => String(value ?? '')
const errorText = (e: any) => e?.message || String(e)

function runtime(invoke: (name: string, args: any, task: Task, signal: AbortSignal) => Promise<unknown>) {
  const worker = new Worker(new URL('./runtime.worker.ts', import.meta.url), { type: 'module' })
  type Pending = { task: Task; resolve: (view?: View) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout>; controller: AbortController }
  const pending = new Map<number, Pending>()
  let id = 0, closed = false
  function close(reason = '插件会话已关闭') {
    if (closed) return
    closed = true
    worker.terminate()
    for (const p of pending.values()) {
      clearTimeout(p.timer); p.controller.abort(); p.reject(Error(reason))
    }
    pending.clear()
  }
  worker.onerror = e => close(e.message || 'Lua 运行时无法启动')
  worker.onmessageerror = () => close('Lua 运行时消息无法读取')
  worker.onmessage = async ({ data }) => {
    const p = pending.get(data.id ?? data.task)
    if (!p) return
    if (data.call) {
      let value
      try { value = { ok: true, value: await invoke(data.name, data.args || {}, p.task, p.controller.signal) } }
      catch (e) { value = { ok: false, error: errorText(e) } }
      if (pending.has(data.task)) worker.postMessage({ reply: data.call, value })
    } else {
      pending.delete(data.id)
      clearTimeout(p.timer)
      if (data.error) p.reject(Error(data.error))
      else p.resolve(data.view)
    }
  }
  return {
    close, get closed() { return closed }, get queued() { return pending.size },
    request(task: Task) {
      if (closed || pending.size >= 24) return Promise.reject(Error('插件运行时不可用或任务过多'))
      const next = ++id
      return new Promise<View | undefined>((resolve, reject) => {
        const timer = setTimeout(() => close('Lua 插件执行超时'), 12000)
        pending.set(next, { task, resolve, reject, timer, controller: new AbortController() })
        try { worker.postMessage({ id: next, task }) }
        catch (e) { pending.delete(next); clearTimeout(timer); reject(e) }
      })
    }
  }
}
async function requestHttp(args: any, signal: AbortSignal) {
  const url = new URL(str(args.url))
  if (!['http:', 'https:'].includes(url.protocol) || url.origin === location.origin || url.username || url.password
    || /^(?:localhost\.?$|127\.|\[::1\])/i.test(url.hostname)) throw Error('插件请求需要外部 HTTP 地址')
  const method = str(args.method || 'GET').toUpperCase()
  if (isWindowsDesktop() && url.protocol==='https:' && !url.port) {
    const result = await controlFetch('/local-mx-http', {
      method:'POST', signal, headers:{'content-type':'application/json'},
      body:JSON.stringify({url:url.href,method,headers:args.headers,body:args.body}),
    })
    const data = await result.json().catch(()=>null)
    if (!result.ok || typeof data?.code !== 'number' || typeof data?.body !== 'string') {
      throw Error(data?.msg || 'Windows 插件网络服务不可用')
    }
    return { successful:data.successful===true,code:data.code,body:data.body }
  }
  const res = await fetch(url, { method, credentials: 'omit', redirect: 'error', headers: args.headers, signal,
    body: ['GET', 'HEAD'].includes(method) ? undefined : str(args.body) })
  const reader = res.body?.getReader(), decoder = new TextDecoder()
  let body = '', size = 0
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.length
        if (size > 1024 * 1024) throw Error('插件 HTTP 响应超过 1 MiB')
        body += decoder.decode(value, { stream: true })
      }
      body += decoder.decode()
    } finally { await reader.cancel() }
  }
  return { successful: res.ok, code: res.status, body }
}
export async function createMurexideHost(ctx: Context, db: IDBDatabase | null) {
  const state = reactive({ plugins: [] as LuaPlugin[], busy: false, error: '',
    views: Object.create(null) as Record<string, { plugin: string; session: string; view: View }>,
    traces: Object.create(null) as Record<string, { name: string; event: string; time: number; ok: boolean; detail?:string }[]>,
    errors: Object.create(null) as Record<string, string> })
  if (db) state.plugins = (await idbAll<LuaPlugin>(db)).filter(p => p.id.startsWith(prefix)).map(p => ({ ...p, id: p.id.slice(prefix.length) }))
  const engines = new Map<string, ReturnType<typeof runtime>>()
  const memory = new Map<string, Map<string, unknown>>()
  let disposed = false, next = 0
  const identity = () => str(ctx.auth?.state.user?.id)
  const current = (id: string) => state.plugins.find(p => p.id === id && p.enabled)
  const viewKey = (id: string, session: string) => id + ':' + session
  const storageKey = (id: string) => 'yh.murexide.data.' + id
  function drop(id: string) {
    for (const [key, value] of Object.entries(state.views)) if (value.plugin === id) delete state.views[key]
  }
  function stop(id: string) {
    engines.get(id)?.close()
    engines.delete(id)
    delete state.traces[id]
    drop(id)
  }
  function activity() {
    const path = ctx.console?.state?.currentPage
    if (path === '/market') return manager
    if (path?.startsWith('/account')) return settings
    return ctx.chat.state.current ? chat : main
  }
  function env(p: LuaPlugin, event: string, extra: object, page?: string, pageId?: string) {
    const user = ctx.auth?.state.user, now = new Date()
    return { identity: identity(), event, extra, page: { id: page, name: page, pluginPageId: pageId },
      app: { version: ctx.app?.version || '1.0.91', versionCode: compatibilityVersion, package: 'com.richkobe.yunhulaoda' },
      plugin: { id: p.id, name: p.name, version: p.version, author: p.author },
      time: { now: now.getTime(), date: now.toLocaleDateString('sv-SE'), time: now.toLocaleTimeString('sv-SE'), datetime: now.toLocaleString('sv-SE') },
      ws: { connected: !!ctx.ws?.online }, network: { online: navigator.onLine },
      ...(allows(p, 'readAccount') ? { account: { loggedIn: !!user?.id, id: user?.id, username: user?.name, avatar: user?.avatar } } : {}),
    }
  }
  async function call(id: string, name: string, args: any, task: Task, signal: AbortSignal): Promise<unknown> {
    const p = current(id), account = task.context?.identity
    const active = () => !disposed && !signal.aborted && !!current(id) && account === identity()
    if (!p || !active()) throw Error('插件会话已关闭')
    const permission = permit.get(name)
    if (permission && !allows(p, permission)) throw Error('插件缺少权限：' + permission)
    const key = str(args.name || args.key), ui = ctx.ui
    const reading = name === 'readData' || name === 'getValue'
    if (!reading && ctx.lock?.isLocked) throw Error('请先解锁')
    const value = (...keys: string[]) => str(keys.map(k => args[k]).find(v => v != null && v !== ''))
    const vars = memory.get(id) || new Map<string, unknown>()
    memory.set(id, vars)
    switch (name) {
      case 'getValue': return vars.get(key) ?? args.default
      case 'setValue':
        if (!key || key.length > 200 || (!vars.has(key) && vars.size >= 512) || JSON.stringify(args.value ?? null).length > 128 * 1024) throw Error('插件变量超出限制')
        if (args.value === undefined) vars.delete(key)
        else vars.set(key, args.value)
        return true
      case 'readData':
      case 'writeData': {
        if (!key || key.length > 200) throw Error('插件数据名称无效')
        const path = storageKey(id), data = Object.assign(Object.create(null), JSON.parse(localStorage.getItem(path) || '{}'))
        if (reading) return data[key] ?? args.default
        if (args.value === undefined) delete data[key]
        else data[key] = args.value
        const json = JSON.stringify(data)
        if (json.length > 256 * 1024) throw Error('插件数据超出限制')
        localStorage.setItem(path, json)
        return true
      }
      case 'Toast': ui.toast(value('content', 'text'), 'info', args.type === 'long' ? 5000 : 3200); return true
      case 'Alert': return await ui.confirm(value('title') || p.name, value('message', 'content'), { okText: args.confirmText, cancelText: args.cancelText }) && active()
      case 'Notify': ui.toast(value('content', 'message'), 'message', 5000, { title: value('title') || p.name }); return true
      case 'Paste':
      case 'ReadClipboard': {
        if (task.kind !== 'interact' || !task.callback || !document.hasFocus()) throw Error('只能在前台点击插件控件后读取剪贴板')
        if (!await ui.confirm('读取剪贴板', p.name + ' 请求读取剪贴板文字。仅在确认内容可分享时允许。', {okText:'允许一次'}) ||
          !active() || ctx.lock?.isLocked || !document.hasFocus()) return ''
        const text = await navigator.clipboard.readText()
        return active() && !ctx.lock?.isLocked ? text.slice(0, 64000) : ''
      }
      case 'Copy': await navigator.clipboard.writeText(value('content', 'text')); return true
      case 'Share': if (!navigator.share) throw Error('当前 Windows 环境不提供系统分享'); await navigator.share({ text: value('content') }); return true
      case 'OpenUrl': await openLink(ctx, value('url', 'content'), undefined, active, true); return true
      case 'Vibrate': return navigator.vibrate?.(Math.max(50, Math.min(5000, Number(args.duration) || 300))) ?? false
      case 'Log': {
        const level = str(args.level).toLowerCase()
        ctx.logger[level === 'error' ? 'error' : ['warn', 'warning'].includes(level) ? 'warn' : 'info']('%s: %s', p.name, value('content', 'message'))
        return true
      }
      case 'RestartApp': throw Error('Windows 插件不提供重启应用接口')
      case 'StartActivity': {
        const route = activities.get(value('activity'))
        if (!route) throw Error('此 Android Activity 没有对应的 Windows 页面')
        ctx.console.goto(route)
        return true
      }
      case 'OpenChat': {
        const id = value('chatId', 'id'), type = Number(args.chatType || 2)
        if (!/^\d{1,32}$/.test(id) || ![1, 2, 3].includes(type)) throw Error('会话参数无效')
        ctx.console.goto('/')
        const known = ctx.chat.state.conversations.find((c: any) => c.id === id && c.type === type)
        await ctx.chat.open(known || { id, type, name: value('name') || id, avatar: value('avatar') })
        return true
      }
      case 'Http': {
        const answer = await requestHttp(args, signal)
        const saveTo = value('saveTo').replace(/^var\./, '')
        if (saveTo) await call(id, 'setValue', { name: saveTo, value: answer.body }, task, signal)
        return answer
      }
      case 'sendMessage':
      case 'recallMessage': {
        const chatId = value('chatId'), type = Number(args.chatType), sending = name === 'sendMessage'
        const content = value(sending ? 'content' : 'msgId')
        if (!account || !/^\d{1,32}$/.test(chatId) || ![1, 2, 3].includes(type) || !content.trim()) return { successful: false, error: '账号或消息参数无效' }
        try {
          const msgId = sending ? await ctx.api.sendText(chatId, type, content, { quoteId: value('quoteMsgId'), signal }) : content
          if (!sending) await ctx.api.recall(chatId, type, content)
          const open = ctx.chat.state.current
          if (active() && open?.id === chatId && open?.type === type) void ctx.chat.loadMessages(true)
          return { successful: true, msgId }
        } catch (e) { return { successful: false, error: errorText(e) } }
      }
      default: throw Error('未知的 Lua 宿主函数')
    }
  }
  function engine(p: LuaPlugin) {
    let worker = engines.get(p.id)
    if (!worker || worker.closed) {
      drop(p.id)
      worker = runtime(async (name, args, task, signal) => {
        let ok = false, detail = ""
        try {
          const result = await call(p.id, name, args, task, signal)
          ok = (result as any)?.successful !== false
          if (name==='Http') detail='HTTP '+(result as any).code
          return result
        } catch(e) {
          if (name==='Http') {
            const message=errorText(e)
            detail=/^[一-龥 A-Za-z0-9：，]+$/.test(message) && /[一-龥]/.test(message) ? message.slice(0,64) : '网络连接或跨域请求失败'
          }
          throw e
        } finally {
          if (!signal.aborted && current(p.id)) {
            const log = state.traces[p.id] ||= []
            log.unshift({ name, event: str(task.context?.event), time: Date.now(), ok, detail })
            if (log.length > 80) log.length = 80
          }
        }
      })
      engines.set(p.id, worker)
    }
    return worker
  }
  async function run(p: LuaPlugin, task: Task) {
    const worker = engine(p)
    try {
      const view = await worker.request(task)
      if (engines.get(p.id) !== worker || !current(p.id) || !task.session) return
      const key = viewKey(p.id, task.session)
      if (view?.page || view?.floating.length) state.views[key] = { plugin: p.id, session: task.session, view }
      else delete state.views[key]
    } catch (e) {
      if (engines.get(p.id) === worker && worker.closed) drop(p.id)
      throw e
    }
  }
  function execute(p: LuaPlugin, file: string, event: string, extra = {}, page?: string, pageId?: string, session?: string) {
    const script = p.scripts[file]
    return script === undefined ? Promise.resolve() : run(p, { kind: 'run', session, source: { [file]: script }, file, context: env(p, event, extra, page, pageId) })
  }
  function report(p: LuaPlugin, e: unknown) {
    if (!disposed && current(p.id)) state.errors[p.id] = errorText(e)
  }
  function dispatch(name: string, event: string, extra = {}, page = activity(), target?: LuaPlugin) {
    for (const p of target ? [target] : state.plugins) {
      if (!p.enabled || (engines.get(p.id)?.queued ?? 0) > 12) continue
      const scripts = p.events.filter(entry => entry.name === name && (entry.scope === 'regular' || entry.scope === page))
      scripts.sort((a, b) => Number(b.scope === 'regular') - Number(a.scope === 'regular'))
      const exiting = ['paused','stopped','destroyed','saveInstanceState'].includes(event)
      for (const entry of scripts) void execute(p, entry.file, event, extra, page, undefined, exiting ? undefined : 'event:' + page + ':' + entry.file).catch(e => report(p, e))
    }
  }
  function start(p: LuaPlugin, installed = false) {
    if (!p.enabled) return
    void (async () => {
      if (installed) await execute(p, 'onInstalled.lua', 'onInstalled')
      if (!disposed && current(p.id)) await execute(p, 'onLaunched.lua', 'onLaunched')
      if (!disposed && current(p.id)) {
        dispatch('onLaunched', 'onLaunched', {}, activity(), p)
        enter(activity(), p)
      }
    })().catch(e => report(p, e))
  }
  function closePage(id: string, session: string) {
    delete state.views[viewKey(id, session)]
    const worker = engines.get(id)
    if (worker && !worker.closed) void worker.request({ kind: 'close', session }).then(() => {
      delete state.views[viewKey(id, session)]
    }).catch(() => {})
  }
  const api = {
    state, viewKey, closePage, nextSession: () => 'page-' + (++next),
    async importZip(file: File) {
      if (state.busy || disposed) return
      state.busy = true; state.error = ''
      let check: ReturnType<typeof runtime> | undefined
      try {
        if (!db) throw Error('插件存储不可用')
        if (file.size > maxZipSize) throw Error('插件 ZIP 超过 32 MiB')
        const plugin = readPackage(new Uint8Array(await file.arrayBuffer()))
        check = runtime(async () => { throw Error('验证期间不执行插件') })
        await check.request({ kind: 'validate', source: plugin.scripts })
        check.close()
        if (disposed) return
        const i = state.plugins.findIndex(p => p.id === plugin.id)
        const verb = i < 0 ? '导入' : '替换'
        const info = [plugin.name, plugin.author && '作者 ' + plugin.author, '版本 ' + plugin.version, '请求权限 ' + (plugin.permissions.join('、') || '无')].filter(Boolean).join('\n')
        if (!await ctx.ui.confirm(verb + ' Murexide 插件', info, { okText: verb }) || disposed) return
        if (i >= 0) plugin.enabled = state.plugins[i].enabled
        await idbPut(db, { ...plugin, id: prefix + plugin.id })
        if (disposed) return
        stop(plugin.id); memory.delete(plugin.id); delete state.errors[plugin.id]
        if (i < 0) state.plugins.push(plugin)
        else state.plugins[i] = plugin
        start(plugin, true)
        ctx.ui.toast('已' + verb + ' ' + plugin.name, 'success')
      } catch (e) { if (!disposed) state.error = errorText(e) }
      finally { check?.close(); state.busy = false }
    },
    async toggle(id: string) {
      const p = state.plugins.find(p => p.id === id)
      if (!p || !db || disposed || state.busy) return
      state.busy = true; state.error = ''
      try {
        const enabled = !p.enabled
        await idbPut(db, { ...toRaw(p), id: prefix + id, enabled })
        if (disposed) return
        p.enabled = enabled
        delete state.errors[id]
        if (p.enabled) start(p)
        else { stop(id); memory.delete(id) }
      } catch (e) { state.error = errorText(e) }
      finally { state.busy = false }
    },
    async remove(id: string) {
      const p = state.plugins.find(p => p.id === id)
      if (!p || !db || disposed || state.busy) return
      state.busy = true; state.error = ''
      try {
        if (!await ctx.ui.confirm('卸载 Murexide 插件', p.name, { okText: '卸载', danger: true }) || disposed) return
        await idbDel(db, prefix + id)
        stop(id); memory.delete(id); delete state.errors[id]
        state.plugins = state.plugins.filter(other => other.id !== id)
        localStorage.removeItem(storageKey(id))
      } catch (e) { state.error = errorText(e) }
      finally { state.busy = false }
    },
    async openPage(id: string, page: LuaPage, session: string) {
      const p = current(id)
      if (p) await execute(p, page.file, 'page', {}, pageActivity, page.id, session)
    },
    async interact(id: string, session: string, action: Interaction, pageId?: string) {
      const p = current(id)
      if (p) await run(p, { kind: 'interact', session, ...action, context: env(p, pageId ? 'page' : 'resumed', {}, pageId ? pageActivity : activity(), pageId) })
    },
  }
  ctx.on('ws/message', ({ cmd, msg }) => dispatch('onWSMsg', 'ws.message', {
    type: msg.recallTs ? 'recall' : cmd === 'edit_message' || msg.editTs ? 'edit' : 'new',
    msgId: msg.id, chatId: msg.chatId, chatType: msg.chatType, senderId: msg.senderId, senderName: msg.sender,
    content: msg.content?.text || '', contentType: msg.type, timestamp: msg.ts,
  }))
  const unwatchAccount = watch(identity, () => {
    for (const id of engines.keys()) stop(id)
    memory.clear()
    dispatch('onAccountChanged', 'account.changed', { loggedIn: !!identity() })
  }, { flush: 'sync' })
  function enter(page: string, p?: LuaPlugin) {
    dispatch('onCreated','created',{},page,p)
    if (!document.hidden) {
      dispatch('onStarted','started',{},page,p)
      dispatch('onResumed','resumed',{},page,p)
    }
  }
  let lastPage = activity()
  const unwatchPage = watch(() => ctx.console?.state?.currentPage + ':' + str(ctx.chat.state.current?.id), () => {
    if (!document.hidden) {
      dispatch('onPaused','paused',{},lastPage)
      dispatch('onSaveInstanceState','saveInstanceState',{},lastPage)
      dispatch('onStopped','stopped',{},lastPage)
    }
    dispatch('onDestroyed','destroyed',{},lastPage)
    lastPage = activity()
    for (const { plugin, session } of Object.values(state.views)) if (session.startsWith('event:')) closePage(plugin, session)
    enter(lastPage)
  })
  let unwatchSocket: (() => void) | undefined
  ctx.inject(['ws'], c => {
    unwatchSocket?.()
    unwatchSocket = watch(() => !!c.ws.online, connected => dispatch('onWSStateChanged', connected ? 'ws.connected' : 'ws.disconnected', { connected }))
    c.on('dispose', () => unwatchSocket?.())
  })
  const network = () => dispatch('onNetworkChanged', navigator.onLine ? 'network.online' : 'network.offline', { online: navigator.onLine })
  const visibility = () => {
    if (document.hidden) { dispatch('onPaused', 'paused'); dispatch('onSaveInstanceState', 'saveInstanceState'); dispatch('onStopped', 'stopped') }
    else { dispatch('onStarted','started'); dispatch('onAppForeground', 'app.foreground'); dispatch('onResumed', 'resumed') }
  }
  window.addEventListener('online', network)
  window.addEventListener('offline', network)
  document.addEventListener('visibilitychange', visibility)
  ctx.on('dispose', () => {
    disposed = true
    unwatchAccount(); unwatchPage(); unwatchSocket?.()
    for (const id of engines.keys()) stop(id)
    window.removeEventListener('online', network)
    window.removeEventListener('offline', network)
    document.removeEventListener('visibilitychange', visibility)
  })
  for (const p of state.plugins) start(p)
  return api
}
