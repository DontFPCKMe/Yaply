<script setup lang="ts">
import { onWindowInterruption } from '../../core/window-interruption'
/** 聊天页面：会话列表 + 对话区（窄屏时列表变抽屉） */
import { ref, inject, watch, onBeforeUnmount } from 'vue'
import UiNode from '../../ui-system/UiNode.vue'
import Sidebar from '../../components/Sidebar.vue'
import ChatView from '../../components/ChatView.vue'

const drawer = ref(false)
// 背景样式要用到 ctx（ChatView 也是这么拿的）
const ctx = inject<any>('ctx')
// 窄屏选中会话后收起抽屉，让消息区与输入框可立即操作。
watch(() => ctx.chat?.state.current, () => { drawer.value = false })
import {useTg} from '../../core/tg'
const tg=useTg(ctx)
const side=ref(310)
let widthKey='tg.width'
watch(() => ctx.uiSystem?.scheme.value?.nodes?.conversations?.style?.['--yh-side-default'], value => {
  const preset=Math.min(500,Math.max(260,Number(value)||310))
  widthKey=value ? 'tg.width.'+preset : 'tg.width'
  side.value=Math.min(500,Math.max(260,Number(localStorage.getItem(widthKey))||preset))
}, {immediate:true})
let stopResize: (() => void) | undefined
onBeforeUnmount(() => stopResize?.())
onWindowInterruption(() => { stopResize?.(); drawer.value = false })
function resize(e: PointerEvent) {
  if (e.button !== 0 || !e.isPrimary) return
  stopResize?.()
  const el = e.currentTarget as HTMLElement
  const pointer = e.pointerId, start = e.clientX, w = side.value
  const listeners = new AbortController()
  const options = { signal:listeners.signal }
  const stop = (event?: PointerEvent) => {
    if (event && event.pointerId !== pointer) return
    listeners.abort()
    stopResize = undefined
    if (el.hasPointerCapture(pointer)) el.releasePointerCapture(pointer)
    localStorage.setItem(widthKey, String(side.value))
  }
  el.setPointerCapture(pointer)
  stopResize = stop
  el.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer) return
    if (!(event.buttons & 1)) { stop(); return }
    side.value = Math.min(500, Math.max(260, w + event.clientX - start))
  }, options)
  el.addEventListener('pointerup', stop, options)
  el.addEventListener('pointercancel', stop, options)
  el.addEventListener('lostpointercapture', stop, options)
}
</script>

<template>
  <UiNode id="chat-page" label="聊天布局" home="page-area" fixed class="chat-page" :style="{'--side':side+'px'}"  :class="{ 'drawer-open': drawer, 'gp-open': ctx?.group?.state?.panelOpen }">
    <UiNode id="conversations" label="会话列表" tag="aside" home="chat-page" class="chat-side">
      <div v-if="tg" class="tg-resize" @pointerdown="resize"></div><Sidebar @open="drawer = false" />
    </UiNode>
    <!-- 聊天背景：charbg 插件按「会话专属 > 全局」给背景图 -->
    <UiNode id="chat-main" label="聊天主区域" home="chat-page" class="chat-main">
      <ChatView @toggle-sidebar="drawer = !drawer" />
    </UiNode>
    <div class="drawer-mask" v-if="drawer" @click="drawer = false"></div>
  </UiNode>
</template>
