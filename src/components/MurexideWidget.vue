<script setup lang="ts">
import { computed } from 'vue'
import type { Interaction, Widget } from '../plugins/murexide/bridge'

defineOptions({ name: 'MurexideWidget' })
const props = defineProps<{ widget: Widget; busy?: boolean }>()
const emit = defineEmits<{ interact: [Interaction] }>()
const colors = new Map(Object.entries({
  primary:'var(--acc)', onPrimary:'var(--on-acc,white)', primaryContainer:'var(--acc-soft)',
  onPrimaryContainer:'var(--acc)', surface:'var(--card)', surfaceVariant:'var(--card2)',
  surfaceContainerHighest:'var(--card2)', onSurface:'var(--fg)', onSurfaceVariant:'var(--fg2)',
  background:'var(--bg)', onBackground:'var(--fg)', outline:'var(--line)', error:'var(--danger,#bd3333)'
}))
function color(raw = '') {
  const value = String(raw)
  if (/^#[a-f0-9]{8}$/i.test(value)) return '#' + value.slice(3) + value.slice(1,3)
  return /^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(value) ? value : colors.get(value.replace(/^MaterialTheme[.]colorScheme[.]/,''))
}
function length(v: unknown, max = 1600) {
  if (/^(match|fill|fillmaxwidth|fillmaxheight)$/i.test(String(v))) return '100%'
  const n = Number(v)
  return Number.isFinite(n) ? Math.max(0, Math.min(max,n)) + 'px' : undefined
}
const presentation = computed(() => {
  const w = props.widget, row = w.type === 'row'
  const alignment = new Map([['center','center'],['end','flex-end'],['start','flex-start'],['spaceBetween','space-between']]).get(w.align || '')
  const scroll = ['1','true'].includes(String(w.scrollable))
  return {width:length(w.width),height:length(w.height),maxWidth:'100%',boxSizing:'border-box' as const,
    fontSize:length(w.size,120), color:color(w.color), backgroundColor:color(w.background),
    paddingInline:length(w.paddingH ?? w.padding,120),paddingBlock:length(w.paddingV ?? w.padding,120),
    justifyContent:row ? alignment : undefined,alignItems:row ? undefined : alignment,
    overflow:scroll?'auto':undefined,maxHeight:scroll?'60vh':undefined,flexWrap:scroll && row?'nowrap' as const:undefined}
})
const inactive = computed(() => props.busy || props.widget.enabled === false)
const label = computed(() => String(props.widget.content ?? props.widget.title ?? props.widget.model ?? ''))
const children = computed(() => Array.isArray(props.widget.children) ? props.widget.children : [])
const options = computed(() => Array.isArray(props.widget.options) ? props.widget.options : [])
const image = computed(() => {
  try {
    const url = new URL(label.value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''
  } catch { return '' }
})
function update(value: Interaction['value']) {
  if (!inactive.value && props.widget.model) emit('interact', { model: props.widget.model, value })
}
function click() {
  if (!inactive.value && props.widget.callback) emit('interact', { callback: props.widget.callback })
}
</script>
<template>
  <div :style="presentation" v-if="['column','row','scroll','card','settingscard'].includes(widget.type)" class="lua-layout" :role="widget.callback ? 'button' : undefined" :tabindex="widget.callback && !inactive ? 0 : undefined" @click="($event.target as HTMLElement).closest('button,input,label,select,[role=button]') === $event.currentTarget && click()" @keydown.enter.self="click" @keydown.space.self.prevent="click" :class="'lua-' + widget.type">
    <strong v-if="widget.title">{{ widget.title }}</strong>
    <small v-if="widget.subtitle">{{ widget.subtitle }}</small>
    <MurexideWidget v-for="(child, i) in children" :key="i" :widget="child" :busy="inactive" @interact="emit('interact', $event)" />
  </div>
  <button :style="presentation" v-else-if="widget.type === 'button' || widget.type === 'iconbutton'" type="button" :disabled="inactive" @click="click">{{ label || widget.icon || '按钮' }}</button>
  <label :style="presentation" v-else-if="widget.type === 'textfield'" class="lua-field"><span>{{ label }}</span><input :value="widget.value ?? ''" :placeholder="widget.placeholder" :disabled="inactive" @change="update(($event.target as HTMLInputElement).value)" /></label>
  <label :style="presentation" v-else-if="widget.type === 'dropdown'" class="lua-field"><span>{{ label }}</span><select :value="widget.value ?? ''" :disabled="inactive" @change="update(($event.target as HTMLSelectElement).value)"><option v-for="option in options" :key="option">{{ option }}</option></select></label>
  <label :style="presentation" v-else-if="widget.type === 'switch' || widget.type === 'checkbox'" class="lua-check"><input type="checkbox" :role="widget.type === 'switch' ? 'switch' : undefined" :checked="widget.value === true || widget.value === 1 || widget.value === 'true'" :disabled="inactive" @change="update(($event.target as HTMLInputElement).checked)" />{{ label }}</label>
  <label :style="presentation" v-else-if="widget.type === 'slider'" class="lua-field"><span>{{ label }}</span><input type="range" :min="widget.min ?? 0" :max="widget.max ?? 100" :step="widget.step ?? 1" :value="widget.value ?? widget.min ?? 0" :disabled="inactive" @change="update(($event.target as HTMLInputElement).valueAsNumber)" /></label>
  <img :style="presentation" v-else-if="widget.type === 'image' && image" :src="image" alt="" loading="lazy" referrerpolicy="no-referrer" />
  <hr :style="presentation" v-else-if="widget.type === 'divider'" />
  <span :style="presentation" v-else-if="widget.type === 'spacer'" class="lua-spacer"></span>
  <span :style="presentation" v-else>{{ label || widget.icon }}</span>
</template>
<style scoped>
.lua-layout,.lua-field { display:flex; flex-direction:column; gap:8px; min-width:0; }
.lua-row,.lua-check { flex-direction:row; display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
.lua-check input { width:auto; }
.lua-card,.lua-settingscard { border:1px solid var(--line); border-radius:12px; padding:12px; }
.lua-scroll { overflow:auto; max-height:50vh; }
.lua-spacer { min-width:8px; min-height:8px; }
img { max-width:100%; max-height:240px; object-fit:contain; }
[role=button]{cursor:pointer;transition:box-shadow .16s,transform .16s}
[role=button]:hover{box-shadow:0 0 0 2px var(--acc-soft)}
[role=button]:active{transform:scale(.99)}
button { transition:background .16s,transform .16s; }
button:active { transform:scale(.96); }
@media (prefers-reduced-motion:reduce) { [role=button]{cursor:pointer;transition:box-shadow .16s,transform .16s}
[role=button]:hover{box-shadow:0 0 0 2px var(--acc-soft)}
[role=button]:active{transform:scale(.99)}
button,[role=button] { transition:none;transform:none!important; } }
</style>
