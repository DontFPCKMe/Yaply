<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { UiRuntime } from './runtime'
import { isolatedComponentDocument } from './packages'
import { callUiBusiness } from './bridge'
import { componentMotionCss, motionPreview } from './motion'
import type { UiMotionTrigger } from './schema'
const props = defineProps<{ id: string; packageId: string }>(), ctx = inject<any>('ctx'), runtime = inject<UiRuntime>('uiRuntime')!
const pkg = computed(() => runtime.scheme.value.packages.find(p => p.id === props.packageId)), frame = ref<HTMLIFrameElement>(), error = ref(''), ready = ref(false), src = ref('')
let port: MessagePort | undefined, count = 0, windowStart = 0, inFlight = 0, epoch = 0, timer: ReturnType<typeof setTimeout>, observer: MutationObserver | undefined
const themes = () => { const s = getComputedStyle(document.documentElement); return Object.fromEntries(['--bg', '--fg', '--fg2', '--card', '--card2', '--line', '--acc', '--acc-soft'].map(k => [k, s.getPropertyValue(k)])) }
const config = computed(() => runtime.scheme.value.nodes[props.id])
const motionStyles = computed(() => pkg.value ? componentMotionCss(pkg.value, config.value?.controlMotion) : '')
function updateMotionStyles() { port?.postMessage({ type: 'motion-style', css: motionStyles.value }) }
function previewMotion(control: string, trigger: UiMotionTrigger) {
  const step = config.value?.controlMotion?.[control]?.[trigger] ?? runtime.motionDefaults(props.id, control)?.[trigger]
  const preview = step && motionPreview(step, trigger, matchMedia('(prefers-reduced-motion:reduce)').matches)
  if (preview) port?.postMessage({ type: 'motion-preview', control, ...preview })
}
const unregisterPreview = runtime.registerComponentPreview(props.id, previewMotion)
function update() { port?.postMessage({ type: 'state', props: JSON.parse(JSON.stringify(config.value?.props || {})), theme: themes() }) }
function disconnect() { clearTimeout(timer); epoch++; port?.postMessage({ type: 'dispose' }); port?.close(); port = undefined; ready.value = false; runtime.componentReady(props.id, false) }
function load() { disconnect(); error.value = ''; try { src.value = pkg.value ? isolatedComponentDocument(pkg.value) : ''; if (!src.value) error.value = '组件包不存在' } catch (e: any) { error.value = e.message }; timer = setTimeout(() => { if (!ready.value) error.value = '组件启动超时；可重试或移除组件' }, 8000) }
async function connect(event: MessageEvent) {
  if (event.source !== frame.value?.contentWindow || event.origin !== 'null') return
  if (event.data?.type === 'yh-ui-frame-error') { error.value = String(event.data.message || '组件框架发生错误').slice(0, 200); disconnect(); return }
  if (event.data?.type !== 'yh-ui-ready' || port || !pkg.value) return
  clearTimeout(timer)
  const channel = new MessageChannel(), localEpoch = epoch, localPkg = pkg.value
  port = channel.port1; inFlight = 0; count = 0; windowStart = Date.now()
  port.onmessage = async e => {
    if (Date.now() - windowStart >= 1000) { count = 0; windowStart = Date.now() }
    if (++count > 30) { error.value = '组件请求过于频繁，已暂停'; disconnect(); return }
    const d = e.data
    if (d?.type === 'component-error') { error.value = String(d.message || '组件出错').slice(0, 200); disconnect(); return }
    if (!d || !Number.isSafeInteger(d.id) || typeof d.method !== 'string' || inFlight >= 4) return
    inFlight++
    try { const result = await callUiBusiness(ctx, runtime, localPkg, d.method, d.params, () => epoch === localEpoch); if (epoch === localEpoch) port?.postMessage({ id: d.id, result }) }
    catch (e: any) { if (epoch === localEpoch) port?.postMessage({ id: d.id, error: String(e.message || e).slice(0, 300) }) }
    finally { inFlight-- }
  }
  port.start(); frame.value!.contentWindow!.postMessage({ type: 'yh-ui-connect' }, '*', [channel.port2]); ready.value = true; runtime.componentReady(props.id, true); update(); updateMotionStyles()
}
watch(pkg, load)
watch(() => config.value?.props, update, { deep: true })
watch(motionStyles, updateMotionStyles)
watch(() => [ctx.chat?.state.current?.id, ctx.chat?.state.current?.type, ctx.chat?.state.messages?.length, ctx.chat?.state.conversations?.length], async () => {
  if (!port || !pkg.value) return
  const granted = await runtime.grants(pkg.value)
  if (granted.includes('conversations.read') || granted.includes('messages.read')) port?.postMessage({ type: 'event', event: 'chat.changed', data: {} })
})
onMounted(() => { window.addEventListener('message', connect); observer = new MutationObserver(update); observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style', 'class'] }); load() })
onBeforeUnmount(() => { unregisterPreview(); disconnect(); observer?.disconnect(); window.removeEventListener('message', connect) })
</script>
<template>
  <div class="yh-component-frame">
    <iframe v-if="src && !error" ref="frame" :srcdoc="src" :title="pkg?.name || 'UI 组件'" sandbox="allow-scripts" allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; display-capture 'none'" referrerpolicy="no-referrer" />
    <div v-if="error" class="yh-component-error" role="alert"><span>{{ error }}</span><button @click="load">重试</button><button @click="runtime.remove([id])">移除</button></div>
    <div v-if="runtime.state.editing && !runtime.state.preview" class="yh-component-shield" />
  </div>
</template>
<style scoped>
.yh-component-frame{width:100%;height:100%;position:relative;min-height:36px;overflow:hidden}.yh-component-frame iframe{border:0;width:100%;height:100%;display:block;background:transparent}.yh-component-shield{position:absolute;inset:0}.yh-component-error{padding:12px;display:flex;gap:8px;flex-wrap:wrap;color:var(--fg);background:var(--card)}.yh-component-error span{flex:1}
</style>
