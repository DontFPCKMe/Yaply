<script setup lang="ts">
import type { A2uiAction } from '../satori/a2ui'
/**
 * 单条消息：头像 + 元信息 + 元素树
 * 交互：右键/长按/「⋯」呼出上下文菜单；多选态下显示勾选框并支持点击选中
 */
import { vResourceMedia } from '../core/resource-media'
import { inject, computed, ref, watch } from 'vue'
import { fmtTime, fmtFullTime, fallbackAvatar } from '../core/util'
import { resUrl } from '../core/res'
import { messageGroupTags, groupTagStyle } from '../core/group-tag'
import { parse } from '../satori/element'
import type { Element } from '../satori/element'
import SplitFileCard from './SplitFileCard.vue'
import MessageElements from './MessageElements.vue'
import MessageTags from './MessageTags.vue'
import Icon from '../console/components/Icon.vue'

const props = defineProps<{ msg: any; flow?:any }>()
const emit = defineEmits<{
  (e: 'menu', payload: { msg: any; x: number; y: number; anchor?: any; avatar?: boolean; image?: string }): void
  (e: 'quote-jump', id: string): void
  (e: 'keep-mounted', active: boolean): void
}>()

import {useTg, memberColor} from '../core/tg'
const ctx = inject<any>('ctx')
import {rowDirective} from '../ui-system/behavior/runtime'
const vDesignRow=rowDirective(ctx,'message')
const tg = useTg(ctx)
const chat = ctx.chat

const elements = computed<Element[]>(() => {
  if (props.msg.elements?.length) return props.msg.elements
  return parse(props.msg.content || {}, props.msg.type)
})

/** 引用块：优先在本地消息里找到被引用的那条，否则退回 quote_msg_text。
 *  ⚠️ 无论走哪条分支都必须带上 id —— 之前 quote_msg_text 分支丢了 id，
 *     导致被引用消息不在本地窗口时（如较早的图片引用）点击无法跳转定位。
 *  ⚠️ 延迟优化（用户报「看别人引用有延迟」）：本地没有且无回退文本时，
 *     异步拉被引消息单条补 preview，不再长期显示「不在本地记录中」。 */
const remoteQuote = ref<any>(null)
const quoteId = computed(() => props.msg.quoteId || props.msg.content?.quote_msg_id)
const localQuote = computed(() => quoteId.value ? chat.findMessage(quoteId.value) : null)
const quote = computed(() => {
  const qid = quoteId.value
  if (!qid) return null
  const hit = localQuote.value
  if (hit && !hit.recalled && props.msg.content?.quote_msg_text && String(props.msg.content.quote_msg_text).startsWith(hit.sender+': ')){
    const fragment=String(props.msg.content.quote_msg_text).slice(hit.sender.length+2)
    if(fragment && String(hit.content?.text||'').includes(fragment))return {...chat.quoteOf(hit),preview:fragment}
  }
  if (hit) return chat.quoteOf(hit)
  if (remoteQuote.value?.id === qid) return remoteQuote.value
  const t = props.msg.content?.quote_msg_text
  const thumbnail = props.msg.content?.quote_image_url
  if (t) {
    const i = String(t).indexOf(':')
    // 保留 id：点击时走 jumpTo → messagesAround 拉上下文定位（即便本地没有这条）
    return i > 0
      ? { id: qid, sender: String(t).slice(0, i).trim(), preview: String(t).slice(i + 1).trim(), image: thumbnail }
      : { id: qid, sender: '', preview: String(t), image: thumbnail }
  }
  if (thumbnail) return { id: qid, sender: '', preview: '[图片]', image: thumbnail }
  return { id: qid, sender: '', preview: '引用的消息不在本地记录中' }
})
// 引用目标变更或组件重用时重新取摘要；同一引用的远端请求由服务缓存合并。
const inlineQuote = computed(() => !!(props.msg.content?.quote_msg_text || props.msg.content?.quote_image_url))
watch([quoteId, () => chat.state.current, () => !!localQuote.value, inlineQuote], async ([qid], _old, onCleanup) => {
  let stale = false
  onCleanup(() => { stale = true })
  remoteQuote.value = null
  if (!qid || localQuote.value || inlineQuote.value) return
  const summary = await chat.getQuote(qid)
  if (!stale) remoteQuote.value = summary
}, { immediate: true })

