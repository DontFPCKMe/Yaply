import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultScheme, validateScheme, validateStyle, DEFAULT_MOTION, UI_PERMISSIONS } from '../src/ui-system/schema'
import { validatePackage, safePath } from '../src/ui-system/packages'
import { callUiBusiness } from '../src/ui-system/bridge'
import { componentMotionCss, DEFAULT_STEPS } from '../src/ui-system/motion'
import { fixturePackage } from './ui-fixture/design'
const pkg=()=>validatePackage({format:'yh-ui-component',version:1,id:'test.widget',name:'Test',entry:'index.html',files:{'index.html':'<div>Test</div>'},permissions:UI_PERMISSIONS})
function fixture(){
 const sent:string[]=[],events:any[]=[],opened:any[]=[],navigated:any[]=[];let allow=[...UI_PERMISSIONS]
 const current={id:'group',type:2,name:'测试群'}
 const ctx:any={auth:{state:{status:'ready',user:{id:'owner'},token:'SECRET'}},lock:{isLocked:false},chat:{state:{current,conversations:[{...current,unread:2,token:'SECRET',members:[{credential:'PRIVATE'}]}],messages:[{id:'m',sender:'Me',type:1,ts:1,content:{text:'正文',token:'SECRET'},token:'SECRET'}]},async send(s){sent.push(s)},async open(c){opened.push(c)}},console:{pages:[{path:'/'},{path:'/account'}],goto(p){navigated.push(p)}},emit(...e){events.push(e)},ui:{confirm:async()=>true}}
 const runtime:any={grants:async()=>allow}
 return {ctx,runtime,sent,events,opened,navigated,revoke:()=>allow=[]}
}
test('data-only schemes migrate v0 and reject future versions, prototype ids, cyclic parents and unsafe locators',()=>{
 const s=defaultScheme();assert.equal(validateScheme({...s,version:0}).version,1)
 assert.throws(()=>validateScheme({...s,version:999}))
 assert.throws(()=>validateScheme({...s,nodes:JSON.parse('{"__proto__":{}}')}))
 assert.throws(()=>validateScheme({...s,nodes:{one:{parent:'two'},two:{parent:'one'}}}))
 assert.throws(()=>validateScheme({...s,nodes:{'native:one':{selector:'body *'}}}))
 assert.doesNotThrow(()=>validateScheme({...s,nodes:{'native:one':{selector:'[data-ui-id="navigation"] > button:nth-of-type(1)'}}}))
})
test('host styles reject resource loading, selector escapes and script expressions while keeping layout styles',()=>{
 for(const value of [{'background':'url(https://example.com)'},{'color':'red;display:none'},{'color':'red}body{display:none'},{'background':'expression(alert(1))'},{'z-index':'2147483647'},{'behavior':'x'},{'color':'red!important'}])assert.throws(()=>validateStyle(value))
 assert.deepEqual({...validateStyle({'display':'grid','grid-template-columns':'repeat(2,minmax(0,1fr))','color':'var(--fg)','--yh-accent':'#abc'})},{'display':'grid','grid-template-columns':'repeat(2,minmax(0,1fr))','color':'var(--fg)','--yh-accent':'#abc'})
})
test('component manifests bound paths, bytes, permissions and property defaults',()=>{
 for(const path of ['../secret','/absolute','C:/x','x/../file','x\\y'])assert.throws(()=>safePath(path))
 assert.throws(()=>validatePackage({...pkg(),permissions:['secure.read']}))
 assert.throws(()=>validatePackage({...pkg(),files:{'index.html':'x'.repeat(5*1024*1024)}}))
 assert.throws(()=>validatePackage({...pkg(),properties:{n:{type:'number',default:'bad'}}}))
 assert.equal(pkg().format,'yh-ui-component')
})
test('SDK projections exclude credentials and raw API objects',async()=>{
 const f=fixture(),p=pkg()
 assert.deepEqual(await callUiBusiness(f.ctx,f.runtime,p,'conversations.list',{}),[{id:'group',type:2,name:'测试群',unread:2}])
 assert.deepEqual(await callUiBusiness(f.ctx,f.runtime,p,'messages.list',{}),[{id:'m',sender:'Me',type:1,text:'正文',ts:1}])
 await assert.rejects(callUiBusiness(f.ctx,f.runtime,p,'secure.read',{}),/方法不存在/)
 await assert.rejects(callUiBusiness(f.ctx,f.runtime,p,'__proto__',{}),/方法不存在/)
})
test('permissions, lock, login, navigation target and text bounds are enforced',async()=>{
 const f=fixture(),p=pkg()
 await assert.rejects(callUiBusiness(f.ctx,f.runtime,p,'navigation.open',{path:'https://evil.test'}),/未注册/)
 await assert.rejects(callUiBusiness(f.ctx,f.runtime,p,'composer.setText',{text:'x'.repeat(8001)}),/8000/)
 await callUiBusiness(f.ctx,f.runtime,p,'composer.setText',{text:'可见草稿'})
 assert.deepEqual(f.events[0],['ui-system/composer',{text:'可见草稿',chatId:'group',chatType:2}])
 f.revoke();await assert.rejects(callUiBusiness(f.ctx,f.runtime,p,'messages.list',{}),/未授权/)
 f.ctx.lock.isLocked=true;await assert.rejects(callUiBusiness(f.ctx,f.runtime,p,'messages.list',{}),/登录并解锁/)
 f.ctx.lock.isLocked=false;f.ctx.auth.state.status='guest';await assert.rejects(callUiBusiness(f.ctx,f.runtime,p,'messages.list',{}),/登录并解锁/)
})
test('send confirmation cancellation, switched account, changed conversation, revocation and disposed component cannot send',async()=>{
 for(const mode of ['cancel','account','conversation','revoke','dispose']) {
  const f=fixture(),p=pkg();let alive=true
  f.ctx.ui.confirm=async()=>{if(mode==='cancel')return false;if(mode==='account')f.ctx.auth.state.user.id='different';if(mode==='conversation')f.ctx.chat.state.current={id:'other',type:2};if(mode==='revoke')f.revoke();if(mode==='dispose')alive=false;return true}
  await assert.rejects(callUiBusiness(f.ctx,f.runtime,p,'messages.send',{text:'禁止发送'},()=>alive))
  assert.deepEqual(f.sent,[],mode)
 }
 const f=fixture();await callUiBusiness(f.ctx,f.runtime,pkg(),'messages.send',{text:'已确认'});assert.deepEqual(f.sent,['已确认'])
})
test('permission hashing delay cannot cross account boundaries',async()=>{
 const f=fixture();f.runtime.grants=async()=>{f.ctx.auth.state.user.id='other';return UI_PERMISSIONS}
 await assert.rejects(callUiBusiness(f.ctx,f.runtime,pkg(),'composer.setText',{text:'wrong account'}),/状态已变化/)
 assert.deepEqual(f.events,[])
})

