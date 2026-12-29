<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '../console/components/Icon.vue'
import VirtualRows from './VirtualRows.vue'
import { createGroupShare } from '../core/group-share'
import { resUrl } from '../core/res'
import { fallbackAvatar } from '../core/util'

const props = defineProps<{ target: { id: string; name?: string; avatar?: string } }>()
const emit = defineEmits<{ close: [] }>()
const ctx = inject<any>('ctx')
const dialog = ref<HTMLDialogElement | null>(null)
const info = ref<any>(null)
const publicInfo = ref<any>(null)
const publicPending = ref(true)
const infoPending = ref(true)
const members = ref<any[]>([])
const memberError = ref('')
const membersPending = ref(false)
const lastPage = ref(false)
const memberCount = ref(0)
const share = ref<Awaited<ReturnType<typeof createGroupShare>> | null>(null)
const actionPending = ref<'join' | 'share' | ''>('')
const actionError = ref('')
const copied = ref(false)
const controller = new AbortController()
const memberIds = new Set<string>()
const pageSize = 30
let page = 1

const group = computed(() => [ctx.chat?.state?.current, ...(ctx.chat?.state?.conversations || [])]
  .find(c => Number(c?.type) === 2 && String(c.id) === props.target.id)
  || ctx.social?.state?.book?.groups?.find((g: any) => String(g.id) === props.target.id))
const joined = computed(() => !!group.value)
const name = computed(() => info.value?.name || publicInfo.value?.name || group.value?.name || props.target.name || `群聊 ${props.target.id}`)
const avatar = computed(() => info.value?.avatar || publicInfo.value?.avatar || group.value?.avatar || props.target.avatar)
const hidden = computed(() => info.value?.hideMembers && Number(info.value.permission) < 2
  && String(info.value.owner || info.value.createBy || '') !== String(ctx.auth?.state?.user?.id || ''))
const count = computed(() => info.value?.headcount || memberCount.value || publicInfo.value?.headcount || (lastPage.value ? members.value.length : 0))
const createdAt = computed(() => {
  const value = Number(info.value?.createTime || publicInfo.value?.createTime)
  if (!value || !Number.isFinite(value)) return ''
  const time = new Date(value < 100000000000 ? value * 1000 : value)
  return Number.isNaN(time.getTime()) ? '' : time.toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
})
const options = { timeout: 8000, signal: controller.signal }

async function loadInfo() {
  try { info.value = await ctx.api?.groupInfo?.(props.target.id, options) }
  catch { /* The card can still show the ID, message preview and authorized members. */ }
  finally { infoPending.value = false }
  if (!controller.signal.aborted && !hidden.value) void loadMembers()
}
async function loadPublicInfo() {
  try { publicInfo.value = await ctx.api?.publicGroupInfo?.(props.target.id, options) }
  catch { /* Private or deleted groups may omit public metadata. */ }
  finally { publicPending.value = false }
}
async function loadMembers() {
  if (membersPending.value || hidden.value || lastPage.value || controller.signal.aborted) return
  membersPending.value = true
  memberError.value = ''
  try {
    const result = await ctx.api.listMembers(props.target.id, { ...options, size: pageSize, page })
    if (controller.signal.aborted) return
    const sizeBefore = members.value.length
    for (const member of result.list) {
      if (!member.id || memberIds.has(member.id)) continue
      memberIds.add(member.id)
      members.value.push(member)
    }
    memberCount.value = Number(result.total) || memberCount.value
    const total = memberCount.value || count.value
    lastPage.value = members.value.length === sizeBefore || (total ? members.value.length >= total : result.list.length < pageSize)
    page++
  } catch (cause: any) {
    if (!controller.signal.aborted) memberError.value = cause?.message || '暂时无法加载群成员'
  } finally { membersPending.value = false }
}
function nextPage() {
  if (!memberError.value) void loadMembers()
}
function close() { emit('close') }
function openChat() {
  const target = { ...group.value, id: props.target.id, type: 2, name: name.value, avatar: avatar.value }
  close()
  ctx.console?.goto?.('/')
  void Promise.resolve(ctx.chat?.open?.(target)).catch((cause: any) => ctx.ui?.toast?.(cause?.message || '无法打开群聊', 'error'))
}
async function join() {
  if (actionPending.value) return
  actionPending.value = 'join'
  actionError.value = ''
  try {
    await ctx.social.apply(props.target.id, 2, '通过群聊卡片申请加入')
    if (!controller.signal.aborted) close()
    void ctx.social.loadBook()
  } catch (cause: any) { if (!controller.signal.aborted) actionError.value = cause?.message || '发送入群申请失败' }
  finally { actionPending.value = '' }
}
async function shareGroup() {
  if (actionPending.value) return
  if (share.value) { share.value = null; return }
  actionPending.value = 'share'
  actionError.value = ''
  copied.value = false
  try {
    const payload = await createGroupShare(ctx.api, { id: props.target.id, name: name.value })
    if (!controller.signal.aborted) share.value = payload
  } catch (cause: any) { if (!controller.signal.aborted) actionError.value = cause?.message || '生成群分享失败' }
  finally { actionPending.value = '' }
}
async function copyLink() {
  if (!share.value?.link) return
  try { await navigator.clipboard.writeText(share.value.link); copied.value = true; actionError.value = '' }
  catch { actionError.value = '复制失败，请选中链接后手动复制' }
}
function imageFallback(event: Event, label: string) {
  const image = event.target as HTMLImageElement
  const url = fallbackAvatar(label)
  if (image.getAttribute('src') !== url) image.src = url
}

