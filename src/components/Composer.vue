<script setup lang="ts">
import { vLive } from '../core/editor/live'
import { codeEdit } from '../core/editor/core'

import { onWindowInterruption } from '../core/window-interruption'
import UiNode from '../ui-system/UiNode.vue'
import { uiEditable as vUiEditable } from '../ui-system/runtime'
import { routeChatMedia } from '../core/media-devices'
import ThemedSelect from './ThemedSelect.vue'
import { newMsgId } from '../plugins/api'
import { decodedImageUrl, imageMetadata, mediaMetadata } from '../core/media'
import { inject, ref, nextTick, computed, onMounted, onUnmounted, toRefs, defineAsyncComponent, watch } from 'vue'
import QuoteBar from './QuoteBar.vue'
import EditorToolbar from './EditorToolbar.vue'
import { markdownAction, markdownEnter, indentCode, createTextHistory, escapeHtml, type EditAction } from '../core/editor/core'
import { codePair, fencedCodeLanguage, markdownCompletionRange, useMarkdownCompletion } from '../core/editor/completion'
import { useMarkdownCompletionSetting } from '../core/editor/completion-settings'
import MarkdownCompletion from './MarkdownCompletion.vue'
import AiInstructionDialog from './AiInstructionDialog.vue'
const ImageEditor = defineAsyncComponent(() => import('./ImageEditor.vue'))
const ImageProperties = defineAsyncComponent(() => import('./ImageProperties.vue'))
import { h, ContentType } from '../satori/element'
import Icon from '../console/components/Icon.vue'
import { resUrl } from '../core/res'
import { fallbackAvatar, formatFileSize } from '../core/util'
import { moveComposerMentions, type ComposerMention, type PendingAttachment as Pending } from '../core/composer-drafts'
import { keyOf } from '../plugins/userbot'
import CallToolbarButtons from './CallToolbarButtons.vue'
import CommandPanel from './CommandPanel.vue'
import InstructionForm from './InstructionForm.vue'
import { typedInstruction, type Instruction } from '../core/instructions'
import type { CallKind } from '../core/yunhu-calls'

const props = defineProps<{ detached?: boolean }>()
import {uploadLimit} from "../core/upload-limit"
import {useTg, memberColor} from '../core/tg'
const ctx = inject<any>('ctx')
const tg = useTg(ctx)
const chat = ctx.chat
const inlineComposer = computed(() => ctx.uiSystem?.interactions.value?.composer === 'inline')
const expandedTools = ref(false)
onMounted(() => {
  if (ctx.uiSystem?.interactions.value?.focusOnChat && !ctx.uiSystem.state.editing &&
      !document.querySelector('[aria-modal=true],dialog[open],.dlg-mask,.cf-box') &&
      !document.activeElement?.matches('input,textarea,[contenteditable=true]')) focusInput()
})
const quickreply = ctx.quickreply

const target = chat.state.current
const accountId = ctx.auth?.state.user?.id
const draft = chat.drafts.get(target)
const { text, kind, pending, uploading } = toRefs(draft)
const offUiComposer = ctx.on('ui-system/composer', (data: any) => {
  if (!disposed && String(target.id) === data.chatId && target.type === data.chatType && !uploading.value) { text.value = data.text; kind.value = 1 }
})
onUnmounted(() => offUiComposer?.())
let disposed = false
const isCurrent = () => !disposed && chat.state.current?.id === target.id && chat.state.current?.type === target.type
  && ctx.auth?.state.user?.id === accountId
onUnmounted(() => { disposed = true })
const showCalls = computed(() => !props.detached && ctx.calls?.supported
  && (target.type === 2 || (target.type === 1 && target.id !== String(accountId))))
const enablingCalls = ref(false)
async function startCall(kind: CallKind) {
  const calls = ctx.calls
  if (!isCurrent() || !showCalls.value || enablingCalls.value || calls.state.session) return
  if (!calls.state.enabled) {
    enablingCalls.value = true
    try {
      const enabled = await ctx.ui.confirm('启用通话', '开启后可以发起和接收语音、视频通话。可以在「音频与视频」设置中关闭。', { okText: '启用通话' })
      if (!enabled || !isCurrent()) return
      calls.setEnabled(true)
    } finally { enablingCalls.value = false }
  }
  if (!calls.ready()) { ctx.ui.toast('实时连接暂不可用，请连接后再发起通话。', 'warn'); return }
  await calls.start(target, kind)
}
const aiOpen = ref(false)
const aiInstructionOpen = ref(false)
const aiInstructionError = ref('')
const aiSubmitting = ref(false)
const aiDetached = computed(() => !!ctx.aiPanel?.state.detached)
async function detachAi(position?: { x?: number; y?: number; drag?: boolean }) {
  aiInstructionOpen.value = false
  await ctx.aiPanel?.detach(position)
}
let stopAiDrag: (() => void) | undefined
function startAiDrag(e: PointerEvent) {
  if (e.button !== 0 || !ctx.aiPanel) return
  stopAiDrag?.()
  const el = e.currentTarget as HTMLElement
  el.setPointerCapture(e.pointerId)
  const stop = () => {
    el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', stop); el.removeEventListener('pointercancel', stop); el.removeEventListener('lostpointercapture', stop)
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
    stopAiDrag = undefined
  }
  const move = (p: PointerEvent) => {
    if (p.clientX < 0 || p.clientX > innerWidth || p.clientY < 0 || p.clientY > innerHeight) {
      stop(); void detachAi({ x: p.screenX - 180, y: p.screenY - 24, drag: true })
    }
  }
  stopAiDrag = stop
  el.addEventListener('pointermove', move); el.addEventListener('pointerup', stop); el.addEventListener('pointercancel', stop); el.addEventListener('lostpointercapture', stop)
}
onUnmounted(() => stopAiDrag?.())
const aiKey = keyOf(target)
const aiHasAI = computed(() => ctx.userbot?.usesAIFor(target) !== false)
const aiWorkMode = computed(() => ctx.userbot?.workModeFor(target) || 'conversation')
function switchAiMode(value: string | number) { try { ctx.userbot.setWorkMode(target, value) } catch (e: any) { ctx.ui.toast(e.message, 'warn') } }
const aiBusy = computed(() => !!ctx.userbot?.state.busy[aiKey])
const aiNow = ref(Date.now())
const aiQueued = computed(() => ctx.userbot?.state.queued?.[aiKey])
const aiActive = computed(() => aiBusy.value || !!aiQueued.value)
const aiStatus = computed(() => aiQueued.value && !aiBusy.value
  ? `等待回复 · ${Math.max(0, Math.ceil((aiQueued.value.dueAt - aiNow.value) / 1000))} 秒 · ${aiQueued.value.count} 条消息`
  : ctx.userbot?.state.context[aiKey]?.stage || (aiBusy.value ? '正在准备回复' : ctx.userbot?.statusFor(target)))
const aiElapsed = computed(() => Math.max(0, Math.floor((aiNow.value - (ctx.userbot?.state.started?.[aiKey] || aiNow.value)) / 1000)))
let aiClock: ReturnType<typeof setInterval> | undefined
watch(aiActive, (active) => {
  clearInterval(aiClock); aiNow.value = Date.now()
  if (active) { if (isCurrent()) aiOpen.value = true; aiClock = setInterval(() => { aiNow.value = Date.now() }, 1000) }
}, { immediate: true })
onUnmounted(() => clearInterval(aiClock))
watch(() => ctx.userbot?.state.drafts[aiKey], (value) => { if (value && isCurrent()) aiOpen.value = true })
async function generateAiDraft(manual?: { instruction: string; previousDraft?: string }) {
  if (aiSubmitting.value || aiActive.value || !isCurrent()) return false
  aiSubmitting.value = true; aiInstructionError.value = ''
  try {
    const answer = await ctx.userbot.runManual(target, manual)
    if (isCurrent()) { ctx.userbot.state.drafts[aiKey] = answer; ctx.userbot.state.draftKinds[aiKey] = ctx.userbot.state.replyKinds[aiKey] || 1 }
    return true
  } catch (e: any) {
    if (isCurrent() && e?.name !== 'AbortError') {
      aiInstructionError.value = e.message || '生成失败，请重试'
      ctx.ui?.toast?.('AI 生成失败：' + aiInstructionError.value, 'error', 6000)
    }
    return false
  } finally { aiSubmitting.value = false }
}
async function submitAiInstruction(value: { instruction: string; useDraft: boolean }) {
  const previousDraft = value.useDraft ? ctx.userbot?.state.drafts[aiKey] : undefined
  if (await generateAiDraft({ instruction: value.instruction, previousDraft }) && isCurrent()) aiInstructionOpen.value = false
}
function useAiDraft() {
  const answer = ctx.userbot?.state.drafts[aiKey]
  if (!answer || !isCurrent()) return
  text.value = text.value ? text.value.replace(/\s+$/, '') + '\n' + answer : answer
  kind.value = ctx.userbot.state.draftKinds?.[aiKey] || 1
  delete ctx.userbot.state.draftKinds?.[aiKey]
  delete ctx.userbot.state.drafts[aiKey]; aiOpen.value = false
  nextTick(() => ta.value?.focus())
}

// 1 文本 / 3 Markdown / 8 HTML
const ta = ref<HTMLTextAreaElement | null>(null)
const formatting = ref(false), moreTools = ref(false), composerHistory = createTextHistory(text.value), historyVersion = ref(0)
let textSelection = {start:0,end:0}
const historyState = computed(()=>{historyVersion.value;return {undo:composerHistory.canUndo,redo:composerHistory.canRedo}})
function rememberSelection(){if(ta.value)textSelection={start:ta.value.selectionStart,end:ta.value.selectionEnd}}
watch(text, value => {
  composerHistory.record(value)
  historyVersion.value++
})
function formatText(action:EditAction){if(uploading.value)return;const value=markdownAction(text.value,textSelection,action);composerHistory.record(text.value,false);kind.value=3;text.value=value.text;composerHistory.record(value.text,false);historyVersion.value++;nextTick(()=>{ta.value?.focus();ta.value?.setSelectionRange(value.start,value.end);rememberSelection()})}
function historyMove(redo=false){text.value=redo?composerHistory.redo():composerHistory.undo();historyVersion.value++;nextTick(()=>{ta.value?.focus()})}