test('design packs round-trip styles, complete layouts and motion while rejecting escaped targets', async()=>{
 const p=validatePackage(fixturePackage()),s=validateScheme({...defaultScheme(),design:p.design})
 assert.equal(s.design?.layouts.length,3)
 assert.equal(s.design?.surfaces.cards?.['border-radius'],'12px')
 assert.equal(validateScheme(JSON.parse(JSON.stringify(s))).design?.motion.duration,150)
 assert.equal(validatePackage(JSON.parse(JSON.stringify(p))).design?.defaultLayout,'qa.left')
 for (const patch of [
  {surfaces:{'body *':{display:'none'}}},
  {surfaces:{buttons:{background:'url(https://evil.test)'}}},
  {motion:{...p.design!.motion,duration:Infinity}},
  {motion:{...p.design!.motion,easing:'ease;display:none'}},
  {layouts:[{id:'bad',name:'循环',nodes:{one:{parent:'two'},two:{parent:'one'}}}]},
  {layouts:[p.design!.layouts[0],p.design!.layouts[0]]},
 ])assert.throws(()=>validatePackage({...p,design:{...p.design,...patch}}))
 assert.equal(pkg().design,undefined,'Legacy sandbox components remain compatible')
})

test('per-control animation triggers survive export and import and migrate legacy motion', () => {
 const input = { ...defaultScheme(), nodes: {
  button: { motion: { hover: { ...DEFAULT_STEPS.hover, duration: 370, delay: 44 }, press: DEFAULT_STEPS.press } },
  legacy: { motion: { ...DEFAULT_MOTION, enabled: false } },
 }}
 const check = () => validateScheme(JSON.parse(JSON.stringify(input)))
 const scheme = check()
 assert.deepEqual(scheme.nodes.button.motion, input.nodes.button.motion)
 assert.equal(scheme.nodes.legacy.motion?.enter?.effect, 'none')
 assert.equal(scheme.nodes.legacy.motion?.press?.effect, 'none')
 const hover = input.nodes.button.motion.hover
 hover.easing = 'cubic-bezier(.2, .8, .3, 1)'
 assert.equal(check().nodes.button.motion?.hover?.easing, hover.easing)
 for (const easing of ['cubic-bezier(2,0,0,1)', 'cubic-bezier(.,0,0,1)', 'ease-out;display:none']) {
  hover.easing = easing
  assert.throws(check, /曲线/)
 }
 hover.easing = 'ease-out'
 hover.duration = -1
 assert.throws(check, /超出范围/)
})
test('states, palette, interaction and icon constraints survive portable export', () => {
 const pack = fixturePackage()
 const design = { ...pack.design, interactions:{messageDoubleClick:'reply',ripple:true},icons:{chat:'M1 2L4 6Z'},
   surfaceMotion:{menus:{enter:DEFAULT_STEPS.enter}},palette:{acc:'#3598da'},states:{conversations:{selected:{color:'#fff'}}} }
 const round = validatePackage(JSON.parse(JSON.stringify({...pack,design})))
 assert.deepEqual(round.design?.interactions,design.interactions)
 assert.equal(round.design?.states?.conversations?.selected?.color,'#fff')
 for(const bad of [{icons:{chat:'<svg onload=foo>'}},{interactions:{messageDoubleClick:'send'}},{interactions:{ripple:1}},
   {palette:{token:'#aaa'}},{darkPalette:{acc:'url(x)'}},{surfaceMotion:{body:{}}},
   {states:{buttons:{hover:{background:'image-set("https://invalid")'}}}},{states:{buttons:{other:{}}}}]){
   assert.throws(()=>validatePackage({...pack,design:{...design,...bad}}))
 }
})

