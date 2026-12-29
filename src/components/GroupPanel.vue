<script setup lang="ts">
// Right-side settings for the current group, user, or bot.
import { uiEditable as vUiEditable } from '../ui-system/runtime'
import { inject, ref, computed, onUnmounted, watch } from 'vue'
import { createGroupShare } from '../core/group-share'
import { resUrl } from '../core/res'
import { fallbackAvatar } from '../core/util'
import { renderRich } from '../core/render'
import Icon from '../console/components/Icon.vue'
import GroupPolicySettings from './GroupPolicySettings.vue'
import ConversationPicker from './ConversationPicker.vue'
import VirtualRows from './VirtualRows.vue'
import { conversationTargetKey, conversationTargets, type ConversationTarget } from '../core/conversation-targets'
import './group-panel.css'
import './dossier.css'
import { useGroupPanelFocus } from '../core/group-panel-focus'

const ctx = inject<any>('ctx')
const g = ctx.group
const chat = ctx.chat
const auth = ctx.auth

const isOpen = computed(() => g.state.panelOpen)
const settingsDialog = ref<HTMLElement | null>(null)
const settingsBody = ref<HTMLElement | null>(null)
const toolsButton = ref<HTMLButtonElement | null>(null)
const toolsOpen = ref(false)
const cur = computed(() => chat.state.current)
const isGroup = computed(() => cur.value?.type === 2)
const info = computed(() => g.state.info)
const groupName = computed(() => info.value?.name || cur.value?.name || '群聊')
const groupAvatar = computed(() => info.value?.avatar || cur.value?.avatar)
const groupIntroduction = computed(() => String(info.value?.introduction || '').trim())
const groupRole = computed(() => isGroup.value ? g.roleOf(String(auth.state.user?.id || '')) : null)
const groupSize = computed(() => Number(info.value?.headcount) || (!g.state.loadedMemberKeyword && g.state.membersTotal) || 0)
function scrollPreview(event:WheelEvent){
  const strip=event.currentTarget as HTMLElement
  if(event.deltaX || !event.deltaY || strip.scrollWidth<=strip.clientWidth)return
  if(event.deltaY>0 ? strip.scrollLeft+strip.clientWidth>=strip.scrollWidth-1 : strip.scrollLeft<=0)return
  event.preventDefault()
  strip.scrollLeft+=event.deltaY
}
const membersHidden = computed(() => !!info.value?.hideMembers && !groupRole.value)
const members = computed(() => !info.value || membersHidden.value ? [] : g.state.loadedMemberKeyword ? g.state.previewMembers : (g.state.members || []).slice(0, 16))
const settingsTab = ref('personal')
const settingsTabs = computed(() => [
  ...(isGroup.value ? [{ id: 'overview', name: '群信息' }] : []),
  { id: 'personal', name: isGroup.value ? '聊天设置' : '个人偏好' },
  { id: 'notifications', name: '消息通知' },
  ...(groupRole.value ? [{ id: 'management', name: '群管理' }] : []),
  ...(!isGroup.value ? [{ id: 'more', name: '更多' }] : []),
])
const activeTabIndex = computed(() => settingsTabs.value.findIndex(tab => tab.id === settingsTab.value))

function closeSettings() {
  if (toolsOpen.value) {
    toolsOpen.value = false
    toolsButton.value?.focus()
    return
  }
  g.close()
}
useGroupPanelFocus(settingsDialog, () => isOpen.value, closeSettings, false)

function closeToolsOnBlur(event: FocusEvent) {
  if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node)) toolsOpen.value = false
}
function refreshGroup() {
  toolsOpen.value = false
  toolsButton.value?.focus()
  void g.loadInfo()
  if (!membersHidden.value) void g.loadMembers()
}
function openBackground() {
  toolsOpen.value = false
  g.close()
  ctx.charbg?.openDialog?.()
}
function handleTabsKey(event: KeyboardEvent) {
  const last = settingsTabs.value.length - 1
  const current = activeTabIndex.value
  const byKey = { ArrowLeft: current <= 0 ? last : current - 1, ArrowRight: current === last ? 0 : current + 1, Home: 0, End: last }
  const next = byKey[event.key]
  if (next === undefined) return
  event.preventDefault()
  settingsTab.value = settingsTabs.value[next].id
  const buttons = (event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role=tab]')
  buttons[next]?.focus()
}
watch(settingsTabs, tabs => {
  if (!tabs.some(tab => tab.id === settingsTab.value)) settingsTab.value = tabs[0].id
})
watch(isOpen, open => {
  toolsOpen.value = false
  boardOpen.value = false
  if (open) settingsTab.value = isGroup.value ? 'overview' : 'personal'
})
watch(() => [cur.value?.type, cur.value?.id], () => {
  settingsTab.value = isGroup.value ? 'overview' : 'personal'
  qrView.value = null
  invOpen.value = false
  cardOpen.value = false
  toolsOpen.value = false
  boardOpen.value = false
  closeMM()
})
watch(settingsTab, () => {
  if (settingsBody.value) settingsBody.value.scrollTop = 0
})

/* 我的本群昵称 / 群聊备注 */
const nick = ref('')
const remark = ref('')
const busy = ref(false)
let nickVersion = 0
watch(() => cur.value?.id, () => { nickVersion++; busy.value = false }, { flush:'sync' })
let nickSource = ''
watch(() => info.value?.myGroupNickname, value => {
  if (nick.value === nickSource) nick.value = value || ''
  nickSource = value || ''
})

watch([isOpen, cur], async () => {
  if (!isOpen.value || !cur.value) return
  nick.value = info.value?.myGroupNickname || ''
  remark.value = localStorage.getItem('yh.remark.' + cur.value.id) || ''
}, { immediate: true })

async function saveNick() {
  if (busy.value || !cur.value) return
  const gid = cur.value.id, value = nick.value
  const version = ++nickVersion
  busy.value = true
  try {
    await ctx.api.setMyGroupNickname(gid, value)
    if (cur.value?.id !== gid || version !== nickVersion) return
    nickSource = value
    if (info.value) info.value.myGroupNickname = value
    ctx.ui?.toast?.('昵称已保存', 'success')
  } catch (e: any) { ctx.ui?.toast?.('保存失败：' + e.message, 'error') }
  finally { if (version === nickVersion) busy.value = false }
}
function saveRemark() {
  if (!cur.value) return
  // 本地先存（即时生效），再云同步（多端可见；失败不阻塞）
  localStorage.setItem('yh.remark.' + cur.value.id, remark.value)
  if (!isGroup.value) ctx.api?.saveUserRemarks?.(cur.value.id, remark.value).catch(() => {})
  ctx.ui?.toast?.('备注已保存', 'success')
}

/* 置顶 / 免打扰开关（本地，与右键菜单联动） */
const pinned = computed(() => !!cur.value && chat.isPinned(cur.value.id))
const muted = computed(() => !!cur.value && chat.isMuted(cur.value.id))
function togglePin() { if (cur.value) chat.togglePin(cur.value.id) }
const muteBusy = ref(false)
async function toggleMute() {
  if (!cur.value || muteBusy.value) return
  muteBusy.value = true
  try { await chat.toggleMute(cur.value.id) }
  finally { muteBusy.value = false }
}

