<script setup lang="ts">
import {trayHidden} from './core/tray-receiver'
/**
 * 应用外壳：只做两件事
 *   1) 未登录 → 渲染 Login；已登录 → 渲染 Console（控制台）
 *   2) 全局挂一个 Toasts（toast 由 ui 服务驱动，不依赖具体页面）
 * 真正的页面/导航全部由插件的 console 入口动态注册，这里不写死任何业务页面。
 */
import { defineAsyncComponent, inject, ref, onBeforeUnmount } from 'vue'
import Login from './components/Login.vue'
import Console from './console/Console.vue'
import ConfirmDialog from './console/components/ConfirmDialog.vue'
import FloatingVideoPlayer from './components/FloatingVideoPlayer.vue'
import PrivateCallPanel from './components/PrivateCallPanel.vue'
import Toasts from './components/Toasts.vue'
import UiRuntimeHost from './ui-system/UiRuntimeHost.vue'
import CommunityEditorHost from './components/CommunityEditorHost.vue'

const MurexideFloatingViews = defineAsyncComponent(() => import('./components/MurexideFloatingViews.vue'))
const GroupCardDialog = defineAsyncComponent(() => import('./components/GroupCardDialog.vue'))
const ctx = inject<any>('ctx')
</script>

<template>
  <template v-if="!trayHidden">

  <div v-if="ctx.lock?.desktop && ctx.lock.state.locked" class="desktop-lock-transition" role="status">正在锁定…</div>
  <div v-else-if="ctx.auth?.state.status === 'switching'" class="login-wrap" role="status" aria-live="polite">正在切换账号，重新连接中…</div>
  <div v-else-if="!ctx.auth || ctx.auth.state.status !== 'ready'" class="login-wrap">
    <Login />
  </div>
  <Console v-else />
  <ConfirmDialog v-if="ctx.auth?.state.status !== 'ready'" />
  <UiRuntimeHost />
  <MurexideFloatingViews v-if="ctx.market?.murexide?.state.plugins.some(p => p.enabled) && ctx.auth?.state.status === 'ready'" />
  <Toasts />
  <GroupCardDialog v-if="ctx.auth?.state.status === 'ready' && ctx.ui?.state.groupCard" :key="ctx.ui.state.groupCard.instance"
                   :target="ctx.ui.state.groupCard" @close="ctx.ui.closeGroupCard()" />
  <FloatingVideoPlayer />
  <CommunityEditorHost v-if="ctx.community" />

  <PrivateCallPanel v-if="ctx.calls?.state.enabled" />
  </template>
</template>

<style scoped>
.desktop-lock-transition { position: fixed; inset: 0; z-index: 30000; display: grid; place-items: center; background: #13131c; color: #f5f2ff; }
</style>
