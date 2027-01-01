<script setup lang="ts">
import { routeChatMedia } from '../core/media-devices'

import { wheelZoomFactor } from '../core/wheel-zoom'
import { vResourceMedia } from '../core/resource-media'
import { isSaved, openSaved, cancelDownload, decodedImageUrl, downloadLabel, downloadMedia, mediaDownloadProgress } from '../core/media'
/**
 * Satori 元素树渲染器（消息正文的统一出口）。
 *
 * 内核把云湖各种 content_type 都 parse 成 Element[]，所以这里只处理一种结构，
 * 不再关心 content_type 是什么。包含：
 *   文本/Markdown/HTML/图片/表情/语音/视频/文件/提及/链接/引用/A2UI/表单/提示
 *
 * 自定义渲染器：先查 ctx.chat.rendererFor(...)（插件可注册气泡渲染器），
 * 没人认领才走下面这套内置分支。
 * A2UI 的 HTML 内嵌按钮（data-a2ui-action）用事件委托在根节点上统一接。
 */
import { ref, shallowRef, computed, reactive, watch, onMounted, onUnmounted, nextTick, inject, defineAsyncComponent } from 'vue'
import { resUrl, mediaUrl } from '../core/res'
import { renderMarkdown, sanitizeMessageHtml, postProcess, linkify } from '../core/render'
import type { A2uiAction, analyzeA2ui } from '../satori/a2ui'
import type { Element } from '../satori/element'
import VoiceTranscript from './VoiceTranscript.vue'
import VideoControls from './VideoControls.vue'
import ChatVideo from './ChatVideo.vue'
import DOMPurify from 'dompurify'
import Icon from '../console/components/Icon.vue'
import { saveImageCopy } from '../core/save-image'
import { anchorTarget, linkPreferences, messageLinkTarget, openLink } from '../core/links'
import { formatFileSize } from '../core/util'
import { extractShareCard, shareTargetOf, type ShareCard, type ShareTarget } from '../core/share-cards'
const A2uiNode = defineAsyncComponent(() => import('./A2uiNode.vue'))
const ImageEditor = defineAsyncComponent(() => import('./ImageEditor.vue'))
const ImageProperties = defineAsyncComponent(() => import('./ImageProperties.vue'))

const GroupCardDialog = defineAsyncComponent(() => import('./GroupCardDialog.vue'))

const props = defineProps<{
  elements: Element[]
  /** 引用块：{ sender, preview } */
  quote?: { sender: string; preview: string; id?: string; image?: string } | null
  /** 原始消息（自定义渲染器要用到） */
  msg?: any
}>()
const emit = defineEmits<{ (e: 'a2ui-action', a: A2uiAction): void; (e: 'quote-jump', id: string): void; (e: 'keep-mounted', active: boolean): void }>()

import {useTg, memberColor} from '../core/tg'
const ctx = inject<any>('ctx')
const tg = useTg(ctx)
const body = ref<HTMLElement | null>(null)
const failedImages = ref(new Set<string>())
const retryingImages = ref(new Set<string>())
function imageFailed(src: string, event: Event) {
  // Transparent offscreen placeholders are not upstream image failures.
  if ((event.target as HTMLImageElement).dataset.mediaState === 'source') failedImages.value.add(src)
}
async function retryImage(src: string) {
  if (retryingImages.value.has(src)) return
  retryingImages.value.add(src)
  try {
    const response = await fetch(resUrl(src), { cache: 'reload' })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    await response.blob()
    failedImages.value.delete(src)
  } catch (e: any) { ctx.ui?.toast?.('图片重试失败：' + (e?.message || String(e)), 'error') }
  finally { retryingImages.value.delete(src) }
}

/**
 * 自定义气泡渲染器（消息气泡插件化的落点）
 * 插件用 ctx.chat.renderer({ id, match, render }) 注册，谁先认领就用谁的组件；
 * 没人认领才走下面内置的这套元素渲染。
 */
const custom = computed(() => {
  try { return ctx?.chat?.rendererFor?.({ msg: props.msg, elements: props.elements, quote: props.quote }) || null }
  catch { return null }
})

const list = computed<Element[]>(() => {
  const result: Element[] = []
  for (const el of props.elements || []) {
    if ((el.type === 'html' || el.type === 'markdown') && /yunhu:|data-yh-id/i.test(String(el.attrs.content))) {
      const card = extractShareCard(el.type === 'html' ? htmlHtml(el) : mdHtml(el))
      result.push(card ? { type: 'share-card', attrs: card, children: [] } : el)
    } else if (el.type === 'button' && Number.isInteger(el.attrs.rowIndex)) {
      let row = result[result.length - 1]
      if (!row || row.type !== 'button-row' || row.attrs.rowIndex !== el.attrs.rowIndex) {
        row = { type: 'button-row', attrs: { rowIndex: el.attrs.rowIndex }, children: [] }
        result.push(row)
      }
      row.children.push(el)
    } else result.push(el)
  }
  return result
})

/**
 * A2UI 完整版：HTML 里内嵌的按钮（data-a2ui-action）也要能点。
 * 用事件委托一次性覆盖整个元素容器，不需要给每个按钮单独绑。
 */
function onHtmlClick(e: MouseEvent) {
  if (e.button !== (e.type === 'auxclick' ? 1 : 0)) return
  const t = e.target as HTMLElement | null
  const link = t?.closest?.('a, area, [data-a2ui-url]')
  const href = (anchorTarget(link) ?? link?.getAttribute('data-a2ui-url'))?.trim()
  if (link && (href !== undefined || link.hasAttribute('data-yh-id'))) {
    e.preventDefault()
    e.stopPropagation()
    if (ctx.chat?.state?.selecting) return
    if (href?.startsWith('#')) {
      if (e.type !== 'click') return
      try {
        const id = decodeURIComponent(href.slice(1))
        if (id) body.value?.querySelector('#' + CSS.escape(id))?.scrollIntoView({ block: 'nearest' })
      } catch { /* Invalid local fragments have no destination. */ }
    } else if (href) {
      void followLink(href).catch(error => ctx.ui?.toast?.('打开链接失败：' + error.message, 'warn'))
    } else if (e.type === 'click' && link.hasAttribute('data-yh-id')) {
      const target = shareTargetOf(link)
      if (target) void confirmShare(target, link.textContent?.trim())
      else ctx.ui?.toast?.('此分享链接不受支持', 'warn')
    }
    return
  }
  if (e.type === 'auxclick') return
  const btn = t?.closest?.('[data-a2ui-action]') as HTMLElement | null
  if (!btn) return
  e.preventDefault()
  if (ctx.chat?.state?.selecting) return
  e.stopPropagation()
  const name = btn.getAttribute('data-a2ui-action')?.trim()
  if (!name || btn.matches(':disabled,[aria-busy="true"],[aria-disabled="true"]') || !props.msg) return
  let context: Record<string, unknown> = {}
  const raw = btn.getAttribute('data-a2ui-context')
  if (raw && raw.length < 16000) {
    try { const value = JSON.parse(raw); if (value && typeof value === 'object' && !Array.isArray(value)) context = value }
    catch { /* Ignore malformed optional context. */ }
  }
  const url = context.url ?? context.href
  if (typeof url === 'string' && /^(?:open[-_]?url|open[-_]?link|navigate|url|link)$/i.test(name)) {
    void openA2uiLink(url)
    return
  }
  btn.setAttribute('aria-busy', 'true')
  emit('a2ui-action', {
    name, context,
    sourceComponentId: btn.getAttribute('data-a2ui-id') || btn.getAttribute('data-a2ui-source') || '',
    done: () => btn.removeAttribute('aria-busy'),
  })
}
function onHtmlKey(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  if ((event.key === 'Enter' || event.key === ' ') && target?.matches(':is([data-a2ui-action],[data-a2ui-url])[role="button"]:not(button):not(a[href])')) {
    event.preventDefault()
    if (!event.repeat) target.click()
  }
}