const isTip = computed(() => props.msg.type === 9 && !props.msg.recalled)
/** 定位高亮：点击目标以外、按 Escape、回最新或切会话时清除。 */
const isLocated = computed(() => ctx.chat?.state?.locateId === props.msg.id)
/**
 * 消息头顶的头衔。
 * ① 首选**消息自带的** Sender.tag（云湖把管理员设的头衔塞在发送者结构里，
 *    自己的消息也有，所以「自己的头衔」也能显示）；
 * ② 没有才退回到按用户 id 查的群标签。
 */
const senderTags = computed<any[]>(() => {
  const current = chat.state.current
  if (current?.type !== 2) return []
  const own = messageGroupTags(props.msg.tags, current)
  if (Array.isArray(own) && own.length) {
    return own.map((t: any) => ({ id: t.id || t.text, tag: t.text || t.tag, color: t.color }))
  }
  const uid = props.msg.senderId
  if (!uid) return []
  try { return ctx.group?.tagsOf?.(uid) || [] } catch { return [] }
})
const senderRole = computed(() => props.msg.senderType !== 3
  ? ctx.group?.roleOf?.(props.msg.senderId) : null)
const showSenderHeader = computed(() => !props.msg.recalled)
const hasTags = computed(() => showSenderHeader.value && senderTags.value.length > 0)
const tagsOpen = ref(false)
const contentOpen = ref(false)
watch(() => contentOpen.value || (hasTags.value && tagsOpen.value), active => emit('keep-mounted', active))
/** 点头像/昵称看主页 */
function openProfile() {
  if (props.msg.senderId) {
    ctx.group?.openProfile?.({
      id: props.msg.senderId, name: props.msg.sender, avatar: props.msg.avatar,
      isBot: props.msg.senderType === 3,
    })
  }
}
const selected = computed(() => chat.state.selected.includes(props.msg.id))
const selecting = computed(() => chat.state.selecting)

/** 时间显示：左键点击在「简短(时分)」与「完整日期+秒」间切换（用户要求） */
const insideMeta = computed(() => tg.value || ctx.uiSystem?.interactions.value?.messageMeta === 'inside' &&
  !props.msg.recalled && !props.msg.splitManifest && !props.msg.splitFile && ![4,6].includes(props.msg.type))
const timeExpanded = ref(false)
const timeText = computed(() => tg.value ? new Date(props.msg.ts).toTimeString().slice(0,5) : timeExpanded.value ? fmtFullTime(props.msg.ts) : fmtTime(props.msg.ts))
function toggleTime() { timeExpanded.value = !timeExpanded.value }

function onContextMenu(e: MouseEvent, avatar = false) {
  e.preventDefault()
  if (selecting.value) return
  const image = !avatar && e.target instanceof HTMLImageElement && !e.target.matches('.q-thumb')
    ? (e.target.dataset.copyImage || (e.target.closest('.rich') ? e.target.currentSrc : ''))
    : undefined
  emit('menu', { msg: { ...props.msg, elements:elements.value }, image: image || undefined, x: Math.min(e.clientX, window.innerWidth - 180), y: Math.min(e.clientY, window.innerHeight - 220), avatar })
}

function onMore(e: MouseEvent) {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  // 交给菜单自己定位：传锚点矩形，它会优先弹在消息上方并夹回视口
  emit('menu', { msg: { ...props.msg, elements:elements.value }, x: r.left, y: r.bottom + 4,
                 anchor: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } })
}

