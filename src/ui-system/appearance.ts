import { trackCss } from './tracks'
import { UI_SURFACES, type UiSurface } from './surfaces'
import { STYLE_STATES, type UiDesign, type UiStyle } from './schema'
import { motionCss, nodeMotionCss } from './motion'

const declarations = (style: UiStyle, prefix = '') =>
  Object.entries(style).map(([key, value]) => prefix + key + ':' + value + '!important').join(';')
const partStates = {
  first:':first-child',last:':last-child',odd:':nth-child(odd)',even:':nth-child(even)',
  focusVisible:':focus-visible',checked:':is(:checked,[aria-checked=true])',empty:':empty',
}
const states = {
  dark: '', compact: '', hover: ':hover', focus: ':focus-within',
  selected: ':is(.active,.on,.picked,[aria-current=page],[aria-selected=true],[aria-pressed=true],[aria-expanded=true])',
  press: ':active', disabled: ':is(:disabled,[aria-disabled=true])',
}

/** All selectors come from the host. Keep target specificity below editor node overrides. */
export function appearanceCss(design: UiDesign, scope: string, compactWidth = 760) {
  const rules = [motionCss(design.motion, scope)]
  const roots = ' :where(.console,.community-editor,.ied-box,.eh-mask,.bg-mask,.cmd-mask,.bot-review-box,.group-card-dialog,.group-invites,.sp-mask,.floating-video-player,.lua-floating,.floating-ai,.transfer-tray,.et-menu,.mm,.rail-menu,.more-menu,.ctx-menu,.composer-more-menu,.themed-select-menu,.mp-box,.pf,.gp,.call-panel,.toast,.toast-item,.ed-box,.fd,.qr-box,.ai-command-dialog,.dlg-box,[data-ui-id="conversation-context-menu"])'
  if (design.palette) rules.push(scope + roots + '{' + declarations(design.palette, '--') + '}')
  if (design.darkPalette) rules.push(scope + ':where([data-theme=dark])' + roots + '{' + declarations(design.darkPalette, '--') + '}')
  const targets = Object.keys(UI_SURFACES) as UiSurface[]
  // Stable ordering: general controls first, then individual parts, then state overrides.
  for (const key of targets) {
    const style = design.surfaces[key]
    if (style) rules.push(scope + ' :where(' + UI_SURFACES[key] + '){' + declarations(style) + '}')
  }
  for (const phase of STYLE_STATES) for (const key of targets) {
    const style = design.states?.[key]?.[phase]
    if (!style) continue
    const selector = scope + (phase === 'dark' ? ':where([data-theme=dark])' : '') +
      ' :where(' + UI_SURFACES[key] + ')' + (states[phase] ? ':where(' + states[phase] + ')' : '')
    const rule = selector + '{' + declarations(style) + '}'
    rules.push(phase === 'compact' ? '@media(max-width:' + compactWidth + 'px){' + rule + '}' :
      phase === 'hover' ? '@media(hover:hover) and (pointer:fine){' + rule + '}' : rule)
  }
  if (design.motion.enabled) for (const key of targets) {
    const motion = design.surfaceMotion?.[key]
    if (motion) rules.push(nodeMotionCss('part-' + key, scope + ' :where(' + UI_SURFACES[key] + ')', motion))
  }
  const phases = {...states,...partStates}
  design.parts?.forEach((part,index) => {
    const {target,path=[],theme,state,style,motion,minWidth,maxWidth} = part
    const root = target.startsWith('node:') ? '[data-ui-id="' + target.slice(5) + '"]' : UI_SURFACES[target as UiSurface]
    const join = part.direct ? ' > ' : ' '
    const selector = scope + (theme ? ':where([data-theme=' + theme + '])' : '') +
      ' :where(' + root + ')' + path.map(token => join + ':where(' + token + ')').join('') +
      (state ? ':where(' + phases[state] + ')' : '')
    const media = [
      minWidth === undefined ? '' : '(min-width:'+minWidth+'px)',
      maxWidth === undefined ? '' : '(max-width:'+maxWidth+'px)',
      state === 'hover' ? '(hover:hover) and (pointer:fine)' : ''
    ].filter(Boolean)
    let css = style ? selector + '{' + declarations(style) + '}' : ''
    if (design.motion.enabled && motion) css += nodeMotionCss('detail-'+index,selector,motion)
    rules.push(media.length ? '@media '+media.join(' and ')+'{'+css+'}' : css)
  })
  if (design.motion.enabled && design.tracks) rules.push(trackCss(design.tracks,scope))
  if (!design.motion.enabled) rules.push(scope + ' :is(.nav-shade,.inline-composer .bar-row){animation:none!important}' + scope + ' .nav-drawer .rail{transition:none!important}')
  rules.push('@media(prefers-reduced-motion:reduce){' + scope + ' :where(.console,.console *,.mm,.more-menu,.rail-menu,.mp-box){transition-duration:0s!important}}')
  return rules.join('\n')
}