const cardAsk = ref<{ id: string; name?: string; avatar?: string } | null>(null)
const openDetachedBoard = inject<((id: number, title?: string) => void) | null>('openDetachedBoard', null)
async function openShareTarget(target: ShareTarget, title?: string, avatar?: string) {
  if (!linkPreferences.scheme) {
    ctx.ui?.toast?.('已在设置中关闭 yunhu:// 链接', 'warn')
    return
  }
  if (target.kind === 'community') {
    if (openDetachedBoard) openDetachedBoard(target.id, title)
    else if (ctx.community?.openSharedBoard) await ctx.community.openSharedBoard(target.id, title)
    else ctx.ui?.toast?.('当前无法打开板块', 'warn')
    return
  }
  cardAsk.value = { id: target.id, name: title, avatar }
}
async function followLink(raw: string) {
  const target = messageLinkTarget(raw)
  if (target) return ctx.ui?.openLink ? ctx.ui.openLink(target, true) : openLink(ctx, target, undefined, undefined, true)
}
function onLinkContextMenu(event: MouseEvent) {
  const link = (event.target as HTMLElement | null)?.closest?.('a[href], area[href], svg a, [data-a2ui-url]')
  if (link && !anchorTarget(link)?.trim().startsWith('#')) event.preventDefault()
}
async function openA2uiLink(raw: string) {
  if (ctx.chat?.state?.selecting) return
  try { await followLink(raw) }
  catch (error: any) { ctx.ui?.toast?.('打开链接失败：' + error.message, 'warn') }
}
function onShareCardClick(e: MouseEvent, card: ShareCard) {
  if (ctx.chat?.state?.selecting) return
  e.stopPropagation()
  void confirmShare(card, card.title, card.avatar)
}
async function confirmShare(card: ShareTarget, title?: string, avatar?: string) {
  const identity = ctx.auth?.state?.user?.id
  const raw = card.kind === 'community' ? 'yunhu://alley-detail?id=' + card.id : 'yunhu://chat-add?type=group&id=' + card.id
  if (linkPreferences.scheme && linkPreferences.confirmExternal && !await ctx.ui?.confirm?.('打开消息中的链接',
    '即将打开以下地址，请确认链接来源。\n\n' + raw, { okText: '继续打开' })) return
  if (!ctx.lock?.isLocked && identity === ctx.auth?.state?.user?.id) await openShareTarget(card, title, avatar)
}
const renderedBodies = new WeakMap<Element, { source: any; html: string }>()
function cachedBody(el: Element, render: (source: any) => string) {
  const source = el.attrs.content, cached = renderedBodies.get(el)
  if (cached && cached.source === source) return cached.html
  const html = render(source); renderedBodies.set(el, { source, html }); return html
}
function highlightFences(root: HTMLElement) {
  const blocks = [...root.querySelectorAll<HTMLElement>('pre > code[class*="language-"]')]
    .filter(code => code.textContent && code.textContent.length <= 20000)
  if (!blocks.length) return
  void import('../core/editor/render').then(({ highlightChatCode }) => {
    for (const code of blocks) {
      if (!code.isConnected || !root.contains(code)) continue
      const language = [...code.classList].find(name => name.startsWith('language-'))?.slice(9)
      const text = code.textContent
      if (!language || !text) continue
      const trailing = text.endsWith('\n') ? '\n' : ''
      void highlightChatCode(text.slice(0, text.length - trailing.length), language)?.then(html => {
        if (html && code.isConnected && root.contains(code) && code.textContent === text) code.innerHTML = html + trailing
      })
    }
  }).catch(() => { /* The already-rendered plain code remains readable. */ })
}
const vHighlightFences = {
  mounted: highlightFences,
  updated(root: HTMLElement, { value, oldValue }: { value: string; oldValue: string }) {
    if (value !== oldValue) highlightFences(root)
  },
}
const mdHtml = (el: Element) => cachedBody(el, renderMarkdown)
const htmlHtml = (el: Element) => cachedBody(el, sanitizeMessageHtml)

const a2uiParser = shallowRef<typeof analyzeA2ui>()
watch(() => list.value.some(el => el.type === 'a2ui'), async hasCard => {
  if (hasCard && !a2uiParser.value) a2uiParser.value = (await import('../satori/a2ui')).analyzeA2ui
}, { immediate: true })
const a2uiCards = computed(() => new Map(list.value.filter(el => el.type === 'a2ui').map(el => {
  const analyzed = a2uiParser.value?.(el.attrs.data)
  return [el, {
    surfaces: analyzed?.kind === 'a2ui' ? reactive(analyzed.surfaces) : [],
    html: analyzed?.kind === 'html' ? sanitizeMessageHtml(analyzed.html) : '',
    text: analyzed?.kind === 'a2ui' ? analyzed.rest : analyzed?.kind === 'text' ? analyzed.text : '',
  }] as const
})))
function forwardA2uiAction(action: A2uiAction) {
  if (!props.msg || ctx.chat?.state?.selecting) { action.done?.(); return }
  emit('a2ui-action', action)
}

function formFields(el: Element) {
  const raw = el.attrs.data
  if (!raw) return null
  try {
    const j = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Array.isArray(j) ? j : (j.fields || j.components || null)
  } catch { return null }
}

function submittedFormValues(el: Element) {
  try {
    const raw = typeof el.attrs.data === 'string' ? JSON.parse(el.attrs.data) : el.attrs.data
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
    return Object.values(raw).filter((value: any) => value && typeof value.id === 'string' && typeof value.type === 'string')
      .map((value: any) => ({ label: value.label || value.id, value: typeof value.value === 'boolean'
        ? (value.value ? '开启' : '关闭') : String(value.selectValue ?? value.value ?? '') }))
  } catch { return [] }
}

/** 有宽高就用 aspect-ratio 占位（截图这种长图不会先撑成 0 高再跳） */
function ratioOf(el: Element) {
  const w = Number(el.attrs.width) || 0
  const h = Number(el.attrs.height) || 0
  if (!w || !h) return {}
  // 只用来占位，实际尺寸交给 CSS 的 max-width/max-height
  return { aspectRatio: `auto ${w} / ${h}` }
}

