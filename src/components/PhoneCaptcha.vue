<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CaptchaAnswer, CaptchaPoint, PhoneCaptcha } from '../core/phone-auth'

const props = defineProps<{ question: PhoneCaptcha }>()
const emit = defineEmits<{ answer: [CaptchaAnswer | null] }>()
const q = props.question
const moving = q.type === 'slide' || q.type === 'drag'
const x = ref(q.type === 'drag' ? q.tileX : 0)
const y = ref(q.tileY)
const angle = ref(0)
const points = ref<CaptchaPoint[]>([])
const maxX = q.width - q.tileWidth
const maxY = q.height - q.tileHeight
const cursor = ref<CaptchaPoint | null>(null)
let drag: (CaptchaPoint & { pointerId: number }) | null = null
const instructions = {
  click: `按提示顺序点击图中的目标${q.count ? `（共 ${q.count} 个）` : ''}。`,
  slide: '拖动拼块或滑杆，将拼块移到缺口。',
  drag: '拖动拼块，或使用下方滑杆调整位置。',
  rotate: '调整下方滑杆，将图片旋转到正向。',
}
const tileStyle = computed(() => ({
  ...position({ x: x.value, y: y.value }), width: `${100 * q.tileWidth / q.width}%`, height: `${100 * q.tileHeight / q.height}%`,
}))
function position(point: CaptchaPoint) {
  return { left: `${100 * point.x / q.width}%`, top: `${100 * point.y / q.height}%` }
}
function clamp(value: number, limit: number) { return Math.round(Math.max(0, Math.min(limit, value))) }
function localPoint(event: PointerEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  return { x: (event.clientX - rect.left) * q.width / rect.width, y: (event.clientY - rect.top) * q.height / rect.height }
}
function updateAnswer() {
  if (q.type === 'click') {
    const n = points.value.length
    emit('answer', n && (!q.count || n === q.count) ? { points: [...points.value] } : null)
  } else if (q.type === 'rotate') emit('answer', { angle: angle.value })
  else if (q.type === 'drag') emit('answer', { x: x.value, y: y.value })
  else emit('answer', { x: x.value })
}
function mark(point: CaptchaPoint) {
  if (points.value.length >= (q.count || 30)) return
  points.value.push({ x: clamp(point.x, q.width), y: clamp(point.y, q.height) })
  updateAnswer()
}
function pointerDown(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary) return
  const point = localPoint(event)
  if (q.type === 'click') { cursor.value = null; mark(point); return }
  if (moving && point.x >= x.value && point.x <= x.value + q.tileWidth && point.y >= y.value && point.y <= y.value + q.tileHeight) {
    drag = { x: point.x - x.value, y: point.y - y.value, pointerId: event.pointerId }
    const image = event.currentTarget as HTMLElement
    image.setPointerCapture(event.pointerId)
  }
}
function pointerMove(event: PointerEvent) {
  if (drag?.pointerId !== event.pointerId) return
  const point = localPoint(event)
  x.value = clamp(point.x - drag.x, maxX)
  if (q.type === 'drag') y.value = clamp(point.y - drag.y, maxY)
  updateAnswer()
}
function keyboard(event: KeyboardEvent) {
  const offsets: Record<string, CaptchaPoint> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } }
  const current = cursor.value || { x: Math.round(q.width / 2), y: Math.round(q.height / 2) }
  const offset = offsets[event.key]
  if (offset) {
    event.preventDefault()
    const step = event.shiftKey ? 10 : 1
    cursor.value = { x: clamp(current.x + offset.x * step, q.width), y: clamp(current.y + offset.y * step, q.height) }
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    mark(current)
  }
}
function reset() {
  points.value = []
  cursor.value = null
  x.value = q.type === 'drag' ? q.tileX : 0
  y.value = q.tileY
  angle.value = 0
  emit('answer', null)
}
</script>

<template>
  <div class="phone-captcha">
    <p>{{ instructions[q.type] }}</p>
    <img v-if="q.thumb" class="captcha-hint" :src="q.thumb" alt="验证码提示" draggable="false" />
    <div class="captcha-image" :class="{ moving, clickable: q.type === 'click' }"
         :style="{ aspectRatio: `${q.width} / ${q.height}` }" :tabindex="q.type === 'click' ? 0 : undefined"
         :aria-label="q.type === 'click' ? '验证码图片，可用方向键移动并按回车选点' : undefined"
         @pointerdown="pointerDown" @pointermove="pointerMove" @lostpointercapture="drag = null"
         @keydown="q.type === 'click' && keyboard($event)">
      <img class="captcha-master" :src="q.master" alt="云湖人机验证图片" :style="{ transform: `rotate(${angle}deg)` }" draggable="false" />
      <img v-if="moving" class="captcha-tile" :src="q.tile" alt="验证码拼块" :style="tileStyle" draggable="false" />
      <span v-for="(point, i) in points" :key="i" class="captcha-point" :style="position(point)">{{ i + 1 }}</span>
      <span v-if="cursor" class="captcha-cursor" :style="position(cursor)" aria-hidden="true"></span>
    </div>
    <label v-if="moving">水平位置<input v-model.number="x" type="range" min="0" :max="maxX" @input="updateAnswer" /></label>
    <label v-if="q.type === 'drag'">垂直位置<input v-model.number="y" type="range" min="0" :max="maxY" @input="updateAnswer" /></label>
    <label v-if="q.type === 'rotate'">旋转角度 {{ angle }}°<input v-model.number="angle" type="range" min="0" max="360" @input="updateAnswer" /></label>
    <button type="button" class="ghost tiny" @click="reset">重置答案</button>
  </div>
</template>

<style scoped>
.phone-captcha { display:grid; justify-items:start; gap:8px; padding:12px; border:1px solid var(--line); border-radius:12px; }
.phone-captcha p { margin:0; color:var(--fg2); font-size:12px; }
.captcha-hint { max-width:100%; max-height:60px; object-fit:contain; }
.captcha-image { position:relative; width:min(100%,330px); overflow:hidden; border-radius:8px; user-select:none; }
.captcha-image:is(.moving,.clickable) { touch-action:none; }
.captcha-image.moving { cursor:grab; }
.captcha-image.clickable { cursor:crosshair; }
.captcha-master { width:100%; height:100%; display:block; pointer-events:none; }
.captcha-tile { position:absolute; pointer-events:none; }
.captcha-point,.captcha-cursor { position:absolute; transform:translate(-50%,-50%); display:grid; place-items:center; width:20px; height:20px; border-radius:50%; background:var(--acc); color:var(--acc-fg,#201435); font-size:11px; pointer-events:none; }
.captcha-cursor { background:transparent; border:2px solid #fff; box-shadow:0 0 0 1px #000; }
.phone-captcha label { width:100%; margin:0; }
.phone-captcha input[type="range"] { padding:0; height:24px; accent-color:var(--acc); }
</style>
