// Only the host can select elements. Packs supply bounded numeric transforms.
export const tracks = {
  screen: '.console .yh-screen',
  drawer: '.console.nav-drawer .rail',
  shade: '.console.nav-drawer .nav-shade',
  menuIcon: '.console .menu-lines',
  menuStroke: '.console .menu-lines path',
  switchKnob: '.console .settings-content input[type=checkbox]::before',
  search: '.console .search.has-drawer input',
  settingsSearch: '.console .settings-search',
  settingsEnter: '.console .settings-page>.settings-fade-enter-active',
  settingsLeave: '.console .settings-page>.settings-fade-leave-active',
  navigationIcon: '.console :is(.rail-btn,.settings-nav-item) svg',
  actionIcon: '.console :is(.chat-header,.composer,.chat-jumps) button:enabled svg',
  toolsIcon: '.console .composer :is(.inline-tools,.tg-attach) svg',
  sendIcon: '.console :is(.send-row button,button.tg-send) svg',
  jumpIcon: '.console .chat-jumps button svg',
  avatar: '.console .conversation-item>img',
  selectedAvatar: '.console .conversation-item.active>img',
  senderAvatar: '.console .message-row>.av',
  bubble: '.console .message-row .bubble',
  inputLine: '.console .composer .line:after',
  selection: '.console .selbar',
  checkmark: '.console .message-row .pick',
  media: '.console .bubble :is(img.media,img.sticker,.video-preview)',
  play: '.console .video-preview .play-badge',
  viewer: '.viewer-mask',
  viewerBar: '.viewer-mask .viewer-bar',
  menuRow: ':is(.mm-item,.rm-item,.more-item,.composer-more-menu button)',
  contact: '.console .contact-card',
  tabs: '.console :is(.pin-tabs,.contact-tabs,.bot-sidebar nav) button',
  composerMenu: '.console :is(.composer-more-menu,.tg-toolbar)',
  toolbar: '.console .composer-format',
  searchRow: '.console .gs-item',
  quote: '.console .bubble .quote',
  incoming: '', outgoing: '', ripple: '',
} as const
export type TrackName = keyof typeof tracks
export type Frame = Partial<Record<'x'|'y'|'scale'|'scaleX'|'rotate'|'opacity',number>>
export interface Track {
  duration:number; easing:string; frames?:Frame[]
  hover?:Frame; press?:Frame; selected?:Frame; disabled?:Frame; focus?:Frame
}
export type Tracks = Partial<Record<TrackName,Track>>
const bounds = { x:[-60,60], y:[-60,60], scale:[0,1.5], scaleX:[0,1.5], rotate:[-360,360], opacity:[0,1] }
export function readTrack(raw:any, valid:(s:unknown)=>boolean): Track {
  const fail = () => { throw new Error('动画轨道参数无效') }
  if (!raw || !Number.isFinite(raw.duration) || raw.duration<0 || raw.duration>1000 || !valid(raw.easing)) fail()
  const out:Track={duration:raw.duration,easing:raw.easing}
  function frame(v:any):Frame {
    if (!v || typeof v!=='object' || Array.isArray(v)) fail()
    for (const [key,n] of Object.entries(v)) {
      if (!Object.hasOwn(bounds,key)) fail()
      const [min,max]=bounds[key as keyof Frame]
      if (typeof n!=='number' || !Number.isFinite(n) || n<min || n>max) fail()
    }
    return {...v}
  }
  if (raw.frames!==undefined) {
    if (!Array.isArray(raw.frames) || raw.frames.length<2 || raw.frames.length>8) fail()
    out.frames=raw.frames.map(frame)
  }
  for(const state of ['hover','press','selected','disabled','focus'] as const)
    if(raw[state]!==undefined) out[state]=frame(raw[state])
  return out
}
export function frameStyle(f:Frame) {
  const style:Record<string,string>={}
  if(f.x!==undefined || f.y!==undefined) style.translate=(f.x??0)+'px '+(f.y??0)+'px'
  if(f.scale!==undefined) style.scale=String(f.scale)
  if(f.scaleX!==undefined) style.scale=f.scaleX+' 1'
  if(f.rotate!==undefined) style.rotate=f.rotate+'deg'
  if(f.opacity!==undefined) style.opacity=String(f.opacity)
  return style
}
function css(frame:Frame, priority='') {
  return Object.entries(frameStyle(frame)).map(([k,v])=>k+':'+v+priority).join(';')
}
export function trackCss(config:Tracks, scope:string) {
  const rules:string[]=[]
  for(const id of Object.keys(config) as TrackName[]) {
    const t=config[id], target=tracks[id]
    if(!t || !target || !t.duration) continue
    const selector=scope+' '+target, time=t.duration+'ms '+t.easing
    if(t.frames) {
      const name='yh-track-'+id
      rules.push('@keyframes '+name+'{'+t.frames.map((f,i,all)=>100*i/(all.length-1)+'%{'+css(f)+'}').join('')+'}')
      rules.push(selector+'{animation:'+name+' '+time+' backwards!important}')
      if(id==='settingsEnter'||id==='settingsLeave')
        rules.push(selector+'{transition:none!important;transform:none!important;opacity:1!important}')
    }
    if(id==='drawer'){
      rules.push(selector+'{transition:transform '+time+',visibility 0s '+t.duration+'ms!important}')
      rules.push(scope+' .console.nav-expanded .rail{transition-delay:0s!important}')
      continue
    }
    if(t.frames && !t.hover && !t.press && !t.focus && !t.selected && !t.disabled) continue
    const props=['scale','translate','rotate','opacity','transform','border-color','background-color','box-shadow','padding-left']
    rules.push(selector+'{transition:'+props.map(p=>p+' '+time).join(',')+'!important}')
    const parentButton=target.includes('button') && target.endsWith(' svg')
    const states={
      hover:parentButton?target.replace(/ svg$/,':hover svg'):target+':hover',
      press:id==='avatar'?'.console .conversation-item:active>img':id==='navigationIcon'?target.replace(' svg',':active svg'):
        parentButton?target.replace(/ svg$/,':active svg'):target+':active'+(id==='bubble'?':not(:has(button,video,audio,a,input))':''),
      disabled:target.replace(/ svg$/,':disabled svg'),
      selected:id==='bubble'?'.console .message-row.picked .bubble':id==='toolsIcon'?target.replace(' svg','[aria-expanded=true] svg'):target+'.active',
      focus:target.replace(/:after$/, '')+':focus-within'+(id==='inputLine'?':after':''),
    }
    for(const key of Object.keys(states) as (keyof typeof states)[]) {
      const frame=t[key]
      if(!frame) continue
      const rule=scope+' '+states[key]+'{'+css(frame,'!important')+'}'
      rules.push(key==='hover'?'@media(hover:hover){'+rule+'}':rule)
    }
  }
  return '@media(prefers-reduced-motion:no-preference){'+rules.join('\n')+'}'
}
