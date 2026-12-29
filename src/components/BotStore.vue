<script setup lang="ts">
import { computed, inject, nextTick, onMounted, ref, shallowRef, reactive, onBeforeUnmount } from 'vue'
import BotIdentity from './BotIdentity.vue'
import VirtualRows from './VirtualRows.vue'
import Icon from '../console/components/Icon.vue'
const ctx = inject<any>('ctx')
const call = (path: string, body = {}) => ctx.api.botOperation('/v1/bot/' + path, body)
const listRoot = ref<HTMLElement>()
let savedScroll = 0
const query = ref(''),
  busy = ref(false),
  error = ref(''),
  loadingId = ref('')
const store = shallowRef<any[]>([]),
  banners = shallowRef<any[]>([]),
  detail = shallowRef<any>()
const info = reactive(new Map<string, any>())
const text = (...args: any[]) => String(args.find((v) => v != null && String(v).trim()) ?? '').trim()
const idOf = (b: any) => text(b.chatId, b.botId, b.chat_id, b.bot_id, b.id)
function profile(b: any, id = idOf(b)) {
  const extra = info.get(id) || {}
  return {
    id,
    name: text(b.nickname, b.name, b.groupName, b.title, extra.name, id, '未命名机器人'),
    avatar: text(b.avatarUrl, b.avatar_url, b.avatar, b.headUrl, extra.avatar),
    intro: text(b.introduction, b.description, b.intro, b.desc, extra.introduction),
  }
}
const matches = computed(() =>
  store.value.filter((b) =>
    [b.nickname, b.name, idOf(b)].join(' ').toLowerCase().includes(query.value.trim().toLowerCase()),
  ),
)
const queue: string[] = [],
  seen = new Set<string>()
let active = 0,
  disposed = false
onBeforeUnmount(() => {
  disposed = true
  queue.length = 0
})
// Only supplement visible cards with absent profile fields. Share each lookup by ID.
function fill() {
  while (!disposed && active < 3 && queue.length) {
    const id = queue.shift()!
    active++
    Promise.resolve()
      .then(() => ctx.api.botInfo(id, { timeout: 7000 }))
      .then((data) => {
        if (!disposed && data && (!data.id || String(data.id) === id)) info.set(id, data)
      })
      .catch(() => {})
      .finally(() => {
        active--
        fill()
      })
  }
}
function supplement(b: any) {
  const item = profile(b)
  if (!item.id || seen.has(item.id) || (item.avatar && item.intro)) return
  seen.add(item.id)
  queue.push(item.id)
  fill()
}
async function back() {
  detail.value = undefined
  await nextTick()
  const root = listRoot.value?.closest('.page-area')
  if (root) root.scrollTop = savedScroll
}
async function load() {
  if (busy.value || loadingId.value) return
  if (detail.value) {
    await inspect(detail.value.id, detail.value)
    return
  }
  busy.value = true
  error.value = ''
  try {
    const [list, ads] = await Promise.allSettled([call('new-list'), call('banner')])
    if (ads.status === 'fulfilled') banners.value = ads.value.banners || []
    if (list.status === 'rejected') throw list.reason
    store.value = list.value.bots || list.value.list?.bots || []
  } catch (e: any) {
    error.value = e.message || '无法加载机器人商店'
  } finally {
    busy.value = false
  }
}
async function inspect(id: string, b: any = {}) {
  if (!id || loadingId.value) return
  loadingId.value = id
  error.value = ''
  try {
    const data = await call('bot-detail', { id })
    const bot = data.bot || data.botInfo || data.info || data
    const list =
      [data.groups, data.groupList, data.groupList?.groups, data.list?.groups, data.list, bot.groups].find(
        Array.isArray,
      ) || []
    if (!detail.value) savedScroll = listRoot.value?.closest('.page-area')?.scrollTop || 0
    const item = profile({ ...b, ...bot }, id)
    if (!item.intro || !item.avatar) {
      const extra = await ctx.api.botInfo(id, { timeout: 5000 }).catch(() => null)
      if (extra && (!extra.id || String(extra.id) === id)) {
        item.avatar ||= extra.avatar
        item.intro ||= extra.introduction
        if (item.name === id) item.name = extra.name || id
      }
    }
    detail.value = { ...item, groups: list }
  } catch (e: any) {
    error.value = e.message || '未查到该机器人'
  } finally {
    loadingId.value = ''
  }
}
const numberQuery = computed(() => /^\d+$/.test(query.value.trim()))
onMounted(load)
defineExpose({ load })
</script>
<template>
  <section v-if="detail" class="store-details">
    <button class="ghost small" @click="back">返回商店</button>
    <p v-if="error" role="alert">{{ error }}</p>
    <BotIdentity :name="detail.name" :avatar="detail.avatar" :id="detail.id" :intro="detail.intro" full />
    <h3>使用群组 · {{ detail.groups.length }}</h3>
    <BotIdentity
      v-for="g in detail.groups"
      :key="g.groupId || idOf(g)"
      v-bind="profile(g, text(g.groupId, idOf(g)))"
    />
    <p v-if="!detail.groups.length" class="dim">暂无可显示的群组</p>
  </section>
  <section v-else class="store-list" ref="listRoot">
    <form class="bot-search" @submit.prevent="numberQuery && inspect(query.trim())">
      <label
        ><Icon name="search" :size="17" /><input
          v-model="query"
          type="search"
          placeholder="名称或机器人 ID"
          aria-label="搜索商店"
      /></label>
      <button class="small" :disabled="!numberQuery || !!loadingId">按 ID 查询</button>
    </form>
    <p v-if="error" role="alert">{{ error }} <button class="ghost small" @click="load">重新加载</button></p>
    <p v-if="busy" role="status">正在加载商店…</p>
    <template v-if="banners.length && !query.trim()">
      <h3>推荐</h3>
      <div class="recommendations">
        <BotIdentity
          v-for="ad in banners"
          :key="ad.id || ad.title"
          :name="ad.title"
          :id="ad.targetId"
          :avatar="ad.avatarUrl || ad.avatar || ad.iconUrl || ad.imageUrl"
          :intro="ad.introduction"
        >
          <button
            v-if="ad.targetId"
            class="ghost small"
            :disabled="!!loadingId"
            @click="inspect(String(ad.targetId), ad)"
          >
            查看
          </button>
        </BotIdentity>
      </div>
    </template>
    <h3>{{ query.trim() ? '搜索结果' : '全部机器人' }} · {{ matches.length }}</h3>
    <p v-if="!busy && !error && !matches.length" class="dim">
      {{ query.trim() ? '未找到匹配项，可输入完整数字 ID 查询。' : '商店暂无机器人' }}
    </p>
    <VirtualRows
      :items="matches"
      :item-key="(b) => idOf(b)"
      :estimate="113"
      scroll-root=".page-area"
      v-slot="{ item: b, measure }"
    >
      <div :ref="measure" class="store-row">
        <BotIdentity v-bind="profile(b)" @vue:mounted="supplement(b)">
          <button class="small" :disabled="!!loadingId || !idOf(b)" @click="inspect(idOf(b), b)">
            {{ loadingId === idOf(b) ? '查询中…' : '资料与群组' }}
          </button>
        </BotIdentity>
      </div>
    </VirtualRows>
  </section>
</template>
<style scoped>
h3 {
  font-size: 14px;
  margin: 18px 0 10px;
  color: var(--fg2);
}
.store-row {
  padding-bottom: 9px;
}
.store-details {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.store-details > button {
  justify-self: start;
}
.recommendations {
  display: grid;
  gap: 8px;
}
[role='alert'] {
  color: var(--err);
}
</style>
