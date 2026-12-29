<script setup lang="ts">
import { uiEditable as vUiEditable } from '../ui-system/runtime'
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { callTitle } from '../core/yunhu-calls'
import { mediaPreferencesEvent, readMediaPreferences, routeMediaOutput, type MediaDevicePreferences } from '../core/media-devices'
import Icon from '../console/components/Icon.vue'
import GroupCallInvitePicker from './GroupCallInvitePicker.vue'
import CallClock from './CallClock.vue'
import CommunityAvatar from '../console/components/CommunityAvatar.vue'
import GroupCallStage from './GroupCallStage.vue'
import GroupCallAudio from './GroupCallAudio.vue'
import ScreenShareSettings from './ScreenShareSettings.vue'
import type { GroupCallPeer } from '../core/group-call-room'

const ctx = inject<any>('ctx')
const calls = computed(() => ctx.calls)
const session = computed(() => calls.value?.state.session)
const group = computed(() => session.value?.chatType === 2)
const title = computed(() => {
  if (session.value?.voiceRoom) return '群聊语音房'
  if (!group.value) return session.value ? callTitle(session.value.kind) : ''
  if (session.value?.kind === 'video' || calls.value.state.groupPeers.some(peer => peer.hasVideo)) return '群视频通话'
  return session.value?.kindKnown === false ? '群通话' : '群语音通话'
})
const minimized = ref(false)
const expanded = ref(false)
const settingsOpen = ref(false)
const ttsOpen = ref(false)
const ttsText = ref('')
const ttsVoice = ref(localStorage.getItem('yh.call.tts-voice') || '')
const ttsVoices = shallowRef<[string, string][]>([])
const ttsError = ref('')
let voicesLoaded = false
async function toggleTts() {
  ttsOpen.value = !ttsOpen.value
  if (!ttsOpen.value) return
  settingsOpen.value = devicesOpen.value = false
  if (voicesLoaded) return
  try {
    ttsVoices.value = await calls.value.listCallVoices()
    voicesLoaded = true
    if (!ttsVoices.value.some(([id]) => id === ttsVoice.value)) ttsVoice.value = ''
  } catch { ttsError.value = '无法读取 Windows 语音列表，可尝试使用系统默认语音。' }
}
function setVoice(event: Event) {
  ttsVoice.value = (event.target as HTMLSelectElement).value
  localStorage.setItem('yh.call.tts-voice', ttsVoice.value)
}

const featured = ref('')
const popupTarget = shallowRef<HTMLElement>()
const peers = computed<GroupCallPeer[]>(() => calls.value?.state.groupPeers || [])
let popup: Window | undefined
let popupTimer: ReturnType<typeof setInterval> | undefined
let popupCleanup: (() => void) | undefined
const detached = computed(() => !!popupTarget.value)
const canDetach = computed(() => !!session.value)
const native = !!(window as any).__TAURI__?.core?.invoke

function dock(focus = false) {
  const opened = popup
  popup = undefined
  clearInterval(popupTimer)
  popupCleanup?.()
  popupCleanup = undefined
  popupTarget.value = undefined
  // Reattach the media elements before the detached document is destroyed.
  if (opened && !opened.closed) void nextTick(() => { if (!opened.closed) {
    if (native) void (window as any).__TAURI__.core.invoke('close_call_float').catch(()=>{})
    opened.postMessage('yh-call-close', location.origin)
    opened.close()
    setTimeout(() => { if (!opened.closed) opened.close() }, 250)
  } })
  if (focus) window.focus()
}

function openPopup(position?: { x: number; y: number }) {
  if (popup || !canDetach.value) return
  const url = new URL('/call-window.html', location.href)
  const place = position ? `,left=${Math.round(position.x)},top=${Math.round(position.y)}` : ''
  const opened = window.open(url.href, 'yh-call-float', 'popup,width=560,height=640' + place)
  if (!opened) { ctx.ui.toast('无法打开独立通话窗口，请检查弹窗权限。', 'warn'); return }
  popup = opened
  const start = Date.now()
  popupTimer = setInterval(() => {
    if (opened.closed) { dock(); return }
    if (popupTarget.value) return
    if (Date.now() - start > 5000) {
      dock()
      ctx.ui.toast('独立通话窗口加载超时。', 'warn')
      return
    }
    try {
      if (opened.location.href !== url.href || opened.document.readyState === 'loading' || !opened.document.body) return
      const doc = opened.document
      for (const stylesheet of document.head.querySelectorAll('style, link[rel="stylesheet"]')) {
        doc.head.append(stylesheet.cloneNode(true))
      }
      const syncTheme = () => {
        const original = document.documentElement
        doc.documentElement.className = original.className
        for (const name of original.getAttributeNames().filter(name => name.startsWith('data-') || name === 'style')) {
          doc.documentElement.setAttribute(name, original.getAttribute(name) || '')
        }
        for (const name of doc.documentElement.getAttributeNames()) {
          if ((name.startsWith('data-') || name === 'style') && !original.hasAttribute(name)) doc.documentElement.removeAttribute(name)
        }
      }
      const theme = new MutationObserver(syncTheme)
      theme.observe(document.documentElement, { attributes: true })
      syncTheme()
      const closed = () => { if (popup === opened) dock() }
      opened.addEventListener('pagehide', closed, { once: true })
      opened.addEventListener('focus', playAllRemote)
      popupCleanup = () => { theme.disconnect(); opened.removeEventListener('pagehide', closed); opened.removeEventListener('focus', playAllRemote) }
      expanded.value = false
      minimized.value = false
      popupTarget.value = doc.body
    } catch { /* A newly opened WebView can still be loading its initial page. */ }
  }, 150)
}

