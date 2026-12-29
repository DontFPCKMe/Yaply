// Loaded only in the isolated QA sidecar. No real remote socket is opened.
import https from 'node:https'
import dns from 'node:dns/promises'
import {syncBuiltinESMExports} from 'node:module'
import {EventEmitter} from 'node:events'
import {Readable} from 'node:stream'
import assert from 'node:assert/strict'
dns.lookup=async hostname=>{
  assert.equal(hostname,'xiao2x.top')
  return [{address:'93.184.216.34',family:4}]
}
https.request=(url,options,callback)=>{
  assert.equal(url.hostname,'xiao2x.top')
  assert.equal(options.headers.token,undefined)
  assert.equal(options.headers.cookie,undefined)
  assert.equal(options.headers['x-yh-transfer-proof'],undefined)
  options.lookup(url.hostname,{},(error,address)=>assert.equal(address,'93.184.216.34'))
  const req=new EventEmitter()
  req.end=data=>{
    const post=options.method==='POST'
    if(post) {
      assert.equal(options.headers['content-type'],'application/json')
      assert.equal(JSON.parse(data).uid,'123456')
    }
    const body=post?'cursor=1':JSON.stringify({ok:true,server_time:'SIMULATED',online:17,offline:5,total_all:22,users:[{uid:'123',name:'FixtureMember'}]})
    const response=Readable.from([Buffer.from(body)])
    response.statusCode=200
    response.headers={}
    callback(response)
  }
  return req
}
syncBuiltinESMExports()
