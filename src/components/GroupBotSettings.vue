<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'

type Setting = Record<string, any>
type Value = string | boolean | string[]
const props = defineProps<{ groupId: string; bot: { id: string; name: string; items: Setting[] } }>()
const emit = defineEmits<{ close: []; saved: [Setting[]] }>()
const ctx = inject<any>('ctx')
const dialog = ref<HTMLDialogElement>()
const fields = computed(() => props.bot.items.filter(raw => raw && typeof raw === 'object' && !Array.isArray(raw)).map((raw, i) => {
  function prop(key: string) {
    const blueprint = Array.isArray(raw.props) ? raw.props.find(item => item?.type === key) : undefined
    return raw.propsValue?.[key] ?? (blueprint?.name === blueprint?.value ? undefined : blueprint?.value)
  }
  const options = (value: unknown) => [...new Set((Array.isArray(value) ? value : String(value ?? '').split('#')).map(String).map(s => s.trim()).filter(Boolean))]
  const candidate = raw.value ?? prop('defaultValue') ?? prop('value')
  const type = String(raw.type || 'input')
  const value: Value = type === 'switch' ? /^(1|true)$/i.test(String(candidate))
    : type === 'checkbox' ? options(candidate) : String(candidate ?? '')
  return { raw, type, value, label: String(prop('label') || raw.title || '字段 ' + (i + 1)), options: options(prop('options')), placeholder: String(prop('placeholder') ?? '') }
}))
const values = ref<Value[]>(fields.value.map(field => field.value))
const saving = ref(false), error = ref('')
let mounted = true
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => { mounted = false; dialog.value?.close() })
function close() { if (!saving.value) emit('close') }
async function save() {
  if (saving.value || !fields.value.length) return
  const items = fields.value.map((field, i) => ({ ...field.raw, value: values.value[i] }))
  saving.value = true
  error.value = ''
  try {
    await ctx.api.saveGroupBotSettings(props.groupId, props.bot.id, items)
    if (mounted) {
      ctx.ui.toast('机器人设置已保存', 'success')
      emit('saved', items)
    }
  } catch (e: any) { error.value = e?.message || '保存失败' }
  finally { saving.value = false }
}
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="bot-settings" aria-labelledby="bot-settings-title" @cancel.prevent="close">
      <form @submit.prevent="save">
        <header><h2 id="bot-settings-title">{{ bot.name || bot.id }} · 机器人设置</h2></header>
        <fieldset :disabled="saving">
          <fieldset v-for="(field, i) in fields" :key="i" class="bot-field">
            <legend>{{ field.label }}</legend>
            <label v-if="field.type === 'switch'" class="bot-option"><input v-model="values[i]" type="checkbox" role="switch" />开启</label>
            <template v-else-if="field.type === 'radio' || field.type === 'checkbox'">
              <label v-for="option in field.options" :key="option" class="bot-option">
                <input v-if="field.type === 'radio'" v-model="values[i]" type="radio" :name="'bot-field-' + i" :value="option" />
                <input v-else v-model="values[i]" type="checkbox" :value="option" />{{ option }}
              </label>
            </template>
            <select v-else-if="field.type === 'select'" v-model="values[i]" :aria-label="field.label">
              <option v-if="!field.options.includes(String(values[i]))" :value="values[i]">{{ values[i] || '请选择' }}</option>
              <option v-for="option in field.options" :key="option" :value="option">{{ option }}</option>
            </select>
            <textarea v-else-if="field.type === 'textarea'" :value="String(values[i])" @input="values[i] = ($event.target as HTMLTextAreaElement).value" :aria-label="field.label" :placeholder="field.placeholder" rows="3"></textarea>
            <input v-else v-model="values[i]" :aria-label="field.label" :placeholder="field.placeholder" />
          </fieldset>
        </fieldset>
        <p v-if="error" role="alert">{{ error }}</p>
        <footer><button type="button" class="ghost" :disabled="saving" @click="close">取消</button><button :disabled="saving">{{ saving ? '保存中…' : '保存' }}</button></footer>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.bot-settings { width:min(460px,calc(100vw - 32px)); max-height:85vh; padding:0; border:1px solid var(--line); border-radius:18px;
  background:var(--bg2,var(--card)); color:var(--fg); animation:bot-settings-in .18s ease-out both; }
.bot-settings::backdrop { background:#0008; }
.bot-settings form,.bot-settings fieldset { display:grid; gap:12px; }
.bot-settings form { padding:20px; }
.bot-settings header h2 { font-size:17px; margin:0; }
.bot-settings footer { display:flex; justify-content:flex-end; gap:12px; }
.bot-settings fieldset { min-width:0; border:0; margin:0; padding:0; }
.bot-settings .bot-field { padding-block:6px 9px; }
.bot-option { display:flex; align-items:center; gap:8px; }
.bot-option input { width:auto; }
.bot-field :is(input:not([type=radio],[type=checkbox]),select,textarea) { width:100%; }
.bot-settings p { color:var(--err); }
.bot-settings button { transition:background .16s,transform .16s; }
.bot-settings button:active { transform:scale(.96); }
@keyframes bot-settings-in { from { opacity:0; transform:translateY(8px) scale(.98); } }
@media (prefers-reduced-motion:reduce) { .bot-settings,.bot-settings button { animation:none; transition:none; } }
</style>
