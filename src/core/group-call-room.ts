import { alignCallReceiver } from './call-audio'
import { AudioPresets, ConnectionQuality, ConnectionState, LocalAudioTrack, LocalVideoTrack, Room, RoomEvent, Track, VideoPresets, VideoQuality, type LocalTrack, type RemoteParticipant } from 'livekit-client'
import { shareEncoding, shareTrackName, type ScreenShareProfile } from './screen-share'
import { createCallStatsReader, tuneCallAudio, tuneCallVideo, shareLimits, videoLimits, watchCallNetwork, weakerCallLevel, type CallNetworkLevel, type CallNetworkSample } from './call-network'

export interface GroupCallPeer {
  id: string
  name: string
  stream: MediaStream
  hasVideo: boolean
  sharing?: boolean
  microphone?: boolean
  speaking?: boolean
  quality?: string
}

interface RoomHandlers {
  peers: (peers: GroupCallPeer[]) => void
  telemetry?: (sample:CallNetworkSample)=>void
  network: (level: CallNetworkLevel) => void
  reconnecting: (value: boolean) => void
  disconnected: () => void
}

export function createGroupCallRoom(handlers: RoomHandlers) {
  const room = new Room({ dynacast: true })
  const local = new Map<string, LocalTrack>()
  const streams = new Map<string, MediaStream>()
  let featured = ''
  let closed = false
  let shareProfile: ScreenShareProfile | undefined
  let stereo = false, sharingAudio = false
  let sendLevel: CallNetworkLevel = 'normal', receiveLevel: CallNetworkLevel = 'normal'

  const isShare = (publication: { source: Track.Source; trackName: string }) =>
    publication.source === Track.Source.ScreenShare || publication.trackName === shareTrackName

  function peer(participant: RemoteParticipant): GroupCallPeer {
    const publications = [...participant.trackPublications.values()]
    const videos = publications.filter(publication => publication.kind === Track.Kind.Video)
    const video = videos.find(publication => publication.track && !publication.isMuted && isShare(publication))
      ?? videos.find(publication => publication.track && !publication.isMuted)
    const audio = publications.filter(publication => publication.kind === Track.Kind.Audio && !publication.isMuted)
    const tracks = audio.flatMap(publication => publication.track ? [publication.track.mediaStreamTrack] : [])
    if (video?.track) tracks.push(video.track.mediaStreamTrack)
    let stream = streams.get(participant.identity)
    const oldTracks = stream?.getTracks()
    if (!stream || oldTracks?.length !== tracks.length || tracks.some(track => !oldTracks?.includes(track))) {
      stream = new MediaStream(tracks)
      streams.set(participant.identity, stream)
    }
    return {
      id: participant.identity, name: participant.name || participant.identity, stream, hasVideo: !!video,
      sharing: !!video && isShare(video), speaking: participant.isSpeaking,
      microphone: audio.some(publication => publication.source !== Track.Source.ScreenShareAudio),
      quality: participant.connectionQuality,
    }
  }

  function refresh() {
    if (closed) return
    for (const identity of streams.keys()) if (!room.remoteParticipants.has(identity)) streams.delete(identity)
    handlers.peers([...room.remoteParticipants.values()].map(peer))
  }

  function remoteVideoPublications() {
    return [...room.remoteParticipants.values()].flatMap(participant => [...participant.videoTrackPublications.values()])
  }

  function updateSubscriptions() {
    const available = remoteVideoPublications().filter(publication => publication.isSubscribed && !publication.isMuted)
    const focusedVideos = featured && room.remoteParticipants.get(featured)?.videoTrackPublications
    const primary = (focusedVideos && [...focusedVideos.values()].find(publication => available.includes(publication)))
      || available.find(isShare) || available[0]
    for (const participant of room.remoteParticipants.values()) {
      for (const publication of participant.videoTrackPublications.values()) {
        const focused = featured ? participant.identity === featured : isShare(publication)
        const share=isShare(publication)
        publication.setEnabled(share || (receiveLevel !== 'audio-only' && (receiveLevel !== 'emergency' || publication === primary)))
        publication.setVideoQuality(receiveLevel === 'normal' ? (focused ? VideoQuality.HIGH : VideoQuality.MEDIUM)
          : (receiveLevel === 'limited' && focused || share && receiveLevel==='low') ? VideoQuality.MEDIUM : VideoQuality.LOW)
        publication.setVideoFPS(receiveLevel === 'normal' ? 0 : share ? shareLimits[receiveLevel].fps : videoLimits[receiveLevel].fps)
      }
    }
  }

  function setFeatured(id: string) {
    featured = id
    updateSubscriptions()
  }

  function reportLevel() {
    const video = local.get('video')?.mediaStreamTrack
    const sending = video?.enabled && video.readyState === 'live'
    const receiving = remoteVideoPublications().some(publication => publication.isSubscribed && !publication.isMuted)
    handlers.network(weakerCallLevel(sending ? sendLevel : 'normal', receiving ? receiveLevel : 'normal'))
  }

  const readSendStats = createCallStatsReader('send')
  const readReceiveStats = createCallStatsReader('receive')
  const sendNetwork = watchCallNetwork(async () => {
    if (room.state !== ConnectionState.Connected) return
    const video = local.get('video'), audio = local.get('audio')
    const track = video?.mediaStreamTrack.enabled && !video.isUpstreamPaused ? video : audio ?? video
    const stats = await track?.getRTCStatsReport()
    const sample = stats ? readSendStats(stats) : {}
    if(shareProfile && !closed) handlers.telemetry?.(sample)
    if (room.localParticipant.connectionQuality === ConnectionQuality.Lost) sample.loss = 0.25
    return sample
  }, async (level,available) => {
    if (room.state !== ConnectionState.Connected) return
    sendLevel = level
    const audio = tuneCallAudio(local.get('audio')?.sender, level, sharingAudio)
    const track = local.get('video')
    const video = async () => {
      if (!track?.sender || track.mediaStreamTrack.readyState !== 'live') return
      if (level === 'audio-only' && !shareProfile) {
        if (!track.isUpstreamPaused) await track.pauseUpstream()
        return
      }
      await tuneCallVideo(track.sender, track.mediaStreamTrack, level, shareProfile, true, available, sharingAudio)
      if (!closed && local.get('video') === track && track.isUpstreamPaused) await track.resumeUpstream()
    }
    await Promise.allSettled([audio, video()])
    if (!closed) reportLevel()
  })
  const receiveNetwork = watchCallNetwork(async () => {
    if (room.state !== ConnectionState.Connected) return
    const videos = remoteVideoPublications()
    if (!videos.some(publication => publication.isSubscribed && !publication.isMuted)) return
    const focused = featured && room.remoteParticipants.get(featured)
    const video = (focused ? [...focused.videoTrackPublications.values(), ...videos] : videos)
      .find(publication => publication.track && !publication.isMuted)?.track
    const audio = [...room.remoteParticipants.values()].flatMap(participant => [...participant.audioTrackPublications.values()])
      .find(publication => publication.track && !publication.isMuted)?.track
    const stats = await (receiveLevel === 'audio-only' ? audio ?? video : video ?? audio)?.getRTCStatsReport()
    const sample = stats ? readReceiveStats(stats) : {}
    const quality = room.localParticipant.connectionQuality
    if (quality === ConnectionQuality.Lost) sample.loss = Math.max(sample.loss ?? 0, 0.25)
    if (quality === ConnectionQuality.Poor && sample.loss === undefined) sample.loss = 0.08
    if (quality === ConnectionQuality.Good || quality === ConnectionQuality.Excellent) sample.loss ??= 0
    return sample
  }, level => {
    if (room.state !== ConnectionState.Connected) return
    if (receiveLevel !== level) {
      receiveLevel = level
      updateSubscriptions()
      reportLevel()
    }
  })

  function subscriptionsChanged() {
    updateSubscriptions()
    receiveNetwork.refresh()
    refresh()
  }

  room.on(RoomEvent.ParticipantConnected, refresh)
    .on(RoomEvent.ParticipantDisconnected, subscriptionsChanged)
    .on(RoomEvent.ParticipantNameChanged, refresh)
    .on(RoomEvent.TrackPublished, refresh)
    .on(RoomEvent.TrackUnpublished, refresh)
    .on(RoomEvent.TrackSubscribed, track => {
      alignCallReceiver(track.receiver)
      subscriptionsChanged()
    })
    .on(RoomEvent.TrackUnsubscribed, subscriptionsChanged)
    .on(RoomEvent.TrackMuted, subscriptionsChanged)
    .on(RoomEvent.TrackUnmuted, subscriptionsChanged)
    .on(RoomEvent.ActiveSpeakersChanged, refresh)
    .on(RoomEvent.ConnectionQualityChanged, refresh)
    .on(RoomEvent.Reconnecting, () => { if (!closed) handlers.reconnecting(true) })
    .on(RoomEvent.Reconnected, () => {
      if (!closed) { sendNetwork.refresh(); subscriptionsChanged(); handlers.reconnecting(false) }
    })
    .on(RoomEvent.Disconnected, () => { if (!closed) handlers.disconnected() })

  async function publish(track: MediaStreamTrack, profile?: ScreenShareProfile, mixed = false) {
    // A detached window can supply a track from another JavaScript realm.
    const input = track.kind === 'audio' ? new LocalAudioTrack(track, track.getConstraints(), true)
      : new LocalVideoTrack(track, track.getConstraints(), true)
    const publication = await room.localParticipant.publishTrack(input, {
      // The official client expects the picture in the camera slot, including desktop capture.
      source: track.kind === 'audio' ? Track.Source.Microphone : Track.Source.Camera,
      videoCodec: 'vp8', stopMicTrackOnMute: false,
      ...(track.kind === 'audio' ? {
        forceStereo: mixed,
        audioPreset: mixed ? AudioPresets.musicHighQualityStereo : AudioPresets.music,
        dtx: !mixed,
        red: !mixed,
      } : {
        ...(profile ? { name: shareTrackName } : {}),
        videoEncoding: profile ? shareEncoding(profile, track) : { maxBitrate: videoLimits.normal.bitrate, maxFramerate: videoLimits.normal.fps },
        videoSimulcastLayers: profile ? [VideoPresets.h360,VideoPresets.h540] : [VideoPresets.h180, VideoPresets.h360],
        simulcast: true,
        degradationPreference: profile ? 'maintain-resolution' as const : 'maintain-framerate' as const,
      }),
    })
    if (!closed && publication.track) {
      local.set(track.kind, publication.track)
      if (!track.enabled) await publication.track.mute()
    }
  }

  return {
    async connect(token: string, iceServers: RTCIceServer[]) {
      await room.connect('wss://livekit.jwznb.com', token, {
        autoSubscribe: true, ...(iceServers.length ? { rtcConfig: { iceServers } } : {}),
      })
      if (closed) { await room.disconnect(); return }
      refresh()
    },
    async replace(track: MediaStreamTrack, profile?: ScreenShareProfile, mixed = false) {
      if (closed) throw new Error('群通话已结束')
      const previous = local.get(track.kind)
      if (previous && (track.kind === 'audio' ? stereo === mixed : !shareProfile && !profile)) {
        const enabled = track.enabled
        await previous.replaceTrack(track, true)
        if (enabled) await previous.unmute()
        else await previous.mute()
        sendNetwork.refresh()
        return
      }
      const previousTrack = previous?.mediaStreamTrack
      if (previous) {
        await room.localParticipant.unpublishTrack(previous, false)
        local.delete(track.kind)
      }
      if (closed) return
      try {
        await publish(track, profile, mixed)
        if (track.kind === 'video') shareProfile = profile
        else stereo = mixed
        sendNetwork.refresh()
      } catch (error) {
        if (!closed && previousTrack?.readyState === 'live') await publish(previousTrack, previousTrack.kind === 'video' ? shareProfile : undefined, stereo).catch(() => {})
        throw error
      }
    },
    async tuneShare(profile: ScreenShareProfile) {
      if (shareProfile && !closed) {
        shareProfile = profile
        sendNetwork.refresh()
      }
    },
    setAudioSharing(enabled: boolean) {
      sharingAudio = enabled
      sendNetwork.refresh()
    },
    async setEnabled(kind: string, enabled: boolean) {
      const track = local.get(kind)
      if (track && !closed) {
        await (enabled ? track.unmute() : track.mute())
        sendNetwork.refresh()
      }
    },
    setFeatured,
    async removeVideo() {
      const previous = local.get('video')
      if (!previous || closed) return
      await room.localParticipant.unpublishTrack(previous, true)
      local.delete('video')
      shareProfile = undefined
      sendNetwork.refresh()
    },
    close() {
      if (closed) return
      closed = true
      sendNetwork.close()
      receiveNetwork.close()
      streams.clear()
      local.clear()
      room.removeAllListeners()
      void room.disconnect().catch(() => {})
    },
  }
}

export type GroupCallRoom = ReturnType<typeof createGroupCallRoom>
