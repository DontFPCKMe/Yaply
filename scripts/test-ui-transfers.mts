import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { handleTransfers } from '../transfer-http.ts'
import { TransferStore } from '../transfer-store.ts'
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright')
const directory=await mkdtemp(join(tmpdir(),'yh-transfers-ui-'))
await writeFile(join(directory,'session.json'),JSON.stringify({token:'ui-transfer-test',user:{id:'me'}}))
const androidBytes=Buffer.from('来自 Android 的分块文件')
const androidPart='disk/android.dat',androidKey='disk/android.splitfiles'
const androidHash=Buffer.concat([Buffer.from([0x16]),createHash('sha1').update(androidBytes).digest()]).toString('base64url')
const makeStore=(root:string)=>new TransferStore(root,async(url)=>{
  const key=new URL(url).pathname.slice(1)
  if(key===androidPart)return new Response(androidBytes)
  if(key===androidKey)return new Response(JSON.stringify({protocol:'yhchat-splitfiles',version:1,name:'android.txt',
    size:androidBytes.length,count:1,chunkSize:32*1024*1024,parts:[{index:0,key:androidPart,hash:androidHash,size:androidBytes.length}]}))
  return new Response(null,{status:404})
})
const server=await createServer({root:process.cwd(),configFile:false,cacheDir:'node_modules/.vite-test-transfers',plugins:[vue(),{name:'transfer-qa',configureServer(vite:any){vite.middlewares.use((req:any,res:any,next:any)=>req.url?.startsWith('/transfers')?void handleTransfers(req,res,directory,()=>join(directory,'downloads'),async()=>{},makeStore):next())}}],server:{host:'127.0.0.1',port:0},logLevel:'error'})
await server.listen()
if(process.env.UI_SERVER_ONLY==='1'){console.log('UI_FIXTURE_PORT', (server.httpServer!.address()as any).port);await new Promise(()=>{})}
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']})
const page=await browser.newPage({viewport:{width:1200,height:850}}),errors:string[]=[]
page.on('pageerror',e=>errors.push(e.message))
try{
  await page.goto(`http://127.0.0.1:${(server.httpServer!.address()as any).port}/scripts/ui-fixture/index.html?transfers&ui-system`)
  await page.waitForFunction(()=>(window as any).__qa?.ctx.transfers?.state.available)
  await page.locator('.convs .cname').filter({hasText:'云湖群'}).click()
  await page.evaluate(()=>{const s=(window as any).__qa.ctx.transfers;return s.saveSettings({...s.state.settings,autoClearCache:true})})
  // Real browser File -> XHR -> local sidecar -> hashing, followed by simulated cloud uploads.
  await page.evaluate(()=>{
    const input=document.querySelector('.composer input[type=file]')as HTMLInputElement
    const transfer=new DataTransfer();transfer.items.add(new File([new Uint8Array(41*1024*1024+9)],'并行传输测试.bin',{type:'application/octet-stream'}))
    input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}))
  })
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await page.waitForSelector('.transfer-summary')
  await page.locator('.transfer-summary').click()
  await page.waitForSelector('.split-card')
  await page.locator('.transfer-list .split-card').getByRole('button',{name:'暂停',exact:true}).click()
  await page.waitForFunction(()=>(window as any).__qa.ctx.transfers.state.jobs[0]?.status==='paused')
  await page.locator('.transfer-list .split-card').getByRole('button',{name:'继续',exact:true}).click()
  await page.waitForFunction(()=>(window as any).__qa.ctx.transfers.state.jobs[0]?.status==='complete',undefined,{timeout:30000})
  assert.ok(await page.evaluate(()=>(window as any).__qa.ctx.transferQA.maximum)>=2)
  assert.equal(await page.locator('.messages .split-card').count(),1)
  const wire=await page.evaluate(()=>(window as any).__qa.ctx.transferQA.wireMessages)
  assert.equal(wire.length,1)
  assert.equal(wire[0].type,4);assert.equal(wire[0].content.file_name,'并行传输测试.bin.splitfiles')
  const manifests=await page.evaluate(()=>(window as any).__qa.ctx.transferQA.manifests)
  assert.equal(manifests.length,1);assert.equal(manifests[0].protocol,'yhchat-splitfiles');assert.equal(manifests[0].count,2)
  assert.equal(await page.evaluate(()=>(window as any).__qa.ctx.transfers.state.jobs[0].cacheCleared),true)

  assert.equal(await page.locator('.messages .file-attachment').count(),0)
  await page.locator('.messages .split-card').getByRole('button',{name:'传输详情'}).click()
  await page.getByText('MD5 ',{exact:false}).first().waitFor()
  await page.screenshot({path:join(directory,'dark.png')})
  // The card follows the current theme and fits a narrow chat viewport.
  await page.evaluate(()=>{const {ctx}=(window as any).__qa;ctx.ui.toggleTheme()})
  await page.setViewportSize({width:640,height:800})
  await page.waitForTimeout(250)
  const overflow=await page.locator('.messages .split-card').evaluate(el=>{const r=el.getBoundingClientRect(),p=el.closest('.messages')!.getBoundingClientRect();return r.right>p.right+1||r.left<p.left-1})
  assert.equal(overflow,false)
  await page.screenshot({path:join(directory,'light-narrow.png')})
  await page.evaluate(key=>{
    const {ctx}=(window as any).__qa
    ctx.chat.state.messages=[...ctx.chat.state.messages,{id:'android-message',senderId:'android',sender:'Android',type:4,
      content:{file_name:'android.splitfiles',file_url:'https://chat-file.jwznb.com/'+key},ts:Date.now()}]
  },androidKey)
  const incoming=page.locator('.messages .split-card').filter({hasText:'android'})
  await incoming.getByRole('button',{name:'下载文件',exact:true}).click()
  await incoming.getByText('七牛 ETag ✓').waitFor()
  await incoming.getByRole('button',{name:'打开文件',exact:true}).waitFor()
  await page.setViewportSize({width:1200,height:850})
  await page.evaluate(()=>(window as any).__qa.ctx.console.goto('/account'))
  await page.getByRole('button',{name:'文件与下载',exact:true}).click()
  await page.getByText('自动分块发送大文件',{exact:true}).waitFor()
  const autoClear=page.getByText('传完文件自动清除缓存',{exact:true}).locator('..').locator('input')
  assert.equal(await autoClear.isChecked(),true)
  await autoClear.uncheck()
  await page.waitForFunction(()=>(window as any).__qa.ctx.transfers.state.settings.autoClearCache===false)
  await autoClear.check()

  await page.getByLabel("同时上传附件数").selectOption("4")
  assert.equal(await page.evaluate(()=>localStorage.getItem("yh.attachments.parallel")),"4")
  await page.getByText('分片上传并发上限',{exact:true}).locator('..').locator('input').fill('2')
  await page.getByText('分片上传并发上限',{exact:true}).locator('..').locator('input').dispatchEvent('change')
  await page.waitForFunction(()=>(window as any).__qa.ctx.transfers.state.settings.uploadConcurrency===2)
  await page.getByRole('textbox',{name:'搜索设置与功能'}).fill('断点')
  await page.getByRole('button').filter({hasText:'大文件分块与传输任务'}).click()
  await page.locator('[data-setting-id=split-transfers]').waitFor()
  await page.getByRole('button',{name:'清理已完成与已取消缓存'}).click()
  await page.waitForFunction(()=>(window as any).__qa.ctx.transfers.state.jobs.length===0)
  // Ordinary files still go through the existing attachment path.
  await page.evaluate(()=>(window as any).__qa.ctx.console.goto('/'))
  await page.waitForSelector('.composer')
  await page.evaluate(()=>{const input=document.querySelector('.composer input[type=file]')as HTMLInputElement;const dt=new DataTransfer();dt.items.add(new File(['ordinary'],'普通文件.txt',{type:'text/plain'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}))})
  await page.getByRole('button',{name:'发送',exact:true}).click()
  await page.waitForSelector('.messages .file-attachment')
  assert.deepEqual(errors,[])
  console.log('PASS: 41 MiB real XHR staging, parallel upload, pause/resume, aggregated card, details, dark/light/narrow, settings search, cache cleanup and ordinary files')
  console.log('QA screenshots:',directory)
}finally{await browser.close();await server.close();if(process.env.KEEP_QA!=='1')await rm(directory,{recursive:true,force:true})}
