<script setup lang="ts">
import { onWindowInterruption } from '../core/window-interruption'
import { frameStyle } from '../ui-system/tracks'
import UiNode from '../ui-system/UiNode.vue'
import { uiEditable as vUiEditable } from '../ui-system/runtime'
/**
 * 聊天主区域：标题栏 + 消息列表 + 输入区。
 *
 * 标题栏右侧的按钮来自：
 *   · chat.slot('chat-header-extra')  —— 插件插槽（如 commands 的「指令」入口）
 *   · ⋮ 菜单 —— 看板 / 成员 / 记录 / 显示其他…（展开后是完整功能表）
 *
 * ⚠️ 消息菜单的定位交给 MessageMenu 自己算（优先弹在消息上方并夹回视口），
 *    这里只传锚点矩形，不要自己算 left/top，算错过一次（菜单跑到屏幕外）。
 */
import { inject, ref, onUnmounted, nextTick, watch, computed, reactive, type ObjectDirective } from 'vue'
import { CHAT_TYPE_LABEL } from '../core/util'
import TransferTray from './TransferTray.vue'
import HistoryBoundary from './HistoryBoundary.vue'
import MessageItem from './MessageItem.vue'
import MessageMenu from './MessageMenu.vue'
import SelectionBar from './SelectionBar.vue'
import Composer from './Composer.vue'
import BoardDock from './BoardDock.vue'
import GroupVoiceRooms from './GroupVoiceRooms.vue'
import Icon from '../console/components/Icon.vue'

import {useTg, memberColor} from '../core/tg'
const ctx = inject<any>('ctx')
const tg = useTg(ctx)
const chat = ctx.chat
const props = defineProps<{ detached?: boolean }>()
const box = ref<HTMLElement | null>(null)
const emit = defineEmits<{ (e: 'toggle-sidebar'): void }>()

const cur = computed(() => chat.state.current)
const mention = computed(() => chat.mentionSummary ?? { count: 0, more: false })

/** 消息流：相邻消息间隔 > 5 分钟时插入时间分隔胶囊（QQ 式） */
import CallToolbarButtons from './CallToolbarButtons.vue'
const excerpt=ref('')
const hiddenIds=ref<string[]>([])
const hiddenKey=computed(()=>['tg.hidden',ctx.auth?.state.user?.id,cur.value?.type,cur.value?.id].join(':'))
watch(hiddenKey,key=>{try{hiddenIds.value=JSON.parse(localStorage.getItem(key)||'[]')}catch{hiddenIds.value=[]}},{immediate:true})
async function hideLocal(ids:string[]){
  const key=hiddenKey.value
  if (!await ctx.ui.confirm('仅在此设备的会话中删除这 '+ids.length+' 条消息？') || key!==hiddenKey.value) return
  for(const id of ids)ctx.uiSystem?.notify('message.deleted',id)
  hiddenIds.value=[...new Set([...hiddenIds.value,...ids])]
  localStorage.setItem(key,JSON.stringify(hiddenIds.value))
  chat.clearSelection()
}
const details=ref<any>({})
watch([cur,tg],([c,active],_,cleanup)=>{
  details.value={}
  if(!active || !c || c.type!==2)return
  const ac=new AbortController()
  cleanup(()=>ac.abort())
  if(!ctx.api?.groupInfo)return
  ctx.api.groupInfo(c.id,{timeout:5000,signal:ac.signal}).then((data:any)=>{if(!ac.signal.aborted) details.value=data}).catch(()=>{})
},{immediate:true})
const subtitle=computed(()=>{
  const c={...cur.value,...details.value}
  if(c.type===2) return (Number.isFinite(c.headcount)?Number(c.headcount).toLocaleString('en-US')+' 位成员':'群聊')+(c.onlineCount!=null?'，'+c.onlineCount+' 人在线':'')
  if(c.type===3)return '机器人'
  return c.online?'在线':c.lastOnline?'最后上线于 '+clock(c.lastOnline):'在线状态未知'
})
const clock=(ts:number)=>new Date(ts).toTimeString().slice(0,5)
const pendingCount=ref(0)
const hiddenSet=computed(()=>new Set(hiddenIds.value))
const flow = computed(() => {
  const out: Array<{ t: 'div'; ts: number; id: string } | { t: 'msg'; msg: any; joined?:boolean; next?:boolean; previousGap?:number;nextGap?:number;samePrevious?:boolean;sameNext?:boolean;quoted?:boolean }> = []
  const engine=ctx.uiSystem?.rules?.value
  const quotes=engine?new Set(chat.state.messages.map((m:any)=>m.quoteId||m.content?.quote_msg_id)):null
  let previous:any
  let last = 0, dayStart=0, dayEnd=0
  for (const m of ctx.transfers?.aggregate(chat.state.messages || [], cur.value) || chat.state.messages || []) {
    if (hiddenSet.value.has(m.id)) continue
    if (m.ts && (!last || (tg.value ? m.ts<dayStart || m.ts>=dayEnd : m.ts-last>300000))) {
      if(tg.value) {
        const date=new Date(m.ts)
        dayStart=date.setHours(0,0,0,0)
        dayEnd=date.setHours(24,0,0,0)
      }
      out.push({ t: 'div', ts: m.ts, id: 'div-' + m.id })
    }
    const prev=out[out.length-1]
    const joined=!!((tg.value||engine) && prev?.t==='msg' && m.senderId && prev.msg.senderId===m.senderId && Math.abs(m.ts-last)<=(engine?.groupInterval??60000) && prev.msg.type!==9 && m.type!==9 && !prev.msg.recalled && !m.recalled)
    if(joined && prev.t==='msg') prev.next=true
    const row:any={t:'msg',msg:m,joined}
    if(engine){
      row.quoted=quotes.has(m.id)
      if(previous){
        previous.nextGap=row.previousGap=Math.abs(m.ts-previous.msg.ts)
        previous.sameNext=row.samePrevious=!!m.senderId&&previous.msg.senderId===m.senderId
      }
      previous=row
    }
    out.push(row)
    if (m.ts) last = m.ts
  }
  return out
})

