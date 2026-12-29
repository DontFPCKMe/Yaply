function native() { return (window as any).__TAURI__?.core }
export function hasCallTts() { return /Windows/.test(navigator.userAgent) && !!native()?.invoke }
export function listCallVoices(): Promise<[string, string][]> { return native().invoke('list_call_tts_voices') }
export function synthesizeCallSpeech(text: string, voiceId: string): Promise<ArrayBuffer> {
  return native().invoke('synthesize_call_tts', { text, voiceId })
}

// Keep voice processing off the stereo system-capture path.
export function callMicrophone(id: string): MediaTrackConstraints {
  return {
    ...(id ? { deviceId: { exact: id } } : {}),
    echoCancellation: true, noiseSuppression: true, autoGainControl: false,
    channelCount: { ideal: 1 }, sampleRate: { ideal: 48000 },
  }
}

export function alignCallReceiver(receiver?: RTCRtpReceiver) {
  if (!receiver || !('jitterBufferTarget' in receiver)) return
  // Equal hints in ms. WebRTC can still grow either buffer to absorb jitter.
  try { receiver.jitterBufferTarget = 40 } catch { /* older WebView */ }
}

export const sharedAudioConstraints = {
  restrictOwnAudio: true,
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  channelCount: { ideal: 2 },
} satisfies MediaTrackConstraints & { restrictOwnAudio: boolean }

export function preferStereoOpus(description: RTCSessionDescriptionInit): RTCSessionDescriptionInit {
  if (!description.sdp) return description
  const sections = description.sdp.split(/(?=^m=)/m)
  const sdp = sections.map(section => {
    if (!section.startsWith('m=audio ')) return section
    const newline = section.includes('\r\n') ? '\r\n' : '\n'
    const lines = section.split(newline)
    const opus = lines.find(line => /^a=rtpmap:\d+ opus\/48000\/2$/i.test(line))
    if (!opus) return section
    const prefix = 'a=fmtp:' + opus.split(/[ :]/)[1] + ' '
    const index = lines.findIndex(line => line.startsWith(prefix))
    const settings = index < 0 ? [] : lines[index].slice(prefix.length).split(';')
      .filter(value => !/^\s*(sprop-stereo|stereo|useinbandfec)\s*=/i.test(value))
    const value = prefix + [...settings, 'stereo=1', 'sprop-stereo=1', 'useinbandfec=1'].join(';')
    if (index < 0) lines.splice(lines.indexOf(opus) + 1, 0, value)
    else lines[index] = value
    return lines.join(newline)
  }).join('')
  return { ...description, sdp }
}

export function createCallAudioMix() {
  const context = new AudioContext({ sampleRate: 48_000, latencyHint: 'interactive' })
  const output = context.createMediaStreamDestination()
  const limiter = context.createWaveShaper()
  // Fixed gain per source and a memoryless limiter keep loud speech from
  // reducing the level of the system track after the peak has passed.
  // WaveShaper clamps its input to [-1,1] BEFORE looking up the curve.
  const levels = { mic: 0.65, screen: 0.82, speech: 0.60 }
  const range = levels.mic + levels.screen + levels.speech
  const peak = 0.76, knee = 0.19
  limiter.oversample = '2x'
  limiter.curve = Float32Array.from({ length: 1025 }, (_, i) => {
    const value = (i / 512 - 1) * range
    const magnitude = Math.abs(value)
    return magnitude <= peak ? value
      : Math.sign(value) * (peak + knee * Math.tanh((magnitude - peak) / knee))
  })
  limiter.connect(output)
  function bus(volume: number) {
    const gain = context.createGain()
    gain.gain.value = volume / range
    gain.connect(limiter)
    return gain
  }
  const buses = { mic: bus(levels.mic), screen: bus(levels.screen), speech: bus(levels.speech) }
  const inputs = new Map<'mic' | 'screen', MediaStreamAudioSourceNode>()
  let speech: AudioBufferSourceNode | undefined

  function input(name: 'mic' | 'screen', track?: MediaStreamTrack) {
    inputs.get(name)?.disconnect()
    inputs.delete(name)
    if (track?.readyState !== 'live') return
    const source = context.createMediaStreamSource(new MediaStream([track]))
    source.connect(buses[name])
    inputs.set(name, source)
  }

  return {
    track: output.stream.getAudioTracks()[0],
    async resume() {
      let timer: ReturnType<typeof setTimeout>
      try {
        await Promise.race([context.resume(), new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('音频引擎启动超时')), 2000)
        })])
        if (context.state !== 'running') throw new Error('音频引擎尚未恢复，请点击通话窗口重试')
      } finally { clearTimeout(timer) }
    },
    input,
    async speak(bytes: ArrayBuffer, signal: AbortSignal) {
      const audio = await context.decodeAudioData(bytes)
      if (signal.aborted || context.state === 'closed') return
      await new Promise<void>(resolve => {
        const source = speech = context.createBufferSource()
        source.buffer = audio
        source.connect(buses.speech)
        const stop = () => source.stop()
        source.onended = () => {
          signal.removeEventListener('abort', stop)
          source.disconnect()
          if (speech === source) speech = undefined
          resolve()
        }
        source.start()
        signal.addEventListener('abort', stop, { once: true })
      })
    },
    close() {
      if (context.state === 'closed') return
      speech?.stop()
      for (const node of inputs.values()) node.disconnect()
      inputs.clear()
      for (const gain of Object.values(buses)) gain.disconnect()
      limiter.disconnect()
      for (const track of output.stream.getTracks()) track.stop()
      void context.close().catch(() => {})
    },
  }
}
