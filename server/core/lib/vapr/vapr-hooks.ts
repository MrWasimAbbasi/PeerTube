import { scheduleProcessVideoWhenReady } from './vapr-service.js'

export type VaprHookPayload = {
  video?: { uuid?: string, id?: number }
  videoCaption?: { videoId?: number }
  caption?: { videoId?: number }
  req?: unknown
  res?: unknown
  body?: unknown
}

function hookVideoRef (payload: VaprHookPayload) {
  if (!payload) return null
  const video = payload.video
  if (video && (video.uuid || video.id)) return video.uuid || video.id
  const cap = payload.videoCaption || payload.caption
  if (cap && cap.videoId) return cap.videoId
  return null
}

function scheduleVaprFromHookPayload (payload: VaprHookPayload) {
  const ref = hookVideoRef(payload)
  if (!ref) return
  scheduleVaprForVideo(ref)
}

/** Schedule VAPR extract+match once background video jobs (transcode, transcription) have finished. */
function scheduleVaprForVideo (videoRef: number | string, delayMs?: number) {
  scheduleProcessVideoWhenReady(videoRef, delayMs, { resetAttempts: true })
}

export {
  scheduleVaprFromHookPayload,
  scheduleVaprForVideo
}
