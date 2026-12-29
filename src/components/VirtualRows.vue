<script setup lang="ts" generic="T = any">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type ComponentPublicInstance } from 'vue'

const props = defineProps<{
  items: readonly T[]
  itemKey: (item: T, index: number) => string | number
  estimate: number
  spacerTag?: 'div' | 'li'
  scrollRoot?: string
  endOnScrollAttempt?: boolean
}>()
const emit = defineEmits<{ nearEnd: [] }>()
const marker = ref<HTMLElement>()
const measured = new Map<string | number, number>()
const elements = new Map<Element, string | number>()
const observed = new Map<string | number, Element>()
const revision = ref(0)
const start = ref(0), end = ref(0)
let root: HTMLElement | null = null
let scrollTarget: Window | HTMLElement | null = null
let observer: ResizeObserver | undefined
let frame = 0
let fromScroll = false
let scrollTop = 0
let touchStartY: number | undefined
const overscan = 480
const virtual = computed(() => props.items.length > 20)
const offsets = computed(() => {
  void revision.value
  const positions = [0]
  props.items.forEach((item, index) => {
    positions.push(positions[index] + (measured.get(props.itemKey(item, index)) ?? props.estimate))
  })
  return positions
})
const visible = computed(() => {
  const first = virtual.value && start.value < props.items.length ? start.value : 0
  const last = virtual.value ? (end.value || Math.ceil((600 + overscan) / props.estimate)) : props.items.length
  return props.items.slice(first, last).map((item, index) => {
    const position = first + index
    return { item, position, key: props.itemKey(item, position) }
  })
})
const before = computed(() => virtual.value ? offsets.value[visible.value[0]?.position ?? 0] : 0)
const after = computed(() => {
  const last = visible.value.at(-1)?.position
  return virtual.value && last !== undefined ? offsets.value.at(-1)! - offsets.value[last + 1] : 0
})
function indexAt(y: number) {
  const positions = offsets.value
  let low = 0, high = positions.length - 1
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (positions[mid] <= y) low = mid
    else high = mid - 1
  }
  return low
}
function update() {
  frame = 0
  const scrolled = fromScroll
  fromScroll = false
  if (!root || !marker.value || root.clientHeight === 0) return
  const viewportTop = scrollTarget === window ? 0 : root.getBoundingClientRect().top + root.clientTop
  const top = viewportTop - marker.value.getBoundingClientRect().top
  const bottom = top + root.clientHeight
  const length = props.items.length
  start.value = Math.min(indexAt(top - overscan), Math.max(0, length - 1))
  end.value = Math.min(length, indexAt(bottom + overscan) + 1)
  if (end.value <= start.value) end.value = start.value + 1
  if (scrolled && bottom > 0 && bottom + 160 >= offsets.value.at(-1)!) emit('nearEnd')
}
function schedule(scrolled = false) {
  fromScroll ||= scrolled
  if (!frame) frame = requestAnimationFrame(update)
}
function onScroll() {
  const previous = scrollTop
  scrollTop = root?.scrollTop ?? 0
  schedule(!props.endOnScrollAttempt || scrollTop > previous)
}
function atScrollLimit() {
  return root && root.scrollHeight - root.clientHeight - root.scrollTop <= 1
}
function onWheel(event: WheelEvent) {
  if (!event.ctrlKey && event.deltaY > Math.abs(event.deltaX) && atScrollLimit()) schedule(true)
}
function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey
    || !['ArrowDown', 'PageDown', 'End'].includes(event.key)) return
  if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return
  if (atScrollLimit()) schedule(true)
}
function onTouchStart(event: TouchEvent) {
  touchStartY = atScrollLimit() && event.touches.length === 1 ? event.touches[0].clientY : undefined
}
function onTouchEnd(event: TouchEvent) {
  const startY = touchStartY
  touchStartY = undefined
  if (startY !== undefined && startY - event.changedTouches[0]?.clientY > 24 && atScrollLimit()) schedule(true)
}
function measure(key: string | number, value: Element | ComponentPublicInstance | null) {
  const element = value instanceof Element ? value : value?.$el
  const old = observed.get(key)
  if (old === element) return
  if (old) { observer?.unobserve(old); elements.delete(old); observed.delete(key) }
  if (!(element instanceof Element)) return
  observed.set(key, element); elements.set(element, key)
  observer?.observe(element)
}
onMounted(() => {
  const parent = marker.value?.parentElement
  root = props.scrollRoot ? parent?.closest<HTMLElement>(props.scrollRoot) ?? document.scrollingElement as HTMLElement : parent ?? null
  if (!root) return
  scrollTop = root.scrollTop
  scrollTarget = root === document.scrollingElement ? window : root
  scrollTarget.addEventListener('scroll', onScroll, { passive: true })
  // A filtered list can be too short to scroll while unrequested pages still exist.
  if (props.endOnScrollAttempt) {
    root.addEventListener('wheel', onWheel, { passive: true })
    root.addEventListener('keydown', onKeydown)
    root.addEventListener('touchstart', onTouchStart, { passive: true })
    root.addEventListener('touchend', onTouchEnd, { passive: true })
  }
  observer = new ResizeObserver(entries => {
    let changed = false
    for (const { target } of entries) {
      const key = elements.get(target)
      if (key === undefined) continue
      const style = getComputedStyle(target)
      const height = (target as HTMLElement).offsetHeight + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0)
      if (height > 0 && height !== measured.get(key)) { measured.set(key, height); changed = true }
    }
    if (changed) revision.value++
    schedule()
  })
  observer.observe(root)
  if (parent && root !== parent) observer.observe(parent)
  for (const element of elements.keys()) observer.observe(element)
  update()
})
watch([() => props.items, () => props.items.length], async () => {
  const keys = new Set(props.items.map(props.itemKey))
  for (const key of measured.keys()) if (!keys.has(key)) measured.delete(key)
  await nextTick()
  update()
})
function scrollToIndex(index: number) {
  if (!root || !marker.value || index < 0 || index >= props.items.length) return
  const viewportTop = scrollTarget === window ? 0 : root.getBoundingClientRect().top + root.clientTop
  root.scrollTop += marker.value.getBoundingClientRect().top - viewportTop + offsets.value[index]
    - Math.max(0, (root.clientHeight - props.estimate) / 2)
  update()
}
defineExpose({ scrollToIndex })
onBeforeUnmount(() => {
  scrollTarget?.removeEventListener('scroll', onScroll)
  if (props.endOnScrollAttempt) {
    root?.removeEventListener('wheel', onWheel)
    root?.removeEventListener('keydown', onKeydown)
    root?.removeEventListener('touchstart', onTouchStart)
    root?.removeEventListener('touchend', onTouchEnd)
  }
  observer?.disconnect()
  cancelAnimationFrame(frame)
})
</script>

<template>
  <component :is="spacerTag || 'div'" ref="marker" class="virtual-spacer" aria-hidden="true" :style="{ height: before + 'px' }" />
  <template v-for="row in visible" :key="row.key">
    <slot :item="row.item" :index="row.position" :measure="(element: any) => measure(row.key, element)" />
  </template>
  <component v-if="after" :is="spacerTag || 'div'" class="virtual-spacer" aria-hidden="true" :style="{ height: after + 'px' }" />
</template>

<style>
.virtual-spacer {
  display: block !important;
  grid-column: 1 / -1;
  flex: none;
  box-sizing: border-box;
  min-height: 0 !important;
  padding: 0 !important;
  margin: 0 !important;
  border: 0 !important;
  pointer-events: none;
  overflow-anchor: none;
}
</style>