const boardOpen = ref(false)
const boardHtml = computed(() => {
  const board = g.state.board
  return board?.content ? renderRich(board.content, board.contentType) : ''
})
const boardSummary = computed(() => {
  if (!boardHtml.value) return ''
  const template = document.createElement('template')
  template.innerHTML = boardHtml.value.replace(/<\/(p|div|li|h[1-6]|tr)>|<br\s*\/?>/gi, '$& ')
  const text = (template.content.textContent || '').replace(/\s+/g, ' ').trim()
  return text.length > 220 ? text.slice(0, 220) + '…' : text || '查看完整看板'
})

/* 群主判定（管理区可见性） */
const isOwner = computed(() => {
  const me = ctx.auth?.state?.user?.id
  const info = g.state.info
  return !!me && String(info?.owner || info?.createBy || '') === String(me)
})

async function hideHere() {
  const c = cur.value
  if (!c || !await ctx.ui.confirm('隐藏本机会话', '从本机列表移除该会话，保留云端记录和群成员身份。')) return
  if (cur.value === c) { g.close(); chat.hideConv(c.id) }
}

const qrView = ref<Awaited<ReturnType<typeof createGroupShare>> | null>(null)
const qrBusy = ref(false)
const qrDialog = ref<HTMLElement | null>(null)
useGroupPanelFocus(qrDialog, () => !!qrView.value, () => { qrView.value = null })
async function shareGroup() {
  const c = cur.value
  if (!c || qrBusy.value) return
  const id = c.id
  qrBusy.value = true
  try {
    const share = await createGroupShare(ctx.api, c)
    if (cur.value?.id === id) qrView.value = share
  } catch (e: any) { ctx.ui?.toast?.('生成分享失败：' + e.message, 'error') }
  finally { qrBusy.value = false }
}
async function copyShareLink() {
  const l = qrView.value?.link
  if (!l) return
  try { await navigator.clipboard.writeText(l); ctx.ui?.toast?.('分享链接已复制', 'success') }
  catch { ctx.ui?.toast?.('复制失败，请手动选择链接复制', 'error') }
}

/** 分享群卡片：官方云湖的「群卡片」本质是 HTML 消息（content_type 8），
 *  无专门端点——把群头像/群名/群号/简介拼成卡片 HTML 发给选中的会话。
 *  页面形态按用户要求=转发消息同款大页面（全会话列表含本会话+页签+多选+确认），
 *  不再用小弹窗。 */
const cardOpen = ref(false)
const cardBusy = ref(false)
const cardDialog = ref<HTMLElement | null>(null)
useGroupPanelFocus(cardDialog, () => cardOpen.value, () => { if (!cardBusy.value) cardOpen.value = false })
const cardSel = ref<Set<string>>(new Set())
const cardList = computed(() => conversationTargets(chat.state.conversations, ctx.social?.state?.book?.users))
function openCardPick() {
  cardSel.value = new Set()
  cardOpen.value = true
  void ctx.social?.loadBook?.()
}
function toggleCard(target: ConversationTarget) {
  const key = conversationTargetKey(target)
  if (cardSel.value.has(key)) cardSel.value.delete(key)
  else cardSel.value.add(key)
}
function cardHtml(): string {
  const c = cur.value
  if (!c) return ''
  const esc = (s: string) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string))
  // 头像可能是相对 key：官方客户端直接读完整 URL，补图片桶域名
  const av = info.value?.avatar
    ? (/^https?:/.test(info.value.avatar) ? info.value.avatar : `https://chat-img.jwznb.com/${String(info.value.avatar).replace(/^\/+/, '')}`)
    : ''
  // 保留官方客户端可识别的群聊深链，头像和文案与板块分享对齐。
  return '<a href="yunhu://chat-add?id=' + encodeURIComponent(c.id) + '&type=group" data-yh-id="' + esc(c.id) + '" data-yh-type="group" style="display:block;text-decoration:none;color:inherit;-webkit-tap-highlight-color:transparent;border:none;outline:none;">'
    + '<table cellpadding="0" cellspacing="0" border="0" style="max-width:280px;border-collapse:collapse;border:none;"><tr>'
    + (av
      ? '<td style="width:36px;padding:0;vertical-align:middle;border:none;">'
        + '<img src="' + esc(av) + '" width="36" height="36" style="display:block;width:36px;height:36px;border-radius:5px;object-fit:cover;border:0;" alt=""></td>'
      : '')
    + '<td style="padding:0 0 0 10px;vertical-align:middle;border:none;">'
    + '<div style="font-size:15px;font-weight:600;line-height:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc(c.name) + '</div>'
    + '<div style="font-size:12px;line-height:16px;margin-top:2px;opacity:0.65;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">邀请加入该群聊</div>'
    + '</td></tr></table></a>'
}
async function sendCard() {
  const targets = cardList.value.filter(target => cardSel.value.has(conversationTargetKey(target)))
  const c = cur.value
  if (!c || !targets.length || cardBusy.value) return
  cardBusy.value = true
  const html = cardHtml()
  let ok = 0
  try {
    for (const target of targets) {
      await ctx.api.send(target.id, target.type, 8, { text: html })
      cardSel.value.delete(conversationTargetKey(target))
      ok++
    }
    ctx.ui?.toast?.(`群卡片已发送给 ${ok} 个会话`, 'success')
    cardOpen.value = false
  } catch (e: any) { ctx.ui?.toast?.('发送群卡片失败：' + e.message, 'error') }
  finally { cardBusy.value = false }
}

/** 删除聊天记录（本地缓存）：清当前会话消息与本地快照；云端记录不受影响（云湖无删记录端点） */
async function clearLocalHistory() {
  const c = cur.value
  if (!c) return
  if (!(await ctx.ui?.confirm?.('删除聊天记录', `清除「${c.name}」在本机的消息缓存？\n（云端记录不受影响）`, { danger: true }))) return
  chat.clearLocal?.(c.id)
  ctx.ui?.toast?.('本地聊天记录已清除', 'success')
}

/** 退出群聊：官方端点 /v1/friend/delete-friend（注释「删除好友/群聊/机器人」）带 chatType=2。
 *  群主不能退群（要先转让/解散），服务端会拒绝。 */
async function leaveGroup() {
  const c = cur.value
  if (!c) return
  if (isOwner.value) { ctx.ui?.toast?.('群主不能直接退群（需先转让或解散）', 'warn'); return }
  if (!(await ctx.ui?.confirm?.('退出群聊', `确定退出「${c.name}」？退出后不再接收该群消息。`, { danger: true }))) return
  try {
    await ctx.api.deleteFriend(c.id, 2)
    ctx.ui?.toast?.('已退出群聊', 'success')
    g.close()
    if (ctx.chat?.state?.current?.id === c.id) ctx.chat.state.current = null   // 离开已退的会话
    ctx.chat?.loadConversations?.()
  } catch (e: any) { ctx.ui?.toast?.('退群失败：' + e.message, 'error') }
}


