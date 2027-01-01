<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, ref, useId, watch, useAttrs } from 'vue'
import Icon from '../console/components/Icon.vue'
import { uiEditable as vUiEditable, uiElementToken } from '../ui-system/runtime'

type Value = string | number
defineOptions({ inheritAttrs: false })
const attrs = useAttrs()
const props = defineProps<{
  modelValue: Value
  options: readonly { value: Value; label: string; disabled?: boolean }[]
  label: string
  placeholder?: string
  disabled?: boolean
  custom?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: Value] }>()
const id = useId()
const ctx = inject<any>('ctx', null)
const menuUiId = computed(() => 'select-menu:' + uiElementToken((ctx?.console?.state.currentPage ?? '') + ':' + props.label))
const trigger = ref<HTMLButtonElement>()
const popup = ref<HTMLElement>()
const customInput = ref<HTMLInputElement>()
const open = ref(false)
const portal = ref<HTMLElement | string>('body')
const customValue = ref('')
const position = ref<Record<string, string>>({})
const options = computed(() => props.custom && props.modelValue && !props.options.some(o => o.value === props.modelValue)
  ? [{ label: String(props.modelValue), value: props.modelValue }, ...props.options]
  : props.options)
const selected = computed(() => options.value.find(o => o.value === props.modelValue)?.label || props.placeholder || '')