function onBubbleDoubleClick(event: MouseEvent) {
  const action = ctx.uiSystem?.interactions.value?.messageDoubleClick
  if (!action || action === 'default' || props.msg.recalled || selecting.value || !props.msg.id ||
      event.button || event.defaultPrevented || (ctx.uiSystem.state.editing && !ctx.uiSystem.state.preview)) return
  const el = event.target as HTMLElement
  if (el.closest('button,a,input,select,textarea,video,audio,img,pre,code,[role=button],[contenteditable],.quote,.html-message,.file-attachment,.message-share-card')) return
  if (action === 'select') chat.startSelecting(props.msg.id)
  if (action === 'reply') {
    chat.setReply(props.msg)
    document.querySelector<HTMLTextAreaElement>('[data-ui-id="composer-text"]')?.focus({ preventScroll:true })
  }
}
function ctrlSelect(e:MouseEvent){
  if(!e.ctrlKey)return
  e.preventDefault();e.stopPropagation()
  if(selecting.value)chat.toggleSelect(props.msg.id)
  else chat.startSelecting(props.msg.id)
}
function onClick() {
  if (selecting.value) chat.toggleSelect(props.msg.id)
}

async function onA2uiAction(action: A2uiAction) {
  try {
    if (selecting.value) return
    const current = chat.state.current
    const chatId = props.msg.chatId || current?.id
    const chatType = props.msg.chatType || current?.type
    const { id: msgId, senderId } = props.msg
    if (!msgId || !senderId || !chatId || !chatType || !action.name) throw new Error('卡片缺少动作、消息或会话信息')
    const { name, sourceComponentId, context = {}, surfaceId } = action
    await ctx.api.a2uiFormReport({
      msgId, senderId, chatId, chatType, actionName: name, sourceComponentId, formContext: context,
      interactionJson: JSON.stringify({ version: 'v0.9', action: {
        name, sourceComponentId, context, ...(surfaceId ? { surfaceId } : {}), timestamp: new Date().toISOString(),
      } }),
    })
    ctx.ui?.toast('服务器已收到操作，等待机器人处理', 'info')
  } catch (error) {
    ctx.ui?.toast('提交失败：' + (error?.message || String(error)), 'error')
  } finally { action.done?.() }
}
</script>

