<script setup lang="ts">
import { computed, defineAsyncComponent, inject, ref, onErrorCaptured, watch } from 'vue'
import UiNode from './UiNode.vue'
import type { UiRuntime } from './runtime'
const runtime = inject<UiRuntime>('uiRuntime', undefined), ctx = inject<any>('ctx')
const UiEditor = defineAsyncComponent(() => import('./UiEditor.vue'))
const SandboxComponent = defineAsyncComponent(() => import('./SandboxComponent.vue'))
const custom = computed(() => Object.entries(runtime?.scheme.value.nodes || {}).filter(([, n]) => n.kind))
const visible = computed(() => !!runtime && ctx.auth?.state.status === 'ready' && !ctx.lock?.isLocked)
const recovery = ref(false)
watch(visible, value => { if (!value && runtime) { runtime.state.editing = false; runtime.state.preview = false; runtime.state.selected = [] } }, { immediate: true })
onErrorCaptured((error: any) => {
  if (runtime) { runtime.state.editing = false; runtime.state.preview = false; runtime.state.error = '界面扩展发生错误，编辑拦截已关闭：' + String(error?.message || error).slice(0, 180) }
  return false
})
</script>
<template>
  <template v-if="runtime">
    <div v-if="visible" style="display:none" aria-hidden="true"><UiNode v-for="id in runtime.groups.value" :id="id" :key="id" home="ui-root" class="yh-native-group"/><UiNode v-for="[id, node] in custom" :key="runtime.scheme.value.id + ':' + id" :id="id" :label="node.label" :accepts="node.kind === 'group'" class="yh-custom-node"><SandboxComponent v-if="node.kind === 'component'" :id="id" :package-id="node.packageId!" /></UiNode></div>
    <Teleport to="body"><div class="yh-ui-rescue" :class="{ 'inline-rescue': runtime.interactions.value?.composer === 'inline' }" data-ui-editor="true"><button aria-label="UI 恢复与编辑" title="UI 恢复与编辑 · Ctrl+Alt+Shift+R 恢复默认" @click="recovery = !recovery">UI</button><div v-if="recovery"><strong>界面工具</strong><button v-if="visible" @click="runtime.start(); recovery = false">编辑当前界面</button><button @click="runtime.reset(); recovery = false">恢复默认 UI</button><button @click="ctx.console?.goto('/account'); if(ctx.console) ctx.console.state.settingsCategory = 'ui'; recovery = false">UI 设置</button><small>Ctrl+Alt+Shift+R 随时恢复默认</small></div></div></Teleport>
    <UiEditor v-if="runtime.state.editing && visible" />
  </template>
</template>
<style>
.yh-custom-node{min-width:0;min-height:0;box-sizing:border-box}.yh-ui-rescue{position:fixed;right:10px;bottom:28px;z-index:2147483646;font:12px/1.4 system-ui;color:var(--fg,#eee);display:flex;align-items:flex-end;gap:8px}.yh-ui-rescue.inline-rescue{bottom:12px;right:6px}.yh-ui-rescue>button{padding:5px 7px;border-radius:8px;opacity:.65;background:var(--card,#25252a);color:var(--fg,#eee);border:1px solid var(--line,#555)}.yh-ui-rescue>button:hover{opacity:1}.yh-ui-rescue>div{width:240px;padding:14px;display:grid;gap:9px;border:1px solid var(--line,#555);border-radius:14px;background:var(--card,#25252a);box-shadow:0 12px 40px #0005}.yh-ui-rescue button{cursor:pointer}.yh-ui-rescue small{color:var(--fg2,#aaa)}
</style>
