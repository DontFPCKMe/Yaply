import { UI_SURFACES } from './surfaces'
import type { UiMotion, UiMotionStep, UiMotionTrigger, UiNodeMotion, UiPackage, UiNodeConfig } from './schema'
export function motionCss(m: UiMotion, scope: string) {
  const popup = scope + ' :is(.dlg,.dialog,.modal,.rail-menu,.mm,.more-panel,.mp-box,.cf-box,.qr-box,.fd,.ed-box,.ai-command-dialog,.call-panel)'
  const button = scope + ' :where(:is(.console,.cf-box,.mp-box,.call-panel,.pf,.community-editor,.fd,.ed-box,.ai-command-dialog) button:not(:disabled))'
  if (!m.enabled) return `${scope} :is(.yh-screen,.dlg,.dialog,.modal,.rail-menu,.mm,.more-panel,.mp-box,.cf-box,.qr-box,.fd,.ed-box,.ai-command-dialog,.call-panel){animation:none!important}`
  const duration = m.duration + 'ms', transition = `background-color ${duration} ${m.easing},border-color ${duration} ${m.easing},color ${duration} ${m.easing},box-shadow ${duration} ${m.easing}`
  return `
${scope} :where(.console :is(button,input,textarea,select,.k-card)){transition:${transition}!important}
${scope} .yh-screen{animation:${m.enter === 'none' ? 'none' : 'yh-design-fade ' + duration + ' ' + m.easing}}
${popup}{animation:${m.enter === 'none' ? 'none' : 'yh-design-' + m.enter + ' ' + duration + ' ' + m.easing}}
${m.hover ? `@media(hover:hover) and (pointer:fine){${button}:hover{filter:brightness(1.06)}}` : ''}
${m.press ? `${button}:active{scale:.97;transition:${transition},scale 120ms ${m.easing}!important}` : ''}
${button}{scale:1;transition:${transition},filter ${duration} ${m.easing},scale 120ms ${m.easing}!important}
@keyframes yh-design-rise{from{opacity:0;translate:0 8px}to{opacity:1;translate:0 0}}
@keyframes yh-design-scale{from{opacity:0;scale:.97}to{opacity:1;scale:1}}
@media(prefers-reduced-motion:reduce){${scope} :is(.yh-screen,.dlg,.dialog,.modal,.rail-menu,.mm,.more-panel,.mp-box,.cf-box,.qr-box,.fd,.ed-box,.ai-command-dialog,.call-panel){animation:${m.enter === 'none' ? 'none' : 'yh-design-fade 100ms ease-out'}!important}${button}:active{scale:1!important}}
`
}
export const surfaceSelector = (key: string) => UI_SURFACES[key as keyof typeof UI_SURFACES]

export const FADE_KEYFRAMES = '@keyframes yh-design-fade{from{opacity:0}}'
export const DEFAULT_EASING = 'cubic-bezier(0.23,1,0.32,1)'
export const DEFAULT_STEPS: Record<UiMotionTrigger, UiMotionStep> = {
  enter: { effect: 'fade', duration: 160, delay: 0, easing: DEFAULT_EASING, amount: 6 },
  hover: { effect: 'brighten', duration: 120, delay: 0, easing: DEFAULT_EASING, amount: 6 },
  press: { effect: 'scale', duration: 100, delay: 0, easing: DEFAULT_EASING, amount: 3 },
  focus: { effect: 'brighten', duration: 120, delay: 0, easing: DEFAULT_EASING, amount: 6 },
}
export const COMPONENT_FRAME_MOTION: UiNodeMotion = { enter: DEFAULT_STEPS.enter }
export const COMPONENT_CONTROL_MOTION: UiNodeMotion = {
  hover: DEFAULT_STEPS.hover, press: DEFAULT_STEPS.press, focus: DEFAULT_STEPS.focus,
}

const directions = {
  rise: [0, 1], drop: [0, -1], fromLeft: [-1, 0], fromRight: [1, 0],
  lift: [0, -1], sink: [0, 1],
} as const

function effectValue({ effect, amount }: UiMotionStep) {
  if (effect === 'scale' || effect === 'grow') return { scale: String(1 + amount / 100 * (effect === 'scale' ? -1 : 1)) }
  if (effect === 'brighten' || effect === 'dim') return { filter: 'brightness(' + (1 + amount / 100 * (effect === 'dim' ? -1 : 1)) + ')' }
  const direction = directions[effect as keyof typeof directions]
  if (direction) return { translate: direction.map(axis => axis * amount + 'px').join(' ') }
  return {}
}

export function entryFrame(step: UiMotionStep, reduced = false): Keyframe {
  return { opacity: 0, ...(reduced ? {} : effectValue(step)) }
}

const resting = { scale: '1', filter: 'brightness(1)', translate: '0 0' }

