<script setup lang="ts">
import { onWindowInterruption } from '../core/window-interruption'
/**
 * 控制台外壳（对标 Koishi Console + QQ 客户端导航语义）
 *   · 导航栏按「已注册页面」动态生成 —— 插件装载/卸载，导航项即时增减
 *   · 顶部头像 = 我的资料（QQ 语义）；底部 ☰ = 全局菜单
 *     （收藏/文件/调色盘/检查更新/帮助/锁定/更多功能/退出账号）
 */
import { uiEditable as vUiEditable } from '../ui-system/runtime'
import { provide, inject, computed, ref, watch } from 'vue'
import UiNode from '../ui-system/UiNode.vue'
import Icon from './components/Icon.vue'
import KSlot from './components/KSlot.vue'
import MorePanel from './MorePanel.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import { resUrl } from '../core/res'
import { fallbackAvatar } from '../core/util'
import { morePins, toggleMorePin, moveMorePin } from '../core/morePins'

const ctx = inject<any>('ctx')
const console_ = ctx.console
const ui = ctx.ui
const ws = ctx.ws
const auth = ctx.auth

// 当前页：既支持本组件里点导航栏切换，也支持插件调 ctx.console.goto(path) 跳页
const current = computed({
  get: () => console_.state.currentPage || null,
  set: (v: any) => { console_.state.currentPage = v },
})
const pages = computed(() => console_.pages || [])

/** 主导航只留「消息 / 通讯录」两项（QQ 语义），其余全部进左下 ☰ 菜单 */
const railControlId = (path: string) => 'navigation-page:' + (path === '/' ? 'chat' : path.slice(1).replace(/[^a-zA-Z0-9_-]/g, '-'))
const MAIN_PATHS = ['/', '/contacts']
/** 固定菜单项已覆盖的页面路径，动态列表里去重，避免同页两项 */
const COVERED_PATHS = ['/account', '/config', '/theme', '/logs', '/settings-user', '/plugins', '/about']
const railPages = computed(() => pages.value.filter((p: any) => MAIN_PATHS.includes(p.path)))
/** 「更多功能」宫格展示的插件页（≡ 菜单不再一锅端堆插件页） */
const morePages = computed(() => pages.value.filter((p: any) => !MAIN_PATHS.includes(p.path) && !COVERED_PATHS.includes(p.path)))
/** 常驻状态共享给 Sidebar（core/morePins）：侧栏常驻列表与宫格管理同一份数据 */
const pinnedPages = computed(() => morePins.paths.map(path => morePages.value.find((p: any) => p.path === path)).filter(Boolean))
/** 宫格里展示的（未常驻的） */
const gridPages = computed(() => morePages.value.filter((p: any) => !morePins.paths.includes(p.path)))
const moreOpen2 = ref(false)
/** rail 常驻图标拖拽排序 */
const dragPin = ref('')
function dropPin(target: string) {
  if (dragPin.value && dragPin.value !== target) moveMorePin(dragPin.value, target)
  dragPin.value = ''
}

/** 总未读（QQ 式角标，挂在「消息」导航上；免打扰会话不计入） */
const totalUnread = computed(() =>
  (ctx.chat?.state?.conversations || []).reduce((n: number, c: any) =>
    n + (ctx.chat?.isMuted?.(c.id) ? 0 : (c.unread || 0)), 0))
const unreadRequests = computed(() => ctx.social?.state?.unreadRequests || 0)
const mutedUnread = computed(() => (ctx.chat?.state?.conversations || []).reduce((n: number, c: any) =>
  n + (ctx.chat?.isMuted?.(c.id) ? (c.unread || 0) : 0), 0))

/**
 * 当前页对象。
 * ⚠️ current 存的是**路径字符串**，pages 里是**页面对象** —— 必须按 path 找。
 */
const active = computed(() => {
  const list = pages.value
  return list.find((p: any) => p.path === current.value) || list[0] || null
})

const railOpen = ref(false)
const desktop = computed(() => ctx.uiSystem?.interactions.value?.desktopControls === true)
const drawerMode = computed(() => (desktop.value || active.value?.path === '/') && ctx.uiSystem?.interactions.value?.navigation === 'drawer' &&
  (!ctx.uiSystem.state.editing || ctx.uiSystem.state.preview))