async function copyGroupText(value: string, label: string) {
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    ctx.ui?.toast?.(`已复制${label}`, 'success')
  } catch { ctx.ui?.toast?.('复制失败', 'error') }
}
function copyGroupId() { return copyGroupText(String(cur.value?.id || ''), '群 ID') }

/* ---- 邀请好友/群聊：多选 + 筛选页签 + 确认框（/v1/group/invite 或发群号卡片文本） ---- */
const invOpen = ref(false)
const invBusy = ref(false)
const inviteDialog = ref<HTMLElement | null>(null)
useGroupPanelFocus(inviteDialog, () => invOpen.value, () => { if (!invBusy.value) invOpen.value = false })
const invTab = ref<'friends' | 'groups'>('friends')
const invSel = ref<Set<string>>(new Set())
const friends = computed(() => (ctx.social?.state?.book?.users || []).filter((u: any) => u.id !== ctx.auth?.state?.user?.id))
const groups = computed(() => (ctx.social?.state?.book?.groups || []).filter((g: any) => g.id !== cur.value?.id))
const invList = computed(() => (invTab.value === 'friends' ? friends.value : groups.value))
function openInvite() {
  invSel.value = new Set()
  invTab.value = 'friends'
  invOpen.value = true
  ctx.social?.loadBook?.()
}
function toggleInv(id: string) {
  const s = new Set(invSel.value)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  invSel.value = s
}
async function sendInvite() {
  const c = cur.value
  const ids = [...invSel.value]
  if (!c || !ids.length || invBusy.value) return
  const isGroups = invTab.value === 'groups'
  const label = isGroups ? '群聊' : '好友'
  if (!(await ctx.ui?.confirm?.('发送群卡片', `向 ${ids.length} 个${label}发送「${c.name}」的群卡片（对方点开可加群）？`))) return
  invBusy.value = true
  try {
    // ⚠️ 官方移动端无「邀请普通用户进群」功能（Murexide 只有邀机器人入口），
    //    上游 web 的 pb /v1/group/invite 实测报参数错误=死路。
    //    邀请的统一形态 = 发群卡片（content_type 8 HTML，用户指定的官方形态）：
    //    好友=私聊发卡片(type 1)，群聊=群里发卡片(type 2)，对方点卡片一键加群。
    const html = cardHtml()
    for (const gid of ids) {
      await ctx.api.send(gid, isGroups ? 2 : 1, 8, { text: html })
    }
    ctx.ui?.toast?.('群卡片已发送', 'success')
    invOpen.value = false
  } catch (e: any) { ctx.ui?.toast?.('发送失败：' + e.message, 'error') }
  finally { invBusy.value = false }
}

/* 成员右键菜单（QQ 式） */
const mm = ref<{ open: boolean; x: number; y: number; m: any }>({ open: false, x: 0, y: 0, m: null })
function openMemberMenu(m: any, e: MouseEvent) {
  mm.value = { open: true, x: Math.min(e.clientX, window.innerWidth - 170), y: Math.min(e.clientY, window.innerHeight - 240), m }
}
function closeMM() { mm.value.open = false }
const dismissMemberMenu = () => closeMM()
let memberMenuTimer: ReturnType<typeof setTimeout>
watch(() => mm.value.open, (v) => {
  clearTimeout(memberMenuTimer)
  if (v) memberMenuTimer = setTimeout(() => document.addEventListener('click', dismissMemberMenu), 0)
  else document.removeEventListener('click', dismissMemberMenu)
})
onUnmounted(() => { clearTimeout(memberMenuTimer); document.removeEventListener('click', dismissMemberMenu) })
function mmSend() { const m = mm.value.m; closeMM(); if (m) chat.open({ id: m.id, type: 1, name: m.name, avatar: m.avatar }) }
function mmAt() { const m = mm.value.m; closeMM(); if (m) ctx.emit('composer/mention', { id: m.id, name: m.name }) }
function mmProfile() { const m = mm.value.m; closeMM(); if (m) g.openProfile(m) }
/** 宫格成员点击 = 查看资料（与右键菜单同义，QQ 式） */


/* 私聊：是否好友 + 删除好友（/v1/friend/delete-friend，审计补齐 UI） */
const isFriend = computed(() => {
  const id = cur.value?.id
  if (!id) return false
  try { return (ctx.social?.state?.book?.users || []).some((u: any) => u.id === id) } catch { return false }
})
async function delFriend() {
  const c = cur.value
  if (!c) return
  if (!(await ctx.ui?.confirm?.('删除好友', `确定删除好友「${c.name}」？`, { danger: true }))) return
  try {
    await ctx.api.deleteFriend(c.id, c.type === 3 ? 3 : 1)
    ctx.ui?.toast?.('已删除好友', 'success')
    ctx.social?.loadBook?.()
  } catch (e: any) { ctx.ui?.toast?.('删除失败：' + e.message, 'error') }
}
async function mmFriend() {
  const m = mm.value.m; closeMM()
  if (!m) return
  if (!(await ctx.ui?.confirm?.('添加好友', `向「${m.name}」发送好友申请？`))) return
  try { await ctx.social?.apply?.(m.id, 1, ''); ctx.ui?.toast?.('好友申请已发送', 'success') }
  catch (e: any) { ctx.ui?.toast?.('申请失败：' + e.message, 'error') }
}
async function mmGag() {
  const m = mm.value.m; closeMM()
  if (!m) return
  await g.gag?.(m, m.isGag ? 0 : 3600)
}

</script>

