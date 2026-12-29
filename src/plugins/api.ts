import { mediaField, uploadReceipt } from '../core/message-media'
/**
 * api 服务插件
 * 提供 ctx.api：云湖 v1 接口封装（protobuf / JSON 混合）
 * 文档：https://github.com/yh-Tpdev/yhchatAPI  ·  https://yh-api.yyyyt.top
 */
import type { Context } from '../core/context'
import * as pb from '../core/pb'
import { resUrl } from '../core/res'
import { callOfferRequest, groupCallRequest, type CallEnd, type CallKind, type GroupVoiceRoom } from '../core/yunhu-calls'
import { imageSignature, normalizeImageUpload, messageImageKey } from '../core/upload-image'
import type { CaptchaAnswer, PhoneAuthMode } from '../core/phone-auth'
import { LOGIN_PLATFORM } from '../core/login-platform'
import { instructionId as encodeInstructionId, normalizeInstruction, type Instruction } from '../core/instructions'

export interface BoardFollower {
  id: string
  name: string
  avatar: string
  level: number
}

export interface FriendRequest {
  id: number
  inviterId: string
  receiverId: string
  targetId: string
  targetType: number
  name: string
  avatar: string
  groupName: string
  botName: string
  result: number
  time: number
  timeText: string
  message: string
}

export function friendRequestKind(request: FriendRequest) {
  if (request.targetType === 1) return '好友申请'
  if (request.targetType === 2) return '入群申请'
  if (request.targetType === 3) return '机器人申请'
  if (request.groupName) return '入群申请'
  if (request.botName) return '机器人申请'
  return '好友申请'
}

const DEFAULT_BASE = 'https://chat-go.jwzhd.com'
const PUBLIC_GROUP_BASE = 'https://chat-web-go.jwzhd.com'

function resolveBase() {
  if (typeof window === 'undefined') return DEFAULT_BASE
  return new URLSearchParams(location.search).get('base') || window.YUNHU_BASE || '/api'
}

/* MsgContent 字段编号（见 full.proto#MsgContent） */
const CONTENT_FIELD = {
  text: 1, buttons: 2, image_url: 3, file_name: 4, file_url: 5, mentioned_id: 6,
  form: 7, quote_msg_text: 8, image: 9, post_id: 10, post_title: 11, post_content: 12,
  post_content_type: 13, expression_id: 15, quote_image_url: 16, quote_image_name: 17,
  file_size: 18, video_url: 19, video_time: 20, audio_url: 21, audio_time: 22,
  quote_video_url: 23, quote_video_time: 24, sticker_item_id: 25, sticker_pack_id: 26,
  room_name: 29, call_status_text: 32, width: 33, height: 34, tip: 37,
}
const NUMERIC = new Set(['mentioned_id', 'file_size', 'video_time', 'audio_time', 'quote_video_time',
  'sticker_item_id', 'sticker_pack_id', 'width', 'height', 'post_content_type'])

function encodeContent(obj = {}) {
  const parts = []
  for (const [k, v] of Object.entries(obj)) {
    const f = CONTENT_FIELD[k]
    if (!f || v === undefined || v === null || v === '') continue
    if (Array.isArray(v)) { for (const it of v) parts.push(pb.fStr(f, String(it))) }
    else if (NUMERIC.has(k)) parts.push(pb.fNum(f, Number(v)))
    else parts.push(pb.fStr(f, String(v)))
  }
  return pb.build(parts)
}

function decodeContent(bytes) {
  const c = bytes && bytes.length ? pb.decode(bytes) : {}
  const s = f => pb.str(c, f)
  const n = f => pb.num(c, f)
  return {
    text: s(1), buttons: s(2), image_url: s(3), file_name: s(4), file_url: s(5),
    mentioned_id: pb.list(c, 6).map(b => new TextDecoder().decode(b)),
    form: s(7), quote_msg_text: s(8), image: s(9), sticker_url: s(9),
    post_id: s(10), post_title: s(11), post_content: s(12), post_content_type: n(13),
    expression_id: s(15), quote_image_url: s(16), file_size: n(18),
    video_url: s(19), video_time: n(20), audio_url: s(21), audio_time: n(22),
    sticker_item_id: n(25), sticker_pack_id: n(26),
    call_invitees: pb.list(c, 28).map(b => new TextDecoder().decode(b)),
    room_name: s(29), call_status_text: s(32), width: n(33), height: n(34), tip: s(37),
    _raw: c,
  }
}

