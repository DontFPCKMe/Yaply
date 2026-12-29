<script setup lang="ts">
import { computed, ref } from 'vue'
import { DEFAULT_EASING, DEFAULT_STEPS } from './motion'
import { MOTION_EFFECTS, MOTION_LIMITS, type UiMotionEffect, type UiMotionStep, type UiMotionTrigger, type UiNodeMotion } from './schema'

const props = defineProps<{ motion?: UiNodeMotion; fallback?: UiNodeMotion }>()
const emit = defineEmits<{
  change: [trigger: UiMotionTrigger, step?: UiMotionStep]
  preview: [trigger: UiMotionTrigger]
}>()

const labels: Record<UiMotionTrigger, string> = { enter: '入场', hover: '悬停', press: '按压', focus: '聚焦' }
const effects: Record<UiMotionEffect, string> = {
  none: '关闭此动画', fade: '淡入', rise: '从下方滑入', drop: '从上方滑入',
  fromLeft: '从左侧滑入', fromRight: '从右侧滑入', scale: '缩小', grow: '放大',
  brighten: '提亮', dim: '变暗', lift: '上移', sink: '下沉',
}
const curves = [
  [DEFAULT_EASING, '快速减速'], ['ease-out', '减速'], ['ease-in', '加速'],
  ['ease-in-out', '先加速后减速'], ['linear', '匀速'],
]
const trigger = ref<UiMotionTrigger>('enter')
const current = computed(() => props.motion?.[trigger.value])
const inherited = computed(() => props.fallback?.[trigger.value])
const step = computed(() => current.value ?? inherited.value ?? DEFAULT_STEPS[trigger.value])
const canPreview = computed(() => step.value.effect !== 'none' && (!props.fallback || !!(current.value ?? inherited.value)))
const effectLabel = computed(() => trigger.value === 'enter' ? '图层入场动画' : '图层' + labels[trigger.value] + '动画')
const isSlide = computed(() => ['rise', 'drop', 'fromLeft', 'fromRight', 'lift', 'sink'].includes(step.value.effect))
const curve = computed(() => curves.some(([value]) => step.value.easing === value) ? step.value.easing : 'custom')
const customCurve = ref(false)

function setEffect(effect: UiMotionEffect | '') {
  emit('change', trigger.value, effect ? { ...step.value, effect } : undefined)
}
function setNumber(key: 'duration' | 'delay' | 'amount', input: HTMLInputElement) {
  const value = input.valueAsNumber
  if (!Number.isFinite(value)) { input.value = String(step.value[key]); return }
  const bounded = Math.min(MOTION_LIMITS[key], Math.max(0, value))
  input.value = String(bounded)
  emit('change', trigger.value, { ...step.value, [key]: bounded })
}
function setCurve(easing: string) {
  customCurve.value = easing === 'custom'
  if (!customCurve.value) emit('change', trigger.value, { ...step.value, easing })
}
</script>

<template>
  <section class="yh-control-motion">
    <h3>控件动画</h3>
    <div class="yh-studio-device" role="group" aria-label="动画触发方式">
      <button
        v-for="(label, key) in labels" :key="key" type="button"
        :class="{ on: trigger === key }" :aria-pressed="trigger === key"
        @click="trigger = key; customCurve = false"
      >{{ label }}<span v-if="motion?.[key]" aria-hidden="true"> ·</span></button>
    </div>
    <label>效果
      <select :aria-label="effectLabel" :value="current?.effect ?? ''" @change="setEffect(($event.target as HTMLSelectElement).value as UiMotionEffect | '')">
        <option value="">{{ fallback ? '跟随控件包或软件默认' : '跟随方案默认' }}</option>
        <option v-for="effect in MOTION_EFFECTS[trigger]" :key="effect" :value="effect">{{ effects[effect] }}</option>
      </select>
    </label>
    <template v-if="current && current.effect !== 'none'">
      <div class="yh-field-grid">
        <label>时长（ms）
          <input aria-label="图层动画时长" type="number" min="0" :max="MOTION_LIMITS.duration" step="1"
            :value="current.duration" @change="setNumber('duration', $event.target as HTMLInputElement)" />
        </label>
        <label>延迟（ms）
          <input type="number" min="0" :max="MOTION_LIMITS.delay" step="1"
            :value="current.delay" @change="setNumber('delay', $event.target as HTMLInputElement)" />
        </label>
      </div>
      <label v-if="current.effect !== 'fade'">{{ isSlide ? '位移（px）' : '强度（%）' }}
        <input type="number" min="0" :max="MOTION_LIMITS.amount" step="1"
          :value="current.amount" @change="setNumber('amount', $event.target as HTMLInputElement)" />
      </label>
      <label>缓动曲线
        <select :value="customCurve ? 'custom' : curve" @change="setCurve(($event.target as HTMLSelectElement).value)">
          <option v-for="[value, name] in curves" :key="value" :value="value">{{ name }}</option>
          <option value="custom">自定义曲线</option>
        </select>
      </label>
      <label v-if="customCurve || curve === 'custom'">CSS 缓动曲线
        <input :value="current.easing" placeholder="cubic-bezier(0.2,0.8,0.3,1)"
          @change="emit('change', trigger, { ...current, easing: ($event.target as HTMLInputElement).value.trim() })" />
      </label>
    </template>
    <button type="button" class="yh-motion-preview" :disabled="!canPreview" @click="emit('preview', trigger)">预览图层动画</button>
  </section>
</template>
