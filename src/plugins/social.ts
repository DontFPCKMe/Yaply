/**
 * social 插件 —— 通讯录 + 添加/创建
 *
 *   ctx.social.loadBook()                拉通讯录（用户 / 我加入的群聊 / 机器人）
 *   ctx.social.apply(id, chatType, msg)  发好友/群/机器人申请
 *   ctx.social.createGroup(name, intro)  创建群聊
 *   ctx.social.handleRequest(kind, id)   同意 / 忽略 / 删除申请
 *
 * 注册控制台页面「通讯录」。
 */
import Schema from 'schemastery'
import { reactive, watch } from 'vue'
import type { Context } from '../core/context'
import { friendRequestKind, type FriendRequest } from './api'
import ContactsPage from '../console/pages/ContactsPage.vue'

export const name = 'social'

export interface SocialCfg {
  autoLoad: boolean
  pageSize: number
}

export const socialConfig: Schema<SocialCfg> = Schema.object({
  autoLoad: Schema.boolean().default(true).description('进入时是否自动加载通讯录'),
  pageSize: Schema.number().default(50).description('通讯录每页条数'),
})

export const socialPlugin = {
  Config: socialConfig,
  name: 'social',
  inject: ['api', 'ui', 'console'],
  provide: ['social'],

  apply(ctx: Context) {
    const api: any = ctx.api
    const ui: any = ctx.ui

    const state = reactive({
      book: { users: [], groups: [], bots: [] } as any,
      requests: [] as FriendRequest[],
      requestsLoading: false,
      requestsError: '',
      unreadRequests: 0,
      requestsPage: false,
      requestActions: new Set<number>(),
      loading: false,
      loaded: false,
      creation: { pending: false, error: '' },
    })
    let generation = 0
    let creating: AbortController | undefined
    let requestsController: AbortController | undefined
    let requestsDirty = false
    let requestsVisible = false
    let windowMinimized = false
    let windowFocused = true
    let ready = false
    let inviteReceivedAt = 0
    let pendingIds = new Set<number>()
    let inviteRetry: ReturnType<typeof setTimeout> | undefined
    let seenIds = new Set<number>()

    const requestKey = 'social:requests'
    const accountId = () => String(ctx.get('auth')?.state?.user?.id || '')
    const seenKey = () => 'yh.social.seenRequests:' + accountId()
    function updateBadge() {
      state.unreadRequests = [...pendingIds].filter(id => !seenIds.has(id)).length
    }
    function markRequestsSeen() {
      if (!ready) return
      if ([...pendingIds].some(id => !seenIds.has(id))) {
        seenIds = new Set([...seenIds, ...pendingIds].slice(-1000))
        try { localStorage.setItem(seenKey(), JSON.stringify([...seenIds])) } catch { /* local storage can be unavailable */ }
      }
      updateBadge()
      ui.dismissMessages?.((key: string) => key === requestKey)
    }
    const seeingRequests = () => requestsVisible && !windowMinimized && windowFocused && typeof document !== 'undefined'
      && !document.hidden && document.hasFocus?.() !== false && !ctx.get('lock')?.isLocked
    function setRequestsVisible(visible: boolean) {
      requestsVisible = visible
      if (accountId() && seeingRequests()) markRequestsSeen()
    }
    function openRequests() {
      state.requestsPage = true
      ctx.console.goto('/contacts')
    }
    function resetAccount() {
      generation++
      creating?.abort(); creating = undefined
      requestsController?.abort(); requestsController = undefined
      requestsDirty = false
      clearTimeout(inviteRetry)
      inviteRetry = undefined
      ready = false
      inviteReceivedAt = 0
      state.requestsPage = false
      pendingIds.clear()
      seenIds.clear()
      state.unreadRequests = 0
      ui.dismissMessages?.((key: string) => key === requestKey)
      state.creation.pending = false; state.creation.error = ''
      state.book = { users: [], groups: [], bots: [] }; state.requests = []; state.loading = false; state.loaded = false
      state.requestsLoading = false; state.requestsError = ''; state.requestActions.clear()
    }
    ctx.on('auth/logout', resetAccount)
    ctx.effect?.(() => resetAccount)

    async function loadBook() {
      if (api.token === '' && !(ctx as any).auth?.state?.user?.id) return
      const version = generation
      state.loading = true
      try {
        const book = await api.addressBook()
        if (version === generation) { state.book = book; state.loaded = true }
      } catch (e: any) {
        if (version === generation) ui.toast('通讯录加载失败：' + e.message, 'error')
      } finally { if (version === generation) state.loading = false }
    }

    async function loadRequests(refreshAfterPending = false) {
      const self = accountId()
      if (!self) return
      if (requestsController) {
        requestsDirty ||= refreshAfterPending
        return
      }
      const controller = requestsController = new AbortController()
      state.requestsLoading = true
      state.requestsError = ''
      try {
        const requests: FriendRequest[] = await api.friendRequests({ signal: controller.signal })
        if (requestsController !== controller || self !== accountId()) return
        const incoming = new Map<number, FriendRequest>()
        for (const request of requests) {
          const targetsAccount = request.targetId === self && (request.targetType === 1
            || (!request.targetType && !request.groupName && !request.botName))
          if (request.id > 0 && request.inviterId !== self && (request.receiverId === self || targetsAccount)) {
            incoming.set(request.id, request)
          }
        }
        const rows = [...incoming.values()]
        const pending = rows.filter(request => request.result === 0)
        if (!ready) {
          try { seenIds = new Set(JSON.parse(localStorage.getItem(seenKey()) || '[]')) } catch { /* keep the in-memory set */ }
        }
        const fresh = pending.filter(request => {
          if (pendingIds.has(request.id) || seenIds.has(request.id)) return false
          const receivedAt = request.time < 100000000000 ? request.time * 1000 : request.time
          return ready || (inviteReceivedAt > 0 && Math.abs(inviteReceivedAt - receivedAt) < 15000)
        })
        pendingIds = new Set(pending.map(request => request.id))
        ready = true
        state.requests = rows
        if (seeingRequests()) {
          markRequestsSeen()
        } else {
          updateBadge()
          if (fresh.length) {
            clearTimeout(inviteRetry)
            inviteRetry = undefined
            const [request] = fresh
            const detail = request.name || request.inviterId || '云湖用户'
            ui.toast(fresh.length === 1 ? detail + (request.message ? '：' + request.message : '') : `收到 ${fresh.length} 条新申请`,
              'message', 6500, {
                title: fresh.length === 1 ? '新' + friendRequestKind(request) : '新的联系人申请', avatar: request.avatar,
                key: requestKey, actionLabel: '点击查看申请', onClick: openRequests,
              })
          }
        }
      } catch (e: any) {
        if (requestsController === controller) state.requestsError = e?.message || '无法加载好友申请'
      } finally {
        if (requestsController === controller) {
          requestsController = undefined
          state.requestsLoading = false
          if (requestsDirty) {
            requestsDirty = false
            void loadRequests()
          }
        }
      }
    }

    /** 发申请：chatType 1-用户 2-群聊 3-机器人 */
    async function apply(targetId: string, chatType = 1, message = '') {
      if (!targetId) return ui.toast('要填对方 ID', 'warn')
      try {
        await api.applyFriend(targetId, chatType, message)
        ui.toast('申请已发送', 'success')
      } catch (e: any) { ui.toast('发送失败：' + e.message, 'error'); throw e }
    }

    async function handleRequest(kind: 'agree' | 'ignore' | 'delete', id: number) {
      const request = state.requests.find(row => row.id === id)
      if (!request || (kind !== 'delete' && request.result !== 0) || state.requestActions.has(id)) return
      const version = generation
      state.requestActions.add(id)
      try {
        await api.handleRequest(kind, id)
        if (version !== generation) return
        ui.toast(kind === 'agree' ? '已同意' : kind === 'ignore' ? '已忽略' : '已删除', 'success')
        await loadRequests(true)
        if (kind === 'agree' && version === generation) await loadBook()
      } catch (e: any) {
        if (version === generation) ui.toast('操作失败：' + e.message, 'error')
      } finally {
        if (version === generation) state.requestActions.delete(id)
      }
    }

    function cancelCreateGroup() { creating?.abort() }

    async function createGroup(name: string, introduction = '', avatarUrl?: string) {
      if (state.creation.pending) return null
      state.creation.error = ''
      const version = generation
      const controller = new AbortController()
      creating = controller
      state.creation.pending = true
      try {
        name = name.trim(); introduction = introduction.trim()
        const avatar = (avatarUrl ?? ctx.get('auth')?.state?.user?.avatar ?? '').trim()
        if (!name) throw new Error('群名称不能为空')
        if (!avatar) throw new Error('请填写群头像地址，或先设置个人头像')
        const id: string = await api.createGroup(name, introduction, avatar, { signal: controller.signal, timeout: 15000 })
        if (version !== generation || controller.signal.aborted) return null
        if (!id) throw new Error('缺少群 ID，请先刷新群列表确认，避免重复创建')
        // Commit the confirmed result immediately; background refresh must never hold the form open.
        if (!state.book.groups.some((g: any) => String(g.id) === id)) state.book.groups.unshift({ id, name, avatar, introduction })
        ui.toast(`群聊已创建（ID ${id}）`, 'success')
        void loadBook()
        void Promise.resolve().then(() => {
          if (version === generation) return (ctx as any).chat?.loadConversations?.(true)
        }).catch(() => { /* chat 插件负责刷新失败提示；建群已经成功 */ })
        return id
      } catch (e: any) {
        if (version !== generation) return null
        const uncertain = controller.signal.aborted || ['AbortError', 'TimeoutError', 'TypeError'].includes(e?.name)
        state.creation.error = uncertain
          ? '已停止等待，建群结果尚未确认。请先刷新群列表检查，避免重复创建。'
          : (e?.message || '创建群聊失败')
        ui.toast(state.creation.error, uncertain ? 'warn' : 'error')
        return null
      } finally {
        if (creating === controller) { creating = undefined; state.creation.pending = false }
      }
    }

    ctx.set('social', {
      state, loadBook, loadRequests, openRequests, setRequestsVisible, apply, handleRequest, createGroup, cancelCreateGroup,
      /** 通讯录分类 → 云湖 chatType */
      chatTypeOf(tab: 'users' | 'groups' | 'bots') { return tab === 'groups' ? 2 : tab === 'bots' ? 3 : 1 },
      users: () => state.book.users || [],
      groups: () => state.book.groups || [],
      bots: () => state.book.bots || [],
    })

    loadBook()
    loadRequests()
    ctx.on('auth/login', () => { resetAccount(); loadBook(); loadRequests() })
    ctx.on('ws/invite-apply', () => {
      inviteReceivedAt = Date.now()
      void loadRequests(true)
      clearTimeout(inviteRetry)
      const retries = [350, 650, 1500, 2500]
      function retry(index: number) {
        if (index === retries.length) return
        inviteRetry = setTimeout(() => {
          retry(index + 1)
          void loadRequests(true)
        }, retries[index])
      }
      retry(0)
    })
    ctx.effect(() => {
      if (typeof document === 'undefined') return
      const onFocus = () => {
        if (!accountId()) return
        if (seeingRequests()) markRequestsSeen()
        if (!document.hidden) void loadRequests()
      }
      const onWindowFocus = (event: Event) => {
        windowFocused = (event as CustomEvent).detail === true
        if (windowFocused) onFocus()
      }
      const onWindowMinimize = (event: Event) => {
        windowMinimized = (event as CustomEvent).detail === true
        if (!windowMinimized) onFocus()
      }
      document.addEventListener('visibilitychange', onFocus)
      window.addEventListener('focus', onFocus)
      window.addEventListener('yh-window-focused', onWindowFocus)
      window.addEventListener('yh-window-minimized', onWindowMinimize)
      ctx.on('app/unlock', onFocus)
      let timer: ReturnType<typeof setInterval> | undefined
      const stop = watch(() => ctx.get('ws')?.online, online => {
        clearInterval(timer)
        if (accountId() && ready) void loadRequests(true)
        timer = setInterval(() => { if (accountId()) void loadRequests() }, online ? 12000 : 5000)
      }, { immediate: true })
      return () => {
        stop()
        clearInterval(timer)
        document.removeEventListener('visibilitychange', onFocus)
        window.removeEventListener('focus', onFocus)
        window.removeEventListener('yh-window-focused', onWindowFocus)
        window.removeEventListener('yh-window-minimized', onWindowMinimize)
      }
    })

    ctx.logger?.info('social 插件已加载（通讯录 / 添加 / 创建群聊）')

    ctx.console.addEntry((cc: any) => {
      cc.page({ name: '通讯录', path: '/contacts', icon: 'contacts', order: 150, component: ContactsPage })
    })
  },
}
