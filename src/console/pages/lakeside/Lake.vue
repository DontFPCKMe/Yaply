<script setup lang="ts">
import { computed, inject, nextTick, onMounted, onBeforeUnmount, ref, reactive, watch } from 'vue'
import Icon from '../../components/Icon.vue'
import Editor from './Editor.vue'
import Detail from './Detail.vue'
import { author, avatar, cover, edit, icons, intro, kinds, lakeApi, title, when, type Form } from './model'
import './lake.css'

const ctx = inject<any>('ctx')
const openNavigation = inject<() => void>('openNavigationDrawer',()=>{})
const tabs = ['推荐','群聊','社区','产品','我的发布','草稿箱']
const root = ref<HTMLElement>(), feed = ref<HTMLElement>(), narrow = ref(false)
const tab = ref(0), mine = computed(()=>tab.value>=4), draft = computed(()=>tab.value===5)
const query = ref(''), keyword = ref(''), exclude = ref(false)
const rows = ref<any[]>([]), more = ref(false), loading = ref(false), problem = ref('')
const selected = ref(''), detail = ref<any>(), detailError = ref(''), sessionLost = ref(false)
const editor = ctx.lakeside.editor as import('vue').Ref<Form | null>
const pending = ctx.lakeside.pending as import('vue').Ref<Form | null>
const form = editor
const busy = ref(false), error = ref(''), zoom = ref('')
let listIO = new AbortController(), detailIO = new AbortController()
const lifetime = new AbortController()
let page = 1, cursor = '', timer:ReturnType<typeof setTimeout>, preferred = ''
const seen = new Set<string>(), cursors = new Set<string>()
const observer = new ResizeObserver(([entry])=>{ narrow.value = entry.contentRect.width < 720 })
onMounted(()=>{
  observer.observe(root.value)
  narrow.value = root.value.clientWidth < 720
  if (!form.value) { if (pending.value) switchTab(4); else reset() }
})
onBeforeUnmount(()=>{
  if (pending.value && pending.value===editor.value) editor.value=null
  observer.disconnect(); clearTimeout(timer); listIO.abort(); detailIO.abort(); lifetime.abort()
})
function message(e:any) {
  if (e.code === -101 || e.status === 401) {
    more.value = false; sessionLost.value = true
    return '登录已失效，请重新登录'
  }
  return e.message || '网络请求失败'
}
function closeDetail() {
  detailIO.abort(); selected.value = ''; detail.value = null; zoom.value = ''; detailError.value = ''
}
async function select(id:string) {
  closeDetail()
  selected.value = id
  detailIO = new AbortController()
  const {signal} = detailIO
  try {
    const data = await lakeApi(ctx.api).detail(id,signal)
    if (signal.aborted) return
    if (String(data.id)!==id) throw Error('返回的卡片与所选内容不符')
    detail.value = data
  } catch(e:any) { if (!signal.aborted) detailError.value = message(e) }
}
function reset(id='') {
  listIO.abort(); listIO = new AbortController(); closeDetail()
  page = 1; cursor = ''; seen.clear(); cursors.clear()
  preferred = id; rows.value = []; more.value = true; loading.value = false
  sessionLost.value = false; problem.value = ''
  if (feed.value) feed.value.scrollTop = 0
  if (id) select(id)
  load()
}
function check() {
  const el = feed.value
  if (el && el.clientHeight && !problem.value && el.scrollHeight-el.scrollTop-el.clientHeight < 160) load()
}
async function load() {
  if (!more.value || loading.value || sessionLost.value) return
  const {signal} = listIO
  loading.value = true; problem.value = ''
  try {
    const api = lakeApi(ctx.api)
    const data = mine.value ? await api.mine({tab:tab.value-3,page},signal) :
      await api.list({tab:tab.value, keyword:keyword.value, cursor, excludeCommunity:exclude.value},signal)
    if (signal.aborted) return
    const fresh = data.list.filter((item:any)=>{
      if (item?.id == null || !String(item.id).trim() || seen.has(String(item.id))) return false
      seen.add(String(item.id)); return true
    })
    rows.value.push(...fresh)
    if (mine.value) { more.value = fresh.length>0 && data.hasMore===true; page++ }
    else {
      cursor = typeof data.nextCursor==='string' ? data.nextCursor : ''
      more.value = data.list.length>0 && !!cursor && !cursors.has(cursor)
      cursors.add(cursor)
    }
    if (!narrow.value && !selected.value && rows.value.length && !preferred && fresh.length===rows.value.length) select(String(rows.value[0].id))
  } catch(e:any) { if (!signal.aborted) problem.value = message(e) }
  finally { if (!signal.aborted) { loading.value=false; await nextTick(); check() } }
}
watch([narrow,selected],()=>nextTick(check))
function search() {
  clearTimeout(timer)
  if (mine.value || keyword.value===query.value.trim()) return
  keyword.value = query.value.trim(); reset()
}
watch(query,()=>{ clearTimeout(timer); timer=setTimeout(search,300) })
function switchTab(index:number,id='') {
  clearTimeout(timer); tab.value=index
  if (index===2) exclude.value=false
  if (mine.value) query.value=''
  keyword.value=query.value.trim()
  reset(id)
}
function start(row?:any) {
  clearTimeout(timer)
  listIO.abort(); detailIO.abort(); error.value=''
  editor.value = reactive(edit(row,!!row && !draft.value))
}
async function back() {
  if (busy.value) return
  if (!await ctx.ui.confirm('放弃本次编辑？','未保存的更改将丢失。',{okText:'放弃编辑',danger:true})) return
  if (lifetime.signal.aborted) return
  editor.value=null; error.value=''; reset(selected.value)
}
async function mutate(action:'publish'|'saveDraft'|'withdraw'|'deleteDraft',payload:any) {
  if (busy.value) return
  const writing = action==='publish' || action==='saveDraft'
  const label = {publish:form.value?.published?'更新发布':'发布',saveDraft:'保存草稿',withdraw:'撤下',deleteDraft:'删除草稿'}[action]
  const target = writing ? (payload.type===4 ? payload.content.name : kinds[payload.type]) : title(detail.value)
  busy.value=true; error.value=''
  const {signal} = lifetime
  try {
    if (action!=='saveDraft' && !await ctx.ui.confirm('确认'+label+'？',
      '「'+target+'」'+(action==='publish'?'将提交到湖畔，其他人可能看到此内容。':action==='withdraw'?'将从湖畔撤下。':'删除后无法恢复。'),
      {okText:label,danger:!writing})) return
    if (signal.aborted) return
    // If the page closes during submission, offer recovery only after a status check.
    if (writing) pending.value=form.value
    const data = await lakeApi(ctx.api)[action](writing ? payload : payload.id,signal)
    if (signal.aborted) return
    if (writing) pending.value=null
    editor.value=null
    ctx.ui.toast(label+'成功','success')
    // Both management lists are uncached. Refetch on entry, follow the ID returned by the server.
    switchTab(action==='publish'?4:5,writing ? String(data.id) : '')
  } catch(e:any) {
    if (signal.aborted) return
    const msg = message(e)
    if (typeof e.code==='number' && e.name==='LakeError') {
      if (writing) { pending.value=null; error.value=msg }
      else ctx.ui.toast(msg,'error')
    } else {
      ctx.ui.toast(msg+'。请先核对我的发布和草稿箱，勿重复提交。','warn',7000)
      if (writing) { pending.value=form.value; editor.value=null }
      switchTab(action==='publish'||action==='withdraw'?4:5)
    }
  } finally { busy.value=false }
}
function resume() {
  if (!pending.value) return
  listIO.abort();detailIO.abort()
  editor.value=pending.value; pending.value=null; error.value=''
}
const lightbox=ref<HTMLButtonElement>()
watch(zoom,url=>{ if(url) nextTick(()=>lightbox.value?.focus()) })
function escape() {
  if (zoom.value) zoom.value=''
  else if (form.value) back()
  else if (!busy.value && selected.value) closeDetail()
}
</script>

