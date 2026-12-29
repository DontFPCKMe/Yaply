<script setup lang="ts" generic="T = any">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import VirtualRows from './VirtualRows.vue'

const props = defineProps<{
  items: readonly T[]
  itemKey: (item: T) => string | number
  cellWidth: number
  estimate: number
  gap: number
  scrollRoot: string
  compact?: boolean
}>()
const grid = ref<HTMLElement>()
const columns = ref(1)
let observer: ResizeObserver | undefined
onMounted(() => {
  if (!grid.value) return
  const resize = () => {
    if (!grid.value) return
    columns.value = Math.max(1, Math.floor((grid.value.clientWidth + props.gap) / (props.cellWidth + props.gap)))
  }
  resize()
  observer = new ResizeObserver(resize)
  observer.observe(grid.value)
})
onBeforeUnmount(() => observer?.disconnect())
const rows = computed(() => {
  const result: T[][] = []
  for (let i = 0; i < props.items.length; i += columns.value) result.push(props.items.slice(i, i + columns.value))
  return result
})
const style = computed(() => ({
  gridTemplateColumns: 'repeat(' + columns.value + ', ' + (props.compact ? 'minmax(0,' + props.cellWidth + 'px)' : 'minmax(0,1fr)') + ')',
  columnGap: props.gap + 'px',
  paddingBottom: props.gap + 'px',
}))
</script>

<template>
  <div ref="grid" class="virtual-grid">
    <VirtualRows :items="rows" :item-key="row => itemKey(row[0])" :estimate="estimate" :scroll-root="scrollRoot" v-slot="{ item: row, measure }">
      <div :ref="measure" class="virtual-grid-row" :style="style">
        <template v-for="item in row" :key="itemKey(item)"><slot :item="item" /></template>
      </div>
    </VirtualRows>
  </div>
</template>

<style>
.virtual-grid { display:block; min-width:0; }
.virtual-grid-row { display:grid; min-width:0; }
</style>
