<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import Icon from '../console/components/Icon.vue'
import VirtualRows from './VirtualRows.vue'
import { resUrl } from '../core/res'
import { CHAT_TYPE_LABEL, fallbackAvatar } from '../core/util'
import { conversationTargetKey, type ConversationTarget } from '../core/conversation-targets'

const props = defineProps<{
  targets: ConversationTarget[]
  selected: ReadonlySet<string>
  disabled?: boolean
  currentGroup?: string
}>()
const emit = defineEmits<{ choose: [target: ConversationTarget] }>()
const query = ref('')
const type = ref(0)
const search = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const tabs = [{ type: 0, label: '全部' }, { type: 1, label: '私聊' }, { type: 2, label: '群聊' }, { type: 3, label: '机器人' }]
const normalize = (text: string) => text.normalize('NFKC').toLocaleLowerCase()
const visible = computed(() => {
  const keyword = normalize(query.value.trim())
  return props.targets.filter(target => (!type.value || target.type === type.value)
    && (!keyword || normalize([target.name, target.remark, target.id].join(' ')).includes(keyword)))
})
watch([query, type], () => { if (list.value) list.value.scrollTop = 0 })
onMounted(() => search.value?.focus({ preventScroll: true }))
</script>

<template>
  <div class="target-picker">
    <div class="target-search">
      <Icon name="search" :size="17" />
      <input ref="search" v-model="query" aria-label="搜索会话" placeholder="搜索会话名称、备注或云湖 ID" :disabled="disabled" @keydown.enter.prevent />
      <button v-if="query" type="button" class="ghost small" aria-label="清空会话搜索" :disabled="disabled" @click="query = ''; search?.focus()"><Icon name="close" :size="15" /></button>
    </div>
    <div class="target-tabs" role="group" aria-label="会话类型">
      <button v-for="tab in tabs" :key="tab.type" type="button" :aria-pressed="type === tab.type" :disabled="disabled" @click="type = tab.type">{{ tab.label }}</button>
      <span role="status">{{ visible.length }} 个会话</span>
    </div>
    <ul ref="list" class="target-list" aria-label="选择会话">
      <VirtualRows :items="visible" :item-key="conversationTargetKey" :estimate="56" spacer-tag="li" v-slot="{ item: target, measure }">
        <li :ref="measure">
          <button type="button" class="target-row" :aria-pressed="selected.has(conversationTargetKey(target))" :disabled="disabled" @click="emit('choose', target)">
            <img :src="target.avatar ? resUrl(target.avatar) : fallbackAvatar(target.name)" alt="" loading="lazy" @error="(e: any) => e.target.src = fallbackAvatar(target.name)" />
            <span class="target-name"><b>{{ target.remark || target.name || target.id }}</b><small>{{ target.id }}</small></span>
            <span class="target-type">{{ target.type === 2 && String(target.id) === currentGroup ? '本群' : CHAT_TYPE_LABEL[target.type] }}</span>
            <span class="target-check" aria-hidden="true"><Icon name="check" :size="14" /></span>
          </button>
        </li>
      </VirtualRows>
      <li v-if="!visible.length" class="target-empty">{{ query.trim() || type ? '没有匹配的会话' : '暂无可选会话' }}</li>
    </ul>
  </div>
</template>

<style scoped>
.target-picker { display:flex; flex-direction:column; min-height:0; gap:10px; }
.target-search { display:flex; align-items:center; gap:9px; padding:0 10px; min-height:42px; border:1px solid var(--line); border-radius:10px; background:var(--card2); color:var(--fg2); }
.target-search:focus-within { border-color:var(--link,var(--acc)); }
.target-search input { flex:1; min-width:0; padding:8px 0; border:0; background:transparent; box-shadow:none; outline:none; }
.target-tabs { display:flex; align-items:center; gap:5px; flex-wrap:wrap; }
.target-tabs button { padding:5px 10px; border:0; border-radius:8px; background:transparent; color:var(--fg2); font-size:12px; }
.target-tabs button[aria-pressed=true] { background:var(--acc-soft); color:var(--fg); }
.target-tabs span { margin-left:auto; color:var(--fg2); font-size:11px; }
.target-list { overflow:auto; max-height:min(320px,38dvh); min-height:64px; overscroll-behavior:contain; scrollbar-gutter:stable; margin:0; padding:0; list-style:none; }
.target-row { display:flex; width:100%; min-height:56px; align-items:center; gap:10px; padding:7px 9px; border:0; border-radius:9px; background:transparent; color:var(--fg); text-align:left; }
.target-row, .target-tabs button, .target-search { transition:background-color .16s,border-color .16s,transform .16s; }
.target-row:active:not(:disabled), .target-tabs button:active:not(:disabled) { transform:scale(.985); }
.target-check { display:grid; place-items:center; flex:none; width:18px; height:18px; border:1px solid var(--line); border-radius:5px; color:var(--on-acc,#fff); transition:background-color .16s,border-color .16s; }
.target-check svg { opacity:0; transform:scale(.65); transition:opacity .16s,transform .16s; }
.target-row[aria-pressed=true] .target-check { background:var(--acc); border-color:var(--acc); }
.target-row[aria-pressed=true] .target-check svg { opacity:1; transform:scale(1); }
@media (prefers-reduced-motion:reduce) { .target-row, .target-tabs button, .target-search, .target-check, .target-check svg { transition:none; } }
.target-row:hover { background:var(--card2); }
.target-row[aria-pressed=true] { background:var(--acc-soft); }
.target-row img { width:34px; height:34px; flex:none; object-fit:cover; border-radius:9px; }
.target-name { flex:1; min-width:0; }
.target-name b,.target-name small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.target-name small,.target-type { color:var(--fg2); font-size:11px; }
.target-empty { padding:20px 8px; text-align:center; color:var(--fg2); }
</style>