onMounted(() => {
  dialog.value?.showModal()
  if (!joined.value) void ctx.social?.loadBook?.()
  void loadInfo()
  void loadPublicInfo()
})
onBeforeUnmount(() => { controller.abort(); dialog.value?.close() })
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" class="group-card-dialog" aria-labelledby="group-card-title" @cancel.prevent="close" @click.self="close">
      <div class="group-card-body">
        <header>
          <img class="group-avatar" :src="avatar ? resUrl(avatar) : fallbackAvatar(name)" alt="" @error="imageFallback($event, name)" />
          <div class="group-identity"><span>群聊卡片</span><h2 id="group-card-title">{{ name }}</h2><p>群号 {{ target.id }}</p></div>
          <button class="ghost tiny card-close" aria-label="关闭群聊卡片" title="关闭" @click="close"><Icon name="close" :size="18" /></button>
        </header>
        <dl class="group-meta">
          <div><dt>群聊人数</dt><dd>{{ count ? `${count.toLocaleString('zh-CN')} 人` : infoPending || publicPending ? '加载中…' : '暂无数据' }}</dd></div>
          <div><dt>创建时间</dt><dd>{{ createdAt || (infoPending || publicPending ? '加载中…' : '暂无数据') }}</dd></div>
        </dl>
        <section class="group-member-section" aria-label="群聊成员">
          <h3>群聊成员</h3>
          <p v-if="hidden" class="group-muted">群聊设置限制查看成员列表。</p>
          <template v-else>
            <ul v-if="members.length" class="card-member-list" aria-label="群成员列表" :aria-busy="membersPending" tabindex="0">
              <VirtualRows :items="members" :item-key="member => member.id" :estimate="45" spacer-tag="li" scroll-root=".card-member-list" end-on-scroll-attempt @near-end="nextPage" v-slot="{ item: member, measure }">
                <li :ref="measure">
                  <img :src="member.avatar ? resUrl(member.avatar) : fallbackAvatar(member.name)" alt="" loading="lazy" @error="imageFallback($event, member.name)" />
                  <div><strong>{{ member.name || member.id }}</strong><span>ID {{ member.id }}</span></div>
                  <small v-if="member.role && member.role !== '成员'">{{ member.role }}</small>
                </li>
              </VirtualRows>
            </ul>
            <p v-if="infoPending || membersPending" class="group-muted" role="status">正在加载群聊成员…</p>
            <p v-else-if="!members.length && !memberError" class="group-muted">暂无可显示的成员。</p>
            <p v-if="memberError" class="group-muted" role="alert">{{ memberError }}</p>
            <button v-if="memberError" class="ghost small card-more" @click="loadMembers">重试加载</button>
          </template>
        </section>
        <section v-if="share" class="card-share" aria-label="群聊分享">
          <img v-if="share.qr || share.url" :src="share.qr || share.url" alt="群聊分享二维码" />
          <div v-if="share.link"><input :value="share.link" aria-label="群聊分享链接" readonly @focus="($event.target as HTMLInputElement).select()" />
            <button class="ghost small" @click="copyLink">{{ copied ? '已复制' : '复制链接' }}</button></div>
        </section>
        <p v-if="actionError" class="err" role="alert">{{ actionError }}</p>
        <footer>
          <button class="ghost small" :disabled="!!actionPending" :aria-expanded="!!share" @click="shareGroup"><Icon name="share" :size="15" /> {{ actionPending === 'share' ? '生成中…' : '分享' }}</button>
          <button v-if="joined" class="primary small" @click="openChat">发消息</button>
          <button v-else class="primary small" :disabled="!!actionPending || infoPending" @click="join">{{ actionPending === 'join' ? '申请中…' : '加入群聊' }}</button>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.group-card-dialog { width:min(460px,calc(100vw - 24px)); max-height:calc(100dvh - 24px); padding:0; margin:auto; overflow:auto; color:var(--fg); background:var(--card); border:1px solid var(--line); border-radius:18px; box-shadow:0 20px 55px #0005; animation:group-card-in 180ms cubic-bezier(.23,1,.32,1) both; }
.group-card-dialog::backdrop { background:#0008; }
.group-card-body { display:grid; gap:14px; padding:16px; }
.group-card-body header { display:flex; align-items:center; gap:12px; min-width:0; }
.group-avatar { width:54px; height:54px; border-radius:14px; background:var(--card2); object-fit:cover; flex:none; }
.group-identity { min-width:0; flex:1; }
.group-identity span,.group-identity p,.group-muted,.group-meta dt { color:var(--fg2); font-size:12px; }
.group-identity h2 { font-size:18px; line-height:1.3; margin:2px 0; overflow-wrap:anywhere; }
.group-identity p,.group-muted { margin:0; }
.card-close { align-self:flex-start; flex:none; }
.group-meta { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.35fr); gap:10px; margin:0; padding:10px 12px; background:var(--card2); border-radius:10px; }
.group-meta dd { margin:3px 0 0; font-size:13px; overflow-wrap:anywhere; }
.group-member-section { display:grid; gap:8px; }
.group-member-section h3 { margin:0; font-size:14px; }
.card-member-list { list-style:none; margin:0; padding:0; max-height:min(30dvh,235px); overflow-y:auto; overscroll-behavior:contain; }
.card-member-list li { display:flex; align-items:center; gap:9px; min-width:0; padding:6px 4px; border-bottom:1px solid var(--line); }
.card-member-list img { width:32px; height:32px; border-radius:50%; object-fit:cover; flex:none; }
.card-member-list li > div { display:grid; flex:1; min-width:0; }
.card-member-list strong { font-size:13px; text-overflow:ellipsis; white-space:nowrap; overflow:hidden; }
.card-member-list span,.card-member-list small { color:var(--fg2); font-size:11px; }
.card-more { justify-self:start; }
.card-share { display:grid; justify-items:center; gap:8px; padding:8px; background:var(--card2); border-radius:12px; }
.card-share img { width:min(120px,45vw); border-radius:8px; }
.card-share > div { width:100%; display:flex; gap:6px; }
.card-share input { flex:1; min-width:0; }
.card-share button { margin:0; white-space:nowrap; }
.group-card-body footer { display:flex; justify-content:flex-end; gap:8px; }
.group-card-body footer button { margin:0; }
.group-card-body .err { margin:0; }
@keyframes group-card-in { from { opacity:0; transform:translateY(6px) scale(.98); } }
@media (prefers-reduced-motion:reduce) { .group-card-dialog { animation:none; } }
</style>
