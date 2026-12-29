import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({
  configFile: false,
  plugins: [vue()],
  server: { host: '127.0.0.1', port: 0 },
  logLevel: 'error',
})
await server.listen()
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  args: ['--no-sandbox'],
})
try {
  const page=await browser.newPage({viewport:{width:1060,height:740}})
  page.setDefaultTimeout(7000)
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
  const pkg=JSON.parse((await import('node:fs')).readFileSync('examples/ui-designs/TG-Desktop-1.0.88.yh-ui.json','utf8'))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/scripts/ui-fixture/index.html?ui-system&ui-design')
  await page.waitForFunction(()=>window.__qa?.ctx.uiSystem?.state.loaded)
  await page.evaluate(async pkg=>{
    const c=window.__qa.ctx
    await c.uiSystem.importDesign(pkg)
    window.calls=[]
    c.calls={supported:true,state:{enabled:true},ready:()=>true,start:(t,k)=>window.calls.push(k)}
    c.api.messages=async()=>Array.from({length:40},(_,i)=>({id:'m'+i,ts:Date.now()+i,senderId:'other'+i,sender:'用户',type:1,content:{text:'消息 '+i+'\n内容'.repeat(i===30?16:1)}}))
    await c.chat.open(c.chat.state.conversations.find(x=>x.id==='normal'))
  },pkg)
  const btn=name=>page.getByRole('button',{name,exact:true})
  for(const name of ['语音通话','视频通话']){
    await btn('附件').click()
    const b=page.locator('.tg-toolbar').getByRole('button',{name,exact:true})
    assert.ok((await b.boundingBox()).width>60)
    await b.click()
    await page.locator('.tg-toolbar').waitFor({state:'hidden'})
  }
  assert.deepEqual(await page.evaluate(()=>window.calls),['voice','video'])
  await btn('附件').click()
  await page.locator('.tg-toolbar').getByText('Markdown',{exact:true}).click()
  const input=page.getByLabel('聊天消息',{exact:true})
  await input.fill('abcdef')
  await input.evaluate(e=>e.setSelectionRange(2,5))
  await btn('全屏输入').click()
  await btn('退出全屏输入').waitFor()
  assert.deepEqual(await input.evaluate(e=>[e.selectionStart,e.selectionEnd]),[2,5])
  const frame=['```js','const x=1','if (x) {}','```'].join('\n')
  await input.fill(frame)
  await page.locator('.write-area pre span[style]').first().waitFor()
  await input.evaluate(e=>{const i=e.value.indexOf('}');e.setSelectionRange(i,i);window.previous=document.querySelector('.write-area pre').children[1]})
  await input.press('Enter')
  assert.equal(await input.inputValue(),frame.replace('{}','{\n    \n}'))
  assert.equal(await page.evaluate(()=>window.previous===document.querySelector('.write-area pre').children[1]),true)
  console.log(await input.evaluate(e=>Array.from(e.closest("dialog").children).map(x=>[x.className,x.tagName,x.clientHeight])))
  assert.ok((await input.boundingBox()).height>450)
  await input.press('Escape')
  await btn('全屏输入').waitFor()
  assert.equal(await input.inputValue(),frame.replace('{}','{\n    \n}'))
  const avatar=page.locator('[data-mid="m30"]>.av')
  await avatar.waitFor()
  const drift=await avatar.evaluate(async av=>{
    const box=av.closest('.messages'),row=av.closest('.message-row')
    box.scrollTop+=row.getBoundingClientRect().top-box.getBoundingClientRect().bottom+100
    const values=[]
    for(let i=0;i<18;i++){
      box.scrollTop+=i%2?9:-9
      await new Promise(requestAnimationFrame)
      values.push(av.getBoundingClientRect().bottom-box.getBoundingClientRect().bottom)
    }
    return values
  })
  console.log('avatar',drift)
  assert.ok(drift.every(x=>Math.abs(x+14)<2))
  await page.setViewportSize({width:572,height:820})
  await page.evaluate(()=>window.__qa.ctx.console.goto('/account'))
  await btn('切换设置分类').click()
  await page.getByRole('option',{name:'输入与编辑',exact:true}).click()
  assert.match(await btn('切换设置分类').innerText(),/输入与编辑/)
  assert.ok(!(await page.locator('.settings-nav').isVisible()))
  assert.deepEqual(errors,[])
  console.log('PASS TG calls, fullscreen, highlight, indentation, sticky avatar and compact settings')
}finally{await browser.close();await server.close()}