const dismissDrawer = () => { railOpen.value = false; closeMenu() }
provide('openNavigationDrawer', () => { railOpen.value = true })
watch([drawerMode, current], dismissDrawer)
onWindowInterruption(() => {
  dismissDrawer()
  dragPin.value = ''
  moreOpen2.value = false
  if (ctx.stickers?.state?.panelOpen) ctx.stickers.close()
})
watch(pages, (list) => {
  if (!list.some((p: any) => p.path === current.value)) current.value = list[0]?.path || ''
}, { immediate: true })

const wsText = computed(() => ({
  online: '实时在线', connecting: '连接中', retry: '重连中', closed: '已断开', idle: '未连接',
}[ws?.state.status] || '—'))

/* ---------------- QQ 式全局菜单 ---------------- */
const menuOpen = ref(false)
function closeMenu() { menuOpen.value = false }
function go(path: string) { current.value = path; closeMenu() }
/** 按路径找已注册页面；插件没装载时菜单项置灰 */
const has = (path: string) => pages.value.some((p: any) => p.path === path)

function openMe() {
  closeMenu()
  const u = auth?.state.user
  if (u) ctx.group?.openProfile?.({ id: u.id, name: u.name, avatar: u.avatar })
}
function pick(what: string) {
  switch (what) {
    case 'files': ctx.group?.setDockTab?.('disk'); break     // 文件 → 当前会话群文件 dock
    case 'palette': go('/theme'); break                      // 调色盘 → 主题页（用户设置已并入其底部）
    case 'updates': checkUpdate(); break                     // 检查更新 → 真实版本比对
    case 'help': go('/plugins'); break                       // 帮助 → 插件清单页（能力总览）
    case 'lock': ctx.emit('app/lock'); break                 // 锁定 → lock 插件监听
    case 'more': moreOpen2.value = true; break               // 更多功能宫格
    case 'logout': auth?.logout?.(); break                   // 退出账号
  }
  closeMenu()
}

/** 检查更新：走本地 server 的 /update-check（代理 GitHub Releases），dev 下回退提示 */
async function checkUpdate() {
  ui?.toast?.('正在检查更新…', 'info')
  try {
    const r = await fetch('/update-check')
    if (!r.ok) { ui?.toast?.('暂时无法检查更新（服务未就绪）', 'warn'); return }
    const j = await r.json()
    const cur = ctx.app?.version || '1.0.3'
    if (!j.ok) { ui?.toast?.('暂时无法检查更新（' + (j.msg || '网络') + '）', 'warn'); return }
    const tag = String(j.tag || '').replace(/^v/, '')
    // semver 比较：只有远端**更高**才提示新版本（相同/更低都算最新）
    const cmp = (a: string, b: string) => {
      const pa = a.split('.').map(Number), pb = b.split('.').map(Number)
      for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0) }
      return 0
    }
    if (tag && cmp(tag, cur) > 0) {
      // 有更新：弹窗让用户选「去 Release 更新（加速链接）」或「暂不更新」
      const go = await ui?.confirm?.('发现新版本', `当前 v${cur}，最新 v${tag}。\n是否前往 Release 页更新？`, {
        okText: '去 Release 更新', cancelText: '暂不更新',
      })
      if (go) await ui.openLink(j.urlFast || j.url)
    } else {
      ui?.toast?.(`已是最新版本（牢大版 v${cur}）`, 'info')
    }
  } catch (e: any) {
    ui?.toast?.('检查更新失败：' + e.message, 'error')
  }
}
</script>

