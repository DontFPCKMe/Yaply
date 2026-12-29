import { styles, evaluate, safe } from './values'
import { plan, sampleAt, physical } from './timeline'
export { trajectory } from './timeline'
export function player(
  get: () => any,
  lookup: (id: string) => HTMLElement,
  low: () => boolean,
  emit: (
    el: HTMLElement,
    event: string,
    key: string,
    progress?: number,
  ) => void,
) {
  const active = new Map<HTMLElement, Map<string, Animation>>(),
    runs = new Map<HTMLElement, Map<string, object>>(),
    hidden = new Set<Animation>()
  const tracks = new WeakMap<
    Animation,
    {
      owner: HTMLElement
      root: string
      channel: string
      frames: string
      samples: number[]
      duration: number
      tick?: () => void
    }
  >()
  const outside = new WeakSet<HTMLElement>()
  let count = 0,
    total = 0
  function stop(el: HTMLElement, key?: string) {
    for (const [node, map] of active)
      for (const [k, a] of map) {
        const m = tracks.get(a)
        if (
          (node === el && (!key || key === k)) ||
          (m?.owner === el && (!key || m.root === key))
        )
          a.cancel()
      }
    if (key) runs.get(el)?.delete(key)
    else runs.delete(el)
  }
  function clear() {
    for (const map of active.values())
      for (const anim of map.values()) anim.cancel()
    active.clear()
    runs.clear()
    hidden.clear()
  }
  function suspend(el: HTMLElement) {
    for (const a of active.get(el)?.values() || []) {
      if (document.hidden || outside.has(el)) {
        if (a.playState === 'running') {
          hidden.add(a)
          a.pause()
        }
      } else if (hidden.delete(a)) {
        a.play()
        tracks.get(a)?.tick?.()
      }
    }
  }
  function visible(el: HTMLElement, on: boolean) {
    if (on) outside.delete(el)
    else outside.add(el)
    suspend(el)
  }
  function pause(_on?: boolean) {
    for (const el of active.keys()) suspend(el)
  }
  async function play(
    el: HTMLElement,
    key: string,
    s: any,
    rect?: DOMRect,
    token?: object,
    parentKey?: string,
    owner: HTMLElement = el,
    offset = 0,
  ) {
    const a = get()?.moves?.[key]
    if (!a || low() || !el?.isConnected || document.hidden || active.size > 128)
      return
    const root = parentKey || key
    if (!token) {
      if (a.tracks) stop(el, key)
      const group = runs.get(el) || new Map()
      runs.set(el, group)
      token = {}
      group.set(key, token)
      try {
        return await play(el, key, s, rect, token, key)
      } finally {
        if (group.get(key) === token) group.delete(key)
        if (!group.size && runs.get(el) === group) runs.delete(el)
      }
    }
    if (runs.get(owner)?.get(root) !== token) return
    if (a.tracks) {
      await Promise.all(
        a.tracks.map((t) =>
          play(
            lookup(t.target),
            t.animation,
            s,
            undefined,
            token,
            root,
            owner,
            t.at,
          ),
        ),
      )
      return
    }
    if (a.parallel)
      await Promise.all(
        a.parallel.map((k) => play(el, k, s, rect, token, root)),
      )
    if (a.sequence) {
      for (const k of a.sequence) {
        if (runs.get(owner)?.get(root) !== token) break
        await play(el, k, s, rect, token, root)
      }
    }
    if (runs.get(owner)?.get(root) !== token) return
    if ((a.sequence || a.parallel) && !a.frames) return
    let frames = a.frames?.map((f) => styles(f, s)) || [
      { opacity: 0, transform: 'translateY(9px)' },
      { opacity: 1, transform: 'translateY(0px)' },
    ]
    let duration = a.duration ?? 240,
      easing = a.easing || 'cubic-bezier(.2,0,0,1)',
      target = el,
      cleanup = () => {}
    const box = el.getBoundingClientRect()
    if (['flip', 'container', 'shared'].includes(a.type)) {
      const start = rect || lookup(a.from)?.getBoundingClientRect()
      if (!start || !box.width || !box.height) return
      frames = [
        {
          transform:
            'translate(' +
            (start.left - box.left) +
            'px,' +
            (start.top - box.top) +
            'px) scale(' +
            start.width / box.width +
            ',' +
            start.height / box.height +
            ')',
          transformOrigin: '0 0',
          opacity: 0.4,
        },
        {
          transform: 'translate(0px,0px) scale(1,1)',
          transformOrigin: '0 0',
          opacity: 1,
        },
      ]
    }
    if (a.type === 'crossfade') frames = [{ opacity: 0 }, { opacity: 1 }]
    if (a.type === 'overshoot') easing = 'cubic-bezier(.2,.8,.35,1.32)'
    if (a.type === 'ripple') {
      const wrap = document.createElement('div'),
        r = Math.hypot(box.width, box.height)
      Object.assign(wrap.style, {
        position: 'fixed',
        left: box.x + 'px',
        top: box.y + 'px',
        width: box.width + 'px',
        height: box.height + 'px',
        pointerEvents: 'none',
        borderRadius: getComputedStyle(el).borderRadius,
        overflow: 'hidden',
        zIndex: 9999,
      })
      target = document.createElement('div')
      Object.assign(target.style, {
        borderRadius: '50%',
        position: 'absolute',
        background: getComputedStyle(el).color,
        width: 2 * r + 'px',
        height: 2 * r + 'px',
        left: (s['pointer.x'] ?? box.width / 2) - r + 'px',
        top: (s['pointer.y'] ?? box.height / 2) - r + 'px',
      })
      wrap.append(target)
      document.body.append(wrap)
      cleanup = () => wrap.remove()
      frames = [
        { transform: 'scale(0)', opacity: 0.24 },
        { transform: 'scale(1)', opacity: 0 },
      ]
    }
    const map = active.get(el) || new Map<string, Animation>()
    const channel = a.channel || key,
      signature = JSON.stringify(frames)
    let carry
    for (const [existing, anim] of map) {
      const prev = tracks.get(anim)
      if (existing !== key && prev?.channel !== channel) continue
      if (a.inheritVelocity && physical(a) && prev?.samples) {
        const same = prev.frames === signature,
          reverse = prev.frames === JSON.stringify([...frames].reverse())
        const time = anim.effect?.getComputedTiming().progress
        if (time != null && (same || reverse)) {
          carry = sampleAt(prev.samples, prev.duration, time, anim.playbackRate)
          if (!same)
            carry = { value: 1 - carry.value, velocity: -carry.velocity }
        }
      }
      if (prev && (prev.root !== root || prev.owner !== owner))
        runs.get(prev.owner)?.delete(prev.root)
      anim.cancel()
    }
    const spec = plan(a, s, frames, carry)
    frames = spec.frames
    duration = spec.duration
    easing = spec.easing
    if (a.transformOrigin)
      for (const f of frames)
        f.transformOrigin =
          a.transformOrigin === 'pointer'
            ? (s['pointer.x'] || 0) + 'px ' + (s['pointer.y'] || 0) + 'px'
            : safe(a.transformOrigin)
    active.set(el, map)
    let anim: Animation,
      frame = 0
    const start = performance.now()
    try {
      anim = target.animate(frames, {
        duration,
        delay:
          offset +
          (a.delay || 0) +
          (a.stagger || 0) * Math.min(50, s['index'] || 0),
        iterations: a.iterations || 1,
        easing,
        fill: 'backwards',
      })
      map.set(key, anim)
      tracks.set(anim, {
        owner,
        root,
        channel,
        frames: signature,
        samples: spec.samples,
        duration,
      })
      if (outside.has(el) && a.progress == null) suspend(el)
      if (a.progress != null) {
        anim.pause()
        anim.currentTime =
          offset +
          (a.delay || 0) +
          Math.max(0, Math.min(1, Number(evaluate(a.progress, s)))) * duration
      }
      if (get()?.progress && a.progress == null) {
        const tick = () => {
          if (anim.playState === 'running') {
            emit(
              el,
              'progress',
              key,
              anim.effect?.getComputedTiming().progress || 0,
            )
            frame = requestAnimationFrame(tick)
          }
        }
        tracks.get(anim).tick = () => {
          cancelAnimationFrame(frame)
          tick()
        }
        tick()
      }
      await anim.finished
      emit(el, 'finished', key)
      total += performance.now() - start
      count++
    } catch (e) {
      if (anim && active.get(el) === map) emit(el, 'cancelled', key)
      if (!anim) console.warn('UI', key, e)
    } finally {
      cancelAnimationFrame(frame)
      cleanup()
      hidden.delete(anim)
      if (map.get(key) === anim) map.delete(key)
      if (!map.size && active.get(el) === map) active.delete(el)
    }
  }
  return {
    play,
    stop,
    clear,
    pause,
    visible,
    control(el: HTMLElement, k: string, op: string) {
      if (op === 'stop') return stop(el, k)
      for (const [node, map] of active)
        for (const [id, a] of map) {
          const m = tracks.get(a)
          if (!(node === el && k === id) && !(m?.owner === el && m.root === k))
            continue
          hidden.delete(a)
          if (op === 'pause') a.pause()
          if (op === 'resume' || op === 'reverse') {
            if (op === 'reverse') a.reverse()
            else a.play()
            suspend(node)
            tracks.get(a)?.tick?.()
          }
        }
    },
    stats: () => ({
      active: active.size,
      count,
      meanMs: Math.round(total / (count || 1)),
    }),
  }
}