// Long histories keep light placeholders and mount message bodies around the viewport.
const virtualHistory = computed(() => typeof IntersectionObserver === 'function' && flow.value.length > 55)
const historyRows = new Map<string, HTMLElement>()
const nearbyRows = reactive(new Set<string>())
const openRows = reactive(new Set<string>())
const playingRows = reactive(new Set<string>())
const rowHeights = new Map<string, number>()
let rowObserver: IntersectionObserver | undefined
const vHistoryRow: ObjectDirective<HTMLElement, string> = {
  mounted(el, { value: id }) {
    historyRows.set(id, el)
    rowObserver?.observe(el)
  },
  beforeUnmount(el, { value: id }) {
    rowObserver?.unobserve(el)
    if (historyRows.get(id) !== el) return
    historyRows.delete(id)
    nearbyRows.delete(id)
    openRows.delete(id)
    playingRows.delete(id)
    rowHeights.delete(id)
  },
}
function rememberRowHeight(id: string) {
  const row = historyRows.get(id)
  if (row?.firstElementChild) rowHeights.set(id, row.getBoundingClientRect().height)
}
function keepHistoryRow(id: string, active: boolean) {
  if (active) openRows.add(id)
  else if (openRows.has(id)) { rememberRowHeight(id); openRows.delete(id) }
}
function onPlayback(e: Event, id: string) {
  const row = e.currentTarget as HTMLElement
  if (Array.from(row.querySelectorAll('audio, video')).some(media => !(media as HTMLMediaElement).paused)) playingRows.add(id)
  else if (playingRows.has(id)) { rememberRowHeight(id); playingRows.delete(id) }
}
function renderHistoryRow(id: string) {
  return !virtualHistory.value || nearbyRows.has(id) || openRows.has(id)
    || playingRows.has(id) || chat.state.locateId === id
}
const HISTORY_OVERSCAN = 560
watch(virtualHistory, enabled => {
  const viewport = box.value?.getBoundingClientRect()
  if (!enabled || !viewport) return
  for (const [id, row] of historyRows) {
    const rect = row.getBoundingClientRect()
    if (row.firstElementChild) rowHeights.set(id, rect.height)
    if (rect.bottom >= viewport.top - HISTORY_OVERSCAN && rect.top <= viewport.bottom + HISTORY_OVERSCAN) nearbyRows.add(id)
  }
})
watch([box, virtualHistory], ([element, enabled]) => {
  rowObserver?.disconnect()
  rowObserver = undefined
  if (!element || !enabled) return
  const observer = new IntersectionObserver(entries => {
    if (rowObserver !== observer || box.value !== element) return
    // Mounting previously unseen messages changes estimated heights above the reader.
    // Preserve the visible row across the whole batch, including native scroll anchoring.
    const anchor = entries.some(e => e.isIntersecting && e.boundingClientRect.top < (e.rootBounds?.top ?? 0) + HISTORY_OVERSCAN) ? captureReadingAnchor(element) : undefined
    let changed = false
    for (const entry of entries) {
      const row = entry.target as HTMLElement
      const id = row.dataset.historyId!
      if (historyRows.get(id) !== row) continue
      if (entry.isIntersecting) {
        if (!nearbyRows.has(id)) { nearbyRows.add(id); changed = true }
      } else if (nearbyRows.delete(id)) {
        if (row.firstElementChild) rowHeights.set(id, entry.boundingClientRect.height)
        changed = true
      }
    }
    if (!changed) return
    if (tg.value) void nextTick(floatAvatar)
    if (locateAnchor) void nextTick(alignLocatedRow)
    else if (chat.atBottom?.() && !loadingTop && !chat.state.jumpedAway) toBottom()
    else restoreReadingAnchor(anchor)
  }, { root: element, rootMargin: HISTORY_OVERSCAN + 'px 0px' })
  rowObserver = observer
  for (const row of historyRows.values()) observer.observe(row)
}, { flush: 'post' })