const { enabled: completionEnabled, indent: codeIndent } = useMarkdownCompletionSetting()
function applyMarkdownEdit(value: string, start: number, end = start) {
  composerHistory.record(text.value, false)
  text.value = value
  composerHistory.record(value, false)
  historyVersion.value++
  void nextTick(() => { ta.value?.setSelectionRange(start, end); rememberSelection() })
}
const completion = useMarkdownCompletion((entry, { from, to }) => {
  const value = ta.value?.value ?? text.value
  if (!isCurrent() || !completionEnabled.value || kind.value !== ContentType.markdown || uploading.value) return
  if (entry.insert !== undefined) {
    applyMarkdownEdit(value.slice(0, from) + entry.insert + value.slice(to), from + (entry.caret ?? entry.insert.length))
  } else if (entry.edit) {
    const result = markdownAction(value.slice(0, from) + value.slice(to), { start: from, end: from }, entry.edit)
    applyMarkdownEdit(result.text, result.start, result.end)
  }
})
function markdownLine(field: HTMLTextAreaElement) {
  const cursor = field.selectionStart
  const start = field.value.slice(0, cursor).lastIndexOf('\n') + 1
  return { cursor, line: field.value.slice(start, cursor), next: field.value.charAt(cursor), language: fencedCodeLanguage(field.value, start) }
}
function completionRange(manual = false) {
  const field = ta.value
  if (!field || !completionEnabled.value || kind.value !== ContentType.markdown
    || uploading.value || field.selectionStart !== field.selectionEnd || (atOpen.value && atList.value.length)) return null
  const { cursor, line, language, next } = markdownLine(field)
  if (!manual && (language === null ? !!next.trim() : /[\w.]/.test(next))) return null
  return markdownCompletionRange(line, cursor, manual, language, next, language === null ? '' : field.value.slice(Math.max(0,cursor-4000),cursor).split(/^ {0,3}(?:`{3,}|~{3,}).*$/m).at(-1))
}
function refreshCompletion() { completion.update(completionRange()) }
watch([kind, completionEnabled, uploading], completion.close)
function onMarkdownKey(event: KeyboardEvent) {
  if (kind.value !== ContentType.markdown || !ta.value || uploading.value) return false
  if (completionEnabled.value && completion.key(event, () => completionRange(true))) return true
  if (event.ctrlKey || event.metaKey || event.altKey) return false
  if (!['Tab', 'Enter', 'Backspace', '(', ')', '[', ']', '{', '}', '"', "'", '`', '<', '>'].includes(event.key)) {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(event.key)) completion.close()
    return false
  }
  const field = ta.value, { cursor, line, next, language } = markdownLine(field)
  if (completionEnabled.value && language !== null && (event.key !== 'Enter' || event.shiftKey || writing.value)) {
    const edit = codeEdit(field.value,textSelection,event.key,language,codeIndent.value)
    if (edit) {
      event.preventDefault(); completion.close()
      applyMarkdownEdit(field.value.slice(0,edit.from)+edit.insert+field.value.slice(edit.to),edit.start,edit.end)
      return true
    }
  }
  if (completionEnabled.value && language !== null && field.selectionEnd === cursor) {
    const pair = (event.key !== '`' || !!line.trim()) && codePair(line, next, event.key, language)
    if (pair) {
      event.preventDefault(); completion.close()
      applyMarkdownEdit(field.value.slice(0, cursor) + pair.insert + field.value.slice(cursor), cursor + pair.move)
      return true
    }
  }
  if (completionEnabled.value && language !== null && event.key === 'Tab') {
    event.preventDefault(); completion.close()
    const edit = indentCode(field.value, textSelection, codeIndent.value, event.shiftKey)
    applyMarkdownEdit(field.value.slice(0, edit.from) + edit.insert + field.value.slice(edit.to), edit.start, edit.end)
    return true
  }
  if (completionEnabled.value && event.key === 'Enter' && (event.shiftKey || writing.value)) {
    event.preventDefault(); completion.close()
    const edit = markdownEnter(field.value, textSelection)
    applyMarkdownEdit(edit.text, edit.start)
    return true
  }
  if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'ArrowUp', 'ArrowDown', 'Enter'].includes(event.key)) completion.close()
  return false
}

const imgInput = ref<HTMLInputElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const audioInput = ref<HTMLInputElement | null>(null)
const tgInline = computed(() => tg.value && inlineComposer.value)
const mic = computed(() => ctx.stickers?.state)
const elapsed = computed(() => {
  const n = mic.value?.seconds || 0
  return [Math.floor(n / 60), n % 60].map(v => String(v).padStart(2, '0')).join(':')
})
const audioTools = ref(false)
let ownsRecording = false
async function startAudio() {
  audioTools.value = false
  if (!isCurrent() || !ctx.stickers || ctx.stickers.state.recording) return
  ownsRecording = true
  await ctx.stickers?.recordStart((file: File, seconds: number) => {
    if (isCurrent()) stage(file, 'audio', seconds)
  }, tg.value)
}
onUnmounted(() => { if (ownsRecording) ctx.stickers?.recordCancel() })
const videoInput = ref<HTMLInputElement | null>(null)

/**
 * 输入区按钮来自插件注册表 ctx.chat.composerOf('composer')：
 * 「文本/Markdown/HTML」由 chat 插件贡献，「快捷回复」由 quickreply 贡献。
 * 快捷回复单独渲染成一行 chips（qr-row），与模式切换按钮视觉区分。
 * 两行顺序都可拖拽自由调整，存 localStorage（默认序 = 插件注册 order）。
 */
const BAR_ORDER_KEY = 'yh.bar.order'
const QR_ORDER_KEY = 'yh.qr.order'
function loadOrder(key: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(value) ? value.filter((id) => typeof id === 'string') : []
  } catch { return [] }
}
const barOrder = ref<string[]>(loadOrder(BAR_ORDER_KEY))
const qrOrder = ref<string[]>(loadOrder(QR_ORDER_KEY))
function sortByOrder(list: any[], order: string[]) {
  const idx = new Map(order.map((id, i) => [id, i]))
  return [...list].sort((a, b) => (idx.get(a.id) ?? 9999) - (idx.get(b.id) ?? 9999))
}
const barItems = computed(() => sortByOrder((chat.composerOf?.('composer') || []).filter((it: any) => it.kind !== 'quick'), barOrder.value))
const primaryToolKinds = ['emoji', 'image', 'file', 'audioFile']
const primaryTools = computed(() => barItems.value.filter(it => primaryToolKinds.includes(it.kind)))
const messageKinds = computed(() => barItems.value.filter(it => it.kind === 'type'))
const extraTools = computed(() => barItems.value.filter(it => it.kind !== 'type' && !primaryToolKinds.includes(it.kind)))
const qrItems = computed(() => sortByOrder((chat.composerOf?.('composer') || []).filter((it: any) => it.kind === 'quick'), qrOrder.value))

/* ---- 拖拽排序：dragstart 记 id，drop 到目标上即把拖拽项插到目标位置 ---- */
let dragId: string | null = null
function onDragStart(id: string) { dragId = id }
function onDropReorder(targetId: string, which: 'bar' | 'qr') {
  if (!dragId || dragId === targetId) { dragId = null; return }
  const items = which === 'bar' ? barItems.value : qrItems.value
  const ids = items.map((i: any) => i.id)
  const from = ids.indexOf(dragId)
  const to = ids.indexOf(targetId)
  if (from >= 0 && to >= 0) {
    ids.splice(from, 1)
    ids.splice(to, 0, dragId)
    if (which === 'bar') barOrder.value = ids
    else qrOrder.value = ids
    localStorage.setItem(which === 'bar' ? BAR_ORDER_KEY : QR_ORDER_KEY, JSON.stringify(ids))
  }
  dragId = null
}

/** QQ 式图标工具条：非模式切换的按钮渲染成图标（title 保留文字语义） */
const BAR_ICON: Record<string, string> = {
  emoji: 'smile', image: 'image', file: 'paperclip', voice: 'mic',
  audioFile: 'mic', videoFile: 'video', videoRec: 'record',
}

const commands = ctx.commands
const pop=ref('')
const modeKey=['tg.format',accountId,target.type,target.id].join(':')
watch(tg,active=>{
  if(!active)return
  const saved=Number(localStorage.getItem(modeKey))
  if([1,3,8].includes(saved) && !text.value) kind.value=saved
  if(commands?.available?.()) void commands.load().catch(()=>{})
},{immediate:true})
const offCall=ctx.on('tg-call',(value:CallKind)=>{if(isCurrent())void startCall(value)})
function closePop(e:Event) {
  if (!pop.value) return
  if (!(e.target as Element)?.closest?.('.tg-attach,.tg-pop')) pop.value=''
}
function pickTool(event:MouseEvent) {
  // Capture first so file choosers and nested controls cannot leave the toolbar open.
  if ((event.target as Element)?.closest?.('button:enabled')) pop.value=''
}
const attachmentTools = computed(() => barItems.value.filter(it => it.kind !== 'type'))
watch(tgInline, () => { pop.value=''; addingQr.value=false })
onMounted(()=>document.addEventListener('pointerdown',closePop,true))
onUnmounted(()=>{offCall();document.removeEventListener('pointerdown',closePop,true)})
function formatMenu(e:MouseEvent){
  if(writing.value || !tg.value || !ta.value || ta.value.selectionStart===ta.value.selectionEnd)return
  e.preventDefault();rememberSelection();pop.value='format'
}
const sendable=computed(()=>!!((kind.value === ContentType.text ? text.value : text.value.trim()) || pending.value.length || selectedInstruction.value))

const selectedInstruction = computed<Instruction | null>({
  get: () => draft.instruction,
  set: (value) => { draft.instruction = value },
})
const form = ref<Instruction | null>(null)
const formBusy = ref(false), formError = ref('')
function focusInput() {
  if (!isCurrent()) return
  void nextTick(() => {
    const el = ta.value
    el?.focus()
    el?.setSelectionRange(el.value.length, el.value.length)
  })
}
function openInstructionForm(item: Instruction) { form.value = item; formError.value = ''; commands?.close() }
async function sendInstructionForm(data: string) {
  if (!form.value || formBusy.value || chat.state.sending || !isCurrent()) return
  formBusy.value = true
  formError.value = ''
  try {
    await chat.send(data, ContentType.form, [], form.value.id)
    form.value = null
    focusInput()
  } catch (error) { formError.value = (error as Error).message || '指令发送失败' }
  finally { formBusy.value = false }
}

function updateInputSuggestions() {
  if (writing.value) { refreshCompletion(); return }
  onInputAt()
  refreshCompletion()
  if (!commands || selectedInstruction.value) return
  const match = kind.value === ContentType.text && /^\/([^\s/]*)$/.exec(text.value)
  if (match && !completion.entries.value.length) commands.openWith(match[1])
  else if (commands.state.mode === 'typing') commands.close()
}

function onInput(event: Event) {
  if (!(event as InputEvent).isComposing) updateInputSuggestions()
}

const offCommandPick = ctx.on('commands/pick', (item: Instruction) => {
  if (!isCurrent() || uploading.value) return
  if (item.type === 5) { openInstructionForm(item); return }
  selectedInstruction.value = item
  kind.value = ContentType.text
  if (!text.value.length || /^\/[^\s/]*$/.test(text.value)) text.value = item.defaultText
  focusInput()
})
const offCommandFocus = ctx.on('commands/focus', focusInput)
/* 插件可以向输入框追加普通文本。 */
const offAppend = ctx.on('composer/append', (t: string) => {
  text.value += t
  nextTick(() => ta.value?.focus())
})
const offMention = ctx.on('composer/mention', (member: { id: string; name?: string }) => insertMention(member))

onUnmounted(() => { offCommandPick(); offCommandFocus(); offAppend(); offMention() })

function onBar(it: any) {
  if (it.kind === 'type') { setMessageKind(it.value); return }
  if (it.kind === 'image') { imgInput.value?.click(); return }
  if (it.kind === 'file') { fileInput.value?.click(); return }
  if (it.kind === 'quick') { quickreply?.fire?.(it.value); return }
  if (it.kind === 'emoji') { ctx.stickers?.open?.(); return }
  if (it.kind === 'voice') {
    if (ctx.stickers?.state?.recording) ctx.stickers.recordStop()
    else void startAudio()
    return
  }
  if (it.kind === 'audioFile') { audioTools.value = !audioTools.value; moreTools.value = false; return }
  if (it.kind === 'videoFile') { videoInput.value?.click(); return }
  if (it.kind === 'videoRec') {
    const st = ctx.stickers?.state
    if (st?.recordingVideo) ctx.stickers.recordVideoStop()
    else ctx.stickers?.recordVideoStart?.()
    return
  }
}

