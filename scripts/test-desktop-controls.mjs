import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,open,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash,createHmac,randomUUID} from 'node:crypto'
import {localDrivePath,issue,consume} from '../drop-grants.ts'
const root = await mkdtemp(join(tmpdir(),'yh-regression-'))
const secret=randomUUID(), token=randomUUID(), account='offline'
const hash=createHash('sha256').update(token).digest('hex')
const proof=createHmac('sha256',secret).update(['yh-split-v1',account,hash].join('\0')).digest('hex')
const headers={token,'x-yh-account':account,'x-yh-transfer-proof':proof}
const child=spawn(process.execPath,['src-tauri/resources/server-bundle.mjs'],{env:{...process.env,YH_PRIVATE_DATA_DIR:root,YH_BOT_BRIDGE_SECRET:secret,YH_ROOT:root,YH_FILE_DIR:root,PORT:'8902',HTTPS_PORT:'0',HOST:'127.0.0.1'},stdio:['ignore','pipe','inherit']})
try{
 await once(child.stdout,'data',{signal:AbortSignal.timeout(5000)})
 const request=(path,init)=>fetch('http://127.0.0.1:8902'+path,init)
 for(const path of ['/file-dir','/pick-dir','/config','/local-read','/local-download','/local-open','/local-save-image','/up/example.invalid/','/up/127.0.0.1/']){
   assert.equal((await request(path,{headers:{token:'offline'}})).status,403,path)
   const r=await request(path,{method:'OPTIONS',headers:{origin:'https://outside.invalid'}})
   assert.equal(r.status,403)
   assert.equal(r.headers.get('access-control-allow-origin'),null)
 }
 for(const path of ['/file-dir','/config']){
   assert.equal((await request(path,{headers})).status,200)
   assert.equal((await request(path,{headers:{...headers,token:'wrong'}})).status,403)
   assert.equal((await request(path,{method:'PUT',headers:{...headers,origin:'https://outside.invalid'},body:'test'})).status,403)
 }
 assert.equal((await request('/local-read',{headers})).status,403)
 assert.equal((await request('/config',{method:'PUT',headers,body:'app: {}'})).status,200)
 assert.equal(await (await request('/config',{headers})).text(),'app: {}')
 assert.equal(localDrivePath('C:\\Users\\sample.txt'),true)
 for (const path of ['\\\\share\\file','C:\\a:stream','C:\\..\\f','C:\\nul']) assert.equal(localDrivePath(path),false)
 const file=join(root,'sample'); await writeFile(file,'ok')
 const {ticket}=issue(account,await open(file),2)
 assert.throws(()=>consume('other',ticket))
 const g=consume(account,ticket);assert.equal(await g.handle.readFile('utf8'),'ok');await g.handle.close()
 assert.throws(()=>consume(account,ticket))
 console.log('PASS desktop controls, origin, blocked routes, session binding, single-use grants')
}finally{
 child.kill();if(child.exitCode===null && !child.signalCode)await once(child,'exit')
 await rm(root,{recursive:true,force:true})
}
