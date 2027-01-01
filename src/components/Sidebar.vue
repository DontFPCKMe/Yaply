<script setup lang="ts">
import { onWindowInterruption } from '../core/window-interruption'
/**
 * 左侧会话列表（含本地分组）。
 *
 * 关键点：
 *   · 数据源是 chat.filtered() —— 注意它是**函数**，要调用；漏了括号会一条会话都不显示
 *   · 分组完全存本地 localStorage（云湖没有分组接口）
 *   · 「未读」样式走 .has-unread（名字加重 + 小圆点），不再用整块红底，减少颜色噪音
 *   · 点头像 = 看自己的资料（走 group.openProfile）
 *   · 右键会话 = 分组菜单（替代旧的 window.prompt 交互）
 */
import { uiEditable as vUiEditable } from '../ui-system/runtime'
import { inject, computed, ref, reactive, watch, onUnmounted } from 'vue'
import { fallbackAvatar } from '../core/util.js'
import { resUrl } from '../core/res.js'
import { rankSearchResults } from '../core/search'
import { openChatWindow, supportsChatWindows } from '../core/chat-window'
import Icon from '../console/components/Icon.vue'
import ConversationItem from './ConversationItem.vue'
import VirtualRows from './VirtualRows.vue'
import CreateGroupForm from './CreateGroupForm.vue'


const ctx = inject<any>('ctx')

const openNavigation = inject<() => void>('openNavigationDrawer', undefined)
const auth = ctx.auth
const chat = ctx.chat

const list = computed(() => chat.filtered())
const emit = defineEmits<{ (e: 'open'): void }>()
function open(c: any) {
  if (performance.now() < suppressOpenUntil) return
  emit('open')
  chat.open(c)
}

const nativeWindows = supportsChatWindows()
const dragDrop = ref<HTMLElement>()
const detaching = ref(false), overDetach = ref(false)
let stopDetach: (() => void) | undefined
let suppressOpenUntil = -Infinity
function startConversationDrag(conversation: any, start: PointerEvent) {
  if (!nativeWindows || start.button !== 0 || start.pointerType === 'touch') return
  stopDetach?.()
  const row = start.currentTarget as HTMLElement
  const pointer = start.pointerId
  const inTarget = (event: PointerEvent) => {
    const area = dragDrop.value?.getBoundingClientRect()
    return !!area && event.clientX >= area.left && event.clientX <= area.right
      && event.clientY >= area.top && event.clientY <= area.bottom
  }
  const move = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return
    if (!(event.buttons & 1) || !row.isConnected) { stop(); return }
    if (!detaching.value) {
      if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 10) return
      detaching.value = true
      try { row.setPointerCapture(pointer) } catch { stop(); return }
      closeMenu()
    }
    overDetach.value = inTarget(event)
  }
  const stop = () => {
    if (detaching.value) suppressOpenUntil = performance.now() + 180
    detaching.value = overDetach.value = false
    if (row.hasPointerCapture(pointer)) row.releasePointerCapture(pointer)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', cancel)
    row.removeEventListener('lostpointercapture', cancel)
    window.removeEventListener('keydown', escape)
    stopDetach = undefined
  }
  const end = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return
    const outside = event.clientX < 0 || event.clientY < 0 || event.clientX >= innerWidth || event.clientY >= innerHeight
    const dropped = detaching.value && (outside || inTarget(event))
    stop()
    if (dropped) void openChatWindow(ctx, conversation)
  }
  const cancel = (event: PointerEvent) => { if (event.pointerId === pointer) stop() }
  const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') stop() }
  stopDetach = stop
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', cancel)
  row.addEventListener('lostpointercapture', cancel)
  window.addEventListener('keydown', escape)
}
onUnmounted(() => stopDetach?.())

/* ---- 全局搜索（Enter 触发 /v1/search/home-search：人/群/机器人混合结果） ---- */
const GS_TYPE: Record<number, string> = { 1: '用户', 2: '群聊', 3: '机器人' }
const searchFocused = ref(false)
const searchBox = ref<HTMLInputElement>()
const searchBack = computed(() => ctx.uiSystem?.interactions.value?.desktopControls &&
  (searchFocused.value || !!chat.state.keyword))