function setMessageKind(value: string | number) {
  if(tg.value)localStorage.setItem(modeKey,String(value))
  kind.value = Number(value); atOpen.value = false; commands?.close()
  if (kind.value !== ContentType.text) selectedInstruction.value = null
}
const placeholder = computed(() => selectedInstruction.value
  ? selectedInstruction.value.hintText || '输入指令参数，Enter 发送'
  : ({
  1: '输入消息，Enter 发送 / Shift+Enter 换行；粘贴或拖入图片/视频/文件会先放进待发送区',
  3: 'Markdown：# 标题、**粗体**、`代码`、- 列表 …',
  8: '<b>HTML</b> 消息，支持内联标签',
  [ContentType.a2ui]: '粘贴 A2UI JSON，Enter 发送 / Shift+Enter 换行',
}[kind.value]))

const MIN_HEIGHT = 52
const MAX_HEIGHT = 300
const HEIGHT_KEY = 'yh.composer.height'
function savedHeight() {
  try {
    const value = Number(localStorage.getItem(HEIGHT_KEY))
    if (Number.isInteger(value) && value >= MIN_HEIGHT && value <= MAX_HEIGHT) return value
  } catch { /* Storage can be unavailable in private sessions. */ }
  return 0
}
const manualHeight = ref(savedHeight())
function saveHeight() {
  try {
    if (manualHeight.value) localStorage.setItem(HEIGHT_KEY, String(manualHeight.value))
    else localStorage.removeItem(HEIGHT_KEY)
  } catch { /* Keep the current height for this session. */ }
}

// New WebViews size the textarea natively. Older engines measure at most once per frame.
const nativeSizing = globalThis.CSS?.supports?.('field-sizing', 'content') === true
let measureFrame = 0
let textareaObserver: ResizeObserver | undefined
function scheduleHeight() {
  if (!ta.value || nativeSizing || (!tgInline.value && manualHeight.value) || measureFrame) return
  measureFrame = requestAnimationFrame(() => {
    measureFrame = 0
    const el = ta.value
    if (!el || (!tgInline.value && manualHeight.value)) return
    el.style.height = 'auto'
    el.style.height = Math.max(MIN_HEIGHT, el.scrollHeight) + 'px'
  })
}
if (!nativeSizing) {
  watch([text, kind], scheduleHeight, { flush: 'post' })
  onMounted(() => {
    scheduleHeight()
    if (ta.value && typeof ResizeObserver !== 'undefined') {
      let width = 0
      textareaObserver = new ResizeObserver(([entry]) => {
        if (entry.contentRect.width === width) return
        width = entry.contentRect.width
        scheduleHeight()
      })
      textareaObserver.observe(ta.value)
    }
  })
  onUnmounted(() => {
    if (measureFrame) cancelAnimationFrame(measureFrame)
    textareaObserver?.disconnect()
  })
}

/* ---------------- 待发送附件：由 chat 服务保存，切会话保留草稿与预览 ---------------- */
let pendingSeq = Math.max(Date.now(), ...pending.value.map((p) => p.id))

function classify(f: File): Pending['kind'] {
  if (f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|avif|heic|heif)$/i.test(f.name)) return 'image'
  if (f.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|avi)$/i.test(f.name)) return 'video'
  if (f.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|weba|amr)$/i.test(f.name)) return 'audio'
  return 'file'
}

/** 加入待发送区：图片/视频生成本地预览 URL（objectURL，移除/卸载时释放）。
 *  超过单文件上限时作为文件暂存，提交后交给分块服务。普通附件沿用原上传链路。 */
function stage(f: File, forcedKind?: Pending['kind'], duration?: number) {
  if (forcedKind === 'audio' && f.size > 40 * 1024 * 1024) {
    ctx.ui?.toast?.('语音文件超过 40 MB，请选择较小的文件', 'warn')
    return
  }
  const k = f.size > 40 * 1024 * 1024 ? 'file' : forcedKind || classify(f)
  const url = (k === 'image' || k === 'video' || k === 'audio') ? URL.createObjectURL(f) : ''
  pending.value.push({ id: ++pendingSeq, file: f, url, kind: k, duration, error: '', progress: 0, speed: 0 })
}

function unstage(p: Pending) {
  pending.value = pending.value.filter((x) => x.id !== p.id)
  if (p.url) URL.revokeObjectURL(p.url)
}

/** 选择框支持多选：全部进暂存区 */
async function onPick(e: any, forcedKind?: Pending['kind']) {
  const fs: File[] = Array.from(e.target?.files || [])
  if (e.target) e.target.value = ''
  for (const f of fs) stage(f, forcedKind)
}

/** 粘贴：所有文件都进暂存区（之前只取第一个） */
async function onPaste(e: ClipboardEvent) {
  const items = e.clipboardData?.items
  if (!items) return
  let took = false
  for (const it of Array.from(items)) {
    if (it.kind !== 'file') continue
    const f = it.getAsFile()
    if (!f) continue
    took = true
    stage(f)
  }
  if (took) e.preventDefault()
}
function onDrop(e: DragEvent) {
  dragOver.value = false
  const fs = e.dataTransfer?.files
  if (!fs || !fs.length) return
  e.preventDefault()
  for (const f of Array.from(fs)) stage(f)
}

/* 拖到页面其他位置时阻止浏览器直接打开文件（window 级兜底） */
function winDragOver(e: DragEvent) { e.preventDefault() }
function winDrop(e: DragEvent) { e.preventDefault() }
function dismissMore(e: PointerEvent) {
  const el = e.target as HTMLElement
  if (!el?.closest('.composer .line,.themed-select-menu')) expandedTools.value = false
  if (!el?.closest('.composer-more')) moreTools.value = false
  if (!el?.closest('.composer-audio')) audioTools.value = false
}
window.addEventListener('pointerdown',dismissMore)
window.addEventListener('dragover', winDragOver)
window.addEventListener('drop', winDrop)
onUnmounted(() => {
  window.removeEventListener('pointerdown',dismissMore)
  window.removeEventListener('dragover', winDragOver)
  window.removeEventListener('drop', winDrop)
})

/* ---- Tauri 桌面端拖放：监听 tauri://drag-drop 拿本地路径，经原生确认和一次性授权转 File 进暂存 ---- */
let offTauriDrop: (() => void) | null = null
async function stageLocalPath(p: string) {
  try {
    if (ctx.transfers) {
      const info = await ctx.transfers.request('/approve-drop', { path: p })
      if (info.size > 40 * 1024 * 1024) {
        const file = new File([], p.split(/[\\/]/).pop() || 'file', { type: 'application/octet-stream' })
        Object.defineProperty(file, 'size', { value: info.size }); (file as any).yhDropTicket = info.ticket
        if (isCurrent()) stage(file, 'file')
        return
      }
      const blob = await ctx.transfers.request('/read-drop', {ticket: info.ticket})
      const name = p.split(/[\\/]/).pop() || 'file'
      if (isCurrent()) stage(new File([blob], name, { type: blob.type || 'application/octet-stream' }))
    }
  } catch (e: any) { ctx.ui?.toast?.('读取拖入文件失败：' + e.message, 'error') }
}
const w = window as any
if (w.__TAURI__?.event?.listen) {
  w.__TAURI__.event.listen('tauri://drag-drop', async (ev: any) => {
    for (const p of ev?.payload?.paths || []) { if (disposed) break; await stageLocalPath(p) }
  }).then((off: () => void) => { if (disposed) off(); else offTauriDrop = off })
}
onUnmounted(() => { offTauriDrop?.() })

const propertiesAttachment = ref<Pending | null>(null)
function openAttachmentProperties(p: Pending) {
  if (!uploading.value && !p.sent) propertiesAttachment.value = p
}

/* ---- 发送前图片编辑（裁剪/旋转/翻转） ---- */
const editing = ref<Pending | null>(null)
const applyingEdit = ref(false)
function openEditor(p: Pending) { if (!uploading.value && !p.sent && p.kind === 'image') editing.value = p }
async function onEdited(f: File) {
  const p = editing.value
  if (!p || uploading.value || p.sent || applyingEdit.value) return
  applyingEdit.value = true
  let url = ''
  try {
    url = await decodedImageUrl(f)
    if (!isCurrent() || editing.value !== p || !pending.value.includes(p)) return
    const previous = p.url
    p.elements = undefined; p.messageId = undefined; p.file = f; p.url = url; url = ''; p.error = ''
    await nextTick()
    editing.value = null
    if (previous) URL.revokeObjectURL(previous)
  } catch (e: any) { ctx.ui?.toast?.('编辑图片预览失败：' + (e?.message || String(e)), 'error') }
  finally { if (url) URL.revokeObjectURL(url); applyingEdit.value = false }
}

const dragOver = ref(false)

/** 上传进度回调：进度比例 + 实时速度 MB/s（约 0.4s 窗口平滑） */
function progressOf(p: Pending) {
  let lastPaint = -Infinity
  let lastLoaded = 0
  let lastTs = performance.now()
  return (loaded: number, total: number) => {
    const now = performance.now()
    if (loaded < total && now - lastPaint < 55) return
    lastPaint = now
    const dt = (now - lastTs) / 1000
    if (dt > 0.4) {
      p.speed = Math.max(0, (loaded - lastLoaded) / dt / 1024 / 1024)
      lastLoaded = loaded
      lastTs = now
    }
    p.progress = total ? Math.min(1, Math.max(p.progress, loaded / total)) : p.progress
  }
}

/**
 * 发送：逐个上传待发送附件（uploadAndUrl 拿完整 URL + 进度/速度），再发文本。
 * 失败保留在暂存区标红可重试；超大小限制在 api 层直接拒绝并提示。
 */
/** Reject unreadable audio instead of sending a voice message with a missing/invalid duration. */
function audioDurationOf(f: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(f)
    const a = document.createElement('audio')
    let finished = false
    const done = () => {
      if (finished) return
      finished = true
      clearTimeout(t)
      const duration = a.duration
      a.onloadedmetadata = a.onerror = null
      a.removeAttribute('src'); a.load(); URL.revokeObjectURL(url)
      if (Number.isFinite(duration) && duration > 0) resolve(Math.max(1, Math.ceil(duration)))
      else reject(new Error('无法读取音频时长，请选择有效的 MP3、WAV 等音频文件'))
    }
    const t = setTimeout(done, 10000)
    a.preload = 'metadata'
    a.onloadedmetadata = a.onerror = done
    a.src = url
  })
}

