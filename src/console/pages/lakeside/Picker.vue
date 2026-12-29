<script setup lang="ts">
import { inject, ref, onBeforeUnmount, nextTick, watch } from 'vue'
import Icon from '../../components/Icon.vue'
import { available, kinds, sourceId, sourceName, lakeApi } from './model'
const props = defineProps<{type:number; selected:string; label:string; optional?:boolean}>()
const emit = defineEmits<{pick:[item:any]}>()
const ctx = inject<any>('ctx')
const open = ref(false), items = ref<any[]>([]), loading = ref(false), error = ref(''), more = ref(true)
const panel = ref<HTMLElement>()
const visited = new Set<string>()
let page = 1, io = new AbortController()
function close() { io.abort(); open.value = false }
onBeforeUnmount(close)
watch(() => props.type, close)
function toggle() {
  if (open.value) return close()
  io = new AbortController()
  visited.clear(); page = 1; items.value = []; more.value = true; loading.value = false
  open.value = true; load()
}
function pick(s:any) { emit('pick',s); close() }
function check() {
  const el = panel.value
  if (el && !error.value && el.scrollHeight-el.scrollTop-el.clientHeight < 80) load()
}
async function load() {
  if (!open.value || loading.value || !more.value) return
  const {signal} = io, type = props.type
  loading.value = true; error.value = ''
  try {
    const api = lakeApi(ctx.api)
    const data = type === 1 ? await api.ownedGroups({page},signal) :
      type === 2 ? await api.myBoards(page,signal) : await api.myPosts(page,signal)
    if (signal.aborted) return
    const rows = type === 1 ? data.list : type === 2 ? data.ba : data.posts
    const key = JSON.stringify(rows.map((s:any)=>sourceId(s,type)))
    if (visited.has(key)) { more.value=false;return }
    visited.add(key)
    const ids = new Set(items.value.map(s => sourceId(s,type)))
    const fresh = rows.filter((s:any) => {
      const id = sourceId(s,type)
      if (!available(s,type) || ids.has(id)) return false
      ids.add(id); return true
    })
    items.value.push(...fresh)
    more.value = !!rows.length && (type === 1 ? data.hasMore === true :
      (data.hasMore ?? rows.length >= 12)) && (fresh.length > 0 || !rows.some((s:any)=>available(s,type)))
    page++
  } catch(e:any) { if (!signal.aborted) error.value = e.code === -101 ? '请重新登录后再选择' : e.message }
  finally { if (!signal.aborted) { loading.value = false; await nextTick(); check() } }
}
</script>
<template>
  <div class="lk-pick" @keydown.esc.stop="close">
    <div class="lk-line">
      <button type="button" class="lk-field" :aria-expanded="open" @click="toggle">
        <span class="lk-cut">{{ selected ? label || selected : (optional ? '关联' : '选择') + kinds[type] }}</span>
        <Icon name="chevronDown" :size="16"/>
      </button>
      <button type="button" v-if="optional && selected" :aria-label="'取消关联'+kinds[type]" @click="pick(null)"><Icon name="close" :size="16"/></button>
    </div>
    <div v-if="open" class="lk-options" ref="panel" @scroll.passive="check">
      <button type="button" v-for="s in items" :key="sourceId(s,type)" :aria-pressed="sourceId(s,type)===selected" @click="pick(s)">
        <span class="lk-cut">{{ sourceName(s) }}</span><small>{{ sourceId(s,type) }}</small>
      </button>
      <small v-if="loading">正在查找可公开的{{ kinds[type] }}…</small>
      <button type="button" v-else-if="error" @click="load">{{ error }} · 重试</button>
      <small v-else-if="!items.length">暂无可公开推荐的{{ kinds[type] }}</small>
    </div>
  </div>
</template>