<template>
  <div v-if="isTip" class="sys system-tip">{{ msg.content?.text || msg.content?.tip }}</div>

  <div v-else v-design-row="{msg,flow,selected,highlighted:isLocated,role:senderRole,tags:hasTags,profile:openProfile,media:elements.some(e=>['image','img','video','file','audio'].includes(e.type)),emoji:elements.some(e=>['emoji','sticker'].includes(e.type))}" class="row message-row"  :data-mid="msg.id"
       :class="{ right: msg.right, 'inside-meta': insideMeta, picked: selected, selecting, recalled: msg.recalled,
                 locate: isLocated, 'has-tags': hasTags }"
       @contextmenu="onContextMenu" @click.capture="ctrlSelect" @click="onClick">
    <span v-if="selecting && !msg.recalled" class="pick" :class="{ on: selected }">{{ selected ? '✓' : '' }}</span>

    <!-- 头像：点一下看 TA 的主页 -->
    <img v-if="!msg.recalled" class="av" v-resource-media="{ src: msg.avatar ? resUrl(msg.avatar) : fallbackAvatar(msg.sender), animated: true, width: 34, height: 34 }" alt=""
         title="查看 TA 的主页" @click.stop="openProfile"
         @contextmenu.stop="onContextMenu($event, true)"
         @error="(e: any) => (e.target.src = fallbackAvatar(msg.sender))" />

    <div class="msg-wrap">
      <span v-if="!tg && showSenderHeader && senderRole" class="sender-role" :class="senderRole">
        <Icon :name="senderRole === 'owner' ? 'groupOwner' : 'groupAdmin'" :size="13" aria-hidden="true" />
        {{ senderRole === 'owner' ? '群主' : '管理员' }}
      </span>
      <MessageTags v-if="hasTags && !tg" :tags="senderTags" :right="msg.right" @expanded="tagsOpen = $event" />
      <div v-if="!insideMeta && !msg.recalled" class="meta">
        <span class="who" title="查看 TA 的主页" @click.stop="openProfile">{{ msg.sender }}</span>
        <span class="t" :title="tg ? fmtFullTime(msg.ts) : timeExpanded ? '点击显示简短时间' : '点击显示完整日期与秒'" @click.stop="toggleTime">{{ timeText }}<template v-if="tg && msg.right && (msg.sending || msg.pending)"> ⏱</template></span>
        <span v-if="msg.edited" class="flag">已编辑</span>
      </div>
      <!-- 撤回：QQ 式居中灰色胶囊，不占气泡 -->
      <div v-if="msg.recalled" class="recall-capsule">
        {{ msg.right ? '你' : (msg.sender || '对方') }}撤回了一条消息
      </div>
      <div v-else class="bubble" @dblclick="onBubbleDoubleClick" :class="'t' + msg.type">
        <div v-if="insideMeta && (!msg.right || (tg && hasTags)) && (msg.chatType || chat.state.current?.type) === 2" class="meta inside-name" :title="tg ? senderTags.map((t:any)=>t.tag).join(' · ') : ''" :style="tg?{'--member':memberColor(msg.senderId)}:undefined">
          <span v-if="tg && hasTags && senderTags.length===1" class="mtags single-tag">
            <span class="mtag" :title="senderTags[0].tag" dir="auto" :style="groupTagStyle(senderTags[0].color)">{{ senderTags[0].tag }}</span>
          </span>
          <MessageTags v-else-if="tg && hasTags" :tags="senderTags" @expanded="tagsOpen = $event" @dblclick.stop />
          <small v-if="tg && senderRole">{{senderRole==='owner'?'群主':'管理员'}}</small>
          <span class="who" title="查看 TA 的主页" @click.stop="openProfile" @dblclick.stop>{{ msg.sender }}</span>
        </div>
        <SplitFileCard v-if="msg.splitManifest || msg.splitFile" :manifest="msg.splitManifest" :job="msg.splitJob" :message="msg" />
        <MessageElements v-else :elements="elements" :quote="quote" :msg="msg"
                         @a2ui-action="onA2uiAction" @quote-jump="id => emit('quote-jump', id)"
                         @keep-mounted="contentOpen = $event" />
        <div v-if="insideMeta" class="meta inside-time" @dblclick.stop>
          <span v-if="msg.edited" class="flag">已编辑</span>
          <span class="t" :title="tg ? fmtFullTime(msg.ts) : timeExpanded ? '点击显示简短时间' : '点击显示完整日期与秒'" @click.stop="toggleTime">{{ timeText }}<template v-if="tg && msg.right && (msg.sending || msg.pending)"> ⏱</template></span>
        </div>
      </div>
    </div>

    <!-- 「⋯」按钮按用户要求移除：消息操作一律走右键/长按菜单 -->
  </div>
</template>

<style scoped>
.bubble:has(.split-card){padding:0;background:transparent}