/** 仅重试上传；消息发送超时可能已被服务器接收，不能自动重发整条消息。 */
async function prepareAttachment(p: Pending) {
  if (p.elements) return
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const onProg = progressOf(p)
      if (p.kind === 'image') {
        if (!p.file.size) throw new Error('文件内容为空，请重新选择文件')
        const meta = await imageMetadata(p.file)
        if (typeof Image === 'function' && (!meta.width || !meta.height)) throw new Error('无法解码图片，请重新选择有效原图')
        const { key, url, receipt } = await ctx.api.uploadAndUrl(p.file, 'image', onProg)
        p.elements = [h.image(key || url, { ...meta, uploadReceipt: receipt })]
      } else if (p.kind === 'video') {
        const { key, receipt } = await ctx.api.uploadFile(p.file, 'video', onProg)
        const meta = await mediaMetadata(p.file, 'video')
        p.elements = [{ ...h.video(key, meta.time), attrs: { src: key, uploadReceipt: receipt, ...meta, name: p.file.name, size: p.file.size } }]
      } else if (p.kind === 'audio') {
        const duration = p.duration ?? await audioDurationOf(p.file)
        const { key } = await ctx.api.uploadFile(p.file, 'audio', onProg)
        p.elements = [h.audio(key, duration)]
      } else {
        const { url } = await ctx.api.uploadAndUrl(p.file, 'file', onProg)
        p.elements = [h.file(url, p.file.name, p.file.size)]
      }
      return
    } catch (err: any) {
      const retryable = /abort|timeout|network|fetch|region|incorrect/i.test(err?.message || '')
      if (attempt || !retryable || !isCurrent()) throw err
      p.progress = 0; p.speed = 0
    }
  }
}

async function submit(onlyId?: number) {
  if (!isCurrent() || uploading.value || chat.state.sending) return
  const originalText = typeof onlyId==='number' ? '' : text.value
  const contentKind = kind.value
  const command = typeof onlyId === 'number' ? null : selectedInstruction.value
  let value = contentKind === ContentType.text || originalText.trim() ? originalText : ''
  let commandId = command?.id
  const mentionedIds = [...new Set<string>((draft.mentions as ComposerMention[])
    .filter(({ start, end }) => originalText[start] === '@' && (start === 0 || /\s/.test(originalText[start - 1]))
      && (end === originalText.length || /[\s,!?;:，。！？；：]/.test(originalText[end] || '')))
    .map(({ id }) => id))]
  const todo = typeof onlyId==='number' ? pending.value.filter(p=>p.id===onlyId) : [...pending.value]
  if (!value && !command && !todo.length) return
  uploading.value = true
  let attachFailed = 0
  try {
    commands?.close()
    if (command) value ||= ' '
    else if (contentKind === ContentType.text && /^\/[^\s/]+(?:\s|$)/.test(value) && commands?.available()) {
      try {
        const matched = typedInstruction(value, await commands.load())
        if (!isCurrent()) return
        if (matched) {
          if (matched.item.auth === 1) throw new Error('该指令在此群已禁用')
          if (matched.item.type === 5) { openInstructionForm(matched.item); return }
          commandId = matched.item.id
          value = matched.item.type === 2 ? '/' + matched.item.name
            : matched.argument || matched.item.defaultText || ' '
        }
      } catch (error) {
        if (isCurrent()) ctx.ui?.toast?.((error as Error).message, 'error')
        return
      }
    }
    // Snapshot the setting once so changing it never reshuffles an active batch.
    const parallel=uploadLimit()
    const queue = new Map<Pending, Promise<{error?:unknown}>>()
    function stageNext(index:number) {
      const file = todo[index]
      if (!file || queue.has(file) || !isCurrent() || (file.file.size > 40 * 1024 * 1024 && ctx.transfers)) return
      file.error = ''; file.progress = file.elements ? 1 : 0; file.speed = 0
      queue.set(file, prepareAttachment(file).then(() => ({}), error => ({error})))
    }
    for (const [index,p] of todo.entries()) {
      if (!isCurrent()) break
      for(let offset=0;offset<parallel;offset++) stageNext(index+offset)
      if (!queue.has(p)) { p.error = ''; p.progress = 0; p.speed = 0 }
      try {
        if (p.file.size > 40 * 1024 * 1024 && ctx.transfers) {
          await ctx.transfers.create(p.file, { ...chat.state.current }, progressOf(p))
          p.sent = true; unstage(p); continue
        }
        const prepared = await queue.get(p)!
        if (prepared.error) throw prepared.error
        p.progress=1; p.speed=0
        // 上传期间可能切换会话或退出登录，保留草稿，不向新会话发送。
        if (!isCurrent()) break
        if (!p.sent) {
          const retry = !!p.messageId
          p.messageId ||= newMsgId()
          await chat.sendMedia(p.elements, { msgId: p.messageId, retry })
          p.sent = true
        }
        unstage(p)
      } catch (err: any) {
        p.error = err?.message || '发送失败'
        p.progress = 0; p.speed = 0
        attachFailed++
      }
    }
    await Promise.all(queue.values())
    if (value && isCurrent()) {
      try {
        await chat.send(value, contentKind, mentionedIds, commandId)
        // 失败不清空；等待上传/发送时新输入的内容也必须保留。
        if (text.value === originalText) { text.value = ''; if (writing.value && !attachFailed) void toggleWriting(false) }
        if (selectedInstruction.value?.id === commandId) selectedInstruction.value = null
      } catch { /* chat.send 已提示，草稿保留 */ }
    }
    await nextTick()
    if (isCurrent() && !text.value.trim() && !pending.value.length) ctx.emit('chat/scroll-bottom')
  } finally {
    uploading.value = false
    if (attachFailed && isCurrent()) {
      const firstErr = pending.value.find((x) => x.error)?.error || ''
      ctx.ui?.toast(`${attachFailed} 个附件发送失败${firstErr ? '：' + firstErr : ''}，已保留在待发送区，可重试`, 'error', 6000)
    }
  }
}

/* Only the resize handle captures the active pointer. Release it on every exit path. */
let resizeDrag: { el: HTMLElement; pointer: number; y: number; height: number; max: number; next: number | null } | undefined
let resizeFrame = 0
function startResize(e: PointerEvent) {
  const input = ta.value
  if (e.button !== 0 || !e.isPrimary || !input || resizeDrag) return
  const el = e.currentTarget as HTMLElement
  el.setPointerCapture(e.pointerId)
  e.preventDefault()
  resizeDrag = {
    el, pointer: e.pointerId, y: e.clientY, height: input.getBoundingClientRect().height,
    max: Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.floor(innerHeight * .38))),
    next: null,
  }
}
function moveResize(e: PointerEvent) {
  const drag = resizeDrag
  if (!drag || e.pointerId !== drag.pointer || (e.clientY === drag.y && drag.next === null)) return
  drag.next = Math.round(Math.max(MIN_HEIGHT, Math.min(drag.max, drag.height + drag.y - e.clientY)))
  if (resizeFrame) return
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0
    if (drag.next !== null) manualHeight.value = drag.next
  })
}
function endResize(e?: PointerEvent) {
  const drag = resizeDrag
  if (!drag || (e && e.pointerId !== drag.pointer)) return
  resizeDrag = undefined
  cancelAnimationFrame(resizeFrame)
  resizeFrame = 0
  if (drag.el.hasPointerCapture(drag.pointer)) drag.el.releasePointerCapture(drag.pointer)
  if (drag.next !== null) {
    manualHeight.value = drag.next
    saveHeight()
  }
}
onWindowInterruption(() => {
  endResize()
  stopAiDrag?.()
  dragId = null
  dragOver.value = expandedTools.value = moreTools.value = audioTools.value = false
  pop.value = ''
})
onUnmounted(() => endResize())
function resetHeight() {
  endResize()
  manualHeight.value = 0
  saveHeight()
  scheduleHeight()
}

const writing = ref(false)
const writeDialog = ref<HTMLDialogElement>()
const writeArea = ref<HTMLElement>()
const writePaint = ref<HTMLElement>()
function syncWriteScroll() {
  if (ta.value && writePaint.value) writePaint.value.scrollTop = ta.value.scrollTop
}
async function toggleWriting(open: boolean) {
  const field = ta.value, dialog = writeDialog.value
  if (!field || !dialog || writing.value === open) return
  const {selectionStart,selectionEnd,selectionDirection,scrollTop}=field
  pop.value=''; expandedTools.value=false; completion.close(); atOpen.value=false
  commands?.close()
  writing.value = open
  if (!open) dialog.close()
  await nextTick()
  if (!field.isConnected || writing.value !== open) return
  if (open) dialog.showModal()
  field.focus({preventScroll:true})
  field.setSelectionRange(selectionStart,selectionEnd,selectionDirection)
  field.scrollTop=scrollTop
  syncWriteScroll()
  if (!open) scheduleHeight()
}
function onKey(e: KeyboardEvent) {
  if (writing.value && !e.isComposing && e.keyCode!==229) {
    if (e.key==='Escape') {
      e.preventDefault(); e.stopPropagation()
      if (completion.entries.value.length) completion.close()
      else void toggleWriting(false)
      return
    }
    if (e.key==='Enter' && (e.ctrlKey||e.metaKey)) {
      e.preventDefault()
      if(!e.repeat) void submit()
      return
    }
  }
  if(e.key==='Escape')pop.value=''
  if(!e.isComposing && e.ctrlKey && e.shiftKey && e.code==='KeyM'){e.preventDefault();rememberSelection();formatText('code');return}
  // 中文输入法 Enter 确认候选字时不能发送消息。
  if (e.isComposing || e.keyCode === 229) return
  rememberSelection()
  if (e.key === 'Escape' && commands?.state.panelOpen) { commands.close(); e.preventDefault(); return }
  if ((!atOpen.value || !atList.value.length) && onMarkdownKey(e)) return
  if(e.ctrlKey||e.metaKey){const key=e.key.toLowerCase();if(['b','i','k'].includes(key)){e.preventDefault();formatText(key==='b'?'bold':key==='i'?'italic':'link');return}if(['z','y'].includes(key)){e.preventDefault();historyMove(key==='y'||e.shiftKey);return}}
  if (writing.value && e.key==='Enter') return
  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
    // @ 成员下拉打开时，Enter 选中当前高亮项而不是发送
    if (atOpen.value && atList.value.length) { e.preventDefault(); pickAt(atIdx.value); return }
    e.preventDefault(); submit()
  }
  if (atOpen.value && atList.value.length) {
    if (e.key === 'ArrowDown') { e.preventDefault(); atIdx.value = (atIdx.value + 1) % atList.value.length }
    if (e.key === 'ArrowUp') { e.preventDefault(); atIdx.value = (atIdx.value - 1 + atList.value.length) % atList.value.length }
    if (e.key === 'Escape') { atOpen.value = false }
  }
}

/* ---------------- @成员（QQ 式：输入 @ 弹成员列表，可搜索可选） ---------------- */
const atOpen = ref(false)
const atIdx = ref(0)
const atList = computed<any[]>(() => {
  if (!atOpen.value) return []
  const g = ctx.group
  if (!g || chat.state.current?.type !== 2) return []
  const kw = atKeyword.value.trim().toLowerCase()
  const ms = g.state?.members || []
  return (kw ? ms.filter((m: any) => (m.name || '').toLowerCase().includes(kw)) : ms).slice(0, 8)
})
const atKeyword = ref('')

function onInputAt() {
  // 检测光标前最近的 @ 片段：@xxx（无空格）即处于 at 输入态
  const el = ta.value
  if (!el || kind.value === ContentType.a2ui) { atOpen.value = false; return }
  const position = el.selectionStart ?? text.value.length
  const before = text.value.slice(Math.max(0, position - 13), position)
  const m = before.match(/@([^\s@]{0,12})$/)
  if (m && chat.state.current?.type === 2) {
    atKeyword.value = m[1]
    atIdx.value = 0
    if (!atOpen.value) {
      atOpen.value = true
      if (!ctx.group?.state.members.length && !ctx.group?.state.membersLoading) void ctx.group?.loadMembers?.()
    }
  } else {
    atOpen.value = false
  }
}