/** 点击图片/视频 → 页内灯箱查看（QQ 式），点空白处收起 */
const viewer = ref<{ kind: 'image' | 'video'; url: string } | null>(null)
let viewerStartTime = 0
const viewerFile = ref<File | null>(null)
const propertiesOpen = ref(false)
let propertiesTarget: any
let propertiesAccount: any
function openProperties() {
  const current = ctx.chat?.state.current
  propertiesTarget = current ? { ...current } : null
  propertiesAccount = ctx.auth?.state.user?.id
  propertiesOpen.value = true
}
function stageCleanedImage(file: File) {
  const current = ctx.chat?.state.current
  if (!current || !propertiesTarget || current.id !== propertiesTarget.id || current.type !== propertiesTarget.type || ctx.auth?.state.user?.id !== propertiesAccount) {
    ctx.ui?.toast?.('会话已切换，请重新打开图片编辑器后添加附件', 'warn'); return
  }
  const draft = ctx.chat.drafts.get(propertiesTarget)
  if (draft.uploading) { ctx.ui?.toast?.('正在发送附件，请稍后再试', 'warn'); return }
  const id = Math.max(Date.now(), ...draft.pending.map((p: any) => p.id)) + 1
  draft.pending.push({ id, file, url: URL.createObjectURL(file), kind: 'image', error: '', progress: 0, speed: 0 })
  propertiesOpen.value = false; editingImage.value = null
  ctx.ui?.toast?.('已加入当前会话的待发送附件，点击发送即可', 'success')
}
const editingImage = ref<File | null>(null)
const editLoading = ref(false)
const savingEdited = ref(false)
let editRequest: AbortController | undefined
let editedPreview = ''
let stopPan: (() => void) | undefined
const zoom = ref(1)
const pan = ref({ x: 0, y: 0 })
function openRaw(src: string) {
  const u = resUrl(src)
  if (u) { viewerFile.value = null; viewer.value = { kind: 'image', url: u }; zoom.value = 1; pan.value = { x: 0, y: 0 } }
}
const videoFull = ref(false)
const videoState=ref<'loading'|'ready'|'failed'>('loading')
function retryVideo(){
  videoState.value='loading'
  fullPlayer.value?.load()
}
const fullPlayer = ref<HTMLVideoElement>()
const videoControls=ref<InstanceType<typeof VideoControls>>()
const mini=ref(false),fit=ref('contain'),volumeWheel=ref(false)
const videoItem=shallowRef<Element>()
let videoClick:ReturnType<typeof setTimeout>
function activateVideo(e:MouseEvent){
  clearTimeout(videoClick)
  if(justDragged)return
  if(e.detail===2) toggleVideoFull()
  else videoClick=setTimeout(()=>videoControls.value?.toggle(),230)
}
function openVideoFull(item:Element, time = 0) {
  videoItem.value=item
  const src=item.attrs.src
  mini.value=false
  fit.value='contain'
  const url = mediaUrl(src, 'video')
  if (!url) return
  videoState.value="loading"
  viewerStartTime = time
  videoFull.value = true
  viewer.value = { kind: 'video', url }
  zoom.value = 1
  pan.value = { x: 0, y: 0 }
}
function restoreVideoTime(event: Event) {
  const video = event.target as HTMLVideoElement
  if (viewerStartTime > 0) video.currentTime = Math.min(viewerStartTime, video.duration || viewerStartTime)
}
function toggleVideoFull() {
  if(mini.value){mini.value=false;videoFull.value=true}
  else videoFull.value = !videoFull.value
}
function closeViewer() {
  editRequest?.abort(); editRequest = undefined; editLoading.value = false; editingImage.value = null
  clearTimeout(videoClick)
  mini.value=false
  fullPlayer.value?.pause()
  stopPan?.(); viewer.value = null; viewerFile.value = null; propertiesOpen.value = false; videoFull.value = false
  if (editedPreview) { URL.revokeObjectURL(editedPreview); editedPreview = '' }
}
async function editImage() {
  if (editLoading.value || viewer.value?.kind !== 'image') return
  const target = viewer.value
  const current = ctx.chat?.state.current
  propertiesTarget = current ? { ...current } : null
  propertiesAccount = ctx.auth?.state.user?.id
  const request = new AbortController(); editRequest = request; editLoading.value = true
  try {
    const response = await fetch(target.url, { signal: request.signal })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const blob = await response.blob()
    if (request.signal.aborted || viewer.value !== target) return
    const name = /^(data|blob):/.test(target.url) ? 'image.png' : (target.url.split('?')[0].split('/').pop() || 'image.png')
    editingImage.value = new File([blob], name, { type: blob.type.startsWith('image/') ? blob.type : 'image/png' })
  } catch (e: any) { if (e.name !== 'AbortError') ctx.ui?.toast?.('图片打开失败：' + e.message, 'error') }
  finally { if (editRequest === request) { editLoading.value = false; editRequest = undefined } }
}
async function saveEdited(file: File) {
  if (savingEdited.value) return
  savingEdited.value = true
  const target = viewer.value
  let nextPreview = ''
  try {
    nextPreview = await decodedImageUrl(file)
    const path = await saveImageCopy(file, ctx.api?.token || '')
    if (path === null || viewer.value !== target) return
    const previousPreview = editedPreview
    editedPreview = nextPreview; nextPreview = ''
    viewerFile.value = file; viewer.value = { kind: 'image', url: editedPreview }; zoom.value = 1; pan.value = { x: 0, y: 0 }
    await nextTick()
    editingImage.value = null
    if (previousPreview) URL.revokeObjectURL(previousPreview)
    ctx.ui?.toast?.(path ? '图片副本已保存：' + path : '已导出图片副本', 'success', 5000)
  } catch (e: any) { if (e.name !== 'AbortError') ctx.ui?.toast?.('图片保存失败：' + e.message, 'error') }
  finally { if (nextPreview) URL.revokeObjectURL(nextPreview); savingEdited.value = false }
}
function viewerKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || editingImage.value || propertiesOpen.value || ctx.lock?.isLocked) return
  if (mini.value) mini.value=false
  else if (videoFull.value) toggleVideoFull()
  else closeViewer()
}
watch(viewer, value => { window.removeEventListener('keydown', viewerKey); if (value) window.addEventListener('keydown', viewerKey) })
onUnmounted(() => { closeViewer(); window.removeEventListener('keydown', viewerKey) })

/** 聊天里左键点表情 → 打开表情面板并定位到它所属合集中的那一张（圈线高亮）。
 *  传完整 attrs：packId 决定合集、itemId/expressionId 决定高亮哪张。 */
function openStickerPack(el: any, event?: MouseEvent) {
  if (event?.ctrlKey || event?.metaKey) { openRaw(el.attrs.src); return }
  const a = el.attrs || {}
  ctx.stickers?.openPackOf?.({
    packId: Number(a.packId) || 0,
    itemId: Number(a.itemId) || 0,
    expressionId: Number(a.expressionId) || 0,
  })
}
/** 滚轮缩放（以 1.25 步进，限 0.2–8 倍） */
function setMediaZoom(next: number, x = innerWidth / 2, y = innerHeight / 2) {
  const old = zoom.value
  zoom.value = Math.min(8, Math.max(.2, next))
  const factor = zoom.value / old
  pan.value = { x: (pan.value.x - x + innerWidth / 2) * factor + x - innerWidth / 2,
    y: (pan.value.y - y + innerHeight / 2) * factor + y - innerHeight / 2 }
}
function onWheel(e: WheelEvent) {
  if (propertiesOpen.value || !viewer.value || (e.target as HTMLElement)?.closest('.viewer-bar')) return
  e.preventDefault()
  const v=fullPlayer.value
  if(v && volumeWheel.value && !e.ctrlKey){
    v.muted=false
    v.volume=Math.max(0,Math.min(1,v.volume-Math.sign(e.deltaY)*.05))
    videoControls.value?.wake()
    return
  }
  // Mouse wheels commonly report pixel deltas too; plain wheel must zoom as requested.
  setMediaZoom(zoom.value * wheelZoomFactor(e), e.clientX, e.clientY)
}
/** 拖拽平移（放大后看局部）。
 *  ⚠️ 拖完松手的 click 会命中 mask/img 的关闭逻辑——用户报「按住图片滑动松鼠标把灯箱关了」。
 *    记录本次是否真拖过（位移>3px），拖过则吞掉紧随的那一次 click。 */
