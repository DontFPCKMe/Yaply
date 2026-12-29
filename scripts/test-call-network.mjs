import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: { contents: 'export * from "./src/core/call-network"; export * from "./src/core/call-audio"', resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'node',
})
const { createCallAudioMix, createCallNetworkMeter, createCallStatsReader, preferStereoOpus, tuneCallVideo } =
  await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

test('poor bandwidth and sustained latency lower video, then recover gradually', () => {
  const meter = createCallNetworkMeter()
  assert.equal(meter({ bitrate: 370_000 }), 'normal')
  assert.equal(meter({ bitrate: 370_000 }), 'low')
  assert.equal(meter({ bitrate: 4_000_000, rtt: 1.1 }), 'low')
  assert.equal(meter({ bitrate: 75_000, loss: 0.27 }), 'audio-only')
  for (let i = 0; i < 4; i++) assert.equal(meter({ bitrate: 3_000_000, loss: 0 }), 'audio-only')
  assert.equal(meter({ bitrate: 3_000_000, loss: 0 }), 'emergency')
  for (let i = 0; i < 14; i++) meter({ bitrate: 3_000_000, loss: 0 })
  assert.equal(meter({ bitrate: 3_000_000, loss: 0 }), 'normal')
})

test('a stable but low estimate allows a short video probe after audio-only', () => {
  const meter = createCallNetworkMeter()
  const sample = { bitrate: 85_000, loss: 0 }
  assert.equal(meter(sample), 'audio-only')
  for (let i = 0; i < 11; i++) assert.equal(meter(sample), 'audio-only')
  assert.equal(meter(sample), 'emergency')
  assert.equal(meter({ bitrate: 75_000, loss: 0.32 }), 'audio-only')
})

test('use the selected ICE path and calculate interval loss from receive counters', () => {
  const send = createCallStatsReader('send')
  const receive = createCallStatsReader('receive')
  const entries = [
    ['transport', { type: 'transport', selectedCandidatePairId: 'active' }],
    ['active', { type: 'candidate-pair', availableOutgoingBitrate: 350_000, currentRoundTripTime: 0.85 }],
    ['previous', { type: 'candidate-pair', availableOutgoingBitrate: 12_000_000, state: 'succeeded', nominated: true }],
  ]
  assert.deepEqual(send(new Map(entries)), { bitrate: 350_000, rtt: 0.85 })
  const stats = (packetsReceived, packetsLost) => new Map([...entries, ['media', {
    id: 'media', type: 'inbound-rtp', packetsReceived, packetsLost, jitter: 0.07,
  }]])
  receive(stats(1000, 20))
  assert.deepEqual(receive(stats(1090, 30)), { loss: 0.10, jitter: 0.07, rtt: 0.85 })
})

test('screen quality is a ceiling and weak simulcast stays inside its aggregate budget', async () => {
  let config = { encodings: [{ active: true }, { active: false }, { active: true }] }
  const sender = { getParameters: () => structuredClone(config), setParameters: next => { config = next } }
  const track = { getSettings: () => ({ width: 1920, height: 1080, frameRate: 30 }) }
  const profile = { height: 1080, fps: 30, mbps: 6 }
  await tuneCallVideo(sender, track, 'emergency', profile, true)
  assert.deepEqual(config.encodings.map(layer => layer.active), [true, false, true])
  assert.ok(config.encodings.filter(layer => layer.active).reduce((total, layer) => total + layer.maxBitrate, 0) <= 92_000)
  assert.ok(config.encodings.every(layer => layer.scaleResolutionDownBy >= 3 && layer.maxFramerate === 2))
  config = { encodings: [{ active: true }] }
  await tuneCallVideo(sender, track, 'audio-only', profile)
  assert.equal(config.encodings[0].active, true)
  assert.equal(config.encodings[0].maxFramerate,1)
  assert.equal(config.degradationPreference,'maintain-resolution')
  await tuneCallVideo(sender, track, 'normal', profile)
  assert.deepEqual(config.encodings[0], { active: true, maxBitrate: 6_000_000, maxFramerate: 30, scaleResolutionDownBy: 1 })
})

