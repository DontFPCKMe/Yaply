import { z } from 'zod'
// Reconstruct shape-only data. Never give the player an unfiltered manifest.
const n = z.number().min(-100000).max(100000)
const vec = z.array(n).min(1).max(4)
const tangent = z.object({ x: z.union([n, vec]), y: z.union([n, vec]) })
const frame = z.object({
  t: n,
  s: vec.optional(),
  e: vec.optional(),
  i: tangent.optional(),
  o: tangent.optional(),
  h: z.literal(1).optional(),
  ti: vec.optional(),
  to: vec.optional(),
})
const prop = z.union([
  z.object({ a: z.literal(0).optional(), k: z.union([n, vec]) }),
  z.object({ a: z.literal(1), k: z.array(frame).min(2).max(120) }),
])
const transform = { a: prop, p: prop, s: prop, r: prop, o: prop }
const points = z
  .array(z.tuple([n, n]))
  .min(1)
  .max(180)
const curve = z.object({ c: z.boolean(), i: points, o: points, v: points })
const shape: z.ZodType<any> = z.lazy(() =>
  z.discriminatedUnion('ty', [
    z.object({ ty: z.literal('gr'), it: z.array(shape).min(1).max(60) }),
    z.object({
      ty: z.literal('sh'),
      ks: z.object({ a: z.literal(0).optional(), k: curve }),
    }),
    z.object({
      ty: z.literal('tr'),
      ...transform,
      sk: prop.optional(),
      sa: prop.optional(),
    }),
    z.object({ ty: z.literal('el'), p: prop, s: prop, d: n.optional() }),
    z.object({
      ty: z.literal('rc'),
      p: prop,
      s: prop,
      r: prop,
      d: n.optional(),
    }),
    z.object({ ty: z.literal('fl'), c: prop, o: prop, r: n.optional() }),
    z.object({
      ty: z.literal('st'),
      c: prop,
      o: prop,
      w: prop,
      lc: n.optional(),
      lj: n.optional(),
      ml: n.optional(),
    }),
    z.object({
      ty: z.literal('tm'),
      s: prop,
      e: prop,
      o: prop,
      m: n.optional(),
    }),
  ]),
)
const layer = z.object({
  ty: z.literal(4),
  ind: z.number().int().min(0).max(10000),
  ks: z.object(transform),
  ip: n,
  op: n,
  st: n,
  sr: z.number().min(0.1).max(10).optional(),
  shapes: z.array(shape).min(1).max(60),
})
export const vectorSchema = z.object({
  v: z.string().regex(/^\d+\.\d+\.\d+$/),
  w: z.number().int().min(1).max(1024),
  h: z.number().int().min(1).max(1024),
  ip: n,
  op: n,
  fr: z.number().min(1).max(120),
  layers: z.array(layer).min(1).max(24),
  assets: z.array(z.never()).max(0).optional(),
})
export function verifyVectors(data: any) {
  let count = 0
  function check(v: any) {
    if (!v || typeof v !== 'object') return
    if (++count > 4000) throw Error('矢量动画过于复杂')
    if (
      v.v &&
      Array.isArray(v.v) &&
      (v.i?.length !== v.v.length || v.o?.length !== v.v.length)
    )
      throw Error('路径顶点与切线数量不匹配')
    if (v.a === 1)
      for (const [i, f] of v.k.entries()) {
        if (i && f.t <= v.k[i - 1].t) throw Error('动画时间必须递增')
        if (i < v.k.length - 1 && (!f.s || (!f.h && (!f.i || !f.o))))
          throw Error('动画缺少关键帧值或曲线')
      }
    for (const x of Object.values(v)) check(x)
  }
  for (const d of Object.values<any>(data || {})) {
    if (d.op <= d.ip || d.op - d.ip > 30 * d.fr)
      throw Error('单次矢量动画时长应在 30 秒以内')
    check(d)
  }
}
export function vectorIcons() {
  const items = new Map<HTMLElement, any>()
  const observer = new IntersectionObserver((rows) => {
    for (const r of rows) {
      const item = items.get(r.target as HTMLElement)
      if (item) {
        item.visible = r.isIntersecting
        sync(item)
      }
    }
  })
  function sync(item: any) {
    if (!item.anim || item.done) return
    if (!item.visible || document.hidden) item.anim.pause()
    else item.anim.play()
  }
  const visibility = () => items.forEach(sync)
  document.addEventListener('visibilitychange', visibility)
  function remove(el: HTMLElement) {
    const item = items.get(el)
    if (!item) return
    items.delete(el)
    observer.unobserve(el)
    item.anim?.destroy()
    item.wrap.remove()
    if (item.replaced) item.orig.style.display = item.display
  }
  function set(el: HTMLElement, data: any, loop: boolean) {
    const prev = items.get(el)
    if (
      prev &&
      prev.data === data &&
      prev.orig.isConnected &&
      prev.loop === loop
    )
      return
    remove(el)
    if (!data || items.size >= 32) return
    const orig = el.querySelector('svg')
    if (!orig) return
    const wrap = document.createElement('span')
    wrap.setAttribute('aria-hidden', 'true')
    const rect = orig.getBoundingClientRect()
    Object.assign(wrap.style, {
      display: 'none',
      width: (rect.width || 18) + 'px',
      height: (rect.height || 18) + 'px',
      pointerEvents: 'none',
      flexShrink: '0',
    })
    const item: any = { orig, wrap, data, loop, display: orig.style.display }
    items.set(el, item)
    orig.after(wrap)
    observer.observe(el)
    const fallback = () => {
      if (items.get(el) === item) remove(el)
    }
    import('lottie-web/build/player/lottie_light')
      .then(({ default: lottie }) => {
        if (items.get(el) !== item || !el.isConnected) return
        const anim = (item.anim = lottie.loadAnimation({
          container: wrap,
          renderer: 'svg',
          loop,
          autoplay: false,
          animationData: JSON.parse(JSON.stringify(data)),
        }))
        anim.addEventListener('data_failed', fallback)
        anim.addEventListener('error', fallback)
        anim.addEventListener('complete', () => (item.done = true))
        const ready = () => {
          if (items.get(el) !== item || !wrap.querySelector('svg')) return
          item.replaced = true
          orig.style.display = 'none'
          wrap.style.display = 'inline-flex'
          sync(item)
        }
        anim.addEventListener('DOMLoaded', ready)
        if (anim.isLoaded) ready()
      })
      .catch(fallback)
  }
  return {
    set,
    remove,
    dispose() {
      for (const el of items.keys()) remove(el)
      observer.disconnect()
      document.removeEventListener('visibilitychange', visibility)
    },
  }
}