<template>
  <UiNode id="workspace" label="应用工作区" fixed class="console" :class="{ 'desktop-controls': desktop, 'nav-drawer': drawerMode, 'nav-expanded': drawerMode && railOpen }" @keydown.esc="dismissDrawer">
    <button v-if="drawerMode && railOpen" class="nav-shade" aria-label="关闭导航" @click="dismissDrawer"></button>
    <UiNode id="navigation" label="导航栏" tag="nav" home="workspace" class="rail" :inert="drawerMode && !railOpen" @click="drawerMode && ($event.target as HTMLElement).closest('.rail-items button') && dismissDrawer()">
      <img v-ui-editable="{ id: 'navigation-avatar', label: '个人资料头像' }" class="rail-av" :src="auth?.state.user?.avatar ? resUrl(auth.state.user.avatar) : fallbackAvatar(auth?.state.user?.name)"
           alt="我的资料" title="我的资料" @click="openMe"
           @error="(e: any) => (e.target.src = fallbackAvatar(auth?.state.user?.name))" />
      <div v-if="drawerMode" class="drawer-account">{{ auth?.state.user?.name }}</div>
      <div v-ui-editable="{ id: 'navigation-items', label: '主要导航' }" class="rail-items">
        <button v-for="p in railPages" :key="p.path" v-ui-editable="{ id: railControlId(p.path), label: p.name }"
                class="rail-btn" :class="{ on: active === p }"
                :title="p.name" @click="p.path === '/contacts' && unreadRequests ? ctx.social.openRequests() : current = p.path">
          <Icon :name="p.icon" />
          <span v-if="p.path === '/' && (totalUnread || mutedUnread)" class="badge rail-badge" :class="{ 'unread-dot': !totalUnread }"
            :aria-label="`${totalUnread + mutedUnread} 条未读消息`">{{ totalUnread ? (totalUnread > 99 ? '99+' : totalUnread) : '' }}</span>
          <Transition name="rail-request-badge">
            <span v-if="p.path === '/contacts' && unreadRequests" class="badge rail-badge unread-dot request-dot"
                  :aria-label="`${unreadRequests} 条新申请`"></span>
          </Transition>
        </button>
        <!-- 常驻功能项（更多功能里自定义）：图标进 rail，群聊(通讯录)下方 -->
        <button v-for="p in pinnedPages" :key="p.path" v-ui-editable="{ id: railControlId(p.path), label: p.name }"
                class="rail-btn" :class="{ on: active?.path === p.path }"
                :title="drawerMode ? p.name : p.name + '（可拖拽排序）'" draggable="true"
                @click="current = p.path"
                @dragstart="dragPin = p.path"
                @dragover.prevent
                @drop.prevent="dropPin(p.path)">
          <Icon :name="p.icon || 'page'" />
        </button>
        <!-- 更多功能入口：群聊图标下方 -->
        <button class="rail-btn" :class="{ on: moreOpen2 }" title="更多功能" @click.stop="moreOpen2 = !moreOpen2">
          <Icon name="grid" />
        </button>
      </div>
      <div v-ui-editable="{ id: 'navigation-footer', label: '底部导航' }" class="rail-foot">
        <button v-if="has('/account') || has('/config')" class="rail-btn"
                :class="{ on: current === '/account' || current === '/config' }"
                title="账号与配置" aria-label="账号与配置"
                @click="go(has('/account') ? '/account' : '/config')">
          <Icon name="settings" />
        </button>
        <button class="rail-btn" :title="ui.state.theme === 'auto' ? '跟随系统（当前' + ui.effectiveTheme + '）' : (ui.effectiveTheme === 'dark' ? '切换到浅色' : '切换到深色')"
                @click="ui.toggleTheme()">
          <Icon :name="ui.effectiveTheme === 'dark' ? 'moon' : 'sun'" />
        </button>
        <div class="rail-menu-wrap">
          <button class="rail-btn" title="菜单" @click.stop="menuOpen = !menuOpen">
            <Icon name="menu" />
          </button>
          <Transition name="mac-pop">
            <div v-if="menuOpen" v-ui-editable="{ id: 'navigation-menu', label: '主菜单' }" class="rail-menu" @click.stop>
              <button class="rm-item" @click="pick('files')"><Icon name="folder" :size="15" /> 文件</button>
              <button class="rm-item" :disabled="!has('/theme')" @click="pick('palette')"><Icon name="palette" :size="15" /> 调色盘</button>
              <div class="rm-sep"></div>
              <button class="rm-item" @click="pick('updates')"><Icon name="download" :size="15" /> 检查更新</button>
              <button class="rm-item" :disabled="!has('/plugins')" @click="pick('help')"><Icon name="help" :size="15" /> 帮助</button>
              <button class="rm-item" :disabled="!has('/about')" @click="go('/about')"><Icon name="star" :size="15" /> 关于</button>
              <button class="rm-item" @click="pick('lock')"><Icon name="lock" :size="15" /> 锁定</button>
              <div class="rm-sep"></div>
              <button class="rm-item danger" @click="pick('logout')"><Icon name="logout" :size="15" /> 退出账号</button>
            </div>
          </Transition>
        </div>
      </div>
    </UiNode>

    <UiNode id="page-area" label="页面区域" tag="main" fixed home="workspace" class="page-area" @click="closeMenu">
      <div v-if="drawerMode && active?.path !== '/'" class="desktop-bar">
        <button class="ghost sidebar-menu" title="打开导航" aria-label="打开导航" :aria-expanded="railOpen" @click="railOpen = true"><Icon name="menu" :size="23"/></button>
        <strong>{{ active?.name }}</strong>
      </div>
      <UiNode v-if="active" :key="active.path" :id="'screen:' + (active.path === '/' ? 'chat' : active.path.slice(1).replace(/[^a-zA-Z0-9_-]/g, '-'))" :label="active.name + '页面'" fixed home="page-area" class="yh-screen"><component :is="active.component" /></UiNode>
      <div v-else class="page-empty">
        <Icon name="page" :size="34" />
        <p>还没有任何页面。装载一个插件试试。</p>
      </div>
    </UiNode>

    <UiNode id="statusbar" label="状态栏" tag="footer" home="workspace" class="statusbar">
      <div class="sb-left">
        <KSlot name="status-left" />
      </div>
      <div class="sb-right">
        <span class="dot" :class="ws && ws.state.status === 'online' ? 'on' : 'wait'"></span>
        <span>{{ wsText }}</span>
        <span v-if="auth?.state.user" class="sb-user">
          · {{ auth.state.user.name }}
          <em v-if="auth.state.user.vip">VIP</em>
        </span>
      </div>
    </UiNode>

    <KSlot name="global" />

    <!-- 统一 web 确认框（替代 window.confirm，z-index 最高档） -->
    <ConfirmDialog />

    <!-- 更多功能宫格（macOS 控制中心浮板，含常驻管理） -->
    <Transition name="mac-modal">
      <MorePanel v-if="moreOpen2" :pages="gridPages" :pinned="pinnedPages"
                 @go="(p: string) => { go(p); moreOpen2 = false }"
                 @manage="go('/plugins'); moreOpen2 = false"
                 @pin="(p: string) => toggleMorePin(p)"
                 @close="moreOpen2 = false" />
    </Transition>
  </UiNode>