.bubble.t6:has(.post-message) { width:100%; padding:0; background:transparent; }
.message-row:has(.bubble.t6 .post-message) { width:100%; }
.message-row:has(.bubble.t6 .post-message) .msg-wrap { width:min(360px, calc(100% - 42px)); flex:0 1 auto; }
.bubble.t4:has(.file-attachment) { padding: 0; background: transparent; }
.bubble:has(.message-share-card) { width: 100%; padding: 0; background: transparent; }
.message-row { flex-wrap: nowrap !important; align-items: flex-start; width: fit-content; min-width: 0; }
.message-row:has(.message-share-card) { width: 100%; }
.message-row.has-tags { width: 100%; }
.message-row .msg-wrap { min-width: 0; max-width: calc(100% - 42px); flex: 0 1 auto; }
.message-row.inside-meta .msg-wrap { max-width:100%; }
.message-row.has-tags .msg-wrap { flex: 1 1 0; }
.message-row:has(.message-share-card) .msg-wrap { width: min(600px, calc(100% - 42px)); flex: 0 1 auto; }
.message-row .bubble { min-width: 0; max-width: 100%; box-sizing: border-box; }
.message-row .meta { align-items: baseline; flex-wrap: nowrap; max-width: 100%; line-height: 1.4; }
.message-row .meta .who { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.message-row .meta .t { flex: 0 0 auto; white-space: nowrap; font-variant-numeric: tabular-nums; }
.meta { font-size: 11px; color: var(--fg2); margin-bottom: 3px; display: flex; gap: 6px; }
.message-row .inside-time { justify-content:flex-end; margin:1px 0 -3px; font-size:11px; }
.message-row .inside-time .t { white-space:nowrap; overflow-wrap:normal; }
.message-row .inside-name { font-size:13px; color:var(--link,var(--acc)); }
.meta .t { cursor: pointer; user-select: none; }
.meta .t:hover { color: var(--acc); }
.row.right .meta { justify-content: flex-end; }
.meta .flag { opacity: .7; }
.row img.av { cursor: pointer; }
.meta .who { cursor: pointer; }
.meta .who:hover { color: var(--acc); text-decoration: underline; }
.sender-role {
  display: inline-flex; align-items: center; gap: 3.5px; max-width: 100%;
  border-radius: 5px; padding: 1.5px 6px; font-size: 11px; font-weight: 550; line-height: 1.35;
  border: 1px solid transparent;
}
.sender-role svg { flex: none; }
.sender-role.owner { background: #fef0c7; color: #7a4b00; border-color: rgba(180, 118, 0, .16); }
.sender-role.admin { background: #e0f0ff; color: #0b4f8a; border-color: rgba(10, 104, 218, .16); }
:global(:root[data-theme='dark']) .sender-role.owner { background: #3f311b; color: #ffd984; border-color: rgba(255, 217, 132, .16); }
:global(:root[data-theme='dark']) .sender-role.admin { background: #1d354d; color: #9cd2ff; border-color: rgba(156, 210, 255, .16); }
/* 撤回与系统提示：扁平紧凑标签，隐藏头像/昵称/时间 */
.system-tip {width:fit-content;max-width:90%;margin-inline:auto;text-align:center;overflow-wrap:anywhere;white-space:normal;box-sizing:border-box;border-radius:7px}
.message-row.recalled { width: 100%; max-width: 100%; box-sizing: border-box; justify-content: center; align-self: stretch; margin-inline: 0; }
.row.recalled .av, .row.recalled .pick { display: none; }
.row.recalled .msg-wrap { display: contents; }
.row.recalled .meta { display: none; }
.recall-capsule {
  font-size: 11.5px; color: var(--fg2); background: var(--card2); border: 1px solid var(--line);
  border-radius: 7px; padding: 2.5px 10px; margin: 2px 0;
  min-width: 0; max-width: 100%; box-sizing: border-box; text-align: center; white-space: normal; overflow-wrap: anywhere;
}

.row.selecting { cursor: pointer; }
.row.picked .bubble { outline: 1.5px solid var(--acc); outline-offset: 1px; }
.pick {
  align-self: center; width: 18px; height: 18px; flex: 0 0 18px; border-radius: 5px;
  border: 1.5px solid var(--line2); display: grid; place-items: center;
  font-size: 12px; font-weight: 600; color: var(--on-acc, #fff); background: var(--card);
  transition: background-color 140ms cubic-bezier(.16, 1, .3, 1), border-color 140ms, transform 120ms;
}
.pick.on { background: var(--acc); border-color: var(--acc); }
.row.selecting:active .pick { transform: scale(.94); }
.row.right .pick { order: -1; }

.more {
  align-self: center; background: transparent; color: var(--fg2); padding: 2px 6px;
  border-radius: 6px; opacity: 0; font-size: 16px; line-height: 1;
}
.row:hover .more { opacity: 1; }
.more:hover { background: var(--card2); color: var(--fg); }
</style>