function chooseFeature(id: string, enlarge = false) {
  featured.value = id
  if ((enlarge || id) && !detached.value) expanded.value = true
}

function escapePanel() {
  if(devicesOpen.value || settingsOpen.value || ttsOpen.value) {
    devicesOpen.value=settingsOpen.value=ttsOpen.value=false
  } else if (expanded.value) expanded.value = false
  else if (featured.value) featured.value = ''
}

function screenDevices() {
  return panel.value?.ownerDocument.defaultView?.navigator.mediaDevices
}

function toggleSharing() {
  if (calls.value.state.sharing) void calls.value.stopSharing()
  else void calls.value.shareScreen(screenDevices())
}
const panel = ref<HTMLElement>()
const position = shallowRef<{ x: number; y: number }>()
const positionStyle = computed(() => position.value && !expanded.value && !detached.value
  ? { left: '0', top: '0', right: 'auto', bottom: 'auto', translate: `${position.value.x}px ${position.value.y}px` }
  : undefined)
let dragOffset: { id: number; x: number; y: number } | undefined
const playbackBlocked = ref(false)
const remote = ref<HTMLMediaElement>()
const remoteVideo = ref<HTMLVideoElement>()
const groupAudio = ref<any[]>([])
const blockedPeers = ref<string[]>([])
function peerBlocked(id: string, blocked: boolean) { blockedPeers.value = blocked ? [...new Set([...blockedPeers.value,id])] : blockedPeers.value.filter(peer => peer !== id) }
function playAllRemote() { calls.value?.resumeAudio?.(); void playRemote(); for (const audio of groupAudio.value) void audio?.play?.() }
const local = ref<HTMLVideoElement>()
const devicesOpen = ref(false)
const devices = shallowRef<MediaDeviceInfo[]>([])
const deviceError = ref('')
const speaker = ref('')
const outputPending = ref(false)
const canSelectOutput = computed(() => typeof (HTMLMediaElement.prototype as { setSinkId?: unknown }).setSinkId === 'function'
  && (group.value || !!remote.value))
const canSwitch = computed(() => session.value?.phase === 'preview' || session.value?.phase === 'connected')
const showLocal = computed(() => (calls.value?.state.camera || calls.value?.state.sharing)
  && calls.value?.state.local?.getVideoTracks().some(track => track.readyState === 'live'))