export const apiPlugin = {
  name: 'api',
  provide: ['api'],

  apply(ctx: Context, config: any = {}) {
    const base = (config.base || resolveBase()).replace(/\/$/, '')
    let token = ''
    let routes = null

    interface RequestOptions { method?: string; body?: any; timeout?: number; authToken?: string; deviceId?: string; accept?: string; signal?: AbortSignal; origin?: string }
    // 默认超时 60s（原 20s 在高负载机器+慢上游时批量上传表情会误 abort，
    // 用户实测连发多张收藏报「signal is aborted without reason」）
    async function request(path: string, { method = 'POST', body, timeout = 60000, authToken = token, deviceId, accept, signal, origin = base }: RequestOptions = {}) {
      const headers: Record<string, string> = {}
      if (authToken) headers.token = authToken
      if (deviceId) headers['Device-Id'] = deviceId
      if (accept) headers.Accept = accept
      // 前端再保险一层：接口请求禁用缓存
      const init: RequestInit = { method, headers, cache: 'no-store' }
      if (origin !== base) { init.credentials = 'omit'; init.redirect = 'error' }
      if (body instanceof Uint8Array) {
        headers['Content-Type'] = 'application/x-protobuf'
        init.body = body as any
      } else if (body !== undefined) {
        headers['Content-Type'] = 'application/json'
        init.body = JSON.stringify(body)
      }
      const ctrl = new AbortController()
      let timer: ReturnType<typeof setTimeout>
      let cancel: () => void
      const interrupted = new Promise<never>((_, reject) => {
        cancel = () => { ctrl.abort(); reject(new DOMException('请求已取消', 'AbortError')) }
        timer = setTimeout(() => {
          ctrl.abort()
          reject(new DOMException('请求超时', 'TimeoutError'))
        }, timeout)
        signal?.addEventListener('abort', cancel, { once: true })
      })
      init.signal = ctrl.signal
      try {
        if (signal?.aborted) cancel()
        return await Promise.race([interrupted, (async () => {
          if (ctrl.signal.aborted) throw new DOMException('请求已取消', 'AbortError')
          const res = await fetch(origin + path, init)
          const buf = new Uint8Array(await res.arrayBuffer())
          const text = new TextDecoder().decode(buf).trimStart()
          const isJson = /json/i.test(res.headers.get('content-type') || '') || text.startsWith('{')
          let json
          if (isJson) {
            try { json = JSON.parse(text) }
            catch (error) { if (res.ok) throw error }
          }
          if (!res.ok) throw Object.assign(new Error(json?.msg || json?.message || `请求失败（HTTP ${res.status}）`), { status: res.status })
          if (json) return { json, http: res.status }
          if (text.startsWith('<')) throw new Error('服务器未返回有效的 API 数据')
          return { pb: pb.decode(buf), raw: buf, http: res.status }
        })()])
      } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel) }
    }

    function assertOk(r) {
      if (r.json) {
        if (r.json.code !== 1) throw new Error(r.json.msg || r.json.message || `请求失败(${r.json.code})`)
        return r.json
      }
      // protobuf：Status.code = 字段2
      const st = pb.msg(r.pb, 1)
      const code = pb.num(st, 2)
      if (code && code !== 1) throw new Error(pb.str(st, 3) || `请求失败(${code})`)
      return r
    }

    const api = {
      base,
      get token() { return token },
      setToken(t) { token = t || '' },
      request,

      async login(email, password, deviceId, platform = LOGIN_PLATFORM) {
        const r = await request('/v1/user/email-login', { body: { email, password, deviceId, platform }, authToken: '' })
        assertOk(r)
        const t = r.json?.data?.token
        if (!t) throw new Error('未返回 token')
        return t
      },

      async phoneCaptcha(signal?: AbortSignal) {
        const r = await request('/v1/captcha/get', { authToken: '', signal, timeout: 15000 })
        return assertOk(r).data
      },

      async sendPhoneCode(mobile: string, id: string, captchaType: string, answer: CaptchaAnswer, mode: PhoneAuthMode, signal?: AbortSignal) {
        const body = { mobile, id, captcha_type: captchaType, ...answer, ...(mode === 'login' ? { platform: 'windows' } : {}) }
        const r = await request('/v1/verification/get-verification-code', { body, authToken: '', signal, timeout: 30000 })
        assertOk(r)
      },

      async verifyPhone(mobile: string, captcha: string, deviceId: string, mode: PhoneAuthMode, nickname = '', inviteCode = '') {
        const registering = mode === 'register'
        const body = registering
          ? { mobile, captcha, deviceId, platform: 'android', nickname, inviteCode }
          : { mobile, captcha, deviceId, platform: 'windows' }
        const path = registering ? '/v1/user/verification-register' : '/v1/user/verification-login'
        const r = await request(path, { body, authToken: '', timeout: 30000 })
        const t = assertOk(r).data?.token
        if (typeof t !== 'string' || !t.trim()) throw new Error('云湖未返回登录凭据，请重试')
        return t
      },

      // An explicit token validates another local account without replacing the live connection's credentials.
      async self(authToken: string = token) {
        // The official Web client negotiates Protobuf here. JSON and Protobuf
        // have distinct business codes for an unauthenticated session.
        const r = await request('/v1/user/info', { method: 'GET', authToken, accept: 'application/x-protobuf' })
        if (r.json?.code === -101 || (r.pb && pb.num(pb.msg(r.pb, 1), 2) === 2)) {
          throw Object.assign(new Error('云湖登录凭据已失效，请重新登录'), { status: 401 })
        }
        assertOk(r)
        if (!r.pb) throw new Error('云湖账号资料格式异常，请稍后重试')
        const d = pb.msg(r.pb, 2)
        const coinRaw = pb.raw(d, 8)
        return {
          id: pb.str(d, 1), name: pb.str(d, 2) || '我', avatar: pb.str(d, 4),
          phone: pb.str(d, 6), email: pb.str(d, 7),
          coin: coinRaw && coinRaw.length === 8
            ? new DataView(coinRaw.buffer, coinRaw.byteOffset, 8).getFloat64(0, true) : 0,
          vip: pb.bool(d, 9),
          vipExpired: pb.num(d, 10),
          invitationCode: pb.str(d, 12),
        }
      },

      /** 资源路由 + websocket 路由 */
      async distribution(force?: boolean) {
        if (routes && !force) return routes
        const raw = await request('/v1/misc/configure-distribution', { method: 'GET' })
        assertOk(raw)
        routes = raw.json?.data || {}
        return routes
      },

      async stickyList({ timeout = 60000 } = {}) {
        const r = assertOk(await request('/v1/sticky/list', { body: {}, timeout }))
        return (r.data?.sticky || []).filter((x: any) => !x.delFlag).map((x: any) => ({
          id: String(x.chatId), type: Number(x.chatType), name: x.chatName,
          avatar: x.avatarUrl, pinned: true, stickyId: x.id, pinSort: Number(x.sort) || 0,
        }))
      },
      async setPinned(chatId: string, chatType: number, pinned: boolean) {
        return assertOk(await request(pinned ? '/v1/sticky/add' : '/v1/sticky/delete', { body: { chatId, chatType } }))
      },
      async conversations({ timeout = 60000, includePins = true, pinTimeout = timeout } = {}) {
        // 置顶是独立列表，不能从消息时间或未读数猜测。置顶接口失败不丢失普通列表。
        const [r, pins] = await Promise.all([
          request('/v1/conversation/list', { body: new Uint8Array(), timeout }).then(assertOk),
          includePins ? api.stickyList({ timeout: pinTimeout }).catch(() => null) : null,
        ])
        const list = pb.each(r.pb, 2).map(d => ({
          id: pb.str(d, 1), type: pb.num(d, 2),
          name: pb.str(d, 3) || pb.str(d, 15) || pb.str(d, 1),
          remark: pb.str(d, 3), preview: pb.str(d, 4),
          unread: pb.num(d, 6), at: pb.bool(d, 7),
          mentions: pb.each(d, 14).map(at => ({
            seq: pb.num(at, 8), sender: pb.str(at, 7), senderId: pb.str(at, 6),
          })).filter(at => at.seq > 0),
          noDisturb: pb.bool(d, 11),
          avatar: pb.str(d, 9), ts: pb.num(d, 5),
          ...(pins ? { pinned: false } : {}),
        }))
        const byChannel = new Map(list.map(c => [`${c.type}:${c.id}`, c]))
        for (const pin of pins || []) {
          const hit = byChannel.get(`${pin.type}:${pin.id}`)
          if (hit) Object.assign(hit, { pinned: true, stickyId: pin.stickyId, pinSort: pin.pinSort })
          // 未出现在普通列表里的置顶会话也必须展示；免打扰待资料接口确认。
          else list.push({ ...pin, unread: 0, at: false, ts: 0, preview: '', noDisturb: undefined, pinListOnly: true } as typeof list[number])
        }
        return list
      },

      async messages(chatId, chatType, count = 30, { timeout = 60000, signal }: Pick<RequestOptions, 'timeout' | 'signal'> = {}) {
        const body = pb.build(pb.fNum(2, count), pb.fNum(4, chatType), pb.fStr(5, chatId))
        const r = assertOk(await request('/v1/msg/list-message', { body, timeout, signal }))
        return pb.each(r.pb, 2).map(decodeMsg).sort((a, b) => a.ts - b.ts)
      },

      /** 通用发送：contentType + MsgContent 字段对象 */
      async send(chatId: string, chatType: number, contentType: number, content: Record<string, any> = {}, { msgId, quoteId, retry, signal, instructionId }: { msgId?: string; quoteId?: string; retry?: boolean; signal?: AbortSignal; instructionId?: string } = {}) {
        const id = msgId || newMsgId()
        const accountToken = token
        if (contentType === 2) {
          const key = messageImageKey(content.image_url || content.image)
          content = { ...content, image_url: key, image: key }
          await api.verifyUploadedImage(content.image_url)
          if (token !== accountToken) throw new Error('账号已切换，图片发送已取消')
          if (retry && await api.confirmMediaMessage(chatId, chatType, id, 2, content.image_url, accountToken, false)) return id
        }
        if (contentType === 10) {
          const key = messageImageKey(content.video_url)
          content = { ...content, video_url: key }
          if (retry && await api.confirmMediaMessage(chatId, chatType, id, 10, key, accountToken, false)) return id
        }
        if (token !== accountToken) throw new Error('账号已切换，发送已取消')
        const parts = [
          pb.fStr(2, id),
          pb.fStr(3, chatId),
          pb.fNum(4, chatType),
          pb.fBytes(5, encodeContent(content)),
          pb.fNum(6, contentType),
        ]
        if (instructionId !== undefined) parts.push(pb.fNum(7, encodeInstructionId(instructionId)))
        // SendMsgRequest.quote_msg_id = 8；收到的 MsgData.quote_msg_id 才是 9。
        // 请求字段 9 是 Media 子消息，放入字符串会触发上游「请求参数错误」。
        if (quoteId) parts.push(pb.fStr(8, quoteId))
        if ((contentType === 2 || contentType === 10) && content.uploadReceipt) {
          const key = contentType === 2 ? content.image_url : content.video_url
          parts.push(mediaField(content.uploadReceipt,key,content.width,content.height))
        }
        const response = await request('/v1/msg/send-message', { body: pb.build(parts), authToken: accountToken, signal })
        assertOk(response)
        if (!response.json && pb.num(pb.msg(response.pb, 1), 2) !== 1) throw new Error('服务器未确认发送结果，附件已保留，请稍后重试')
        if (contentType === 10 && !await api.confirmMediaMessage(chatId, chatType, id, 10, content.video_url, accountToken)) {
          throw new Error('服务器尚未确认视频已入库，附件已保留，请稍后重试')
        }
        if (contentType === 2 && !await api.confirmMediaMessage(chatId, chatType, id, 2, content.image_url, accountToken)) {
          throw new Error('服务器尚未确认图片已入库，附件已保留，请稍后重试')
        }
        return id
      },

      async startPrivateCall(id: string, peer: string, kind: CallKind, offer: RTCSessionDescriptionInit, options: RequestOptions) {
        const body = callOfferRequest(id, peer, kind, offer)
        const response = await request('/v1/msg/send-message', { ...options, body, accept: 'application/x-protobuf', timeout: 12000 })
        assertOk(response)
        if (!response.json && pb.num(pb.msg(response.pb, 1), 2) !== 1) throw new Error('云湖未确认呼叫')
      },

      async startGroupCall(id: string, groupId: string, invitees: string[], kind: CallKind, options: RequestOptions) {
        const body = groupCallRequest(id, groupId, invitees, kind)
        const response = await request('/v1/msg/send-message', { ...options, body, accept: 'application/x-protobuf', timeout: 12000 })
        assertOk(response)
        const joinToken = response.pb ? pb.str(response.pb, 3) : response.json?.data?.joinToken
        if (typeof joinToken !== 'string' || !joinToken) throw new Error('云湖未返回群通话入会凭据')
        return joinToken
      },

      async joinGroupCall(roomId: string, options: RequestOptions) {
        const body = { roomId, selfId: '', rtcDescription: '' }
        const result = assertOk(await request('/v1/live/join', { ...options, body, timeout: 12000 }))
        const joinToken = result.data?.joinToken
        if (typeof joinToken !== 'string' || !joinToken) throw new Error('云湖未返回群通话入会凭据')
        return joinToken
      },

      async groupVoiceRooms(groupId: string, signal: AbortSignal): Promise<GroupVoiceRoom[]> {
        const result = assertOk(await request('/v1/group/live-room', {
          body: { groupId }, accept: 'application/json', signal, timeout: 8000,
        }))
        const rooms = result?.data?.rooms
        if (!Array.isArray(rooms)) return []
        const visible = new Map<string, GroupVoiceRoom>()
        for (const room of rooms) {
          if (typeof room?.roomId !== 'string' || !room.roomId
            || (room.chatType != null && Number(room.chatType) !== 2)
            || (room.chatId != null && String(room.chatId) !== groupId)) continue
          const host = typeof room.nickname === 'string' ? room.nickname : ''
          visible.set(room.roomId, {
            id: room.roomId, host,
            title: typeof room.title === 'string' && room.title.trim() ? room.title : '群聊语音房',
            count: Math.max(0, Number(room.count) || 0),
          })
        }
        return [...visible.values()]
      },

      async enterGroupVoiceRoom(roomId: string, chatId: string, options: RequestOptions) {
        const result = assertOk(await request('/v1/live/add', {
          ...options, body: { roomId, chatId }, accept: 'application/json', timeout: 12000,
        }))
        const joinToken = result?.data?.joinToken
        if (typeof joinToken !== 'string' || !joinToken) throw new Error('云湖未返回语音房入会凭据')
        return joinToken
      },

      async currentPrivateCall(options: RequestOptions) {
        const response = await request('/v1/live/get-calling', { ...options, body: {}, timeout: 8000 })
        return assertOk(response).data
      },

      async answerPrivateCall(roomId: string, answer: RTCSessionDescriptionInit, options: RequestOptions) {
        const body = { roomId, selfId: '', rtcDescription: JSON.stringify(answer) }
        assertOk(await request('/v1/live/join', { ...options, body, timeout: 12000 }))
      },

      async sendCallCandidate(from: string, to: string, session: string, candidate: RTCIceCandidateInit, options: RequestOptions) {
        const { candidate: address, sdpMid, sdpMLineIndex } = candidate
        const data = JSON.stringify({ to, did: null, from,
          candidate: { candidate: address, sdpMid, sdpMLineIndex }, session_id: session })
        assertOk(await request('/v1/file/candidate', { ...options, body: { deviceId: '', data, userId: to }, timeout: 6000 }))
      },

      async finishPrivateCall(action: CallEnd, roomId: string, options: RequestOptions) {
        assertOk(await request('/v1/live/' + action, { ...options, body: { roomId }, timeout: 6000 }))
      },

      async confirmMediaMessage(chatId: string, chatType: number, id: string, type: 2 | 10, key: string, accountToken = token, wait = true) {
        for (let attempt = 0; attempt < (wait ? 3 : 1); attempt++) {
          if (token !== accountToken) return false
          if (attempt) await new Promise(resolve => setTimeout(resolve, attempt * 350))
          const byId = attempt < 2
          const body = byId ? pb.build(pb.fNum(4, chatType), pb.fStr(5, chatId), pb.fNum(7, 1), pb.fStr(8, id))
            : pb.build(pb.fNum(2, 60), pb.fNum(4, chatType), pb.fStr(5, chatId))
          try {
            const result = assertOk(await request(byId ? '/v1/msg/list-message-by-mid-seq' : '/v1/msg/list-message', { body, authToken: accountToken, timeout: 5000 }))
            const found = pb.each(result.pb, 2).map(decodeMsg).find((m: any) => m.id === id)
            if (found?.type === type && !found.recalled && token === accountToken) {
              const stored = type === 2 ? found.content.image_url || found.content.image : found.content.video_url
              if (messageImageKey(String(stored || '').split(/[?#]/)[0]) === key) return true
            }
          } catch { /* Readback never automatically repeats a send. */ }
        }
        return false
      },

      async verifyUploadedImage(key: string) {
        const routes = await api.distribution().catch(() => ({}))
        const root = routes.imageUrl || 'https://chat-img.jwznb.com/'
        const url = resUrl(new URL(key.split('/').map(encodeURIComponent).join('/'), root.replace(/\/*$/, '/')).href)
        let detail = ''
        for (let attempt = 0; attempt < 3; attempt++) {
          if (attempt) await new Promise(resolve => setTimeout(resolve, attempt * 350))
          try {
            const response = await fetch(url, { cache: 'no-store', headers: { Range: 'bytes=0-63' }, signal: AbortSignal.timeout(6000) })
            if (!response.ok) { await response.body?.cancel(); throw new Error('HTTP ' + response.status) }
            const reader = response.body?.getReader()
            if (!reader) throw new Error('图片资源为空')
            const prefix = new Uint8Array(64); let length = 0
            try {
              while (length < 64) { const part = await reader.read(); if (part.done) break; const take = Math.min(64 - length, part.value.length); prefix.set(part.value.subarray(0, take), length); length += take }
            } finally { await reader.cancel().catch(() => {}) }
            if (imageSignature(prefix.subarray(0, length))) return
            // Other browser-supported image formats still need an actual image response.
            if (length && /^image\/(?:avif|heic|heif|bmp|tiff|svg\+xml)/i.test(response.headers.get('content-type') || '')) return
            throw new Error('返回内容不是有效图片')
          } catch (e: any) { detail = e.message || '资源未就绪' }
        }
        throw new Error('图片资源暂不可读取（' + detail + '），原图已保留，请稍后重试')
      },

      sendText: (c, t, text, o) => api.send(c, t, pb.ContentType.text, { text }, o),
      sendMarkdown: (c, t, text, o) => api.send(c, t, pb.ContentType.markdown, { text }, o),
      sendHtml: (c, t, text, o) => api.send(c, t, pb.ContentType.html, { text }, o),
      sendImage: (c, t, url, o) => api.send(c, t, pb.ContentType.image, { image_url: url }, o),

      /** 撤回（单条或多条）
       *  RecallMsg{ repeated string msg_id=2, chat_id=3, chat_type=4 }
       *  多条走 /v1/msg/recall-msg-batch */
      async recall(chatId: string, chatType: number, msgIds: string | string[]) {
        const ids = Array.isArray(msgIds) ? msgIds : [msgIds]
        if (!ids.length) return
        const body = pb.build(
          ...ids.map(id => pb.fStr(2, id)),
          pb.fStr(3, chatId),
          pb.fNum(4, chatType),
        )
        const path = ids.length > 1 ? '/v1/msg/recall-msg-batch' : '/v1/msg/recall-msg'
        const r = await request(path, { body })
        return assertOk(r)
      },

      /** 转发消息（JSON）：POST /v1/msg/msg-forward */
      async forward(msgId: string, chatType: number, targets: Array<{ id: string; type: number }>) {
        const r = await request('/v1/msg/msg-forward', {
          body: {
            msgId,
            chatType,
            receive: targets.map(t => ({ chatId: t.id, chatType: t.type })),
          },
        })
        return assertOk(r)
      },

      /* ================= 机器人资料 ================= */

      /**
       * 机器人资料：POST /v1/bot/bot-info  BotInfoRequest{ id=2 } → BotData
       * （机器人不是「用户」，get-user 会返回「该用户不存在」，必须走这个）
       */
      async botInfo(botId: string, { timeout = 60000 } = {}) {
        const r = assertOk(await request('/v1/bot/bot-info', { body: pb.build(pb.fStr(2, botId)), timeout }))
        const d = pb.msg(r.pb, 2)
        return {
          isBot: true,
          id: pb.str(d, 1),
          name: pb.str(d, 2),
          avatar: pb.str(d, 4),
          introduction: pb.str(d, 6),
          createBy: pb.str(d, 7),
          createTime: pb.num(d, 8),
          headcount: pb.num(d, 9),
          isPrivate: pb.bool(d, 10),
          isStopped: pb.bool(d, 11),
          autoAgree: pb.bool(d, 13),
          noDelete: pb.bool(d, 14),
          noDisturb: pb.bool(d, 15),
          pinned: pb.bool(d, 18),
          isDeleted: pb.bool(d, 19),
          groupLimit: pb.bool(d, 20),
        }
      },

      /* ================= 聊天背景 ================= */

      /** 背景设置列表 → [{ id, chatId, imgUrl, updateTime }]；chatId='all' 是全局 */
      async chatBackgroundList() {
        const r = await request('/v1/chat-background/list', { body: {} })
        assertOk(r)
        return (r.json?.data?.list || []).map((x: any) => ({
          id: x.id, chatId: x.chatId, imgUrl: x.imgUrl,
          updateTime: x.updateTime, createTime: x.createTime,
        }))
      },

      /** 设置聊天背景：url 是**文件名+扩展名**（不是我上传后的完整 key），chatId 填 all 就是全局 */
      async setChatBackground(userId: string, chatId: string, url: string) {
        return assertOk(await request('/v1/chat-background/edit', { body: { userId, chatId, url } }))
      },

      /**
       * ⚠️ 云湖**没有**删除背景的接口（试过 /delete /remove /del 全是 404）。
       * 要清除某条背景设置，请用 setChatBackground(uid, chatId, '') —— 实测传空串会移除记录。
       */
      async deleteChatBackground(id: number) {
        throw new Error('云湖无此接口：请用 setChatBackground(uid, chatId, \'\') 清除背景')
      },

      /* ================= 群 WebDAV 挂载 ================= */

      /**
       * 群里的第三方网盘挂载（比如 123云盘的 WebDAV）。
       * 注意：挂载内容**不在** /v1/disk/file-list 里，必须单独用这个接口列。
       */
      async mountList(groupId: string) {
        const r = await request('/v1/mount-setting/list', { body: { groupId } })
        assertOk(r)
        return (r.json?.data?.list || []).map((x: any) => ({
          id: x.id, groupId: x.groupId, name: x.mountName,
          url: x.webdavUrl, user: x.webdavUserName, root: x.webdavRootPath || '/',
          createTime: x.createTime,
        }))
      },

      async mountCreate(groupId: string, p: { name: string; url: string; user?: string; pass?: string; root?: string }) {
        return assertOk(await request('/v1/mount-setting/create', {
          body: {
            groupId, mountName: p.name, webdavUrl: p.url,
            webdavUserName: p.user || '', webdavPassword: p.pass || '',
            webdavRootPath: p.root || '/',
          },
        }))
      },

      async mountDelete(id: number) {
        return assertOk(await request('/v1/mount-setting/delete', { body: { id } }))
      },

      /* ================= 通讯录 / 添加 / 创建 ================= */

      /** full.proto: RequestListResponse，列表项位于顶层 repeated 字段 2。 */
      async friendRequests({ signal }: { signal?: AbortSignal } = {}): Promise<FriendRequest[]> {
        const r = await request('/v1/friend/request-list', { body: new Uint8Array(), signal, timeout: 12000 })
        assertOk(r)
        if (!r.pb) throw new Error('云湖未返回有效的申请列表')
        return pb.each(r.pb, 2).map(row => ({
          id: pb.num(row, 18),
          inviterId: pb.str(row, 7) || pb.str(row, 8),
          receiverId: pb.str(row, 12),
          targetId: pb.str(row, 11),
          targetType: pb.num(row, 10),
          name: pb.str(row, 3),
          avatar: pb.str(row, 4),
          groupName: pb.str(row, 5),
          botName: pb.str(row, 19),
          result: pb.num(row, 13),
          time: pb.num(row, 16),
          timeText: pb.str(row, 17),
          message: pb.str(row, 23),
        }))
      },
      /** 同意 / 忽略 / 删除 好友申请 */
      async handleRequest(kind: 'agree' | 'ignore' | 'delete', id: number) {
        if (kind === 'agree') return assertOk(await request('/v1/friend/agree-apply', { body: { id, agree: 1 } }))
        if (kind === 'ignore') return assertOk(await request('/v1/friend/ignore-apply', { body: { id, ignore: 1 } }))
        return assertOk(await request('/v1/friend/delete-request', { body: { id } }))
      },
      /** 免打扰开关（官方 NoNotifyRequest 实测：只有 chatId + noNotify(0|1) 两字段，
       *  好友/群/机器人共用；多传 chatType 或传布尔会导致云端同步不可靠） */
      async noNotify(chatId: string, noNotify: boolean | number = true) {
        return assertOk(await request('/v1/friend/no-notify', { body: { chatId, noNotify: noNotify ? 1 : 0 } }))
      },

      /** 删除好友/退群/删机器人：官方字段 { chatId, chatType }（同族 applyFriend 实测教训：
       *  targetId 是猜的字段名，服务端回 1100「请求参数错误」；chatType 2=退群 1=删好友 3=删机器人） */
      async deleteFriend(chatId: string, chatType = 1) {
        return assertOk(await request('/v1/friend/delete-friend', { body: { chatId, chatType } }))
      },

      /** full.proto: CreateGroupResponse { Status status=1; string group_id=2; } */
      async createGroup(name: string, introduction = '', avatarUrl = '', { signal, timeout = 15000 }: { signal?: AbortSignal; timeout?: number } = {}) {
        if (!name.trim()) throw new Error('群名称不能为空')
        if (!avatarUrl.trim()) throw new Error('请填写群头像地址，或先设置个人头像')
        const r = await request('/v1/group/create-group', {
          body: pb.build(pb.fStr(2, name), pb.fStr(3, introduction), pb.fStr(4, avatarUrl)),
          signal, timeout,
        })
        const status = r.json ? r.json : pb.msg(r.pb, 1)
        const code = r.json ? status.code : pb.num(status, 2)
        if (code !== 1) throw new Error((r.json ? status.msg : pb.str(status, 3)) || `创建群聊失败（状态 ${code ?? '缺失'}）`)
        // group_id is a scalar string. Decoding it as a nested message can hang on wire type 3.
        const value = r.json ? r.json.data?.groupId ?? r.json.data?.group_id : pb.str(r.pb, 2)
        const id = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
        if (!id) throw new Error('服务端已返回成功，但缺少群 ID；请先刷新群列表确认，避免重复创建')
        return id
      },
      /** 邀请进群 */
      async inviteToGroup(groupId: string, userIds: string[]) {
        return assertOk(await request('/v1/group/invite', {
          body: pb.build(pb.fStr(2, groupId), ...userIds.map((u) => pb.fStr(3, u))),
        }))
      },

      /**
       * 邀请**机器人**进群：同端点但请求体是 JSON { chatId=机器人ID, chatType=3, groupId }
       * （Murexide 实测；protobuf 形态只适用于普通用户，机器人会回「请求参数错误」）
       */
      async inviteBotToGroup(botId: string, groupId: string) {
        return assertOk(await request('/v1/group/invite', {
          body: { chatId: botId, chatType: 3, groupId },
        }))
      },

      /** 创建机器人：CreateBotRequest{ name=2, introduction=3, avatar_url=4, private=5 } */
      async createBot(name: string, introduction = '', avatarUrl = '', isPrivate = false) {
        const r = assertOk(await request('/v1/bot/create-bot', {
          body: pb.build(pb.fStr(2, name), pb.fStr(3, introduction), pb.fStr(4, avatarUrl), pb.fNum(5, Number(isPrivate))),
        }))
        return r.pb ? pb.str(pb.msg(r.pb, 2), 1) : r.data?.bot?.botId
      },
      /** 使用者和已加入群组共用分页协议。 */
      async botAudience(botId: string, groups: boolean, page: number, keywords: string) {
        const body = pb.build(pb.fBytes(2, pb.build(pb.fNum(1, 20), pb.fNum(2, page))), pb.fStr(3, botId), pb.fStr(4, keywords))
        const r = assertOk(await request(groups ? '/v1/bot/join-group-list' : '/v1/bot/follower-list', { body }))
        if (!r.pb) throw Error('使用名单响应格式错误')
        return { total: pb.num(r.pb, 3), rows: pb.each(r.pb, 2).map(d => ({
          id: pb.str(d, 1), name: pb.str(d, 2), avatar: pb.str(d, groups ? 3 : 4), vip: !groups && pb.bool(d, 6)
        })) }
      },
      async botOperation(path: string, body: any = {}) {
        const web = path.startsWith('/bot-web/')
        const result = assertOk(await request(path, { body, origin: web ? '' : base, timeout: 18000 }))
        return result.data ?? {}
      },
      async botMessage(token: string, op: string, params: Record<string,string>, body: any) {
        if (!token) throw Error('当前机器人没有可用 Token')
        const stream = op === 'send-stream'
        const response = await fetch('/bot-open/' + op + '?' + new URLSearchParams(params), {
          method: 'POST', headers: { 'X-YH-Bot': token, 'Content-Type': stream ? 'application/octet-stream' : 'application/json' },
          body: stream ? body : JSON.stringify(body), cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(45000)
        })
        if (!response.ok) throw Error('机器人消息接口 HTTP ' + response.status)
        return assertOk({ json: await response.json() }).data
      },
      async myBots() {
        const r = await request('/v1/bot/console/my-bots', { body: {} })
        assertOk(r)
        const list = r.json?.data?.list?.bots || []
        return { total: r.json?.data?.botsTotal ?? list.length, list: list.map((b: any) => ({
          id: b.botId, name: b.nickname, avatar: b.avatarUrl, token: b.token,
          introduction: b.introduction || '', isPrivate: b.private == null ? undefined : Number(b.private) === 1,
          settingJson: b.settingJson || '[]', subscribeType: Number(b.subscribeType || 0),
          link: b.link || '', linkStop: b.linkStop, platform: b.platform,
        })) }
      },
      /**
       * 更改机器人信息。
       * ⚠️ 路径是 /v1/bot/**web-edit-bot**（我原来写的 /v1/bot/edit-bot-info 不存在），
       *    字段名也不是 name 而是 **nickname**。
       */
      async editBot(botId: string, patch: { name?: string; introduction?: string; avatarUrl?: string; isPrivate?: boolean }) {
        return assertOk(await request('/v1/bot/web-edit-bot', {
          body: {
            botId,
            nickname: patch.name ?? '',
            introduction: patch.introduction ?? '',
            avatarUrl: patch.avatarUrl ?? '',
            private: patch.isPrivate ? 1 : 0,
          },
        }))
      },
      /** 更改机器人设置：/v1/bot/edit-setting-json { id, settingJson } */
      async editBotSettings(botId: string, settingJson: any) {
        return assertOk(await request('/v1/bot/edit-setting-json', {
          body: { id: botId, settingJson: typeof settingJson === 'string' ? settingJson : JSON.stringify(settingJson) },
        }))
      },
      /** 机器人指令列表（网页控制台）：/v1/instruction/web-list { botId } */
      async botInstructions(botId: string) {
        return api.botInstructionsWeb(botId)
      },
      /** 重置机器人 token：/v1/bot/reset-bot-token { botId }（我原来写成 /v1/bot/reset-token） */
      async resetBotToken(botId: string) {
        const r = await request('/v1/bot/reset-bot-token', { body: { botId } })
        assertOk(r)
        return r.json?.data?.token || ''
      },

      /* ================= 板块文章 ================= */

      /** 板块（分区）里的文章列表 */
      async baPosts(baId: number, { typ = 1, size = 20, page = 1 } = {}, signal?: AbortSignal) {
        const r = await request('/v1/community/posts/post-list', { signal, body: { typ, baId, size, page } })
        assertOk(r)
        return (r.json?.data?.posts || []).map((x: any) => ({
          ...x, id: x.id, baId: x.baId, senderId: x.senderId, title: x.title || '',
          contentType: x.contentType, content: x.content || '',
          createTime: x.createTime, likeNum: x.likeNum || 0, commentNum: x.commentNum || 0,
          senderName: x.senderName || x.senderNickname || '',
          senderAvatar: x.senderAvatar || '',
        }))
      },
      /** 文章详情 */
      async baPostDetail(id: number, signal?: AbortSignal) {
        const r = await request('/v1/community/posts/post-detail', { signal, body: { id } })
        assertOk(r)
        return r.json?.data || null
      },
      /** 在板块里发文章 */
      async baCreatePost(baId: number, title: string, content: string, contentType = 2, draftId = 0) {
        return assertOk(await request('/v1/community/posts/create', { body: { baId, title, content, contentType, draftId } }))
      },
      async baSaveDraft(baId: number, title: string, content: string, contentType = 2, draftId = 0) {
        const r = await request('/v1/community/posts/create-draft', { body: { baId, title, content, contentType, draftId } }); assertOk(r)
        const id = Number(r.json?.data?.id)
        if (!Number.isSafeInteger(id) || id <= 0) throw new Error('云端未返回有效草稿 ID，编辑内容已保留')
        return id
      },
      async baGetDraft(draftId: number, baId = 0) {
        const r = await request('/v1/community/posts/get-draft', { body: { baId, draftId } }); assertOk(r)
        const draft = r.json?.data?.posts || r.json?.data?.post
        if (!draft || Number(draft.id) !== Number(draftId)) throw new Error('云端未返回这篇草稿，当前内容未覆盖')
        return draft
      },
      async baDeleteDraft(draftId: number) {
        return assertOk(await request('/v1/community/posts/cancel-draft', { body: { draftId } }))
      },
      async baDrafts({ page = 1, size = 50 } = {}) {
        // Read-only compatibility: the supplied client API exposes this list endpoint;
        // older servers expose draft flags through their documented my-post-list.
        try {
          const r = await request('/v1/community/drafts', { method: 'GET' }); assertOk(r)
          const data = r.json?.data, list = data?.drafts || data?.list || data?.posts || data
          if (!Array.isArray(list)) throw new Error('云端草稿列表格式异常')
          return { list, more: false }
        } catch (e: any) { if (![404, 405, 501].includes(e.status)) throw e }
        const r = await request('/v1/community/posts/my-post-list', { body: { page, size } }); assertOk(r)
        const list = r.json?.data?.posts
        if (!Array.isArray(list)) throw new Error('云端文章列表格式异常')
        return { list: list.filter((d: any) => d.isDraft === 1 || d.isDraft === '1' || d.isDraft === true), more: list.length >= size }
      },

      async baPostLike(id: number) {
        return assertOk(await request('/v1/community/posts/post-like', { body: { id } }))
      },
      async baPostCollect(id: number) {
        return assertOk(await request('/v1/community/posts/post-collect', { body: { id } }))
      },
      async baComments(postId: number, { page = 1, size = 20 } = {}, signal?: AbortSignal) {
        const r = await request('/v1/community/comment/comment-list', { signal, body: { postId, page, size } }); assertOk(r)
        return r.json?.data || { comments: [] }
      },
      async baComment(postId: number, content: string, commentId = 0) {
        return assertOk(await request('/v1/community/comment/comment', { body: { postId, content, commentId } }))
      },
      async baCommentLike(id: number) {
        return assertOk(await request('/v1/community/comment/comment-like', { body: { id } }))
      },
      async baDeleteComment(commentId: number) {
        return assertOk(await request('/v1/community/comment/delete', { body: { commentId } }))
      },
      async baEditPost(postId: number, title: string, content: string, contentType = 2) {
        return assertOk(await request('/v1/community/posts/edit', { body: { postId, title, content, contentType } }))
      },
      async baDeletePost(postId: number) {
        return assertOk(await request('/v1/community/posts/delete', { body: { postId } }))
      },
      async baStickyPost(postId: number) {
        return assertOk(await request('/v1/community/posts/edit-sticky', { body: { postId } }))
      },
      async baForward(baId: number, receive: { chatId: string; chatType: number }[]) {
        return assertOk(await request('/v1/community/ba/forward', { body: { baId, receive } }))
      },
      async baSavedPosts(page = 1, size = 30) {
        const r = await request('/v1/community/posts/post-collect-list', { body: { page, size } }); assertOk(r)
        return r.json?.data?.posts || []
      },

      /* ================= 机器人指令 ================= */

      /**
       * 群里的机器人指令列表（按机器人归类）。
       * 返回的每条带 botId/botName，所以能直接按机器人分组展示。
       * auth: 0-所有人可用 1-禁用 2-群主可用 3-群管可用
       */
      async groupInstructions(groupId: string, signal?: AbortSignal) {
        const [summary, detailed] = await Promise.allSettled([
          request('/v1/group/instruction-list', { body: { groupId }, signal, timeout: 10000 }).then(r => {
            const data = assertOk(r).data
            return (data?.instructions || data?.list || []).map(normalizeInstruction)
          }),
          request('/v1/group/bot-list', { body: pb.build(pb.fStr(2, groupId)), signal, timeout: 10000 }).then(r => {
            assertOk(r)
            if (r.json || pb.num(pb.msg(r.pb, 1), 2) !== 1) throw new Error('服务器未返回有效的群机器人列表')
            return pb.each(r.pb, 3).map(d => normalizeInstruction({
              id: pb.str(d, 1), botId: pb.str(d, 2), name: pb.str(d, 3), desc: pb.str(d, 4),
              type: pb.num(d, 5), hintText: pb.str(d, 6), defaultText: pb.str(d, 7),
              sort: pb.num(d, 9), form: pb.str(d, 10), botName: pb.str(d, 11),
            }))
          }),
        ])
        if (summary.status === 'rejected' && detailed.status === 'rejected') throw summary.reason
        const merged = new Map<string, Instruction>((summary.status === 'fulfilled' ? summary.value : [])
          .map(item => [item.id, item] as const))
        if (detailed.status === 'fulfilled') for (const item of detailed.value) {
          const base = merged.get(item.id)
          merged.set(item.id, base ? { ...item, auth: base.auth, botName: item.botName || base.botName } : item)
        }
        return [...merged.values()].sort((a, b) => a.sort - b.sort)
      },
      /**
       * 某个机器人自己的指令。
       * ⚠️ 接口是 /v1/instruction/web-list ——
       *    我原来调的 /v1/bot/console/instruction-list 是 404，所以「点指令没用」。
       */
      async botInstructionsWeb(botId: string) {
        const r = await request('/v1/instruction/web-list', { body: { botId } })
        assertOk(r)
        return (r.json?.data?.list || []).map((x: any) => ({
          id: x.id, name: x.name, desc: x.desc, type: x.instructionType,
          hintText: x.hintText || '', defaultText: x.defaultText || '',
          customJson: x.customJson || '', hidden: x.hidden || 0, sort: x.sort || 0,
        }))
      },
      /** 创建机器人指令 */
      async createInstruction(body: Record<string, any>) {
        return assertOk(await request('/v1/instruction/create', { body }))
      },
      /** 编辑机器人指令 */
      async editInstruction(body: Record<string, any>) {
        return assertOk(await request('/v1/instruction/edit', { body }))
      },
      /** 私聊机器人可用指令通过 Protobuf 读取。 */
      async privateInstructions(botId: string, signal?: AbortSignal) {
        const r = await request('/v1/instruction/list', { body: pb.build(pb.fStr(3, botId)), signal, timeout: 10000 })
        assertOk(r)
        if (r.json) return (r.json.data?.list || r.json.data?.instructions || []).map(normalizeInstruction)
        if (pb.num(pb.msg(r.pb, 1), 2) !== 1) throw new Error('服务器未返回有效的机器人指令列表')
        return pb.each(r.pb, 2).map(d => normalizeInstruction({
          id: pb.str(d, 1), botId: pb.str(d, 2), name: pb.str(d, 3), desc: pb.str(d, 4),
          type: pb.num(d, 5), defaultText: pb.str(d, 7), form: pb.str(d, 10),
        }))
      },

      /* ================= 板块（文章分区 community/ba） ================= */

      /** 分区列表：typ 1-关注 2-热门 3-我的 4-全部 */
      async baList(typ = 4, { size = 20, page = 1 } = {}) {
        const r = await request('/v1/community/ba/following-ba-list', { body: { typ, size, page } })
        assertOk(r)
        return (r.json?.data?.ba || []).map((b: any) => ({
          ...b, id: b.id, name: b.name, avatar: b.avatar, createTime: b.createTime,
          lastActive: b.lastActive, desc: b.desc || b.introduction || '',
        }))
      },
      /** 分区详情 */
      async baInfo(id: number, signal?: AbortSignal) {
        const r = await request('/v1/community/ba/info', { signal, body: { id } })
        assertOk(r)
        return r.json?.data?.ba || null
      },
      /** 创建分区（板块）：name 最多 10 字 */
      async baCreate(name: string, avatar = '') {
        const r = await request('/v1/community/ba/create', { body: { name, avatar } })
        assertOk(r)
        return r.json?.data?.id ?? 0
      },
      /** 编辑分区 */
      async baEdit(baId: number, patch: { name?: string; avatar?: string; desc?: string }) {
        return assertOk(await request('/v1/community/ba/edit', { body: { baId, ...patch } }))
      },
      /** 管理分区：visibleRange 0-公开 1-仅自己；publishAuthority 0/1/2 */
      async baManage(baId: number, visibleRange = 0, publishAuthority = 0) {
        return assertOk(await request('/v1/community/ba/manage', { body: { baId, visibleRange, publishAuthority } }))
      },
      async baFollowers(id: number, { size = 20, page = 1, memberName = '', signal }: { size?: number; page?: number; memberName?: string; signal?: AbortSignal } = {}) {
        const r = await request('/v1/community/ba/follower-list', { body: { id, size, page, memberName }, signal, timeout: 12000 })
        const data = assertOk(r).data
        if (!data) throw new Error('云湖未返回板块关注者数据')
        const list: BoardFollower[] = (data.followers || []).filter((user: any) => user?.userId != null).map((user: any) => ({
          id: String(user.userId), name: user.nickname || String(user.userId), avatar: user.avatarUrl || '', level: Number(user.userLevel) || 0,
        }))
        return { list, total: Number(data.total) || 0 }
      },
      async baSetAdmin(baId: number, userId: string) {
        return assertOk(await request('/v1/community/ba/manage-setting', { body: { baId, userId, userLevel: 2 }, timeout: 15000 }))
      },
      /** **看别人**创建了哪些板块：/v1/community/ba/list-by-create { userId } */
      async baListByCreate(userId: string) {
        const r = await request('/v1/community/ba/list-by-create', { body: { userId } })
        assertOk(r)
        return (r.json?.data?.ba || []).map((b: any) => ({ id: b.id, name: b.name, avatar: b.avatar || '' }))
      },

      /** 分区下绑定的群聊 */
      async baGroups(baId: number, { size = 20, page = 1 } = {}) {
        const r = await request('/v1/community/ba/group-list', { body: { baId, size, page } })
        assertOk(r)
        return r.json?.data?.groups || []
      },

      /* ================= 表情收藏 ================= */

      /** 个人表情收藏（url 需要补 https://chat-img.jwznb.com/ 前缀） */
      async expressionList() {
        const r = await request('/v1/expression/list', { body: {} })
        assertOk(r)
        return (r.json?.data?.expression || []).map((e: any) => ({
          id: e.id, url: e.url, urlOriginal: e.urlOriginal, top: e.top || 0,
        }))
      },
      /**
       * 把图片加进个人表情收藏。
       * ⚠️ 接口是 /v1/expression/create { url: '完整图片 URL' } ——
       *    我原来写的 /v1/expression/add 是「添加已有表情包」({id})，完全不是一回事。
       */
      async expressionCreate(url: string) {
        // 批量上传时偶发 abort/超时：网络类错误重试一次，业务错误（assertOk 抛）不重试
        try {
          return assertOk(await request('/v1/expression/create', { body: { url } }))
        } catch (e: any) {
          if (/abort|timeout|network|fetch/i.test(e?.message || '')) {
            return assertOk(await request('/v1/expression/create', { body: { url } }))
          }
          throw e
        }
      },
      /** 添加已有表情包到自己的收藏：{ id: 表情包 ID } */
      async expressionAddPack(id: number) {
        return assertOk(await request('/v1/expression/add', { body: { id } }))
      },
      async expressionDelete(id: number) {
        return assertOk(await request('/v1/expression/delete', { body: { id } }))
      },
      /** 置顶：接口是 /v1/expression/topping（不是 /top） */
      async expressionTopping(id: number) {
        return assertOk(await request('/v1/expression/topping', { body: { id } }))
      },

      /* ================= 表情包（sticker pack） ================= */

      /** 我收藏的表情包（含每个包里的表情） */
      async stickerPacks() {
        const r = await request('/v1/sticker/list', { body: {} })
        assertOk(r)
        return (r.json?.data?.stickerPacks || []).map((p: any) => ({
          id: p.id, name: p.name, createBy: String(p.createBy || ''), uuid: p.uuid,
          createTime: p.createTime, updateTime: p.updateTime,
          userCount: p.userCount || 0, hot: p.hot || 0, sort: p.sort || 0,
          items: (p.stickerItems || []).map((i: any) => ({
            id: i.id, name: i.name,
            // 自愈：历史脏数据 url 可能存了完整 URL（官方约定相对 key）——统一剥域名，
            // 否则手机端二次补域名成坏地址、桌面端 /res 代理也会 404
            url: String(i.url || '').replace(/^https?:\/\/[^/]+\//, ''),
            urlOriginal: i.urlOriginal || i.url,
            stickerPackId: i.stickerPackId ?? p.id,   // 合集 id：发送时回填 sticker_pack_id，手机端才能归到合集
          })),
        }))
      },
      /** 表情包详情 */
      async stickerPackDetail(id: number) {
        const r = await request('/v1/sticker/detail', { body: { id } })
        assertOk(r)
        return r.json?.data || null
      },
      /** 创建表情包 → 返回新包 ID */
      async stickerCreatePack(name: string) {
        const r = await request('/v1/sticker/create-pack', { body: { name } })
        assertOk(r)
        return r.json?.data?.id ?? 0
      },
      /** 重命名表情包 */
      async stickerRenamePack(id: number, name: string) {
        return assertOk(await request('/v1/sticker/rename-pack', { body: { id, name } }))
      },
      /** 删除表情包 */
      async stickerDeletePack(id: number) {
        return assertOk(await request('/v1/sticker/delete-pack', { body: { id } }))
      },
      /** 移除收藏的表情包 */
      async stickerRemovePack(id: number) {
        return assertOk(await request('/v1/sticker/remove-sticker-pack', { body: { id } }))
      },
      /** 往表情包里加一张表情（需要是创建者） */
      async stickerAddSticker(packId: number, name: string, url: string) {
        return assertOk(await request('/v1/sticker/add-sticker', { body: { name, url, stickerPackId: packId } }))
      },
      /** 删除表情包里的某张表情 */
      async stickerRemoveSticker(packId: number, stickerId: number) {
        return assertOk(await request('/v1/sticker/remove-sticker', { body: { stickerPackId: packId, id: stickerId } }))
      },
      /** 重命名表情包里的表情 */
      async stickerRenameSticker(id: number, name: string) {
        return assertOk(await request('/v1/sticker/rename-sticker', { body: { id, name } }))
      },
      /** 导入 zip 表情包（key 必须带 stickerZip/ 前缀） */
      async stickerImportPack(name: string, fileKey: string) {
        return assertOk(await request('/v1/sticker/import-pack', { body: { name, fileKey } }))
      },

      /* ================= 编辑消息 ================= */

      /**
       * 编辑消息。云湖「编辑」和「发送」共用 SendMsgRequest，只是 msg_id 填**被编辑那条**的 id。
       * 服务端会限制类型转换（文本不能编成语音等）。
       */
      async editMessage(chatId: string, chatType: number, msgId: string, contentType: number, content: Record<string, any>) {
        const body = pb.build(
          pb.fStr(2, msgId),
          pb.fStr(3, chatId),
          pb.fNum(4, chatType),
          pb.fBytes(5, encodeContent(content)),
          pb.fNum(6, contentType),
        )
        return assertOk(await request('/v1/msg/edit-message', { body }))
      },

      /** 消息的历史编辑内容 → [{ text, msgTime, contentType }] */
      async editRecords(msgId: string, { size = 20, page = 1 } = {}) {
        const r = await request('/v1/msg/list-message-edit-record', { body: { msgId, size, page } })
        assertOk(r)
        return (r.json?.data?.list || []).map((x: any) => ({
          id: x.id, msgId: x.msgId, contentType: x.contentType,
          text: (() => { try { return JSON.parse(x.contentOld || '{}').text ?? x.contentOld } catch { return x.contentOld } })(),
          createTime: x.createTime, msgTime: x.msgTime,
        }))
      },

      /* ================= 通讯录 / 好友 ================= */

      /** 通讯录：AddressBookListRequest{ md5=2 }，留空取全量 → { users, groups, bots } */
      async addressBook() {
        const r = assertOk(await request('/v1/friend/address-book-list', { body: new Uint8Array() }))
        const out: Record<string, any[]> = { users: [], groups: [], bots: [] }
        for (const d of pb.each(r.pb, 2)) {
          const label = pb.str(d, 1)
          const declared = pb.num(d, 3)
          const type = [1, 2, 3].includes(declared) ? declared : /群/.test(label) ? 2 : /机器人/.test(label) ? 3 : /用户|好友/.test(label) ? 1 : 0
          if (!type) continue
          const list = pb.each(d, 2).map(u => ({
            id: pb.str(u, 1), remark: pb.str(u, 2), avatar: pb.str(u, 3),
            level: pb.num(u, 4), noDisturb: pb.bool(u, 5),
            name: pb.str(u, 8) || pb.str(u, 2) || pb.str(u, 1),
          }))
          out[type === 1 ? 'users' : type === 2 ? 'groups' : 'bots'].push(...list)
        }
        for (const key of Object.keys(out)) out[key] = [...new Map(out[key].map(item => [String(item.id), item])).values()]
        return out
      },

      /**
       * 添加用户/群/机器人。
       * ⚠️ 字段是 **{ chatId, chatType, remark }** —— 我原来写成 targetId/message，
       *    服务端直接回 1100「请求参数错误」（用户实测 8932561 就踩这个）。
       */
      async applyFriend(chatId: string, chatType = 1, remark = '') {
        return assertOk(await request('/v1/friend/apply', { body: { chatId, chatType, remark } }))
      },

      /* ================= 群文件（群网盘） ================= */

      /** 群文件列表：objectType=1 是文件夹 */
      async diskList(chatId: string, chatType = 2, folderId = 0, sort = 'name_asc') {
        const r = await request('/v1/disk/file-list', { body: { chatId, chatType, folderId, sort } })
        assertOk(r)
        // ★ 真实字段：qiniuKey 才是完整地址（https://chat-file.jwznb.com/disk/xxx）
        //   objectType: 1 文件夹 / 2 文件；fileSize 单位是字节
        return (r.json?.data?.list || []).map((x: any) => ({
          id: x.id, name: x.name, fileSize: x.fileSize,
          isFolder: x.objectType === 1,
          uploadTime: x.uploadTime,
          uploadByName: x.uploadByName || x.uploadBy || '',
          fileUrl: x.qiniuKey || '',
          parentId: x.parentFolderId ?? x.folderId ?? 0,
          objectType: x.objectType ?? (x.objectType === 1 ? 1 : 2),
        }))
      },

      async diskCreateFolder(chatId: string, chatType: number, folderName: string, parentFolderId = 0) {
        return assertOk(await request('/v1/disk/create-folder', { body: { chatId, chatType, folderName, parentFolderId } }))
      },

      /** 删除群文件：/v1/disk/remove。请求体与同族 rename 一致，必须带 objectType
       *  （只发 {id} 会失败——和 diskRename 当初漏 objectType 是同一个坑） */
      async diskDelete(id: number, objectType = 2) {
        return assertOk(await request('/v1/disk/remove', { body: { id, objectType } }))
      },

      /** 群网盘用量：接口是 /v1/disk/file-size（之前写的 total-size 是 404，控制台能看到报错） */
      async diskTotalSize(chatId: string, chatType = 2) {
        const r = await request('/v1/disk/file-size', { body: { chatId, chatType } })
        assertOk(r)
        return r.json?.data || null
      },

      /* ================= 群聊管理 ================= */

      /**
       * 群信息：POST /v1/group/info  GroupInfoRequest{ group_id=2 }
       * 字段号严格按 full.proto#GroupData（之前猜错了，avatar/introduction 全串位）
       */
      async groupInfo(groupId: string, { timeout = 60000, signal }: Pick<RequestOptions, 'timeout' | 'signal'> = {}) {
        const r = await request('/v1/group/info', { body: pb.build(pb.fStr(2, groupId)), timeout, signal })
        assertOk(r)
        if (r.json) {
          const d = r.json.data?.group || r.json.data || {}
          return {
            ...d, id: String(d.groupId || d.group_id || d.id || groupId),
            name: d.name || d.nickname, avatar: d.avatarUrl || d.avatar_url || d.avatar,
            createTime: Number(d.createTime || d.create_time), headcount: Number(d.headcount),
            permission: Number(d.permission ?? d.permission_level ?? d.permisson_level ?? 0),
            hideMembers: !!Number(d.hideMembers ?? d.hide_group_members ?? 0),
          }
        }
        const d = pb.msg(r.pb, 2)
        return {
          id: pb.str(d, 1),
          name: pb.str(d, 2),
          avatar: pb.str(d, 3),
          avatarId: pb.num(d, 4),
          introduction: pb.str(d, 5),
          headcount: pb.num(d, 6),
          createBy: pb.str(d, 7),
          joinFree: pb.bool(d, 8),
          permission: pb.num(d, 9),
          readHistory: pb.bool(d, 10),
          category: pb.str(d, 11),
          categoryId: pb.num(d, 12),
          isPrivate: pb.bool(d, 13),
          noDisturb: pb.bool(d, 14), pinned: pb.bool(d, 19),
          admins: pb.list(d, 20).map((b: any) => new TextDecoder().decode(b)),
          limitedMsgType: pb.str(d, 22),
          owner: pb.str(d, 23),
          recommended: pb.bool(d, 24),
          isGag: pb.bool(d, 25),
          myGroupNickname: pb.str(d, 28),
          groupCode: pb.str(d, 29),
          hideMembers: pb.bool(d, 30),
          autoDeleteMessage: pb.num(d, 32),
          denyUpload: pb.bool(d, 33),
          raw: d,
        }
      },

      /** 云湖官方分享页使用的公开群资料，含群创建时间。 */
      async publicGroupInfo(groupId: string, { timeout = 60000, signal }: Pick<RequestOptions, 'timeout' | 'signal'> = {}) {
        const r = await request('/v1/group/group-info', { body: { groupId }, authToken: '', origin: PUBLIC_GROUP_BASE, timeout, signal })
        const d = assertOk(r).data?.group
        if (!d || String(d.groupId) !== groupId) return null
        return { name: d.name, avatar: d.avatarUrl, headcount: Number(d.headcount), createTime: Number(d.createTime) }
      },

      /** 群成员列表：ListMemberRequest{ data=2{size=1,page=2}, group_id=3, keywords=4 } */
      async listMembers(groupId: string, { size = 50, page = 1, keywords = '', timeout = 60000, signal }: Pick<RequestOptions, 'timeout' | 'signal'> & { size?: number; page?: number; keywords?: string } = {}) {
        const data = pb.build(pb.fNum(1, size), pb.fNum(2, page))
        const body = pb.build(pb.fBytes(2, data), pb.fStr(3, groupId), pb.fStr(4, keywords))
        const r = await request('/v1/group/list-member', { body, timeout, signal })
        assertOk(r)
        const list = pb.each(r.pb, 2).map(d => {
          const info = pb.msg(d, 2)
          return {
            id: pb.str(info, 1),
            name: pb.str(info, 2),
            avatar: pb.str(info, 4),
            isVip: pb.bool(info, 6),
            level: pb.num(d, 3),
            gagTs: pb.num(d, 4),
            // ⚠️ isGag 的布尔字段号不可靠（实测全员 true 的猎奇显示）；
            //    改按 gagTs（禁言到期时间戳）判定：未来时间才是在禁言中
            // 禁言态默认空（字段号不可靠，实测全员误判）；仅 gag() 成功后本地置位
            isGag: false,
            role: pb.num(d, 3) >= 100 ? '群主' : pb.num(d, 3) >= 2 ? '管理员' : '成员',
          }
        })
        return { list, total: pb.num(r.pb, 3) }
      },

      /** 踢出成员（需群主/管理员） */
      async kickMember(groupId: string, userId: string) {
        return assertOk(await request('/v1/group/remove-member', { body: { groupId, userId } }))
      },

      /** 禁言成员：gag 0 取消 / 600 10分 / 3600 1时 / 21600 6时 / 43200 12时 / -1 永久 */
      async gagMember(groupId: string, userId: string, gag: number) {
        return assertOk(await request('/v1/group/gag-member', { body: { groupId, userId, gag } }))
      },

      /** 群机器人列表：BotListRequest{ group_id=2 } */
      async listBots(groupId: string) {
        const r = await request('/v1/group/bot-list', { body: pb.build(pb.fStr(2, groupId)) })
        assertOk(r)
        return pb.each(r.pb, 2).map(d => ({
          id: pb.str(d, 1),
          name: pb.str(d, 2),
          avatar: pb.str(d, 4),
          desc: pb.str(d, 6),
          isStopped: pb.bool(d, 11),
        }))
      },

      async groupBotSettings(groupId: string, botId: string, signal?: AbortSignal) {
        const result = assertOk(await request('/v1/bot/get-user-settings-json', {
          body: { botId, chatId: groupId }, timeout: 8000, signal,
        }))
        const raw = result.data?.settingsJson
        const items = typeof raw === 'string' && raw.trim() ? JSON.parse(raw) : raw
        return Array.isArray(items) ? items : []
      },

      async saveGroupBotSettings(groupId: string, botId: string, items: unknown[]) {
        return assertOk(await request('/v1/bot/send-setting-json', {
          body: { id: botId, groupId, settingJson: JSON.stringify(items) },
        }))
      },

      /* ================= 看板 ================= */

      /** 机器人群聊看板：BoardRequest{ id=3, chat_type=4 } */
      async board(id: string, chatType: number) {
        const r = await request('/v1/bot/board', { body: pb.build(pb.fStr(3, id), pb.fNum(4, chatType)) })
        assertOk(r)
        if (!r.pb) return null
        const d = pb.msg(r.pb, 2)
        if (!d || !Object.keys(d).length) return null
        return {
          botId: pb.str(d, 1),
          chatId: pb.str(d, 2),
          chatType: pb.num(d, 3),
          content: pb.str(d, 4),
          contentType: pb.num(d, 5),
          updatedAt: pb.num(d, 6),
          botName: pb.str(d, 7),
        }
      },

      /* ================= 历史记录 ================= */

      /** 按消息 id 为游标，向前翻更多历史 */
      async messagesBefore(chatId: string, chatType: number, beforeMsgId: string, count = 30, { timeout = 60000, signal }: Pick<RequestOptions, 'timeout' | 'signal'> = {}) {
        const body = pb.build(pb.fNum(2, count), pb.fStr(3, beforeMsgId), pb.fNum(4, chatType), pb.fStr(5, chatId))
        const r = assertOk(await request('/v1/msg/list-message', { body, timeout, signal }))
        return pb.each(r.pb, 2).map(decodeMsg).sort((a: any, b: any) => a.ts - b.ts)
      },

      /** 聊天记录搜索：POST /v1/search/chat-search */
      async searchChat({ word, chatId, chatType, size = 30, time = 9999999999999, type = 'all', signal, timeout }: any) {
        const r = await request('/v1/search/chat-search', {
          body: { word, chatId, chatType, size, time, type, direction: 1 }, signal, timeout,
        })
        assertOk(r)
        const list = r.json?.data?.list || []
        // 实测响应字段：content 是**字符串**（非对象）、发送者=name、时间=time、type 是字符串
        return list.map((m: any) => ({
          id: String(m.id || m.msgId || m.msg_id || ''),
          chatId: String(chatId),
          chatType: Number(chatType),
          sender: m.name || m.senderName || '',
          avatar: m.avatarUrl,
          text: typeof m.content === 'string' ? m.content : (m.content?.text || ''),
          ts: m.time || m.timestamp || 0,
          type: Number(m.type) || 1,
          seq: Number(m.sequence ?? m.seq ?? 0),
          raw: m,
        })).filter(m => m.id)
      },

      /* ================= 上传 ================= */

      /**
       * 七牛上传 token：按媒体类型走专用端点（Murexide QiniuUploadUtil 实测对照）：
       *   image → qiniu-token；video → qiniu-token-video（video 桶）；
       *   audio → qiniu-token-audio（失败回退 token2）；file/sticker → qiniu-token2。
       * 视频/音频走错桶会上传失败或存错桶读不回（「音视频上传失败」根因之一）。
       */
      async uploadToken(kind: 'image' | 'file' | 'audio' | 'video' | 'sticker' = 'image') {
        const path = kind === 'image' ? '/v1/misc/qiniu-token'
          : kind === 'video' ? '/v1/misc/qiniu-token-video'
            : kind === 'audio' ? '/v1/misc/qiniu-token-audio'
              : '/v1/misc/qiniu-token2'
        let r = await request(path, { method: 'GET' })
        // audio 专用端点若云端未开，回退通用 token2（不阻塞发送）
        if (kind === 'audio' && r.http !== 200) r = await request('/v1/misc/qiniu-token2', { method: 'GET' })
        assertOk(r)
        const t = r.json?.data?.token
        if (!t) throw new Error('未取得上传 token')
        return t as string
      },

      /**
       * 上传文件到七牛，返回可用于发消息的 key
       *   0) 大小门：超过官方限制直接拒绝（不浪费流量）
       *   1) 取 token
       *   2) 从 token 里解析 ak / bucket，查上传域名（失败则用默认域名）
       *   3) 经本站 /up 代理 POST（绕开浏览器跨域），XHR 带上传进度回调
       */
      async uploadFile(file: File, kind: 'image' | 'file' | 'audio' | 'video' | 'sticker' = 'image',
        onProgress?: (loaded: number, total: number) => void, options: { signal?: AbortSignal; lakeside?: boolean } = {}) {
        options.signal?.throwIfAborted()
        // 官方上传大小限制：用户定死 40MB 上限（所有类型统一，超出直接拒绝不浪费流量）
        const LIMITS: Record<string, number> = { image: 40 * 1024 * 1024, video: 40 * 1024 * 1024, audio: 40 * 1024 * 1024, file: 40 * 1024 * 1024, sticker: 40 * 1024 * 1024 }
        const lim = LIMITS[kind] || 40 * 1024 * 1024
        if (!file.size) throw new Error('文件内容为空，请重新选择文件')
        if (file.size > lim) {
          throw new Error(`文件超过 40MB 上传限制（当前 ${(file.size / 1024 / 1024).toFixed(1)}MB）`)
        }
        if (kind === 'image') file = await normalizeImageUpload(file)
        options.signal?.throwIfAborted()
        const token = await api.uploadToken(kind)
        const seg = token.split(':')
        const ak = seg[0] || ''
        let bucket = ''
        try {
          const b64 = (seg[2] || '').replace(/-/g, '+').replace(/_/g, '/')
          const policy = JSON.parse(decodeURIComponent(escape(atob(b64))))
          bucket = String(policy.scope || '').split(':')[0]
        } catch { /* 解不出来就用默认域名 */ }

        // 记住上次成功的上传域名（按 bucket 缓存），避免每次先撞一次区域错误
        const cacheKey = `yh.up.host.${bucket || ak || 'default'}`
        const validHost = (value: string) => /^(?:up|upload)(?:-[a-z0-9-]+)?\.(?:qiniup\.com|qbox\.me)$/i.test(value)
        let cached = ''
        try { cached = localStorage.getItem(cacheKey) || '' } catch { /* storage can be unavailable */ }
        let host = validHost(cached) ? cached : 'upload.qiniup.com'
        if (ak && bucket && !cached) {
          try {
            const q: any = await fetch(`https://api.qiniu.com/v4/query?ak=${encodeURIComponent(ak)}&bucket=${encodeURIComponent(bucket)}`, { signal: AbortSignal.timeout(8000) }).then(r => r.json())
            const up = q?.hosts?.[0]?.up || q?.up
            const d = up?.domains?.[0] || up?.acc?.domains?.[0] || up?.src?.domains?.[0]
            const candidate = String(d || '').replace(/^https?:\/\//, '').replace(/\/$/, '')
            if (validHost(candidate)) host = candidate
          } catch { /* 忽略，用默认 */ }
        }

        // ⚠️ 云湖的 key 约定是**裸文件名**（别人的图片 key 形如 1791136274952_xxx.png）。
        // 之前我自作聪明加了 `image/` 前缀，服务端拼出来是 域名/image/xxx，
        // 但它读回来只保留 域名/xxx，于是全部 404 —— 这里必须不带目录前缀。
        // 表情和湖畔素材分别使用专属目录，聊天图片仍使用裸文件名。
        const ext = (file.name.split('.').pop() || 'bin').slice(0, 8)
        const base = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`
        const key = kind === 'sticker' ? `stickerZip/${base}` : kind === 'image' && options.lakeside ? `lakeside/${base}` : base

        // 七牛会按 bucket 所在区域回「incorrect region, please use <host>」，这里自动跟随重试
        const tried = new Set<string>()
        let lastErr = ''
        for (let attempt = 0; attempt < 4; attempt++) {
          if (tried.has(host)) break
          tried.add(host)
          const fd = new FormData()
          fd.append('token', token)
          fd.append('key', key)
          fd.append('file', file)
          // 经本站代理上传：/up/<上传域名>/ -> https://<域名>/
          // 用 XHR 而非 fetch：fetch 拿不到上传进度，XHR 的 upload.onprogress 可以（速度条要用）
          const result = await new Promise<{ status: number; text: string }>((resolve, reject) => {
            const xhr = new XMLHttpRequest()
            xhr.open('POST', `/up/${host}/`)
            xhr.timeout = 120000
            xhr.ontimeout = () => reject(new Error('上传超时，请重试'))
            xhr.onabort = () => reject(new Error('上传已取消'))
            if (onProgress) {
              xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded, e.total) }
            }
            // Region redirects arrive as HTTP 400 JSON. Parse them before deciding whether to reject.
            const abort = () => xhr.abort()
            options.signal?.addEventListener('abort', abort, { once: true })
            xhr.onloadend = () => options.signal?.removeEventListener('abort', abort)
            xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText })
            xhr.onerror = () => reject(new Error('上传网络错误'))
            options.signal?.throwIfAborted()
            xhr.send(fd)
          })
          const text = result.text
          let json: any = {}
          try { json = JSON.parse(text) } catch { /* 非 JSON */ }
          if (result.status >= 200 && result.status < 300 && typeof json.key === 'string' && json.key.trim()) {
            if (json.fsize != null && Number(json.fsize) !== file.size) throw new Error('上传文件大小校验失败，原图已保留')
            if (kind === 'image') messageImageKey(json.key)
            try { localStorage.setItem(cacheKey, host) } catch { /* successful upload remains successful */ }
            const hash = String(json.hash || json.etag || '')
            const receipt = !options.lakeside && (kind === 'image' || kind === 'video') ? uploadReceipt(file,kind,json.key,hash) : undefined
            return { key: json.key as string, host, hash, size: file.size, receipt }
          }

          lastErr = String(json.error || text.slice(0, 200) || ('上传失败 HTTP ' + result.status))
          const m = lastErr.match(/please use\s+([\w.-]+)/i)
          if (m && validHost(m[1]) && !tried.has(m[1])) { host = m[1]; onProgress?.(0, file.size); continue }
          break
        }
        throw new Error(lastErr)
      },

      /** 上传后返回可直接用于消息的完整地址 */
      async uploadAndUrl(file: File, kind: 'image' | 'file' | 'audio' | 'video' | 'sticker' = 'image',
        onProgress?: (loaded: number, total: number) => void) {
        const { key, receipt } = await api.uploadFile(file, kind, onProgress)
        let routes: any = {}
        try { routes = await api.distribution() } catch { /* 忽略 */ }
        const base = kind === 'image' ? (routes.imageUrl || 'https://chat-img.jwznb.com/')
          : kind === 'audio' ? (routes.audioUrl || 'https://chat-audio1.jwznb.com/')
            : kind === 'video' ? (routes.videoUrl || 'https://chat-video1.jwznb.com/')
              : (routes.fileUrl || 'https://chat-file.jwznb.com/')
        return { key, receipt, url: new URL(key.replace(/^\/+/, ''), base.replace(/\/*$/, '/')).href }
      },

      /* ================= 群设置 ================= */

      /** 设置我在本群的群昵称 */
      async setMyGroupNickname(groupId: string, nickname: string) {
        return assertOk(await request('/v1/group/edit-my-group-nickname', { body: { groupId, nickname } }))
      },

      /** 设置消息类型限制（type 传 "1,2,3" 这样的串） */
      async setMsgTypeLimit(groupId: string, type: string) {
        return assertOk(await request('/v1/group/msg-type-limit', { body: { groupId, type } }))
      },

      /* ================= 审计补齐（对照 Yhchat_md3/Murexide 实测形态） ================= */

      /** 退出登录时通知云端注销本设备（否则「在线设备」残留） */
      async logoutDevice(deviceId: string) {
        return request('/v1/user/logout', { body: { deviceId } }).catch(() => null)
      },
      /** 保存好友备注（云端多端同步） */
      async saveUserRemarks(friendId: string, name: string, phone = '', others = '') {
        return assertOk(await request('/v1/user/save-user-remarks', { body: { friendId, name, phone, others } }))
      },
      /** 在线设备列表（protobuf） */
      async userClients() {
        const r = await request('/v1/user/clients', { method: 'GET' })
        assertOk(r)
        return pb.each(r.pb, 2).map((d: any) => ({
          deviceId: pb.str(d, 1), platform: pb.str(d, 2), online: pb.bool(d, 3), ts: pb.num(d, 4),
        }))
      },
      /** 金币收支明细 */
      async coinRecords(page = 1, size = 20) {
        const r = await request('/v1/user/gold-coin-increase-decrease-record', { body: { page, size } })
        assertOk(r)
        return r.json?.data?.records || r.json?.data?.list || []
      },
      /** 拉黑/取消拉黑用户 */
      async setBlackList(userId: string, isAdd: boolean) {
        return assertOk(await request('/v1/community/set-black-list', { body: { userId, isAdd: isAdd ? 1 : 0 } }))
      },
      /** 黑名单列表 */
      async getBlackList(page = 1, size = 50) {
        const r = await request('/v1/community/black-list', { body: { page, size } })
        assertOk(r)
        return r.json?.data?.list || r.json?.data?.users || []
      },
      /** 同意入群邀请/申请 */
      async agreeGroupInvite(inviteId: string) {
        return assertOk(await request('/v1/group/agree-invite', { body: { inviteId } }))
      },
      /** 移除群机器人 */
      async removeGroupBot(groupId: string, botId: string) {
        return assertOk(await request('/v1/group/remove-bot', { body: { groupId, botId } }))
      },
      /** 设置/取消群管理员（userLevel 2=管理员 0=普通） */
      async setManageSetting(groupId: string, userId: string, userLevel: number) {
        return assertOk(await request('/v1/group/manage-setting', { body: { groupId, userId, userLevel } }))
      },
      /** 群消息自动删除时长（秒，0=关） */
      async editAutoDeleteMessage(groupId: string, days: number) {
        return assertOk(await request('/v1/group/edit-auto-delete-message', { body: { groupId, autoDeleteMessage: days } }))
      },
      async setGroupDiskUpload(groupId: string, denied: boolean) {
        return assertOk(await request('/v1/group/edit-stop-member-upload-group-file', { body: { groupId, stopMemberUploadGroupFile: Number(denied) } }))
      },
      /** 群口令（仅群主） */
      async editGroupKeyword(groupId: string, keyword: string) {
        return assertOk(await request('/v1/group/edit-group-keyword', { body: { groupId, keyword } }))
      },
      /** 全局搜索（人/群/机器人/帖子混合结果） */
      async homeSearch(word: string) {
        const r = await request('/v1/search/home-search', { body: { word } })
        assertOk(r)
        return r.json?.data || {}
      },
      /** 按 msgId 拉前后一段消息（定位跳转用）；proto: seq=3 chatType=4 chatId=5 unknown=6 count=7 msgId=8 */
      async messagesAround(chatId: string, chatType: number, msgId: string, count = 20, seq = 0, { timeout = 60000, signal }: Pick<RequestOptions, 'timeout' | 'signal'> = {}) {
        const body = pb.build(Number.isSafeInteger(seq) && seq > 0 ? pb.fNum(3, seq) : null,
          pb.fNum(4, chatType), pb.fStr(5, chatId), pb.fNum(6, 0), pb.fNum(7, count), msgId ? pb.fStr(8, msgId) : null)
        const r = assertOk(await request('/v1/msg/list-message-by-mid-seq', { body, timeout, signal }))
        return pb.each(r.pb, 2).map(decodeMsg).sort((a: any, b: any) => a.ts - b.ts)
      },
      /** 收藏（他人分享的）贴纸包到自己账号 */
      async stickerAddPack(id: number) {
        return assertOk(await request('/v1/sticker/add', { body: { id } }))
      },
      /** 收藏贴纸包排序：[{id, sort}] */
      async stickerSort(items: Array<{ id: number; sort: number }>) {
        return assertOk(await request('/v1/sticker/sort', { body: { sort: items } }))
      },
      /** 群网盘重命名 */
      /** 群盘重命名：官方请求体 { id, objectType, name }（此前字段全错导致接口报错） */
      async diskRename(fileId: number, objectType: number, name: string) {
        return assertOk(await request('/v1/disk/rename', { body: { id: fileId, objectType, name } }))
      },
      /** 「发现」页：推荐分区列表 */
      async recommendCategories() {
        const r = await request('/v1/user/recommend-category-list', { body: { appChannel: 'default' } })
        assertOk(r)
        return (r.json?.data?.categories || r.json?.data?.list || []).map((c: any) => {
          const name = typeof c === 'string' ? c : c.name || c.categoryName || c.category || String(c.id)
          return { id: name, name }
        })
      },
      /** 「发现」页：分区内推荐群/机器人 */
      async recommendList(categoryId: number | string) {
        const r = await request('/v1/user/recommend-list', { body: { category: String(categoryId), keyword: '', size: 30, page: 1 } })
        assertOk(r)
        return (r.json?.data?.groupList || r.json?.data?.list || []).map((x: any) => ({ ...x, id: String(x.chatId || x.id), name: x.nickname || x.name, avatar: x.avatarUrl || x.avatar, chatType: 2 }))
      },
      /** 「发现」页：推荐机器人 */
      async recommendBots() {
        const r = await request('/v1/user/recommend', { body: {} })
        assertOk(r)
        return (r.json?.data?.botList || r.json?.data?.list || r.json?.data?.bots || []).map((x: any) => ({ ...x, id: String(x.chatId || x.id), name: x.nickname || x.name, avatar: x.avatarUrl || x.avatar, chatType: 3 }))
      },
      /** 举报用户/群/机器人（/v1/report/create） */
      async report(chatId: string, chatType: number, chatName: string, content: string) {
        return assertOk(await request('/v1/report/create', { body: { chatId, chatType, chatName, content } }))
      },
      /** 创建分享（含群二维码图 imageKey + key + ts）：JSON {chatId, chatType, chatName}。
       *  ⚠️ 实测响应：shareUrl 只回裸域名 https://yhfx.jwznb.com/，完整链接要客户端用 key+ts 拼。
       *  ⚠️ assertOk 的返回值是 json body 本身（不是 request 的包装对象），
       *     取 data 必须用「先 request 再 assertOk(r)、再用 r.json」的写法——
       *     `const r = assertOk(await request(...))` 后接 r.json 会拿到 undefined（同族 4 处已修）。 */
      async shareCreate(chatId: string, chatType: number, chatName: string) {
        const r = await request('/v1/share/create', { body: { chatId, chatType, chatName } })
        assertOk(r)
        const d = r.json?.data || {}
        return { imageKey: d.imageKey || '', key: d.key || '', shareUrl: d.shareUrl || '', ts: Number(d.ts) || 0 }
      },
      async shareInfo(key: string, ts: string) {
        const r = await request('/v1/share/info', { body: { key, ts } })
        assertOk(r)
        return r.json?.data?.share
      },
      /** 关注板块：{ baId, followSource=2 }（Yhchat 实测形态） */
      async followBoard(baId: number) {
        return assertOk(await request('/v1/community/ba/user-follow-ba', { body: { baId, followSource: 2 } }))
      },
      /** 取消关注板块：{ baId } */
      async unfollowBoard(baId: number) {
        return assertOk(await request('/v1/community/ba/user-unfollow-ba', { body: { baId } }))
      },

      /** This endpoint replaces settings. Read the current snapshot before encoding the complete protobuf. */
      async editGroup(groupId: string, patch: Record<string, any>) {
        const current = await api.groupInfo(groupId)
        const next = { ...current, ...patch }
        const body = pb.build(pb.fStr(2, groupId), pb.fStr(3, next.name || ''),
          pb.fStr(4, next.introduction || ''), pb.fStr(5, next.avatar || ''),
          pb.fNum(6, Number(!!next.joinFree)), pb.fNum(7, Number(!!next.readHistory)),
          pb.fStr(8, next.category || ''), pb.fNum(9, Number(next.categoryId) || 0),
          pb.fNum(10, Number(!!next.isPrivate)), pb.fNum(11, Number(!!next.hideMembers)))
        return assertOk(await request('/v1/group/edit-group', { body }))
      },

      /* ================= 群标签 ================= */

      // size 默认给大一点：云湖群标签可以很多（这个群就有 50+），
      // 之前默认 50 只取到第一页，新建的标签会“看不见”
      async listTags(groupId: string, { size = 200, page = 1, tag = '', timeout = 60000 } = {}) {
        const r = await request('/v1/group-tag/list', { body: { groupId, size, page, tag }, timeout })
        assertOk(r)
        return (r.json?.data?.list || []) as any[]
      },

      async createTag(groupId: string, tag: string, color = '#2196F3', desc = '') {
        return assertOk(await request('/v1/group-tag/create', { body: { groupId, tag, color, desc, sort: 0 } }))
      },

      /** 删除标签：**只需要 id**（之前多传了 groupId，接口会失败） */
      async deleteTag(_groupId: string, id: number) {
        return assertOk(await request('/v1/group-tag/delete', { body: { id } }))
      },

      /** 编辑标签：{ id, groupId, tag, color, desc, sort } */
      async editTag(groupId: string, id: number, patch: Record<string, any>) {
        return assertOk(await request('/v1/group-tag/edit', { body: { id, groupId, ...patch } }))
      },

      /** 给用户打标签：{ userId, tagGroupId } */
      async relateTag(userId: string, tagGroupId: number) {
        return assertOk(await request('/v1/group-tag/relate', { body: { userId, tagGroupId } }))
      },

      /** 取消标签：{ userId, tagGroupId } */
      async relateTagCancel(userId: string, tagGroupId: number) {
        return assertOk(await request('/v1/group-tag/relate-cancel', { body: { userId, tagGroupId } }))
      },

      /**
       * 某个标签绑定了哪些用户。
       * TagMemberRequest{ data=2{size,page}, group_id=3, tag_id=4 } → ListMemberResponse
       */
      async tagMembers(groupId: string, tagId: number, { size = 100, page = 1 } = {}) {
        const data = pb.build(pb.fNum(1, size), pb.fNum(2, page))
        const body = pb.build(pb.fBytes(2, data), pb.fStr(3, groupId), pb.fNum(4, tagId))
        const r = assertOk(await request('/v1/group-tag/members', { body }))
        return pb.each(r.pb, 2).map(d => {
          const info = pb.msg(d, 2)
          return { id: pb.str(info, 1), name: pb.str(info, 2), avatar: pb.str(info, 4) }
        })
      },

      /* ================= 个人信息 ================= */

      /**
       * 获取自身个人资料。
       * 注意：这个接口的返回是 **data.data 双层嵌套**：
       *   { code:1, data:{ data:{ id, userId, introduction, gender, birthday,
       *                          province, city, district, locationCode } } }
       */
      async getMyProfile() {
        const r = await request('/v1/user/get-user-data', { body: {} })
        assertOk(r)
        return r.json?.data?.data || {}
      },

      /**
       * 保存个人资料（JSON，字段就是一套扁平字段）：
       *   introduction / gender(1男 2女 3其他) / birthday(秒级时间戳)
       *   province / city / district / locationCode
       */
      async saveMyProfile(data: Record<string, any>) {
        const body = {
          introduction: data.introduction ?? '',
          gender: Number(data.gender ?? 3),
          birthday: Number(data.birthday ?? 0),
          province: data.province ?? '',
          city: data.city ?? '',
          district: data.district ?? '',
          locationCode: data.locationCode ?? '',
        }
        return assertOk(await request('/v1/user/save-user-data', { body }))
      },

      /**
       * 改昵称。proto: EditNicknameRequest { string name = 3 }  ← 字段是 3！
       * （之前写成 1，服务端直接忽略，所以怎么都改不了）
       */
      async editNickname(name: string) {
        const r = await request('/v1/user/edit-nickname', { body: pb.build(pb.fStr(3, name)) })
        return assertOk(r)
      },

      /**
       * 改头像。proto: EditAvatarRequest { string url = 2 }  ← 字段 2，且要**完整 URL**
       * （之前写成 1 且传的是 key，所以也不生效）
       */
      async editAvatar(url: string) {
        const r = await request('/v1/user/edit-avatar', { body: pb.build(pb.fStr(2, url)) })
        return assertOk(r)
      },


      /**
       * 获取任意用户信息（含注册时间/在线天数/VIP/勋章/IP归属地等）。
       * proto: GetUserRequest { string id = 2 }
       */
      async getUser(id: string, { timeout = 60000, signal = undefined as AbortSignal | undefined } = {}) {
        const r = assertOk(await request('/v1/user/get-user', { body: pb.build(pb.fStr(2, id)), timeout, signal }))
        const d = pb.msg(r.pb, 2)
        const p = pb.msg(d, 19)
        return {
          id: pb.str(d, 1),
          name: pb.str(d, 2),
          nameId: pb.num(d, 3),
          avatar: pb.str(d, 4),
          avatarId: pb.num(d, 5),
          medalCount: pb.list(d, 6).length,
          registerTime: pb.str(d, 7),
          doNotDisturb: pb.bool(d, 8),
          noDisturb: pb.bool(d, 8), pinned: pb.bool(d, 17),
          banId: pb.num(d, 9),
          banUntil: pb.num(d, 10),
          onlineDay: pb.num(d, 11),
          continuousOnlineDay: pb.num(d, 12),
          isVip: pb.bool(d, 13),
          vipExpired: pb.num(d, 14),
          vipStatus: pb.num(d, 15),
          isBlocked: pb.bool(d, 16),
          profile: {
            introduction: pb.str(p, 2),
            gender: pb.num(p, 3),
            birthday: pb.num(p, 4),
            city: pb.str(p, 5),
            district: pb.str(p, 6),
            address: pb.str(p, 7),
          },
          ipGeo: pb.str(d, 20),
          banReason: pb.str(d, 21),
        }
      },

      async dismiss(chatId) {
        return request('/v1/conversation/dismiss-notification', { body: { chatId } })
      },

      /** A2UI 表单/按钮动作回报 */
      async a2uiFormReport({ msgId, senderId, chatType, chatId, actionName, sourceComponentId, formContext, interactionJson }) {
        const r = await request('/v1/msg/a2ui-form-report', {
          body: { msgId, senderId, chatType, chatId, actionName, sourceComponentId, formContext, interactionJson },
          timeout: 12000,
        })
        const confirmed = assertOk(r)
        if (!r.json && pb.num(pb.msg(r.pb, 1), 2) !== 1) throw new Error('服务器未确认收到卡片操作')
        return confirmed
      },

      /** 普通按钮消息回报 */
      async buttonReport({ chatId, chatType, msgId, senderId, value }) {
        const body = pb.build(
          pb.fStr(2, msgId), pb.fNum(3, chatType), pb.fStr(4, chatId),
          pb.fStr(5, senderId), pb.fStr(6, value ?? ''),
        )
        const result = await request('/v1/msg/button-report', { body, timeout: 12000 })
        const confirmed = assertOk(result)
        if (!result.json && pb.num(pb.msg(result.pb, 1), 2) !== 1) throw new Error('服务器未确认收到点击')
        return confirmed
      },
    }

    ctx.set('api', api)
    ctx.logger?.info(`api 服务已就绪 → ${base}`)
  },
}

/** 生成 32 位 hex 消息 ID（对齐 uuid4().hex）
 *  注意：crypto.randomUUID 只在安全上下文可用，http 页面下要用 getRandomValues 兜底 */
function newMsgId() {
  const bytes = new Uint8Array(16)
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes)
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256)
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

/** protobuf MsgData -> 统一消息结构 */
export function decodeMsg(d) {
  const s = pb.msg(d, 2)
  return {
    id: pb.str(d, 1),
    senderId: pb.str(s, 1),
    sender: pb.str(s, 3) || pb.str(s, 1),
    avatar: pb.str(s, 4),
    senderType: pb.num(s, 2),
    // ★ 云湖把「管理员给群友设的头衔」直接塞在发送者结构里：
    //   Sender.tag(7) = repeated Tag{ id=1, group_id=2, text=3, color=4 }
    //   Sender.tag_old(6) = repeated string（旧版纯文本）
    // 之前只从 /v1/group-tag 查，所以只显示了个「管理员」，头衔全丢了。
    tags: decodeSenderTags(s),
    type: pb.num(d, 4),
    content: decodeContent(pb.raw(d, 5)),
    ts: pb.num(d, 6),
    direction: pb.str(d, 3),
    right: pb.str(d, 3) === 'right',
    seq: pb.num(d, 10),
    quoteId: pb.str(d, 9),
    recalled: pb.num(d, 8) > 0,
    edited: pb.num(d, 12) > 0,
    raw: d,
  }
}

/** 解发送者身上的头衔（Tag{id=1,group_id=2,text=3,color=4}） */
export function decodeSenderTags(sender: any) {
  const out = pb.each(sender, 7).map((t: any) => ({
    id: pb.num(t, 1),
    groupId: pb.str(t, 2),
    text: pb.str(t, 3),
    color: pb.str(t, 4) || '#888888',
  })).filter((t: any) => t.text)
  // 兜底：旧版的纯文本 tag_old(6)
  if (!out.length) {
    for (const b of pb.list(sender, 6)) {
      try { out.push({ id: 0, groupId: '', text: new TextDecoder().decode(b), color: '#888888' }) } catch { /* 忽略 */ }
    }
  }
  return out
}

export { encodeContent, decodeContent, newMsgId, CONTENT_FIELD }