let justDragged = false
function startPan(e: MouseEvent) {
  if (e.button !== 0 || propertiesOpen.value) return
  if (viewer.value?.kind === 'video' && zoom.value<=1 && fit.value==='contain') return
  e.preventDefault()
  stopPan?.()
  const sx = e.clientX, sy = e.clientY
  const ox = pan.value.x, oy = pan.value.y
  let moved = false
  const move = (ev: MouseEvent) => {
    const dx = ev.clientX - sx, dy = ev.clientY - sy
    if (!moved && Math.hypot(dx, dy) > 3) { moved = true; justDragged = true }
    pan.value = { x: ox + dx, y: oy + dy }
  }
  const up = () => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
    window.removeEventListener('blur', up)
    stopPan = undefined
    // 稍后清标记：click 在 mouseup 之后同步派发，下一个宏任务再复位才吞得到
    setTimeout(() => { justDragged = false }, 0)
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
  window.addEventListener('blur', up)
  stopPan = up
}
/** 灯箱关闭点击的统一守卫：刚拖过图则吞掉这次 click */
function closeViewerGuarded() {
  if (justDragged) return
  closeViewer()
}
const articlePreviews = computed(() => {
  const previews = new Map<Element, string>()
  for (const el of list.value) {
    if (el.type !== 'post' || !el.attrs.content || Number(el.attrs.contentType) === 1) continue
    previews.set(el, DOMPurify.sanitize(renderMarkdown(String(el.attrs.content).slice(0, 6000)), {
      ALLOWED_TAGS: ['p', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'em', 's', 'hr', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'a'],
      ALLOWED_ATTR: [],
    }))
  }
  return previews
})
const openDetachedArticle = inject<((post: any) => void) | null>('openDetachedArticle', null)
function openPost(el: Element) {
  const id = Number(el.attrs.id)
  if (!Number.isSafeInteger(id) || id <= 0 || (!ctx.community?.openSharedPost && !openDetachedArticle)) {
    ctx.ui?.toast('这条文章消息缺少可用的文章地址', 'warn')
    return
  }
  if (openDetachedArticle) openDetachedArticle({ ...el.attrs, id })
  else void ctx.community.openSharedPost({ ...el.attrs, id })
}
watch(() => !!(viewer.value || editingImage.value || cardAsk.value),
  active => emit('keep-mounted', active))

/** 消息按钮：1=链接，2=复制，3=回调；旧插件生成的无类型按钮仍按回调处理。 */
async function onMsgButton(el: Element, event: MouseEvent) {
  const m = props.msg, button = event.currentTarget as HTMLButtonElement
  if (!m || ctx.chat?.state?.selecting) return
  event.stopPropagation()
  if (button.getAttribute('aria-busy') === 'true') return
  button.setAttribute('aria-busy', 'true')
  try {
    const type = el.attrs.actionType
    if (type === 1) {
      if (!el.attrs.url) throw new Error('按钮没有可打开的链接')
      await followLink(el.attrs.url)
      return
    }
    if (type === 2) {
      if (!navigator.clipboard?.writeText) throw new Error('当前环境不支持复制')
      await navigator.clipboard.writeText(String(el.attrs.value ?? ''))
      ctx.ui?.toast?.('已复制', 'success')
      return
    }
    if (type !== 3 && type !== null && type !== undefined) throw new Error('不支持的按钮类型')
    const current = ctx.chat?.state?.current
    const chatId = m.chatId || current?.id
    const chatType = m.chatType || current?.type
    const senderId = m.senderId || (Number(chatType) === 3 && !m.right ? chatId : '')
    if (!m.id || !chatId || !chatType || !senderId) throw new Error('消息缺少发送者或会话信息')
    const value = type === null || type === undefined ? (el.attrs.value || el.attrs.text || '') : (el.attrs.value ?? '')
    await ctx.api.buttonReport({
      chatId, chatType, msgId: m.id, senderId: String(senderId), value: String(value),
    })
    ctx.ui?.toast?.('服务器已收到点击，等待机器人处理', 'info')
  } catch (e: any) { ctx.ui?.toast?.('按钮操作失败：' + (e?.message || '未知错误'), 'error') }
  finally { button.removeAttribute('aria-busy') }
}

function transferLabel(el:any){
  const p=mediaDownloadProgress(el)
  if(!p)return formatFileSize(el.attrs.size||0)
  if(p.choosing)return '选择保存位置…'
  const total=Number(p.total||el.attrs.size)
  return formatFileSize(p.received||0)+(total>0?' / '+formatFileSize(total):' · 下载中')
}
function percent(el:any){
  const p=mediaDownloadProgress(el)
  const total=Number(p?.total || el.attrs.size)
  return p && total>0 ? Math.max(0,Math.min(100,100*(p.received||0)/total))+'%' : '0%'
}
function downloadAction(el:any){
  return mediaDownloadProgress(el) ? '取消下载' : isSaved(el) ? '打开已保存的文件' : el.type==='video' ? '下载视频' : '下载文件'
}
async function saveFile(el: Element) {
  if(tg.value && mediaDownloadProgress(el)){cancelDownload(el);return}
  if(tg.value && isSaved(el)){await openSaved(el).catch(e=>ctx.ui.toast(e.message,'warn'));return}
  try { if (await downloadMedia(el, ctx.api?.token)) ctx.ui?.toast('下载完成', 'success') }
  catch (error: any) { if(error.name==='AbortError')return; ctx.ui?.toast('下载失败：' + error.message, 'error') }
}

const richElements = computed(() => list.value.filter(el => ['markdown', 'html', 'a2ui'].includes(el.type)))
function fix() { if (richElements.value.length) postProcess(body.value) }
onMounted(fix)
watch(richElements, fix, { flush: 'post' })
</script>