/* ---- 右键菜单状态 ---- */
/** 右上角「⋮」菜单 */
const moreOpen = ref(false)
// ⋮ 菜单已全展开，无需折叠态
const moreBtn = ref<HTMLElement | null>(null)
/** ⋮ 菜单 fixed 定位：贴在按钮左下，夹回视口内（Teleport 到 body 后不再被 dock 压住） */
const morePos = ref<Record<string, string>>({})
function toggleMore() {
  if (moreOpen.value) { closeMore(); return }
  const r = moreBtn.value?.getBoundingClientRect()
  if (r) {
    const w = 170
    morePos.value = {
      top: Math.max(8, Math.min(r.bottom + 6, window.innerHeight - 400)) + 'px',
      left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) + 'px',
    }
  }
  moreOpen.value = true
}
function pick(what: 'board' | 'members' | 'tags' | 'search' | 'info' | 'disk' | 'all' | 'settings' | 'chatbg') {
  moreOpen.value = false
  if (what === 'settings') { ctx.group?.toggle(); return }        // 群设置抽屉
  if (what === 'chatbg') { ctx.charbg?.openDialog?.(); return }   // 聊天背景（原来指向的主题页压根没实现）
  ctx.group?.setDockTab(what as any)                              // 其余都是全屏群界面里的页签
}
const headerAction = computed(() => {
  if (props.detached || !cur.value || !ctx.group) return
  if (tg.value) return 'settings'
  const action = ctx.uiSystem?.interactions.value?.chatHeaderClick
  return action === 'details' && cur.value.type === 2 ? 'info' : action === 'search' ? 'search' : undefined
})
function closeMore() { moreOpen.value = false }

const menu = reactive({ open: false, x: 0, y: 0, msg: null as any, items: [] as any[], image: undefined as string | undefined, anchor: null as any })

/**
 * 打开消息菜单。
 * anchor 是消息（或右键点）的矩形，交给 MessageMenu 决定弹在上方还是下方、
 * 以及怎么夹回视口里 —— 避免直接在左侧弹出被切掉。
 */
function openMenu(p: { msg: any; x: number; y: number; anchor?: any; avatar?: boolean; image?: string }) {
  const selection=window.getSelection()
  const row=selection?.anchorNode?.parentElement?.closest<HTMLElement>('.message-row')
  excerpt.value=row && row.dataset.mid===String(p.msg.id) && row.contains(selection?.focusNode || null) ? String(selection).trim().slice(0,2000) : ''
  menu.msg = p.msg; menu.x = p.x; menu.y = p.y
  menu.anchor = p.anchor || null
  menu.image = p.image
  menu.items = chat.menuOf('message', { msg: p.msg, image: p.image })
  if(excerpt.value) menu.items.unshift({id:'excerpt',label:'引用选中文字'})
  if(tg.value) {
    menu.items=menu.items.map((it:any)=>({...it,label:({'msg.select':'选择','msg.copy':'复制','msg.reply':'回复'} as any)[it.id]||it.label}))
  }
  if(tg.value) menu.items.push({id:'local-delete',label:'删除（本机）'})
  if (p.avatar && cur.value?.type === 2 && p.msg.senderId && !p.msg.right && p.msg.senderType !== 3) {
    menu.items.unshift({ id: 'avatar.mention', label: '@他' })
  }
  menu.open = true
}
function closeMenu() { menu.open = false }

async function pickMenu(item: any) {
  // ⚠️ menu 是 reactive 对象不是 ref！之前写成 menu.value.msg 拿到的是 undefined，
  //    导致所有消息菜单动作（撤回/引用/转发/编辑/复制）全都拿着空 msg 去执行 → 全废。
  const msg = menu.msg
  closeMenu()
  if(item.id==='excerpt' || (excerpt.value && item.id==='msg.reply')) return chat.setReply(msg,excerpt.value)
  if(item.id==='local-delete')return hideLocal([msg.id])
  if (item.id === 'avatar.mention') {
    ctx.emit('composer/mention', { id: msg.senderId, name: msg.sender })
    return
  }
  try { await chat.run(item.id, { msg, image: menu.image, chat: chat.state.current, ids: chat.state.selected.slice() }) }
  catch (e: any) { ctx.ui?.toast('操作失败：' + e.message, 'error') }
}

/** 引用和通知共用 chat.locate；这里只负责等 DOM 就绪并高亮。 */
function jumpTo(mid: string) {
  if (cur.value && mid) chat.locate(cur.value, mid)
}
let locateAnchor: string | undefined
const settlingLocate = ref(false)
let settleTimer: ReturnType<typeof setTimeout> | undefined
function clearLocateAnchor() {
  clearTimeout(settleTimer)
  locateAnchor = undefined
  settlingLocate.value = false
}
let historyScrollArmed = true
function alignLocatedRow() {
  if (!locateAnchor || chat.state.locateId !== locateAnchor) return
  const viewport = box.value
  const row = historyRows.get(locateAnchor)
  if (!viewport || !row?.firstElementChild) return
  const rect = row.getBoundingClientRect()
  const offset = rect.top - viewport.getBoundingClientRect().top - (viewport.clientHeight - rect.height) / 2
  if (Math.abs(offset) >= 1) viewport.scrollTop += offset
}
function armHistoryScroll() {
  clearLocateAnchor()
  historyScrollArmed = true
}
function onHistoryWheel(event: WheelEvent) {
  armHistoryScroll()
  // Wheel arrives before the native scroll event. Cancel queued bottom-follow now.
  if (event.deltaY < 0) {
    bottomRequest++
    chat.setAtBottom?.(false)
    showJump.value = true
  }
  if (event.deltaY < 0 && box.value && box.value.scrollTop < 40) onScroll()
}
function seekLocated(mid: string) {
  scrollIntent++
  clearFlash()
  clearLocateAnchor()
  historyScrollArmed = false
  const current = chat.state.current
  const request = ++jumpRequest
  const seek = (tries = 12) => {
    if (unmounted || request !== jumpRequest || chat.state.current !== current || chat.state.locateId !== mid) return
    const row = historyRows.get(mid)
    const el = row?.firstElementChild as HTMLElement | undefined
    if (el) {
      locateAnchor = mid
      settlingLocate.value = true
      settleTimer = setTimeout(clearLocateAnchor, 450)
      alignLocatedRow()
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(alignLocatedRow)
      el.classList.add('flash')
      flashed = el
      flashTimer = setTimeout(clearFlash, 2000)
      return
    }
    if (tries > 0) setTimeout(() => seek(tries - 1), 80)
    else ctx.ui?.toast?.('消息已加载，但列表尚未完成定位，请重试', 'warn')
  }
  nextTick(() => seek())
}

