import type {IncomingMessage,ServerResponse} from 'node:http'
import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises'
import {gzip} from 'node:zlib'
import {promisify} from 'node:util'
import {unzipSync} from 'fflate'

const engine={file:'vosk.js',hash:'29504515526e974f4cb053cf08811c4de5fb2a74007c0a5a957db50eaa8d5d0c',size:5804767,
  urls:['https://cdn.jsdelivr.net/npm/vosk-browser@0.0.8/dist/vosk.js','https://unpkg.com/vosk-browser@0.0.8/dist/vosk.js']}
const chinese={file:'cn-0.22.zip',hash:'3af8b0e7e0f835ae9d414ce5df580237a3cfb08d586c9fbbb0f7ff29ad5b14ba',size:43898754,
  urls:['https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip']}
async function asset(spec:typeof engine,base:string,cache:string,signal:AbortSignal,download:boolean) {
  const valid=(b:Buffer)=>b.length===spec.size && createHash('sha256').update(b).digest('hex')===spec.hash
  for(const dir of [join(base,'speech'),cache]){
    try{const bytes=await readFile(join(dir,spec.file));if(valid(bytes))return bytes}catch{}
  }
  if(!download)throw Error('pack missing')
  for(const url of spec.urls){
    const tmp=join(cache,randomUUID()+'.part')
    try{
      signal.throwIfAborted()
      const res=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(180000)]),redirect:'error'})
      if(!res.ok||!res.body)continue
      const chunks:Uint8Array[]=[]
      let size=0
      for await(const part of res.body as any){
        size+=part.length
        if(size>spec.size)throw Error('size')
        chunks.push(part)
      }
      const bytes=Buffer.concat(chunks)
      if(!valid(bytes))continue
      await mkdir(cache,{recursive:true})
      await writeFile(tmp,bytes,{flag:'wx'})
      await rename(tmp,join(cache,spec.file))
      return bytes
    }catch{}finally{await rm(tmp,{force:true}).catch(()=>{})}
  }
  throw Error('download')
}
// Vosk Browser expects a tar stream with a single top-level model directory.
// Parse only the exact upstream ZIP whose SHA-256 is pinned above.
async function modelArchive(zip:Buffer){
  const blocks:Uint8Array[]=[]
  for(const [path,data] of Object.entries(unzipSync(zip))){
    const dir=path.endsWith('/')
    const h=Buffer.alloc(512)
    h.write(path);h.write(dir?'0000755':'0000644',100);h.write('0000000',108);h.write('0000000',116)
    h.write(data.length.toString(8).padStart(11,'0'),124)
    h.write('00000000000',136);h.fill(32,148,156);h[156]=dir?53:48;h.write('ustar',257);h.write('00',263)
    h.write(h.reduce((n,v)=>n+v,0).toString(8).padStart(6,'0')+'\0 ',148)
    blocks.push(h,data,Buffer.alloc((512-data.length%512)%512))
  }
  return promisify(gzip)(Buffer.concat([...blocks,Buffer.alloc(1024)]),{level:1})
}
export async function speechAssets(req:IncomingMessage,res:ServerResponse,base:string,data:string,path:string){
  const ctl=new AbortController()
  res.on('close',()=>{if(!res.writableEnded)ctl.abort()})
  const prep=path==='/speech/prepare'
  if(prep ? req.method!=='POST'||req.headers['x-yh-speech']!=='1' : req.method!=='GET'||path!=='/speech/cn-0.22.tar.gz'){
    res.writeHead(403).end();return
  }
  try{
    const cache=join(data,'speech-0.22')
    const model=await asset(chinese,base,cache,ctl.signal,prep)
    const bytes=prep?await asset(engine,base,cache,ctl.signal,true):await modelArchive(model)
    res.writeHead(200,{'content-type':'application/octet-stream','content-length':bytes.length,'cache-control':'no-store'}).end(bytes)
  }catch{if(!res.destroyed)res.writeHead(503).end()}
}
