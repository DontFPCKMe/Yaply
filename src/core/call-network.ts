import { shareEncoding, type ScreenShareProfile } from './screen-share'

const levels = ['audio-only', 'emergency', 'low', 'limited', 'normal'] as const
export type CallNetworkLevel = typeof levels[number]
export const weakerCallLevel = (a: CallNetworkLevel, b: CallNetworkLevel) => levels[Math.min(levels.indexOf(a), levels.indexOf(b))]
export interface CallNetworkSample {
  bitrate?: number
  rtt?: number
  loss?: number
  jitter?: number
  queue?: number
  videoBps?: number
  videoFps?: number
  videoHeight?:number
}

export const videoLimits = {
  'audio-only': { height: 144, fps: 5, bitrate: 55_000 },
  emergency: { height: 144, fps: 5, bitrate: 55_000 },
  low: { height: 240, fps: 9, bitrate: 125_000 },
  limited: { height: 360, fps: 15, bitrate: 300_000 },
  normal: { height: 720, fps: 30, bitrate: 1_250_000 },
}

export function createCallNetworkMeter() {
  let current = levels.length - 1, bad = 0, good = 0, probe = 0
  return (sample?: CallNetworkSample): CallNetworkLevel => {
    if (!sample || Object.values(sample).every(value => value === undefined)) return levels[current]
    const { bitrate = Infinity, rtt = 0, loss = 0, jitter = 0 } = sample
    let target = bitrate < 130_000 || loss >= 0.25 ? 0
      : bitrate < 240_000 || loss >= 0.12 || (rtt >= 0.9 && jitter >= 0.15) ? 1
      : bitrate < 500_000 || loss >= 0.06 || rtt >= 0.85 || jitter >= 0.10 ? 2
      : bitrate < 1_000_000 || loss >= 0.03 || rtt >= 0.4 || jitter >= 0.05 ? 3 : 4
    if ((sample.queue || 0)>0.18) target=Math.min(target,1)
    else if ((sample.queue || 0)>0.08) target=Math.min(target,2)
    // The bandwidth estimate can stay low after suspending video. Probe with
    // the smallest stream after sustained clean audio-path samples.
    if (current === 0 && target === 0 && loss < 0.06 && jitter < 0.10) {
      if (++good >= 12) { current = 1; good = bad = 0; probe = 3 }
      return levels[current]
    }
    if (probe > 0) {
      probe--
      if (loss >= 0.25 || jitter >= 0.15) probe = 0
      else if (probe) target = Math.max(target, 1)
    }
    if (target < current) {
      good = 0
      if (++bad >= (target === 0 ? 1 : 2)) { current = target; bad = 0 }
    } else if (target > current) {
      bad = 0
      if (++good >= 5) { current++; good = 0 }
    } else { bad = good = 0 }
    return levels[current]
  }
}