function toBottom() {
  if (chat.state.jumpedAway) return
  armHistoryScroll()
  const current = chat.state.current
  // A sent message supersedes a pending history-page position restoration.
  const intent = ++scrollIntent
  const request = ++bottomRequest
  nextTick(() => {
    if (intent === scrollIntent && request === bottomRequest && box.value && chat.state.current === current && !chat.state.jumpedAway) {
      box.value.scrollTop = box.value.scrollHeight
      chat.setAtBottom?.(true)
      showJump.value = false
    }
  })
}

/** 搜索跳转历史后一键回最新：重载最新消息并滚到底 */
async function backLatest() {
  const current = chat.state.current
  chat.state.jumpedAway = false
  showJump.value = false
  await chat.loadMessages()
  if (chat.state.current === current) toBottom()
}

/** 滚动时上报「是否贴底」：新消息/轮询刷新只在贴底时自动滚，翻历史不被打断 */
let loadingTop: { element: HTMLElement; current: any; intent: number } | undefined
let scrollIntent = 0
let bottomRequest = 0
const showJump = ref(false)
watch(showJump,v=>{if(!v)pendingCount.value=0})
watch(()=>chat.state.messages.at(-1), (m,prev)=>{if(showJump.value && prev && m && !m.right && m.ts>prev.ts)pendingCount.value++})
// The browser handles the position. Only reveal a hidden group avatar
// when its row crosses the bottom of the viewport. Never read a transformed image.
let edgeRow: HTMLElement | undefined
let stickyFrame = 0
function floatAvatar() {
  if (stickyFrame) return
  stickyFrame = requestAnimationFrame(() => {
    stickyFrame = 0
    const viewport = box.value
    let next: HTMLElement | undefined
    if (viewport && tg.value && cur.value?.type === 2) {
      const bottom = viewport.getBoundingClientRect().bottom - 14
      // Most frames stay within the same group. A jump uses the ordered
      // row boxes, including placeholders, instead of walking the mounted set.
      const prev=edgeRow?.parentElement===viewport ? edgeRow.getBoundingClientRect() : undefined
      if(prev && prev.top<bottom && prev.bottom>=bottom && edgeRow?.classList.contains('continues')) next=edgeRow
      else {
        const candidate=rowAt(viewport,bottom,true)
        if(candidate instanceof HTMLElement && candidate.classList.contains('continues') &&
            candidate.getBoundingClientRect().top<bottom) next=candidate
      }
    }
    if (next === edgeRow) return
    edgeRow?.classList.remove('at-scroll-edge')
    next?.classList.add('at-scroll-edge')
    edgeRow = next
  })
}
watch(flow,()=>{ if(tg.value) floatAvatar() },{flush:"post"})
watch([box,tg], ([el,active],_,cleanup)=>{
  if (!el || !active) return
  const observer = new ResizeObserver(floatAvatar)
  observer.observe(el)
  floatAvatar()
  cleanup(()=>{ observer.disconnect(); edgeRow?.classList.remove('at-scroll-edge'); edgeRow=undefined })
},{flush:'post'})
function onScroll() {
  if (tg.value) floatAvatar()
  const el = box.value
  if (!el || (chat.state.loadingMsgs && !chat.state.jumpedAway)) return
  const atBottom = !chat.state.jumpedAway && el.scrollHeight - el.scrollTop - el.clientHeight < 40
  chat.setAtBottom?.(atBottom)
  showJump.value = !atBottom
  if (!historyScrollArmed || chat.state.locatingId || el.scrollTop >= 40 || !chat.state.hasMore || chat.state.loadingMore || loadingTop) return
  const request = { element: el, current: chat.state.current, intent: scrollIntent }
  loadingTop = request
  void Promise.resolve(chat.loadMore()).finally(() => {
    if (loadingTop !== request) return
    loadingTop = undefined
    if (request.intent !== scrollIntent && chat.atBottom?.() && !chat.state.jumpedAway) toBottom()
  })
}

function firstVisibleRow(element: HTMLElement) {
  return rowAt(element,element.getBoundingClientRect().top)
}
function rowAt(element: HTMLElement, top: number, includeBottom=false) {
  const rows = element.children
  let low = 0, high = rows.length
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    const bottom=rows[mid].getBoundingClientRect().bottom
    if (bottom < top || (!includeBottom && bottom===top)) low = mid + 1
    else high = mid
  }
  return rows[low]
}