function leaveSearch() {
  chat.state.keyword = ''
  searchFocused.value = false
  searchBox.value?.blur()
}
const gsResults = ref<any[]>([])
let gsRequest = 0
watch(() => chat.state.keyword, () => { gsRequest++; gsResults.value = [] }, { flush: 'sync' })
onUnmounted(() => { gsRequest++ })
async function globalSearch() {
  const request = ++gsRequest
  const w = chat.state.keyword.trim()
  if (!w) { gsResults.value = []; return }
  try {
    const d = await ctx.api.homeSearch(w)
    if (request !== gsRequest) return
    // 返回结构按类别分组，摊平成一列（带 type）
    const out: any[] = []
    for (const key of ['users', 'groups', 'bots']) {
      for (const it of d[key] || []) out.push({ ...it, type: key === 'users' ? 1 : key === 'groups' ? 2 : 3 })
    }
    gsResults.value = rankSearchResults(out, w).slice(0, 8)
  } catch (e: any) {
    if (request === gsRequest) ctx.ui?.toast?.('搜索失败：' + e.message, 'error')
  }
}
function gsPick(r: any) {
  gsRequest++
  gsResults.value = []
  if (r.type === 2) open({ id: r.id, type: 2, name: r.name, avatar: r.avatar })
  else if (r.type === 3) open({ id: r.id, type: 3, name: r.name, avatar: r.avatar })
  else ctx.group?.openProfile?.(r)   // 用户 → 资料面板
}

/* ---------------- 会话分组（本地，存 localStorage） ---------------- */
// 注意：filtered 是函数，必须调用 —— 之前少个括号导致侧栏一条会话都不显示
const pinTab = ref<'unpinned' | 'pinned'>('unpinned')
const searching = computed(() => !!chat.state.keyword.trim())
const sections = computed(() => chat.sections(list.value, pinTab.value))
const visibleCount = computed(() => sections.value.pinned.length + sections.value.active.length + sections.value.ungrouped.length +
  sections.value.groups.reduce((sum: number, g: any) => sum + g.items.length, 0))
const sidebarRows = computed(() => {
  const row = (c: any) => ({ key: c.type + ':' + c.id, conversation: c, group: null })
  const { active, groups, ungrouped } = sections.value
  return [
    ...active.map(row),
    ...groups.flatMap((group: any) => [
      { key: 'group:' + group.id, conversation: null, group },
      ...(chat.isCollapsed(group.id) ? [] : group.items.map(row)),
    ]),
    ...ungrouped.map(row),
  ]
})
const pinnedCount = computed(() => list.value.filter((c: any) => chat.isPinned(c.id)).length)

/* ---- 右键会话 → 分组菜单（夹回视口，避免菜单出屏） ---- */
const menu = reactive({ open: false, x: 0, y: 0, conv: null as any })
const menuGroupInput = ref('')
function openMenu(c: any, e: MouseEvent) {
  menu.conv = c
  menu.x = Math.min(e.clientX, window.innerWidth - 180)
  menu.y = Math.min(e.clientY, Math.max(8, window.innerHeight - 360))
  menu.open = true
}
function closeMenu() { menu.open = false; menuGroupInput.value = '' }
// 点菜单外任意处关闭
const offDoc = () => closeMenu()
watch(() => menu.open, (v, _, cleanup) => {
  if (!v) return
  const timer = setTimeout(() => document.addEventListener('click', offDoc), 0)
  cleanup(() => { clearTimeout(timer); document.removeEventListener('click', offDoc) })
})
function assignTo(groupId: string) {
  if (menu.conv) chat.assignTo(menu.conv.id, groupId)
  closeMenu()
}
function createAndAssign() {
  const n = menuGroupInput.value.trim()
  if (!n) return
  chat.addGroup(n)
  const g = chat.groups.groups.find((x: any) => x.name === n)
  if (g && menu.conv) chat.assignTo(menu.conv.id, g.id)
  closeMenu()
}
/** 置顶/取消置顶（本地排序） */
function togglePin() {
  if (menu.conv) chat.togglePin(menu.conv.id)
  closeMenu()
}
/** 免打扰开关（本地：不计未读角标） */
function toggleMute() {
  if (menu.conv) chat.toggleMute(menu.conv.id)
  closeMenu()
}
/** 复制群号/会话 ID（QQ 式右键项） */
async function copyId() {
  const c = menu.conv
  closeMenu()
  if (!c) return
  try { await navigator.clipboard.writeText(String(c.id)); ctx.ui?.toast?.('已复制 ' + c.id, 'success') }
  catch { ctx.ui?.toast?.('复制失败（浏览器拒绝剪贴板）', 'error') }
}
/** 标记未读（本地持久角标，打开会话时清除） */
function markUnread() {
  const c = menu.conv
  closeMenu()
  if (!c) return
  chat.markUnread(c.id)
}
/** 删除会话（本地隐藏，不删云端记录；二次确认防误触） */
async function delConv() {
  const c = menu.conv
  closeMenu()
  if (!c) return
  if (!(await ctx.ui.confirm('删除会话', `从列表删除「${c.name}」？\n（仅本地隐藏，聊天记录仍在云端）`, { danger: true }))) return
  chat.hideConv(c.id)
}

