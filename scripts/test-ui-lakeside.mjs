/** Full production startup with isolated data and all external traffic blocked. */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, cp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'node:net'
import { createHash } from 'node:crypto'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const temp = await mkdtemp(join(tmpdir(), 'yh-startup-'))
let browser, child
try {
  await cp(resolve('dist'), join(temp, 'dist'), { recursive: true })
  await writeFile(join(temp, 'yunhu.config.yml'), 'app:\n  theme: dark\nplugins: {}\n')
  const finder = createServer(); await new Promise(r => finder.listen(0, '127.0.0.1', r))
  const port = finder.address().port; await new Promise(r => finder.close(r))
  const root = `http://127.0.0.1:${port}`, capability = 'offline-startup-fixture'
  child = spawn(process.execPath, ['--optimize-for-size', '--max-semi-space-size=4', resolve('src-tauri/resources/server-bundle.mjs')], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), HTTPS_PORT: '0', UPSTREAM: 'http://127.0.0.1:1', YH_ROOT: temp, YH_DATA_DIR: join(temp, 'data'), YH_BOT_BRIDGE_SECRET: capability }, stdio: 'ignore',
  })
  let ready = false
  const nonce = 'c'.repeat(64)
  for (let n = 0; n < 100; n++) {
    try {
      const proof = await fetch(root + '/bot-ai/proof?nonce=' + nonce)
      ready = proof.ok && await proof.text() === createHash('sha256').update(nonce + capability).digest('hex')
      if (ready) break
    } catch {}
    await new Promise(r => setTimeout(r, 50))
  }
  assert.ok(ready, 'sidecar identity proof did not become ready')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const page = await browser.newPage({userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'}), errors = []
  page.on('pageerror', e => errors.push(e.message))
  const calls=[], uploads=[]
  const shots=process.env.LAKE_QA
  const pkg=JSON.parse(await readFile('examples/ui-designs/TG-Desktop-Lakeside-1.0.93.yh-ui.json','utf8'))
  const items=[
    {type:4,content:{intent:2,name:'像素工具箱',introduction:'把沿途的风景做成一张像素明信片。',description:'导入照片，挑选一组配色，再试试不同尺寸的像素画布。\n\n本次更新增加了自定义调色板与透明背景导出，欢迎在交流群分享你画的第一张明信片。',url:'https://example.org',screenshots:[]},group:{chatId:'153',nickname:'像素交流群'},board:{id:78,name:'作品交流'}},
    {type:1,source:{nickname:'周末摄影小组',chatId:'123',headcount:36},content:{caption:'这一周，一起拍下日落时分的城市。'}},
    {type:3,source:{title:'如何为一张照片配色',id:45},content:{caption:'从一张湖边的照片开始，认识互补色。'}},
    {type:2,source:{name:'独立开发者',id:34},content:{caption:'在这里分享你的第一个开源项目。'}},
    {type:4,content:{intent:1,name:'一页笔记',introduction:'没有多余按钮的桌面笔记本'}},
    {type:1,source:{nickname:'读书角',chatId:'68'},content:{caption:'聊聊你最近喜欢的书。'}}
  ].map((row,i)=>({...row,id:String(i+1),publishTime:1797960000+i*3600,publisher:{nickname:['长风','青禾','林间','橙子','许知','余音'][i]}}))
  let drafts=[], published=[], rejectList=false
  page.setDefaultTimeout(7000)
  page.on('pageerror',e=>console.log('page error',e))
  await page.route('**/*', route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname
    const reply=data=>route.fulfill({json:{code:1,data}})
    if (url.origin===root && path==='/api/v1/misc/qiniu-token')return reply({token:'offline-upload'})
    if (url.origin===root && path.startsWith('/up/')){
      const data=req.postDataBuffer().toString('latin1')
      const key=data.match(/lakeside\/[\w.-]+/)[0]
      uploads.push({key,session:req.headers().token||data.includes('offline-only')})
      return route.fulfill({json:{key}})
    }
    if (url.origin===root && /\/v1\/(lakeside|community)\//.test(path)) {
      const op=path.split('/').pop(), b=req.postDataJSON()
      calls.push([op,b])
      if(op==='list') {
        if(rejectList)return route.fulfill({json:{code:-101,msg:'未登录'}})
        return reply({list:b.cursor?items.slice(0,1):items.filter(x=>!b.keyword||JSON.stringify(x).includes(b.keyword)),nextCursor:'same'})
      }
      if(op==='detail')return reply([...drafts,...published,...items].find(x=>x.id===b.id))
      if(op==='mine')return reply({list:b.tab===1?published:drafts,hasMore:false})
      if(op==='owned-groups')return reply({list:[{chatId:'891',nickname:'画室'}],hasMore:false})
      if(op==='following-ba-list')return reply({ba:[{id:332,name:'随笔'}]})
      if(op==='my-post-list')return reply({posts:[{id:234,title:'私人',visibleRange:1},{id:44,title:'日落',auditStatus:0,visibleRange:0}]})
      if(op==='save-draft'){drafts=[{...b,mine:true,source:{id:44,title:'日落'},id:'933'}];return reply({id:'933'})}
      if(op==='publish'){published=[{...b,mine:true,source:{id:44,title:'日落'},id:'944'}];drafts=[];return reply({id:'944'})}
      if(op==='withdraw'){drafts=published;published=[];return reply(null)}
      if(op==='delete-draft'){drafts=[];return reply(null)}
    }
    if (url.origin===root && !/^\/(api|res|up|update-check)(\/|$)/.test(path))return route.continue()
    return route.fulfill({status:503,json:{code:-1,msg:'offline'}})
  })
  await page.routeWebSocket('**/*', s=>s.close())
  await page.goto(root)
  await page.waitForFunction(()=>window.__yunhu?.uiSystem?.state.loaded)
  await page.getByText('邮箱登录',{exact:true}).waitFor()
  await page.evaluate(()=>{
    const c=window.__yunhu
    c.api.setToken('offline-only')
    c.auth.state.user={id:'999',name:'测试'}
    c.auth.state.status='ready'
    c.console.goto('/lakeside')
    document.documentElement.dataset.theme='light'
  })
  const button=name=>page.locator('.lake-page').getByRole('button',{name,exact:true})
  const click=name=>button(name).click()
  const shot=async name=>{
    if(!shots)return
    await page.waitForTimeout(340)
    await page.screenshot({animations:'disabled',path:join(shots,'lake-'+name+'.png')})
  }
  await shot('initial')
  await page.locator('.lk-article').waitFor()
  assert.equal(await page.locator('.lk-card').count(),6)
  assert.ok(await page.locator('.rail [title^="湖畔"]').count())
  await shot('default')
  assert.ok((await page.locator('.lk-article').boundingBox()).width>320)
  const search=page.getByLabel('搜索湖畔')
  await search.fill('一页')
  await page.waitForFunction(()=>document.querySelectorAll('.lk-card').length===1)
  await page.waitForFunction(()=>!document.querySelector('.lk-wait'))
  assert.equal(calls.filter(c=>c[0]==='list'&&c[1].keyword).length,2)
  await search.fill('');await search.press('Enter')
  await page.getByLabel('隐藏社区').check()
  await page.waitForFunction(()=>document.querySelectorAll('.lk-card').length===6)
  assert.ok(calls.some(([op,b])=>op==='list'&&b.excludeCommunity&&!('keyword' in b)))
  await page.evaluate(pkg=>window.__yunhu.uiSystem.importDesign(pkg),pkg)
  await shot('tg')
  assert.equal(await page.getByRole('button',{name:'打开导航',exact:true}).count(),1)
  assert.equal(await page.locator('.desktop-bar').isVisible(),false)
  assert.equal(await page.locator('.lk-feed').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(23, 33, 43)')
  await page.setViewportSize({width:500,height:690})
  await click('返回列表')
  await page.locator('.lk-card').nth(2).click()
  await button('阅读原文').waitFor()
  await shot('compact')
  await click('返回列表')
  await page.setViewportSize({width:1180,height:760})
  await click('发布')
  await click('产品')
  await page.getByPlaceholder('输入产品名称').fill('新作品')
  await page.getByLabel('上传图标').setInputFiles('src-tauri/icons/icon.png')
  await button('移除图标1').waitFor()
  assert.equal(uploads.length,1)
  assert.equal(uploads[0].session,false)
  await click('关联群聊')
  await page.getByText('画室',{exact:true}).click()
  await click('关联板块')
  await page.getByText('随笔',{exact:true}).click()
  await shot('product')
  await click('文章')
  await click('选择文章')
  await page.getByText('日落',{exact:true}).waitFor()
  assert.equal(await page.getByText('私人',{exact:true}).count(),0)
  await page.getByText('日落',{exact:true}).click()
  await page.locator('textarea.lk-field').fill('看看今天的晚霞')
  await click('大图')
  await click('保存草稿')
  await click('继续编辑')
  assert.deepEqual(calls.find(c=>c[0]==='save-draft')[1],{type:3,sourceId:'44',content:{caption:'看看今天的晚霞',coverMode:1}})
  await click('发布')
  await page.locator('.cf-btn.ok').click()
  await button('撤下').waitFor()
  assert.equal(calls.find(c=>c[0]==='publish')[1].id,'933')
  await click('撤下');await page.locator('.cf-btn.ok').click()
  await click('删除草稿');await page.locator('.cf-btn.ok').click()
  await page.getByText('草稿箱为空',{exact:true}).waitFor()
  assert.deepEqual(calls.filter(([op])=>op==='withdraw'||op==='delete-draft').map(c=>c[1]),[{id:'944'},{id:'944'}])
  await click('发布')
  await click('产品')
  await page.getByPlaceholder('输入产品名称').fill('开源工具')
  await click('关联群聊')
  await page.getByText('画室',{exact:true}).click()
  await click('关联板块')
  await page.getByText('随笔',{exact:true}).click()
  await click('保存草稿')
  await button('继续编辑').waitFor()
  const product=calls.filter(c=>c[0]==='save-draft').at(-1)[1]
  assert.equal(product.type,4)
  assert.equal(product.content.groupId,'891')
  assert.equal(product.content.baId,332)
  assert.ok(!('sourceId' in product))
  rejectList=true;await click('推荐');await button('前往账号').waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS production Lakeside, all eight routes, pickers, theme, responsive layout, expired login')
} finally {
  await browser?.close()
  if (child && child.exitCode === null) { const ended = new Promise(r => child.once('exit', r)); child.kill(); await ended }
  await rm(temp, { recursive: true, force: true })
}