<template>
  <!-- 插件注册的自定义渲染器优先 -->
  <component v-if="custom" :is="custom.render"
             @click.capture="onHtmlClick" @auxclick.capture="onHtmlClick" @contextmenu="onLinkContextMenu"
             :msg="msg" :elements="elements" :quote="quote"
             v-bind="custom.props || {}" />

  <div v-else ref="body" class="els" @click.capture="onHtmlClick" @auxclick.capture="onHtmlClick" @contextmenu="onLinkContextMenu" @keydown="onHtmlKey">
    <!-- 引用块：点一下回到被引用的消息 -->
    <div v-if="quote" class="quote" :class="{ clickable: !!quote.id }" title="点击回到被引用的消息"
         @click.stop="quote.id && emit('quote-jump', quote.id)">
      <span class="q-bar"></span>
      <span class="q-name">{{ quote.sender }}</span>
      <img v-if="quote.image" class="q-thumb" v-resource-media="{ src: resUrl(quote.image), animated: true, width: 48, height: 48 }" alt="引用图片" />
      <span class="q-text">{{ quote.preview }}</span>
    </div>

    <template v-for="(el, i) in list" :key="i">
      <!-- 文本 / 换行 / 样式 -->
      <span v-if="el.type === 'text'" class="message-text" v-html="linkify(el.attrs.content)"></span>
      <br v-else-if="el.type === 'br'" />
      <b v-else-if="el.type === 'b'"><MessageElements :elements="el.children" /></b>
      <i v-else-if="el.type === 'i'"><MessageElements :elements="el.children" /></i>
      <code v-else-if="el.type === 'code'">{{ el.attrs.content }}</code>
      <pre v-else-if="el.type === 'pre'" class="pre">{{ el.attrs.content }}</pre>

      <!-- 提及 / 链接 -->
      <span v-else-if="el.type === 'at'" class="at">@{{ el.attrs.name || el.attrs.id }}</span>
      <a v-else-if="el.type === 'a'" :href="el.attrs.href" target="_blank" rel="noreferrer">
        <MessageElements :elements="el.children" />
      </a>

      <!-- 富文本 -->
      <button v-else-if="el.type === 'share-card'" type="button" class="message-share-card" @click="onShareCardClick($event, el.attrs as ShareCard)">
        <span class="share-card-avatar" aria-hidden="true">
          <Icon :name="el.attrs.kind === 'community' ? 'layers' : 'chat'" :size="20" />
          <img v-if="el.attrs.avatar && !failedImages.has(el.attrs.avatar)" v-resource-media="{ src: resUrl(el.attrs.avatar), width: 36, height: 36 }" alt="" @error="imageFailed(el.attrs.avatar, $event)" />
        </span>
        <span class="share-card-copy">
          <strong>{{ el.attrs.title }}</strong>
          <span>{{ el.attrs.kind === 'community' ? '邀请加入该板块' : '邀请加入该群聊' }}</span><span v-if="tg" class="tg-view">{{el.attrs.kind==='community'?'查看板块':'查看群组'}}</span>
        </span>
      </button>
      <div v-else-if="el.type === 'markdown'" v-highlight-fences="String(el.attrs.content || '')" class="rich" v-html="mdHtml(el)"></div>
      <div v-else-if="el.type === 'html'" class="rich html-message" v-html="htmlHtml(el)"></div>

      <!-- 媒体 -->
      <!-- Shared viewport observation loads nearby media explicitly and releases offscreen decoders. -->
      <template v-else-if="el.type === 'img'">
        <img v-if="!failedImages.has(el.attrs.src)" class="media" :data-copy-image="resUrl(el.attrs.src)" v-resource-media="{ src: resUrl(el.attrs.src), animated: /(?:\.gif|\.webp)(?:[?#]|$)|^data:image\/(?:gif|webp)/i.test(el.attrs.src || ''), width: Number(el.attrs.width), height: Number(el.attrs.height) }" decoding="async"
             :style="ratioOf(el)" alt="[图片]" @click="openRaw(el.attrs.src)" @error="imageFailed(el.attrs.src, $event)" />
        <button v-else class="media-retry ghost" :disabled="retryingImages.has(el.attrs.src)" @click.stop="retryImage(el.attrs.src)"><Icon name="image" :size="22" /><span>{{ retryingImages.has(el.attrs.src) ? '正在重试…' : '图片加载失败 · 点击重试' }}</span></button>
      </template>
      <img v-else-if="el.type === 'sticker'" class="sticker" :data-copy-image="resUrl(el.attrs.src)" v-resource-media="{ src: resUrl(el.attrs.src), animated: true, width: 96, height: 96 }" decoding="async" alt="[表情]"
           title="点击查看所属合集 · Ctrl + 左键查看图片" style="cursor:pointer" @click.stop="openStickerPack(el, $event)" />
      <div v-else-if="el.type === 'video'" class="video-wrap">
        <ChatVideo :duration="Number(el.attrs.time)" :src="mediaUrl(el.attrs.src, 'video')" :poster="el.attrs.poster ? resUrl(el.attrs.poster) : undefined"
          :width="Number(el.attrs.width)" :height="Number(el.attrs.height)"
          @expand="time => openVideoFull(el, time)" />
        <div class="video-actions">

          <button type="button" class="ghost tiny" :aria-label="tg?downloadAction(el):undefined" :title="tg?downloadAction(el):undefined" :disabled="!tg && !!mediaDownloadProgress(el)" @click.stop="saveFile(el)">
            <template v-if="tg"><Icon :name="mediaDownloadProgress(el)?'close':isSaved(el)?'page':'download'" :size="16"/>{{ mediaDownloadProgress(el)?transferLabel(el):isSaved(el)?'打开':'下载' }}</template>
            <template v-else><Icon name="download" :size="14" /> {{ downloadLabel(mediaDownloadProgress(el), '下载视频') }}</template>
          </button>
        </div>
      </div>
      <template v-else-if="el.type === 'audio'">
        <audio v-resource-media="{ src: mediaUrl(el.attrs.src, 'audio') }" controls preload="none" @play="routeChatMedia" />
        <VoiceTranscript v-if="msg" :msg="msg" :src="el.attrs.src"/>
      </template>

      <!-- 文件（链接 + 保存按钮同属一个条件分支：⚠️ 必须用 template 包裹，
           中间插 v-if 会截断 v-else-if 链，导致每条消息多渲染一个兜底 pre） -->
      <div v-else-if="el.type === 'file'" class="file-attachment" :aria-busy="!!mediaDownloadProgress(el)">
        <button type="button" class="file" :title="tg?downloadAction(el):undefined" :aria-label="tg?downloadAction(el)+' '+(el.attrs.name||'文件'):undefined" :disabled="!tg && !!mediaDownloadProgress(el)" @click.stop="saveFile(el)">
          <span v-if="tg" class="tg-circle" :style="{'--progress':percent(el)}"><span class="tg-disc" :class="{busy:mediaDownloadProgress(el) && (!Number(mediaDownloadProgress(el)?.total||el.attrs.size)||mediaDownloadProgress(el)?.choosing)}">
            <Transition name="tg-swap"><Icon :key="downloadAction(el)" :name="mediaDownloadProgress(el)?'close':isSaved(el)?'page':'download'" :size="22"/></Transition>
          </span></span>
          <span v-else class="fico"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3v5h5M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/></svg></span>
          <span class="fmeta">
            <b :title="el.attrs.name">{{ el.attrs.name || '文件' }}</b>
            <small v-if="tg">{{transferLabel(el)}}</small>
            <small v-else-if="Number(el.attrs.size) > 0">{{ formatFileSize(el.attrs.size) }}</small>
          </span>
        </button>
        <button v-if="!tg" type="button" class="file-save" title="下载文件" :disabled="!!mediaDownloadProgress(el)" @click.stop="saveFile(el)">
          <Icon name="download" :size="14" /> {{ downloadLabel(mediaDownloadProgress(el), '下载') }}
        </button>
      </div>

      <!-- 云湖扩展 -->
      <div v-else-if="el.type === 'button-row'" class="msg-btn-row">
        <button v-for="(button, j) in el.children" :key="j" type="button" class="msg-btn" @click="onMsgButton(button, $event)">{{ button.attrs.text }}</button>
      </div>
      <button v-else-if="el.type === 'button'" type="button" class="msg-btn"
              @click="onMsgButton(el, $event)">{{ el.attrs.text || el.attrs.content || '按钮' }}</button>
      <span v-else-if="el.type === 'tip'" class="tip">{{ el.attrs.content }}</span>
      <span v-else-if="el.type === 'call'" class="tip"><Icon name="phone" :size="14" class="inline-icon" aria-hidden="true" /> {{ el.attrs.content || '语音通话' }}</span>
      <article v-else-if="el.type === 'post'" class="post-message">
        <strong class="post-message-title">{{ el.attrs.title || '文章' }}</strong>
        <div v-if="articlePreviews.get(el)" class="post-message-preview" v-html="articlePreviews.get(el)"></div>
        <div v-else class="post-message-preview post-message-plain">{{ el.attrs.content || '打开文章查看正文' }}</div>
        <button type="button" class="post-message-open" :aria-label="'查看详情：' + (el.attrs.title || '文章')" @click.stop="openPost(el)">
          查看详情 <Icon name="chevronRight" :size="16" />
        </button>
      </article>

      <!-- A2UI：组件流 / HTML / markdown 文本 -->
      <template v-else-if="el.type === 'a2ui'">
        <div v-if="a2uiCards.get(el)?.surfaces.length" class="a2ui">
          <div v-for="surface in a2uiCards.get(el)?.surfaces" :key="surface.id" class="a2ui-surface">
            <A2uiNode v-if="surface.root" :id="surface.root" :surface="surface" @action="forwardA2uiAction" @link="openA2uiLink" />
          </div>
        </div>
        <div v-if="a2uiCards.get(el)?.html" class="rich html-message" v-html="a2uiCards.get(el)?.html"></div>
        <div v-if="a2uiCards.get(el)?.text" v-highlight-fences="a2uiCards.get(el)?.text"
             class="rich" v-html="renderMarkdown(a2uiCards.get(el)?.text || '')"></div>
      </template>

      <div v-else-if="el.type === 'form'" class="form">
        <template v-if="formFields(el)">
          <label v-for="(f, j) in formFields(el)" :key="j" class="ffield">
            <span class="flabel">{{ f.title || f.propsValue?.label || f.id }}</span>
            <input v-if="f.type === 'input'" :placeholder="f.propsValue?.placeholder || ''" disabled />
            <textarea v-else-if="f.type === 'textarea'" :placeholder="f.propsValue?.placeholder || ''" disabled></textarea>
            <select v-else-if="f.type === 'select' || f.type === 'radio'" disabled>
              <option v-for="(o, k) in String(f.propsValue?.options || '').split('#')" :key="k">{{ o }}</option>
            </select>
            <span v-else class="flabel">{{ f.propsValue?.defaultValue || f.type }}</span>
          </label>
        </template>
        <dl v-else-if="submittedFormValues(el).length" class="form-summary">
          <div v-for="(field, j) in submittedFormValues(el)" :key="j"><dt>{{ field.label }}</dt><dd>{{ field.value }}</dd></div>
        </dl>
        <pre v-else class="pre">{{ el.attrs.data }}</pre>
      </div>

      <pre v-else class="pre">{{ el.attrs.content || ('[未支持的元素 ' + el.type + ']') }}</pre>
    </template>
  </div>

  <!-- 图片/视频灯箱：点空白收起；图片滚轮缩放+拖拽平移；视频可应用内全屏 -->
  <Teleport to="body">
    <div v-if="viewer" v-ui-editable="{id:'MediaViewer',label:'媒体预览'}" class="viewer-mask" :class="{ 'video-mini':mini, 'video-full': videoFull, 'video-mode': viewer.kind==='video' }" @click.self="closeViewerGuarded" @wheel="onWheel">
      <img v-if="viewer.kind === 'image'" :src="viewer.url" alt=""
           :style="{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }"
           class="viewer-img" draggable="false" @dragstart.prevent
           @mousedown.prevent="startPan" @dblclick="zoom = zoom > 1 ? 1 : 2" />
      <div v-else class="video-stage" @click.self="closeViewerGuarded">
        <video v-ui-editable="{id:'VideoPlayer',label:'视频画面'}" ref="fullPlayer" @click="activateVideo" @waiting="videoState='loading'" @canplay="videoState='ready'" @playing="videoState='ready'" @error="videoState='failed'" :src="viewer.url" controlslist="nofullscreen" playsinline autoplay @play="routeChatMedia" @loadedmetadata="restoreVideoTime" :style="{ objectFit:fit as any,transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }" @mousedown="startPan"></video>
        <span class="video-loading" v-if="videoState==='loading'">正在加载视频…</span>
        <button v-if="videoState==='failed'" class="retry-video" @click="retryVideo">视频加载失败 · 重试</button>
      </div>
      <VideoControls v-if="viewer.kind==='video'" ref="videoControls" :key="viewer.url" :player="fullPlayer"
        :name="videoItem?.attrs.name || videoItem?.attrs.fileName || '聊天视频'" :zoom="zoom" :full="videoFull" :mini="mini"
        v-model:fit="fit" v-model:volume-wheel="volumeWheel" @mini="mini=!mini" @full="toggleVideoFull" @close="closeViewer"
        @save="videoItem && saveFile(videoItem)" @zoom="setMediaZoom" @reset="zoom=1;pan={x:0,y:0}"/>
      <div v-else class="viewer-bar">
        <template v-if="viewer">
          <button class="viewer-ctl" title="缩小" @click="setMediaZoom(zoom / 1.25)">−</button>
          <span class="viewer-zoom">{{ Math.round(zoom * 100) }}%</span>
          <button class="viewer-ctl" title="放大" @click="setMediaZoom(zoom * 1.25)">＋</button>
          <button class="viewer-ctl" title="还原" @click="zoom = 1; pan = { x: 0, y: 0 }">1:1</button>
          <button v-if="viewer.kind === 'image'" class="viewer-ctl" title="图片属性（EXIF）" aria-label="图片属性" @click="openProperties"><Icon name="info" :size="17" /></button>
          <button v-if="viewer.kind === 'image'" class="viewer-ctl" :disabled="editLoading" aria-label="编辑图片" :title="editLoading ? '加载中…' : '编辑图片'" @click="editImage"><Icon name="pencil" :size="15" /></button>
        </template>
        <span class="grow"></span>
        <button class="viewer-ctl" title="关闭" @click="closeViewer">×</button>
      </div>
    </div>
    <ImageProperties v-if="propertiesOpen && viewer?.kind === 'image'" :file="viewerFile || undefined" :url="viewer.url" @close="propertiesOpen = false" />
    <ImageEditor v-if="editingImage" :file="editingImage" :saving="savingEdited" confirm-label="保存副本" allow-send @use="stageCleanedImage" @done="saveEdited" @close="editingImage = null" />
  </Teleport>
  <GroupCardDialog v-if="cardAsk" :target="cardAsk" @close="cardAsk = null" />
