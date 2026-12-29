import { vectorSchema, verifyVectors } from './vector'
import { z } from 'zod'
z.config({ jitless: true })
const id = z.string().regex(/^[a-zA-Z][\w.:-]{0,79}$/),
  num = z.number().min(-100000).max(100000),
  positive = num.positive(),
  str = z.string().max(512)
const map = <T extends z.ZodType>(t: T) => z.record(id, t).optional()
const atom = z.union([num, str, z.boolean()])
const ops = z.enum([
  'get',
  'if',
  '==',
  '!=',
  '>',
  '<',
  '>=',
  '<=',
  'and',
  'or',
  'not',
  '+',
  '-',
  '*',
  '/',
  'min',
  'max',
  'mix',
  'contrast',
  'alpha',
  'hct',
  'rgb',
  'hsl',
  'oklch',
])
export type Expression =
  z.infer<typeof atom> | [z.infer<typeof ops>, ...Expression[]]
const expr: z.ZodType<Expression> = z.lazy(() =>
  z.union([atom, z.tuple([ops]).rest(expr)]),
) as unknown as z.ZodType<Expression>
const props = z.enum(
  'display flex flexBasis flexDirection flexWrap flexGrow flexShrink alignItems alignSelf alignContent justifyContent justifyItems gridTemplateColumns gridTemplateRows gridColumn gridRow order gap rowGap columnGap position inset top bottom left right zIndex pointerEvents overflow overflowX overflowY resize width height minWidth maxWidth minHeight maxHeight padding paddingLeft paddingRight paddingTop paddingBottom margin marginTop marginLeft marginBottom marginRight boxSizing border borderWidth borderTopWidth borderBottomWidth borderLeftWidth borderRightWidth borderTopStyle borderBottomStyle borderLeftStyle borderRightStyle borderTopColor borderBottomColor borderLeftColor borderRightColor borderColor borderStyle borderRadius borderTopLeftRadius borderTopRightRadius borderBottomLeftRadius borderBottomRightRadius outline background backgroundColor backgroundImage backgroundSize backgroundPosition color opacity boxShadow textShadow fontFamily fontWeight fontSize fontVariationSettings letterSpacing lineHeight textAlign whiteSpace textOverflow wordBreak cursor objectFit clipPath maskImage filter backdropFilter mixBlendMode isolation transform translate rotate scale transformOrigin transition transitionDuration fill stroke strokeWidth visibility aspectRatio'.split(
    ' ',
  ),
)
const style = z.partialRecord(props, expr)
const component = z.strictObject({
  target: id.optional(),
  template: id.optional(),
  parent: id.optional(),
  split: z
    .strictObject({
      axis: z.enum(['x', 'y']),
      min: positive,
      max: positive,
      snap: positive.optional(),
      reverse: z.boolean().optional(),
    })
    .optional(),
  group: z.boolean().optional(),
  when: expr.optional(),
  visible: expr.optional(),
  style: style.optional(),
  material: id.optional(),
  icon: id.optional(),
  lottie: id.optional(),
  loop: z.boolean().optional(),
  image: id.optional(),
  placeholder: expr.optional(),
  autoGrow: z
    .strictObject({
      minRows: z.number().int().min(1).max(30),
      maxRows: z.number().int().min(1).max(30),
    })
    .optional(),
  dragRegion: z.boolean().optional(),
  tail: z
    .strictObject({
      side: z.enum(['left', 'right']),
      width: positive,
      height: positive,
      path: str.optional(),
    })
    .optional(),
})
const motion = z.strictObject({
  extends: id.optional(),
  type: z
    .enum([
      'spring',
      'decay',
      'tween',
      'keyframes',
      'overshoot',
      'flip',
      'crossfade',
      'material',
      'ripple',
      'container',
      'shared',
      'stagger',
    ])
    .optional(),
  from: id.optional(),
  duration: num.nonnegative().optional(),
  delay: num.nonnegative().optional(),
  easing: str.optional(),
  transformOrigin: str.optional(),
  stiffness: positive.optional(),
  mass: positive.optional(),
  dampingRatio: num.nonnegative().optional(),
  damping: num.nonnegative().optional(),
  initialVelocity: num.optional(),
  friction: positive.optional(),
  acceleration: num.optional(),
  restitution: num.min(0).max(1).optional(),
  visibilityThreshold: positive.optional(),
  iterations: z.number().int().min(1).max(100).optional(),
  offsets: z.array(z.number().min(0).max(1)).min(2).max(60).optional(),
  inheritVelocity: z.boolean().optional(),
  channel: id.optional(),
  frames: z.array(style).min(2).max(60).optional(),
  tracks: z
    .array(
      z.strictObject({ target: id, animation: id, at: num.min(0).max(10000) }),
    )
    .min(1)
    .max(16)
    .optional(),
  sequence: z.array(id).max(12).optional(),
  parallel: z.array(id).max(12).optional(),
  progress: expr.optional(),
  stagger: num.optional(),
})
export const methods =
  'chat.open chat.close chat.search message.reply message.forward message.copy message.select message.recall message.edit message.jump conversation.pin conversation.markRead conversation.mute conversation.openMenu profile.open group.openSettings composer.focus composer.openAttachments composer.closeAttachments composer.send composer.openEmoji navigation.open navigation.back dialog.open dialog.close panel.expand panel.collapse animation.play animation.stop animation.reverse animation.pause animation.resume state.set state.toggle cancel'.split(
    ' ',
  )
