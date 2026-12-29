<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { Instruction } from '../core/instructions'

const props = defineProps<{ instruction: Instruction; busy: boolean; error: string }>()
const emit = defineEmits<{ close: []; submit: [string] }>()
const dialog = ref<HTMLDialogElement>()
const types = new Set(['input', 'textarea', 'switch', 'radio', 'select', 'checkbox'])
const fields = (() => {
  try {
    const data = JSON.parse(props.instruction.form)
    const items = Array.isArray(data) ? data : data?.fields || data?.components
    if (!Array.isArray(items)) return []
    const ids = new Set<string>()
    return items.slice(0, 100).flatMap(raw => {
      const id = String(raw?.id ?? '')
      if (!id || ids.has(id) || !types.has(raw.type)) return []
      ids.add(id)
      const settings = raw.propsValue ?? {}
      const options = Array.isArray(settings.options) ? settings.options.map(String) : String(settings.options ?? '').split('#').filter(Boolean)
      const initial = settings.defaultValue ?? settings.value ?? ''
      return [{ id, type: String(raw.type), label: String(raw.title || settings.label || id),
        placeholder: String(settings.placeholder || ''), required: settings.required === true,
        options, initial }]
    })
  } catch { return [] }
})()
const values = ref<(string | boolean | string[])[]>(fields.map(field => {
  if (field.type === 'switch') return /^(true|1)$/i.test(String(field.initial))
  if (field.type === 'checkbox') return String(field.initial).split('#').filter(value => field.options.includes(value))
  if (['radio', 'select'].includes(field.type)) {
    return field.options.includes(String(field.initial)) ? String(field.initial) : field.options[0] || ''
  }
  return String(field.initial)
}))
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())
function close() { if (!props.busy) emit('close') }
function submit() {
  if (props.busy || !fields.length) return
  const entries = fields.map(({ id, type, label, options }, i) => {
    const value = values.value[i]
    const answer = type === 'radio' || type === 'select'
      ? { selectIndex: options.indexOf(String(value)), selectValue: value }
      : { value: Array.isArray(value) ? value.join('#') : value }
    return [id, { id, type, label, ...answer }]
  })
  emit('submit', JSON.stringify(Object.fromEntries(entries)))
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="dlg instruction-form" aria-labelledby="instruction-form-title" @cancel.prevent="close">
      <form @submit.prevent="submit">
        <h2 id="instruction-form-title">/{{ instruction.name }}</h2>
        <p v-if="instruction.desc">{{ instruction.desc }}</p>
        <fieldset :disabled="busy">
          <fieldset v-for="(field, i) in fields" :key="field.id">
            <legend>{{ field.label }}</legend>
            <label v-if="field.type === 'switch'" class="form-option"><input v-model="values[i]" type="checkbox" />开启</label>
            <template v-else-if="field.type === 'radio' || field.type === 'checkbox'">
              <label v-for="(option, j) in field.options" :key="j" class="form-option">
                <input v-if="field.type === 'radio'" v-model="values[i]" type="radio" :name="'instruction-' + i" :value="option" />
                <input v-else v-model="values[i]" type="checkbox" :value="option" />{{ option }}
              </label>
            </template>
            <select v-else-if="field.type === 'select'" v-model="values[i]" :aria-label="field.label" :required="field.required">
              <option v-for="(option, j) in field.options" :key="j" :value="option">{{ option }}</option>
            </select>
            <textarea v-else-if="field.type === 'textarea'" :value="String(values[i])" @input="values[i] = ($event.target as HTMLTextAreaElement).value" :aria-label="field.label" :placeholder="field.placeholder" :required="field.required" rows="3" />
            <input v-else v-model="values[i]" :aria-label="field.label" :placeholder="field.placeholder" :required="field.required" />
          </fieldset>
        </fieldset>
        <p v-if="!fields.length || error" role="alert">{{ error || '这个指令没有可填写的表单字段。' }}</p>
        <footer><button type="button" class="ghost" :disabled="busy" @click="close">取消</button><button :disabled="busy || !fields.length">{{ busy ? '发送中…' : '提交指令' }}</button></footer>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.instruction-form { position: fixed; margin: auto; width: min(420px,calc(100vw - 28px)); max-height: 85dvh; overflow:auto; padding:20px; border:1px solid var(--line); border-radius:16px; background:var(--card); color:var(--fg); }
.instruction-form::backdrop { background:#0007; }
form, fieldset { display:grid; gap:10px; }
fieldset { min-width:0; margin:0; border:0; padding:4px 0; }
legend { font-weight:600; }
h2, p { margin:0; overflow-wrap:anywhere; }
h2 { font-size:18px; }
.form-option, footer { display:flex; align-items:center; gap:8px; }
.form-option input { width:auto; }
footer { justify-content:flex-end; }
[role=alert] { color:var(--err); }
</style>