function captureReadingAnchor(element: HTMLElement) {
  const row = firstVisibleRow(element)
  if (!row) return
  return { element, row, top: row.getBoundingClientRect().top,
    current: chat.state.current, intent: scrollIntent }
}
function restoreReadingAnchor(anchor: ReturnType<typeof captureReadingAnchor>) {
  if (!anchor) return
  void nextTick(() => {
    const { element, row, current, intent, top } = anchor
    if (unmounted || current !== chat.state.current || intent !== scrollIntent
      || box.value !== element || !element.contains(row) || locateAnchor) return
    const drift = row.getBoundingClientRect().top - top
    if (Math.abs(drift) >= 0.5) element.scrollTop += drift
  })
}

// Only animate a new tail. Virtual remounts and history prepends keep their positions.
watch([flow, cur], async ([rows, current], [before, oldCurrent]) => {
  const design = ctx.uiSystem?.design.value
  const customTracks = !!(design?.interactions?.desktopControls && design.motion?.enabled && design.tracks)
  if (design && design.motion?.enabled === false) return
  if (current !== oldCurrent || chat.state.loadingMsgs || chat.state.locateId || !box.value ||
      document.documentElement.dataset.economy === 'true' ||
      (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) return
  const start = before.length
  if (rows.length <= start || rows.length - start > 8) return
  const last = before[start-1], anchor = rows[start-1]
  if (start && (last.t !== 'msg' || anchor.t !== 'msg' || last.msg.id !== anchor.msg.id)) return
  await nextTick()
  if (cur.value !== current || !box.value) return
  for (const row of rows.slice(start)) {
    if (row.t !== 'msg') continue
    const el = historyRows.get(row.msg.id)
    if (!el || !el.animate) continue
    if (customTracks) {
      const track = design.tracks?.[row.msg.right ? 'outgoing' : 'incoming']
      if (!track?.frames || !track.duration) continue
      el.animate(track.frames.map(frame => ({ ...frameStyle(frame),
        transformOrigin: row.msg.right ? 'right bottom' : 'left bottom' })),
        { duration:track.duration, easing:track.easing })
    } else {
      el.animate(
        [
          { opacity: 0.45, transform: 'translateY(4px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 150, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      )
    }
  }
}, { flush: 'post' })

// Snapshot immediately before the prepend so scrolling during the request still works.
watch(flow, (rows, previous) => {
  const request = loadingTop
  if (!request || request.current !== chat.state.current || request.intent !== scrollIntent) return
  const first = previous[0]
  if (!first || !rows.length) return
  const keyOfRow = (row: typeof first) => row.t === 'div' ? row.id : row.msg.id
  if (keyOfRow(first) === keyOfRow(rows[0])) return
  const { element } = request
  const anchor = firstVisibleRow(element)
  if (!anchor) return
  const before = anchor.getBoundingClientRect().top
  nextTick(() => {
    if (unmounted || request.intent !== scrollIntent || request.current !== chat.state.current
      || box.value !== element || !element.contains(anchor)) return
    // The browser may already have anchored the scroll. Only compensate the remaining drift.
    element.scrollTop += anchor.getBoundingClientRect().top - before
  })
}, { flush: 'pre' })

/** 时间分隔胶囊文案：今天/昨天/日期 + 时分 */
function fmtDiv(ts: number) {
  const d = new Date(ts)
  const now = new Date()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const sameDay = d.toDateString() === now.toDateString()
  const yest = new Date(now.getTime() - 86400000)
  if(tg.value) return sameDay?'今天':d.toDateString()===yest.toDateString()?'昨天':(d.getMonth()+1)+'月'+d.getDate()+'日'
  if (sameDay) return hm
  if (d.toDateString() === yest.toDateString()) return `昨天 ${hm}`
  if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
}
const off = ctx.on('chat/scroll-bottom', toBottom)
// Composer expansion, its fade animation and attachment decoding can resize the viewport
// after the first nextTick. Follow only while the reader still intends to stay at the bottom.
let sizeObserver: ResizeObserver | undefined
watch(box, (element) => {
  sizeObserver?.disconnect()
  if (element && typeof ResizeObserver !== 'undefined') {
    sizeObserver = new ResizeObserver(() => {
      if (locateAnchor) alignLocatedRow()
      else if (chat.atBottom?.() && !chat.state.jumpedAway && !loadingTop) toBottom()
    })
    sizeObserver.observe(element)
  }
}, { flush: 'post' })
watch(cur, armHistoryScroll, { flush: 'sync' })
const offLocate = ctx.on('chat/locate', seekLocated)
let unmounted = false
let jumpRequest = 0
let flashed: HTMLElement | null = null
let flashTimer: ReturnType<typeof setTimeout> | undefined
function clearFlash() {
  clearTimeout(flashTimer)
  flashed?.classList.remove('flash')
  flashed = null
}
function dismissLocate(event?: Event) {
  if (event?.target instanceof Element && event.target.closest('.row.locate')) return
  jumpRequest++
  clearLocateAnchor()
  chat.state.locateId = null
  clearFlash()
}
const offDoc = () => closeMore()
onWindowInterruption(() => { closeMenu(); closeMore() })
const onEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') { closeMore(); closeMenu(); dismissLocate() } }
// 捕获阶段执行：引用块、头像和侧栏按钮即使 stopPropagation 也不会漏掉。
// 先清旧定位再由本次引用点击建立新定位，避免刚跳转就被同一次点击清除。
document.addEventListener('click', dismissLocate, { capture: true })
document.addEventListener('click', offDoc)
document.addEventListener('keydown', onEscape)
onUnmounted(() => {
  unmounted = true
  if(stickyFrame)cancelAnimationFrame(stickyFrame)
  sizeObserver?.disconnect()
  rowObserver?.disconnect()
  rowObserver = undefined
  off()
  offLocate()
  clearFlash()
  clearLocateAnchor()
  document.removeEventListener('click', dismissLocate, { capture: true })
  document.removeEventListener('click', offDoc)
  document.removeEventListener('keydown', onEscape)
})
watch(cur, () => { loadingTop = undefined; jumpRequest++; clearFlash(); closeMore(); closeMenu(); showJump.value = false; toBottom() })
watch(() => chat.state.locateId, (mid) => { if (mid) seekLocated(mid) }, { immediate: true, flush: 'post' })
</script>

<template>
  <UiNode id="chat-header" label="会话标题栏" tag="header" home="chat-main" class="chat-header">
    <template v-if="tg && chat.state.selecting">
      <b style="flex:1">已选 {{chat.state.selected.length}} 条</b>
      <details class="tg-selection"><summary aria-label="其他多选操作">⋮</summary><div class="tg-pop"><button v-for="item in chat.menuOf('selection').filter((i:any)=>!['sel.forward','sel.cancel'].includes(i.id))" :key="item.id" @click="chat.run(item.id,{})">{{item.label}}</button></div></details>
      <button class="ghost" @click="chat.run('sel.forward',{})">转发</button><button class="ghost" @click="hideLocal(chat.state.selected.slice())">删除</button><button class="ghost" @click="chat.clearSelection()">取消</button>
    </template><template v-else>
    <button v-if="!props.detached" class="ghost small only-mobile"  title="会话列表" @click="emit('toggle-sidebar')">
      <Icon name="menu" :size="17" />
    </button>
    <div class="head-main" :class="{ actionable: headerAction }" :role="headerAction ? 'button' : undefined" :tabindex="headerAction ? 0 : undefined"
         @click="headerAction && pick(headerAction)" @keydown.enter="headerAction && pick(headerAction)" @keydown.space="headerAction && pick(headerAction)">
      <div class="t">
        <span class="nm">{{ cur?.name || '未选择会话' }}</span>
        <span class="s" v-if="cur">{{tg?subtitle:CHAT_TYPE_LABEL[cur.type]+' · '+cur.id}}</span>
      </div>
    </div>
    <div class="head-side" v-if="!props.detached && ctx.ws && ctx.ws.state.status !== 'online'">
      <!-- 重连中只给一个小黄点 + 悬浮提示，不再占按钮位刷屏（点击可手动重连） -->
      <span class="dot wait" :title="'连接状态：' + ctx.ws.state.status + '（点击重连）'"
            style="cursor:pointer" @click="ctx.ws.reconnect()"></span>
    </div>
    <!-- 搜索跳转到历史后：顶栏常驻「回到最新」入口（滚不动也能回） -->
    <button v-if="chat.state.jumpedAway" class="ghost small back-latest" @click="backLatest">
      <Icon name="down" :size="13" /> 回到最新
    </button>

    <!-- 插件插槽：其他插件可以往这里塞自己的组件 -->
    <component v-for="(sl, i) in ctx.chat?.slotsOf?.('chat-header-extra') || []" :key="'h' + i"
               :is="sl.component" v-bind="sl.props || {}" />

    <!-- ⋮ 更多：看板 / 成员 / 群标签 / 记录 / 群设置
         Teleport 到 body + fixed 定位：dock 抽屉(z75)打开时菜单不再被压住 -->
    <CallToolbarButtons v-if="tg && cur?.type===1 && !props.detached && ctx.calls?.supported" :busy="!!ctx.calls.state.session" @call="ctx.emit('tg-call',$event)"/>
    <button v-if="cur && !props.detached && ctx.group && ctx.uiSystem?.interactions.value?.showChatSearch" class="ghost header-search" title="搜索聊天记录" aria-label="搜索聊天记录" @click="pick('search')"><Icon name="search" :size="21"/></button>
    <button v-if="tg && cur && !props.detached" class="ghost tg-profile" title="资料栏" @click="pick('settings')">▥</button>
    <div class="more-wrap" v-if="cur">
      <button ref="moreBtn" class="ghost small more-btn" title="更多" aria-label="更多操作" :aria-expanded="moreOpen" @click.stop="toggleMore">⋮</button>
      <Teleport to="body">
        <Transition name="mac-pop">
          <div v-if="moreOpen" v-ui-editable="{ id: 'more-menu', label: '聊天更多菜单' }" class="more-menu" :style="morePos" @click.stop>
            <template v-if="tg && cur.type===2 && ctx.calls?.supported"><button class="more-item" v-for="kind in ['voice','video']" :key="kind" @click="closeMore();ctx.emit('tg-call',kind)">{{kind==='voice'?'语音通话':'视频通话'}}</button></template>
            <button class="more-item" @click="pick('board')"><Icon name="page" :size="14" /> 看板</button>
            <button class="more-item" v-if="cur.type === 2" @click="pick('members')"><Icon name="user" :size="14" /> 成员</button>
            <button class="more-item" @click="pick('search')"><Icon name="search" :size="14" /> 聊天记录</button>
            <button class="more-item" v-if="cur.type === 2" @click="pick('info')"><Icon name="page" :size="14" /> 群资料</button>
            <button class="more-item" v-if="cur.type === 2" @click="pick('disk')"><Icon name="folder" :size="14" /> 群文件</button>
            <button class="more-item" v-if="cur.type === 2" @click="pick('tags')"><Icon name="check" :size="14" /> 群标签</button>
            <button class="more-item" v-if="cur.type === 2" @click="pick('all')"><Icon name="search" :size="14" /> 全部看板</button>
            <button class="more-item" @click="pick('chatbg')"><Icon name="palette" :size="14" /> 聊天背景</button>
            <button v-if="ctx.userbot" class="more-item" @click="closeMore(); ctx.userbot.open(cur)"><Icon name="robot" :size="14" /> 用户 Bot / AI 设置</button>
            <button class="more-item" @click="pick('settings')"><Icon name="settings" :size="14" /> {{ cur.type === 2 ? '群设置' : '会话设置' }}</button>
          </div>
        </Transition>
      </Teleport>
    </div>
  </template></UiNode>

  <GroupVoiceRooms v-if="!props.detached && cur?.type === 2 && ctx.calls?.state.enabled && ctx.api?.groupVoiceRooms" :group-id="String(cur.id)" />
  <SelectionBar v-if="cur" />
  <div v-if="chat.state.locatingId" class="locate-status" role="status">正在定位消息{{ chat.state.locatePages ? ' · 已查找 ' + chat.state.locatePages + ' 页历史' : '…' }} <button class="ghost small" @click="chat.cancelLocate()">取消定位</button></div>

  <div v-if="!cur" class="empty">
    <div>
      <Icon name="chat" :size="30" aria-hidden="true" />
      <div>从左侧选择一个会话开始聊天</div>
      <div class="small dim" style="margin-top: 6px">右键消息可引用 / 转发 / 撤回 / 多选</div>
    </div>
  </div>

  <UiNode v-else :key="cur.type + ':' + cur.id" id="messages" label="消息区域" home="chat-main" :accepts="false" class="message-viewport">
    <div class="chat-wallpaper" aria-hidden="true" :style="ctx?.charbg?.bgStyleOf?.(cur.id)" />
    <div ref="box" class="messages" :class="{ 'locating-history': settlingLocate }" @wheel.passive="onHistoryWheel" @pointerdown="armHistoryScroll" @keydown="armHistoryScroll" @click="closeMenu(); closeMore()" @scroll.passive="onScroll">
      <template v-for="f in flow" :key="f.t === 'div' ? f.id : f.msg.id">
        <div v-if="f.t === 'div'" class="sys time-div"><span>{{ fmtDiv(f.ts) }}</span></div>
        <HistoryBoundary v-else :id="f.msg.id" :visible="renderHistoryRow" v-slot="{ mounted }">
        <div v-history-row="f.msg.id" class="history-row" :class="{joined:f.joined,continues:f.next,group:cur.type===2}"  :data-history-id="f.msg.id"
             :style="mounted ? undefined : { height: (rowHeights.get(f.msg.id) ?? 64) + 'px' }"
             @play.capture="onPlayback($event, f.msg.id)" @pause.capture="onPlayback($event, f.msg.id)"
             @ended.capture="onPlayback($event, f.msg.id)">
          <MessageItem v-if="mounted" :msg="f.msg" :flow="ctx.uiSystem?.rules?.value ? f : undefined"
                       @menu="openMenu" @quote-jump="jumpTo" @keep-mounted="keepHistoryRow(f.msg.id, $event)" />
        </div>
        </HistoryBoundary>
      </template>
      <div v-if="chat.state.loadingMsgs" class="sys">加载中…</div>
    </div>
    <div v-if="chat.state.hasMore && chat.state.loadingMore" class="load-more" role="status">
      <span class="sys">加载历史中…</span>
    </div>
    <div class="chat-jumps">
      <Transition name="jump-mention">
        <button v-if="mention.count || mention.more || chat.state.findingMention" class="jump-mention"
                :disabled="chat.state.findingMention || !!chat.state.locatingId"
                :aria-busy="chat.state.findingMention"
                :aria-label="mention.count ? `跳转到 @ 我的消息，${mention.count} 条待查看` : '跳转到 @ 我的消息'"
                @click="chat.jumpToMention()">
          <span>{{ chat.state.findingMention ? '查找中…' : '@ 我的消息' }}</span>
          <span v-if="mention.count > 1 && !chat.state.findingMention" class="mention-count" aria-hidden="true">{{ mention.count }}</span>
        </button>
      </Transition>
      <Transition name="jump-mention">
        <button v-if="showJump" class="jump-latest" title="回到最新" aria-label="回到最新" @click="chat.state.jumpedAway ? backLatest() : toBottom()">
          <Icon name="down" :size="16" /><b v-if="tg && pendingCount">{{pendingCount}}</b>
        </button>
      </Transition>
    </div>
  </UiNode>

  <BoardDock v-if="cur" />

  <component v-for="(sl, i) in ctx.chat?.slotsOf?.('chat-before-composer') || []" :key="'bc' + i"
             :is="sl.component" v-bind="sl.props || {}" />

  <TransferTray />
  <Composer v-if="cur" :key="cur.type + ':' + cur.id" :detached="props.detached" />

  <component v-for="(sl, i) in ctx.chat?.slotsOf?.('global') || []" :key="'g' + i"
             :is="sl.component" v-bind="sl.props || {}" />

  <MessageMenu v-if="menu.open" :items="menu.items" :x="menu.x" :y="menu.y" :anchor="menu.anchor"
                 @pick="pickMenu" @close="closeMenu" />
</template>

<style scoped>
.locate-status { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:7px 14px; font-size:12px; color:var(--fg); background:var(--card2); border-bottom:1px solid var(--line); animation:locate-in 150ms cubic-bezier(.16,1,.3,1); }
@keyframes locate-in { from { opacity:0; transform:translateY(-3px); } to { opacity:1; transform:none; } }
.head-main.actionable,.header-search{cursor:pointer;transition:color .14s,opacity .14s}.head-main.actionable:hover,.header-search:hover{color:var(--acc)}.head-main.actionable:active{opacity:.76}
.head-main { flex: 1; min-width: 0; }
.head-main .t { display: flex; align-items: baseline; gap: 8px; min-width: 0; flex-wrap: nowrap; }
.head-main .t .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.head-main .t .s { flex: 0 0 auto; white-space: nowrap; font-variant-numeric: tabular-nums; }
.head-side { display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--fg2); }
.chat-wallpaper{position:absolute;inset:0;pointer-events:none;border-radius:inherit;background-image:var(--wallpaper,none);background-size:cover;background-position:center;filter:blur(var(--wallpaper-blur,0px));opacity:.9}
.message-viewport > .messages{position:relative;z-index:1;background:transparent}
.message-viewport > .messages::before{display:none}
.message-viewport { display: flex; flex: 1; min-height: 0; position: relative; }
.messages.locating-history { overflow-anchor:none; }
.history-row { display: flex; flex-direction: column; flex: 0 0 auto; min-width: 0; }
.load-more { position: absolute; inset: 8px 0 auto; display: flex; justify-content: center; pointer-events: none; }
.chat-jumps { position: absolute; inset: auto 16px 12px auto; z-index: 5; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; pointer-events: none; }
.chat-jumps > button { pointer-events: auto; }
.chat-jumps .jump-latest { position: static; margin: 0; }
.jump-mention { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 4px 11px; border: 1px solid var(--line); border-radius: 9px; background: var(--popover-bg, var(--card)); backdrop-filter: saturate(180%) blur(18px); color: var(--acc); font-size: 12.5px; font-weight: 550; box-shadow: var(--shadow-sm, 0 2px 8px rgba(0,0,0,.08)); transition: background-color 140ms cubic-bezier(.16,1,.3,1), border-color 140ms, transform 140ms cubic-bezier(.16,1,.3,1); }
.jump-mention:hover:not(:disabled) { background: var(--card); border-color: var(--acc); transform: translateY(-1px); }
.jump-mention:active:not(:disabled) { transform: scale(.97); }
.jump-mention:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
.mention-count { border-radius: 6px; padding: 1px 5px; background: var(--acc-soft); color: var(--acc); font-size: 11px; font-variant-numeric: tabular-nums; }
.jump-mention-enter-active, .jump-mention-leave-active { transition: opacity 150ms cubic-bezier(.16,1,.3,1), transform 150ms cubic-bezier(.16,1,.3,1); }
.jump-mention-enter-from, .jump-mention-leave-to { opacity: 0; transform: translateY(5px) scale(.96); }
@media (prefers-reduced-motion: reduce) {
  .jump-mention, .jump-mention-enter-active, .jump-mention-leave-active, .locate-status { transition: none; animation: none; }
}
.more-wrap { position: relative; }
.more-btn {
  font-size: 16px; line-height: 1; padding: 0; width: 28px; height: 28px;
  display: inline-flex; align-items: center; justify-content: center;
  flex: 0 0 28px; border-radius: 7px; border-color: transparent; background: transparent;
}
.more-btn:hover { background: var(--card2); border-color: transparent; }
.more-menu {
  /* Teleport 到 body：fixed 定位 + z 78（高于 dock 抽屉 75，低于对话框 80+） */
  position: fixed; z-index: 78; min-width: 176px;
  background: var(--popover-bg, var(--card));
  backdrop-filter: saturate(180%) blur(22px);
  -webkit-backdrop-filter: saturate(180%) blur(22px);
  border: 1px solid var(--line); border-radius: 10px;
  box-shadow: var(--shadow-pop, var(--shadow)); padding: 4px;
  max-height: calc(100vh - 16px); overflow-y: auto;
}
:global(:root[data-economy='true']) .more-menu {
  background: var(--card);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}
.more-item {
  display: flex; align-items: center; gap: 8px; width: 100%; text-align: left;
  background: transparent; color: var(--fg); font-weight: 450; font-size: 13px;
  padding: 6px 10px; border: 0; border-radius: 6px;
  transition: background-color 100ms ease, color 100ms ease;
}
.more-item:hover, .more-item:focus-visible { background: var(--acc); color: var(--on-acc, #fff); outline: none; }
.chat-header button { font-size: 12px; }
/* 多选态下不要因为点击消息而关掉菜单 */
.messages { position: relative; }
</style>