const started=ref(0)
const swap=ref(false)
const remotePicture = computed(() => {
  const state = calls.value?.state
  if (!state?.remoteRevision) return false
  return state.remote?.getVideoTracks().some(t => t.readyState === 'live')
})
const avatar=computed(()=>ctx.chat?.state.conversations?.find(c=>c.id===session.value?.chatId && c.type===session.value?.chatType)?.avatar)
const shared=computed(()=>calls.value?.state.sharing || peers.value.some(p=>p.sharing))
const signal=computed(()=>({normal:4,limited:3,low:2,emergency:1,'audio-only':1}[calls.value?.state.network] || 0))
watch([()=>session.value?.room,()=>session.value?.phase],([room,phase],old)=>{
  if(room!==old?.[0]) started.value=0
  if(phase==='connected' && !started.value)started.value=Date.now()
},{immediate:true})
watch([remotePicture,showLocal,()=>session.value?.room],()=>{swap.value=false})
function toggleSize(){
  if(!detached.value && !minimized.value) expanded.value=!expanded.value
}
function onShortcut(event:KeyboardEvent){
  if(event.isComposing || event.repeat || (event.target as Element)?.closest('input,textarea,select,[contenteditable]'))return
  if(event.altKey && event.code==='KeyM' && calls.value?.state.local && !calls.value.state.audioPending){
    event.preventDefault(); calls.value.toggle('audio')
  }
}
watch([devicesOpen,settingsOpen,ttsOpen],async flags=>{
  if(!flags.some(Boolean))return
  await nextTick()
  const root=panel.value
  if(root && root.scrollHeight>root.clientHeight)root.scrollTop=root.scrollHeight
})
const status = {
  selecting: '选择要邀请的群成员', incoming: '邀请你通话', preparing: '正在准备设备', preview: '确认画面后发起呼叫',
  dialing: '正在向云湖发起呼叫', ringing: '等待对方接听', connecting: '正在建立媒体连接', connected: '通话中',
}
watch(() => session.value?.room, room => {
  dock()
  featured.value = ''
  ttsOpen.value = false
  ttsText.value = ''
  minimized.value = expanded.value = playbackBlocked.value = devicesOpen.value = settingsOpen.value = outputPending.value = false
  position.value = dragOffset = undefined
  devices.value = []
  deviceError.value = ''
  speaker.value = readMediaPreferences().speaker
  blockedPeers.value = []
  if (room && native && localStorage.getItem('yh.call.detached') !== '0') void nextTick(() => { if (session.value?.room === room) openPopup() })
})
watch([featured, peers], ([id, members]) => {
  if (id && id !== '__local__' && !members.some(peer => peer.id === id && peer.hasVideo)) {
    featured.value = ''
    return
  }
})
watch(featured, id => calls.value?.featureParticipant?.(id === '__local__' ? '' : id))
function movePanel(x: number, y: number) {
  const element = panel.value
  if (!element || expanded.value || detached.value) return
  const next = {
    x: Math.max(0, Math.min(x, innerWidth - element.offsetWidth)),
    y: Math.max(0, Math.min(y, innerHeight - element.offsetHeight)),
  }
  if (position.value?.x !== next.x || position.value?.y !== next.y) position.value = next
}
function clampPanel() {
  if (position.value) movePanel(position.value.x, position.value.y)
}
watch([panel, expanded, detached], ([element, full, separate], _, cleanup) => {
  if (!element || full || separate) return
  const observer = new ResizeObserver(clampPanel)
  observer.observe(element)
  window.addEventListener('resize', clampPanel)
  cleanup(() => { observer.disconnect(); window.removeEventListener('resize', clampPanel) })
}, { flush: 'post' })
function beginDrag(event: PointerEvent) {
  if (!panel.value || expanded.value || detached.value || dragOffset || event.button !== 0 || (event.target as Element).closest('button')) return
  const rect = panel.value.getBoundingClientRect()
  const header = event.currentTarget as HTMLElement
  header.setPointerCapture(event.pointerId)
  dragOffset = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top }
}
function drag(event: PointerEvent) {
  if (dragOffset?.id === event.pointerId) movePanel(event.clientX - dragOffset.x, event.clientY - dragOffset.y)
}
function finishDrag(event: PointerEvent) {
  if (dragOffset?.id !== event.pointerId) return
  dragOffset = undefined
  const outside = event.clientX < 0 || event.clientX > innerWidth || event.clientY < 0 || event.clientY > innerHeight
  if (native && event.type === 'pointerup' && outside) openPopup({ x: event.screenX - 80, y: event.screenY - 40 })
}
function openMediaSettings() {
  if (popup) dock(true)
  expanded.value = false
  minimized.value = true
  ctx.console.goto('/account', 'media')
}
function options(kind: MediaDeviceKind) {
  return devices.value.filter(device => device.kind === kind && device.deviceId && device.deviceId !== 'default')
}
let deviceRequest = 0
async function refreshDevices() {
  const request = ++deviceRequest
  if (!devicesOpen.value || !navigator.mediaDevices?.enumerateDevices) return
  try {
    const list = await navigator.mediaDevices.enumerateDevices()
    if (request === deviceRequest) { devices.value = list; deviceError.value = '' }
  } catch {
    if (request === deviceRequest) deviceError.value = '无法读取设备列表，可继续使用系统默认设备。'
  }
}
watch(devicesOpen, (open, _, cleanup) => {
  if (!open) return
  void refreshDevices()
  navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices)
  cleanup(() => { deviceRequest++; navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices) })
})
function syncSpeaker(event: Event) {
  const id = (event as CustomEvent<MediaDevicePreferences>).detail?.speaker
  if (typeof id !== 'string' || speaker.value === id) return
  if (remote.value && session.value?.phase === 'connected') void switchSpeaker(id)
  else speaker.value = id
}
onMounted(() => { window.addEventListener(mediaPreferencesEvent, syncSpeaker); window.addEventListener('focus', playAllRemote) })
onBeforeUnmount(() => { window.removeEventListener('focus', playAllRemote); dock(); deviceRequest++; window.removeEventListener(mediaPreferencesEvent, syncSpeaker) })
async function switchSpeaker(id: string) {
  if (group.value) { speaker.value = id; return }
  const element = remote.value, room = session.value?.room
  if (!element || !room || outputPending.value) return
  outputPending.value = true
  try {
    const selected = await routeMediaOutput(element, id)
    if (session.value?.room !== room) return
    speaker.value = selected ? id : ''
    if (!selected) ctx.ui.toast('所选扬声器暂不可用，已使用系统默认输出。', 'warn')
  } catch (error) {
    if (session.value?.room === room) ctx.ui.toast(error?.message || '无法切换通话输出设备。', 'warn')
  } finally {
    if (session.value?.room === room) outputPending.value = false
  }
}
async function switchInput(kind: 'audio' | 'video', event: Event) {
  const select = event.target as HTMLSelectElement, room = session.value?.room
  if (kind === 'video') await calls.value.selectVideoSource(select.value, screenDevices())
  else await calls.value.switchDevice('audio', select.value)
  if (session.value?.room === room) select.value = kind === 'audio' ? calls.value.state.microphoneId
    : calls.value.state.sharing ? 'screen' : calls.value.state.cameraId
}
async function playRemote() {
  const element = remote.value, stream = element?.srcObject
  if (!element || !stream) return
  let blocked = false
  try { await element.play() } catch { blocked = true }
  if (remote.value === element && element.srcObject === stream) playbackBlocked.value = blocked
}
watch([remote, () => calls.value?.state.remote], ([element, stream], _, cleanup) => {
  if (!element || !stream) return
  const audio = stream
  element.srcObject = audio
  cleanup(() => { if (element.srcObject === audio) element.srcObject = null })
  void routeMediaOutput(element, speaker.value).catch(() => {})
  void playRemote()
}, { flush: 'post' })
// A late track can reactivate a stream after its last live track ended.
watch(() => calls.value?.state.remoteRevision, () => {
  if (remote.value?.paused && calls.value?.state.remote?.getAudioTracks().length) void playRemote()
  if (remoteVideo.value?.paused && remotePicture.value) void remoteVideo.value.play().catch(() => {})
}, { flush: 'post' })
watch([remoteVideo, () => calls.value?.state.remote], ([element,stream], _, cleanup) => {
  if (!element || !stream) return
  const video = stream; element.srcObject = video
  void element.play().catch(() => {})
  cleanup(() => { if (element.srcObject === video) element.srcObject = null })
}, { flush: 'post' })
watch([local, () => calls.value?.state.local], ([element, stream], _, cleanup) => {
  if (!element || !stream) return
  element.srcObject = stream
  cleanup(() => { if (element.srcObject === stream) element.srcObject = null })
}, { flush: 'post' })
</script>

