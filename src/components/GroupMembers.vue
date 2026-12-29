<script setup lang="ts">
import { computed, inject, reactive, ref, watch, nextTick, onMounted, onBeforeUnmount, onUnmounted } from 'vue'
import GroupBotSettings from './GroupBotSettings.vue'
import Icon from '../console/components/Icon.vue'
import VirtualRows from './VirtualRows.vue'
import { fallbackAvatar } from '../core/util'
import { resUrl } from '../core/res'
const emit = defineEmits<{ manage: [member: any] }>()
const ctx = inject<any>('ctx'), g = ctx.group
const filter = ref('all'), botId = ref(''), botBusy = ref(false), addingBot = ref(false)
const workspace = ref<HTMLElement>()
const groupTotal = computed(() => Math.max(Number(g.state.info?.headcount) || 0,
  g.state.loadedMemberKeyword ? 0 : g.state.membersTotal || 0))
const loadedTotal = computed(() => Math.max(g.state.members.length, g.state.membersTotal
  || (g.state.loadedMemberKeyword ? 0 : groupTotal.value)))
const me = computed(() => String(ctx.auth.state.user?.id || ''))
const canManage = computed(() => !!g.roleOf(me.value))
const compact = ref(localStorage.getItem('yh.members.density') === 'compact')
watch(compact, value => localStorage.setItem('yh.members.density', value ? 'compact' : 'standard'))
const visible = computed(() => {
  const q = g.state.memberKeyword.trim().toLowerCase()
  const matches = (m:any) => !q || [m.name,m.id,m.nickname].some(v => String(v ?? '').toLowerCase().includes(q))
  if (filter.value === 'bots') return (g.state.bots || []).filter(matches)
  const remote = g.state.loadedMemberKeyword === g.state.memberKeyword.trim()
  return g.state.members.filter((m:any) => (remote || matches(m)) &&
    (filter.value === 'all' || (filter.value === 'admins' ? m.level >= 2 : m.isGag)))
    .sort((a:any,b:any) => (b.level || 0) - (a.level || 0))
})
const selected = ref('')
const menu = ref<{m:any,x:number,y:number}>()
const popup = ref<HTMLElement>()
const positions = new Map<string,number>()
let clickTimer:ReturnType<typeof setTimeout>
function cancelClick(){ clearTimeout(clickTimer) }
function profile(m:any, event:MouseEvent) {
  cancelClick()
  selected.value = String(m.id)
  const open = () => g.openProfile({ ...m, isBot:filter.value === 'bots' })
  if (!event.detail) open()
  else clickTimer = setTimeout(open,270)
}
function direct(m:any){
  cancelClick()
  if(String(m.id) !== me.value) message(m)
  else g.openProfile(m)
}
function showMenu(m:any,e:MouseEvent){
  cancelClick()
  selected.value = String(m.id)
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  menu.value = {m,x:e.clientX || box.left,y:e.clientY || box.bottom}
  nextTick(() => {
    if (!menu.value || !popup.value) return
    menu.value.x = Math.max(6,Math.min(menu.value.x,innerWidth-popup.value.offsetWidth-8))
    menu.value.y = Math.max(6,Math.min(menu.value.y,innerHeight-popup.value.offsetHeight-8))
    popup.value.querySelector('button')?.focus({preventScroll:true})
  })
}
function dismiss(){ menu.value = undefined }
function outside(e:Event){ if(!popup.value?.contains(e.target as Node)) dismiss() }
function escape(e:KeyboardEvent){
  if(menu.value && e.key==='Escape'){e.preventDefault(); e.stopPropagation(); dismiss()}
}
const scroller = () => workspace.value?.closest('.dock-body')
onMounted(() => {
  document.addEventListener('pointerdown',outside,true)
  window.addEventListener('keydown',escape,true)
  scroller()?.addEventListener('scroll',dismiss)
})
onBeforeUnmount(() => {
  scroller()?.removeEventListener('scroll',dismiss)
  document.removeEventListener('pointerdown',outside,true)
  window.removeEventListener('keydown',escape,true)
  cancelClick()
})
// Keep a bounded set of decoded avatars while virtual rows recycle.
const decoded = new Map<string,HTMLImageElement>()
function remember(event:Event){
  const img = event.target as HTMLImageElement
  if(!img.currentSrc || img.currentSrc.startsWith('data:')) return
  if(decoded.has(img.currentSrc))return
  const cached = new Image()
  cached.src = img.currentSrc
  void cached.decode().catch(()=>{})
  decoded.set(img.currentSrc,cached)
  if(decoded.size>96) decoded.delete(decoded.keys().next().value!)
}
const groupId = computed(() => ctx.chat.state.current?.type === 2 ? String(ctx.chat.state.current.id) : '')
const botForms = reactive(new Map<string, Record<string, unknown>[]>())
const checkedBots = new Set<string>()
let checkedList: unknown
const editingBot = ref<{ id: string; name: string; items: Record<string, unknown>[] } | null>(null)
watch([groupId, me, canManage], () => {
  botForms.clear()
  checkedBots.clear()
  editingBot.value = null
}, { flush: 'sync' })
watch([groupId, me, canManage, filter, () => g.state.bots], ([gid, , allowed, tab, bots], _, cleanup) => {
  if (!gid || !allowed || tab !== 'bots' || !ctx.api.groupBotSettings) return
  const controller = new AbortController()
  cleanup(() => controller.abort())
  const ids: string[] = bots.map((bot: any) => String(bot.id))
  if (checkedList !== bots) {
    checkedList = bots
    checkedBots.clear()
    const current = new Set(ids)
    for (const id of botForms.keys()) if (!current.has(id)) botForms.delete(id)
  }
  const pending = ids.filter(id => !checkedBots.has(id))
  const worker = async () => {
    while (pending.length && !controller.signal.aborted) {
      const id = pending.shift()!
      try {
        const items = await ctx.api.groupBotSettings(gid, id, controller.signal)
        if (controller.signal.aborted) return
        checkedBots.add(id)
        if (items.some((item: unknown) => item && typeof item === 'object' && !Array.isArray(item))) botForms.set(id, items)
        else botForms.delete(id)
      } catch { if (!controller.signal.aborted) botForms.delete(id) }
    }
  }
  void Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker))
})
function openBotSettings(bot: { id: string; name: string }) {
  const items = botForms.get(String(bot.id))
  if (items?.length) editingBot.value = { id: String(bot.id), name: bot.name, items }
}
function updateBotSettings(items: Record<string, unknown>[]) {
  if (!editingBot.value) return
  botForms.set(editingBot.value.id, items)
  editingBot.value = null
}
let searchTimer: ReturnType<typeof setTimeout>
watch(() => g.state.memberKeyword, () => {
  clearTimeout(searchTimer)
  positions.clear()
  dismiss()
  cancelClick()
  scroller()?.scrollTo(0,0)
  searchTimer = setTimeout(() => { if (filter.value !== 'bots') search() }, 190)
})
onUnmounted(() => clearTimeout(searchTimer))
function search() {
  clearTimeout(searchTimer)
  const scroll = workspace.value?.closest('.dock-body')
  if (scroll) scroll.scrollTop = 0
  void g.loadMembers()
}
function nextPage() {
  if (filter.value !== 'bots' && !g.state.membersLoading && !g.state.membersError && g.state.membersHasMore) {
    void g.loadMoreMembers()
  }
}
watch(filter, (value,previous) => {
  dismiss()
  cancelClick()
  positions.set(previous, scroller()?.scrollTop || 0)
  nextTick(() => scroller()?.scrollTo(0,positions.get(value)||0))
  if (value !== 'bots' && g.state.loadedMemberKeyword !== g.state.memberKeyword.trim()) search()
})
function message(m: any) { g.closeDock(); ctx.chat.open({ ...m, type: filter.value === 'bots' ? 3 : 1 }) }
function mention(m: any) { g.closeDock(); ctx.emit('composer/mention', { id: m.id, name: m.name }) }
async function copy(id: string) {
  try { await navigator.clipboard.writeText(String(id)); ctx.ui.toast('ID 已复制', 'success') }
  catch { ctx.ui.toast('复制失败', 'error') }
}
async function addBot() {
  const gid = ctx.chat.state.current?.id, id = botId.value.trim()
  if (!gid || !id || botBusy.value) return
  botBusy.value = true
  try {
    await ctx.api.inviteBotToGroup(id, gid)
    if (ctx.chat.state.current?.id !== gid) return
    botId.value = ''; addingBot.value = false; await g.loadBots()
    ctx.ui.toast('已发送机器人入群邀请', 'success')
  } catch (e: any) { ctx.ui.toast('邀请失败：' + e.message, 'error') }
  finally { botBusy.value = false }
}
async function removeBot(m: any) {
  const gid = ctx.chat.state.current?.id
  if (!gid || botBusy.value || !await ctx.ui.confirm('移除机器人', `将「${m.name}」移出本群？`, { danger: true })) return
  botBusy.value = true
  try {
    await ctx.api.removeGroupBot(gid, m.id)
    if (ctx.chat.state.current?.id === gid) await g.loadBots()
    ctx.ui.toast('机器人已移除', 'success')
  } catch (e: any) { ctx.ui.toast('移除失败：' + e.message, 'error') }
  finally { botBusy.value = false }
}
</script>
<template>
  <section v-ui-editable="{ id:'group-members', label:'群成员列表' }" ref="workspace" class="group-ui members-workspace" aria-label="群成员" tabindex="0">
    <div class="directory-tools">
    <header class="members-heading">
      <h2>群成员 <span v-if="groupTotal">{{ groupTotal }} 人</span></h2>
      <form class="members-search" @submit.prevent="filter !== 'bots' && search()">
        <Icon name="search" :size="16"/><input type="search" v-model="g.state.memberKeyword" aria-label="搜索群成员" placeholder="搜索昵称或 ID"/>
      </form>
      <button class="ghost small" title="切换列表密度" @click="compact=!compact">{{ compact?'标准':'紧凑' }}</button>
    </header>
    <div class="members-toolbar" role="group" aria-label="成员筛选" :style="{ '--gp-tab-index':['all','admins','gag','bots'].indexOf(filter) }">
      <button v-for="item in [{ id:'all',name:'全部成员' },{ id:'admins',name:'群主与管理员' },{ id:'gag',name:'已禁言' },{ id:'bots',name:'机器人' }]" :key="item.id" :aria-pressed="filter === item.id" @click="filter = item.id">{{ item.name }}</button>
    </div>
    </div>
    <div v-if="g.state.membersError && filter !== 'bots'" class="group-error" role="alert">{{ g.state.membersError }} <button class="ghost small" @click="g.retryMembers()">重试</button></div>
    <div v-if="filter === 'bots' && g.state.botsError" class="group-error" role="alert">{{ g.state.botsError }} <button class="ghost small" @click="g.loadBots()">重试</button></div>
    <p v-if="(filter === 'admins' || filter === 'gag') && g.state.membersHasMore" class="group-caption filter-note">正在筛选已加载的成员。向下滚动可继续查找。</p>
    <div v-if="filter === 'bots'" class="bot-toolbar"><p class="group-caption">机器人拥有独立的资料和对话入口。</p><button class="ghost small" @click="addingBot = !addingBot">{{ addingBot ? '取消' : '添加机器人' }}</button></div>
    <form v-if="filter === 'bots' && addingBot" class="bot-invite" @submit.prevent="addBot"><label class="group-field">机器人 ID<input v-model="botId" placeholder="输入已添加为好友的机器人 ID" required /></label><button class="group-primary" :disabled="botBusy || !botId.trim()">{{ botBusy ? '邀请中…' : '发送邀请' }}</button></form>
    <ul class="members-list" :class="{compact}" :aria-busy="filter === 'bots' ? g.state.botsLoading : g.state.membersLoading">
      <VirtualRows :key="compact ? 56 : 64" :items="visible" :item-key="m => m.id" :estimate="compact ? 56 : 64" spacer-tag="li" scroll-root=".dock-body" end-on-scroll-attempt @near-end="nextPage" v-slot="{ item: m, measure }">
        <li :ref="measure" class="member-row" :class="{selected:selected === String(m.id)}"
            @contextmenu.prevent="showMenu(m,$event)" @click="profile(m,$event)" @dblclick="direct(m)">
          <img :src="m.avatar ? resUrl(m.avatar) : fallbackAvatar(m.name)" alt="" loading="lazy" decoding="async" @load="remember" @error.once="(e:any)=>e.target.src=fallbackAvatar(m.name)"/>
          <div class="member-identity">
            <button class="person" :title="m.name">
              <b>{{ m.name || m.id }}</b>
              <em v-if="filter==='bots'" :class="{'bot-stopped':m.isStopped}">机器人 · {{m.isStopped?'已停用':'已启用'}}</em>
              <em v-if="m.level>=100">群主</em><em v-else-if="m.level>=2">管理员</em>
              <em v-if="m.isGag">已禁言</em><em v-if="String(m.id)===me">我</em>
            </button>
            <button class="id" title="复制成员 ID" @click.stop="cancelClick(); copy(m.id)" @dblclick.stop>ID {{m.id}}</button>
          </div>
          <div class="member-actions" @click.stop @dblclick.stop>
            <button v-if="filter==='bots' && botForms.has(String(m.id))" class="bot-settings-action" title="机器人设置" @click="openBotSettings(m)"><Icon name="settings" :size="16"/></button>
            <button v-if="String(m.id)!==me" title="发消息" @click="direct(m)"><Icon name="chat" :size="17"/></button>
            <button title="更多操作" @click="showMenu(m,$event)"><Icon name="more" :size="17"/></button>
          </div>
        </li>
        </VirtualRows>
        <li v-if="!visible.length" class="members-empty"><Icon name="user" :size="28" /><b>{{ (filter === 'bots' ? g.state.botsLoading : g.state.membersLoading) ? '正在加载…' : filter === 'bots' ? '群内还没有机器人' : g.state.membersHasMore ? '已加载的成员中没有匹配项' : '没有符合条件的成员' }}</b></li>
      </ul>
    <Teleport to="body">
      <Transition name="member-menu">
        <div v-if="menu" ref="popup" class="member-menu" role="group" aria-label="成员快捷操作" :style="{left:menu.x+'px',top:menu.y+'px'}" @click="dismiss">
          <button @click="g.openProfile({...menu.m,isBot:filter==='bots'})">查看资料</button>
          <button @click="copy(menu.m.id)">复制 ID</button>
          <button v-if="String(menu.m.id)!==me" @click="message(menu.m)">发消息</button>
          <button v-if="filter!=='bots' && String(menu.m.id)!==me" @click="mention(menu.m)">@ 提及</button>
          <button v-if="filter!=='bots'" @click="emit('manage',menu.m)">{{canManage?'管理':'更多'}}</button>
          <button v-else :disabled="botBusy" @click="removeBot(menu.m)">移除机器人</button>
        </div>
      </Transition>
    </Teleport>
    <GroupBotSettings v-if="editingBot" :group-id="groupId" :bot="editingBot" @close="editingBot = null" @saved="updateBotSettings" />
    <footer v-if="filter !== 'bots'" class="members-footer">
      <span class="group-caption" role="status">{{ g.state.membersLoading ? '正在加载群成员…' : `已加载 ${g.state.members.length}${loadedTotal > g.state.members.length ? ' / ' + loadedTotal : ''} 人` }}</span>
    </footer>
  </section>
