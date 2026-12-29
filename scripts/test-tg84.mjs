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
 await page.evaluate(async()=>{
   const c=window.__qa.ctx
   const {stickersPlugin}=await import('/src/plugins/stickers.ts')
   c.console.addEntry=()=>{}
   stickersPlugin.apply(c)
 })
 await page.evaluate(()=>window.__qa.ctx.chat.open(window.__qa.ctx.chat.state.conversations.find(c=>c.id==='normal')))
 const pkg=JSON.parse(await (await import('node:fs/promises')).readFile(process.env.YH_TEST_THEME,'utf8'))
 await page.evaluate(pkg=>window.__qa.ctx.uiSystem.importDesign(pkg),pkg)
 await page.waitForSelector('html[data-tg-full] .tg-attach')
 for (const [id,w] of [['wide',390],['focus',268],['desktop',310]]) {
   await page.evaluate(id=>window.__qa.ctx.uiSystem.applyLayout(id),id)
   await page.waitForTimeout(400)
   assert.equal(await style('.chat-side','width'),w+'px')
 }
 await page.route('**/sample.png',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="420" height="186"><rect width="420" height="186" fill="#147db3"/></svg>'}))
 for(const width of [1100,390]){
   await page.setViewportSize({width,height:1024})
   await page.evaluate(()=>{
     const c=window.__qa.ctx
     const msg=(id,type,content,right)=>({id,type,content,right,sender:'Alice',senderId:right?'42':'123',ts:Date.now(),chatType:2})
     c.chat.state.messages=[
       msg('file84',4,{file_name:'exam_questions.md',file_size:15012,file_url:'abc'},true),
       msg('photo84',2,{image_url:location.origin+'/sample.png',width:420,height:186},false),
       msg('video84',10,{video_url:'sample.mp4',video_time:24,width:180,height:320},true)]
   })
   await page.waitForTimeout(650)
   await page.screenshot({path:qa+'/media'+width+'.png'})
   for(const key of ['file84','photo84','video84']){
     const box=page.locator('[data-mid='+key+']')
     const time=await box.locator('.inside-time').boundingBox(), bubble=await box.locator('.bubble').boundingBox()
     assert.ok(time.height<26 && time.width>20 && time.x+time.width<=bubble.x+bubble.width+1 && time.y+time.height<=bubble.y+bubble.height+1,JSON.stringify({time,bubble}))
   }
   assert.equal(await style('.inside-time .t','whiteSpace'),'nowrap')
   assert.equal(await style('.tg-circle','width'),'44px')
   assert.ok(await page.locator('.video-actions button').isVisible())
   assert.ok(await page.locator('.els img.media').isVisible())
 }
 await page.evaluate(()=>{
   window.__TAURI__={core:{invoke:async()=>''}}
   const original=window.fetch
   window.fetch=(url,opts)=>{
     if(!String(url).startsWith('/local-download?'))return original(url,opts)
     return Promise.resolve(new Response(new ReadableStream({start(controller){
       const write=obj=>controller.enqueue(new TextEncoder().encode(JSON.stringify(obj)+'\n'))
       write({received:100,total:200})
       opts.signal.addEventListener('abort',()=>controller.error(new DOMException('cancel','AbortError')))
       window.finishDownload=()=>write({ok:true,path:'test'})
     }})))
   }
 })
 for(const selector of ['.file-attachment .file','.video-actions button']){
   const button=page.locator(selector)
   await button.click()
   await page.waitForSelector(selector+'[aria-label^="取消下载"]')
   if(selector.includes('file'))await page.waitForFunction(()=>getComputedStyle(document.querySelector('.tg-circle')).getPropertyValue('--progress').trim()==='50%')
   await button.click()
   await page.waitForSelector(selector+'[aria-label^="下载"]')
   await button.click()
   await page.waitForSelector(selector+'[aria-label^="取消下载"]')
   await page.evaluate(()=>window.finishDownload())
   await page.waitForSelector(selector+'[aria-label^="打开"]')
 }
 await page.evaluate(()=>delete window.__TAURI__)
 console.log('PASS simulated streaming progress, cancel, retry, saved file and video')
 for(const path of ['/account','/contacts']){
   await page.evaluate(path=>window.__qa.ctx.console.goto(path),path)
   for(const width of [1100,390]){
     await page.setViewportSize({width,height:780})
     await page.waitForTimeout(600)
     await page.screenshot({path:qa+'/'+path.slice(1)+width+'.png'})
     if(path==='/account') assert.ok(await page.locator('.settings-nav').isVisible())
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
   }
 }
 await page.evaluate(()=>window.__qa.ctx.uiSystem.reset())
 await page.waitForSelector('html:not([data-tg-full])')
 assert.deepEqual(errors,[])
 console.log('PASS layouts, media, contacts, settings, reset')
}finally{await browser.close();await server.close()}
