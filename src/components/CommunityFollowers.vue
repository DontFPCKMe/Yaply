<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'
import CommunityAvatar from '../console/components/CommunityAvatar.vue'
import Icon from '../console/components/Icon.vue'
import VirtualRows from './VirtualRows.vue'
import type { BoardFollower } from '../plugins/api'

const props = defineProps<{ boardId: number }>()
const emit = defineEmits<{ profile: [BoardFollower] }>()
const ctx = inject<any>('ctx')
const community = ctx.community
const owner = computed(() => community.owns(props.boardId))
const account = computed(() => String(ctx.auth?.state?.user?.id || ''))
const rows = ref<BoardFollower[]>([])
const search = ref('')
const keyword = ref('')
const total = ref(0)
const page = ref(0)
const loading = ref(false)
const more = ref(false)
const error = ref('')
const denied = ref(false)
const actionError = ref('')
const updated = new Set<string>()
const size = 20
let request: AbortController | undefined
let disposed = false

function promoting(user: BoardFollower) {
  return community.state.actions.includes(`board-admin:${props.boardId}:${user.id}`)
}
async function load(reset: boolean) {
  if (loading.value && !reset) return
  if (reset) {
    request?.abort()
    rows.value = []; total.value = 0; page.value = 0; more.value = false
    keyword.value = search.value.trim()
  }
  const active = new AbortController()
  request = active
  loading.value = true
  error.value = ''; denied.value = false
  const identity = account.value
  const next = page.value + 1
  try {
    const response = await ctx.api.baFollowers(props.boardId, { size, page: next, memberName: keyword.value, signal: active.signal })
    if (active.signal.aborted || identity !== account.value) return
    const items = new Map(rows.value.map(row => [row.id, row]))
    const count = items.size
    for (const user of response.list as BoardFollower[]) {
      if (user.id) items.set(user.id, updated.has(user.id) ? { ...user, level: 2 } : user)
    }
    rows.value = [...items.values()]
    total.value = response.total
    page.value = next
    more.value = items.size > count && (total.value ? rows.value.length < total.value : response.list.length >= size)
  } catch (cause: any) {
    if (active.signal.aborted || identity !== account.value) return
    denied.value = cause?.status === 403 || /无权|权限不足|没有权限|仅.*管理|非.*管理|forbidden|permission denied/i.test(cause?.message || '')
    error.value = denied.value ? '云湖仅向该板块的管理者开放关注者列表。' : cause?.message || '无法加载关注者，请稍后重试。'
  } finally { if (request === active) loading.value = false }
}
async function promote(user: BoardFollower) {
  if (user.level >= 2 || promoting(user) || !owner.value || user.id === account.value) return
  actionError.value = ''
  try {
    if (!await community.promoteFollower(props.boardId, user.id) || disposed) return
    updated.add(user.id)
    const row = rows.value.find(item => item.id === user.id)
    if (row) row.level = 2
  } catch (cause: any) { if (!disposed) actionError.value = cause?.message || '无法设置板块管理员' }
}

onMounted(() => { void load(true) })
onBeforeUnmount(() => { disposed = true; request?.abort() })
</script>

<template>
  <section class="board-followers">
    <form v-if="!denied" class="followers-search" @submit.prevent="load(true)">
      <input v-model="search" aria-label="搜索关注者" placeholder="搜索关注者昵称" />
      <button type="submit" class="secondary" :disabled="loading && search.trim() === keyword"><Icon name="search" :size="15" />搜索</button>
    </form>
    <p v-if="total" class="followers-meta">{{ total.toLocaleString('zh-CN') }} {{ keyword ? '条结果' : '人关注' }}</p>
    <ul v-if="rows.length" class="followers-list" aria-label="关注者名单" :aria-busy="loading">
      <VirtualRows :items="rows" :item-key="user => user.id" :estimate="60" spacer-tag="li" scroll-root=".followers-list" v-slot="{ item: user, measure }">
        <li :ref="measure" class="follower-row">
          <button type="button" class="follower-avatar" :aria-label="`查看 ${user.name} 的个人资料`" @click="emit('profile', user)">
            <CommunityAvatar :src="user.avatar" :name="user.name" />
          </button>
          <div class="follower-name"><strong :title="user.name">{{ user.name }}</strong><span>UID {{ user.id }}</span></div>
          <span v-if="user.level >= 2" class="follower-role">管理员</span>
          <button v-else-if="owner && user.id !== account" type="button" class="secondary follower-action" :disabled="promoting(user)" @click="promote(user)">{{ promoting(user) ? '设置中…' : '设为管理员' }}</button>
        </li>
      </VirtualRows>
    </ul>
    <p v-if="loading" class="followers-meta" role="status">正在加载关注者…</p>
    <p v-else-if="!rows.length && !error" class="followers-meta">{{ keyword ? '未找到匹配的关注者。' : '当前没有关注者。' }}</p>
    <p v-if="error" class="followers-error" role="alert">{{ error }}</p>
    <p v-if="actionError" class="followers-error" role="alert">{{ actionError }}</p>
    <button v-if="error && !denied" type="button" class="secondary follower-more" @click="load(false)">重试</button>
    <button v-else-if="more && !error" type="button" class="secondary follower-more" :disabled="loading" @click="load(false)">加载更多关注者</button>
  </section>
</template>

<style scoped>
.board-followers { display:grid; gap:10px; }
.followers-search { display:flex; gap:8px; align-items:center; }
.followers-search input { min-width:0; flex:1; }
.followers-search button,.follower-action,.follower-more { margin:0; white-space:nowrap; }
.followers-meta,.followers-error { margin:0; color:var(--fg2); font-size:12px; }
.followers-error { color:var(--err,var(--fg)); }
.followers-list { max-height:min(42dvh,320px); overflow:auto; overscroll-behavior:contain; list-style:none; margin:0; padding:0; }
.follower-row { display:flex; min-height:60px; align-items:center; gap:10px; padding:7px 2px; border-bottom:1px solid var(--line); }
.follower-avatar { padding:0; border:0; background:none; border-radius:50%; margin:0; }
.follower-avatar :deep(.community-avatar) { width:38px; height:38px; border-radius:50%; font-size:15px; }
.follower-name { display:grid; min-width:0; flex:1; gap:3px; }
.follower-name strong { font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.follower-name span,.follower-role { color:var(--fg2); font-size:11px; }
.follower-action { color:var(--link,var(--fg)); font-size:12px; padding-inline:8px; }
.follower-more { justify-self:start; }
</style>