test('Opus stereo and FEC are applied only to the Opus payload and remain idempotent', () => {
  const description = { type: 'offer', sdp: [
    'v=0', 'm=audio 9 UDP/TLS/RTP/SAVPF 111 63', 'a=rtpmap:111 opus/48000/2',
    'a=fmtp:111 minptime=10;useinbandfec=0;stereo=0', 'a=fmtp:63 111/111',
    'm=video 9 UDP/TLS/RTP/SAVPF 96', 'a=fmtp:96 x-google-start-bitrate=900', '',
  ].join('\r\n') }
  const stereo = preferStereoOpus(description)
  assert.match(stereo.sdp, /a=fmtp:111 minptime=10;stereo=1;sprop-stereo=1;useinbandfec=1\r\n/)
  assert.match(stereo.sdp, /a=fmtp:63 111\/111\r\n/)
  assert.match(stereo.sdp, /a=fmtp:96 x-google-start-bitrate=900\r\n/)
  assert.deepEqual(preferStereoOpus(stereo), stereo)
})

test('screen keeps sending at 75 kbps and camera can still yield to speech', async()=>{
  let config={encodings:[{active:false}]}
  const track={getSettings:()=>({width:1920,height:1080,frameRate:30})}
  const sender={track,getParameters:()=>structuredClone(config),setParameters:p=>{config=p}}
  const profile={height:1080,fps:30,mbps:0}
  await tuneCallVideo(sender,track,'audio-only',profile,false,75000,true)
  assert.equal(config.encodings[0].active,true)
  assert.equal(config.encodings[0].maxFramerate,1)
  assert.ok(config.encodings[0].maxBitrate<=20000)
  await tuneCallVideo(sender,track,'normal',profile)
  assert.equal(config.encodings[0].scaleResolutionDownBy,1)
  assert.equal(config.encodings[0].maxBitrate,3200000)
  await tuneCallVideo(sender,track,'audio-only')
  assert.equal(config.encodings[0].active,false)
})
test('sender queue delay and aggregate bitrate use interval deltas',()=>{
  const read=createCallStatsReader('send')
  const sample=n=>new Map([['media',{id:'media',type:'outbound-rtp',kind:'video',timestamp:1000*n,bytesSent:125000*n,packetsSent:100*n,totalPacketSendDelay:10*n,frameHeight:1080,framesPerSecond:24}]])
  read(sample(1))
  const stats=read(sample(2))
  assert.equal(stats.videoBps,1000000)
  assert.equal(stats.queue,0.1)
  const meter=createCallNetworkMeter()
  meter(stats)
  assert.equal(meter(stats),'low')
})

test('mixed speech and system peaks stay inside the WaveShaper domain', () => {
  const saved = globalThis.AudioContext
  const gains = [], shaper = { connect() {} }
  globalThis.AudioContext = class {
    createWaveShaper() { return shaper }
    createMediaStreamDestination() { return { stream: { getAudioTracks: () => [] } } }
    createGain() {
      const gain = {}
      gains.push(gain)
      return { gain, connect() {} }
    }
  }
  try {
    createCallAudioMix()
    const sum = gains.reduce((total, gain) => total + gain.value, 0)
    assert.ok(sum <= 1 + 1e-9 && sum > 0)
    const c = shaper.curve
    assert.equal(c[(c.length - 1) / 2], 0)
    assert.ok(c.at(-1) <= 0.951 && c.at(-1) > 0.94)
    assert.ok(c.every((v, i) => v === -c[c.length - 1 - i] && (!i || v >= c[i - 1])))
    // Below the knee, each source retains its original level.
    for (const [i, level] of [0.65, 0.82, 0.60].entries()) {
      const sample = c[Math.round((1 + 0.5 * gains[i].value) * (c.length - 1) / 2)]
      assert.ok(Math.abs(sample - level * 0.5) < 0.003)
    }
  } finally {
    if (saved) globalThis.AudioContext = saved
    else delete globalThis.AudioContext
  }
})
