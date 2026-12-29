/**
 * 消息内容渲染工具：Markdown / HTML / 链接 / A2UI 解析
 */
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { fixResourceUrls } from './res'

marked.setOptions({ gfm: true, breaks: true })

/** 只放行富文本常用标签，图片/链接统一走代理 */
const SANITIZE_OPTS = {
  ADD_ATTR: ['target', 'rel', 'data-a2ui-action', 'data-a2ui-id', 'data-a2ui-source', 'data-a2ui-context', 'data-a2ui-url'],
  FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form'],
  FORBID_ATTR: ['onerror', 'onload', 'onclick', 'ping', 'download', 'formaction'],
  // ⚠️ 默认白名单不认自定义协议：群卡片的 <a href="yunhu://chat-add?..."> 会被整条剥掉 href，
  //    渲染出来就是点不动的死链（用户报「点击依旧点不动」的真根因，实测 a.getAttribute('href')=null）。
  //    在默认正则基础上追加 yunhu: 分支；[^a-z] 分支保留（相对路径/data: 头像仍放行）。
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|callto|sms|cid|xmpp|yunhu):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
}

export function renderMarkdown(md: string): string {
  const html = marked.parse(String(md ?? ''), { async: false }) as string
  return sanitizeHtml(html)
}

export function sanitizeMessageHtml(html: string): string { return sanitizeHtml(html, true) }

export function sanitizeHtml(html: string, message = false, board = false): string {
  const fragment = DOMPurify.sanitize(String(html ?? ''), {
    ...SANITIZE_OPTS, RETURN_DOM_FRAGMENT: true,
  }) as unknown as DocumentFragment
  // 作者指定的黑字、紫底、透明度会与客户端主题冲突。保留排版，颜色交给主题。
  // 在净化后的惰性 DOM 中处理，包含嵌套节点和 !important，不改写消息原文。
  for (const el of fragment.querySelectorAll<HTMLElement>('*')) {
    for (const attr of ['color', 'bgcolor', 'text', 'link', 'vlink', 'alink']) el.removeAttribute(attr)
    if (message) {
      if (el.matches('img')) { el.setAttribute('loading', 'lazy'); el.setAttribute('decoding', 'async') }
      if (el.matches('button')) el.setAttribute('type', 'button')
      if (el.matches(':is([data-a2ui-action],[data-a2ui-url]):not(button, a[href])')) {
        el.setAttribute('role', 'button')
        el.setAttribute('tabindex', '0')
      }
    }
    if (board) {
      // Board authors can supply rich formatting. Its dimensions belong to the scroll container.
      if (el.style) for (const property of [...el.style]) {
        if (!['font-weight', 'font-style', 'text-decoration'].includes(property)
          || /url\s*\(|var\s*\(/i.test(el.style.getPropertyValue(property))) el.style.removeProperty(property)
      }
      if (!el.getAttribute('style')?.trim()) el.removeAttribute('style')
      for (const attr of ['width', 'height', 'align', 'valign', 'nowrap']) el.removeAttribute(attr)
      continue
    }
    if (!el.style) continue
    for (const property of ['color', 'background', 'background-color', 'background-image',
      'opacity', 'filter', 'mix-blend-mode', 'text-shadow', '-webkit-text-fill-color',
      '-webkit-text-stroke', '-webkit-text-stroke-color', 'visibility']) {
      el.style.removeProperty(property)
    }
    if (message) {
      for (const property of [...el.style]) {
        const value = el.style.getPropertyValue(property)
        if (/^(?:position|inset|top$|right$|bottom$|left$|z-index|transform|animation|transition|pointer-events|touch-action|scroll|cursor|box-shadow|text-indent|min-width|min-height|content$|--)/.test(property)
          || /url\s*\(|var\s*\(/i.test(value)) el.style.removeProperty(property)
      }
    }
    if (!el.getAttribute('style')?.trim()) el.removeAttribute('style')
  }
  if (message && !board) for (const table of fragment.querySelectorAll('table')) {
    const wrapper = document.createElement('div')
    wrapper.className = 'html-table-scroll'
    wrapper.tabIndex = 0
    wrapper.setAttribute('aria-label', '消息表格')
    table.replaceWith(wrapper)
    wrapper.append(table)
  }
  const container = document.createElement('div')
  container.append(fragment)
  if (message) fixResourceUrls(container)
  return container.innerHTML
}

/** 渲染完成后统一把资源链接改写到 /res 代理 */
export function postProcess(el: any) { fixResourceUrls(el) }

/** 纯文本里的 URL 变成可点链接（已转义，安全） */
export function linkify(text: string): string {
  const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
  const raw = String(text ?? '')
  const matches = raw.matchAll(/(?:https?:\/\/|yunhu:\/\/|www\.)[^\s<>"'，。！？、；：）】》]+/gi)
  let out = '', start = 0
  for (const match of matches) {
    const index = match.index!
    let url = match[0].replace(/[.,;!?]+$/, '')
    while (url.endsWith(')') && (url.match(/\)/g)?.length || 0) > (url.match(/\(/g)?.length || 0)) url = url.slice(0, -1)
    out += escape(raw.slice(start, index))
    const href = /^www\./i.test(url) ? 'https://' + url : url
    out += `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${escape(url)}</a>`
    start = index + url.length
  }
  return out + escape(raw.slice(start))
}

/* =====================  A2UI  ===================== */

// A2UI 解析已迁移到 src/satori/a2ui.ts（真实 v0.9 扁平组件协议）


/** Render Markdown with inline HTML, or a board that is already an HTML document. */
export function renderRich(text: string, contentType?: number): string {
  const raw = String(text ?? '').trim()
  if (!raw) return ''
  const htmlDocument = contentType === 8 || (contentType !== 3 &&
    /^<(?:!doctype|html|body|div|section|p|h[1-6]|table|ul|ol|pre|blockquote)\b/i.test(raw))
  return sanitizeHtml(htmlDocument ? raw : marked.parse(raw, { async: false }) as string, true, true)
}
