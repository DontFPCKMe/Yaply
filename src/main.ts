import { installTrayReceiver } from './core/tray-receiver'
import { createApp, h, reactive } from 'vue'
import { platform, applyPlatformAttr, enableRipple } from './platform'
import { initializeDesktopSecurity, isWindowsDesktop, type DesktopSecurityStatus } from './core/desktop-security'
import './styles.css'
import './styles-m3.css'   // M3 质感层（Kazumi 式观感），必须后加载覆盖基础变量

import './ui-system/tide.css'

applyPlatformAttr(platform)
enableRipple()
if (/Win/i.test(navigator.platform + navigator.userAgent)) void import('./ui-system/local-font').then(m => m.watchFont())

;(async () => {
  if (new URLSearchParams(location.search).has('chat-window')) {
    const { startDetachedChat } = await import('./core/start-detached-chat')
    await startDetachedChat(location.hash.slice(1))
    return
  }
  const editorId = new URLSearchParams(location.search).get('community-editor')
  if (editorId) {
    const [{ default: FloatingCommunityEditor }, { default: ConfirmDialog }, { createConfirmation }, links] = await Promise.all([
      import('./components/FloatingCommunityEditor.vue'), import('./console/components/ConfirmDialog.vue'),
      import('./core/confirmation'), import('./core/links'),
    ])
    const state = reactive({ confirmReq: null as import('./core/confirmation').ConfirmationRequest | null })
    const ctx = { ui: { state, ...createConfirmation(state),
      toast: (message: string) => window.alert(message),
    } }
    const app = createApp({ render: () => [h(FloatingCommunityEditor, { sessionId: editorId }), h(ConfirmDialog)] })
    app.provide('ctx', ctx)
    const stop = links.listenForLinks(raw => { void links.openLink(ctx, raw).catch(error => ctx.ui.toast('打开链接失败：' + error.message)) })
    window.addEventListener('storage', links.syncLinkPreferences)
    app.onUnmount(() => { stop(); window.removeEventListener('storage', links.syncLinkPreferences); ctx.ui.resolveConfirm(false) })
    app.mount('#app')
    return
  }
  const sessionId = new URLSearchParams(location.search).get('ai-panel')
  if (sessionId) {
    // A detached view never bootstraps auth, WebSocket, user Bots or the account vault.
    const { default: FloatingAiPanel } = await import('./components/FloatingAiPanel.vue')
    createApp(FloatingAiPanel, { sessionId }).mount('#app')
    return
  }
  let desktopStatus: DesktopSecurityStatus | undefined
  const desktop = isWindowsDesktop()
  if (desktop) {
    let startupError = ''
    try { desktopStatus = await initializeDesktopSecurity() }
    catch (error) { startupError = String(error instanceof Error ? error.message : error) || '无法验证安全锁状态' }
    if (startupError || desktopStatus?.locked) {
      const { default: DesktopLockScreen } = await import('./components/DesktopLockScreen.vue')
      desktopStatus = await new Promise<DesktopSecurityStatus>(resolve => {
        const gate = createApp(DesktopLockScreen, { status: desktopStatus, startupError,
          onUnlocked(status: DesktopSecurityStatus) {
            if (status.locked || status.needsUpgrade) return
            gate.unmount()
            document.querySelector('#app')!.textContent = '正在打开云湖…'
            resolve(status)
          } })
        gate.mount('#app')
      })
    }
  }
  const studio = /Win/i.test(navigator.platform + navigator.userAgent) ? import('./ui-system/runtime') : undefined
  const [{ default: App }, { ctx, bootstrap }, { installAiPanelHost }, { installChatWindowHost }] = await Promise.all([import('./App.vue'), import('./app'), import('./core/ai-panel'), import('./core/chat-window')])
  const app = createApp(App)
  app.provide('ctx', ctx)
  app.config.errorHandler = (err: any) => ctx.logger?.error('vue error:', err?.message || String(err))
  try {
    await bootstrap()
    app.onUnmount(installTrayReceiver(ctx))
    if (desktopStatus) (ctx as any).lock?.applyDesktopStatus(desktopStatus)
    installAiPanelHost(ctx)
    installChatWindowHost(ctx)
  } catch (e: any) {
    console.error('[bootstrap]', e)
    showCrash(e)
  }
  // Windows-only runtime: editor and third-party sandbox code load on demand.
  if (studio) {
    const { createUiRuntime, uiEditable } = await studio
    const runtime = createUiRuntime(ctx)
    app.provide('uiRuntime', runtime)
    app.directive('ui-editable', uiEditable)
    app.onUnmount(() => runtime.dispose())
    ctx.set('uiSystem', runtime)
  }
  app.mount('#app')
  // 启动时尝试恢复上次登录
  ;(ctx as any).auth?.restore?.()?.catch?.(() => {})
  // 调试句柄：控制台里可直接查看插件/服务/页面状态
  if (!desktop) (window as any).__yunhu = ctx
})()

/**
 * 崩溃可视化（借鉴 Yhchat_md3 的 CrashHandler 思路）：
 * 启动期/运行期抛错且界面没渲染出来时，显示红色错误页而不是黑屏，
 * 安卓 WebView 里 console 看不到，没有这层用户只会看到「黑屏」。
 */
function showCrash(e: any) {
  const root = document.getElementById('app')
  if (!root || root.childElementCount > 0) return
  root.innerHTML =
    '<div style="padding:28px;color:#ffd7d7;font:13px/1.7 monospace;white-space:pre-wrap">' +
    '<b style="font-size:15px">启动失败</b>\n\n' +
    String(e?.message || e).replace(/[<>&]/g, '') +
    '\n\n请截图发给开发者，或点「重载」重试。</div>' +
    '<button onclick="location.reload()" style="margin:0 28px;padding:8px 22px;border-radius:8px;border:0;background:#f2635f;color:#fff;font-size:14px">重载</button>'
}
window.addEventListener('error', (ev) => showCrash(ev.error || ev.message))
window.addEventListener('unhandledrejection', (ev) => showCrash(ev.reason))