</template>

<style>
.yh-screen{height:100%;min-height:0;min-width:0;display:flex;flex-direction:column}.yh-screen> :is(.k-layout,.chat-page){flex:1;min-height:0}
.mac-pop-enter-active,.mac-pop-leave-active{transition:opacity 140ms cubic-bezier(.16,1,.3,1),transform 140ms cubic-bezier(.16,1,.3,1);transform-origin:left bottom}
.mac-pop-enter-from,.mac-pop-leave-to{opacity:0;transform:scale(.95) translateY(4px)}
.mac-modal-enter-active,.mac-modal-leave-active{transition:opacity 160ms cubic-bezier(.16,1,.3,1)}
.mac-modal-enter-from,.mac-modal-leave-to{opacity:0}
.mac-modal-enter-active .mp-box,.mac-modal-leave-active .mp-box{transition:transform 160ms cubic-bezier(.16,1,.3,1)}
.mac-modal-enter-from .mp-box,.mac-modal-leave-to .mp-box{transform:scale(.96) translateY(6px)}
@media(prefers-reduced-motion:reduce){.mac-pop-enter-active,.mac-pop-leave-active,.mac-modal-enter-active,.mac-modal-leave-active,.mac-modal-enter-active .mp-box,.mac-modal-leave-active .mp-box{transition:none}}
</style>

