import { vectorIcons } from './vector'
import { candidates, resetGesture } from './gestures'
import { resUrl } from '../../core/res'
import {
  computed,
  shallowRef,
  reactive,
  watch,
  watchEffect,
  nextTick,
  ref,
  markRaw,
} from 'vue'
import { compose, hasRules } from './model'
import { evaluate, styles, palette, sample, safe } from './values'
import { player } from './motion'

const parts = {
  bubble: '.bubble',
  avatar: '.av',
  nickname: '.who',
  time: '.t',
  meta: '.meta',
  tags: '.mtags,.msg-tags',
  quote: '.quote',
  attachment: '.file-attachment',
  image: '.bubble img',
  video: '.bubble video',
  audio: '.bubble audio,.voice',
  html: '.html-message',
  markdown: '.rich:not(.html-message)',
  a2ui: '.a2ui',
  body: '.msg-wrap',
  status: '.flag',
}
const reserved = [
  'workspace',
  'navigation',
  'chat-main',
  'chat-page',
  'page-area',
  'chat-header',
  'messages',
  'composer',
  'conversations',
  'statusbar',
]
function iconObject(i: any, low: boolean) {
  const create = (name: string) =>
    document.createElementNS('http://www.w3.org/2000/svg', name)
  const svg = create('svg')
  svg.setAttribute('viewBox', i.viewBox || '0 0 24 24')
  svg.setAttribute('width', '1em')
  svg.setAttribute('height', '1em')
  svg.setAttribute('aria-hidden', 'true')
  for (const p of i.paths) {
    const path = create('path')
    for (const [k, v] of Object.entries({
      d: p.d,
      fill: p.fill || 'currentColor',
      stroke: p.stroke || 'none',
      'stroke-width': p.width || 1,
    }))
      path.setAttribute(k, String(v))
    if (!low && p.to) {
      const morph = create('animate')
      morph.setAttribute('attributeName', 'd')
      morph.setAttribute('values', p.d + ';' + p.to)
      morph.setAttribute('dur', (p.duration || 220) + 'ms')
      morph.setAttribute('fill', 'freeze')
      path.append(morph)
    }
    svg.append(path)
  }
  return svg
}
export function bindNativeControls(
  ctx: any,
  live: Map<string, any>,
  enabled: () => boolean,
  source: () => any[],
  authorized: (owner: string, op: string) => Promise<boolean>,
  recover: (error: string) => void,
) {
  let vectors: ReturnType<typeof vectorIcons>
  const preview = shallowRef<any[]>(),
    error = ref('')
  const config = computed(() => {
    if (!enabled()) return
    const list = preview.value ?? source()
    return list.some(hasRules) ? compose(list) : undefined
  })
  const app = reactive<any>({
    windowWidth: innerWidth,
    windowHeight: innerHeight,
    isFocused: document.hasFocus(),
    isFullscreen: !!document.fullscreenElement,
    theme: document.documentElement.dataset.theme || 'light',
  })
  const simulate = reactive({ width: 0, theme: '' })
  const effectiveWidth = () =>
    (preview.value && simulate.width) || app.windowWidth
  const effectiveTheme = () => (preview.value && simulate.theme) || app.theme
  const global = reactive<any>({}),
    back: string[] = [],
    previous = ref(''),
    media = matchMedia('(prefers-reduced-motion:reduce)')
  const low = () =>
    media.matches ||
    config.value?.accessibility?.reduceMotion ||
    config.value?.accessibility?.lowPower ||
    navigator.hardwareConcurrency <= 2
  const lookup = (k: string) => live.get(k)?.el
  const motion = player(
    () => config.value,
    lookup,
    low,
    (el, event, key, progress) => {
      const e = sessions.get(el)
      if (!e) return
      if (event === 'progress') {
        e.values['animation.progress'] = progress
        return
      }
      e.values['animation.name'] = key
      fire(e, 'animation.' + event)
    },
  )
  const native = new Map<HTMLElement, any>(),
    sessions = new Map<HTMLElement, any>(),
    cleanup = new AbortController(),
    timers = new Set<any>()
  let current: AbortController,
    observer: IntersectionObserver,
    version = 0
  function fail(e: any) {
    error.value = String(e?.message || e).slice(0, 250)
    console.warn('[UI]', error.value)
  }
  const nodes = computed(() => {
    const c = config.value
    if (!c) return []
    const all = { ...c.nodes }
    for (const v of c.variants)
      if (
        (v.minWidth ?? 0) <= effectiveWidth() &&
        effectiveWidth() <= (v.maxWidth ?? Infinity)
      )
        Object.assign(all, v.components)
    return Object.entries<any>(all).map(([k, v]) => ({
      ...v,
      id: k,
      target: v.target || k,
    }))
  })
  const groups = computed(() =>
    nodes.value
      .filter(
        (n) => n.group && !reserved.includes(n.id) && n.id.startsWith('group:'),
      )
      .map((n) => n.id),
  )
  const bindings = computed(() => {
    const map = new Map<string, any[]>()
    for (const n of nodes.value) {
      if (!map.has(n.target)) map.set(n.target, [])
      map.get(n.target).push(n)
    }
    return map
  })
  function scope(entry: any) {
    const c = config.value,
      raw = entry.data.value || {},
      m = raw.msg,
      conv = raw.c || ctx.chat?.state?.current,
      s: any = Object.create(null)
    for (const k in app)
      Object.defineProperty(s, 'app.' + k, {
        enumerable: true,
        get: () =>
          k === 'theme'
            ? effectiveTheme()
            : k === 'windowWidth'
              ? effectiveWidth()
              : app[k],
      })
    s['navigation.currentPage'] = ctx.console?.state?.currentPage
    s['navigation.previousPage'] = previous.value
    if (conv) {
      s['conversation.current'] = conv.id
      s['conversation.type'] = conv.type
      s['conversation.pinned'] = conv.pinned ?? ctx.chat?.isPinned?.(conv.id)
      s['conversation.muted'] = conv.noDisturb ?? ctx.chat?.isMuted?.(conv.id)
      s['conversation.unread'] = conv.unread || 0
    }
    if (m) {
      const f = raw.flow || {},
        a = !!f.joined,
        b = !!f.next
      const fields = {
        senderId: m.senderId,
        role: raw.role,
        isSelf: !!m.right,
        type: m.type,
        status: m.failed
          ? 'failed'
          : m.sending || m.pending
            ? 'sending'
            : 'sent',
        isFirst: !a && b,
        isMiddle: a && b,
        isLast: a && !b,
        isSingle: !a && !b,
        samePrevious: !!f.samePrevious,
        sameNext: !!f.sameNext,
        previousGap: f.previousGap,
        nextGap: f.nextGap,
        isSelected: !!raw.selected,
        isHighlighted: !!raw.highlighted,
        isRecalled: !!m.recalled,
        isEdited: !!m.edited,
        hasAttachments: !!raw.media,
        hasEmoji: !!raw.emoji,
        hasReply: !!(m.quoteId || m.content?.quote_msg_id),
        hasTags: !!raw.tags,
        isQuoted: !!f.quoted,
      }
      for (const k in fields) s['message.' + k] = fields[k]
    }
    for (const [prefix, obj] of Object.entries({
      token: c.tokens,
      state: global,
      local: entry.local,
      composer:
        entry.id.startsWith('composer') || entry.id === 'send-button'
          ? composer.value
          : undefined,
    }))
      for (const k in obj as any)
        if (typeof obj[k] !== 'function') s[prefix + '.' + k] = obj[k]
    Object.assign(s, entry.values)
    for (const k in c.palettes)
      s['palette.' + k] =
        c.palettes[k][effectiveTheme() === 'dark' ? 'dark' : 'light']
    for (const k in c.dynamicColors) {
      const d = c.dynamicColors[k],
        seed = entry.colors[k] || d.seed
      const p = palette(seed, effectiveTheme() === 'dark', d.oled)
      s['color.' + k] = d.source === 'system' ? 'AccentColor' : seed
      for (const role in p) s['color.' + k + '.' + role] = p[role]
    }
    for (const [key, table] of Object.entries({
      condition: c.conditions,
      binding: c.bindings,
    }))
      for (const k in table as any) s[key + '.' + k] = evaluate(table[k], s)
    return s
  }
  // Cache numeric scroll positions only; chat history remains host-managed.
  const positions = new Map<string, [number, number]>()
  function remember(entry: any) {
    if (!entry.scrollKey) return
    positions.delete(entry.scrollKey)
    positions.set(entry.scrollKey, [entry.el.scrollLeft, entry.el.scrollTop])
    if (positions.size > 64) positions.delete(positions.keys().next().value)
  }
  function restore(entry: any) {
    const pair = positions.get(entry.scrollKey)
    if (!pair) return
    const el = entry.el
    let n = 0
    const retry = () => {
      if (sessions.get(el) !== entry || entry.userScrolled) return
      el.scrollLeft = pair[0]
      el.scrollTop = pair[1]
      if (
        (el.scrollHeight - el.clientHeight < pair[1] ||
          el.scrollWidth - el.clientWidth < pair[0]) &&
        ++n < 10
      )
        entry.retry = setTimeout(retry, 60)
    }
    nextTick(retry)
  }
  const imageCache = new Map<string, HTMLImageElement>()
  function localImage(src: string) {
    if (!src) return
    const url = resUrl(src)
    if (!/^\/res\/|^blob:|^data:image\//.test(url)) return
    if (!imageCache.has(url)) {
      const img = new Image()
      img.src = url
      if (imageCache.size >= 16)
        imageCache.delete(imageCache.keys().next().value)
      imageCache.set(url, img)
    }
    return imageCache.get(url)
  }
  const parents = reactive(new Map<string, string>())
  function portal(id: string) {
    return parents.get(id)
  }
  function attach(el: HTMLElement, id: string, data: any = {}) {
    const entry = { id, el: markRaw(el), data: shallowRef(data) }
    native.set(el, entry)
    if (config.value) mount(entry)
    return () => {
      if (native.get(el) === entry) {
        unmount(el)
        native.delete(el)
      }
    }
  }
  function update(el: HTMLElement, data: any) {
    const entry = native.get(el)
    if (entry) entry.data.value = data
  }
  function unmount(el: HTMLElement) {
    const e = sessions.get(el)
    if (!e) return
    for (const [key, p] of pointers) if (p.list.includes(e)) releasePoint(key)
    clearTimeout(e.retry)
    if (el.isConnected) remember(e)
    observer?.unobserve(el)
    motion.visible(el, true)
    motion.stop(el)
    for (const n of e.vectorNodes || []) vectors?.remove(n)
    e.stop()
    e.undo()
    e.split?.()
    if (e.panel) el.hidden = e.originalHidden
    sessions.delete(el)
    parents.delete(e.id)
  }
  function mount(base: any) {
    const { el, id } = base,
      c = config.value
    if (!c || sessions.has(el) || el.closest('[data-ui-editor]')) return
    if (
      id !== 'message' &&
      !c.targets.has(id) &&
      !c.navigation?.rememberScroll?.includes(id) &&
      !c.rules.some((r) => r.target === id) &&
      !Object.values<any>(c.actions || {}).some((steps) =>
        steps.some((s) => s.target === id),
      )
    )
      return
    const entry: any = {
      ...base,
      originalHidden: el.hidden,
      values: reactive<any>({
        'pointer.isHovering': false,
        'gesture.progress': 0,
      }),
      local: reactive({}),
      colors: reactive({}),
      undo: () => {},
    }
    sessions.set(el, entry)
    for (const [key, m] of Object.entries<any>(c.machines || {}))
      if (m.target === id) entry.values['machine.' + key] = m.initial
    if (
      c.navigation?.rememberScroll?.includes(id) &&
      id.startsWith('page:') &&
      id.endsWith(':body')
    ) {
      entry.scrollKey = id
      restore(entry)
    }
    if (id === 'message') observer?.observe(el)
    const targets = id === 'message' ? { message: '', ...parts } : { [id]: '' }
    let old: any,
      initial = true
    entry.stop = watchEffect(
      () => {
        try {
          const s = scope(entry)

          const changes = new Map<HTMLElement, any>(),
            undo: Function[] = []
          let parent = '',
            split: any
          for (const [part, selector] of Object.entries(targets)) {
            const rules = bindings.value.get(part)
            if (!rules) continue
            for (const rule of rules) {
              if (rule.when != null && !evaluate(rule.when, s)) continue
              if (rule.split && part === id) split = rule.split
              if (rule.parent && part === id) parent = rule.parent
              for (const node of (selector
                ? el.querySelectorAll(selector)
                : [el]) as any) {
                let obj = changes.get(node)
                if (!obj) {
                  obj = { style: {} }
                  changes.set(node, obj)
                }
                const material =
                  (low() && c.fallbacks?.[rule.material]) ||
                  c.materials?.[rule.material]
                Object.assign(
                  obj.style,
                  styles(material, s),
                  styles(rule.style, s),
                )
                if (rule.visible != null && !evaluate(rule.visible, s))
                  obj.style.display = 'none'
                if (rule.image && !c.resources?.[rule.image])
                  Object.assign(obj.style, styles(c.fallbacks?.[rule.image], s))
                if (
                  rule.image &&
                  c.resources?.[rule.image]?.startsWith('data:image/')
                )
                  obj.style.backgroundImage =
                    'url("' + c.resources[rule.image] + '")'
                if (rule.autoGrow) obj.grow = rule.autoGrow
                if (rule.placeholder != null)
                  obj.placeholder = String(
                    evaluate(rule.placeholder, s) ?? '',
                  ).slice(0, 128)
                if (rule.icon) {
                  obj.icon = rule.icon
                  obj.lottie = undefined
                }
                if (rule.lottie) {
                  obj.icon = undefined
                  obj.lottie = rule.lottie
                  obj.loop = !!rule.loop
                }
                if (rule.tail) obj.tail = rule.tail
                if (rule.dragRegion) obj.drag = true
              }
            }
          }
          if (parent) parents.set(id, parent)
          else parents.delete(id)
          const flip = c.rules.find(
            (r) =>
              r.target === id &&
              r.event === 'layout' &&
              (r.when == null || evaluate(r.when, s)),
          )
          const before = flip && !initial ? el.getBoundingClientRect() : null
          for (const n of entry.vectorNodes || [])
            if (!changes.get(n)?.lottie || low()) vectors?.remove(n)
          entry.vectorNodes = []
          entry.undo()
          if (split !== entry.splitSpec) {
            entry.split?.()
            entry.splitSpec = split
            if (split) entry.split = splitter(el, split)
          }
          for (const [node, o] of changes) {
            const set = (k: string, v: string) => {
              const name = k.replace(/[A-Z]/g, (x) => '-' + x.toLowerCase()),
                a = node.style.getPropertyValue(name),
                p = node.style.getPropertyPriority(name)
              node.style.setProperty(name, v, 'important')
              const applied = node.style.getPropertyValue(name)
              undo.push(() => {
                if (node.style.getPropertyValue(name) === applied)
                  node.style.setProperty(name, a, p)
              })
            }
            if (o.style.opacity === '0') o.style.pointerEvents = 'none'
            if (o.style.zIndex)
              o.style.zIndex = String(
                Math.max(-1, Math.min(500, Number(o.style.zIndex) || 0)),
              )
            for (const k in o.style) set(k, o.style[k])
            if (o.drag && !node.matches('input,button,textarea')) {
              node.setAttribute('data-tauri-drag-region', '')
              undo.push(() => node.removeAttribute('data-tauri-drag-region'))
            }
            if (o.grow && node instanceof HTMLTextAreaElement) {
              const css = getComputedStyle(node)
              const extra =
                css.boxSizing === 'border-box'
                  ? [
                      'paddingTop',
                      'paddingBottom',
                      'borderTopWidth',
                      'borderBottomWidth',
                    ].reduce((n, k) => n + (parseFloat(css[k]) || 0), 0)
                  : 0
              const height = (rows: number) =>
                'calc(' + rows + 'lh + ' + extra + 'px)'
              set('minHeight', height(o.grow.minRows))
              set('maxHeight', height(o.grow.maxRows))
              if (
                !node.classList.contains('has-manual-height') &&
                CSS.supports('field-sizing', 'content')
              ) {
                set('height', 'auto')
                set('fieldSizing', 'content')
              }
              set('overflowY', 'auto')
            }
            if (o.placeholder != null && node instanceof HTMLTextAreaElement) {
              const p = node.placeholder
              node.placeholder = o.placeholder
              undo.push(() => (node.placeholder = p))
            }
            if (o.lottie && !low() && vectors) {
              vectors.set(node, c.lotties[o.lottie], o.loop)
              entry.vectorNodes.push(node)
            }
            if (o.icon) {
              const orig = node.querySelector('svg')
              if (orig) {
                const icon = iconObject(c.icons[o.icon], low()),
                  prev = orig.style.display
                orig.style.display = 'none'
                orig.after(icon)
                undo.push(() => {
                  orig.style.display = prev
                  icon.remove()
                })
              }
            }
            if (o.tail) {
              const t = o.tail,
                tip = document.createElement('span')
              if (getComputedStyle(node).position === 'static')
                set('position', 'relative')
              Object.assign(tip.style, {
                position: 'absolute',
                pointerEvents: 'none',
                bottom: 0,
                [t.side]: -t.width + 'px',
                width: t.width + 'px',
                height: t.height + 'px',
                background: 'inherit',
                clipPath: safe(t.path || 'polygon(0 100%,100% 0,100% 100%)'),
                transform: t.side === 'right' ? 'scaleX(-1)' : '',
              })
              node.append(tip)
              undo.push(() => tip.remove())
            }
          }
          entry.undo = () => {
            for (const f of undo.reverse()) f()
          }
          if (before)
            nextTick(() => {
              if (sessions.get(el) === entry)
                void motion.play(el, flip.animation, s, before)
            })
          if (!initial && id === 'message') {
            for (const [k, event] of [
              ['isSelected', 'selected'],
              ['isHighlighted', 'highlighted'],
              ['isRecalled', 'recalled'],
              ['isEdited', 'edited'],
            ]) {
              if (
                s['message.' + k] !== old['message.' + k] &&
                (s['message.' + k] || k === 'isSelected')
              )
                fire(
                  entry,
                  'message.' + (s['message.' + k] ? event : 'unselected'),
                )
            }
            if (s['message.status'] !== old['message.status'])
              fire(entry, 'message.status')
            if (s['message.isSingle'] !== old['message.isSingle'])
              fire(entry, 'message.group')
          }
          old = s
          initial = false
        } catch (e) {
          fail(e)
          queueMicrotask(() => {
            if (config.value === c) {
              if (preview.value) preview.value = undefined
              else recover(error.value)
            }
          })
        }
      },
      { flush: 'post' },
    )
    nextTick(() => {
      if (sessions.get(el) !== entry) return
      fire(entry, 'mount')
      for (const k in c.dynamicColors) {
        const d = c.dynamicColors[k]
        const conv = entry.data.value.c || ctx.chat?.state?.current
        const img =
          d.source === 'sender'
            ? el.querySelector('.av')
            : d.source === 'conversation'
              ? localImage(conv?.avatar)
              : d.source === 'background'
                ? localImage(ctx.charbg?.bgUrlOf?.(conv?.id))
                : null
        if (img)
          sample(img, d.samples).then((x) => {
            if (x && sessions.get(el) === entry) entry.colors[k] = x
          })
      }
    })
  }
  const composer = shallowRef<any>()
  const dialogs = new Set<HTMLDialogElement>()
  async function act(entry: any, steps: any[], event: any, ownerId: string) {
    const gen = version,
      owner = ctx.auth.state.user?.id,
      chat = ctx.chat,
      cur = chat?.state.current,
      { msg, c } = entry.data.value
    const valid = () =>
      gen === version &&
      enabled() &&
      owner === ctx.auth.state.user?.id &&
      sessions.get(entry.el) === entry &&
      chat?.state.current === cur &&
      msg === entry.data.value.msg &&
      c === entry.data.value.c
    for (const step of steps) {
      if (step.delay)
        await new Promise<void>((resolve) => {
          const finish = () => {
              timers.delete(finish)
              clearTimeout(t)
              resolve()
            },
            t = setTimeout(finish, step.delay)
          timers.add(finish)
        })
      if (!valid()) return
      const s = scope(entry),
        op = step.do,
        key = step.key,
        value = evaluate(step.value, s),
        el = step.target ? lookup(step.target) : entry.el
      if (step.when != null && !evaluate(step.when, s)) continue
      if (op === 'cancel') return
      if (op.startsWith('state.')) {
        if (!key) continue
        const local = key.startsWith('local.'),
          obj = local ? entry.local : global,
          k = local ? key.slice(6) : key
        if (k in Object.prototype || k === 'prototype') return
        obj[k] = op === 'state.toggle' ? !obj[k] : value
        continue
      }
      if (op.startsWith('animation.')) {
        if (op === 'animation.play') await motion.play(el, key, s)
        else motion.control(el, key, op.slice(10))
        continue
      }
      if (
        !event?.isTrusted ||
        preview.value ||
        !ownerId ||
        !navigator.userActivation?.isActive ||
        ctx.uiSystem?.state.editing ||
        document.querySelector('dialog[open]:not([data-ui-owned]),.dlg-box')
      )
        return
      if (
        ![
          'click',
          'dblclick',
          'pointerup',
          'keydown',
          'contextmenu',
          'pointerdown',
        ].includes(event.type)
      )
        return
      if (!(await authorized(ownerId, op)) || !valid()) return
      if (
        [
          'composer.send',
          'message.recall',
          'conversation.pin',
          'conversation.mute',
          'message.copy',
        ].includes(op)
      ) {
        if (
          !(await ctx.ui?.confirm?.(
            '允许组件执行操作？',
            op + ' · ' + (c?.name || cur?.name || ''),
          )) ||
          !valid() ||
          !(await authorized(ownerId, op)) ||
          !valid()
        )
          return
      }
      if (op.startsWith('message.')) {
        if (!msg || !chat.state.messages.some((m) => m.id === msg.id)) return
        if (op === 'message.jump')
          await chat.locate(
            cur,
            msg.quoteId || msg.content?.quote_msg_id || msg.id,
          )
        else {
          const id = op.replace('message.', 'msg.')
          const item = chat.menuOf('message', { msg }).find((i) => i.id === id)
          if (item && !item.disabled)
            await chat.run(id, {
              msg,
              chat: cur,
              ids: chat.state.selected.slice(),
            })
        }
      } else if (op === 'chat.open' && c) {
        await chat.open(c)
        ctx.console.goto('/')
      } else if (op === 'chat.close') chat.close()
      else if (op === 'chat.search') ctx.group?.setDockTab('search')
      else if (
        op === 'group.openSettings' &&
        cur &&
        !ctx.group?.state.panelOpen
      )
        ctx.group?.toggle()
      else if (op === 'profile.open' && msg) entry.data.value.profile()
      else if (op === 'conversation.openMenu' && c) entry.data.value.menu(event)
      else if (op === 'conversation.markRead' && c) chat.markRead(c)
      else if (op === 'conversation.pin' && c) await chat.togglePin(c.id)
      else if (op === 'conversation.mute' && c) await chat.toggleMute(c.id)
      else if (op === 'composer.openEmoji') ctx.stickers?.open()
      else if (op.startsWith('composer.'))
        await composer.value?.[op.slice(9)]?.()
      else if (op.startsWith('navigation.')) {
        const path = op === 'navigation.back' ? back.pop() : value
        if (path && ctx.console.pages.some((p) => p.path === path)) {
          goingBack = op === 'navigation.back'
          ctx.console.goto(path)
        }
      } else if (op.startsWith('panel.') && el) {
        const t = sessions.get(el)
        if (t) {
          t.values['panel.expanded'] = op === 'panel.expand'
          el.hidden = op === 'panel.collapse'
          t.panel = true
        }
      } else if (op === 'dialog.close') {
        for (const d of dialogs) d.close()
      } else if (op === 'dialog.open' && !dialogs.size) {
        const d = document.createElement('dialog'),
          b = document.createElement('button')
        d.dataset.uiOwned = ''
        d.textContent = 'UI 组件 · ' + String(value)
        b.textContent = '关闭'
        b.onclick = () => d.close()
        d.append(b)
        dialogs.add(d)
        d.onclose = () => {
          d.remove()
          dialogs.delete(d)
        }
        document.body.append(d)
        d.showModal()
      }
    }
  }
  function fire(entry: any, name: string, event?: any, extra: any = {}) {
    const c = config.value
    if (!c || !entry || sessions.get(entry.el) !== entry) return false
    const changed = extra.changed || new Set()
    for (const r of extra.only ? [extra.only] : c.rules) {
      if (
        r.target !== entry.id ||
        r.event !== name ||
        (r.direction && r.direction !== extra.direction) ||
        (r.key && r.key !== extra.key) ||
        (r.button != null && r.button !== (extra.button ?? event?.button)) ||
        (r.distance != null && extra.distance < r.distance) ||
        (r.velocity != null && extra.velocity < r.velocity) ||
        (name === 'longpress' &&
          r.duration != null &&
          r.duration !== extra.duration)
      )
        continue
      try {
        if (
          r.machine &&
          (changed.has(r.machine) ||
            entry.values['machine.' + r.machine] !== r.from)
        )
          continue
        const s = scope(entry)
        if ((r.when != null && !evaluate(r.when, s)) || evaluate(r.cancelIf, s))
          continue
        if (r.machine) {
          changed.add(r.machine)
          s['machine.' + r.machine] = entry.values['machine.' + r.machine] =
            r.to
        }
        if (r.animation) void motion.play(entry.el, r.animation, s)
        if (r.action)
          void act(
            entry,
            c.actions[r.action],
            event,
            c.owners.get(r) === c.owners.get(c.actions[r.action])
              ? c.owners.get(r)
              : '',
          ).catch(fail)
        extra.matched = true
        if (r.consume) {
          event?.preventDefault?.()
          event?.stopImmediatePropagation?.()
          return true
        }
      } catch (e) {
        fail(e)
      }
    }
    return false
  }
  function notify(event: string, id?: string) {
    if (!config.value?.rules.some((r) => r.event === event)) return
    const gen = version
    const dispatch = () => {
      if (gen !== version) return
      for (const entry of sessions.values()) {
        if (
          (entry.id !== 'message' &&
            config.value.rules.some(
              (r) => r.target === entry.id && r.event === event,
            )) ||
          (id != null &&
            entry.id === 'message' &&
            String(entry.data.value.msg?.id) === String(id)) ||
          entry.id === 'messages' ||
          entry.id === 'composer' ||
          entry.id === 'workspace'
        )
          fire(entry, event)
      }
    }
    if (event === 'message.deleted' || event === 'message.beforeSend')
      dispatch()
    else nextTick(dispatch)
  }
  const pointers = new Map<number, any>(),
    scrolls = new Map<any, any>()
  let goingBack = false
  const on = (
    target: any,
    type: string,
    f: any,
    signal: AbortSignal = cleanup.signal,
  ) =>
    target.addEventListener(type, f, { capture: true, signal, passive: false })
  let blockedClick: any
  function releasePoint(id: number) {
    const p = pointers.get(id)
    if (!p) return
    pointers.delete(id)
    for (const t of p.timeouts) clearTimeout(t)
    for (const entry of p.list) resetGesture(entry)
    if (p.capture?.hasPointerCapture(id)) p.capture.releasePointerCapture(id)
  }
  function clearPoints() {
    for (const k of pointers.keys()) releasePoint(k)
    blockedClick = undefined
  }
  function listen(c: any, signal: AbortSignal) {
    const path = (e: any) =>
      e
        .composedPath()
        .map((el) => sessions.get(el))
        .filter(Boolean)
    function dispatch(p: any, name: string, e: PointerEvent, info: any) {
      const meta = { ...info, button: p.button, changed: new Set() }
      for (const { rule, entry } of candidates(c.rules, p.list, name, meta)) {
        if (info.distance < (rule.threshold ?? 0)) continue
        const extra = { ...meta, only: rule, matched: false }
        const consumed = fire(entry, name, e, extra)
        if (!extra.matched) continue
        if (consumed) {
          p.consumed = true
          if (name === 'dragstart' && !p.capture && entry.el.isConnected) {
            try {
              entry.el.setPointerCapture(e.pointerId)
              p.capture = entry.el
            } catch {}
          }
        }
        if (consumed || rule.exclusive) return true
      }
      return false
    }
    const gestures = new Set(c.rules.map((r) => r.event))
    for (const name of [
      'click',
      'dblclick',
      'contextmenu',
      'pointerover',
      'pointerout',
      'focusin',
      'focusout',
      'keydown',
      'wheel',
      'scroll',
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
    ]) {
      on(
        document,
        name,
        (e: any) => {
          if (name === 'click' && blockedClick && e.detail) {
            const b = blockedClick
            blockedClick = undefined
            if (
              performance.now() - b.time < 450 &&
              (b.target === e.target ||
                b.target.contains?.(e.target) ||
                e.target.contains?.(b.target))
            ) {
              e.preventDefault()
              e.stopImmediatePropagation()
              return
            }
          }
          if (name === 'pointerdown') blockedClick = undefined
          if (e.ctrlKey && e.altKey && e.shiftKey && e.code === 'KeyR') return
          if (
            !enabled() ||
            e.isComposing ||
            e.target?.closest?.(
              '[data-ui-editor],.yh-ui-settings,.dlg-box,dialog',
            )
          ) {
            if (name === 'pointercancel' || name === 'pointerup')
              releasePoint(e.pointerId)
            return
          }
          const list = path(e),
            p = pointers.get(e.pointerId)
          if (name === 'pointercancel') {
            releasePoint(e.pointerId)
            return
          }
          if (name === 'click' && gestures.has('outside'))
            for (const entry of sessions.values())
              if (!list.includes(entry)) fire(entry, 'outside', e)
          if (name === 'pointerdown') {
            if (pointers.size >= 6 || pointers.has(e.pointerId)) clearPoints()
            const start: any = {
              origin: e.target,
              x: e.clientX,
              y: e.clientY,
              t: performance.now(),
              list,
              button: e.button,
              timeouts: [],
              cx: e.clientX,
              cy: e.clientY,
            }
            pointers.set(e.pointerId, start)
            if (pointers.size > 1) {
              for (const a of pointers.values()) {
                a.multi = true
                for (const timer of a.timeouts) clearTimeout(timer)
              }
            } else {
              const durations = new Set<number>(
                c.rules
                  .filter(
                    (r) =>
                      r.event === 'longpress' &&
                      list.some((entry) => entry.id === r.target),
                  )
                  .map((r) => r.duration || 500),
              )
              for (const duration of durations)
                start.timeouts.push(
                  setTimeout(() => {
                    if (
                      start.multi ||
                      start.dragging ||
                      start.claimed ||
                      pointers.get(e.pointerId) !== start
                    )
                      return
                    start.claimed = dispatch(start, 'longpress', e, {
                      duration,
                      distance: 0,
                      velocity: 0,
                    })
                  }, duration),
                )
            }
          }
          if (p && (name === 'pointermove' || name === 'pointerup')) {
            const x = e.clientX - p.x,
              y = e.clientY - p.y,
              distance = Math.hypot(x, y)
            const direction =
              Math.abs(x) > Math.abs(y)
                ? x > 0
                  ? 'right'
                  : 'left'
                : y > 0
                  ? 'down'
                  : 'up'
            const velocity = distance / Math.max(1, performance.now() - p.t),
              info = { direction, distance, velocity }
            p.cx = e.clientX
            p.cy = e.clientY
            const up = name === 'pointerup'
            if (distance > 6 || up)
              for (const timer of p.timeouts) clearTimeout(timer)
            if (p.multi) {
              if (!up)
                for (const entry of p.list) {
                  const other = [...pointers.values()].find(
                    (o) => o !== p && o.list.includes(entry),
                  )
                  if (!other) continue
                  entry.values['gesture.scale'] =
                    Math.hypot(p.cx - other.cx, p.cy - other.cy) /
                    Math.max(1, Math.hypot(p.x - other.x, p.y - other.y))
                  fire(entry, 'pinch', e, info)
                }
            } else if (!p.claimed) {
              const match = c.rules.find(
                (r) =>
                  p.list.some((entry) => entry.id === r.target) &&
                  ['drag', 'dragstart', 'dragend', 'swipe'].includes(r.event) &&
                  (!r.direction || r.direction === direction) &&
                  (r.button == null || r.button === p.button) &&
                  distance >= (r.threshold ?? 6),
              )
              if (match || p.dragging) {
                for (const entry of p.list) {
                  const rule = c.rules.find(
                    (r) =>
                      r.target === entry.id &&
                      ['drag', 'dragstart', 'dragend', 'swipe'].includes(
                        r.event,
                      ) &&
                      (!r.direction || r.direction === direction),
                  )
                  if (!rule) continue
                  Object.assign(entry.values, {
                    'gesture.progress': Math.min(
                      1,
                      distance / (rule.distance || 80),
                    ),
                    'gesture.x': x / (rule.damping || 1),
                    'gesture.y': y / (rule.damping || 1),
                    'gesture.velocity': velocity,
                    'gesture.direction': direction,
                  })
                }
                if (!p.dragging) {
                  p.dragging = true
                  for (const timer of p.timeouts) clearTimeout(timer)
                  dispatch(p, 'dragstart', e, info)
                }
                if (!up) dispatch(p, 'drag', e, info)
                else if (!dispatch(p, 'dragend', e, info))
                  dispatch(p, 'swipe', e, info)
              }
            }
            if (up) {
              if (p.consumed)
                blockedClick = {
                  target: p.origin || e.target,
                  time: performance.now(),
                }
              releasePoint(e.pointerId)
            }
          }
          for (const entry of list) {
            const v = entry.values
            if (
              entry.scrollKey &&
              (name === 'pointerdown' || name === 'wheel' || name === 'keydown')
            )
              entry.userScrolled = true
            if (name === 'scroll' && e.target === entry.el) remember(entry)
            if (name.startsWith('pointer') || name === 'click') {
              if (name === 'pointerover' || name === 'pointerout') {
                if (entry.el.contains(e.relatedTarget)) continue
                v['pointer.isHovering'] = name === 'pointerover'
                fire(
                  entry,
                  name === 'pointerover' ? 'mouseenter' : 'mouseleave',
                  e,
                )
              }
              if (
                name !== 'pointermove' ||
                gestures.has('pointermove') ||
                c.follow
              ) {
                const rect = entry.el.getBoundingClientRect()
                v['pointer.x'] = e.clientX - rect.left
                v['pointer.y'] = e.clientY - rect.top
              }
            }
            if (name === 'scroll') {
              const y = e.target.scrollTop || 0
              v['scroll.direction'] =
                y > (v['scroll.position'] || 0) ? 'down' : 'up'
              v['scroll.position'] = y
              clearTimeout(scrolls.get(entry))
              scrolls.set(
                entry,
                setTimeout(() => {
                  scrolls.delete(entry)
                  fire(entry, 'scrollend')
                }, 130),
              )
            }
            if (name === 'focusin' || name === 'focusout') {
              v['composer.isFocused'] = name === 'focusin'
              fire(entry, name === 'focusin' ? 'focus' : 'blur', e)
            }
            if (
              name === 'click' &&
              e.detail === 3 &&
              fire(entry, 'tripleclick', e)
            )
              break
            const key = [
              e.ctrlKey ? 'Ctrl' : '',
              e.shiftKey ? 'Shift' : '',
              e.altKey ? 'Alt' : '',
              e.metaKey ? 'Meta' : '',
              e.key,
            ]
              .filter(Boolean)
              .join('+')
            if (
              fire(entry, name, e, {
                key,
                direction: e.deltaY > 0 ? 'down' : 'up',
              })
            )
              break
          }
        },
        signal,
      )
    }
  }
  function clear() {
    version++
    current?.abort()
    clearPoints()
    observer?.disconnect()
    motion.clear()
    vectors?.dispose()
    vectors = undefined
    for (const entry of sessions.values()) {
      if (entry.panel) entry.el.hidden = false
      unmount(entry.el)
    }
    for (const t of scrolls.values()) clearTimeout(t)
    scrolls.clear()
    for (const f of timers) f()
    for (const d of dialogs) {
      d.close()
      d.remove()
    }
    dialogs.clear()
    for (const k in global) delete global[k]
    imageCache.clear()
    positions.clear()
    back.length = 0
  }
  const stop = watch(
    config,
    (c) => {
      clear()
      if (!c) return
      current = new AbortController()
      if (Object.keys(c.lotties || {}).length) vectors = vectorIcons()
      c.progress = JSON.stringify([c.nodes, c.bindings]).includes(
        'animation.progress',
      )
      c.follow = JSON.stringify([c.nodes, c.bindings]).includes('pointer.')
      Object.assign(global, c.states)
      observer = new IntersectionObserver((rows) => {
        for (const r of rows) {
          const e = sessions.get(r.target as HTMLElement)
          if (e) motion.visible(e.el, r.isIntersecting)
          if (e)
            fire(e, r.isIntersecting ? 'message.visible' : 'message.hidden')
        }
      })
      for (const entry of native.values()) mount(entry)
      listen(c, current.signal)
      for (const [k, v] of Object.entries<string>(c.resources || {}))
        if (v.startsWith('data:font/')) {
          const font = new FontFace('yh-' + k, 'url("' + v + '")'),
            signal = current.signal
          font
            .load()
            .then(() => {
              if (!signal.aborted) {
                document.fonts.add(font)
                signal.addEventListener('abort', () =>
                  document.fonts.delete(font),
                )
              }
            })
            .catch(fail)
        }
    },
    { immediate: true, flush: 'sync' },
  )
  const navStop = watch(
    () => ctx.console?.state?.currentPage,
    (n, o) => {
      if (!config.value || n === o) return
      if (o && !goingBack) {
        back.push(o)
        if (back.length > (config.value.navigation?.historyLimit ?? 32))
          back.shift()
      }
      previous.value = o
      notify(goingBack ? 'navigation.back' : 'navigation.open')
      goingBack = false
    },
  )
  const convStop = watch(
    () => ctx.chat?.state.current,
    () => {
      if (config.value) notify('chat.open')
    },
  )
  const theme = new MutationObserver(
    () => (app.theme = document.documentElement.dataset.theme || 'light'),
  )
  theme.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })
  function refreshWindow() {
    const win = (window as any).__TAURI__?.window?.getCurrentWindow?.()
    if (win)
      win
        .isMaximized()
        .then((v) => (app.isMaximized = v))
        .catch(() => {})
    else
      app.isMaximized =
        outerWidth >= screen.availWidth && outerHeight >= screen.availHeight
  }
  refreshWindow()
  on(window, 'resize', () => {
    refreshWindow()
    app.windowWidth = innerWidth
    app.windowHeight = innerHeight
  })
  on(
    document,
    'fullscreenchange',
    () => (app.isFullscreen = !!document.fullscreenElement),
  )
  on(window, 'blur', () => {
    app.isFocused = false
    clearPoints()
  })
  on(window, 'focus', () => (app.isFocused = true))
  on(document, 'visibilitychange', () => {
    motion.pause(document.hidden)
    clearPoints()
  })
  return {
    simulate,
    config,
    groups,
    portal,
    attach,
    update,
    preview,
    error,
    notify,
    composer,
    motion,
    dispose() {
      stop()
      navStop()
      convStop()
      clear()
      native.clear()
      theme.disconnect()
      cleanup.abort()
    },
  }
}
function splitter(el: HTMLElement, spec: any) {
  const controller = new AbortController(),
    signal = controller.signal
  const vertical = spec.axis === 'y',
    prop = vertical ? 'height' : 'width',
    point = vertical ? 'clientY' : 'clientX'
  const grip = document.createElement('div'),
    before = el.style[prop],
    position = el.style.position,
    priority = el.style.getPropertyPriority(prop)
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative'
  grip.setAttribute('role', 'separator')
  grip.tabIndex = 0
  grip.setAttribute('aria-orientation', vertical ? 'horizontal' : 'vertical')
  Object.assign(
    grip.style,
    {
      position: 'absolute',
      touchAction: 'none',
      zIndex: 12,
      cursor: vertical ? 'row-resize' : 'col-resize',
      background: 'currentColor',
      opacity: '0.08',
      transition: 'opacity .15s',
    },
    vertical
      ? {
          height: '6px',
          left: 0,
          right: 0,
          [spec.reverse ? 'top' : 'bottom']: 0,
        }
      : {
          width: '6px',
          top: 0,
          bottom: 0,
          [spec.reverse ? 'left' : 'right']: 0,
        },
  )
  let pointer = -1,
    start = 0,
    initial = 0
  const size = () => el.getBoundingClientRect()[prop],
    step = spec.snap || 1
  function apply(n: number) {
    const v = Math.max(
      spec.min,
      Math.min(spec.max, Math.round(n / step) * step),
    )
    el.style.setProperty(prop, v + 'px', 'important')
    grip.setAttribute('aria-valuenow', String(v))
  }
  function release() {
    if (pointer >= 0 && grip.hasPointerCapture(pointer))
      grip.releasePointerCapture(pointer)
    pointer = -1
    grip.style.opacity = '.08'
  }
  grip.onpointerdown = (e) => {
    if (e.button || !e.isPrimary) return
    e.preventDefault()
    e.stopPropagation()
    start = e[point]
    initial = size()
    pointer = e.pointerId
    grip.setPointerCapture(pointer)
    grip.style.opacity = '.45'
  }
  grip.onpointermove = (e) => {
    if (e.pointerId === pointer)
      apply(initial + (e[point] - start) * (spec.reverse ? -1 : 1))
  }
  grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = release
  grip.onkeydown = (e) => {
    if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      apply(size() + (/Right|Down/.test(e.key) ? 1 : -1) * Math.max(step, 8))
    }
  }
  grip.ondblclick = () => apply(size() > spec.min ? spec.min : spec.max)
  window.addEventListener('blur', release, { signal })
  el.append(grip)
  return () => {
    release()
    controller.abort()
    grip.remove()
    el.style.position = position
    el.style.setProperty(prop, before, priority)
  }
}
export function rowDirective(ctx: any, id: string) {
  return {
    mounted(el: HTMLElement, b: any) {
      ;(el as any).__uiRowOff = ctx.uiSystem?.attachControl(el, id, b.value)
    },
    updated(el: HTMLElement, b: any) {
      ctx.uiSystem?.updateControl(el, b.value)
    },
    beforeUnmount(el: HTMLElement) {
      ;(el as any).__uiRowOff?.()
    },
  }
}
