import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({
  configFile: false,
  plugins: [vue()],
  server: { hmr:false,host: '127.0.0.1', port: 0 },
  logLevel: 'error',
})
await server.listen()
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  args: ['--no-sandbox'],
})
try {
 const page=await browser.newPage()
 const base='http://127.0.0.1:'+server.httpServer.address().port
 await page.goto(base+'/scripts/ui-fixture/community.html?editor-close')
 await page.getByRole('button',{name:'进入板块 笔记 / 随感',exact:true}).click()
 await page.getByRole('button',{name:'发布文章',exact:true}).click()
 await page.getByRole('button',{name:'双栏',exact:true}).click()
 const input=page.locator('.source-input')
 const content=Array.from({length:1000},(_,i)=>'## Item '+i+'\n\nText **'+i+'**\n').join('\n')
 await input.evaluate((el,value)=>{el.value=value;el.dispatchEvent(new InputEvent('input',{bubbles:true}))},content)
 await page.waitForFunction(()=>document.querySelectorAll('.editor-preview h2').length===1000)
 await page.waitForTimeout(400)
 const metrics=await page.evaluate(async()=>{
   const preview=document.querySelector('.editor-preview')
   const input=document.querySelector('.source-input')
   const before=[...preview.querySelectorAll('h2')]
   const times=[]
   const changes=new MutationObserver(()=>{})
   changes.observe(preview,{childList:true,subtree:true})
   for(let i=1;i<=4;i++){
     const now=performance.now()
     input.setRangeText('x',3,3,'end')
     input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'x'}))
     while(!preview.querySelector('h2').textContent.startsWith('x'.repeat(i))) {
       if(performance.now()-now>8000)throw Error('preview timeout')
       await new Promise(requestAnimationFrame)
     }
     times.push(Math.round(performance.now()-now))
   }
   return {times,reused:before.filter(e=>e.isConnected).length}
 })
 console.log(metrics)
 if(!process.env.BASELINE)assert.equal(metrics.reused,999)
}finally{await browser.close();await server.close()}
