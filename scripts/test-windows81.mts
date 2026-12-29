import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {LuaFactory} from 'wasmoon'
import {strToU8,zipSync} from 'fflate'
import {readPackage} from '../src/plugins/murexide/package'
import {compileLua} from '../src/plugins/murexide/syntax'
import {validateScheme,defaultScheme} from '../src/ui-system/schema'
import {searchSettings} from '../src/core/settings-catalog'
test('v1 responsive overrides and bounds',()=>{
 const v={...defaultScheme(),compactWidth:620,mediumWidth:1050,nodes:{messages:{mediumStyle:{gap:'8px'}}}}
 assert.equal(validateScheme(JSON.parse(JSON.stringify(v))).nodes.messages.mediumStyle?.gap,'8px')
 assert.throws(()=>validateScheme({...v,mediumWidth:620}))
 assert.throws(()=>validateScheme({...v,nodes:{messages:{mediumStyle:{background:'url(x)'}}}}))
})
test('settings search',()=>{
 for(const [query,dest] of [['在线设备','security'],['Markdown','editor'],['Murexide','plugins'],['下载目录','files']]) assert.equal(searchSettings(query)[0].category,dest)
 assert.equal(searchSettings('反撤回').length,0)
})
test('Murexide level 4 package and real Lua renderer',async()=>{
 const make=(minVersion:number)=>zipSync({'manifest.json':strToU8(JSON.stringify({id:'example',minVersion,permissions:['clipboard','unknown']})),
 'pages/pages.json':strToU8('[{"id":"home","subtitle":"Sample"}]'),
 'pages/home.lua':strToU8('setContent(Column(width="fill",paddingH=14,children={Text(content="hello",size=16), Button(content="ok",onClick=function() Paste() end)}))')})
 assert.throws(()=>readPackage(make(5)))
 const plugin=readPackage(make(4))
 assert.deepEqual(plugin.permissions,['clipboard'])
 assert.equal(plugin.pages[0].subtitle,'Sample')
 const lua=await new LuaFactory().createEngine({injectObjects:false,enableProxy:false})
 try {
  let called=''
  lua.global.set('_yhHost',async (name:string)=>{called=name;return ''})
  lua.doStringSync(readFileSync('src/plugins/murexide/bootstrap.lua','utf8'))
  lua.global.set('pageId','home')
  const {page}=await lua.doString(compileLua(plugin.scripts['pages/home.lua'])+';return __yhRender()')
  assert.equal(page.paddingH,14)
  assert.equal(page.children[0].size,16)
  await lua.doString('__yhCallback(1)')
  assert.equal(called,'Paste')
 } finally {lua.global.close()}
})
