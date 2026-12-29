import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import vue from '@vitejs/plugin-vue'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const pkg=JSON.parse(readFileSync('examples/ui-designs/Ink-Jade-1.0.91.yh-ui.json'))
const server=await createServer({configFile:false,plugins:[vue()],server:{host:'127.0.0.1',port:0,hmr:false},logLevel:'error'})
await server.listen()
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage']})
try {
  const page=await browser.newPage({viewport:{width:1280,height:780}})
  const errors=[]
  page.on('pageerror',err=>{errors.push(err.message);console.error(err.message)})
  await page.route('**/sticker-directory?*',r=>r.fulfill({json:{data:[]}}))
  for(const group of [true,false]){
    await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/scripts/ui-fixture/'+(group?'group-panels':'features')+'.html?ui-system=1')
    await page.waitForFunction(g=>g?window.__qa?.groupPanelsReady:window.__qa?.featuresReady,group)
    await page.evaluate(({group,pkg})=>{
      const {ctx}=window.__qa
      document.documentElement.dataset.theme='dark'
      ctx.uiSystem.importDesign(pkg)
      if(group)ctx.group.open()
      else ctx.group.openProfile({id:'6428130',name:'测试用户'})
    },{group,pkg})
    await page.locator('.dossier-side').waitFor()
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.dossier')).width==='840px')
    assert.ok(await page.evaluate(()=>document.querySelector('.dossier-side').offsetLeft>document.querySelector('.dossier-detail').offsetLeft))
    if(group){
      await page.locator('#settings-tab-notifications').click()
      await page.locator('.notify-status').waitFor()
      assert.equal(await page.locator('.gp-select').count(),0)
      await page.getByRole('switch',{name:'消息免打扰'}).click()
      await page.waitForFunction(()=>document.querySelector('.notify-status')?.textContent.includes('已静音'))
    }
    if(process.env.UI_CAPTURE_DIR)await page.locator('.dossier').screenshot({animations:'disabled',path:process.env.UI_CAPTURE_DIR+'/'+(group?'jade-group':'jade-user')+'.png'})
    await page.setViewportSize({width:390,height:720})
    assert.ok(await page.locator('.dossier').evaluate(e=>e.scrollWidth<=e.clientWidth+1&&getComputedStyle(e).borderRadius==='0px'))
    await page.setViewportSize({width:1280,height:780})
  }
  assert.deepEqual(errors,[])
  console.log('PASS profile package import, responsive columns, notification switch')
}finally{await browser.close();await server.close()}