export function feedbackFrames(step: UiMotionStep): Keyframe[] {
  const effect = effectValue(step)
  const baseline = Object.fromEntries(Object.keys(effect).map(property => [property, resting[property as keyof typeof resting]]))
  return [baseline, effect, baseline]
}

export function motionPreview(step: UiMotionStep, trigger: UiMotionTrigger, reduced: boolean) {
  if (step.effect === 'none' || (reduced && trigger !== 'enter')) return
  const frames = trigger === 'enter' ? [entryFrame(step, reduced), {}] : feedbackFrames(step)
  const options: KeyframeAnimationOptions = {
    duration: reduced ? Math.min(100, step.duration) : step.duration * (trigger === 'enter' ? 1 : 2),
    delay: reduced ? 0 : step.delay,
    easing: reduced ? 'ease-out' : step.easing,
    fill: 'backwards',
  }
  return { frames, options }
}

export function nodeMotionCss(id: string, selector: string, motion: UiNodeMotion, priority = '!important') {
  const rules: string[] = []
  const entry = motion.enter
  if (entry) {
    const name = 'yh-control-' + id.replace(/[._:]/g, c => '_' + c.charCodeAt(0) + '_')
    const frame = entryFrame(entry)
    const frames = Object.entries(frame).map(([p, v]) => p + ':' + v).join(';')
    rules.push(`${selector}{animation:${entry.effect === 'none' ? 'none' : `${name} ${entry.duration}ms ${entry.easing} ${entry.delay}ms backwards`}${priority}}`)
    if (entry.effect !== 'none') {
      // Let the final frame use the control's real opacity and geometry.
      rules.push(`@keyframes ${name}{from{${frames}}}`)
      rules.push(`@media(prefers-reduced-motion:reduce){${selector}{animation:yh-design-fade ${Math.min(100, entry.duration)}ms ease-out${priority}}}`)
    }
  }

  const transitions = new Map<string, string>()
  const triggers = [
    ['hover', ':hover', '@media(hover:hover) and (pointer:fine)'],
    ['focus', ':focus-visible', ''],
    ['press', ':active', ''],
  ] as const
  for (const [trigger, pseudo, media] of triggers) {
    const step = motion[trigger]
    if (!step) continue
    const target = selector + ':not(:disabled,[aria-disabled="true"])' + pseudo
    if (step.effect === 'none') {
      // Override inherited design-pack feedback for this trigger only.
      if (trigger === 'hover') rules.push(`${target}{filter:none${priority}}`)
      if (trigger === 'press') rules.push(`${target}{scale:1${priority}}`)
      continue
    }
    const [property, value] = Object.entries(effectValue(step))[0]
    const timing = `--yh-motion-${property}-timing`
    const duration = `${step.duration}ms ${step.easing} ${step.delay}ms`
    if (!transitions.has(property)) transitions.set(property, duration)
    // The inherited pack only adds brightness on hover and scale on press.
    // These resets also apply when the replacement uses a different property.
    const neutral = trigger === 'hover' && property !== 'filter' ? 'filter:none' + priority + ';' :
      trigger === 'press' && property !== 'scale' ? 'scale:1' + priority + ';' : ''
    const rule = `${target}{${neutral}${property}:${value}${priority};${timing}:${duration}}`
    rules.push(media ? `${media}{${rule}}` : rule)
    const reducedValue = property === 'filter' ? value : resting[property as keyof typeof resting]
    rules.push(`@media(prefers-reduced-motion:reduce)${media ? ' and (hover:hover) and (pointer:fine)' : ''}{${target}{${property}:${reducedValue}${priority};${timing}:0ms}}`)
  }
  if (transitions.size) {
    const properties = Array.from(transitions.keys())
    const timings = Array.from(transitions, ([property, timing]) => `--yh-motion-${property}-timing:${timing}`).join(';')
    const items = properties.map(property => `${property} var(--yh-motion-${property}-timing)`).join(',')
    rules.unshift(`${selector}{${timings};transition:${items}${priority}}`)
    rules.push(`@media(prefers-reduced-motion:reduce){${selector}{transition:none${priority}}}`)
  }
  return rules.join('\n')
}

export function componentMotionCss(pkg: UiPackage, overrides: UiNodeConfig['controlMotion'] = {}) {
  const interactive = ':where(button,a[href],input,textarea,select,summary,[role=button],[role=tab],[role=menuitem],[data-yh-motion])'
  const rules = [FADE_KEYFRAMES, nodeMotionCss('default', interactive, COMPONENT_CONTROL_MOTION, '')]
  for (const [id, control] of Object.entries(pkg.controlMotion || {})) {
    const steps = { ...control.motion, ...overrides[id] }
    // Default phases fill the transition list even when one named phase is customized.
    if (Object.keys(steps).length) rules.push(nodeMotionCss(id, `[data-yh-motion="${id}"]`, { ...COMPONENT_CONTROL_MOTION, ...steps }))
  }
  return rules.join('\n')
}