<template>
  <Transition name="group-settings-backdrop">
    <button v-if="isOpen" type="button" class="gp-backdrop" tabindex="-1"
            aria-label="返回对话" @click="g.close()" />
  </Transition>
  <Transition name="group-settings-slide">
  <aside v-ui-editable="{ id: 'group-settings', label: '群聊设置' }" v-if="isOpen" ref="settingsDialog" tabindex="-1" class="gp" :class="{ 'gp-group dossier': isGroup }"
         :aria-label="isGroup ? '群聊设置' : '会话设置面板'">
    <header v-if="isGroup" class="gp-toolbar">
      <button type="button" class="gp-tool" title="关闭群资料" aria-label="关闭群资料" @click="g.close()">
        <Icon name="close" :size="20" />
      </button>
      <b>群组资料</b>
      <div class="gp-toolbar-actions" @focusout="closeToolsOnBlur">
        <button ref="toolsButton" type="button" class="gp-tool" title="群聊工具" aria-label="群聊工具"
                aria-controls="group-settings-tools" :aria-expanded="toolsOpen" @click="toolsOpen = !toolsOpen">
          <Icon name="more" :size="20" />
        </button>
        <Transition name="group-tools">
          <div v-if="toolsOpen" id="group-settings-tools" class="gp-tools-popover" role="group" aria-label="群聊工具">
            <button type="button" @click="g.setDockTab('search')"><Icon name="search" :size="17" /> 搜索聊天记录</button>
            <button v-if="ctx.charbg?.openDialog" type="button" @click="openBackground"><Icon name="image" :size="17" /> 设置会话背景</button>
            <button type="button" @click="g.setDockTab('tags')"><Icon name="tag" :size="17" /> 群标签</button>
            <button type="button" :disabled="g.state.infoLoading && g.state.membersLoading" @click="refreshGroup"><Icon name="refresh" :size="17" /> 刷新资料</button>
          </div>
        </Transition>
      </div>
    </header>
    <header v-else>
      <b>会话设置</b><span class="grow"></span>
      <button class="gp-x" title="收起" @click="g.close()">×</button>
    </header>

    <nav v-if="!isGroup" class="settings-tabs" role="tablist" aria-label="会话设置分类">
      <button v-for="tab in settingsTabs" :key="tab.id" :id="'settings-tab-'+tab.id" role="tab"
              :aria-selected="settingsTab === tab.id" :aria-controls="'settings-'+tab.id" @click="settingsTab = tab.id">{{ tab.name }}</button>
    </nav>
    <div class="gp-body group-ui">
      <template v-if="isGroup">
        <div class="dossier-side"><div class="gp-identity">
          <img class="gp-avatar" :src="groupAvatar ? resUrl(groupAvatar) : fallbackAvatar(groupName)" alt=""
               @error.once="(e:any) => e.target.src = fallbackAvatar(groupName)" />
          <div class="gp-identity-text">
            <h2 :title="groupName">{{ groupName }}</h2>
            <div class="gp-identity-meta">
              <span v-if="groupSize">{{ groupSize }} 位成员</span>
              <span v-if="groupRole" class="gp-my-role">{{ groupRole === 'owner' ? '群主' : '管理员' }}</span>
            </div>
            <button type="button" class="gp-id" aria-label="复制群 ID" title="复制群 ID" @click="copyGroupId">
              <span>群 ID</span> <span class="gp-id-value">{{ cur?.id }}</span><Icon name="copy" :size="14" />
            </button>
          </div>
        </div>
        <div class="gp-quick-actions" role="group" aria-label="快捷操作">
          <button type="button" @click="openInvite"><Icon name="plus" :size="19"/>邀请成员</button>
          <button type="button" @click="g.setDockTab('members')"><Icon name="search" :size="19"/>查找成员</button>
          <button type="button" :disabled="qrBusy" @click="shareGroup"><Icon name="share" :size="19"/>分享群聊</button>
        </div>
        </div>
        <nav class="gp-tabs" role="tablist" aria-label="群聊设置分类" @keydown="handleTabsKey"
             :style="{ '--gp-tab-count': settingsTabs.length, '--gp-tab-index': Math.max(0, activeTabIndex) }">
          <button v-for="tab in settingsTabs" :key="tab.id" :id="'settings-tab-'+tab.id" type="button" role="tab"
                  :tabindex="settingsTab === tab.id ? 0 : -1" :aria-selected="settingsTab === tab.id"
                  :aria-controls="'settings-'+tab.id" @click="settingsTab = tab.id">{{ tab.name }}</button>
        </nav>
      </template>
      <div v-else class="settings-identity">
        <img :src="(info?.avatar || cur?.avatar) ? resUrl(info?.avatar || cur?.avatar) : fallbackAvatar(cur?.name)" alt=""
             @error="(e:any) => e.target.src = fallbackAvatar(cur?.name)" />
        <div><b>{{ info?.name || cur?.name }}</b><span class="group-caption">{{ cur?.type === 3 ? '机器人' : '用户' }} · {{ cur?.id }}</span></div>
      </div>
      <div ref="settingsBody" class="dossier-detail">
      <Transition name="group-content" mode="out-in">
        <section :key="settingsTab" :id="'settings-'+settingsTab" role="tabpanel" tabindex="0"
                 :aria-labelledby="'settings-tab-'+settingsTab" class="settings-content">
          <template v-if="settingsTab === 'overview'">
            <section class="group-card gp-intro">
              <div class="group-section-head">
                <h3>群简介</h3>
                <div class="gp-section-actions">
                  <button v-if="groupIntroduction" type="button" class="gp-tool" aria-label="复制群简介" title="复制群简介"
                          @click="copyGroupText(groupIntroduction, '群简介')"><Icon name="copy" :size="16" /></button>
                  <button type="button" class="gp-link" @click="g.setDockTab('info')">{{ groupRole ? '编辑群资料' : '查看群资料' }}</button>
                </div>
              </div>
              <p v-if="groupIntroduction" class="gp-intro-text">{{ groupIntroduction }}</p>
              <p v-else class="group-caption">{{ g.state.infoLoading ? '正在加载群简介…' : '暂无群简介' }}</p>
            </section>
            <section class="group-card gp-members-card" @click="g.setDockTab('members')">
              <div class="group-section-head">
                <h3>群成员与机器人</h3>
                <button type="button" class="gp-link gp-member-search">
                  全部 {{ groupSize ? groupSize + ' 人' : '成员' }} ›
                </button>
              </div>
              <div v-if="members.length" class="gp-grid" @wheel="scrollPreview">
                <button v-for="m in members" :key="m.id" class="gp-cell" :title="m.name" @click.stop="g.setDockTab('members')" @contextmenu.prevent="openMemberMenu(m,$event)">
                  <span class="gp-cell-wrap">
                    <img :src="m.avatar ? resUrl(m.avatar) : fallbackAvatar(m.name)" alt="" @error.once="(e:any) => e.target.src = fallbackAvatar(m.name)" />
                  </span>
                  <span class="gp-member-name">{{ m.name }}</span>
                  <em v-if="m.level >= 2" class="gp-role">{{ m.level >= 100 ? '群主' : '管理员' }}</em>
                </button>
              </div>
              <p v-else-if="membersHidden" class="group-caption">本群限制查看成员列表。</p>
              <p v-else-if="g.state.membersLoading" class="group-caption" role="status">正在加载成员…</p>
              <p v-else-if="g.state.membersError" class="group-caption" role="status">暂时无法加载成员预览。</p>
            </section>
            <section class="group-card gp-resource-card" aria-label="群文件和群看板">
              <button type="button" class="gp-resource" @click="g.setDockTab('disk')">
                <span class="gp-resource-icon"><Icon name="folder" :size="18" /></span>
                <span>群文件</span><Icon name="chevronRight" :size="15" />
              </button>
              <button type="button" class="gp-resource" @click="g.setDockTab('board')">
                <span class="gp-resource-icon"><Icon name="page" :size="18" /></span>
                <span>群看板</span><Icon name="chevronRight" :size="15" />
              </button>
              <template v-if="boardHtml">
                <p v-if="!boardOpen" class="gp-notice gp-notice-summary">{{ boardSummary }}</p>
                <Transition name="group-settings-backdrop">
                  <div v-if="boardOpen" id="group-board-preview" class="gp-notice gp-notice-expanded rich"
                       role="region" aria-label="群看板内容" tabindex="0" v-html="boardHtml" />
                </Transition>
                <button type="button" class="gp-link gp-note-toggle" :aria-expanded="boardOpen" @click="boardOpen = !boardOpen">{{ boardOpen ? '收起看板' : '展开看板' }}</button>
              </template>
            </section>
          </template>
          <template v-else-if="settingsTab === 'personal'">
            <section v-if="isGroup" class="group-card">
              <div class="group-section-head"><h3>我在本群的资料</h3></div>
              <form @submit.prevent="saveNick">
                <label class="group-field">我的本群昵称<input v-model="nick" aria-label="我的本群昵称" placeholder="留空则使用账号昵称" :disabled="busy" /></label>
                <div class="group-actions"><button class="group-primary" :disabled="busy">{{ busy ? '保存中…' : '保存昵称' }}</button></div>
              </form>
            </section>
            <section v-if="isGroup" class="group-card">
              <h3>群聊备注</h3><p class="group-caption setting-note">只在本机显示，便于辨认群聊。</p>
              <form @submit.prevent="saveRemark">
                <label class="group-field"><input v-model="remark" aria-label="群聊备注" placeholder="填写本地备注" /></label>
                <div class="group-actions"><button class="ghost small">保存备注</button></div>
              </form>
            </section>
            <button v-if="isGroup && ctx.charbg?.openDialog" class="gp-resource" @click="openBackground"><Icon name="image" :size="18"/>聊天背景<Icon name="chevronRight" :size="15"/></button>
            <section class="group-card">
              <div class="group-setting-row">
                <div><b id="setting-pin">设为置顶</b><p class="group-caption">将会话保留在列表的置顶区域。</p></div>
                <button class="group-switch" role="switch" :aria-checked="pinned" aria-labelledby="setting-pin" @click="togglePin"><i /></button>
              </div>
            </section>
            <div v-if="!isGroup" class="group-card">
              <div class="group-actions">
                <button class="ghost small" @click="g.openProfile(cur)">查看资料</button>
                <button v-if="!isFriend && cur?.type === 1" class="ghost small" @click="ctx.social?.apply?.(cur.id, 1, '')">添加好友</button>
                <button v-if="isFriend" class="ghost small danger" @click="delFriend">删除好友</button>
              </div>
            </div>
          </template>
          <template v-else-if="settingsTab === 'notifications'">
            <section class="group-card">
              <div class="group-section-head"><h3>新消息提醒</h3></div>
              <div class="group-setting-row">
                <div><b id="setting-mute">消息免打扰</b><p class="group-caption">继续接收消息，关闭通知提醒。</p></div>
                <button class="group-switch" role="switch" :aria-checked="muted" aria-labelledby="setting-mute" :disabled="muteBusy" @click="toggleMute"><i /></button>
              </div>
              <p class="notify-status" role="status"><Icon :name="muted ? 'bellOff' : 'bell'" :size="18" />
                {{ muted ? '已静音，仍可在会话中查看新消息' : '已开启提醒，实际通知遵循系统设置' }}
              </p>
            </section>
          </template>
          <template v-else-if="settingsTab === 'management' && groupRole">
            <button class="gp-resource" @click="g.setDockTab('members')"><Icon name="user" :size="18"/>成员管理<Icon name="chevronRight" :size="15"/></button>
            <GroupPolicySettings />
          </template>
          <section v-if="settingsTab === 'more' || (isGroup && settingsTab === 'personal')" class="group-card settings-danger">
            <h3>会话操作</h3>
            <button v-if="isGroup" class="gp-resource" @click="hideHere">在本机隐藏会话<Icon name="chevronRight" :size="14"/></button>
            <button class="settings-danger-action" @click="clearLocalHistory">清除本地聊天缓存 <Icon name="chevronRight" :size="14" /></button>
            <p class="group-caption">仅清除本机缓存，云端聊天记录仍保留。</p>
            <button v-if="isGroup" class="settings-danger-action" :disabled="isOwner" @click="leaveGroup">
              {{ isOwner ? '群主需先转让或解散群聊' : '退出群聊' }}<Icon name="chevronRight" :size="14" />
            </button>
          </section>
        </section>
      </Transition>
      </div>
    </div>

    <!-- 成员右键菜单（QQ 式，只含有后端的项） -->
    <Teleport to="body">
      <!-- 邀请好友入群：多选好友 + 确认框（/v1/group/invite） -->
      <Transition name="group-surface">
      <div v-if="invOpen" class="qr-mask" @click.self="!invBusy && (invOpen = false)">
        <div ref="inviteDialog" v-ui-editable="{ id: 'group-invite-dialog', label: '邀请好友入群弹窗' }" class="qr-box wide"
             role="dialog" aria-modal="true" aria-label="邀请入群" tabindex="-1">
          <div class="qr-head">
            <b>邀请入群（已选 {{ invSel.size }}）</b>
            <button class="gp-x" title="关闭" :disabled="invBusy" @click="invOpen = false">×</button>
          </div>
          <div class="inv-tabs">
            <button class="sp-tab" :class="{ on: invTab === 'friends' }" @click="invTab = 'friends'; invSel = new Set()">好友</button>
            <button class="sp-tab" :class="{ on: invTab === 'groups' }" @click="invTab = 'groups'; invSel = new Set()">群聊（发群号）</button>
          </div>
          <div class="inv-list">
            <VirtualRows :items="invList" :item-key="u => u.id" :estimate="40" v-slot="{ item: u, measure }">
            <label :ref="measure" class="inv-row">
              <input type="checkbox" :checked="invSel.has(u.id)" @change="toggleInv(u.id)" />
              <img :src="u.avatar ? resUrl(u.avatar) : fallbackAvatar(u.name)" alt="" />
              <span>{{ u.name }}</span>
            </label>
            </VirtualRows>
            <p v-if="!invList.length" class="dim small">{{ invTab === 'friends' ? '通讯录里没有其他好友' : '没有其他群聊' }}</p>
          </div>
          <div class="gp-row">
            <button class="ghost small" :disabled="invBusy" @click="invOpen = false">取消</button>
            <button class="ghost small" :disabled="!invSel.size || invBusy" @click="sendInvite">发送邀请</button>
          </div>
        </div>
      </div>
      </Transition>
      <!-- 群分享弹窗：二维码（本地 qrcode 库生成，官方链接为内容）+ 可复制链接 -->
      <Transition name="group-surface">
      <div v-if="qrView" class="qr-mask" @click.self="qrView = null">
        <div ref="qrDialog" class="qr-box" role="dialog" aria-modal="true" aria-label="分享群聊" tabindex="-1">
          <div class="qr-head">
            <b>群分享 · {{ cur?.name }}</b>
            <button class="gp-x" title="关闭" @click="qrView = null">×</button>
          </div>
          <img v-if="qrView.qr" :src="qrView.qr" alt="群分享二维码" class="qr-img" />
          <img v-else-if="qrView.url" :src="qrView.url" alt="群二维码" class="qr-img" />
          <p v-else class="dim small">二维码生成失败，链接仍可复制分享</p>
          <p v-if="qrView.link" class="qr-link" :title="qrView.link">{{ qrView.link }}</p>
          <p v-else class="dim small">云端未返回分享链接</p>
          <p class="dim small">扫码或打开链接加入本群（群号 {{ cur?.id }}）</p>
          <div class="gp-row">
            <button class="ghost small" :disabled="!qrView.link" @click="copyShareLink">复制分享链接</button>
            <button class="ghost small" @click="copyGroupId">复制群号</button>
            <button class="ghost small" @click="openCardPick"><Icon name="share" :size="15"/> 分享群卡片</button>
            <a v-if="qrView.shareUrl" class="ghost small" :href="qrView.shareUrl" target="_blank" rel="noreferrer">打开分享页</a>
          </div>
        </div>
      </div>
      </Transition>
      <!-- 分享群卡片：转发消息同款大页面（全会话含本群 + 页签 + 搜索 + 多选 + 确认） -->
      <Transition name="group-surface">
      <div v-if="cardOpen" class="fd-mask" @click.self="!cardBusy && (cardOpen = false)">
        <div ref="cardDialog" class="fd" role="dialog" aria-modal="true" aria-label="分享群卡片" tabindex="-1">
          <div class="fd-head">
            <b>分享「{{ cur?.name }}」群卡片</b>
            <span class="grow"></span>
            <button class="ghost small" aria-label="关闭" :disabled="cardBusy" @click="cardOpen = false"><Icon name="close" :size="18" /></button>
          </div>
          <ConversationPicker class="fd-picker" :targets="cardList" :selected="cardSel" :disabled="cardBusy" :current-group="String(cur?.id || '')" @choose="toggleCard" />
          <div class="fd-foot">
            <span class="dim small">已选 {{ cardSel.size }} 个目标</span>
            <span class="grow"></span>
            <button :disabled="!cardSel.size || cardBusy" @click="sendCard">发送群卡片</button>
          </div>
        </div>
      </div>
      </Transition>
      <div v-if="mm.open" class="mm" :style="{ left: mm.x + 'px', top: mm.y + 'px' }" @click.stop>
        <button class="mm-item" @click="mmSend"><Icon name="send" :size="14" /> 发送消息</button>
        <button class="mm-item" @click="mmAt"><Icon name="quote" :size="14" /> @ TA</button>
        <button class="mm-item" @click="mmProfile"><Icon name="user" :size="14" /> 查看资料</button>
        <button class="mm-item" @click="mmFriend"><Icon name="contacts" :size="14" /> 添加好友</button>
        <button v-if="isGroup && g.roleOf(String(auth.state.user?.id || ''))" class="mm-item" @click="mmGag"><Icon name="bellOff" :size="14" /> {{ mm.m?.isGag ? '解除禁言' : '禁言 1 小时' }}</button>
      </div>
    </Teleport>
  </aside>
  </Transition>
