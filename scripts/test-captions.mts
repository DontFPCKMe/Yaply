import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { handleAiBridge } from '../ai-bridge.ts'
import { cues,parseTrack,wav,validateEndpoint } from '../src/core/captions.ts'

test('cue times stay within their audio window',()=>{
  assert.deepEqual(cues({segments:[{start:1,end:8,text:'test'}]},12,16),[{start:13,end:16,text:'test'}])
  assert.deepEqual(cues({text:' hello '},4,6),[{start:4,end:6,text:'hello'}])
  assert.deepEqual(parseTrack('WEBVTT\n\n00:01.500 --> 00:02.820 align:center\nHi'),[{start:1.5,end:2.82,text:'Hi'}])
  assert.deepEqual(parseTrack('1\r\n00:00:01,500 --> 00:00:02,820\r\nHi'),[{start:1.5,end:2.82,text:'Hi'}])
  assert.throws(()=>validateEndpoint('http://example.org'))
  assert.throws(()=>validateEndpoint('https://example.org/?token=secret'))
})
test('desktop bridge submits a 16kHz mono WAV to an OpenAI-compatible endpoint',async()=>{
  const stub=createServer(async(req,res)=>{
    assert.equal(req.headers.authorization,'Bearer fake')
    const form=await new Response(req as any,{headers:{'content-type':req.headers['content-type']!}}).formData()
    assert.equal(form.get('model'),'test')
    assert.equal(form.get('response_format'),'verbose_json')
    const audio=Buffer.from(await (form.get('file') as File).arrayBuffer())
    assert.equal(audio.readUInt32LE(24),16000)
    assert.equal(audio.readUInt16LE(22),1)
    assert.equal(audio.length,128044)
    res.end(JSON.stringify({text:'ok'}))
  })
  const bridge=createServer((req,res)=>void handleAiBridge(req,res,'local'))
  async function listen(server:any) {
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    return 'http://127.0.0.1:'+server.address().port
  }
  try{
    const url=await listen(stub), local=await listen(bridge)
    const result=await fetch(local,{method:'POST',headers:{'x-yh-bot-capability':'local'},body:JSON.stringify({
      url,key:'fake',format:'stt',method:'POST',payload:{model:'test',verbose:true,audio:wav(new Float32Array(64000))}
    })})
    assert.deepEqual(await result.json(),{status:200,data:{text:'ok'}})
  } finally { stub.close();bridge.close() }
})