<template>
  <section ref="root" class="lake-page" aria-label="湖畔" @keydown.esc.stop="escape">
    <Editor v-if="form" :form="form" :busy="busy" :error="error" @close="back"
      @save="(publish,payload)=>mutate(publish?'publish':'saveDraft',payload)"/>
    <template v-else>
      <div class="lk-head">
        <button class="lk-nav" aria-label="打开导航" @click="openNavigation"><Icon name="menu" :size="22"/></button>
        <h1><Icon name="lakeside" :size="26"/>湖畔</h1>
        <label class="lk-search" v-if="!mine"><Icon name="search" :size="17"/>
          <input v-model="query" type="search" aria-label="搜索湖畔" placeholder="搜索湖畔" @keydown.enter="search"/>
        </label>
        <span class="lk-grow"/>
        <button aria-label="刷新湖畔" title="刷新" :disabled="busy" @click="reset()"><Icon name="refresh" :size="18"/></button>
        <button class="lk-primary" :disabled="busy || !!pending" @click="start()"><Icon name="plus" :size="17"/>发布</button>
      </div>
      <div class="lk-tabs">
        <button v-for="(name,i) in tabs" :key="i" :aria-pressed="tab===i" :disabled="busy" @click="tab!==i && switchTab(i)">{{ name }}</button>
        <label v-if="!mine && tab!==2"><input type="checkbox" v-model="exclude" @change="reset()"/>隐藏社区</label>
      </div>
      <div v-if="pending" class="lk-pending">请先核对发布和草稿记录
        <button @click="resume">恢复编辑</button><button aria-label="忽略" @click="pending=null"><Icon name="close" :size="16"/></button>
      </div>
      <div class="lk-body" :class="{'lk-reading':!!selected}">
        <div class="lk-feed" :inert="busy || (narrow && !!selected)" ref="feed" @scroll.passive="check" :aria-busy="loading">
          <button v-for="item in rows" :key="item.id" class="lk-card" :aria-pressed="selected===String(item.id)"
            @click="select(String(item.id))">
            <span class="lk-logo" :data-kind="item.type">
              <Icon :name="icons[item.type] || 'lakeside'" :size="22"/>
              <img v-if="avatar(item)" :src="avatar(item)" loading="lazy" alt="" referrerpolicy="no-referrer" @error="($event.target as HTMLImageElement).hidden=true"/>
            </span>
            <span class="lk-summary">
              <span class="lk-line"><b class="lk-cut lk-title">{{ title(item) }}</b><small class="lk-tag">{{ kinds[item.type] || '动态' }}</small></span>
              <span class="lk-cut">{{ intro(item) || author(item) }}</span>
              <small class="lk-line"><span class="lk-cut">{{ author(item) }}</span>{{ when(item) || (draft?'草稿':'') }}</small>
            </span>
            <img v-if="cover(item) && +item.content?.coverMode===2" class="lk-thumb" :src="cover(item)" alt="" loading="lazy" referrerpolicy="no-referrer" @error="($event.target as HTMLImageElement).hidden=true"/>
            <img v-if="cover(item) && +item.content?.coverMode===1" class="lk-wide" :src="cover(item)" alt="" loading="lazy" referrerpolicy="no-referrer" @error="($event.target as HTMLImageElement).hidden=true"/>
          </button>
          <div v-if="problem" class="lk-empty" role="alert"><Icon name="warning"/>{{ problem }}
            <button v-if="sessionLost" @click="ctx.console.goto('/account')">前往账号</button>
            <button v-else @click="load">重试</button>
          </div>
          <div v-else-if="loading" class="lk-wait" role="status">正在加载…</div>
          <div v-else-if="!rows.length" class="lk-empty"><Icon name="lakeside" :size="40"/>{{ keyword?'没有找到相关内容':draft?'草稿箱为空':mine?'还没有发布过内容':'暂时没有新内容' }}
            <button v-if="keyword" @click="query='';search()">清除搜索</button>
          </div>
        </div>
        <div class="lk-detail">
          <button v-if="selected && narrow" :disabled="busy" class="lk-back" @click="closeDetail"><Icon name="chevronLeft"/>返回列表</button>
          <Detail v-if="detail" :key="selected" :row="detail" :owner="!pending && (mine || detail.mine===true)" :draft="draft" :busy="busy"
            @zoom="url=>zoom=url" @edit="start(detail)" @remove="mutate(draft?'deleteDraft':'withdraw',{id:selected})"/>
          <div v-else-if="detailError" class="lk-empty" role="alert">{{ detailError }}<button @click="select(selected)">重试详情</button></div>
          <div v-else-if="selected" class="lk-wait">正在读取详情…</div>
          <div v-else class="lk-empty"><Icon name="lakeside" :size="46"/>从左侧选择一条内容</div>
        </div>
      </div>
      <button v-if="zoom" ref="lightbox" class="lk-zoom" aria-label="关闭大图" @click="zoom=''" @keydown.esc="zoom=''"><img :src="zoom" alt="放大预览" referrerpolicy="no-referrer"/></button>
    </template>
  </section>
</template>