</template>

<style scoped>
.gp.group-settings-slide-enter-active, .gp.group-settings-slide-leave-active { transition: transform 220ms cubic-bezier(.23,1,.32,1), opacity 180ms ease-out; }
.gp.group-settings-slide-enter-from, .gp.group-settings-slide-leave-to { transform: translateX(24px); opacity: 0; }
.gp.group-settings-slide-leave-active { transition-duration:180ms; pointer-events: none; interactivity: inert; }
/* The panel covers the right edge of its backdrop. */
.gp-backdrop {
  position: fixed; inset: 0; z-index: 65;
  border: 0; border-radius: 0; padding: 0; cursor: pointer;
  background: color-mix(in srgb, var(--bg) 40%, transparent);
  backdrop-filter: blur(1px);
}
.gp-backdrop:hover { background: color-mix(in srgb, var(--bg) 48%, transparent); }
.group-settings-backdrop-enter-active, .group-settings-backdrop-leave-active {
  transition: opacity 160ms ease-out;
}
.group-settings-backdrop-enter-from, .group-settings-backdrop-leave-to { opacity: 0; }
.group-settings-backdrop-leave-active { pointer-events: none; }
@media(prefers-reduced-motion:reduce) {
  .group-settings-backdrop-enter-active, .group-settings-backdrop-leave-active { transition: none; }
}
.gp {
  position: fixed; right: 0; top: 0; bottom: 28px; width: min(420px, 100vw);
  z-index: 66; background: var(--card); border-left: 1px solid var(--line);
  display: flex; flex-direction: column; box-shadow: -8px 0 30px rgba(0, 0, 0, .25);
}
@media (max-width: 900px) { .gp { width: 86vw; } }
.gp > header { display: flex; align-items: center; gap: 8px; padding: 20px; border-bottom: 1px solid var(--line); }
.gp > header .grow { flex: 1; }
.gp-x { background: transparent; color: var(--fg2); font-size: 20px; padding: 0 8px; line-height: 1; }
.gp-body { flex: 1; min-height: 0; overflow: auto; padding: 20px; display: flex; flex-direction: column; gap: 0; background:var(--bg); overscroll-behavior:contain; }
.settings-tabs { display:flex; padding:8px 12px; gap:4px; border-bottom:1px solid var(--line); }
.settings-tabs button { flex:1; min-width:0; background:transparent; color:var(--fg2); border-radius:8px; font-size:12px; padding:8px 4px; }
.settings-tabs button[aria-selected=true] { color:var(--fg); background:var(--card2); }
.settings-identity { display:flex; align-items:center; gap:12px; margin:2px 0 18px; }.settings-identity>img { width:48px; height:48px; border-radius:14px; object-fit:cover; background:var(--card2); }.settings-identity>div { flex:1; min-width:0; }.settings-identity b { display:block; font-size:15px; font-weight:600; overflow-wrap:anywhere; }.settings-identity span { display:block; }.settings-identity button { display:grid; place-items:center; padding:7px; }
.setting-note { margin: 7px 0 16px !important; }
.settings-content { min-width: 0; }
.settings-danger-action { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; text-align: left; padding: 13px 0; background: transparent; color: var(--err); font-size: 13px; margin-top: 6px; }
.settings-danger h3 { margin-bottom: 3px; }
.settings-danger-action:disabled { color: var(--fg2); opacity: 1; }