function pickAt(i: number) {
  const m = atList.value[i]
  if (!m) return
  const pos = ta.value?.selectionStart ?? text.value.length
  const match = text.value.slice(0, pos).match(/@([^\s@]{0,12})$/)
  if (match) insertMention(m, match.index, pos)
}

function insertMention(member: { id: string; name?: string }, start = text.value.length, end = start) {
  if (!member.id || !isCurrent() || target.type !== 2) return
  const id = String(member.id)
  const name = String(member.name || id).replace(/\s+/g, ' ').trim() || id
  const label = '@' + (kind.value === 8 ? escapeHtml(name) : name)
  const left = text.value.slice(0, start)
  const padding = left && !/\s$/.test(left) ? ' ' : ''
  const insertion = padding + label + ' '
  const previous = draft.mentions
  text.value = left + insertion + text.value.slice(end)
  draft.mentions = [
    ...moveComposerMentions(previous, start, end, insertion.length),
    { id, start: start + padding.length, end: start + insertion.length - 1 },
  ]
  atOpen.value = false
  nextTick(() => {
    if (!isCurrent()) return
    const caret = start + insertion.length
    ta.value?.focus()
    ta.value?.setSelectionRange(caret, caret)
    rememberSelection()
  })
}

/* ---- 快捷回复 chips 管理 ---- */
const addingQr = ref(false)
const qrNew = ref('')
function qrAdd() {
  const t = qrNew.value.trim()
  if (t) quickreply?.add?.(t)
  qrNew.value = ''
  addingQr.value = false
}

const designComposer={focus:()=>ta.value?.focus(),send:()=>submit(),openAttachments:()=>fileInput.value?.click(),closeAttachments:()=>{moreTools.value=false;expandedTools.value=false},
 get hasText(){return !!text.value},get hasAttachments(){return pending.value.length>0},get isRecording(){return !!mic.value?.recording},get isUploading(){return !!uploading.value},get isEditing(){return !!editing.value},get hasReply(){return !!chat.state.reply}}
onMounted(()=>{if(ctx.uiSystem?.composer)ctx.uiSystem.composer.value=designComposer})
onUnmounted(()=>{if(ctx.uiSystem?.composer?.value===designComposer)ctx.uiSystem.composer.value=undefined})
</script>