<style scoped>
.rail-badge.request-dot { background: #d92d45; }
.rail-request-badge-enter-active, .rail-request-badge-leave-active { transition: opacity .16s cubic-bezier(.16,1,.3,1), transform .16s cubic-bezier(.16,1,.3,1); }
.rail-request-badge-enter-from, .rail-request-badge-leave-to { opacity: 0; transform: scale(.5); }
@media (prefers-reduced-motion: reduce) {
  .rail-request-badge-enter-active, .rail-request-badge-leave-active { transition: none; }
}
</style>

<style>
.console.nav-drawer{grid-template-columns:0 minmax(0,1fr);position:relative}
.console.nav-drawer .chat-page.drawer-open .chat-side{z-index:67}
.console.nav-drawer .chat-page.drawer-open .drawer-mask{z-index:66}
.console.nav-drawer .rail .rail-av{width:46px;height:46px;flex-basis:46px;align-self:flex-start;margin-left:16px}
.console.nav-drawer .drawer-account{padding:4px 16px 12px;font-weight:600;border-bottom:1px solid var(--line);width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.console.nav-drawer .rail :is(.rail-items,.rail-foot,.rail-menu-wrap){width:100%;gap:2px;padding-inline:8px;box-sizing:border-box}
.console.nav-drawer .rail .rail-btn{display:flex;justify-content:flex-start;align-items:center;gap:14px;padding:0 12px;flex-shrink:0;width:100%;height:38px;border-radius:8px}
.console.nav-drawer .rail-btn::after{content:attr(title);font-size:13.5px;text-align:left;color:inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.console.nav-drawer .rail-menu{bottom:42px;left:12px}
.console.nav-drawer .rail{width:min(264px,85vw);visibility:hidden;transform:translateX(-105%);transition:transform var(--yh-drawer-time,180ms) cubic-bezier(.16,1,.3,1),visibility 0s var(--yh-drawer-time,180ms)}
.console.nav-drawer.nav-expanded .rail{visibility:visible;transform:none;transition-delay:0s;box-shadow:var(--shadow)}
.console.nav-drawer .nav-shade{position:absolute;inset:0;z-index:69;border:0;border-radius:0;background:rgba(0,0,0,.32);animation:yh-design-fade var(--yh-drawer-time,180ms) ease-out}
@media(prefers-reduced-motion:reduce){.console.nav-drawer .rail{transition:none}.console.nav-drawer .nav-shade{animation:none}}
</style>

<style>
.desktop-controls .desktop-bar{display:flex;height:46px;align-items:center;gap:12px;padding:0 12px;background:var(--popover-bg,var(--card));border-bottom:1px solid var(--line);box-sizing:border-box}
.desktop-controls .desktop-bar + .yh-screen{height:calc(100% - 46px)}
.desktop-controls .desktop-bar button{display:grid;place-items:center;width:32px;height:32px;border-radius:7px!important;padding:0;color:var(--fg2);box-shadow:none}
.desktop-controls .composer .line{position:relative}
.desktop-controls .composer .line:after{content:"";position:absolute;bottom:0;left:0;right:0;height:2px;background:var(--acc);scale:0 1;pointer-events:none}
.desktop-controls .returning .menu-lines{transform:rotate(180deg);color:var(--acc)}
.desktop-controls .menu-lines path{transform-origin:21px 12px}
.desktop-controls .returning .menu-lines path:first-child{transform:rotate(45deg) scaleX(.57) translateY(6px)}
.desktop-controls .returning .menu-lines path:last-child{transform:rotate(-45deg) scaleX(.57) translateY(-6px)}
.desktop-controls .settings-content .k-card{border:1px solid var(--line)!important;background:var(--card)!important;box-shadow:none!important;border-radius:10px!important;margin-bottom:14px}
.desktop-controls .settings-content .k-card-head{background:transparent!important;color:var(--fg)!important;border-bottom:1px solid var(--line)!important;font-weight:600}
.desktop-controls .settings-content .kv:has(>input[type=checkbox]){display:flex;align-items:center;justify-content:space-between;min-height:42px;cursor:pointer;border-radius:7px;padding-inline:4px}
.desktop-controls .settings-content input[type=checkbox]{appearance:none!important;display:inline-block;flex:none;width:34px!important;min-width:34px;height:20px!important;margin:2px 0;padding:0!important;border:1px solid color-mix(in srgb,var(--line2) 70%,transparent)!important;border-radius:999px!important;background:color-mix(in srgb,var(--fg2) 34%,var(--card2))!important;vertical-align:middle;cursor:pointer;position:relative;transition:background-color 160ms cubic-bezier(.16,1,.3,1),border-color 160ms cubic-bezier(.16,1,.3,1)}
.desktop-controls .settings-content input[type=checkbox]::before,.desktop-controls .settings-content input[type=checkbox]::after{content:"";position:absolute;left:1px;top:1px;width:16px;height:16px;box-sizing:border-box;border-radius:50%;background:#ffffff;border:0;box-shadow:0 1px 3px rgba(0,0,0,.28);transition:transform 160ms cubic-bezier(.16,1,.3,1)}
.desktop-controls .settings-content input[type=checkbox]:checked{background:var(--acc)!important;border-color:var(--acc)!important}
.desktop-controls .settings-content input[type=checkbox]:checked::before,.desktop-controls .settings-content input[type=checkbox]:checked::after{transform:translateX(14px)}
.desktop-controls .settings-content input[type=checkbox]:focus-visible{outline:2px solid var(--acc);outline-offset:3px}
.desktop-controls .settings-content input[type=checkbox]:disabled{opacity:.45;cursor:default}
.desktop-controls .settings-content select{accent-color:var(--acc);border-radius:7px!important;background:var(--card2)!important;color:var(--fg)!important}
</style>

<style>
@media(min-width:761px){
 .desktop-controls .settings-shell{grid-template-columns:clamp(220px,20vw,264px) minmax(0,1fr)}
 .desktop-controls .settings-content :is(.k-body,.k-header,.settings-results){
   padding-inline:max(20px,calc((100% - var(--yh-settings-width,760px))/2))!important;
   box-sizing:border-box
 }
 .desktop-controls .settings-content .k-header{padding-block:18px 14px!important}
 .desktop-controls .settings-sidebar{padding:14px 10px;scrollbar-width:thin}
}
.desktop-controls .chat-header .head-side{gap:8px}
.desktop-controls .settings-content .k-card-body>.kv{gap:16px}
@media(max-width:760px){
 .desktop-controls .chat-header .head-side{gap:4px}
 .desktop-controls .settings-content .k-card:not(.no-pad) .k-card-body{padding-inline:14px!important}
}
.desktop-controls .settings-content .k-body{scrollbar-width:thin;padding-top:12px!important}
.desktop-controls .settings-content .k-card{margin-block:0 14px!important}
.desktop-controls .settings-content .k-card-head{padding:13px 18px 11px;min-height:0}
.desktop-controls .settings-content .k-card:not(.no-pad) .k-card-body{padding:10px 18px 16px}
.desktop-controls .settings-content .kv{padding-block:8px;min-height:42px;box-sizing:border-box}
.desktop-controls .settings-content .k-card-body>p.dim{margin-block:8px;line-height:1.6}
.desktop-controls .settings-content .kv:has(>input[type=checkbox]){min-height:44px}
.desktop-controls .settings-content .kv>input[type=checkbox]{margin-left:auto}
.desktop-controls .settings-content .kv:has(>input[type=checkbox]):hover{background:color-mix(in srgb,var(--fg) 4%,transparent)}
.desktop-controls .settings-content .kv>select{min-width:0;max-width:100%}
.desktop-controls .message-row.inside-meta .msg-wrap{min-width:0}
.desktop-controls .message-row.inside-meta:not(.right)>.av{flex-shrink:0}
.desktop-controls .message-row .inside-time{line-height:1.2;margin:2px 0 -1px}
.desktop-controls .composer .inline-tools{border-radius:8px!important}
</style>

<style>
.desktop-controls .message-row .bubble:has(> .els > :is(img.media,.video-wrap):only-child){
  padding:var(--yh-media-inset,4px)!important;
  width:fit-content!important;
}
.desktop-controls .message-row .bubble:has(> .els > :is(img.media,.video-wrap):only-child) > .meta:not(.inside-time){
  contain:inline-size; min-width:0; margin:2px 5px 4px;
}
.desktop-controls .message-row .bubble:has(> .els > :is(img.media,.video-wrap):only-child) > .inside-time{
  margin:4px 5px 1px; flex-wrap:nowrap; width:max-content; margin-left:auto; white-space:nowrap;
}
.desktop-controls .message-row.right .video-wrap{margin-left:auto}
</style>