.gp.gp-group {
  width: min(462px, 100vw);
  background: var(--bg);
  box-shadow: -16px 0 46px color-mix(in srgb, #10131d 24%, transparent);
}
.gp > .gp-toolbar {
  position: relative;
  z-index: 2;
  gap: 10px;
  padding: 12px 18px;
  background: var(--card);
}
.gp-toolbar > b { flex: 1; font-size: 15px; font-weight: 650; }
.gp-toolbar-actions, .gp-section-actions { display: flex; align-items: center; gap: 6px; }
.gp-toolbar-actions { position: relative; }
.gp-group .gp-tool {
  width: 36px; height: 36px; padding: 0;
  display: inline-grid; place-items: center;
  border: 0; border-radius: 10px; color: var(--fg2); background: transparent;
}
.gp-group .gp-tool:hover, .gp-group .gp-tool[aria-expanded="true"] {
  color: var(--fg); background: var(--card2);
}
.gp-tools-popover {
  position: absolute;
  inset: calc(100% + 8px) 0 auto auto;
  width: 220px;
  max-width: calc(100vw - 36px);
  padding: 5px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--card);
  box-shadow: 0 12px 30px #0004;
  transform-origin: top right;
}
.gp-tools-popover button {
  display: flex; align-items: center; gap: 12px;
  width: 100%; min-height: 41px; padding: 8px 11px;
  color: var(--fg); background: transparent; border: 0; border-radius: 9px;
  font-size: 13px; text-align: left;
}
.gp-tools-popover button:hover { background: var(--card2); }
.group-tools-enter-active, .group-tools-leave-active { transition: opacity 150ms ease, transform 170ms cubic-bezier(.23,1,.32,1); }
.group-tools-enter-from, .group-tools-leave-to { opacity: 0; transform: translateY(-4px) scale(.98); }
.group-tools-leave-active { pointer-events: none; interactivity: inert; }
.group-surface-enter-active, .group-surface-leave-active { transition: opacity 160ms ease-out; }
.group-surface-enter-from, .group-surface-leave-to { opacity: 0; }
.group-surface-leave-active { pointer-events: none; interactivity: inert; }