export function createCallStatsReader(direction: 'send' | 'receive') {
  let byteHistory=new Map<string,{bytes:number;time:number}>()
  let outgoing=new Map<string,{packets:number;delay:number}>()
  let previous = new Map<string, { received: number; lost: number }>()
  let remoteReports = new Map<string, { timestamp: number; observedAt: number }>()
  return (report: RTCStatsReport): CallNetworkSample => {
    const result: CallNetworkSample = {}
    const byteCounts=new Map<string,{bytes:number;time:number}>()
    const sent=new Map<string,{packets:number;delay:number}>()
    let selected: string | undefined
    let fallback
    const counters = new Map<string, { received: number; lost: number }>()
    const reports = new Map<string, { timestamp: number; observedAt: number }>()
    const now = performance.now()
    report.forEach(stat => {
      if (stat.type === 'transport' && stat.selectedCandidatePairId) selected = stat.selectedCandidatePairId
      if (stat.type === 'candidate-pair' && stat.state === 'succeeded' && stat.nominated) fallback = stat
      if (direction==='send' && stat.type==='outbound-rtp' && stat.kind==='video' &&
          Number.isFinite(stat.bytesSent) && Number.isFinite(stat.timestamp)) {
        const prev=byteHistory.get(stat.id)
        byteCounts.set(stat.id,{bytes:stat.bytesSent,time:stat.timestamp})
        if(prev && stat.timestamp>prev.time && stat.bytesSent>=prev.bytes) {
          result.videoBps=(result.videoBps||0)+8000*(stat.bytesSent-prev.bytes)/(stat.timestamp-prev.time)
          if(stat.bytesSent>prev.bytes && stat.frameHeight>(result.videoHeight||0)) {
            result.videoHeight=stat.frameHeight
            result.videoFps=stat.framesPerSecond
          }
        }
      }
      if(direction==='send' && stat.type==='outbound-rtp' && stat.kind==='video' &&
          Number.isFinite(stat.packetsSent) && Number.isFinite(stat.totalPacketSendDelay)) {
        const old=outgoing.get(stat.id)
        sent.set(stat.id,{packets:stat.packetsSent,delay:stat.totalPacketSendDelay})
        if(old && stat.packetsSent>old.packets && stat.totalPacketSendDelay>=old.delay)
          result.queue=Math.max(result.queue||0,(stat.totalPacketSendDelay-old.delay)/(stat.packetsSent-old.packets))
      }
      if (direction === 'send' && stat.type === 'remote-inbound-rtp') {
        const old = remoteReports.get(stat.id)
        const latest = old?.timestamp === stat.timestamp ? old : { timestamp: stat.timestamp, observedAt: now }
        reports.set(stat.id, latest)
        if (now - latest.observedAt > 6000) return
        if (Number.isFinite(stat.fractionLost) && stat.fractionLost >= 0) {
          result.loss = Math.max(result.loss ?? 0, stat.fractionLost)
        }
        if (Number.isFinite(stat.roundTripTime)) result.rtt = Math.max(result.rtt ?? 0, stat.roundTripTime)
      }
      if (direction !== 'receive' || stat.type !== 'inbound-rtp') return
      const { packetsReceived: received, packetsLost: lost } = stat
      const old = previous.get(stat.id)
      if (Number.isFinite(received) && Number.isFinite(lost)) {
        counters.set(stat.id, { received, lost })
        if (old && received >= old.received) {
          const missing = Math.max(0, lost - old.lost)
          const total = received - old.received + missing
          if (total >= 5) result.loss = Math.max(result.loss ?? 0, missing / total)
          if (total < 5) return
        }
      }
      if (Number.isFinite(stat.jitter)) result.jitter = Math.max(result.jitter ?? 0, stat.jitter)
    })
    byteHistory=byteCounts
    outgoing=sent
    previous = counters
    remoteReports = reports
    const pair = (selected ? report.get(selected) : undefined) ?? fallback
    const bitrate = direction === 'send' ? pair?.availableOutgoingBitrate : pair?.availableIncomingBitrate
    if (Number.isFinite(bitrate) && bitrate > 0) result.bitrate = bitrate
    if (Number.isFinite(pair?.currentRoundTripTime)) result.rtt = Math.max(result.rtt||0,pair.currentRoundTripTime)
    return result
  }
}

const sampleInterval = 1000
export function watchCallNetwork(
  sample: () => Promise<CallNetworkSample | undefined>,
  apply: (level: CallNetworkLevel, available?:number) => Promise<void> | void,
) {
  const measure = createCallNetworkMeter()
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false, running = false, refreshPending = false, sampledAt = -Infinity
  let level: CallNetworkLevel = 'normal'
  let available:number|undefined, missing=0
  const schedule = (delay: number) => {
    clearTimeout(timer)
    timer = setTimeout(() => void run(), delay)
  }
  async function run() {
    running = true
    refreshPending = false
    try {
      if (performance.now() - sampledAt >= sampleInterval - 25) {
        sampledAt = performance.now()
        const stats=await sample().catch(()=>undefined)
        level = measure(stats)
        if(stats?.bitrate) {
          // Cut back promptly, grow slowly to avoid filling the sender queue.
          available=available ? Math.min(stats.bitrate,available*1.25+40000) : stats.bitrate
          missing=0
        } else if(++missing>3) available=undefined
      }
      if (!closed) await apply(level,available)
    } catch {
      // A concurrent negotiation can invalidate parameters. Retry with the next sample.
    } finally {
      running = false
      if (!closed) schedule(refreshPending ? 0 : sampleInterval)
    }
  }
  schedule(0)
  return {
    refresh() { if (!closed) { if (running) refreshPending = true; else schedule(0) } },
    close() { closed = true; clearTimeout(timer) },
  }
}

export async function tuneCallAudio(sender: RTCRtpSender | undefined, level: CallNetworkLevel, mixed: boolean) {
  if (!sender?.getParameters) return
  const parameters = sender.getParameters()
  const encoding = parameters.encodings[0]
  if (!encoding) return
  const rate = mixed
    ? { normal: 128_000, limited: 96_000, low: 72_000, emergency: 56_000, 'audio-only': 48_000 }
    : { normal: 48_000, limited: 44_000, low: 36_000, emergency: 32_000, 'audio-only': 28_000 }
  if (encoding.maxBitrate === rate[level] && encoding.priority === 'high') return
  encoding.maxBitrate = rate[level]
  encoding.priority = 'high'
  await sender.setParameters(parameters)
}

export const shareLimits = {
  'audio-only': {height:270,fps:1,bitrate:36_000},
  emergency: {height:360,fps:2,bitrate:92_000},
  low: {height:540,fps:5,bitrate:230_000},
  limited: {height:720,fps:10,bitrate:600_000},
  normal: {height:Infinity,fps:Infinity,bitrate:Infinity},
}

