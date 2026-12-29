export const shareResolutions = [720, 1080, 1440, 2160, 2880, 4320, 0]
export const shareFrameRates = [15, 24, 30, 60, 90, 120, 144, 165, 240, 0]
export const shareBitrates = [0, 2, 4, 6, 8, 12, 16, 24, 35, 50]
export const shareTrackName = 'yh-screen-share'
const key = 'yh.call.screen-share'

export interface ScreenShareProfile {
  height: number
  fps: number
  mbps: number
  audio?: boolean
}

export function readScreenShareProfile(): ScreenShareProfile {
  let value: Partial<ScreenShareProfile> = {}
  try { value = JSON.parse(localStorage.getItem(key) || '{}') ?? {} } catch {}
  return {
    height: shareResolutions.includes(value.height) ? value.height : 1080,
    fps: shareFrameRates.includes(value.fps) ? value.fps : 30,
    mbps: shareBitrates.includes(value.mbps) ? value.mbps : 0,
    audio: value.audio === true,
  }
}

export function saveScreenShareProfile(profile: ScreenShareProfile) {
  try { localStorage.setItem(key, JSON.stringify(profile)) } catch {}
}

export function shareCaptureRequest(profile: ScreenShareProfile): MediaTrackConstraints {
  return {
    ...(profile.height ? { height: { ideal: profile.height } } : {}),
    frameRate: { ideal: profile.fps || 240 },
  }
}

export function shareConstraints(profile: ScreenShareProfile): MediaTrackConstraints {
  return {
    ...(profile.height ? { height: { ideal: profile.height, max: profile.height } } : {}),
    frameRate: profile.fps ? { ideal: profile.fps, max: profile.fps } : { ideal: 240 },
  }
}

export function shareEncoding(profile: ScreenShareProfile, track: MediaStreamTrack) {
  const { width, height, frameRate } = track.getSettings()
  const pixels = width && height ? width * height : (profile.height || 1080) ** 2 * 16 / 9
  const fps = frameRate || profile.fps || 60
  // Desktop text benefits from pixels more than high frame cadence.
  const automaticMbps = Math.max(0.6, Math.min(18, 3.2 * (pixels / (1920 * 1080)) ** 0.82 * Math.max(0.55, (fps / 30) ** 0.6)))
  return {
    maxBitrate: Math.round((profile.mbps || automaticMbps) * 1_000_000),
    maxFramerate: profile.fps ? Math.min(fps, profile.fps) : undefined,
  }
}