.gp-group .settings-content.group-content-enter-active { transition-duration:160ms; }
.gp-group .settings-content.group-content-leave-active { transition-duration:0ms; }
.gp-group .gp-body { padding:0 18px 20px; background:var(--card); scrollbar-gutter:stable; }
.gp-group .gp-body > * { flex:0 0 auto; }
.gp-identity { display:flex; align-items:center; gap:14px; height:106px; }
.gp-avatar { width:54px; height:54px; border-radius:50%; object-fit:cover; }
.gp-identity-text { flex: 1; min-width: 0; }
.gp-identity h2 {
  color: var(--fg);
  font-size: 19px; font-weight: 650; line-height: 1.25;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1;
  overflow: hidden; overflow-wrap: anywhere;
}
.gp-identity-meta {
  display: flex; flex-wrap: wrap; align-items: center;
  gap: 6px 8px; color: var(--fg2); font-size: 12px; line-height: 1.4;
}
.gp-identity-meta:not(:empty) { margin-block: 6px 2px; }
.gp-my-role {
  color: var(--fg); background: var(--acc-soft);
  border: 1px solid color-mix(in srgb, var(--acc) 26%, var(--line));
  padding: 1px 6px; border-radius: 8px; font-size: 10px;
}
.gp-group .gp-id {
  display: inline-flex; align-items: center; gap: 7px;
  max-width:100%; padding:0; border:none; background:transparent; font-size:12px; color:var(--fg2);
}
.gp-id:hover,.gp-quick-actions svg { color:var(--acc); }
.gp-quick-actions { display:grid; grid-template-columns:repeat(3,1fr); margin-bottom:10px; }
.gp-quick-actions button { display:flex; justify-content:center; align-items:center; gap:6px; padding:10px 0; font-size:12px; background:transparent; color:var(--fg); border:0; border-radius:8px; }
.gp-quick-actions button:hover { background:var(--card2); }
.gp-group .group-card { padding:14px 0; border:0; border-bottom:1px solid var(--line); background:transparent; border-radius:0; }
.gp-group .group-card + .group-card { margin:0; }
.gp-members-card { cursor:pointer; }
.gp-group .group-section-head { margin-bottom: 10px; gap: 9px; }
.gp-group .group-section-head h3 { font-size: 14px; }
.gp-group .gp-section-actions .gp-tool { width: 27px; height: 27px; }
.gp-group .gp-link {
  display: inline-flex; align-items: center; gap: 5px;
  min-height: 27px; padding: 3px 6px; border-radius: 7px;
  color: var(--link, var(--acc));
}
.gp-group .gp-link:hover { color: var(--fg); background: var(--card2); }
.gp-intro-text {
  color: var(--fg); opacity: .86; font-size: 13px; line-height: 1.65;
  white-space: pre-wrap; overflow-wrap: anywhere;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 5; overflow: hidden;
}
.gp-group .gp-grid { display:flex; overflow-x:auto; scrollbar-width:thin; gap:4px; align-items:start; }
.gp-group .gp-cell { flex:0 0 78px; min-width:0; font-size:12px; gap:4px; padding: 6px 3px 3px; }
.gp-member-name { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.gp-group .gp-resource-card { padding: 4px 8px; }
.gp-resource {
  display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 10px;
  width: 100%; min-height: 48px; padding: 6px 8px;
  border: 0; border-radius: 10px; background: transparent; color: var(--fg);
  font-size: 13px; text-align: left;
}
.gp-resource:hover { background: var(--card2); }
.gp-resource > svg { color: var(--fg2); }
.gp-resource-icon {
  width: 30px; height: 30px; display: grid; place-items: center;
  border-radius: 8px; background: var(--acc-soft); color: var(--acc);
}
.gp-resource-card .gp-notice { margin: 0 6px 4px; }
.gp-resource-card .gp-note-toggle { margin: 0 6px 4px; }
.gp-group :is(button, [tabindex="0"]):focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
.gp-group :is(.gp-tool, .gp-tools-popover button, .gp-id, .gp-quick-actions button, .gp-tabs button, .gp-cell, .gp-link, .gp-resource) {
  transition: color 150ms ease, background-color 150ms ease, border-color 150ms ease, scale 150ms ease;
}
@media (max-width: 600px) {
  .gp { width: min(420px, 100vw); }
  .gp.gp-group { width: min(400px, 100vw); }
  .gp-group .gp-body { padding: 0 10px 14px; }
  .gp > header { padding: 12px 14px; }
  .gp-quick-actions button { flex-direction:column; }
  .gp-quick-actions { gap: 6px; }
}
@media (prefers-reduced-motion: reduce) {
  .gp.group-settings-slide-enter-active, .gp.group-settings-slide-leave-active,
  .group-tools-enter-active, .group-tools-leave-active,
  .group-surface-enter-active, .group-surface-leave-active { transition: opacity 80ms linear; }
  .gp.group-settings-slide-enter-from, .gp.group-settings-slide-leave-to,
  .group-tools-enter-from, .group-tools-leave-to { transform: none; }
  .gp-group :is(.gp-tool, .gp-tools-popover button, .gp-id, .gp-quick-actions button, .gp-tabs button, .gp-cell, .gp-link, .gp-resource),
  .gp-tabs::before, .gp-quick-actions button svg { transition: none; }
  .gp-group button:not(:disabled):active { scale: 1; }
  .gp-quick-actions button:active svg { transform: none; }
}
.gp-card { display: flex; gap: 10px; align-items: center; margin-bottom: 10px; }
.gp-card img { width: 44px; height: 44px; border-radius: 10px; object-fit: cover; background: var(--card2); }
.gp-card-main { min-width: 0; }
.gp-card-main b { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gp-sec { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--fg2); margin: 10px 0 6px; }
.gp-link { background: none; border: none; color: var(--acc); font-size: 12px; cursor: pointer; padding: 0; }
.gp-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; }
.gp-cell {
  display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px 2px;
  border: none; border-radius: 8px; background: none; color: var(--fg2); font-size: 10.5px; cursor: pointer;
}
.gp-cell:hover { background: var(--card2); color: var(--fg); }
.gp-cell img { width: 38px; height: 38px; border-radius: 50%; object-fit: cover; background: var(--card2); }
.gp-role { font-style:normal; font-size:11px; color:var(--acc); }
.gp-resource-card .gp-notice {
  min-width: 0; font-size: 12.5px; line-height: 1.5; color: var(--fg2);
  background: var(--card2); border-radius: 8px; padding: 8px 10px;
  overflow-wrap: anywhere;
}
.gp-notice-summary {
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;
  overflow: hidden;
}
.gp-notice-expanded {
  max-height: min(16rem, 36vh); overflow: auto; overscroll-behavior: contain;
  contain: layout paint;
}
.gp-notice-expanded :deep(p), .gp-notice-expanded :deep(ul), .gp-notice-expanded :deep(ol) { margin-block: .35em; }
.gp-notice-expanded :deep(img), .gp-notice-expanded :deep(video) { max-width: 100%; height: auto; }
.gp-notice-expanded :deep(pre), .gp-notice-expanded :deep(table) { display: block; max-width: 100%; overflow: auto; }
.gp-link-group { display: inline-flex; gap: 10px; align-items: center; }
.gp-board-note { font-size: 11px; margin: 5px 0 2px; opacity: .8; }
.gp-more { font-style: normal; color: var(--acc); }
.gp-row { display: flex; gap: 8px; align-items: center; }
.gp-row input {
  flex: 1; min-width: 0; background: var(--card2); border: 1px solid var(--line);
  border-radius: 8px; color: var(--fg); padding: 7px 10px; font-size: 13px; outline: none;
}
.gp-row input:focus { border-color: var(--acc); }
.gp-switch {
  display: flex; justify-content: space-between; align-items: center; padding: 9px 2px;
  font-size: 13px; color: var(--fg); cursor: pointer; border-bottom: 1px solid var(--line);
}
.sw {
  width: 38px; height: 21px; border-radius: 999px; border: none; background: var(--line);
  position: relative; cursor: pointer; transition: background .15s;
}
.sw i {
  position: absolute; top: 2px; left: 2px; width: 17px; height: 17px; border-radius: 50%;
  background: #fff; transition: left .15s;
}
.sw.on { background: var(--acc); }
.sw.on i { left: 19px; }
.gp-danger {
  margin-top: 14px; padding: 9px 0; border-radius: 9px; border: none;
  background: color-mix(in srgb, var(--err) 14%, transparent); color: var(--err); font-size: 13.5px; cursor: pointer;
}
.gp-danger:hover { background: color-mix(in srgb, var(--err) 24%, transparent); }
.gp-select {
  width: 100%; background: var(--card2); border: 1px solid var(--line); border-radius: 10px;
  color: var(--fg); padding: 9px 10px; font-size: 13px; outline: none;
}
.gp-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.gp-clear {
  margin-top: 8px; padding: 9px 0; border-radius: 9px; border: none;
  background: color-mix(in srgb, var(--err) 12%, transparent); color: var(--err);
  font-size: 13px; cursor: pointer;
}
.gp-clear:hover { background: color-mix(in srgb, var(--err) 22%, transparent); }
.gp-clear:disabled { opacity: .5; cursor: not-allowed; }
/* 群二维码弹窗 */
.qr-mask { position: fixed; inset: 0; z-index: 90; background: rgba(0, 0, 0, .5); display: grid; place-items: center; backdrop-filter: blur(3px); }
.qr-box {
  width: min(320px, 90vw); background: var(--card); border: 1px solid var(--line);
  border-radius: 16px; padding: 16px; display: flex; flex-direction: column; gap: 10px; align-items: center;
  box-shadow: 0 18px 50px rgba(0, 0, 0, .5);
}
.qr-head { width: 100%; display: flex; justify-content: space-between; align-items: center; font-size: 14px; }
.qr-img { width: 200px; height: 200px; object-fit: contain; background: #fff; border-radius: 10px; padding: 8px; }
.qr-link {
  font-size: 11px; color: var(--acc); word-break: break-all; text-align: center;
  max-width: 100%; user-select: all; cursor: text; line-height: 1.5;
}
.qr-box.wide { width: min(380px, 92vw); align-items: stretch; }
.inv-list { max-height: 46vh; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
.inv-row {
  display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 8px;
  font-size: 13px; cursor: pointer; color: var(--fg);
}
.inv-row:hover { background: var(--card2); }
.inv-row img { width: 26px; height: 26px; border-radius: 50%; object-fit: cover; background: var(--card2); }
.inv-row input { width: auto; accent-color: var(--acc); }
.inv-tabs { display: flex; gap: 6px; margin-bottom: 6px; }
.inv-tabs .sp-tab {
  padding: 5px 12px 6px; border: none; background: none; color: var(--fg2);
  font-size: 12.5px; cursor: pointer; border-bottom: 2px solid transparent;
}
.inv-tabs .sp-tab.on { color: var(--acc); border-bottom-color: var(--acc); font-weight: 600; }
.mt { margin-top: 10px; }
/* 分享群卡片大页面（与转发消息 ForwardDialog 同款视觉） */
.fd-mask {
  position: fixed; inset: 0; background: rgba(0, 0, 0, .45);
  display: flex; align-items: center; justify-content: center; z-index: 120;
}
.fd {
  width: 420px; max-width: 92vw; max-height: 80vh; display: flex; flex-direction: column;
  background: var(--card); border: 1px solid var(--line); border-radius: 14px; box-shadow: var(--shadow);
  overflow: hidden;
}
.fd-head { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--line); }
.fd-head .grow { flex: 1; }
.fd-picker { padding:12px 16px; }
.fd-foot { display: flex; align-items: center; gap: 10px; padding: 12px 16px; border-top: 1px solid var(--line); }
.fd-foot .grow { flex: 1; }
.fd-foot button { padding: 7px 16px; border-radius: 9px; border: none; background: var(--acc); color: #fff; font-size: 13px; cursor: pointer; }
.fd-foot button:disabled { opacity: .5; cursor: not-allowed; }
.gp-msglimit { display: flex; flex-direction: column; gap: 8px; }
.gp-chips { display: flex; flex-wrap: wrap; gap: 6px; }
/* 成员右键菜单 */
.mm {
  position: fixed; z-index: 90; min-width: 150px; background: var(--card);
  border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow); padding: 5px;
}
.mm-item {
  display: flex; align-items: center; gap: 8px; width: 100%; text-align: left;
  padding: 7px 10px; border: none; border-radius: 7px; background: none;
  color: var(--fg); font-size: 13px; cursor: pointer;
}
.mm-item:hover { background: var(--card2); }
</style>
