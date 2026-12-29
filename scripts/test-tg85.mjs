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
 await page.route('**/sample.png',route=>route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="420" height="186"><rect width="420" height="186" fill="#147db3"/></svg>'}))
 await page.waitForTimeout(800)
 await page.evaluate(()=>{
   const c=window.__qa.ctx,n=Date.now()
   const row=(id,props={})=>({id,ts:n+Number(id)*1000,sender:'Zenkudo',senderId:'A',type:1,chatType:2,content:{text:'普通消息'},...props})
   const photo={image_url:location.origin+'/sample.png',width:420,height:186}
   c.chat.state.messages=[
     row('1'),row('2',{recalled:true}),row('3',{recalled:true,right:true,senderId:'42'}),
     row('4',{recalled:true}),row('5',{type:2,tags:[{id:1,tag:'v2 初级管理员',color:'#abcdee'}],content:photo}),
     row('6',{type:9,content:{text:'“TunRat”上传文件“FlClash-0.8.95-linux-amd64.deb”至群云盘'}}),
     row('7',{type:2,tags:[{id:2,tag:'特别长的管理员标签'.repeat(7),color:'#aabbcc'}],content:{...photo,quote_msg_id:'abc',quote_msg_text:'一个很长的昵称: 回复消息'.repeat(5)}}),
     row('8',{type:9,content:{text:'文件名'+('abcd_'.repeat(30))+'.deb'}}),
     row('9',{type:2,tags:[1,2,3].map(id=>({id,tag:'标签'+id,color:'#abcdee'})),content:photo})
   ]
 })
 for(const width of [1150,390,760,320]){
   await page.setViewportSize({width,height:1340})
   await page.waitForTimeout(550)
   const box=page.locator('.messages')
   await box.screenshot({path:qa+'/layout'+width+'.png'})
   const problems=await box.evaluate(el=>{
     const errors=[],rect=e=>e.getBoundingClientRect(),root=rect(el)
     if(el.querySelectorAll('.recall-capsule').length!==3 || el.querySelectorAll('.system-tip').length!==2)errors.push('missing notices')
     const tag=el.querySelector('[data-mid="5"] .single-tag .mtag')
     if(!tag || rect(tag).width<40 || rect(tag).height>26)errors.push('missing or squashed tag')
     for(const e of el.querySelectorAll('.recall-capsule,.history-row>.sys')){
       const r=rect(e)
       if(Math.abs((r.left+r.right-root.left-root.right)/2)>4||r.width>root.width*.92)errors.push(['notice',e.textContent,r.width])
     }
     for(const e of el.querySelectorAll('.recalled .av,.recalled .pick'))if(rect(e).width)errors.push('avatar')
     for(const e of el.querySelectorAll('.inside-name .mtag,.inside-name .who,.tag-toggle,.quote,.inside-time')){
       const r=rect(e),b=rect(e.closest('.bubble'))
       if(!r.width&&!r.height)continue; if(!r.width||r.left<b.left-1||r.right>b.right+1||r.top<b.top-1||r.bottom>b.bottom+1||e.matches('.mtag')&&r.height>32)errors.push([e.className,r.width,r.height])
       if(e.matches('.mtag')&&rect(e.closest('.inside-name').querySelector('.who')).right>r.left+1)errors.push('overlap')
     }
     if(el.scrollWidth>el.clientWidth+1)errors.push('overflow')
     return errors
   })
   console.log(width,problems)
   assert.deepEqual(problems,[])
 }
 assert.deepEqual(errors,[])
} finally {await browser.close();await server.close()}