export function shareBudget(level:CallNetworkLevel, available?:number, mixed=false) {
  if (!available) return shareLimits[level].bitrate
  const reserve=mixed ? {normal:128000,limited:96000,low:72000,emergency:56000,'audio-only':48000}[level] : 48000
  const net=Math.max(16000,available*0.8-reserve)
  const step=net>500000 ? 50000 : 4000
  return Math.min(shareLimits[level].bitrate,Math.floor(net/step)*step)
}

export async function tuneCallVideo(
  sender: RTCRtpSender | undefined, track: MediaStreamTrack, level: CallNetworkLevel,
  profile?: ScreenShareProfile, simulcast = false, available?:number, mixed=false,
) {
  if (!sender?.getParameters) return
  const parameters = sender.getParameters()
  if (!parameters.encodings.length) return
  const limits = videoLimits[level]
  const requested = profile ? shareEncoding(profile, track)
    : { maxBitrate: videoLimits.normal.bitrate, maxFramerate: videoLimits.normal.fps }
  const { width, height } = track.getSettings()
  const size = Math.min(width || Infinity, height || (profile?.height || 720))
  const bitrate = Math.min(requested.maxBitrate,profile ? shareBudget(level,available,mixed) : limits.bitrate)
  // Keep a low-cadence image even at the lowest tier. Don't send 30 fps into a narrow queue.
  const tier = bitrate<52000 ? 'audio-only' : bitrate<135000 ? 'emergency' : bitrate<320000 ? 'low' : bitrate<780000 ? 'limited' : 'normal'
  const screen=shareLimits[weakerCallLevel(level,tier)]
  const fullHeight=profile ? Math.min(size,screen.height,bitrate<1500000 ? 900 : bitrate<3500000 ? 1080 : Infinity) : limits.height
  const maxFps=profile ? Math.min(screen.fps,bitrate<1500000 ? 15 : bitrate<2600000 ? 24 : Infinity) : limits.fps
  const fps=Number.isFinite(maxFps) ? Math.min(maxFps,requested.maxFramerate ?? Infinity) : requested.maxFramerate
  const preference = profile ? 'maintain-resolution' : 'maintain-framerate'
  let changed = parameters.degradationPreference !== preference
  parameters.degradationPreference = preference
  const count = parameters.encodings.length
  const activeCount = parameters.encodings.filter(layer => layer.active !== false).length || 1
  const weight=(i:number)=>i===count-1 ? 8 : i===0 ? 1 : 3
  const weightSum=parameters.encodings.reduce((sum,e,i)=>sum+(e.active===false ? 0 : weight(i)),0)||1
  // LiveKit owns the active flags and orders simulcast from low to high.
  for (const [index, layer] of parameters.encodings.entries()) {
    const depth = count - index - 1
    const layerBudget = simulcast && profile
      ? Math.floor(bitrate*Math.min(1,weight(index)/weightSum))
      : simulcast && level !== 'normal' ? Math.floor(bitrate / activeCount) : bitrate
    const layerHeight = depth === 0 ? fullHeight : Math.min(fullHeight, profile ? (index===0 ? 360 : 540) : (index===0 ? 180 : 360))
    const scale = Math.max(1, size / layerHeight)
    const layerBitrate = depth === 0 ? layerBudget : Math.min(layerBudget,
      profile ? (index===0 ? 230_000 : 560_000) : (index>0 ? 300_000 : 140_000))
    const layerFps = profile && simulcast && depth>0 ? Math.min(fps??Infinity,index===0?5:12) : fps
    const active = simulcast ? layer.active : !!profile || level !== 'audio-only'
    if (layer.maxBitrate !== layerBitrate || layer.maxFramerate !== layerFps
      || layer.scaleResolutionDownBy !== scale || layer.active !== active) {
      changed = true
      Object.assign(layer, { maxBitrate: layerBitrate, maxFramerate: layerFps, scaleResolutionDownBy: scale })
      if (!simulcast) layer.active = active
    }
  }
  if (changed) {
    try { await sender.setParameters(parameters) }
    catch(error) {
      // Some WebView versions reject degradationPreference. Retry only on the same track.
      if (!profile || sender.track!==track) throw error
      const fresh=sender.getParameters()
      if(fresh.encodings.length!==count) throw error
      fresh.encodings.forEach((layer,i)=>{
        const {maxBitrate,maxFramerate,scaleResolutionDownBy}=parameters.encodings[i]
        Object.assign(layer,{maxBitrate,maxFramerate,scaleResolutionDownBy})
        if(!simulcast)layer.active=true
      })
      await sender.setParameters(fresh)
    }
  }
}