/** 点自己的头像 → 打开自己的详细资料 */
function openMe() {
  const u = auth.state.user
  if (u) ctx.group?.openProfile?.({ id: u.id, name: u.name, avatar: u.avatar })
}

const plusOpen = ref(false)
const openNew = () => { plusOpen.value = true }
window.addEventListener('yh-new-chat',openNew)
onUnmounted(()=>window.removeEventListener('yh-new-chat',openNew))
const offPlus = () => { plusOpen.value = false }
onWindowInterruption(() => { stopDetach?.(); closeMenu(); offPlus() })
watch(plusOpen, (open) => {
  if (open) document.addEventListener('click', offPlus)
  else document.removeEventListener('click', offPlus)
})
onUnmounted(() => document.removeEventListener('click', offPlus))
const addActions = {
  friend: { label: '加好友', icon: 'user', idLabel: '对方 ID', type: 1 },
  join: { label: '加群聊', icon: 'contacts', idLabel: '群号', type: 2 },
  bot: { label: '加机器人', icon: 'robot', idLabel: '机器人 ID', type: 3 },
} as const
type AddAction = keyof typeof addActions
const dlg = reactive({ kind: '' as '' | 'group' | AddAction, fid: '', msg: '', busy: false })
const addAction = computed(() => dlg.kind && dlg.kind !== 'group' ? addActions[dlg.kind] : null)
function plusPick(kind: 'group' | AddAction) {
  plusOpen.value = false
  dlg.kind = kind
}
function closeDlg() {
  if (dlg.busy) return
  dlg.kind = ''; dlg.fid = ''; dlg.msg = ''
}
async function dlgOk() {
  const action = addAction.value
  if (dlg.busy || !action) return
  const id = dlg.fid.trim()
  if (!(action.type === 2 && id === 'big') && (!/^\d{1,32}$/.test(id) || /^0+$/.test(id))) {
    ctx.ui?.toast?.(`请填写有效的${action.idLabel}`, 'warn')
    return
  }
  dlg.busy = true
  try {
    await ctx.social.apply(id, action.type, dlg.msg.trim())
    void ctx.social.loadBook()
    dlg.busy = false
    closeDlg()
  } catch { /* The social service shows the upstream error. */ }
  finally { dlg.busy = false }
}
</script>

