<script setup lang="ts">
import { watch,nextTick,computed, inject, onMounted, onBeforeUnmount, ref, useAttrs, getCurrentInstance } from 'vue'
import type { UiRuntime } from './runtime'
defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<{ id: string; label?: string; tag?: string; home?: string; fixed?: boolean; accepts?: boolean }>(), { tag: 'div', accepts: true })
const attrs = useAttrs(), element = ref<HTMLElement>(), runtime = inject<UiRuntime>('uiRuntime', undefined)
defineExpose({ element })
// Teleport has no element root; explicitly preserve the calling SFC's scope on the real element.
const instance = getCurrentInstance(), scope = instance?.vnode.scopeId
const scopeAttrs = scope ? { [scope]: '' } : {}
const destination = computed(() => runtime?.portal(props.id))
watch(destination,()=>{
 const input=document.activeElement as HTMLElement
 if(!input||!element.value?.contains(input))return
 nextTick(()=>{if(input.isConnected&&document.activeElement===document.body)input.focus({preventScroll:true})})
 },{flush:'pre'})
let off: (() => void) | undefined
onMounted(() => { if (runtime && element.value) off = runtime.register({ id: props.id, label: props.label || props.id, el: element.value, movable: !props.fixed, accepts: props.accepts, home: props.home || element.value.parentElement?.closest('[data-ui-id]')?.getAttribute('data-ui-id') || '' }) })
onBeforeUnmount(() => off?.())
</script>
<template>
  <Teleport :to="destination || 'body'" :disabled="!destination"><component :is="tag" ref="element" v-bind="{ ...attrs, ...scopeAttrs }" :data-ui-id="id"><slot /></component></Teleport>
</template>