<template>
  <div v-if="session" class="call-audio-host" data-call-audio>
    <audio v-if="!group" :key="session.room" ref="remote" autoplay />
    <GroupCallAudio v-for="peer in peers" :key="session.room + ':' + peer.id" ref="groupAudio" :stream="peer.stream" :speaker="speaker" @blocked="peerBlocked(peer.id,$event)" />
  </div>
  <Teleport :to="popupTarget || 'body'">
    <Transition name="call-enter">
      <section v-if="session" ref="panel" v-ui-editable="{ id: 'call-panel', label: '通话面板' }" class="call-panel" :class="{ minimized, expanded, detached, selecting: session.phase === 'selecting' }" :style="positionStyle" :aria-label="group ? '群通话' : '私聊通话'" @pointerdown.capture="playAllRemote" @keydown.capture="playAllRemote" @keydown="onShortcut" @keydown.esc="escapePanel">
        <header class="call-header" @pointerdown="beginDrag" @pointermove="drag" @pointerup="finishDrag" @pointercancel="finishDrag" @lostpointercapture="finishDrag">
          <span class="call-icon"><Icon :name="session.kind === 'voice' ? 'callVoice' : 'callVideo'" :size="20" aria-hidden="true" /></span>
          <div class="call-summary">
            <strong>{{ session.name }}</strong>
            <span role="status">{{ title }} · {{ status[session.phase] }}</span>
          </div>
          <div v-if="started" class="connection-pill" :class="{ weak:signal<3 }">
            <span class="signal" :title="signal===4?'网络良好':'正在适应网络'"><i v-for="n in 4" :key="n" :class="{lit:n<=signal}"/></span>
            <CallClock :since="started"/>
          </div>
          <button v-if="!detached && !minimized && (session.kind === 'video' || group) && calls.state.local" type="button" class="ghost small"
            :aria-label="expanded ? '退出软件内全屏' : '软件内全屏'" @click="expanded = !expanded">
            <Icon :name="expanded ? 'collapse' : 'expand'" :size="17" aria-hidden="true" />
          </button>
          <button v-if="canDetach" type="button" class="ghost small" :aria-label="detached ? '返回主窗口' : '移到独立窗口'"
            :title="detached ? '返回主窗口' : '移到独立窗口'" @click="detached ? dock(true) : openPopup()">
            <Icon :name="detached ? 'collapse' : 'popOut'" :size="17" aria-hidden="true" />
          </button>
          <button v-if="canDetach && !detached" type="button" class="ghost small" :aria-label="minimized ? '展开通话' : '最小化通话'" @click="expanded = false; minimized = !minimized">
            <Icon :name="minimized ? 'expand' : 'minus'" :size="17" aria-hidden="true" />
          </button>
        </header>
        <div v-if="!minimized && session.phase!=='selecting' && ((!group && session.kind==='voice') || !calls.state.local)" class="voice-stage" :class="{ringing:!started}">
          <div class="portrait"><CommunityAvatar :name="session.name" :src="avatar"/></div>
          <strong>{{session.name}}</strong>
          <small>{{started && !calls.state.microphone ? '麦克风已关闭' : status[session.phase]}}</small>
        </div>
        <GroupCallInvitePicker v-if="session.phase === 'selecting'" :key="session.room" :group-id="session.chatId" :video="session.kind === 'video'" @invite="calls.inviteGroup" />
        <GroupCallStage v-if="group && calls.state.local" v-show="!minimized" :key="'stage-' + detached"
          :peers="peers" :room="session.room" :phase="session.phase" :local="calls.state.local" :featured="featured"
          :camera="calls.state.camera" :microphone="calls.state.microphone" :sharing="calls.state.sharing" :wide="expanded || detached"
          @feature="chooseFeature" @fullscreen="chooseFeature($event, true)" />
        <div v-else-if="!group && session.kind === 'video'" v-show="!minimized && calls.state.local" :key="'video-' + detached" class="call-video" @dblclick.self="toggleSize">
          <video ref="remoteVideo" :class="{inset:swap && showLocal}" v-show="remotePicture" @dblclick="toggleSize" autoplay playsinline muted aria-label="对方画面" />
          <video ref="local" :class="{ inset: remotePicture && !swap }" @dblclick="toggleSize" v-show="showLocal" autoplay playsinline muted :aria-label="calls.state.sharing ? '本机共享画面' : '本机画面'" />
          <button v-if="remotePicture && showLocal" type="button" class="swap-view" title="交换主副画面" aria-label="交换主副画面" @click="swap=!swap"><Icon name="expand" :size="16"/></button>
          <span v-if="calls.state.sharing" class="share-badge"><Icon name="screen" :size="15"/>正在共享{{calls.state.screenAudio?'画面和声音':'屏幕'}}</span>
          <p v-if="!showLocal && !remotePicture">本机摄像头已暂停或不可用</p>
        </div>
        <Transition name="call-enter">
          <p v-if="session.phase === 'connected' && calls.state.network !== 'normal'" class="call-network-status" role="status">
            {{ shared ? '网络较弱，已降低共享帧率，优先传输声音' : calls.state.network === 'audio-only' ? '网络过弱，部分画面已暂停，优先传输声音' : '网络不稳，正在降低画质以保持通话' }}
          </p>
        </Transition>
        <div class="call-actions">
          <button v-if="playbackBlocked || blockedPeers.length" type="button" class="ghost" @click="playAllRemote">播放通话声音</button>
          <button v-if="session.phase === 'incoming'" type="button" class="call-accept" @click="calls.accept()"><Icon name="callVoice" :size="19"/>接听</button>
          <button v-if="session.phase === 'preview'" type="button" class="call-accept" :disabled="calls.state.audioPending || calls.state.videoPending" @click="calls.confirm()"><Icon name="callVideo" :size="19"/>发起视频通话</button>
          <button v-if="calls.state.local" type="button" class="ghost mic-switch" title="切换麦克风 (Alt+M)" :disabled="calls.state.audioPending" :aria-pressed="!calls.state.microphone" @click="calls.toggle('audio')">
            <Icon name="mic" :size="16" aria-hidden="true" /> {{ !calls.state.local.getAudioTracks().length ? '打开麦克风' : calls.state.microphone ? '静音' : '取消静音' }}
          </button>
          <button v-if="!minimized && calls.state.local && (session.kind === 'video' || (group && canSwitch)) && !calls.state.sharing" type="button" class="ghost"
            :disabled="calls.state.videoPending" :aria-pressed="!calls.state.camera"
            @click="calls.state.local.getVideoTracks().some(track => track.readyState === 'live') ? calls.toggle('video') : calls.selectVideoSource(calls.state.cameraId)">
            <Icon name="video" :size="16" aria-hidden="true" />
            {{ !calls.state.local.getVideoTracks().some(track => track.readyState === 'live') ? '打开摄像头' : calls.state.camera ? '暂停画面' : '恢复画面' }}
          </button>
          <button v-if="!minimized && (session.kind === 'video' || group) && calls.canShare && (canSwitch || calls.state.sharing)" type="button" class="ghost"
            :aria-pressed="calls.state.sharing" :disabled="calls.state.videoPending" @click="toggleSharing">
            <Icon name="screen" :size="16" aria-hidden="true" /> {{ calls.state.sharing ? (calls.state.screenAudio ? '停止共享画面和声音' : '停止共享') : '共享屏幕' }}
          </button>
          <button type="button" class="call-end" @click="calls.end()"><Icon name="callVoice" :size="18" />{{ session.phase === 'incoming' ? '拒绝' : ['connecting', 'connected'].includes(session.phase) ? '挂断' : '取消' }}</button>
        </div>
        <div v-if="!minimized && canSwitch" class="call-tools">
          <button v-if="!minimized && canSwitch && calls.canShare" type="button" class="ghost" :disabled="calls.state.screenAudioPending" :aria-pressed="calls.state.screenAudio" @click="calls.setSystemAudio(!calls.state.screenAudio, screenDevices())"><Icon name="speaker" :size="16" />{{ calls.state.screenAudioPending ? '正在连接电脑音频…' : calls.state.screenAudio ? '停止共享电脑音频' : '共享电脑音频' }}</button>
          <p v-if="calls.state.audioError" class="call-audio-error" role="status">{{ calls.state.audioError }}</p>
          <button v-if="!minimized && canSwitch" type="button" class="ghost" :aria-expanded="devicesOpen" @click="devicesOpen = !devicesOpen; if (devicesOpen) settingsOpen = ttsOpen = false">
            <Icon name="settings" :size="16" aria-hidden="true" /> 通话设备
          </button>
          <button v-if="!minimized && canSwitch && calls.canShare && (group || session.kind === 'video')" type="button" class="ghost"
            :aria-expanded="settingsOpen" @click="settingsOpen = !settingsOpen; if (settingsOpen) devicesOpen = ttsOpen = false">
            <Icon name="sliders" :size="16" aria-hidden="true" /> 共享设置
          </button>
          <button v-if="!minimized && canSwitch && ctx.console?.goto" type="button" class="ghost" @click="openMediaSettings">
            <Icon name="settings" :size="16" aria-hidden="true" /> 音视频设置
          </button>
          <button v-if="!minimized && session.phase === 'connected' && calls.hasTts" type="button"
            class="ghost" :aria-expanded="ttsOpen" @click="toggleTts"><Icon name="mic" :size="16" aria-hidden="true" /> TTS 播报</button>

        </div>
        <Transition name="call-enter">
          <form v-if="ttsOpen && !minimized && session.phase === 'connected'" class="call-tts"
            @submit.prevent="calls.speak(ttsText, ttsVoice)">
            <label>Windows 语音引擎<select :value="ttsVoice" @change="setVoice">
              <option value="">系统默认语音</option>
              <option v-for="[id, label] in ttsVoices" :key="id" :value="id">{{ label }}</option>
            </select></label>
            <label>播报文字<textarea v-model="ttsText" maxlength="300" rows="2" placeholder="输入要播给通话成员的文字" /></label>
            <p v-if="ttsError" role="status">{{ ttsError }}</p>
            <button v-if="calls.state.ttsSpeaking" type="button" @click="calls.stopSpeech()">停止播报</button>
            <button v-else type="submit" :disabled="!ttsText.trim() || calls.state.audioPending">发送到通话</button>
          </form>
        </Transition>
        <Transition name="call-enter">
          <ScreenShareSettings v-if="settingsOpen && !minimized && canSwitch" />
        </Transition>
        <Transition name="call-enter">
          <div v-if="devicesOpen && !minimized && canSwitch" class="call-devices">
            <label>麦克风<select :value="calls.state.microphoneId" :disabled="calls.state.audioPending" @change="switchInput('audio', $event)">
              <option value="">系统默认</option>
              <option v-for="(device, index) in options('audioinput')" :key="device.deviceId" :value="device.deviceId">{{ device.label || '麦克风 ' + (index + 1) }}</option>
            </select></label>
            <label v-if="session.kind === 'video' || group">视频来源<select :value="calls.state.sharing ? 'screen' : calls.state.cameraId" :disabled="calls.state.videoPending" @change="switchInput('video', $event)">
              <option value="">默认摄像头</option>
              <option v-for="(device, index) in options('videoinput')" :key="device.deviceId" :value="device.deviceId">{{ device.label || '摄像头 ' + (index + 1) }}</option>
              <option v-if="calls.canShare" value="screen">屏幕（作为摄像头）</option>
            </select></label>
            <label v-if="canSelectOutput">扬声器<select :value="speaker" :disabled="outputPending" @change="switchSpeaker(($event.target as HTMLSelectElement).value)">
              <option value="">系统默认</option>
              <option v-for="(device, index) in options('audiooutput')" :key="device.deviceId" :value="device.deviceId">{{ device.label || '扬声器 ' + (index + 1) }}</option>
            </select></label>
            <p v-if="deviceError" role="status">{{ deviceError }}</p>
          </div>
        </Transition>
      </section>
    </Transition>
  </Teleport>
