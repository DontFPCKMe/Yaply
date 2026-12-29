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
const zip=(await import('node:fs')).readFileSync(process.argv[2]).toString('base64')
import {spawn} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
const dir=mkdtempSync(join(tmpdir(),'mx-fixture-'))
writeFileSync(join(dir,'session.json'),JSON.stringify({user:{id:'123456'},token:'qa-only'}))
const sidecar=spawn(process.execPath,['--import','./scripts/mx-test-transport.mjs','src-tauri/resources/server-bundle.mjs'],{
 env:{...process.env,PORT:'18992',HOST:'127.0.0.1',HTTPS_PORT:'0',YH_PRIVATE_DATA_DIR:dir,YH_BOT_BRIDGE_SECRET:'',YH_ROOT:dir},stdio:['pipe','pipe','inherit']})
const ended=once(sidecar,'exit')
try {
 await Promise.race([once(sidecar.stdout,'data'),ended.then(()=>{throw Error('QA server did not start')})])
 const page=await browser.newPage({userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'})
 page.on('pageerror',e=>console.error('PAGE',e.message))
 page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,180))})
 const base='http://127.0.0.1:'+server.httpServer.address().port
 const requests=[]
 await page.route('**/*',async route=>{
   const req=route.request(), url=new URL(req.url())
   if(url.origin===base && url.pathname!=='/local-mx-http') return route.continue()
   if(url.origin!==base && url.hostname!=='xiao2x.top') return route.abort()
   if(url.origin!==base) return route.abort()
   const info=req.postDataJSON()
   requests.push([info.method,new URL(info.url).pathname])
   const endpoint='http://127.0.0.1:18992/local-mx-http'
   const headers={'content-type':'application/json',token:req.headers().token,'x-yh-account':req.headers()['x-yh-account']}
   const response=await fetch(endpoint,{method:'POST',headers,body:req.postData()})
   return route.fulfill({status:response.status,contentType:'application/json',body:await response.text()})
 })
 await page.goto(base+'/scripts/ui-fixture/index.html')
 await page.waitForFunction(()=>window.__qa)
 const result=await page.evaluate(async zip=>{
   const c=window.__qa.ctx
   const {idbOpen}=await import('/src/core/idb.ts')
   const {createMurexideHost}=await import('/src/plugins/murexide/host.ts')
   const invoke=async()=> 'simulated-proof'
   window.__TAURI_INTERNALS__={invoke}
   window.__TAURI__={core:{invoke}}
   const {bindControlSession}=await import('/src/core/control-fetch.ts')
   bindControlSession(()=>({user:{id:'123456'},token:'qa-only'}))
   c.inject=()=>{}
   c.ui.confirm=async()=>true
   c.ui.toast=()=>{}
   c.auth.state.user={id:'123456',name:'OfflineFixture'}
   const host=await createMurexideHost(c,await idbOpen('mx-qa'))
   await host.importZip(new File([Uint8Array.from(atob(zip),x=>x.charCodeAt(0))],'plugin.zip'))
   const p=host.state.plugins[0]
   if(!p)throw Error(host.state.error)
   await new Promise(r=>setTimeout(r,500))
   await host.openPage(p.id,p.pages[0],'test')
   const view=JSON.stringify(host.state.views)
   return {trace:host.state.traces[p.id].filter(t=>t.name==='Http'),errors:host.state.errors,member:view.includes('FixtureMember'),stats:view.includes('"17"'),text:view.match(/.{0,15}(?:失败|错误|HTTP|尚未刷新|SIMULATED).{0,35}/g)}
 },zip)
 console.log(requests,result)
 assert.ok(result.member && result.stats && result.trace.every(x=>x.ok))
 assert.deepEqual(requests.map(r=>r[0]),['POST','GET'])
 assert.equal((await fetch('http://127.0.0.1:18992/local-mx-http',{method:'POST'})).status,403)
}finally{sidecar.kill();await ended;rmSync(dir,{recursive:true,force:true});await browser.close();await server.close()}
