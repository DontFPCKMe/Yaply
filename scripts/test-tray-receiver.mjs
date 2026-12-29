import assert from 'node:assert/strict'
import { createServer } from 'vite'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const vite=await createServer({server:{host:'127.0.0.1',port:0},logLevel:'error'})
await vite.listen()
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:['--no-sandbox','--disable-gpu']})
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/api/**',route=>route.fulfill({json:{code:1,data:[]}}))
  await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/')
  await page.waitForFunction(()=>!!window.__yunhu)
  const reports=await page.evaluate(async()=>{
    const a=window.__yunhu,ws=a.get('ws')
    const report=()=>({sameSocket:!!ws&&a.get('ws')===ws,plugins:a.app.registry.filter(r=>r.fiber).map(r=>r.key),
      ui:document.querySelector('#app').children.length,pages:a.console.pages.length,actions:a.chat.menuOf('message',{msg:{elements:[]}}).length})
    await new Promise(resolve=>setTimeout(resolve,500))
    const out=[report()]
    for(const detail of [true,false,true,true,false]){
      window.dispatchEvent(new CustomEvent('yh-tray',{detail}))
      await new Promise(resolve=>setTimeout(resolve,550))
      out.push(report())
    }
    return out
  })
  for(const i of [1,3,4]){
    assert.equal(reports[i].ui,0)
    assert.equal(reports[i].sameSocket,true)
    assert.deepEqual(reports[i].plugins,['config','storage','ui','console','api','auth','adapter','chat','ws','lock'])
  }
  for(const i of [2,5])assert.deepEqual(reports[i],reports[0])
  assert.deepEqual(errors,[])
  console.log('PASS: tray receiver lifecycle')
}finally{await browser.close();await vite.close()}