</template>

<style scoped>
.call-audio-host{position:fixed;right:12px;bottom:40px;z-index:120;display:flex;gap:8px}.call-audio-host audio{display:none}.call-network-status{margin:0;font-size:12px;color:var(--fg2)}
.call-audio-error{width:100%;font-size:12px;color:var(--fg2);margin:0}

.call-tts { display:grid; gap:8px; padding:10px; border:1px solid var(--line); border-radius:12px; }
.call-tts label { display:grid; gap:4px; font-size:12px; }
.call-tts textarea { width:100%; resize:vertical; }
.call-tts button { justify-self:end; }
.call-tts p { margin:0; color:var(--fg2); font-size:12px; }
.call-panel { position:fixed; z-index:80; right:18px; bottom:18px; width:min(536px,calc(100vw - 36px)); max-height:calc(100dvh - 36px); overflow:auto; display:grid; gap:12px; padding:14px; container-type:inline-size; border:1px solid var(--line); border-radius:16px; color:var(--fg); background:var(--card); box-shadow:var(--shadow); }
.call-panel:not(.expanded,.detached) { grid-auto-rows:max-content; align-content:start; }
.call-panel.expanded { inset:12px; width:auto; max-height:calc(100dvh - 24px); grid-template-rows:auto minmax(110px,1fr);grid-auto-rows:max-content; }
.call-panel.detached { inset:0; width:100%; height:100%; max-height:none; border:0; border-radius:0; box-shadow:none; grid-template-rows:auto minmax(110px,1fr);grid-auto-rows:max-content; }
.call-panel:is(.expanded,.detached).selecting { grid-template-rows:auto minmax(0,1fr) auto; --call-invite-list-height:none; }
.call-panel:is(.expanded,.detached) .call-video { max-height:none; height:100%; aspect-ratio:auto; }
.call-panel.minimized { width:min(314px,calc(100vw - 36px)); }
.call-header,.call-actions { display:flex; gap:8px; align-items:center; }
.call-panel:not(.expanded,.detached) .call-header { cursor:grab; touch-action:none; user-select:none; }
.call-panel:not(.expanded,.detached) .call-header:active { cursor:grabbing; }
.call-icon { display:grid; place-items:center; width:36px; height:36px; flex:0 0 36px; border-radius:10px; background:var(--acc-soft); color:var(--fg); }
.call-summary { min-width:0; display:grid; gap:2px; flex:1; }
.call-summary strong,.call-summary span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.call-summary span { color:var(--fg2); font-size:12px; }
.call-actions { position:relative; z-index:1; flex-wrap:wrap; align-content:center; }
.call-actions button { display:inline-flex; align-items:center; gap:5px; font-size:12px; }
.call-devices { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,110px),1fr)); gap:8px; border-top:1px solid var(--line); padding-top:8px; font-size:12px; }
.call-devices label { display:grid; gap:4px; min-width:0; }
.call-devices select { width:100%; min-width:0; }
.call-devices p { grid-column:1/-1; margin:0; color:var(--fg2); }
.call-actions .call-end { margin-left:auto; background:#ad2636; color:#fff; }
.call-actions .call-end:hover { background:#922230; }
.call-video { position:relative; width:100%; aspect-ratio:16/9; max-height:38dvh; overflow:hidden; border-radius:10px; background:var(--card2); }
.call-video video { position:absolute; inset:0; width:100%; height:100%; object-fit:contain; }
.call-video video.inset { inset:auto 8px 8px auto; width:30%; height:33%; background:var(--card); border-radius:6px; }
.call-video p { margin:0; display:grid; place-items:center; height:100%; color:var(--fg2); }
.call-enter-enter-active,.call-enter-leave-active { transition:opacity 160ms ease-out, transform 210ms cubic-bezier(.2,.8,.2,1); }
.call-enter-enter-from,.call-enter-leave-to { opacity:0; transform:translateY(9px) scale(.98); }
@media (prefers-reduced-motion:reduce) {
  .call-enter-enter-active,.call-enter-leave-active { transition:none; }
}
.call-panel {box-sizing:border-box;gap:10px;padding:12px;overscroll-behavior:contain;box-shadow:0 16px 52px #050d1f36,0 2px 10px #050d1f14;border-radius:21px}
.call-panel .call-header {padding:4px;border-radius:14px;gap:6px}
.call-header button {width:32px;height:32px;padding:0;display:grid;place-items:center;border-radius:50%;flex:none}
.call-icon {border-radius:50%;color:var(--link,var(--acc))}
.call-summary strong {font-size:14px}
.connection-pill,.share-badge {display:flex;align-items:center;gap:7px;font-size:11px;padding:5px 9px;border-radius:18px;background:var(--card2)}
.signal {display:flex;gap:2px;height:13px;align-items:flex-end;color:#22b888}
.signal i {width:3px;background:currentColor;border-radius:3px;opacity:.25;transition:opacity .18s}
.signal i:nth-child(1){height:25%}.signal i:nth-child(2){height:50%}.signal i:nth-child(3){height:75%}.signal i:nth-child(4){height:100%}
.signal .lit {opacity:1}.weak .signal{color:#e69539}
.voice-stage {display:grid;place-items:center;align-content:center;gap:6px;min-height:clamp(155px,30vh,250px);border-radius:16px;overflow:hidden;background:radial-gradient(ellipse at 50% 25%,var(--acc-soft),transparent 75%),var(--card2)}
.voice-stage strong {font-size:19px;max-width:90%;text-overflow:ellipsis;white-space:nowrap;overflow:hidden}
.voice-stage small {font-size:12px;color:var(--fg2)}
.portrait {position:relative;margin:12px 0 9px}
.portrait :deep(.community-avatar){height:78px;width:78px;font-size:32px;border-radius:50%;background:var(--acc);color:var(--on-acc,#fff)}
.portrait:before,.portrait:after {content:"";position:absolute;inset:-5px;border:1px solid var(--acc);border-radius:50%;opacity:.24}
.ringing .portrait:before,.ringing .portrait:after {animation:call-ring 2s ease-out infinite}
.ringing .portrait:after{animation-delay:-1s}
@keyframes call-ring{from{opacity:.45;transform:scale(.96)}to{opacity:0;transform:scale(1.55)}}
.call-video {background:#090e17;border-radius:15px;isolation:isolate}
.call-video video {transition:opacity .16s ease-out}
.call-video video.inset{z-index:1;transition:opacity .16s;animation:call-inset .2s ease-out;box-shadow:0 3px 14px #0006;outline:1px solid #ffffff38;border-radius:11px}
@keyframes call-inset{from{opacity:.4;transform:translateY(5px) scale(.92)}}
.call-video .swap-view {position:absolute;z-index:2;right:8px;bottom:8px;width:30%;height:33%;padding:6px;display:flex;justify-content:flex-end;align-items:flex-end;background:transparent;color:white;border:none;border-radius:11px}
.swap-view svg{background:#0a1227aa;border-radius:6px;padding:4px;box-sizing:content-box}
.call-video .swap-view:hover {background:#09182d30}
.share-badge {position:absolute;top:10px;left:10px;background:#0b302bda;color:#b5ffe0}
.call-panel .call-actions {display:flex;justify-content:center;padding:7px;gap:7px;border-radius:17px;background:var(--card2)}
.call-panel .call-actions button {flex:1 1 72px;min-height:52px;max-width:176px;flex-direction:column;justify-content:center;gap:5px;border-radius:13px;border:0;background:var(--card);color:var(--fg);padding:7px 6px;font-size:12px;line-height:1.3}
.call-panel .call-actions button svg {width:19px;height:19px;flex:none}
.call-panel .call-actions .call-end{background:#d33148!important;color:white!important;margin:0}
.call-end svg {transform:rotate(135deg)}
.call-panel .call-actions .call-accept{background:#098361!important;color:white!important}
.call-panel .call-actions [aria-pressed=true]{background:var(--acc-soft);color:var(--link,var(--acc))}
.call-panel .call-actions .mic-switch[aria-pressed=true]{background:#e754671c;color:var(--fg)}
.mic-switch[aria-pressed=true] svg {color:#e75467}
.call-tools{display:flex;justify-content:center;gap:3px;flex-wrap:wrap}
.call-tools button{display:inline-flex;align-items:center;justify-content:center;gap:4px;padding:7px;border-radius:9px;font-size:12px;color:var(--fg2);border:0}
.call-tools button:is([aria-expanded=true],[aria-pressed=true]),.call-tools button:hover{color:var(--fg);background:var(--acc-soft)}
.call-panel :is(.call-tools,.call-actions,.call-header) button{transition:transform .14s ease,background-color .18s,color .18s,filter .16s}
.call-panel :is(.call-tools,.call-actions,.call-header) button:hover:not(:disabled){filter:brightness(1.1);transform:translateY(-1px)}
.call-panel :is(.call-tools,.call-actions,.call-header) button:active:not(:disabled){transform:scale(.95)}
.call-panel button:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.call-panel.minimized .call-actions button{flex-direction:row;min-height:32px}
.call-panel.minimized .call-icon,.call-panel.minimized .call-network-status {display:none}
.call-panel .call-network-status{padding:7px 12px;background:#ecac3321;border-radius:10px;color:var(--fg);text-align:center}
.call-panel .call-devices,.call-panel .call-tts,.call-panel :deep(.share-settings){background:var(--card2);border:0;border-radius:13px;padding:12px}
@container(max-width:355px){
  .call-header .call-icon,.connection-pill .signal{display:none}
  .call-header button{width:27px}
  .call-panel .call-actions button{flex-basis:58px;font-size:11px}
  .call-panel .call-actions{gap:4px;padding:5px}
  .call-tools button{font-size:11px;padding:6px}
}
@media(prefers-reduced-motion:reduce){.call-panel *, .portrait:before,.portrait:after {animation:none!important;transition:none!important}}
</style>