</template>
<style scoped>
.directory-tools {position:sticky;top:0;background:var(--card);z-index:2}
.members-workspace { animation:directory-in 180ms ease-out; }
@keyframes directory-in { from { opacity:0; transform:translateX(6px) } }
.members-heading,.members-search,.member-row,.person,.member-actions { display:flex; align-items:center; gap:8px; }
.members-heading { height:50px; }
.members-heading h2 { font-size:16px; white-space:nowrap; }
.members-heading span { font-size:12px; font-weight:400; color:var(--fg2); }
.members-search { flex:1; max-width:360px; min-width:0; margin-left:auto; padding:0 9px; height:32px; color:var(--fg2); transition:border-color 160ms; }
.members-search:focus-within { border-color:var(--acc); }
.members-search input { min-width:0; width:100%; padding:0; background:none; border:none; box-shadow:none; font-size:13px; }
.members-list { padding:0; margin:0; list-style:none; }
.member-row { box-sizing:border-box; height:64px; gap:12px; padding:0 8px; border-bottom:1px solid var(--line); cursor:pointer; transition:background 90ms; }
.compact .member-row { height:56px; }
.member-row img { width:40px; height:40px; object-fit:cover; border-radius:50%; }
.member-identity { min-width:0; flex:1; }
.member-row button,.member-menu button { background:none; border:none; color:var(--fg); padding:0; border-radius:7px; transition:color 100ms,background 100ms; }
.person { max-width:100%; font-size:14px; }
.person b,.id { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; font-weight:500; }
.person em { flex:none; font-style:normal; font-size:11px; color:var(--acc); }
.person .bot-stopped { color:var(--err); }
.member-row .id { max-width:100%; display:block; font-size:12px; color:var(--fg2); margin-top:3px; }
.member-row .id:hover { color:var(--acc); }
.member-actions { opacity:0; pointer-events:none; transition:opacity 100ms; gap:2px; }
.member-actions button { display:grid; place-items:center; width:30px; height:30px; }
.member-row:is(:hover,:focus-within),.member-menu button:hover { background:var(--card2); }
.member-row.selected,.member-actions button:hover { background:var(--acc-soft); transition-duration:100ms; }
.member-row:is(:hover,:focus-within) .member-actions { opacity:1; pointer-events:auto; }
.member-menu { position:fixed; z-index:2147483600; background:var(--card); padding:5px; width:158px; border:1px solid var(--line); border-radius:10px; box-shadow:0 6px 22px #0003; }
.member-menu button { display:block; text-align:left; width:100%; padding:8px 12px; font-size:13px; }
.member-menu-enter-active,.member-menu-leave-active { transition:opacity 140ms,transform 140ms; }
.member-menu-enter-from,.member-menu-leave-to { opacity:0; transform:scale(.97); pointer-events:none; }
@media(hover:none){.member-actions{opacity:1;pointer-events:auto}}
@media(prefers-reduced-motion:reduce){.members-workspace,.members-workspace *,.member-menu {animation:none;transition:none}}
.members-footer,.bot-toolbar { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:16px 0; }.members-empty { display:grid; justify-items:center; text-align:center; gap:12px; padding:55px 12px; color:var(--fg2); }.members-empty b { font-size:13px; }.filter-note { margin-bottom:10px !important; }.bot-invite { padding:16px; background:var(--card2); border-radius:12px; margin-bottom:12px; }.bot-invite .group-field { margin-bottom:10px; }
@media(max-width:480px){.member-row{padding:0;gap:6px}.members-heading{gap:4px}.members-heading h2{font-size:14px}.members-search{padding:0 5px}.members-heading button{padding:5px}.members-toolbar button{font-size:11px}}
</style>