</template>

<style scoped>
/* Rich content uses normal HTML flow even inside a pre-wrapped text bubble. */
.message-text { white-space:break-spaces; }
.form-summary { margin:0; }
.form-summary > div { display:flex; flex-wrap:wrap; gap:4px 10px; }
.form-summary dt { color:var(--fg2); }
.form-summary dd { margin:0; overflow-wrap:anywhere; }
.html-message { min-inline-size:0; max-inline-size:100%; overflow-wrap:anywhere; word-break:normal; white-space:normal; line-height:1.62; }
.html-message :deep(*) { box-sizing:border-box; }
.html-message :deep(:is(div,section,article,p,figure,blockquote,details,pre)) { max-inline-size:100%; }
.html-message :deep(:is(p,ul,ol,dl,figure,blockquote,pre,.html-table-scroll)) { margin:0 0 .65em; }
.html-message :deep(:last-child) { margin-block-end:0; }
.html-message :deep(:is(h1,h2,h3,h4,h5,h6)) { margin:.7em 0 .3em; line-height:1.28; font-weight:650; }
.html-message :deep(:is(h1,h2,h3,h4,h5,h6):first-child) { margin-block-start:0; }
.html-message :deep(h1) { font-size:1.35em; }
.html-message :deep(h2) { font-size:1.2em; }
.html-message :deep(h3) { font-size:1.1em; }
.html-message :deep(:is(ul,ol)) { padding-inline-start:1.5em; }
.html-message :deep(li + li) { margin-top:.2em; }
.html-message :deep(blockquote) { border-inline-start:2px solid var(--acc); border-radius:4px; background:var(--card2); padding:.45em .7em; }
.html-message :deep(.html-table-scroll) { max-inline-size:100%; overflow-x:auto; border:1px solid var(--line); border-radius:9px; }
.html-message :deep(table) { width:max-content; min-inline-size:100%; margin:0; border-collapse:collapse; font-size:.93em; }
.html-message :deep(:is(th,td)) { border:1px solid var(--line); padding:.4em .65em; vertical-align:top; max-inline-size:22em; }
.html-message :deep(th) { background:var(--card2); text-align:start; }
.html-message :deep(pre) { overflow:auto; border:1px solid var(--line); border-radius:9px; background:var(--card2); padding:.6em .8em; white-space:pre; }
.html-message :deep(pre code) { background:none; padding:0; white-space:inherit; }
.html-message :deep(:is(img,video,svg,canvas)) { max-inline-size:100%; object-fit:contain; }
.html-message :deep(img) { height:auto; }
.html-message :deep(hr) { border:0; border-top:1px solid var(--line); margin:.7em 0; }
.html-message :deep(a[href]) { text-decoration:underline; text-underline-offset:.15em; }
.rich :deep(:is(button,[data-a2ui-action])) {
  display:inline-flex; align-items:center; justify-content:center; gap:7px; min-height:30px;
  margin:3px 4px 3px 0; padding:3px 11px; border:1px solid var(--line); border-radius:8px;
  background:var(--acc-soft); color:var(--link,var(--fg)); font:inherit; font-weight:600;
  text-decoration:none; cursor:pointer; touch-action:manipulation;
  transition:background-color 120ms, transform 120ms cubic-bezier(.23,1,.32,1);
}
.rich :deep([data-a2ui-action]:active) { transform:scale(.97); }
.rich :deep([data-a2ui-action]:focus-visible) { outline:2px solid var(--acc); outline-offset:-2px; }
.msg-btn[aria-busy="true"] { cursor:progress; opacity:.72; }
.rich :deep([data-a2ui-action][aria-busy="true"]) { cursor:progress; }
.rich :deep([data-a2ui-action][aria-busy="true"]::after) {
  content:""; width:10px; height:10px; border:2px solid currentColor; border-right-color:transparent;
  border-radius:50%; animation:rich-action-pending 750ms linear infinite;
}
@keyframes rich-action-pending { to { transform:rotate(1turn); } }
@media (prefers-reduced-motion:reduce) {
  .rich :deep([data-a2ui-action]) { transition:none; }
  .rich :deep([data-a2ui-action][aria-busy="true"]::after) { animation:none; }
}
/* Inline HTML stays within its message even when it uses fixed positioning. */
.els > .rich { contain: paint; }
.els { display: block; }
.els > * { vertical-align: bottom; }
.message-share-card {
  display: flex; align-items: center; gap: 10px; width: 100%; min-height: 68px;
  padding: 11px 14px; border: 1px solid var(--line); border-radius: 10px;
  background: var(--card); color: var(--fg); text-align: left; cursor: pointer;
  transition: border-color .14s cubic-bezier(.16, 1, .3, 1), background-color .14s;
}
.message-share-card:hover { border-color: var(--acc); background: var(--card2); }
.message-share-card:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
.share-card-avatar {
  position: relative; display: grid; place-items: center; flex: 0 0 36px; height: 36px;
  overflow: hidden; border-radius: 8px; background: var(--card2); color: var(--acc);
}
.share-card-avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.share-card-copy { display: grid; gap: 2px; min-width: 0; }
.share-card-copy > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.share-card-copy strong { font-size: 14px; font-weight: 600; }
.share-card-copy span { color: var(--fg2); font-size: 12px; }
@media (prefers-reduced-motion: reduce) { .message-share-card { transition: none; } }
.msg-btn-row { display:flex; flex-wrap:wrap; gap:5px; margin-top:8px; }
.msg-btn-row + .msg-btn-row { margin-top:5px; }
.msg-btn { flex:1 1 36px; min-width:36px; min-height:32px; max-width:100%; padding:5px 10px; border:1px solid var(--line); border-radius:8px; background:var(--card); color:var(--fg); font-size:12px; font-weight:550; white-space:normal; overflow-wrap:anywhere; touch-action:manipulation; transition:background-color 140ms,border-color 140ms,transform 120ms; }
.msg-btn:not([aria-busy=true]):hover { background:var(--card2); border-color:var(--acc); }
.msg-btn:not([aria-busy=true]):active { transform:scale(.98); }
.msg-btn:focus-visible { outline:2px solid var(--acc); outline-offset:-2px; }
@media (prefers-reduced-motion:reduce) { .msg-btn { transition:none; } }