test('imported package motion supports named controls, instance overrides, and software fallback', () => {
 const input = validatePackage({
  ...pkg(),
  motion: { enter: { ...DEFAULT_STEPS.enter, effect: 'rise' } },
  controlMotion: { apply: { label: '应用', motion: { hover: { ...DEFAULT_STEPS.hover, effect: 'lift', amount: 5 } } }, inherited: {} },
 })
 assert.equal(input.motion?.enter?.effect, 'rise')
 assert.equal(input.controlMotion?.apply.label, '应用')
 assert.equal(input.controlMotion?.inherited.motion, undefined)
 const original = componentMotionCss(input)
 assert.match(original, /translate:0px -5px/)
 assert.match(original, /brightness\(1.06\)/)
 const overrides = { apply: { hover: { ...DEFAULT_STEPS.hover, effect: 'none' as const } } }
 const scheme = validateScheme({ ...defaultScheme(), nodes: { widget: { kind: 'component', controlMotion: overrides } } })
 assert.deepEqual(scheme.nodes.widget.controlMotion, overrides)
 assert.doesNotMatch(componentMotionCss(input, scheme.nodes.widget.controlMotion), /translate:0px -5px/)
 assert.throws(() => validatePackage({ ...input, controlMotion: {'bad"]': {}} }), /控件 ID/)
 assert.throws(() => validatePackage({ ...input, controlMotion: { apply: { motion: { ...input.motion, unexplained: {} } } } }), /未知控件动画/)
})

test('design tracks round-trip and reject arbitrary selectors, styles and invalid timing', async () => {
  const {validateDesign}=await import('../src/ui-system/schema')
  const {appearanceCss}=await import('../src/ui-system/appearance')
  const track={duration:241,easing:'ease-out',frames:[{y:8,scale:.98},{y:0,scale:1}]}
  const raw={name:'test',surfaces:{},layouts:[],motion:DEFAULT_MOTION,tracks:{screen:track}}
  const d=validateDesign(JSON.parse(JSON.stringify(raw)))
  assert.deepEqual(d.tracks,raw.tracks)
  assert.match(appearanceCss(d,'html'),/yh-track-screen 241ms/)
  d.motion.enabled=false
  assert.doesNotMatch(appearanceCss(d,'html'),/yh-track-screen/)
  for (const tracks of [{'body *':track},{screen:{...track,duration:-1}},{screen:{...track,easing:'invalid'}},{screen:{...track,frames:[{color:'red'},{}]}},{screen:{...track,press:{x:500}}}])
    assert.throws(()=>validateDesign({...raw,tracks}))
})
