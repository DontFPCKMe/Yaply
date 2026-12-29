import { reactive, watch } from 'vue'
import type { Context } from '../core/context'
import { type Instruction } from '../core/instructions'
import CommandButton from '../components/CommandButton.vue'

export const commandsPlugin = {
  name: 'commands',
  inject: ['api', 'chat', 'ui', 'console'],
  provide: ['commands'],

  apply(ctx: Context) {
    const { api, chat } = ctx as any
    const state = reactive({
      list: [] as Instruction[],
      loading: false, panelOpen: false, mode: 'browse', keyword: '', error: '',
    })
    let request: AbortController | undefined
    let pending: Promise<Instruction[]> | undefined
    let loadedKey = ''
    const currentKey = () => {
      const cur = chat.state.current
      return cur && (cur.type === 2 || cur.type === 3) ? `${cur.type}:${cur.id}` : ''
    }

    function load(force = false): Promise<Instruction[]> {
      const cur = chat.state.current
      const key = currentKey()
      if (!key) return Promise.resolve([])
      if (pending && !force) return pending
      if (loadedKey === key && !force) return Promise.resolve(state.list)
      request?.abort()
      const own = request = new AbortController()
      state.loading = true
      state.error = ''
      pending = (async () => {
        try {
          const items: Instruction[] = cur.type === 2
            ? await api.groupInstructions(cur.id, own.signal)
            : (await api.privateInstructions(cur.id, own.signal))
                .map((item: Instruction) => ({ ...item, botId: item.botId || cur.id, botName: item.botName || cur.name }))
          if (own.signal.aborted || key !== currentKey()) return []
          loadedKey = key
          return state.list = items.filter(item => /^[1-9]\d{0,18}$/.test(item.id) && item.name)
        } catch (error) {
          if (own.signal.aborted || key !== currentKey()) return []
          state.error = (error as Error).message || '无法读取机器人指令'
          throw error
        } finally {
          if (request === own) {
            state.loading = false
            pending = undefined
          }
        }
      })()
      return pending
    }

    function open() {
      if (!currentKey()) return
      state.mode = 'browse'; state.keyword = ''; state.panelOpen = true
      void load().catch(() => {})
    }
    function openWith(keyword: string) {
      if (!currentKey()) return
      state.mode = 'typing'; state.keyword = keyword; state.panelOpen = true
      if (!state.error) void load().catch(() => {})
    }
    function close() { state.panelOpen = false }
    function reset() {
      request?.abort(); request = undefined; pending = undefined; loadedKey = ''
      state.list = []; state.error = ''; state.loading = false
      close()
    }

    async function use(item: Instruction) {
      const key = currentKey()
      if (!key || !state.list.some(command => command.id === item.id)) return
      if (item.auth === 1 || chat.state.sending) return
      close()
      if (item.type === 2) {
        try { await chat.send('/' + item.name, 1, [], item.id); if (key === currentKey()) ctx.emit('commands/focus' as any) }
        catch { /* chat.send displays the server error. */ }
      } else ctx.emit('commands/pick' as any, item)
    }

    ctx.set('commands', { state, load, open, openWith, close, use, available: currentKey })
    ctx.effect(() => watch(currentKey, reset, { flush: 'sync' }))
    ctx.on('auth/logout', reset)
    ctx.effect(() => chat.slot({ type: 'chat-header-extra', component: CommandButton, order: 5 }, ctx))
  },
}