const step = z.strictObject({
  do: z.enum(methods),
  when: expr.optional(),
  key: id.optional(),
  value: expr.optional(),
  target: id.optional(),
  delay: num.nonnegative().optional(),
})
const events =
  'mount layout click dblclick tripleclick contextmenu pointerdown pointerup pointermove pointerover pointerout mouseenter mouseleave longpress dragstart drag dragend swipe pinch wheel keydown focus blur focusin focusout outside scroll scrollend navigation.open navigation.back chat.open message.beforeSend message.sending message.sent message.failed message.received message.recalled message.edited message.selected message.unselected message.deleted message.highlighted message.visible message.hidden message.historyLoaded message.syncCompleted message.group message.status animation.finished animation.cancelled'.split(
    ' ',
  )
const rule = z.strictObject({
  target: id,
  event: z.enum(events),
  when: expr.optional(),
  action: id.optional(),
  animation: id.optional(),
  key: str.optional(),
  button: z.number().int().min(0).max(4).optional(),
  direction: z.enum(['left', 'right', 'up', 'down']).optional(),
  distance: num.nonnegative().optional(),
  velocity: num.nonnegative().optional(),
  duration: positive.optional(),
  priority: num.optional(),
  damping: positive.optional(),
  threshold: num.nonnegative().optional(),
  exclusive: z.boolean().optional(),
  consume: z.boolean().optional(),
  cancelIf: expr.optional(),
})
const color = z.strictObject({
  source: z.enum(['sender', 'conversation', 'background', 'system', 'seed']),
  seed: z.string().regex(/^#[a-fA-F0-9]{6}$/),
  samples: z.number().int().min(4).max(64).optional(),
  oled: z.boolean().optional(),
})
const paint = z.string().regex(/^(currentColor|none|#[\da-fA-F]{3,8})$/)
const icon = z.strictObject({
  viewBox: z
    .string()
    .regex(/^[\d .-]{1,64}$/)
    .optional(),
  paths: z
    .array(
      z.strictObject({
        d: z.string().regex(/^[Mm][MLHVCSQTAZmlhvcsqtaz0-9eE., +\-]{1,8192}$/),
        fill: paint.optional(),
        stroke: paint.optional(),
        width: positive.optional(),
        to: z
          .string()
          .regex(/^[Mm][MLHVCSQTAZmlhvcsqtaz0-9eE., +\-]{1,8192}$/)
          .optional(),
        duration: positive.optional(),
      }),
    )
    .min(1)
    .max(32),
})
export const schema = z.strictObject({
  format: z.literal('yh-ui-component'),
  version: z.literal(1),
  id: z.string().regex(/^[a-zA-Z][\w.:-]{0,119}$/),
  name: str.min(1),
  extends: id.optional(),
  priority: num.optional(),
  permissions: z
    .array(
      z.enum([
        ...methods.filter((x) => !/^animation\.|^state\.|^cancel$/.test(x)),
        'conversations.read',
        'messages.read',
        'chat.navigate',
        'composer.write',
        'messages.send',
      ]),
    )
    .max(40)
    .optional(),
  resources: map(
    z
      .string()
      .max(2800000)
      .regex(
        /^data:(image\/(png|jpeg|webp|gif)|font\/woff2?);base64,[a-zA-Z0-9+/]+=*$/,
      ),
  ),
  tokens: map(atom),
  palettes: map(z.strictObject({ light: str, dark: str })),
  dynamicColors: map(color),
  components: map(component),
  layouts: map(component),
  responsive: map(
    z.strictObject({
      minWidth: num.optional(),
      maxWidth: num.optional(),
      components: z.record(id, component),
    }),
  ),
  states: map(atom),
  machines: map(
    z.strictObject({
      target: id,
      initial: id,
      transitions: z
        .array(
          z.strictObject({
            from: id,
            to: id,
            event: z.enum(events),
            when: expr.optional(),
            animation: id.optional(),
            action: id.optional(),
          }),
        )
        .min(1)
        .max(48),
    }),
  ),
  navigation: z
    .strictObject({
      rememberScroll: z.array(id).max(64).optional(),
      historyLimit: z.number().int().min(1).max(80).optional(),
    })
    .optional(),
  conditions: map(expr),
  bindings: map(expr),
  gestures: map(rule),
  actions: map(z.array(step).min(1).max(24)),
  animations: map(motion),
  transitions: map(rule),
  physics: map(motion),
  icons: map(icon),
  lotties: map(vectorSchema),
  materials: map(style),
  accessibility: z
    .strictObject({
      lowPower: z.boolean().optional(),
      reduceMotion: z.boolean().optional(),
    })
    .optional(),
  fallbacks: map(style),
  groupInterval: num.nonnegative().optional(),
})
export type Pack = z.infer<typeof schema>
export function parsePack(input: any): Pack {
  let count = 0
  function visit(v: any, depth = 0) {
    if (++count > 14000 || depth > 20) throw Error('组件包结构过深或过大')
    if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (
          typeof x === 'string' &&
          /(?:url|image-set|cross-fade|expression)\s*\(|javascript:|@import|https?:\/\//i.test(
            x,
          )
        )
          throw Error('不允许外部资源或脚本 ' + k)
        if (k in Object.prototype || k === 'prototype')
          throw Error('非法属性 ' + k)
        visit(x, depth + 1)
      }
  }
  visit(input)
  if (JSON.stringify(input).length > 3500000) throw Error('组件包超过 3.5 MB')
  const r = schema.safeParse(input)
  if (!r.success) {
    const e = r.error.issues[0]
    throw Error(e.path.join('.') + ' ' + e.message)
  }
  const pack = r.data
  verifyVectors(pack.lotties)
  if (
    Object.keys(pack.bindings || {}).length +
      Object.keys(pack.conditions || {}).length >
    96
  )
    throw Error('最多 96 个计算项')
  if (
    Object.keys(pack.gestures || {}).length +
      Object.keys(pack.transitions || {}).length >
    160
  )
    throw Error('事件规则过多')
  if (
    Object.keys(pack.dynamicColors || {}).length > 4 ||
    Object.keys(pack.resources || {}).length > 64
  )
    throw Error('取色或本地资源数量过多')
  for (const [key, value] of Object.entries<string>(pack.resources || {})) {
    const [header, encoded] = value.split(',')
    const bytes = atob(encoded.slice(0, 48))
    const fmt = header.split('/')[1].split(';')[0]
    const valid = {
      png: bytes.startsWith('\x89PNG\r\n\x1a\n'),
      jpeg: bytes.startsWith('\xff\xd8\xff'),
      webp: bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP',
      gif: /^GIF8[79]a/.test(bytes),
      woff: bytes.startsWith('wOFF'),
      woff2: bytes.startsWith('wOF2'),
    }
    if (!valid[fmt] || encoded.length % 4) throw Error('资源格式无效 ' + key)
  }
  for (const [k, steps] of Object.entries<any>(pack.actions || {}))
    for (const step of steps) {
      if (
        !/^(state|animation)\.|^cancel$/.test(step.do) &&
        !pack.permissions?.includes(step.do)
      )
        throw Error('动作未声明权限 ' + k + ' ' + step.do)
      if (/^(state|animation)\./.test(step.do) && !step.key)
        throw Error('动作缺少 key ' + k)
    }
  return pack
}
const standard = new Set([
  'entry',
  'description',
  'files',
  'properties',
  'design',
  'motion',
  'controlMotion',
])
const required = new Set(['format', 'version', 'name', 'id', 'permissions'])
export function ruleData(p: any) {
  return Object.fromEntries(Object.entries(p).filter(([k]) => !standard.has(k)))
}
export function hasRules(p: any) {
  return Object.keys(p).some(
    (k) =>
      !standard.has(k) &&
      !required.has(k) &&
      Object.hasOwn(schema.shape, k) &&
      p[k] !== undefined,
  )
}
export function nativeFields(p: any) {
  if (!hasRules(p)) return {}
  const checked = parsePack(ruleData(p))
  return Object.fromEntries(
    Object.entries(checked).filter(([k]) => !required.has(k)),
  )
}
export function compose(list: any[]): any {
  if (list.length > 30) throw Error('组件库最多 30 个包')
  const packs = list
    .filter(hasRules)
    .map((x) => parsePack(ruleData(x)))
    .sort((a, b) => (a.priority || 0) - (b.priority || 0))
  const out: any = { owners: new WeakMap() },
    seen = new Set(),
    stack = new Set()
  function add(p: Pack) {
    if (stack.has(p.id)) throw Error('循环继承 ' + p.id)
    if (seen.has(p.id)) return
    stack.add(p.id)
    if (p.extends) {
      const base = packs.find((x) => x.id === p.extends)
      if (!base) throw Error('缺少父包 ' + p.extends)
      add(base)
    }
    for (const rows of [p.actions, p.gestures, p.transitions, p.machines])
      for (const value of Object.values(rows || {})) out.owners.set(value, p.id)
    for (const [k, v] of Object.entries(p))
      if (v && typeof v === 'object' && !Array.isArray(v))
        out[k] = { ...out[k], ...v }
    out.groupInterval = p.groupInterval ?? out.groupInterval
    stack.delete(p.id)
    seen.add(p.id)
  }
  packs.forEach(add)
  if (seen.size !== packs.length) throw Error('组件包 ID 重复')
  out.rules = Object.values({ ...out.gestures, ...out.transitions }).sort(
    (a: any, b: any) => (b.priority || 0) - (a.priority || 0),
  )
  for (const [name, m] of Object.entries<any>(out.machines || {})) {
    for (const edge of m.transitions) {
      const rule = { ...edge, machine: name, target: m.target }
      out.owners.set(rule, out.owners.get(m))
      out.rules.push(rule)
    }
  }
  if (out.rules.length > 512) throw Error('组合事件超过 512 条')
  out.moves = { ...out.physics, ...out.animations }
  function resolve(
    table: any,
    key: string,
    prop: string,
    chain: string[] = [],
  ): any {
    if (!table[key] || chain.includes(key) || chain.length > 12)
      throw Error('引用无效或循环 ' + key)
    const v = table[key]
    return v[prop]
      ? { ...resolve(table, v[prop], prop, [...chain, key]), ...v }
      : v
  }
  for (const k in out.moves) out.moves[k] = resolve(out.moves, k, 'extends')
  function check(k: string, b = { n: 0 }, d = 0) {
    const a = out.moves[k]
    if (!a || ++b.n > 40 || d > 10) throw Error('动画不存在或组合过大 ' + k)
    if (
      a.offsets &&
      ['flip', 'shared', 'container', 'crossfade', 'ripple'].includes(a.type)
    )
      throw Error('自动生成关键帧的动画不能指定 offsets ' + k)
    if (a.tracks) {
      if (a.frames || a.parallel || a.sequence)
        throw Error('多轨动画不能同时声明帧或其他组合 ' + k)
      const channels = new Set<string>()
      for (const t of a.tracks) {
        const child = out.moves[t.animation]
        if (!child || child.tracks || child.parallel || child.sequence)
          throw Error('轨道需要单个动画 ' + t.animation)
        const channel = JSON.stringify([t.target, child.channel || t.animation])
        if (channels.has(channel))
          throw Error('同一目标的动画通道重复 ' + t.target)
        channels.add(channel)
        check(t.animation, b, d + 1)
      }
    }
    for (const j of [...(a.parallel || []), ...(a.sequence || [])])
      check(j, b, d + 1)
  }
  for (const [k, v] of Object.entries<any>(out.moves)) {
    check(k)
    if (
      v.offsets &&
      (v.offsets.length !== v.frames?.length ||
        v.offsets[0] !== 0 ||
        v.offsets.at(-1) !== 1 ||
        v.offsets.some((n, i) => i && n - v.offsets[i - 1] < 0.0001))
    )
      throw Error('关键帧时间必须从 0 严格递增到 1，且与帧数一致 ' + k)
    if (
      v.easing &&
      typeof CSS !== 'undefined' &&
      !CSS.supports('animation-timing-function', v.easing)
    )
      throw Error('不支持的动画曲线 ' + k)
  }
  for (const steps of Object.values<any>(out.actions || {}))
    for (const step of steps)
      if (step.do.startsWith('animation.')) check(step.key)
  for (const r of out.rules) {
    if (!r.machine && !r.action && !r.animation)
      throw Error('事件缺少动作或动画 ' + r.event)
    if (
      r.event.startsWith('animation.') &&
      (r.animation ||
        out.actions?.[r.action]?.some((s) => s.do === 'animation.play'))
    )
      throw Error('动画回调不能递归播放')
    if (r.action && !out.actions?.[r.action])
      throw Error('未知动作 ' + r.action)
    if (r.animation) check(r.animation)
  }
  out.nodes = { ...out.layouts, ...out.components }
  for (const k in out.nodes) out.nodes[k] = resolve(out.nodes, k, 'template')
  out.variants = Object.values(out.responsive || {})
  for (const v of out.variants) {
    const table = { ...out.nodes, ...v.components }
    for (const k in v.components)
      v.components[k] = resolve(table, k, 'template')
  }
  const graph: any = {}
  out.targets = new Set<string>()
  for (const table of [out.nodes, ...out.variants.map((v) => v.components)])
    for (const [k, v] of Object.entries<any>(table)) {
      if (
        v.autoGrow &&
        ((v.target || k) !== 'composer-text' ||
          v.autoGrow.minRows > v.autoGrow.maxRows)
      )
        throw Error('输入行数或目标无效 ' + k)
      if (v.group && (!k.startsWith('group:') || !v.parent))
        throw Error('分组需要 group: 前缀和父节点 ' + k)
      if (v.split && v.split.min > v.split.max) throw Error('分栏尺寸错误 ' + k)
      out.targets.add(v.target || k)
      if (v.parent) (graph[v.target || k] ??= new Set()).add(v.parent)
      if (v.image && !out.resources?.[v.image] && !out.fallbacks?.[v.image])
        throw Error('图片缺失 ' + v.image)
      if (v.lottie && !out.lotties?.[v.lottie])
        throw Error('未知矢量动画 ' + v.lottie)
      if (v.lottie && v.icon) throw Error('同一规则只能选择一个图标来源')
      if (v.icon && !out.icons?.[v.icon]) throw Error('未知图标 ' + v.icon)
      if (v.material && !out.materials?.[v.material])
        throw Error('未知材质 ' + v.material)
    }
  const done = new Set()
  function tree(k: string, path: string[] = []) {
    if (path.includes(k) || path.length > 24) throw Error('布局循环 ' + k)
    if (done.has(k)) return
    for (const p of graph[k] || []) tree(p, [...path, k])
    done.add(k)
  }
  Object.keys(graph).forEach((k) => tree(k))
  return out
}