.quote {
  display: flex; align-items: baseline; gap: 6px; margin-bottom: 6px;
  padding: 5px 9px; border-radius: 8px; font-size: 12px;
  background: var(--card2); color: var(--fg); border: 1px solid var(--line);
  max-width: 100%; box-sizing: border-box;
  transition: border-color 140ms ease, background-color 140ms ease;
}
.q-bar { width: 2px; align-self: stretch; border-radius: 1px; background: var(--acc); flex: 0 0 2px; opacity: .85; }
.q-name { color: var(--link, var(--fg)); font-weight: 600; flex: 0 1 auto; min-width: 0; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.q-text { color: var(--fg); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.quote.clickable { cursor: pointer; }
.q-thumb { width: 32px; height: 32px; object-fit: cover; border-radius: 5px; flex-shrink: 0; }
.quote.clickable:hover { background: var(--card); border-color: var(--acc); }

.at { color: var(--acc); background: var(--acc-soft); border-radius: 5px; padding: 0 4px; font-weight: 500; }
.rich { color: var(--fg); }
.rich :deep(a) { color: var(--link, var(--acc)); text-decoration: underline; text-underline-offset: 2px; }
.rich :deep(code) { background: color-mix(in srgb, var(--fg) 8%, transparent); padding: 1px 5px; border-radius: 5px; font-size: 12px; }
.rich :deep(pre) { background: var(--card2); border: 1px solid var(--line); padding: 9px 11px; border-radius: 8px; overflow-x: auto; }
.rich :deep(pre code) { background: transparent; padding: 0; }
.rich :deep(img) { max-width: 100%; border-radius: 8px; }
.rich :deep(blockquote) { padding-left: 9px; border-left: 2px solid var(--line2); color: var(--fg2); }
.media { max-width: min(320px, 100%); max-height: 460px; border-radius: 9px; display: block; object-fit: contain; cursor: zoom-in; background: var(--card2); }
.media-retry { display: flex; align-items: center; gap: 10px; min-height: 72px; max-width: 100%; padding: 14px; white-space: normal; text-align: left; border: 1px solid var(--line); border-radius: 10px; }
/* 两个 HTML 尺寸属性不能各自被 max-width/max-height 截断成固定黑框。 */
/* A percentage in width makes shrink-to-fit use the original image width. */
img.media { max-width:100%; width: min(320px, var(--media-natural-width, 320px), var(--media-fit-width, 320px)); height: auto; max-height: none; }
/* 文件气泡旁的保存按钮 */
.file-save {
  align-self: flex-end; margin: 0 10px 9px; padding: 4px 10px; border-radius: 8px;
  border: 1px solid var(--line); background: var(--card2); color: var(--fg);
  font-size: 12px; display: inline-flex; align-items: center; gap: 4px; cursor: pointer;
}
.file-save:hover { color: var(--fg); background: var(--card2); border-color: var(--fg2); }
/* markdown 消息行距收紧（用户反馈隔行空太大）：
   段落只留下边距、不留上边距，避免相邻段 margin 叠加成双倍空隙 */
.rich { line-height: 1.5; }
.rich :deep(p) { margin: 0 0 2px; }
.rich :deep(p:last-child) { margin-bottom: 0; }
.rich :deep(h1), .rich :deep(h2), .rich :deep(h3) { margin: 4px 0 2px; }
.rich :deep(ul), .rich :deep(ol) { margin: 2px 0; padding-left: 20px; }
.rich :deep(li) { margin: 0; }
.rich :deep(pre) { margin: 4px 0; overflow-x: auto; }
.rich :deep(.chat-code-token) { color: var(--code-dark); }
:global([data-theme="light"]) .rich :deep(.chat-code-token) { color: var(--code-light); }
.rich :deep(blockquote) { margin: 2px 0; }
/* 灯箱（Teleport 到 body，scoped 样式需 :deep 或直接写全局类） */
.viewer-mask {
  position: fixed; inset: 0; z-index: 92; background: rgba(0, 0, 0, .82);
  display: grid; place-items: center; cursor: zoom-out; backdrop-filter: blur(3px);
  overflow: hidden;
}
.viewer-img { cursor: grab; user-select:none; -webkit-user-drag:none; }.viewer-img:active { cursor:grabbing; }
.viewer-mask img, .viewer-mask video {
  max-width: 92vw; max-height: 86vh; border-radius: 8px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, .6);
}
.viewer-bar {
  position: absolute; bottom: 18px; left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; gap: 10px; padding: 6px 12px;
  background: rgba(20, 20, 24, .8); border: 1px solid rgba(255, 255, 255, .12);
  border-radius: 999px; backdrop-filter: blur(8px);
}
.viewer-bar .grow { flex: 1; }
.viewer-ctl {
  min-width: 30px; height: 30px; padding: 0 8px; border-radius: 50%; border: none;
  background: rgba(255, 255, 255, .12); color: #fff; font-size: 15px; line-height: 1;
  display: inline-grid; place-items: center; cursor: pointer;
}
.viewer-ctl:hover { background: rgba(255, 255, 255, .24); }
.viewer-zoom { color: rgba(255, 255, 255, .8); font-size: 12px; min-width: 42px; text-align: center; }
/* The controls occupy their own row so neither set covers the video timeline. */
.viewer-mask video { width:min(760px, 92vw); object-fit:contain; background:#000; }
.viewer-mask.video-mode { display:flex;flex-direction:column;cursor:auto; }
.video-stage{flex:1;min-height:0;width:100%;overflow:hidden;display:grid;grid-template: minmax(0,1fr) / minmax(0,1fr);place-items:center;position:relative}
.video-stage video{max-height:100%;min-height:0;grid-area:1/1;cursor:default}
.viewer-mask.video-full {background:#07080b}
.viewer-mask.video-full video {width:100%;height:100%;max-width:none;max-height:100%;border-radius:0}
.viewer-mask.video-mode { backdrop-filter:none; background:#080a0e; }
.viewer-mask.video-mode video { box-shadow:none;height:100%; }
.viewer-mask.video-mini { inset:auto 16px 16px auto; width:min(580px,94vw); height:min(360px,85vh); border-radius:12px; box-shadow:0 6px 26px #0006; }
.video-loading,.retry-video{position:absolute;background:#14171cdd;color:white;border-radius:18px;padding:9px 16px;border:0;transition:background .18s,transform .18s}
.video-loading{pointer-events:none}
.retry-video:hover{background:#364459;cursor:pointer}
@media(prefers-reduced-motion:no-preference){.video-stage{animation:viewer-open .18s ease-out} @keyframes viewer-open{from{opacity:0;transform:scale(.98)}}}
.viewer-mask video::-webkit-media-controls-fullscreen-button { display:none; }
.sticker { max-width: 96px; max-height: 96px; display: block; object-fit: contain; }
.video-wrap { display:flex; flex-direction:column; gap:5px; width:fit-content; max-width:100%; min-width:0; }
.video-actions { display:flex; flex-wrap:wrap; width:100%; contain:inline-size; align-items:center; gap:8px; }
.video-actions button { margin-left:auto; }
.vtime { font-size: 11px; color: var(--fg2); }
.pre { font-size: 12px; white-space: pre-wrap; margin: 0; }
.file-attachment { display: flex; flex-direction: column; width: min(328px, 100%); min-width: min(220px, 100%); border: 1px solid var(--line); border-radius: 10px; background: var(--card); color: var(--fg); overflow: hidden; transition: border-color 140ms ease; }
.file-attachment:hover { border-color: var(--line2); }
.file { display: flex; width: 100%; min-width: 0; gap: 11px; padding: 12px 12px 9px; align-items: center; text-decoration: none; text-align: left; background: transparent; color: var(--fg); border-radius: 0; transition: background-color 140ms ease; }
.file:hover { background: var(--card2); }
.file:disabled, .file-save:disabled { opacity: 1; cursor: progress; }
.fico { width: 36px; height: 40px; display: grid; place-items: center; border-radius: 7px; background: var(--card2); border: 1px solid var(--line); color: var(--fg); flex: 0 0 auto; }
.fmeta { display: flex; flex-direction: column; min-width: 0; gap: 3px; }
.fmeta b { font-size: 13px; font-weight: 550; line-height: 1.45; overflow-wrap: anywhere; }
.fmeta small { color: var(--fg2); font-variant-numeric: tabular-nums; }
.post-message { position:relative; box-sizing:border-box; width:100%; padding:10px 12px 0;
  border:1px solid var(--line); border-radius:10px; background:var(--card); color:var(--fg); text-align:left; overflow:hidden; transition: border-color 140ms ease; }
.post-message-title { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; height:2.9em; overflow:hidden; font-size:15px; line-height:1.45; overflow-wrap:anywhere; }
.post-message-preview { height:104px; overflow:hidden; overflow-wrap:anywhere; margin-top:4px; color:var(--fg); font-size:13px; line-height:1.6; mask-image:linear-gradient(#000 85%, transparent); }
.post-message-preview :deep(p),.post-message-preview :deep(ul),.post-message-preview :deep(ol) { margin:0 0 7px; }
.post-message-preview :deep(h1),.post-message-preview :deep(h2),.post-message-preview :deep(h3),.post-message-preview :deep(h4),
.post-message-preview :deep(h5),.post-message-preview :deep(h6) { margin:0 0 9px; font-size:14px; color:var(--fg); }
.post-message-preview :deep(a) { color:inherit; text-decoration:underline; }
.post-message-preview :deep(pre) { margin:0; white-space:pre-wrap; overflow-wrap:anywhere; }
.post-message-preview :deep(hr) { margin:10px 0; border:0; border-top:1px solid var(--line); }
.post-message-plain { white-space:pre-wrap; }
.post-message-open { display:flex; align-items:center; justify-content:space-between; width:100%; min-height:34px; text-align:left;
  color:var(--link,var(--acc)); background:transparent; border:0; padding:0; font:inherit; font-size:12px; cursor:pointer; }
.post-message-open::after { position:absolute; inset:0; content:''; }
.post-message:has(.post-message-open:hover) { border-color:var(--link,var(--acc)); }
.form { display: flex; flex-direction: column; gap: 8px; min-width: 200px; }
.ffield { display: flex; flex-direction: column; gap: 3px; }
.flabel { font-size: 12px; color: var(--fg2); }
.a2ui { display: flex; flex-direction: column; gap: 8px; min-width: 200px; }
.a2ui-surface { display: flex; flex-direction: column; gap: 6px; }
.tip { opacity: .85; }

</style>
