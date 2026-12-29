<script setup lang="ts">
import { ref } from 'vue'
const props = defineProps<{disabled?:boolean; zipOnly?:boolean}>()
const emit = defineEmits<{select:[file:File]}>()
const input = ref<HTMLInputElement>()
const pending = ref(false), fallback = ref(false), warning = ref('')
async function choose() {
  if (pending.value || props.disabled) return
  warning.value = ''
  const host = window as any
  if ((!props.zipOnly && fallback.value) || !host.__TAURI_INTERNALS__ || !host.__TAURI__?.core?.invoke) {
    try {
      if (!input.value) throw Error('文件选择器尚未就绪')
      if (input.value.showPicker) input.value.showPicker()
      else input.value.click()
    } catch (e) { warning.value = String(e) }
    return
  }
  pending.value = true
  try {
    const bytes = new Uint8Array(await host.__TAURI__.core.invoke('pick_ui_file'))
    if (!bytes.length) return
    const index = bytes.indexOf(0)
    if (index < 1) throw Error('未能读取文件名')
    emit('select', new File([bytes.slice(index + 1)], new TextDecoder().decode(bytes.subarray(0,index))))
  } catch (e) {
    fallback.value = true
    warning.value = String(e) + (props.zipOnly ? '。请使用下方备用文件选择。' : '。再次点击可使用备用选择器。')
  } finally { pending.value = false }
}
function selected() {
  const file = input.value?.files?.[0]
  if (input.value) input.value.value = ''
  if (file) { warning.value = ''; emit('select', file) }
}
</script>
<template>
  <div>
    <button type="button" class="choose-package" :disabled="pending || disabled" @click="choose"><slot /></button>
    <input ref="input" type="file" :hidden="!zipOnly || !fallback" :disabled="pending || disabled" :accept="zipOnly ? '.zip,application/zip,application/x-zip-compressed' : '.zip,.json,.html,.htm'" aria-label="本地文件" @change="selected">
    <button v-if="zipOnly && !fallback" type="button" class="ghost alt-picker" :disabled="pending || disabled" @click="fallback=true">备用选择（含 8–32 MiB ZIP）</button>
    <small v-if="warning" role="alert">{{ warning }}</small>
  </div>
</template>
<style scoped>
input[type=file]{display:block;max-width:100%;margin-top:8px}
input[hidden]{display:none!important}
.alt-picker{font-size:12px;margin-top:6px;color:var(--link);transition:background .16s}
.alt-picker:active{transform:scale(.98)}
button.choose-package{width:100%;display:flex;align-items:center;justify-content:flex-start;gap:10px;transition:background .16s,transform .14s}
button.choose-package:active{transform:scale(.985)}
small{display:block;white-space:normal;overflow-wrap:anywhere}
@media(prefers-reduced-motion:reduce){button.choose-package,button.alt-picker{transition:none;transform:none}}
</style>