function place() {
  const rect = trigger.value?.getBoundingClientRect()
  if (!rect || !rect.width || rect.bottom < 0 || rect.top > window.innerHeight) { close(); return }
  const width = Math.min(window.innerWidth - 16, Math.max(rect.width, props.custom ? 232 : 134))
  const below = window.innerHeight - rect.bottom - 12
  const above = rect.top - 12
  const upward = below < 250 && above > below
  position.value = {
    width: width + 'px',
    left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)) + 'px',
    maxHeight: Math.max(60, Math.min(330, upward ? above : below)) + 'px',
    ...(upward ? { bottom: window.innerHeight - rect.top + 4 + 'px' } : { top: rect.bottom + 4 + 'px' }),
  }
}
function buttons() { return [...(popup.value?.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)') || [])] }
function outside(event: PointerEvent) {
  const target = event.target as Node
  if (target instanceof Element && target.closest('[data-ui-editor]')) return
  if (!popup.value?.contains(target) && !trigger.value?.contains(target)) close()
}
function close(restore = false) {
  if (!open.value) return
  open.value = false
  document.removeEventListener('pointerdown', outside, true)
  window.removeEventListener('resize', place)
  window.removeEventListener('scroll', place, true)
  if (restore) trigger.value?.focus({ preventScroll: true })
}
async function show(last = false) {
  if (props.disabled || open.value) return
  portal.value = trigger.value?.closest<HTMLElement>('dialog[open]') || 'body'
  open.value = true
  customValue.value = ''
  place()
  if (!open.value) return
  document.addEventListener('pointerdown', outside, true)
  window.addEventListener('resize', place)
  window.addEventListener('scroll', place, true)
  await nextTick()
  const items = buttons()
  const active = items.find(button => button.getAttribute('aria-selected') === 'true')
  ;(active || (last ? items.at(-1) : items[0]) || customInput.value)?.focus()
}
function choose(value: Value) {
  close(true)
  emit('update:modelValue', value)
}
function move(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return }
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || event.target === customInput.value) return
  event.preventDefault()
  const items = buttons()
  const index = items.indexOf(document.activeElement as HTMLButtonElement)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
    : (index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length
  items[next]?.focus()
}
function focusOut(event: FocusEvent) {
  if (event.relatedTarget instanceof Element && event.relatedTarget.closest('[data-ui-editor]')) return
  if (!popup.value?.contains(event.relatedTarget as Node) && event.relatedTarget !== trigger.value) close()
}
watch(() => props.disabled, disabled => { if (disabled) close() })
onBeforeUnmount(() => close())
</script>

<template>
  <button v-bind="attrs" ref="trigger" type="button" class="themed-select" :aria-label="label" aria-haspopup="listbox"
    :aria-expanded="open" :aria-controls="open ? id : undefined" :disabled="disabled"
    @click="open ? close(true) : show()" @keydown.down.prevent.stop="show()" @keydown.up.prevent.stop="show(true)"
    @keydown.esc="close(true)">
    <span>{{ selected }}</span><Icon name="down" :size="13" />
  </button>
  <Teleport :to="portal">
    <Transition name="select-menu">
      <div v-if="open" ref="popup" v-ui-editable="{ id: menuUiId, label: label + '选项菜单' }" class="themed-select-menu" :style="position" @keydown="move" @focusout="focusOut">
        <div :id="id" role="listbox" :aria-label="label">
          <button v-for="option in options" :key="option.value" type="button" role="option"
            :aria-selected="option.value === modelValue" :disabled="option.disabled" @click="choose(option.value)">
            <span>{{ option.label }}</span><Icon v-if="option.value === modelValue" name="check" :size="14" />
          </button>
        </div>
        <form v-if="custom" class="select-custom" @submit.prevent="choose(customValue.trim())">
          <input ref="customInput" v-model="customValue" aria-label="自定义代码语言" placeholder="输入自定义语言"
            required maxlength="64" pattern="[A-Za-z0-9][A-Za-z0-9_+.#\-]{0,63}" />
          <button type="submit">使用</button>
        </form>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
button.themed-select {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 7px;
  min-width: 0;
  font: inherit;
  font-size: 13px;
  font-weight: 450;
  background: var(--card);
  color: var(--fg);
  border: 1px solid var(--line);
  padding: 5px 9px;
  border-radius: 7px;
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  white-space: nowrap;
}
.themed-select span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.themed-select svg { flex-shrink: 0; color: var(--fg2); }
.themed-select:hover:not(:disabled) { background: var(--card2); border-color: var(--line2); }
.themed-select[aria-expanded=true] { border-color: var(--acc); box-shadow: 0 0 0 3px var(--acc-soft); }
.themed-select:disabled { opacity: 0.48; cursor: default; box-shadow: none; }
.themed-select-menu {
  position: fixed;
  z-index: 10000;
  box-sizing: border-box;
  overflow: auto;
  padding: 5px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--popover-bg, var(--card));
  backdrop-filter: saturate(180%) blur(22px);
  -webkit-backdrop-filter: saturate(180%) blur(22px);
  color: var(--fg);
  box-shadow: var(--shadow);
  font-size: 13px;
}
.themed-select-menu [role=option] {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  text-align: left;
  border: 0;
  border-radius: 6px;
  background: transparent;
  box-shadow: none;
  color: var(--fg);
  padding: 6px 9px;
  font: inherit;
  font-weight: 450;
}
.themed-select-menu [role=option][aria-selected=true] {
  font-weight: 550;
  background: var(--acc-soft);
  color: var(--link, var(--acc));
}
.themed-select-menu [role=option]:is(:hover, :focus-visible):not(:disabled) {
  background: var(--acc);
  color: var(--on-acc, #ffffff);
  outline: none;
}
.themed-select-menu [role=option]:disabled { opacity: 0.45; cursor: default; }
.themed-select:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
.select-custom {
  display: flex;
  position: sticky;
  bottom: -5px;
  gap: 5px;
  padding: 6px 2px 2px;
  margin-top: 4px;
  border-top: 1px solid var(--line);
  background: var(--card);
}
.select-custom input {
  min-width: 0;
  width: 100%;
  padding: 4px 8px;
  color: var(--fg);
  background: var(--card2);
  border: 1px solid var(--line);
  border-radius: 6px;
}
.select-custom button {
  flex: none;
  padding: 4px 10px;
  color: var(--on-acc, #ffffff);
  background: var(--acc);
  border: 0;
  border-radius: 6px;
}
.select-menu-enter-active, .select-menu-leave-active {
  transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1), transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
}
.select-menu-enter-from, .select-menu-leave-to { opacity: 0; transform: translateY(-4px) scale(0.98); }
@media (prefers-reduced-motion: reduce) { .select-menu-enter-active, .select-menu-leave-active { transition: none; } }
</style>
