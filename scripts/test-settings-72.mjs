import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { readFile } from 'node:fs/promises'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({root:process.env.UI_SYSTEM_ROOT || process.cwd(),configFile:false,plugins:[vue()],server:{host:'127.0.0.1',port:0},logLevel:'error'})
await server.listen()
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage']})
const context = await browser.newContext({viewport:{width:1328,height:812}})
const page = await context.newPage()
const errors=[]
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
page.setDefaultTimeout(25000)
const pack = JSON.parse(await readFile(process.env.YH_TEST_THEME || process.argv[2],'utf8'))
const gotoChat = () => page.evaluate(()=>window.__qa.ctx.console.goto('/'))
const openChat = () => page.evaluate(()=>window.__qa.ctx.chat.open(window.__qa.ctx.chat.state.conversations.find(c=>c.id==='normal')))
const button = name => page.getByRole('button',{name,exact:true})
const style = (sel,key) => page.locator(sel).first().evaluate((el,k)=>getComputedStyle(el)[k],key)
const settings = async()=>{await button('账号与配置').click(); await button('UI 设置').click()}
const upload = async p=>page.locator('.yh-ui-file input').setInputFiles({name:'sample.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(p))})
const input = page.getByLabel('聊天消息',{exact:true})
async function shot(name) {
 if (process.env.UI_SHOTS) await page.screenshot({path:process.env.UI_SHOTS+'/'+name+'.png'})
}
try {
 await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/scripts/ui-fixture/index.html?ui-system&tray-test',{waitUntil:'domcontentloaded',timeout:45000})
 await page.waitForFunction(()=>window.__qa?.ctx.uiSystem?.state.loaded)
 await openChat()
 await input.fill('未发送的草稿')
 await page.evaluate(()=>{let bits=0; window.__TAURI__={core:{invoke:async(cmd,{mode})=>{if(cmd==='tray_preferences')return bits=mode??bits}}}})
 await settings()
 const picker=page.locator('.yh-ui-file button')
 const [dialog]=await Promise.all([page.waitForEvent('filechooser'),picker.click()])
 await dialog.setFiles(process.env.YH_TEST_THEME || process.argv[2])
 await page.getByRole('status').filter({hasText:'全界面设计包已应用'}).waitFor()
 const font = page.locator('[data-setting-id=local-font] input')
 await font.setInputFiles(process.env.TEST_FONT || '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')
 await button('恢复默认字体').waitFor()
 assert.ok((await style('body','fontFamily')).includes('YhLocal'))
 await font.setInputFiles({name:'broken.ttf',mimeType:'font/ttf',buffer:Buffer.from('broken')})
 await page.locator('[data-setting-id=local-font] [role=alert]').waitFor()
 assert.ok((await style('body','fontFamily')).includes('YhLocal'))
 assert.equal(await page.locator('.tray-row').count(),0)
 await page.setViewportSize({width:900,height:750})
 await font.setInputFiles({name:'字体名称'.repeat(24)+'.ttf',mimeType:'font/ttf',buffer:await readFile(process.env.TEST_FONT || '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf')})
 await page.locator('.font-line span').filter({hasText:'字体名称'}).waitFor()
 assert.ok(await page.locator('.font-line').evaluate(e=>e.scrollWidth<=e.clientWidth))
 await button('常规').click()
 const switches=page.locator('.tray-row')
 for (let i of [0,1,0]) await switches.nth(i).click()
 assert.equal(await switches.nth(0).getAttribute('aria-checked'),'false')
 assert.equal(await switches.nth(1).getAttribute('aria-checked'),'true')
 await button('UI 设置').click()
 await button('恢复默认字体').waitFor()
 await page.evaluate(()=>{
   const original=window.__TAURI__.core.invoke
   window.__TAURI_INTERNALS__={}
   window.__TAURI__.core.invoke=async(cmd,args)=>{
     if(cmd!=='pick_ui_file')return original(cmd,args)
     const scheme={...window.__qa.ctx.uiSystem.scheme.value,name:'测试导入'}
     return new TextEncoder().encode('scheme.json\0'+JSON.stringify(scheme)).buffer
   }
 })
 await picker.click()
 await page.locator('.yh-ui-hero h3').filter({hasText:'测试导入'}).waitFor()
 await page.evaluate(()=>{delete window.__TAURI_INTERNALS__})
 const other=await page.context().newPage()
 await other.goto(new URL('/scripts/ui-fixture/index.html',page.url()).href)
 assert.equal(await other.evaluate(async()=>{const m=await import('/src/ui-system/local-font.ts'); await m.localFont(); return document.documentElement.classList.contains('yh-local-font')}),true)
 await other.close()
 await button('恢复默认字体').click()
 await button('导入字体').waitFor()
 for(const width of [1275,900,1600]){
   await page.setViewportSize({width,height:825})
   await page.waitForTimeout(300)
   const rect=async sel=>page.locator(sel).first().boundingBox()
   const ui=await rect('.yh-ui-hero')
   console.log(width,ui,await rect('.settings-nav-item'),await rect('.yh-ui-primary'))
   assert.equal(await page.locator('.yh-ui-settings .k-body').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true)
   await button('常规').click()
   await page.locator('[data-setting-id=resource-mode]').waitFor()
   await page.waitForTimeout(450)
   const general=await rect('.settings-content .k-card')
   console.log(general)
   assert.ok(Math.abs(ui.width-general.width)<2 && Math.abs(ui.x-general.x)<2)
   await button('UI 设置').click()
   await font.waitFor({state:'attached'})
 }
 for(let i=0;i<2;i++){
   await page.evaluate(()=>window.dispatchEvent(new CustomEvent('yh-tray',{detail:true})))
   await page.locator('.console').waitFor({state:'detached',timeout:3000})
   await page.evaluate(()=>window.dispatchEvent(new CustomEvent('yh-tray',{detail:false})))
   await page.locator('.yh-ui-settings').waitFor({timeout:3500})
 }
 assert.deepEqual(errors,[])
 console.log('PASS')
} finally {await browser.close();await server.close()}
