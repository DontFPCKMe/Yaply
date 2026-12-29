// Shared sampler for the Web Animations runtime and the editor.
import { styles } from './values'
export function trajectory(a: any, initial = 0) {
  const dt = 1 / 120,
    m = a.mass || 1,
    k = a.stiffness || 210,
    d = a.damping ?? 2 * (a.dampingRatio ?? 0.76) * Math.sqrt(k * m)
  const samples = [initial],
    decay = a.type === 'decay',
    eps = a.visibilityThreshold ?? 0.001
  let x = initial,
    v = a.initialVelocity ?? (decay ? 5 : 0)
  for (let i = 0; i < 480; i++) {
    const acc =
      (decay ? -(a.friction || 6) * v : ((1 - x) * k - d * v) / m) +
      (a.acceleration || 0)
    v += dt * acc
    x += v * dt
    if (x > 1 && a.restitution != null) {
      x = 1
      v = -v * a.restitution
    }
    if (!Number.isFinite(x) || Math.abs(x) > 8) return [0, 1]
    samples.push(x)
    if (Math.abs(v) < eps && (decay || Math.abs(x - 1) < eps)) break
  }
  if (decay && x !== initial)
    return samples.map(
      (s) => initial + ((s - initial) * (1 - initial)) / (x - initial),
    )
  samples.push(1)
  return samples
}
function interpolate(start: any, end: any, f: number) {
  const re = /-?(?:\d+\.)?\d+/g,
    result: any = {}
  for (const k in end) {
    const a = String(start[k] ?? end[k]),
      b = String(end[k]),
      nums = a.match(re) || []
    let i = 0
    result[k] =
      a.replace(re, '#') === b.replace(re, '#') && !b.includes('#')
        ? b.replace(re, (n) => String(+nums[i++] * (1 - f) + Number(n) * f))
        : f < 0.5
          ? a
          : b
  }
  return result
}
export const physical = (a: any) =>
  ['spring', 'decay'].includes(a.type) || (!a.type && a.stiffness != null)
export function offsets(a: any): number[] {
  return (
    a.offsets || a.frames?.map((_, i, all) => i / (all.length - 1)) || [0, 1]
  )
}
export function plan(
  a: any,
  s: any = {},
  input?: any[],
  carry?: { value: number; velocity: number },
) {
  const frames = input ||
    a.frames?.map((f) => styles(f, s)) || [
      { opacity: 0, transform: 'translateY(9px)' },
      { opacity: 1, transform: 'translateY(0px)' },
    ]
  const stops = offsets({ ...a, frames })
  if (!physical(a)) {
    return {
      frames: frames.map((f, i) => ({ ...f, offset: stops[i] })),
      duration: a.duration ?? 240,
      easing:
        a.type === 'overshoot'
          ? 'cubic-bezier(.2,.8,.35,1.32)'
          : a.easing || 'cubic-bezier(.2,0,0,1)',
      samples: null,
    }
  }
  const initial = carry?.value ?? 0
  let samples = trajectory(
    { ...a, initialVelocity: carry?.velocity ?? a.initialVelocity },
    initial,
  )
  const duration = a.duration ?? (samples.length * 1000) / 120
  if (carry && a.duration && a.type !== 'decay') {
    // Fixed playback duration rescales simulation time. Match the initial slope.
    for (let i = 0; i < 2; i++)
      samples = trajectory(
        {
          ...a,
          initialVelocity:
            (carry.velocity * a.duration * 120) / (1000 * (samples.length - 1)),
        },
        initial,
      )
  }
  return {
    frames: samples.map((t) => {
      let n = 1
      while (n < stops.length - 1 && stops[n] < t) n++
      return interpolate(
        frames[n - 1],
        frames[n],
        (t - stops[n - 1]) / (stops[n] - stops[n - 1]),
      )
    }),
    duration,
    easing: 'linear',
    samples,
  }
}
export function sampleAt(
  samples: number[],
  duration: number,
  t: number,
  rate = 1,
) {
  const pos = Math.min(1, Math.max(0, t)) * (samples.length - 1)
  const i = Math.min(samples.length - 2, Math.floor(pos)),
    d = samples[i + 1] - samples[i]
  return {
    value: samples[i] + d * (pos - i),
    velocity: (d * (samples.length - 1) * 1000 * rate) / Math.max(1, duration),
  }
}
