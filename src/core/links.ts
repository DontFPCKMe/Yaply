import { reactive } from 'vue'
import { isResHost, resPrefix } from './res'

export type YunhuLink =
  | { kind: 'post'; id: number }
  | { kind: 'board'; id: number }
  | { kind: 'chat'; id: string; type: 1 | 2 | 3; name?: string }
  | { kind: 'share'; key: string; ts: string }

export const linkPreferenceKeys = { web: 'yh.links.webInApp', scheme: 'yh.links.yunhuInApp', confirmExternal: 'yh.links.confirmHtml' }
function readPreference(key: keyof typeof linkPreferenceKeys) {
  try { return localStorage.getItem(linkPreferenceKeys[key]) !== 'false' }
  catch { return true }
}
export const linkPreferences = reactive({ web: readPreference('web'), scheme: readPreference('scheme'), confirmExternal: readPreference('confirmExternal') })
export function setLinkPreference(key: keyof typeof linkPreferenceKeys, value: boolean) {
  linkPreferences[key] = value
  try { localStorage.setItem(linkPreferenceKeys[key], String(value)) } catch { /* The in-memory setting still applies. */ }
}
export function syncLinkPreferences(e: StorageEvent) {
  for (const key of Object.keys(linkPreferenceKeys) as (keyof typeof linkPreferenceKeys)[]) {
    if (!e.key || e.key === linkPreferenceKeys[key]) linkPreferences[key] = readPreference(key)
  }
}

const validId = (id: string | null | undefined): id is string => /^\d{1,32}$/.test(id || '') && !/^0+$/.test(id)
function chatLink(id: string, rawType: string, name?: string): YunhuLink | null {
  const type = ({ user: 1, '1': 1, group: 2, '2': 2, bot: 3, '3': 3 } as const)[rawType.trim().toLowerCase()]
  return (validId(id) || (type === 2 && id === 'big')) && [1, 2, 3].includes(type) ? { kind: 'chat', id, type, ...(name ? { name } : {}) } : null
}
function communityLink(kind: 'post' | 'board', id: string | null | undefined): YunhuLink | null {
  return validId(id) && Number.isSafeInteger(Number(id)) ? { kind, id: Number(id) } : null
}
const officialWeb = /^(?:(?:[a-z0-9-]+\.)?yhchat\.com|(?:yhfx\.|myapp\.)?jwznb\.com)$/i

export function parseYunhuLink(raw: string): YunhuLink | null {
  if (typeof raw !== 'string' || raw.length > 2048) return null
  let url: URL
  try { url = new URL(/^www\./i.test(raw.trim()) ? 'https://' + raw.trim() : raw.trim()) } catch { return null }
  const { protocol, pathname, searchParams: query } = url
  const host = url.hostname.toLowerCase()
  const scheme = protocol === 'yunhu:'
  if (url.username || url.password || url.port || (!scheme && (!['http:', 'https:'].includes(protocol) || !officialWeb.test(host)))) return null

  if (scheme && pathname !== '' && pathname !== '/') return null
  if (scheme && host === 'post-detail') return communityLink('post', query.get('id'))
  if (scheme && host === 'alley-detail') return communityLink('board', query.get('id'))
  if (!scheme && /^(www\.)?yhchat\.com$/.test(host)) {
    const post = /^\/c\/p\/(\d+)\/?$/i.exec(pathname)
    if (post) return communityLink('post', post[1])
  }
  if (!scheme && /(?:^|\.)yhchat\.com$/.test(host)) {
    const user = /^\/user\/homepage\/(\d+)\/?$/i.exec(pathname)
    if (user) return chatLink(user[1], 'user')
  }
  const shareHost = scheme ? host === 'jwznb.com'
    : ['yhfx.jwznb.com', 'jwznb.com', 'myapp.jwznb.com'].includes(host) && /^\/(?:share\/?)?$/.test(pathname)
  const key = query.get('key'), ts = query.get('ts')
  if (shareHost && key !== null) return { kind: 'share', key, ts: ts || '' }
  const chatPath = scheme ? host === 'chat-add' || host === 'jwznb.com' : shareHost || /^\/chat-add\/?$/i.test(pathname)
  if (chatPath) return chatLink(query.get('id') || '', query.get('type') || query.get('ct') || query.get('chatType') || '')
  return null
}