<template>
  <UiNode id="composer" label="聊天输入区" home="chat-main" class="composer" :class="{ 'drag-over': dragOver }"
       @drop="onDrop" @dragover.prevent="dragOver = true" @dragleave="dragOver = false">
    <!-- 双击顶边把手恢复自动高度。 -->
    <div class="resize-bar" title="拖拽调整输入区高度（双击复位）"
         @pointerdown="startResize" @pointermove="moveResize" @pointerup="endResize"
         @pointercancel="endResize" @lostpointercapture="endResize" @dblclick="resetHeight"></div>
    <QuoteBar />
    <input ref="imgInput" type="file" :accept="tg?'image/*,video/*':'image/*'" multiple hidden @change="onPick($event)"/><input ref="fileInput" type="file" multiple hidden @change="onPick($event)"/><input ref="audioInput" type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.weba,.webm,.amr" aria-label="上传音频为语音" multiple hidden @change="onPick($event, 'audio')"/><input ref="videoInput" type="file" accept="video/*" multiple hidden @change="onPick($event)"/>
    <Transition name="ai-strip">
      <section v-if="aiOpen && ctx.userbot && !aiDetached" id="ai-reply-strip" class="ai-menu" aria-label="AI 回复助手" @keydown.esc.stop="aiOpen = false">
        <div class="ai-strip-row">
          <span class="ai-badge"><Icon name="robot" :size="18" /></span>
          <div class="ai-info"><strong>{{ aiWorkMode === 'management' ? 'AI 管理' : 'AI 回复' }}</strong><span class="ai-status" role="status"><i v-if="aiActive" class="ai-working"></i>{{ aiStatus }}</span></div>
          <div class="ai-actions">
            <ThemedSelect v-if="target.type === 2" class="ai-mode" label="AI 工作模式" :model-value="aiWorkMode" :options="[{value:'conversation',label:'对话模式'},{value:'management',label:'管理模式'}]" @update:model-value="switchAiMode" />
            <button class="ai-generate" :disabled="!aiHasAI || aiActive || aiSubmitting" @click="generateAiDraft()">{{ !aiHasAI ? '规则自动化运行中' : aiActive ? '处理中…' : ctx.userbot.state.drafts[aiKey] ? '重新生成' : '生成回复草稿' }}</button>
            <button class="ai-instruction-trigger" :disabled="!aiHasAI || aiActive || aiSubmitting" @click="aiInstructionError = ''; aiInstructionOpen = true">快捷指令</button>
            <button v-if="ctx.userbot.state.drafts[aiKey]" @click="useAiDraft">填入输入框</button>
            <button v-if="ctx.aiPanel" class="ai-icon ai-detach" title="独立浮窗（可按住拖到软件外）" aria-label="独立浮窗" :disabled="ctx.aiPanel.state.opening" @pointerdown="startAiDrag" @click="detachAi()"><Icon name="copy" :size="17" /></button>
            <button class="ai-icon" title="当前会话 AI 设置" aria-label="当前会话 AI 设置" @click="ctx.userbot.open(target); aiOpen = false"><Icon name="settings" :size="17" /></button>
            <button class="ai-icon" title="收起 AI 回复" aria-label="收起 AI 回复" @click="aiOpen = false"><Icon name="close" :size="17" /></button>
          </div>
        </div>
        <div v-if="aiActive" class="ai-progress-area">
          <div class="ai-progress" role="progressbar" aria-label="AI 回复进度" :aria-valuetext="aiStatus"><span></span></div>
          <span class="ai-elapsed">{{ aiBusy ? `已等待 ${aiElapsed} 秒` : '等待合并消息 / 冷却结束' }}</span>
        </div>
        <span v-if="ctx.userbot.state.drafts[aiKey]" class="ai-format-label">{{ ctx.userbot.state.draftKinds[aiKey] === 3 ? 'Markdown 草稿' : '文字草稿' }}</span>
        <p v-if="ctx.userbot.state.drafts[aiKey]" class="ai-preview">{{ ctx.userbot.state.drafts[aiKey] }}</p>
        <div v-if="ctx.userbot.state.context[aiKey]" class="ai-context"><span>上下文 ≈ {{ ctx.userbot.state.context[aiKey].percent }}%</span><span v-if="ctx.userbot.state.context[aiKey].updatedAt">记忆已自动更新</span></div>
      </section>
    </Transition>
    <div v-if="aiOpen && aiDetached" class="ai-menu ai-detached-notice" role="status"><span>AI 回复已在独立浮窗中</span><button @click="detachAi()">显示浮窗</button><button @click="ctx.aiPanel.dock()">嵌回聊天框</button></div>
    <AiInstructionDialog :management="aiWorkMode === 'management'" v-if="aiInstructionOpen" :busy="aiSubmitting" :error="aiInstructionError" :has-draft="!!ctx.userbot?.state.drafts[aiKey]" @submit="submitAiInstruction" @close="aiInstructionOpen = false" />

    <!-- 待发送附件预览区：图片可点开发送前编辑 -->
    <div v-if="pending.length" class="pending">
      <div v-for="p in pending" :key="p.id" class="pend" :class="{ 'pend-video': p.kind === 'video', err: !!p.error }">
        <img v-if="p.kind === 'image'" :src="p.url" alt="" title="点击编辑（裁剪/旋转/翻转）" @click="openEditor(p)" />
        <video v-else-if="p.kind === 'video'" :src="p.url" muted preload="metadata" controls @play="routeChatMedia"></video>
        <audio v-else-if="tg && p.kind === 'audio' && p.url" :src="p.url" aria-label="试听语音" controls preload="metadata" @play="routeChatMedia"></audio>
        <div v-else class="pend-file" aria-hidden="true">
          <Icon :name="p.kind === 'audio' ? 'mic' : 'paperclip'" :size="19" />
        </div>
        <div class="pend-details">
          <span class="pend-name" :title="p.file.name">{{ p.file.name }}</span>
          <div class="pend-info">
            <span v-if="p.kind === 'audio'">{{ p.duration ? `语音消息 · ${p.duration}s` : '语音消息' }}</span>
            <span>{{ formatFileSize(p.file.size) }}</span>
            <button v-if="p.kind === 'image'" type="button" class="pend-properties" title="图片属性（EXIF）"
                    aria-label="附件图片属性" :disabled="uploading || p.sent" @click="openAttachmentProperties(p)">
              <Icon name="info" :size="12" aria-hidden="true" /> 属性
            </button>
          </div>
        </div>
        <!-- 上传进度条 + 实时速度 MB/s -->
        <div v-if="uploading && !p.error" class="pend-prog">
          <div class="bar" :style="{ width: Math.round(p.progress * 100) + '%' }"></div>
          <span v-if="p.progress===0" class="spd">等待上传</span><span v-else class="spd">{{ p.speed.toFixed(1) }} MB/s · {{ Math.round(p.progress*100) }}%</span>
        </div>
        <div v-if="p.error" class="pend-err">
          <span :title="p.error">{{ p.error }}</span>
          <button type="button" :disabled="uploading" @click="submit(p.id)">重试</button>
        </div>
        <button type="button" class="pend-x" title="移除" aria-label="移除附件" :disabled="uploading" @click="unstage(p)">×</button>
      </div>
    </div>

    <form v-if="tgInline && addingQr" class="tg-qr" @submit.prevent="qrAdd" @keydown.esc="addingQr=false">
      <input v-model="qrNew" aria-label="快捷回复内容" placeholder="快捷回复内容"/>
      <button type="submit" :disabled="!qrNew.trim()">保存</button><button type="button" @click="addingQr=false">取消</button>
    </form>
    <CommandPanel v-if="commands" />
    <InstructionForm v-if="form" :key="form.id" :instruction="form" :busy="formBusy" :error="formError" @close="form = null; focusInput()" @submit="sendInstructionForm" />
    <!-- @成员下拉（QQ 式：输入 @ 弹出，可继续输入搜索，↑↓ 选择，Enter 选中） -->
    <Transition name="mac-pop">
      <div v-if="atOpen && atList.length" class="at-pop">
        <button v-for="(m, i) in atList" :key="m.id" class="at-item" :class="{ on: i === atIdx }"
                @click="pickAt(i)" @mouseenter="atIdx = i">
          <img :src="m.avatar ? resUrl(m.avatar) : fallbackAvatar(m.name)" alt="" />
          <span>{{ m.name }}</span>
          <span class="dim small">{{ m.id }}</span>
        </button>
      </div>
    </Transition>

    <Transition name="composer-format"><div v-if="formatting" class="composer-format"><EditorToolbar compact popup-above :disabled="uploading" :undo="historyState.undo" :redo="historyState.redo" @action="formatText" @undo="historyMove()" @redo="historyMove(true)"/></div></Transition>
    <div v-ui-editable="{ id: 'composer-frame', label: '输入框容器' }" class="line" :class="{ 'inline-composer': inlineComposer, 'expanded-tools': expandedTools }" @keydown.esc="expandedTools=false;pop=''">
      <button v-if="inlineComposer && !tg" class="ghost inline-tools" aria-label="输入工具" :aria-expanded="expandedTools" @click="expandedTools=!expandedTools"><Icon :name="expandedTools ? 'close' : 'paperclip'" :size="22"/></button>
      <div v-if="selectedInstruction" class="instruction-chip">
        <span>/{{ selectedInstruction.name }}</span><small>{{ selectedInstruction.botName }}</small>
        <button type="button" class="ghost tiny" aria-label="取消选中的指令" @click="selectedInstruction = null; focusInput()">×</button>
      </div>
      <button v-if="tgInline" class="tg-control ghost tg-attach" title="附件" aria-label="附件" :aria-expanded="pop==='attach'" @keydown.esc.stop="pop='';focusInput()" @click="pop=pop==='attach'?'':'attach'"><Icon name="paperclip" :size="23"/></button>
      <dialog ref="writeDialog" class="write-dialog" aria-label="全屏输入" @cancel.prevent="toggleWriting(false)">
        <template v-if="writing">
          <header><button type="button" class="ghost" aria-label="退出全屏输入" title="退出全屏输入 (Esc)" @click="toggleWriting(false)"><Icon name="collapse" :size="19"/></button>
            <strong>{{ target.name || '撰写消息' }}</strong>
            <small>{{ messageKinds.find(item=>Number(item.value)===kind)?.label }}</small>
          </header>
          <EditorToolbar v-if="kind===ContentType.markdown" compact :disabled="uploading" :undo="historyState.undo" :redo="historyState.redo" @action="formatText" @undo="historyMove()" @redo="historyMove(true)"/>
        </template>
        <div ref="writeArea" class="write-area" :class="{ 'write-md': kind===ContentType.markdown }">
          <pre v-if="writing && kind===ContentType.markdown" ref="writePaint" aria-hidden="true" v-live="{text}"></pre>
        </div>
        <footer v-if="writing"><small>{{text.length}} 字符 · Ctrl + Enter 发送</small>
          <button type="button" :disabled="!sendable||uploading||chat.state.sending" @click="submit()"><Icon name="send" :size="16"/>发送</button>
        </footer>
      </dialog>
      <Teleport :to="writeArea || 'body'" :disabled="!writing">
      <textarea @scroll="syncWriteScroll" @contextmenu="formatMenu" v-ui-editable="'composer-text'" ref="ta" v-model="text" rows="1" :placeholder="tg && !selectedInstruction && (kind===3||kind===8)?(kind===3?'输入消息（Markdown）…':'输入消息（HTML）…'):inlineComposer && !selectedInstruction && kind === ContentType.text ? '输入消息…' : placeholder"
                :class="{ 'has-manual-height': !tgInline && manualHeight }" :style="{ '--composer-height': manualHeight + 'px' }"
                aria-label="聊天消息" @input="onInput" @keydown="onKey" @paste="onPaste" @select="rememberSelection" @click="rememberSelection(); completion.close()"
                @keyup="rememberSelection" @blur="rememberSelection(); completion.close()"
                @compositionstart="completion.close()" @compositionend="updateInputSuggestions"></textarea>
      <MarkdownCompletion class="composer-completion" :entries="completion.entries.value"
                          :selected="completion.selected.value" @choose="completion.choose" />
      </Teleport>
      <template v-if="tg">
        <div v-if="tgInline" class="tg-actions">
          <button type="button" class="ghost tiny icon-btn" title="全屏输入" aria-label="全屏输入" @mousedown.prevent @click="toggleWriting(true)"><Icon name="expand" :size="18"/></button>
          <button class="ghost" title="指令" v-if="commands?.state.list.length" @click="commands.open()">/</button>
          <button class="ghost" title="表情" @click="ctx.stickers?.open?.()"><Icon name="smile" :size="22"/></button>
          <button class="ghost tg-control tg-send" :disabled="uploading || chat.state.sending" :aria-label="sendable?'发送':'语音消息'" @click="sendable?submit():onBar({kind:'voice'})" @contextmenu.prevent="pop='mode'"><Transition name="tg-swap"><Icon :key="String(sendable)" :name="sendable?'send':'mic'" :size="22"/></Transition></button>
        </div>
        <Transition name="tg-tools">
        <div v-if="pop" :key="pop" class="tg-pop tg-control" :class="{'tg-toolbar':pop==='attach'}"
             role="group" :aria-label="pop==='attach'?'附件工具栏':'消息格式'" @click.capture="pickTool" @keydown.esc.stop="pop='';focusInput()">
          <template v-if="pop==='attach'">
            <button v-for="it in attachmentTools" :key="it.id" draggable="true" @dragstart="onDragStart(it.id)"
                    @dragover.prevent @drop.prevent.stop="onDropReorder(it.id,'bar')" @dragend="dragId=null"
                    @click="it.kind==='audioFile'?audioInput?.click():onBar(it)">
              <Icon :name="BAR_ICON[it.kind]||'page'" :size="18"/>{{it.kind==='audioFile'?'音频文件':it.label}}
            </button>
            <button :disabled="!!mic?.recording" @click="startAudio"><Icon name="mic" :size="18"/>录音</button>
            <button @click="formatting=!formatting" :aria-pressed="formatting"><Icon name="code" :size="18"/>格式工具</button>
            <button v-if="ctx.userbot" @click="aiOpen=!aiOpen"><Icon name="robot" :size="18"/>AI 助手</button>
            <template v-if="showCalls">
              <button type="button" class="tg-call-tool" :disabled="enablingCalls || !!ctx.calls.state.session" @click="startCall('voice')"><Icon name="callVoice" :size="18"/>语音通话</button>
              <button type="button" class="tg-call-tool" :disabled="enablingCalls || !!ctx.calls.state.session" @click="startCall('video')"><Icon name="callVideo" :size="18"/>视频通话</button>
            </template>
            <div class="tg-kinds" role="group" aria-label="发送为">
              <button v-for="it in messageKinds" :key="it.id" :aria-pressed="kind===Number(it.value)" @click="setMessageKind(it.value);focusInput()">{{it.label}}</button>
            </div>
            <button v-for="it in qrItems" :key="it.id" draggable="true" @dragstart="onDragStart(it.id)" @dragover.prevent @drop.prevent.stop="onDropReorder(it.id,'qr')" @dragend="dragId=null" @click="onBar(it)">{{it.label}}</button>
            <button v-if="quickreply" @click="addingQr=true"><Icon name="plus" :size="17"/>添加快捷回复</button>
          </template>
          <template v-if="pop==='mode'"><b>发送为…</b><button v-for="it in messageKinds" :key="it.id" @click="setMessageKind(it.value);pop=''">{{kind===Number(it.value)?'✓ ':''}}{{it.label}}</button></template>
          <template v-if="pop==='format'"><b>格式</b><button @click="formatText('code');pop=''">等宽</button><button @click="formatText('codeblock');pop=''">代码块</button></template>
        </div>
        </Transition>
      </template>
      <div v-if="!tgInline && !(tg && mic?.recording)" class="composer-footer" v-ui-editable="{ id: 'composer-toolbar', label: '输入框工具栏' }"><div class="bar-row">
        <button type="button" class="ghost tiny icon-btn" title="全屏输入" aria-label="全屏输入" @mousedown.prevent @click="toggleWriting(true)"><Icon name="expand" :size="18"/></button>
        <template v-for="it in primaryTools" :key="it.id">
          <div v-if="it.kind === 'audioFile'" class="composer-audio">
            <button type="button" class="ghost tiny icon-btn" title="语音消息" aria-label="语音消息" :aria-expanded="audioTools"
                    draggable="true" @click="onBar(it)" @dragstart="onDragStart(it.id)" @dragover.prevent @drop.stop="onDropReorder(it.id, 'bar')"><Icon name="mic" :size="17" /></button>
            <Transition name="composer-format">
              <div v-if="audioTools" class="composer-more-menu" @keydown.esc.stop="audioTools = false">
                <button type="button" :disabled="ctx.stickers?.state?.recording" @click="startAudio"><Icon name="mic" :size="16" />录音</button>
                <button type="button" @click="audioTools = false; audioInput?.click()"><Icon name="folder" :size="16" />选择音频文件</button>
              </div>
            </Transition>
          </div>
          <button v-else class="ghost tiny icon-btn" :title="it.label" :aria-label="it.label" draggable="true" @click="onBar(it)" @dragstart="onDragStart(it.id)" @dragover.prevent @drop.stop="onDropReorder(it.id,'bar')"><Icon :name="BAR_ICON[it.kind]||'page'" :size="17"/></button>
        </template>
        <CallToolbarButtons v-if="showCalls" :busy="enablingCalls || !!ctx.calls.state.session" @call="startCall" />
        <ThemedSelect class="composer-kind" label="消息格式" :model-value="kind" :options="messageKinds" @update:model-value="setMessageKind" />
        <button class="ghost tiny" aria-label="Markdown 格式工具" :aria-expanded="formatting" :class="{on:formatting}" @click="formatting=!formatting; moreTools=false"><Icon name="code" :size="17"/></button>
        <div class="composer-more"><button class="ghost tiny" aria-label="更多输入功能" :aria-expanded="moreTools" @click="moreTools=!moreTools; if (moreTools) formatting=false"><Icon name="plus" :size="17"/></button><Transition name="composer-format"><div v-if="moreTools" class="composer-more-menu" @keydown.esc.stop="moreTools=false"><button v-for="it in extraTools" :key="it.id" @click="onBar(it);moreTools=false"><Icon :name="BAR_ICON[it.kind]||'page'" :size="16"/>{{it.label}}</button><button v-for="it in qrItems" :key="it.id" draggable="true" @dragstart="onDragStart(it.id)" @dragover.prevent @drop.stop="onDropReorder(it.id,'qr')" @click="onBar(it);moreTools=false">{{it.label}}</button><input v-if="addingQr" v-model="qrNew" aria-label="快捷回复内容" @keydown.enter.prevent="qrAdd"/><button @click="addingQr?qrAdd():addingQr=true">{{addingQr?'保存快捷回复':'添加快捷回复'}}</button></div></Transition></div>
        <button v-if="ctx.userbot" class="ghost tiny ai-trigger" title="用户 Bot / AI" aria-label="用户 Bot / AI" :aria-expanded="aiOpen" :class="{active:aiOpen}" @click="aiOpen=!aiOpen">AI<span v-if="ctx.userbot.state.drafts[aiKey]" class="ai-dot"></span></button>
      </div><div class="send-row"><button v-ui-editable="'send-button'" aria-label="发送" :disabled="chat.state.sending||uploading||(!(kind === ContentType.text ? text : text.trim()) && !pending.length && !selectedInstruction)" @click="submit()"><Icon name="send" :size="16"/><span v-if="!inlineComposer">{{chat.state.sending||uploading?'发送中':'发送'}}</span></button></div></div>
      <div v-if="draft.remoteText!=null" class="draft-conflict" role="status">另一台设备修改了草稿<button @click="chat.drafts.useRemote(target)">采用云端</button><button @click="chat.drafts.keepLocal(target)">保留本机</button></div>
      <Transition name="voice-strip">
        <div v-if="tg && mic?.recording" class="voice-strip" role="group" aria-label="语音录制" @keydown.esc.stop="ctx.stickers.recordCancel()">
          <button type="button" title="取消录音" aria-label="取消录音" @click="ctx.stickers.recordCancel()"><Icon name="trash" :size="19"/></button>
          <span v-if="mic.micReady" class="voice-time" role="timer">{{elapsed}}</span>
          <span v-else role="status">等待麦克风…</span>
          <div class="voice-wave" aria-hidden="true">
            <i v-for="n in 48" :key="n" :style="{transform:'scaleY(' + (.1 + .9 * (mic.levels?.[n - 49 + mic.levels.length] || 0)) + ')'}"/>
          </div>
          <button type="button" class="voice-stop" :disabled="!mic.micReady" title="结束录音并加入待发送列表" aria-label="结束录音" @click="ctx.stickers.recordStop()"><span/></button>
        </div>
      </Transition>
      <span v-if="!tg && ctx.stickers?.state?.recording" class="rec-dot">录音中 {{ctx.stickers.state.seconds}}s <button type="button" @click="ctx.stickers.recordStop()">结束录音</button><button type="button" @click="ctx.stickers.recordCancel()">取消录音</button></span><span v-if="ctx.stickers?.state?.recordingVideo" class="rec-dot">录制中 {{ctx.stickers.state.videoSeconds}}s <button @click="ctx.stickers.recordVideoStop()">结束录制</button></span>

    </div>

    <ImageProperties v-if="propertiesAttachment" :file="propertiesAttachment.file" @close="propertiesAttachment = null" />
    <ImageEditor v-if="editing" :file="editing.file" :url="editing.url" :saving="applyingEdit"
                 @done="onEdited" @close="editing = null" />
  </UiNode>
</template>

<style scoped>
.composer .line .voice-strip { display:flex; align-items:center; gap:12px; width:100%; box-sizing:border-box; grid-column:1/-1; background:var(--tg-composer); color:var(--tg-primary); padding:6px 10px; border-radius:16px; font-size:14px; }
.voice-time { display:flex; align-items:center; gap:8px; font-variant-numeric:tabular-nums; }
.voice-time:before { content:""; width:9px; height:9px; background:#ff626b; border-radius:50%; animation:micPulse 1.3s ease-in-out infinite alternate; }
.voice-wave { display:flex; flex:1; gap:clamp(1px,.25vw,4px); align-items:center; justify-content:flex-end; min-width:0; overflow:hidden; }
.voice-wave:before,.voice-wave:after { content:""; flex:1 3 0; }
.voice-wave i { flex:1 1 5px; min-width:1px; max-width:6px; border-radius:4px; height:28px; background:var(--tg-link); transition:transform 80ms linear; }
.composer .voice-strip button { display:grid; place-items:center; width:38px; height:38px; flex:none; padding:0; border-radius:50%; color:var(--tg-secondary); background:transparent; transition:color .16s,background .16s,scale .14s; }
.composer .voice-strip button:hover { color:#ff727a; background:var(--tg-hover); }
.composer .voice-strip button.voice-stop { background:var(--tg-accent); }
.voice-stop span { width:14px; height:14px; border-radius:3px; background:white; }
.voice-stop:hover { filter:brightness(1.12); }
@keyframes micPulse { to { opacity:.42 } }
.voice-strip-enter-active,.voice-strip-leave-active { transition:opacity .16s, transform .18s ease-out; }
.voice-strip-enter-from,.voice-strip-leave-to { opacity:0; transform:translateY(5px); }
@media(prefers-reduced-motion:reduce) {
  .voice-time:before,.voice-strip,.voice-wave i { animation:none; transition:none }
}

.composer { z-index: 4; }
.composer-audio .composer-more-menu { inset-inline:8px auto; min-width:150px; max-width:calc(100% - 16px); }
.composer-audio .composer-more-menu button:not(.composer-kind) { width:100%; justify-content:flex-start; gap:8px; white-space:nowrap; }

.instruction-chip { display:flex; align-items:center; gap:8px; width:fit-content; max-width:100%; margin:6px 8px 0; padding:2px 4px 2px 10px; border-radius:8px; background:var(--acc-soft); color:var(--fg); }
.instruction-chip :is(span,small) { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.instruction-chip small { color:var(--fg2); }
.instruction-chip button { flex:none; }
.ai-wrap { position: relative; flex: 0 0 auto; }
.ai-detach{touch-action:none;cursor:grab!important}.ai-detach:active{cursor:grabbing!important}.ai-detached-notice{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:12px;color:var(--fg2)}.ai-detached-notice span{margin-right:auto}
.ai-trigger { position: relative; font-weight: 600; }
.ai-dot { position: absolute; width: 7px; height: 7px; border-radius: 50%; right: 2px; top: 2px; background: var(--acc); }
.ai-trigger.active { background: var(--acc-soft); color: var(--acc); border-color: var(--acc); }
.ai-menu { width: 100%; box-sizing: border-box; margin: 0 0 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--card); box-shadow: var(--shadow-sm, 0 2px 8px rgba(0,0,0,.05)); overflow: hidden; transform-origin: bottom center; }
.ai-strip-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ai-badge { display: grid; place-items: center; width: 30px; height: 30px; flex: 0 0 auto; border-radius: 8px; color: var(--acc); background: var(--acc-soft); }
.ai-info { display: flex; align-items: center; gap: 12px; flex: 1; min-width: 0; }
.ai-info strong { font-size: 13px; white-space: nowrap; }
.ai-status { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--fg2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ai-mode { max-width: 105px; min-height: 30px; border: 1px solid var(--line); border-radius: 7px; background: var(--card2); color: var(--fg); padding: 4px 6px; font: inherit; font-size: 12px; }
.ai-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
.ai-menu button { display: inline-flex; justify-content: center; align-items: center; gap: 5px; padding: 6px 10px; min-height: 30px; border: 1px solid var(--line); border-radius: 7px; background: var(--card2); color: var(--fg); cursor: pointer; font: inherit; font-size: 12px; white-space: nowrap; transition: background-color 140ms, border-color 140ms, transform 120ms; }
.ai-menu button:hover { border-color: var(--acc); background: var(--card); }
.ai-menu button:active { transform: scale(.98); }
.ai-menu button:disabled { opacity: .55; cursor: default; }
.ai-menu .ai-generate { background: var(--acc); color: var(--on-acc, #fff); border-color: transparent; }
.ai-menu .ai-generate:hover { background: var(--acc); filter: brightness(1.06); }
.ai-menu .ai-icon { padding: 6px; width: 30px; background: transparent; border-color: transparent; }
.ai-format-label { display: block; margin-top: 9px; font-size: 11px; color: var(--fg2); }
.ai-preview { margin: 9px 0 0; padding: 10px 12px; max-height: 112px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--fg); background: var(--card2); border-radius: 8px; font-size: 13px; line-height: 1.65; }
.ai-progress-area { display: flex; align-items: center; gap: 12px; margin-top: 9px; }
.ai-progress { position: relative; flex: 1; height: 3px; overflow: hidden; border-radius: 4px; background: var(--acc-soft); }
.ai-progress span { position: absolute; inset: 0 auto 0 0; width: 38%; border-radius: inherit; background: var(--acc); animation: ai-progress 1.4s ease-in-out infinite; }
.ai-elapsed { font-size: 11px; color: var(--fg2); white-space: nowrap; }
@keyframes ai-progress { from { transform: translateX(-105%); } to { transform: translateX(365%); } }
.ai-context { display: flex; gap: 12px; margin-top: 7px; font-size: 11px; color: var(--fg2); }
.ai-working { width: 10px; height: 10px; border-radius: 50%; border: 2px solid var(--line); border-top-color: var(--acc); animation: ai-spin 900ms linear infinite; flex-shrink: 0; }
.ai-strip-enter-active { transition: opacity 210ms ease, transform 240ms cubic-bezier(.2,.8,.2,1), max-height 240ms ease, margin 240ms ease, padding 240ms ease; max-height: 260px; }
.ai-strip-leave-active { transition: opacity 170ms ease, transform 190ms ease, max-height 210ms ease, margin 210ms ease, padding 210ms ease; max-height: 260px; pointer-events: none; }
.ai-strip-enter-from,.ai-strip-leave-to { opacity: 0; transform: translateY(7px); max-height: 0; margin-bottom: 0; padding-top: 0; padding-bottom: 0; }
@keyframes ai-spin { to { transform: rotate(360deg); } }
@media(max-width:760px) { .ai-info { align-items: flex-start; flex-direction: column; gap: 3px; }.ai-menu { padding: 9px; }.ai-badge { display: none; }.ai-strip-row { gap: 6px; flex-wrap: wrap; }.ai-status { max-width: 145px; }.ai-actions { gap: 3px; flex-wrap: wrap; }.ai-menu button { padding: 6px; } }
@media(prefers-reduced-motion:reduce) { .ai-strip-enter-active,.ai-strip-leave-active,.ai-menu button { transition: none; }.ai-working,.ai-progress span { animation: none; } }
.bar-row {
  display: flex; flex-wrap: nowrap; align-items: center; gap: 6px;
  margin-bottom: 8px; padding: 2px 0 4px;
  overflow-x: auto; overflow-y: hidden; max-width: 100%;
  scrollbar-width: none; -webkit-overflow-scrolling: touch;
}
.bar-row::-webkit-scrollbar { display: none; }
.bar-row > * { flex: 0 0 auto; }
.tiny { padding: 3px 10px; font-size: 12px; border-radius: 7px; }
/* 图标按钮必须零内边距，否则 grid 居中会被 padding 挤偏（实测偏 4px） */
.bar-row .icon-btn { padding: 0; }
.bar-row .on { background: var(--acc); color: #fff; border-color: transparent; }
.line { position: relative; display: flex; }
.line textarea { width: 100%; padding-bottom: 34px; }   /* 底部留出发送行空间 */
.send-row {
  position: absolute; right: 6px; bottom: 6px;
  display: flex; align-items: center; gap: 10px;
}
.send-row .hint { font-size: 11px; color: var(--fg2); }
.send-row button { height: 28px; padding: 0 18px; font-size: 13px; border-radius: 6px; }
.rec-dot { font-size: 12px; color: var(--err); flex: 0 0 auto; }

/* 顶边拖拽把手：一条细热区，hover 变强调色提示可拖 */
.resize-bar {
  position: absolute; left: 0; right: 0; top: -4px; height: 8px; cursor: ns-resize;
  background: transparent; z-index: 2; touch-action: none;
}
.resize-bar:hover, .resize-bar:active { background: color-mix(in srgb, var(--acc) 35%, transparent); }

/* @成员下拉（浮在输入区上方） */
.at-pop {
  position: absolute; left: 14px; bottom: 100%; margin-bottom: 6px; z-index: 76;
  width: min(280px, 80%); max-height: 240px; overflow: auto;
  background: var(--popover-bg, var(--card));
  backdrop-filter: saturate(180%) blur(22px);
  -webkit-backdrop-filter: saturate(180%) blur(22px);
  border: 1px solid var(--line); border-radius: 10px;
  box-shadow: var(--shadow-pop, var(--shadow)); padding: 4px;
}
:global(:root[data-economy='true']) .at-pop { background: var(--card); backdrop-filter: none; -webkit-backdrop-filter: none; }
.at-item {
  display: flex; align-items: center; gap: 8px; width: 100%; text-align: left;
  padding: 6px 9px; border: none; border-radius: 6px; background: none;
  color: var(--fg); font-size: 13px; cursor: pointer;
  transition: background-color 100ms ease, color 100ms ease;
}
.at-item img { width: 22px; height: 22px; border-radius: 6px; object-fit: cover; background: var(--card2); }
.at-item.on { background: var(--acc); color: var(--on-acc, #fff); }
.at-item.on .dim { color: rgba(255, 255, 255, .82); }

/* 待发送附件保留在一条可横向滚动的紧凑列表里。 */
.pending { display: flex; align-items: flex-start; gap: 6px; margin-bottom: 6px; overflow-x: auto; }
.pend {
  --preview-width: 48px;
  position: relative; flex: none; display: grid; grid-template-columns: var(--preview-width) minmax(0, 1fr);
  align-items: center; column-gap: 6px; width: 166px; padding: 3px;
  border: 1px solid var(--line); border-radius: 8px; background: var(--card2); overflow: hidden;
}
.pend:has(audio) { width:min(320px, 95%); grid-template-columns:minmax(0, 1fr); padding:6px; border-radius:14px; }
.pend audio { width:calc(100% - 24px); height:34px; }
.pend:has(audio) .pend-name { display:none; }
.pend:has(audio) .pend-info { padding:3px 8px 0; font-size:12px; color:var(--tg-link); }
.pend-video { --preview-width: 84px; width: 202px; }
.pend.err { border-color: var(--err); }
.pend img, .pend video, .pend-file { width: 100%; height: 44px; border-radius: 5px; }
.pend img, .pend video { display: block; object-fit: cover; }
.pend img { cursor: pointer; }
.pend-file { display: grid; place-items: center; color: var(--fg2); background: var(--card); }
.pend-details { display: grid; gap: 2px; }
.pend-name, .pend-err span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pend-name { padding-inline-end: 20px; font-size: 11px; }
.pend-info { display: flex; align-items: center; gap: 4px; color: var(--fg2); font-size: 10px; white-space: nowrap; }
.pend-properties, .pend-err button {
  display: inline-flex; align-items: center; gap: 2px; padding: 1px 4px; border: 1px solid var(--line);
  border-radius: 5px; color: var(--fg); background: var(--card); font-size: 10px;
}
.pend-properties:hover:enabled, .pend-err button:hover:enabled { background: var(--acc-soft); }
.pend-err {
  grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between;
  gap: 4px; margin-top: 2px; padding: 1px 2px; font-size: 10px; color: var(--err);
}
.pend-err button { flex: none; }
.pend-x {
  position: absolute; top: 3px; right: 3px; width: 20px; height: 20px; padding: 0;
  border-radius: 5px; background: var(--card); color: var(--fg2); font-size: 14px; line-height: 1;
  display: grid; place-items: center;
}
.pend-x:hover:enabled { background: var(--err); color: #fff; }
.pend-prog {
  position: absolute; left: 0; right: 0; bottom: 0; height: 14px;
  background: rgba(0, 0, 0, .65); display: flex; align-items: center; pointer-events: none;
}
.pend-prog .bar {
  position: absolute; left: 0; top: 0; bottom: 0; background: var(--acc); opacity: .8;
  transition: width .1s linear;
}
.pend-prog .spd {
  position: relative; width: 100%; text-align: center; font-size: 9.5px; color: #fff; line-height: 14px;
}
.composer{position:relative;background:var(--card);padding:10px 12px;border:0;border-top:1px solid var(--line);color:var(--fg)}
.composer .line {
  display: flex; flex-direction: column; background: var(--card2); border: 1px solid var(--line); border-radius: 10px;
  padding: 0; overflow: visible; transition: background-color 140ms cubic-bezier(.16,1,.3,1), border-color 140ms, box-shadow 140ms;
}
.composer .composer-completion { inset: auto auto calc(100% + 6px) 8px; z-index: 85; }
.composer .line:focus-within { background-color: var(--card); border-color: var(--acc); box-shadow: 0 0 0 3px var(--acc-soft); }
.composer .line textarea {
  display: block; flex: 0 0 auto; box-sizing: border-box; min-height: 50px;
  max-height: max(50px, min(300px, 38vh)); height: auto; width: 100%; resize: none;
  border: 0; border-radius: 10px; background: transparent; padding: 10px 13px;
  color: var(--fg); font-family: inherit; font-size: 13.5px; line-height: 1.6;
  overflow: auto; box-shadow: none; outline: none;
}
@supports (field-sizing: content) {
  .composer .line textarea { field-sizing: content; }
}
.composer .line textarea.has-manual-height { height: var(--composer-height) !important; }
.composer-footer{display:flex;align-items:center;gap:8px;padding:3px 8px 7px;min-width:0}.composer .bar-row{display:flex;align-items:center;gap:3px;margin:0;flex:1;min-width:0;flex-wrap:wrap}.composer .bar-row button:not(.composer-kind){width:28px;height:28px;padding:5px;border:0;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;background:transparent;color:var(--fg2);transition:background-color 120ms cubic-bezier(.16,1,.3,1),color 120ms,transform 120ms}.composer .bar-row button:not(.composer-kind):hover{background:var(--acc-soft);color:var(--fg)}.composer .bar-row button.on{background:var(--acc);color:var(--on-acc,#fff)}.composer button:active{transform:scale(.96)}.composer :focus-visible:not(textarea){outline:2px solid var(--acc);outline-offset:1px}.composer button:disabled{opacity:.45;cursor:default}.composer-kind{font-family:inherit;font-size:11.5px;border:0;border-radius:6px;background:transparent;color:var(--fg2);max-width:88px;padding:4px;min-width:0}.send-row{position:static;display:flex;align-items:center;gap:7px;flex-shrink:0}.send-row button{display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 12px;border:0;background:var(--acc);color:var(--on-acc,#fff);border-radius:7px;font-size:12.5px;font-weight:550;box-shadow:inset 0 1px 0 rgba(255,255,255,.16)}.composer-format{min-height:32px;padding:3px 4px 5px;position:relative;z-index:10}.composer-format-enter-active,.composer-format-leave-active{transition:opacity .15s cubic-bezier(.16,1,.3,1),transform .15s cubic-bezier(.16,1,.3,1),max-height .15s;max-height:220px}.composer-format-leave-active{pointer-events:none}.composer-format-enter-from,.composer-format-leave-to{opacity:0;transform:translateY(4px);max-height:0;overflow:hidden}.composer-more{position:static}.composer-more-menu{position:absolute;bottom:calc(100% + 8px);inset-inline:4px;z-index:80;max-height:min(280px,38dvh);overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;border:1px solid var(--line);background:var(--popover-bg,var(--card));backdrop-filter:saturate(180%) blur(22px);-webkit-backdrop-filter:saturate(180%) blur(22px);border-radius:10px;padding:4px;box-shadow:var(--shadow-pop,var(--shadow))}.composer .bar-row .composer-more-menu button{display:flex;width:100%;justify-content:flex-start;gap:8px;font-size:12.5px;min-height:30px;height:auto;padding:5px 9px;color:var(--fg);text-align:left;overflow-wrap:anywhere}.composer .bar-row .composer-more-menu button:hover{background:var(--acc);color:var(--on-acc,#fff)}.composer-more-menu input{width:100%;box-sizing:border-box;margin:2px 0}.draft-conflict{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:11.5px;padding:6px 10px;color:var(--fg2)}.draft-conflict button{font-size:11px;padding:3px 7px}.composer-more-menu input{max-width:100%}@media(max-width:650px){.composer{padding:7px}.composer-footer{gap:3px;padding-inline:5px}.composer .bar-row{gap:1px}.composer .bar-row button:not(.composer-kind){width:27px}.composer-kind{max-width:72px}.send-row button{padding:0 9px}.composer .line textarea{font-size:14px}}@media(prefers-reduced-motion:reduce){.composer *{transition:none!important;animation:none!important}}
</style>

<style scoped>
.composer .line.inline-composer{margin-right:34px;display:grid;grid-template-columns:40px minmax(0,1fr) 44px;align-items:center;gap:4px;position:relative;overflow:visible}
.inline-composer .instruction-chip,.inline-composer .draft-conflict,.inline-composer .rec-dot{grid-column:1/-1;grid-row:1}
.composer .inline-composer textarea{grid-column:2;grid-row:2;min-width:0;min-height:42px;padding:10px 6px;line-height:22px}
.inline-composer .inline-tools{grid-column:1;grid-row:2;color:var(--fg2);width:38px;height:38px;border-radius:50%;display:grid;place-items:center;border:none;background:transparent;padding:0}
.inline-composer .inline-tools:is(:hover,[aria-expanded=true]){color:var(--acc);background:var(--acc-soft)}
.inline-composer .composer-footer{grid-row:2;grid-column:3;padding:0;justify-content:center}
.inline-composer .send-row button{width:38px;height:38px;padding:0;border-radius:50%;justify-content:center}
.inline-composer .bar-row{display:none;position:absolute;bottom:calc(100% + 8px);inset-inline:0;z-index:80;background:var(--card);box-shadow:var(--shadow);padding:8px;border-radius:12px;border:1px solid var(--line)}
.inline-composer.expanded-tools .bar-row{display:flex;animation:yh-design-rise .16s ease-out}
@media(prefers-reduced-motion:reduce){.inline-composer.expanded-tools .bar-row{animation:none}}
</style>

<style scoped>
dialog.write-dialog:not([open]) {display:none!important}
dialog.write-dialog[open] {display:flex!important;flex-direction:column;gap:10px;position:fixed;inset:0;width:100vw!important;height:100dvh!important;max-width:none!important;max-height:none!important;margin:0;padding:16px clamp(12px,5vw,100px);box-sizing:border-box;border:0;border-radius:0;background:var(--card);color:var(--fg);animation:yh-write-in .16s ease-out}
.write-dialog header,.write-dialog footer,.write-dialog button {display:flex;align-items:center;gap:10px}
.write-dialog strong {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.write-dialog small {color:var(--fg2)}
.write-dialog footer {justify-content:space-between}
.write-dialog button {transition:background .15s,transform .12s}
.write-dialog footer button {background:var(--acc);color:var(--on-acc,white);border:0;padding:9px 16px;border-radius:10px}
.write-dialog :deep(.editor-tools) {flex:0 0 32px;z-index:2}
.write-area {flex:1;min-height:0;position:relative;border-block:1px solid var(--line)}
.composer .line dialog.write-dialog .write-area :is(textarea,pre) {position:absolute!important;inset:0!important;grid-area:auto!important;field-sizing:fixed!important;width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;box-sizing:border-box!important;white-space:pre-wrap!important;overflow-wrap:anywhere!important;word-break:normal!important;font:16px/1.8 ui-monospace,Consolas,monospace!important;letter-spacing:normal!important;font-variant-ligatures:none;tab-size:v-bind(codeIndent);border:0!important;padding:16px 6px!important;margin:0!important;background:transparent!important;color:var(--fg);caret-color:var(--fg);overflow:auto;scrollbar-width:none}
.write-area pre {pointer-events:none}
.write-md textarea {-webkit-text-fill-color:transparent}
.write-md textarea::placeholder {-webkit-text-fill-color:var(--fg2)}
.write-md :deep(.md-marker),.write-md :deep(.md-token){color:var(--link,var(--acc))}
.write-dialog .write-area .composer-completion {inset:auto auto 6px 6px}
@keyframes yh-write-in {from{opacity:.5;translate:0 8px}}
@media(prefers-reduced-motion:reduce){dialog.write-dialog[open]{animation:none}}
</style>