<template>
  <div class="sidebar">
    <div v-ui-editable="{ id: 'conversation-profile', label: '会话列表账号区' }" class="me">
      <img class="me-av" :src="auth.state.user?.avatar ? resUrl(auth.state.user.avatar) : fallbackAvatar(auth.state.user?.name)" alt=""
           title="查看我的资料" @click="openMe"
           @error="(e: any) => (e.target.src = fallbackAvatar(auth.state.user?.name))" />
      <div class="info">
        <div class="name">{{ auth.state.user?.name }}</div>
        <div class="sub">ID {{ auth.state.user?.id }}</div>
      </div>
      <div class="plus-wrap">
        <button class="plus-btn" title="新建会话" aria-label="创建群聊 / 添加联系人" :aria-expanded="plusOpen" @click.stop="plusOpen = !plusOpen" @keydown.esc="offPlus">
          <Icon name="plus" :size="16" />
        </button>
        <Transition name="mac-pop">
          <div v-if="plusOpen" class="plus-menu" @click.stop @keydown.esc="offPlus">
            <button class="pm-item" @click="plusPick('group')"><Icon name="contacts" :size="15" /> 创建群聊</button>
            <button v-for="(action, key) in addActions" :key="key" class="pm-item" @click="plusPick(key)"><Icon :name="action.icon" :size="15" /> {{ action.label }}</button>
          </div>
        </Transition>
      </div>
    </div>

    <Transition name="mac-modal">
      <div v-if="dlg.kind" class="dlg-mask" @click.self="closeDlg" @keydown.esc="closeDlg">
        <div class="dlg-box" role="dialog" aria-modal="true" :aria-label="addAction?.label || '创建群聊'">
          <div class="dlg-title">{{ addAction?.label || '创建群聊' }}</div>
          <CreateGroupForm v-if="dlg.kind === 'group'" @created="closeDlg" @cancel="closeDlg" />
          <form v-else-if="addAction" @submit.prevent="dlgOk">
            <input v-model="dlg.fid" class="dlg-input" :placeholder="addAction.idLabel" :aria-label="addAction.idLabel" inputmode="numeric" maxlength="32" :disabled="dlg.busy" autofocus />
            <textarea v-model="dlg.msg" class="dlg-input" placeholder="验证消息（可选）" aria-label="验证消息" rows="2" :disabled="dlg.busy"></textarea>
            <div class="dlg-foot">
              <button type="button" class="ghost tiny" :disabled="dlg.busy" @click="closeDlg">取消</button>
              <button type="submit" class="primary tiny" :disabled="dlg.busy">{{ dlg.busy ? '提交中…' : '确定' }}</button>
            </div>
          </form>
        </div>
      </div>
    </Transition>

    <!-- 插槽：chat-sidebar-top -->
    <component v-for="(sl, i) in ctx.chat?.slotsOf?.('chat-sidebar-top') || []" :key="'st' + i"
               :is="sl.component" v-bind="sl.props || {}" />

    <div v-ui-editable="{ id: 'conversation-search', label: '会话搜索区' }" class="search" :class="{ 'has-drawer': ctx.uiSystem?.interactions.value?.navigation === 'drawer' }">
      <button v-if="openNavigation && ctx.uiSystem?.interactions.value?.navigation === 'drawer'" class="ghost sidebar-menu"  :class="{ returning: searchBack }" :title="searchBack ? '退出搜索' : '打开导航'" :aria-label="searchBack ? '退出搜索' : '打开导航'" @pointerdown.prevent @click="searchBack ? leaveSearch() : openNavigation()">
        <svg v-if="ctx.uiSystem?.interactions.value?.desktopControls" class="menu-lines" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <path d="M3 6H21"/><path d="M3 12H21"/><path d="M3 18H21"/>
        </svg><Icon v-else name="menu" :size="20"/></button>
      <input v-ui-editable="{ id: 'conversation-search-input', label: '搜索会话' }" v-model="chat.state.keyword" ref="searchBox" @focus="searchFocused = true" @blur="searchFocused = false" @keydown.esc="ctx.uiSystem?.interactions.value?.desktopControls && !$event.isComposing && leaveSearch()" placeholder="搜索会话…" @keyup.enter="globalSearch" />
      <!-- 全局搜索结果（/v1/search/home-search：人/群/机器人混合） -->
      <Transition name="mac-pop">
        <div v-if="gsResults.length" class="gs-pop">
          <button v-for="r in gsResults" :key="r.id + r.type" class="gs-item" @click="gsPick(r)">
            <img :src="r.avatar ? resUrl(r.avatar) : fallbackAvatar(r.name)" alt="" />
            <span>{{ r.name }}</span>
            <em class="dim small">{{ GS_TYPE[r.type] || '' }}</em>
          </button>
        </div>
      </Transition>
    </div>

    <div v-if="chat.groups.pinMode === 'tabs' && !searching" class="pin-tabs" role="tablist" aria-label="置顶会话">
      <button id="pin-tab-unpinned" role="tab" :aria-selected="pinTab === 'unpinned'" aria-controls="conversation-list"
              :class="{ on: pinTab === 'unpinned' }" @click="pinTab = 'unpinned'">未置顶对话 <em>{{ list.length - pinnedCount }}</em></button>
      <button id="pin-tab-pinned" role="tab" :aria-selected="pinTab === 'pinned'" aria-controls="conversation-list"
              :class="{ on: pinTab === 'pinned' }" @click="pinTab = 'pinned'">置顶对话 <em>{{ pinnedCount }}</em></button>
    </div>

    <!-- 会话分组（本地）：有分组时按分组渲染，可折叠 -->
    <div v-if="sections.groups.length" class="grp-bar">
      <button v-for="g in sections.groups" :key="g.id" class="grp-chip"
              :class="{ on: !chat.isCollapsed(g.id) }" @click="chat.toggleCollapse(g.id)">
        {{ g.name }} <em>{{ g.items.length }}</em>
      </button>
    </div>

    <ul id="conversation-list" class="convs">
      <li v-if="sections.pinned.length" class="pinned-section">
        <button v-ui-editable="{ id: 'pinned-conversations-toggle', label: '置顶会话折叠按钮' }" class="pinned-toggle" :aria-expanded="!chat.groups.pinnedCollapsed" aria-controls="pinned-conversations"
                :aria-label="chat.groups.pinnedCollapsed ? '展开置顶会话' : '折叠置顶会话'" @click="chat.togglePinnedCollapse()">
          <Icon name="chevronDown" :size="16" :class="{ folded: chat.groups.pinnedCollapsed }" />
          <span>{{ chat.groups.pinnedCollapsed ? sections.pinned.length + ' 个置顶会话' : '折叠置顶会话' }}</span>
          <span v-if="chat.groups.pinnedCollapsed && sections.pinned.some((c: any) => c.unread > 0)" class="pinned-unread">有未读</span>
        </button>
        <div class="pinned-fold" :class="{ folded: chat.groups.pinnedCollapsed }" :inert="chat.groups.pinnedCollapsed">
          <ul id="pinned-conversations">
            <VirtualRows :items="sections.pinned" :item-key="c => c.type + ':' + c.id" :estimate="56" spacer-tag="li" scroll-root=".convs" v-slot="{ item: c, measure }">
              <ConversationItem :ref="measure" :c="c" @open="open" @menu="openMenu" @drag="startConversationDrag" />
            </VirtualRows>
          </ul>
        </div>
      </li>
      <VirtualRows :items="sidebarRows" :item-key="row => row.key" :estimate="56" spacer-tag="li" v-slot="{ item: row, measure }">
        <li v-if="row.group" :ref="measure" class="grp-head" @click="chat.toggleCollapse(row.group.id)">
          <span class="tri">{{ chat.isCollapsed(row.group.id) ? '▸' : '▾' }}</span>{{ row.group.name }}
          <em>{{ row.group.items.length }}</em>
          <span class="grow"></span>
          <button class="ghost tiny" title="删除分组" @click.stop="chat.removeGroup(row.group.id)">×</button>
        </li>
        <ConversationItem v-else :ref="measure" :c="row.conversation" @open="open" @menu="openMenu" @drag="startConversationDrag" />
      </VirtualRows>
      <li v-if="!visibleCount" class="hint">
        {{ chat.state.loadingConvs ? '加载中…' : searching ? '没有匹配的会话' : chat.groups.pinMode === 'tabs' && pinTab === 'pinned' ? '暂无置顶对话' : '暂无会话' }}
      </li>
    </ul>

    <Transition name="detach-drop">
      <div v-if="detaching" ref="dragDrop" class="conversation-detach-drop" :class="{ over: overDetach }">
        <Icon name="expand" :size="16" />拖到这里打开独立窗口
      </div>
    </Transition>

    <!-- 插槽：chat-sidebar-bottom -->
    <component v-for="(sl, i) in ctx.chat?.slotsOf?.('chat-sidebar-bottom') || []" :key="'sb' + i"
               :is="sl.component" v-bind="sl.props || {}" />

    <!-- 右键菜单：置顶 / 免打扰 / 移动到分组 / 删除（建分组在侧栏「＋」里） -->
    <Teleport to="body">
      <Transition name="mac-pop">
        <div v-if="menu.open" v-ui-editable="{ id: 'conversation-context-menu', label: '会话右键菜单' }" class="ctx-menu" :style="{ left: menu.x + 'px', top: menu.y + 'px' }" @click.stop>
          <button v-if="nativeWindows" class="rm-item" @click="openChatWindow(ctx, menu.conv); closeMenu()"><Icon name="expand" :size="14" />在独立窗口打开</button>
          <button class="rm-item" @click="togglePin">
            <Icon name="pinUp" :size="14" /> {{ chat.isPinned(menu.conv?.id) ? '取消置顶' : '置顶' }}
          </button>
          <button class="rm-item" @click="toggleMute">
            <Icon :name="chat.isMuted(menu.conv?.id) ? 'bellOn' : 'bellOff'" :size="14" />
            {{ chat.isMuted(menu.conv?.id) ? '取消免打扰' : '免打扰' }}
          </button>
          <button class="rm-item" @click="copyId"><Icon name="copy" :size="14" /> 复制群号/ID</button>
          <button class="rm-item" @click="markUnread"><Icon name="chat" :size="14" /> 标记未读</button>
          <div class="rm-sep"></div>
          <button class="rm-item danger" @click="delConv"><Icon name="trash" :size="14" /> 删除会话</button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.conversation-detach-drop { position:absolute; z-index:5; inset:auto 8px 8px; display:flex; align-items:center; justify-content:center; gap:6px; min-height:40px; padding:4px 8px; border:1px dashed var(--acc); border-radius:9px; background:var(--popover-bg, var(--card)); backdrop-filter:saturate(180%) blur(18px); color:var(--fg); font-size:12px; pointer-events:none; }
