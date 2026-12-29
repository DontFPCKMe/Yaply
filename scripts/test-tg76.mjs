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
 await page.evaluate(pkg=>{const c=window.__qa.ctx;c.uiSystem.importDesign(pkg);const n=Date.now();c.chat.state.messages=[{id:'a',sender:'Alice',senderId:'123',type:1,chatType:2,content:{text:'Hello'},ts:n-50000},{id:'b',sender:'Alice',senderId:'123',type:1,chatType:2,content:{text:'Test'},ts:n-20000},{id:'c',sender:'Bob',right:true,senderId:'42',type:1,chatType:2,content:{text:'OK'},ts:n-1000},{id:'d',sender:'Bob',senderId:'42',right:true,chatType:2,type:4,content:{file_name:'yunhulaoda-desktop-1.0.75-x86_64-setup.exe',file_size:300000,file_url:'abc'},ts:n}]},pkg)
 await page.waitForTimeout(800)
 const shot=()=>page.screenshot({path:qa+'/tg.png'})
 await shot()
 console.log(await page.evaluate(()=>[...document.querySelectorAll('.tg-actions,.chat-side,.message-row,.bubble,.conversation-item,.chat-header,.composer,.line,.inside-time,.tg-circle,.messages')].slice(0,25).map(e=>[e.className,...['x','y','width','height'].map(k=>Math.round(e.getBoundingClientRect()[k]))])))
 await page.locator('.composer-footer .bar-row').waitFor()
 assert.equal(await page.locator('.tg-actions').count(),0)
 await page.evaluate(()=>{const c=window.__qa.ctx.chat; c.state.conversations[0].pinned=true; c.groups.pinMode='top'; c.groups.pinnedCollapsed=false})
 await page.locator('.pinned-toggle').click()
 assert.equal(await page.locator('.pinned-toggle').getAttribute('aria-expanded'),'false')
 await page.locator('.pinned-toggle').click()
 await page.evaluate(()=>window.__qa.ctx.chat.groups.pinMode='tabs')
 await page.locator('#pin-tab-pinned').click()
 await page.locator('.pin-ico').first().waitFor()
 await page.locator('#pin-tab-unpinned').click()
 await page.evaluate(()=>window.__qa.ctx.chat.groups.pinMode='top')
 console.log('PASS toolbar and both pin modes')
 assert.equal(await style('.chat-header','height'),'54px')
 assert.equal(await style('.conversation-item','height'),'62px')
 assert.ok(parseFloat(await style('.composer','height'))>50)
 assert.equal(await page.locator('.tg-circle').count(),1)
 await page.locator('.composer textarea').click()
 for (const cancel of [true,false]) {
   await page.locator('.composer-audio > button').click()
   await page.getByRole('button',{name:'录音',exact:true}).click()
   await page.locator('.voice-time').waitFor()
   await page.waitForFunction(()=>window.__qa.ctx.stickers.state.levels.length>12)
   await page.locator('.composer').screenshot({path:qa+'/record.png'})
   await page.getByRole('button',{name:cancel?'取消录音':'结束录音',exact:true}).click()
   await page.locator('.voice-strip').waitFor({state:'detached'})
   assert.equal(await page.locator('.pend-x').count(),cancel?0:1)
   if(!cancel) {
     await page.locator('.pend audio').evaluate(a=>a.play())
     await page.locator('.pend-x').click()
   }
 }
 console.log('PASS microphone, waveform, cancel, stage')
 for(const count of [1,3,6]){
   await page.evaluate(count=>{
     localStorage.setItem('yh.attachments.parallel',String(count))
     const c=window.__qa.ctx
     window.batch={active:0,max:0,order:[]}
     const b=window.batch
     c.api.uploadAndUrl=async (f,kind,progress)=>{
       b.active++;b.max=Math.max(b.active,b.max);progress(1,2)
       await new Promise(r=>setTimeout(r,f.name==='0.bin'?150:35))
       b.active--;progress(2,2)
       return {url:'https://chat-file.jwznb.com/'+f.name}
     }
     c.chat.sendMedia=async els=>{b.order.push(els[0].attrs.name)}
   },count)
   const names=Array.from({length:7},(_,i)=>i+'.bin')
   await page.locator('.composer input[type=file]:not([accept])').first().setInputFiles(names.map(name=>({name,mimeType:'application/octet-stream',buffer:Buffer.from('42')})))
   await page.locator('.composer-footer .send-row button').click()
   await page.waitForFunction(()=>window.batch.order.length===7,null,{timeout:5000})
   const result=await page.evaluate(()=>window.batch)
   assert.equal(result.max,count)
   assert.deepEqual(result.order,names)
   console.log('PASS parallel',count)
 }
 await page.evaluate(()=>{
   const c=window.__qa.ctx
   c.chat.state.messages=[{id:'q',sender:'Test',senderId:'123',ts:Date.now(),type:1,chatType:2,content:{text:'prefix excerpt suffix'}}]
 })
 await page.locator('[data-mid=q] .message-text').evaluate(el=>{
   const r=document.createRange()
   r.setStart(el.firstChild,7); r.setEnd(el.firstChild,14)
   window.getSelection().removeAllRanges();window.getSelection().addRange(r)
   el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
 })
 await page.getByText('引用选中文字',{exact:true}).click()
 assert.equal(await page.evaluate(()=>window.__qa.ctx.chat.state.reply.preview),'excerpt')
 await page.locator('[data-mid=q] .bubble').click({modifiers:['Control']})
 await page.getByText('已选 1 条',{exact:true}).waitFor()
 await page.locator('.chat-header').getByText('取消',{exact:true}).click()
 console.log('PASS excerpt and Ctrl selection')
 await page.setViewportSize({width:580,height:730})
 await page.waitForTimeout(400)
 await page.screenshot({path:qa+'/small.png'})
 assert.deepEqual(errors,[])
}finally{await browser.close();await server.close()}
