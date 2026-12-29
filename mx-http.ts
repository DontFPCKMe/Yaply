import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { request } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'

const denied = new BlockList()
for (const range of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16',
  '172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16',
  '198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']) {
  const [address,bits] = range.split('/')
  denied.addSubnet(address,Number(bits))
}
const global6 = new BlockList()
global6.addSubnet('2000::',3,'ipv6')
denied.addSubnet('2001::',23,'ipv6')
denied.addSubnet('2001:db8::',32,'ipv6')
denied.addSubnet('2002::',16,'ipv6')
denied.addSubnet('3fff::',20,'ipv6')
export function publicAddress(address:string) {
  if (isIP(address)===4) return !denied.check(address)
  return isIP(address)===6 && global6.check(address,'ipv6') && !denied.check(address,'ipv6')
}
const safeHeaders = /^(?:accept|accept-language|content-type|authorization|x-api-key|if-none-match|if-modified-since)$/i
export function mxOptions(input:any) {
  const url = new URL(String(input.url))
  const method = String(input.method || 'GET').toUpperCase()
  if (url.protocol!=='https:' || url.port || url.username || url.password || url.href.length>8192 ||
      !url.hostname.includes('.') || isIP(url.hostname) || /(?:^|\.)(?:localhost|local|internal)\.?$/i.test(url.hostname) ||
      !/^(?:GET|POST|HEAD|PUT|PATCH|DELETE)$/.test(method)) throw Error('unsupported')
  const headers:Record<string,string> = { 'accept-encoding':'identity' }
  for (const [name,value] of Object.entries(input.headers || {})) {
    if (!safeHeaders.test(name) || typeof value!=='string' || /[\r\n]/.test(value) || value.length>8192) throw Error('headers')
    headers[name.toLowerCase()]=value
  }
  const body = method==='GET'||method==='HEAD' ? undefined : String(input.body??'')
  if(body && Buffer.byteLength(body)>256*1024) throw Error('size')
  return {url,method,headers,body}
}
type Answer = {code:number;successful:boolean;body:string}
export async function mxRequest(input:any, signal:AbortSignal):Promise<Answer> {
  const {url,method,headers,body}=mxOptions(input)
  const addresses=await lookup(url.hostname,{all:true,verbatim:false})
  signal.throwIfAborted()
  if (!addresses.length || !addresses.every(a=>publicAddress(a.address))) throw Error('address')
  // Connect to the validated address only. No redirect, ambient cookies, session headers or second DNS lookup.
  const {address,family}=addresses[0]
  return new Promise((resolve,reject)=>{
    const outgoing=request(url,{method,headers,signal,agent:false,family,
      lookup:(_host,_options,done)=>done(null,address,family)}, async response=>{
      try {
        const code=response.statusCode||0
        if(code>=300 && code<400 && response.headers.location) throw Error('redirect')
        const data:Buffer[]=[]
        let size=0
        for await (const chunk of response) {
          size+=chunk.length
          if(size>1024*1024) throw Error('limit')
          data.push(chunk)
        }
        resolve({successful:code>=200&&code<300,code,body:Buffer.concat(data).toString('utf8')})
      } catch(e) { response.destroy();reject(e) }
    })
    outgoing.on('error',reject)
    outgoing.end(body)
  })
}
const messages:Record<string,string>={address:'仅允许公网地址',unsupported:'不支持的 HTTPS 地址或方法',headers:'不支持的请求头',
  limit:'响应超过 1 MiB',size:'请求体过大',redirect:'已阻止重定向',ENOTFOUND:'域名解析失败',EAI_AGAIN:'域名解析超时',
  ECONNRESET:'连接已断开',ECONNREFUSED:'连接被拒绝',CERT_HAS_EXPIRED:'证书已过期',ETIMEDOUT:'请求超时'}
export async function handleMxHttp(req:IncomingMessage,res:ServerResponse) {
  const send=(status:number,value:unknown)=>{
    if(!res.destroyed)res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}).end(JSON.stringify(value))
  }
  if(req.method!=='POST'||req.headers['content-type']!=='application/json') return send(400,{msg:'请求格式错误'})
  const controller=new AbortController()
  const abort=()=>controller.abort()
  res.once('close',abort)
  const timer=setTimeout(abort,8000)
  try {
    const chunks:Buffer[]=[]
    let bytes=0
    for await (const data of req) {
      if((bytes+=data.length)>512*1024)throw Error('size')
      chunks.push(data)
    }
    const input=JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const answer=await mxRequest(input,controller.signal)
    send(200,answer)
  } catch(e:any) {
    const key=e.code||e.message
    send(502,{msg:controller.signal.aborted?'请求超时':Object.hasOwn(messages,key)?messages[key]:'HTTPS 请求失败'})
  } finally { clearTimeout(timer);res.off('close',abort) }
}