.conversation-detach-drop.over { background:var(--acc-soft); border-style:solid; }
.detach-drop-enter-active,.detach-drop-leave-active { transition:opacity 140ms,transform 140ms cubic-bezier(.16,1,.3,1); }
.detach-drop-enter-from,.detach-drop-leave-to { opacity:0; transform:translateY(4px); }
@media(prefers-reduced-motion:reduce) { .detach-drop-enter-active,.detach-drop-leave-active { transition:none; } }
.convs > .pinned-section { display: block; padding: 0; margin: 0 0 2px; border-radius: 0; background: transparent; }
.pinned-toggle { width: calc(100% - 8px); margin: 2px 4px; display: flex; align-items: center; gap: 7px; padding: 6px 10px; background: transparent; border: 0; color: var(--fg2); text-align: left; font-size: 11.5px; font-weight: 500; border-radius: 7px; transition: background-color 140ms cubic-bezier(.16, 1, .3, 1), color 140ms; }
.pinned-toggle:hover { background: var(--card2); color: var(--fg); }
.pinned-toggle :deep(svg) { transition: transform 180ms cubic-bezier(.16, 1, .3, 1); }
.pinned-toggle :deep(svg.folded) { transform: rotate(-90deg); }
.pinned-unread { margin-left: auto; font-size: 11px; color: var(--acc); font-weight: 550; }
.pinned-fold { display: grid; grid-template-rows: 1fr; transition: grid-template-rows 180ms cubic-bezier(.16, 1, .3, 1); }
.pinned-fold.folded { grid-template-rows: 0fr; }
.pinned-fold > ul { min-height: 0; overflow: hidden; list-style: none; margin: 0; padding: 0; opacity: 1; transform: translateY(0); transition: opacity 150ms ease-out, transform 180ms cubic-bezier(.16, 1, .3, 1); }
.pinned-fold.folded > ul { opacity: 0; transform: translateY(-6px); }
@media (prefers-reduced-motion: reduce) {
  .pinned-fold, .pinned-toggle, .pinned-toggle :deep(svg) { transition: none; }
  .pinned-fold > ul { transition: opacity 80ms linear; transform: none !important; }
}
.pin-tabs { display: flex; gap: 2px; margin: 2px 10px 6px; padding: 2px; background: var(--card2); border: 1px solid var(--line); border-radius: 8px; }
.pin-tabs button { flex: 1; padding: 4px 6px; font-size: 12px; font-weight: 500; color: var(--fg2); background: transparent; border: 0; border-radius: 6px; transition: background-color 140ms cubic-bezier(.16, 1, .3, 1), color 140ms, box-shadow 140ms; }
.pin-tabs button:hover:not(.on) { color: var(--fg); }
.pin-tabs button.on { color: var(--fg); background: var(--card); box-shadow: 0 1px 2px rgba(0, 0, 0, .08), 0 0 0 .5px rgba(0, 0, 0, .04); }
.pin-tabs em { font-style: normal; font-size: 11px; margin-left: 3px; font-variant-numeric: tabular-nums; opacity: .8; }
</style>

<style scoped>
.search.has-drawer{display:flex;align-items:center;gap:8px}.search.has-drawer input{flex:1;min-width:0}
.sidebar-menu{display:grid;place-items:center;flex:none;border:0;width:32px;height:32px;border-radius:7px;padding:0;color:var(--fg2);background:transparent;transition:background-color .14s cubic-bezier(.16,1,.3,1),color .14s,transform .12s}
.sidebar-menu:hover{background:var(--card2);color:var(--fg)}.sidebar-menu:active{transform:scale(.95)}
</style>
