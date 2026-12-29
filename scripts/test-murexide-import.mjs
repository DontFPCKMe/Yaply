import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { mkdir, writeFile } from 'node:fs/promises'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({root:process.env.UI_SYSTEM_ROOT || process.cwd(),configFile:false,plugins:[vue()],server:{host:'127.0.0.1',port:0},logLevel:'error'})
await server.listen()
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[]
page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE',e.message)})
page.setDefaultTimeout(15000)
const qa=process.env.UI_DESIGN_QA_DIR || '/tmp/yh-ui-design-qa';await mkdir(qa,{recursive:true})
const base='http://127.0.0.1:'+server.httpServer.address().port
const gotoChat=()=>page.evaluate(()=>window.__qa.ctx.console.goto('/'))
const style=(selector,key)=>page.locator(selector).first().evaluate((el,key)=>getComputedStyle(el)[key],key)
try {
 await page.route('**/*wallpaper.png', route => route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#e3d9ff"/><stop offset="1" stop-color="#cde9ef"/></linearGradient></defs><path fill="url(#g)" d="M0 0H800V600H0Z"/></svg>'}))
 await page.goto(base+'/scripts/ui-fixture/index.html?ui-system&ui-design')
 await page.waitForFunction(()=>window.__qa?.ctx.uiSystem?.state.loaded)
 const {zipSync,strToU8}=await import('fflate')
 const bytes=zipSync({'manifest.json':strToU8(JSON.stringify({id:'test84',version:1,enabled:false,name:'ZIP 演示'})),'onInstalled.lua':strToU8('local ok=true')})
 const file={name:'测试.ZIP',mimeType:'application/zip',buffer:Buffer.from(bytes)}
 const pkg=JSON.parse(await (await import('node:fs/promises')).readFile(process.env.YH_TEST_THEME,'utf8'))
 await page.evaluate(async()=>{
   const c=window.__qa.ctx
   const {idbOpen}=await import('/src/core/idb.ts')
   const {createMurexideHost}=await import('/src/plugins/murexide/host.ts')
   const {default:Market}=await import('/src/console/pages/MarketPage.vue')
   const {default:Plugins}=await import('/src/console/pages/PluginsPage.vue')
   c.inject=()=>{}
   c.ui.confirm=async title=>{(window.confirmations??=[]).push(title);return true}
   c.ui.toast=()=>{}
   c.app={list:()=>[],services:new Map(),watch:()=>()=>{}}
   c.console.state.entries??=[]
   c.market={state:{installed:[],loading:false},murexide:await createMurexideHost(c,await idbOpen('qa84'))}
   c.console.pages.push({name:'市场',path:'/market',component:Object.freeze(Market)},{name:'插件',path:'/plugins',component:Object.freeze(Plugins)})
   c.console.goto('/market')
 })
 const button=page.getByRole('button',{name:'导入 Murexide ZIP'})
 const choose=async file=>{
   const [dialog]=await Promise.all([page.waitForEvent('filechooser'),button.click()])
   await dialog.setFiles(file)
 }
 await choose([])
 await choose({...file,name:'x.json'})
 await page.getByText('请选择 Murexide ZIP 插件包').waitFor()
 await choose(file)
 await page.waitForTimeout(1300)
 await page.getByText('ZIP 演示',{exact:true}).waitFor()
 await page.evaluate(pkg=>{
   const c=window.__qa.ctx
   c.uiSystem.importDesign(pkg)
   c.console.goto('/account')
 },pkg)
 await page.locator('.settings-nav-item').getByText('插件',{exact:true}).click()
 await button.waitFor()
 await page.evaluate(data=>{
   window.__TAURI_INTERNALS__={}
   window.__TAURI__={core:{invoke:async cmd=>{
     if(cmd!=='pick_ui_file')throw Error(cmd)
     return new Uint8Array([...new TextEncoder().encode('原生.zip'),0,...data]).buffer
   }}}
 },Array.from(bytes))
 await button.click()
 await page.waitForFunction(()=>window.confirmations.length===2)
 await page.evaluate(()=>window.__TAURI__.core.invoke=async()=>{throw Error('文件超限')})
 await button.click()
 await page.getByText(/文件超限/).waitFor()
 const alt=page.locator('.lua-import input')
 await alt.waitFor()
 await alt.setInputFiles(file)
 await page.waitForFunction(()=>window.confirmations.length===3)
 assert.deepEqual(await page.evaluate(()=>window.confirmations),['导入 Murexide 插件','替换 Murexide 插件','替换 Murexide 插件'])
 assert.deepEqual(errors,[])
 console.log('PASS ZIP selection, cancel, invalid file, Lua validation, IndexedDB, mocked native picker and fallback')
} finally {await browser.close();await server.close()}