/** Opening a group from a link never applies for membership without a click on the confirmation. */
export async function navigateYunhuLink(ctx: any, target: YunhuLink, active: () => boolean = () => true) {
  if (target.kind === 'post') {
    if (!ctx.community?.openSharedPost) throw new Error('当前无法打开文章')
    return ctx.community.openSharedPost({ id: target.id })
  }
  if (target.kind === 'board') {
    if (!ctx.community?.openSharedBoard) throw new Error('当前无法打开板块')
    return ctx.community.openSharedBoard(target.id)
  }
  if (target.kind === 'share') {
    if (!/^[\w+/=.-]{1,512}$/.test(target.key) || !/^\d{1,20}$/.test(target.ts)) {
      throw new Error('云湖分享链接不完整或格式有误')
    }
    if (!ctx.api?.shareInfo) throw new Error('当前无法打开云湖分享链接')
    const info = await ctx.api.shareInfo(target.key, target.ts)
    if (!active()) return
    const resolved = chatLink(String(info?.chat_id ?? info?.chatId ?? ''), String(info?.chat_type ?? info?.chatType ?? ''), info?.chat_name || info?.chatName)
    if (!resolved) throw new Error('分享链接已失效或目标不可用')
    if (resolved.kind === 'chat' && resolved.type === 2 && ctx.ui?.showGroupCard) {
      ctx.ui.showGroupCard({ id: resolved.id, name: resolved.name })
      return
    }
    return navigateYunhuLink(ctx, resolved, active)
  }
  if (target.type !== 2) {
    if (!ctx.group?.openProfile) throw new Error('当前无法打开资料')
    ctx.group.openProfile({ id: target.id, name: target.name || target.id, isBot: target.type === 3 })
    return
  }
  const { id } = target
  const chat = ctx.chat
  if (!chat?.open) throw new Error('当前无法打开群聊')
  const inConversation = () => [chat.state.current, ...(chat.state.conversations || [])]
    .find(c => Number(c?.type) === 2 && String(c.id) === id)
  let group = inConversation()
  if (!group) {
    await ctx.social?.loadBook?.()
    if (!active()) return
    group = inConversation() || ctx.social?.state?.book?.groups?.find(g => String(g.id) === id)
  }
  if (group) {
    ctx.console?.goto?.('/')
    await chat.open({ ...group, id, type: 2 })
    return
  }
  const info = await ctx.api?.groupInfo?.(id, { timeout: 8000 }).catch(() => null)
  if (!active()) return
  const name = info?.name || target.name || '群聊 ' + id
  if (await ctx.ui?.confirm?.(name, `群号 ${id} · 是否发送入群申请？`, { okText: '申请加入' }) && active()) {
    await ctx.social?.apply?.(id, 2, '通过云湖链接申请加入')
  }
}

export function handlesLink(raw: string) {
  return /^yunhu:/i.test(raw) || (linkPreferences.web && !!parseYunhuLink(raw))
}

const webProtocols = ['http:', 'https:']
const externalProtocols = [...webProtocols, 'mailto:', 'tel:', 'callto:', 'sms:', 'xmpp:', 'ftp:']

function resolveLink(raw: string) {
  const text = raw.trim()
  const url = new URL(/^www\./i.test(text) ? 'https://' + text : text, location.href)
  if (url.origin === location.origin) {
    const path = url.pathname.slice(resPrefix().length + 1)
    if (url.pathname.startsWith(resPrefix() + '/')) {
      const slash = path.indexOf('/')
      const host = slash > 0 ? path.slice(0, slash) : ''
      if (isResHost(host)) return new URL('https://' + path + url.search + url.hash)
    }
  }
  return url
}

export function isExternalLink(raw: string) {
  try {
    const url = resolveLink(raw)
    return externalProtocols.includes(url.protocol) && url.origin !== location.origin
  } catch { return false }
}

export function messageLinkTarget(raw: string) {
  const text = raw.trim()
  if (!text || text.startsWith('#')) return null
  const url = resolveLink(text)
  if (url.origin === location.origin) throw new Error('消息中的本地地址无法打开')
  return url.href
}

export function anchorTarget(link: Element | null | undefined) {
  return link?.getAttribute('href') ?? link?.getAttributeNS('http://www.w3.org/1999/xlink', 'href')
}

export function listenForLinks(open: (raw: string) => void) {
  const linkOf = (event: Event) => anchorTarget((event.target as Element | null)?.closest?.('a, area'))
  const activate = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== (event.type === 'auxclick' ? 1 : 0)) return
    const raw = linkOf(event)
    if (!raw || (!handlesLink(raw.trim()) && !isExternalLink(raw))) return
    event.preventDefault()
    open(raw)
  }
  const contextMenu = (event: MouseEvent) => {
    const raw = linkOf(event)
    if (raw && isExternalLink(raw) && (window as any).__TAURI__?.core?.invoke) event.preventDefault()
  }
  document.addEventListener('click', activate)
  document.addEventListener('auxclick', activate)
  document.addEventListener('contextmenu', contextMenu, true)
  return () => {
    document.removeEventListener('click', activate)
    document.removeEventListener('auxclick', activate)
    document.removeEventListener('contextmenu', contextMenu, true)
  }
}

export async function openLink(ctx: any, raw: string, forward?: (raw: string) => void, active: () => boolean = () => true, confirmInternal = false) {
  const url = resolveLink(raw)
  const scheme = url.protocol === 'yunhu:'
  if (scheme && !linkPreferences.scheme) throw new Error('已在设置中关闭 yunhu:// 链接')
  const target = (scheme || linkPreferences.web) && parseYunhuLink(url.href)
  if (scheme && !target) throw new Error('此云湖链接的格式或目标不受支持')
  if (!target && !externalProtocols.includes(url.protocol)) throw new Error('不支持的链接协议')
  const canOpen = () => active() && !ctx.lock?.isLocked
  if (!canOpen()) return
  if (linkPreferences.confirmExternal && (!target || confirmInternal)) {
    const message = '即将打开以下地址，请确认链接来源。\n\n' + '\u2066' + url.href + '\u2069'
    if (!await ctx.ui?.confirm?.(target ? '打开消息中的链接' : '打开外部链接', message, { okText: '继续打开' })) return
  }
  if (!canOpen()) return
  if (target) return forward ? forward(url.href) : navigateYunhuLink(ctx, target, canOpen)
  return openExternalUrl(url.href)
}

/** The Windows app delegates an approved address to the operating system. */
export async function openExternalUrl(raw: string) {
  const url = new URL(raw)
  if (!externalProtocols.includes(url.protocol)) throw new Error('不支持的链接协议')
  const invoke = (window as any).__TAURI__?.core?.invoke
  if (invoke) await invoke('open_external_url', { url: url.href })
  else window.open(url.href, '_blank', 'noopener,noreferrer')
}
