import { CONFIG } from '@server/initializers/config.js'
import { WEBSERVER } from '@server/initializers/constants.js'
import { sequelizeTypescript } from '@server/initializers/database.js'
import { logger } from '@server/helpers/logger.js'
import { VideoJobInfoModel } from '@server/models/video/video-job-info.js'
import { QueryTypes } from 'sequelize'
import { TABLE_CACHE, TABLE_GLOBAL, TABLE_PHRASES, VAPR_SEGMENTS, VaprPhrasesGrouped, VaprSegment } from './constants.js'
import { extractPhrasesFromText, parseVttPlain } from './phrase-extract.js'

const LOG = '[vapr]'

type VideoRow = {
  id: number
  uuid: string
  name: string
  description: string
  channelId: number
  creatorId: number
}

const _pending = new Map<string, ReturnType<typeof setTimeout>>()

function emptyGrouped (): VaprPhrasesGrouped {
  return { name: [], description: [], tags: [], captions: [] }
}

async function loadIgnoredPhrases () {
  const rows = await sequelizeTypescript.query<{ phrase: string }>(
    `SELECT "phrase" FROM "${TABLE_GLOBAL}" ORDER BY "phrase" ASC`,
    { type: QueryTypes.SELECT }
  )
  return new Set(rows.map(r => String(r.phrase || '').toLowerCase()))
}

async function loadVideoRow (videoRef: number | string): Promise<VideoRow | null> {
  const isUuid = typeof videoRef === 'string' && videoRef.includes('-')
  const sql = isUuid
    ? `SELECT v.id, v.uuid::text AS uuid, v.name, v.description,
              vc.id AS "channelId", acc."userId" AS "creatorId"
       FROM video v
       INNER JOIN "videoChannel" vc ON vc.id = v."channelId"
       INNER JOIN account acc ON acc.id = vc."accountId"
       WHERE v.uuid = :ref::uuid
       LIMIT 1`
    : `SELECT v.id, v.uuid::text AS uuid, v.name, v.description,
              vc.id AS "channelId", acc."userId" AS "creatorId"
       FROM video v
       INNER JOIN "videoChannel" vc ON vc.id = v."channelId"
       INNER JOIN account acc ON acc.id = vc."accountId"
       WHERE v.id = :ref
       LIMIT 1`

  const rows = await sequelizeTypescript.query<VideoRow>(sql, {
    type: QueryTypes.SELECT,
    replacements: { ref: videoRef }
  })
  return rows[0] || null
}

async function loadVideoTags (videoId: number) {
  const rows = await sequelizeTypescript.query<{ name: string }>(
    `SELECT t.name
     FROM "tag" t
     INNER JOIN "videoTag" vt ON vt."tagId" = t.id
     WHERE vt."videoId" = :videoId`,
    { type: QueryTypes.SELECT, replacements: { videoId } }
  )
  return rows.map(r => String(r.name || '').trim().toLowerCase()).filter(Boolean)
}

async function fetchCaptionPlain (videoId: number) {
  const rows = await sequelizeTypescript.query<{ filename: string, language: string }>(
    `SELECT filename, language FROM "videoCaption" WHERE "videoId" = :videoId ORDER BY id ASC`,
    { type: QueryTypes.SELECT, replacements: { videoId } }
  )
  if (!rows.length) return ''

  const pick = rows.find(c => String(c.language || '').toLowerCase().startsWith('en')) || rows[0]
  const filename = pick.filename
  if (!filename) return ''

  const base = WEBSERVER.URL.replace(/\/$/, '')
  const url = `${base}/lazy-static/video-captions/${encodeURIComponent(filename)}`

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) return ''
    return parseVttPlain(await res.text())
  } catch (err) {
    logger.warn(`${LOG} caption fetch failed videoId=${videoId}`, { err })
    return ''
  }
}

function filterIgnored (phrases: string[], ignored: Set<string>) {
  const out: string[] = []
  for (const p of phrases) {
    const key = String(p).toLowerCase()
    if (!ignored.has(key)) out.push(key)
  }
  return out
}

async function replaceVideoPhrases (videoUuid: string, segment: VaprSegment, phrases: string[]) {
  await sequelizeTypescript.query(
    `DELETE FROM "${TABLE_PHRASES}" WHERE "video_uuid" = :uuid::uuid AND "segment" = :segment`,
    { type: QueryTypes.DELETE, replacements: { uuid: videoUuid, segment } }
  )
  for (const phrase of phrases) {
    await sequelizeTypescript.query(
      `INSERT INTO "${TABLE_PHRASES}" ("video_uuid", "segment", "phrase")
       VALUES (:uuid::uuid, :segment, :phrase)
       ON CONFLICT ON CONSTRAINT "unique_video_segment_phrase" DO NOTHING`,
      { type: QueryTypes.INSERT, replacements: { uuid: videoUuid, segment, phrase } }
    )
  }
}

async function extractAndStorePhrases (videoRow: VideoRow, { replaceAll = true } = {}) {
  const ignored = await loadIgnoredPhrases()
  const videoId = videoRow.id
  const videoUuid = videoRow.uuid

  const bySegment: Record<VaprSegment, string[]> = {
    name: filterIgnored(extractPhrasesFromText(videoRow.name || '', { maxPhrases: 40 }), ignored),
    description: filterIgnored(extractPhrasesFromText(videoRow.description || '', { maxPhrases: 80 }), ignored),
    tags: filterIgnored(await loadVideoTags(videoId), ignored),
    captions: []
  }

  const captionPlain = await fetchCaptionPlain(videoId)
  bySegment.captions = filterIgnored(extractPhrasesFromText(captionPlain, { maxPhrases: 120 }), ignored)

  if (replaceAll) {
    for (const segment of VAPR_SEGMENTS) {
      await replaceVideoPhrases(videoUuid, segment, bySegment[segment])
    }
  }

  return { bySegment, captionChars: captionPlain.length }
}

function getWeights () {
  const weights = {
    name: CONFIG.VAPR.WEIGHT_NAME,
    description: CONFIG.VAPR.WEIGHT_DESCRIPTION,
    tags: CONFIG.VAPR.WEIGHT_TAGS,
    captions: CONFIG.VAPR.WEIGHT_CAPTIONS
  }
  const defaults = { name: 0.4, description: 0.3, tags: 0.2, captions: 0.1 }
  for (const k of Object.keys(defaults) as VaprSegment[]) {
    if (!Number.isFinite(weights[k]) || weights[k] < 0) weights[k] = defaults[k]
  }
  const sum = weights.name + weights.description + weights.tags + weights.captions
  if (Math.abs(sum - 1) > 0.02) return defaults
  return weights
}

async function listPhrasesForVideo (videoUuid: string): Promise<VaprPhrasesGrouped> {
  const rows = await sequelizeTypescript.query<{ id: number, segment: VaprSegment, phrase: string, createdAt: string }>(
    `SELECT "id", "segment", "phrase", "created_at" AS "createdAt"
     FROM "${TABLE_PHRASES}"
     WHERE "video_uuid" = :uuid::uuid
     ORDER BY "segment" ASC, "phrase" ASC`,
    { type: QueryTypes.SELECT, replacements: { uuid: videoUuid } }
  )

  const grouped = emptyGrouped()
  for (const row of rows) {
    if (!grouped[row.segment]) grouped[row.segment] = []
    grouped[row.segment].push({
      id: row.id,
      phrase: row.phrase,
      createdAt: row.createdAt
    })
  }
  return grouped
}

async function clearAdCache (videoUuid: string) {
  await sequelizeTypescript.query(
    `DELETE FROM "${TABLE_CACHE}" WHERE "video_uuid" = :uuid::uuid`,
    { type: QueryTypes.DELETE, replacements: { uuid: videoUuid } }
  )
}

async function runAdMatching (videoRow: VideoRow) {
  const base = CONFIG.VAPR.ADVID_API_BASE_URL
  const creatorId = String(videoRow.creatorId)
  const videoApiId = String(videoRow.id)
  const url = `${base}/api/ads/${encodeURIComponent(creatorId)}/${encodeURIComponent(videoApiId)}`

  const started = Date.now()
  let ads: Record<string, unknown>[] = []
  let error: string | null = null
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(120000) })
    if (!res.ok) {
      error = `advid_http_${res.status}`
      logger.warn(`${LOG} advid match failed status=${res.status} url=${url}`)
    } else {
      const body = await res.json()
      ads = Array.isArray(body) ? body : []
    }
  } catch (err) {
    error = err.message || String(err)
    logger.error(`${LOG} advid match error url=${url}`, { err })
  }

  const weights = getWeights()
  const meta = {
    weights,
    advidUrl: url,
    durationMs: Date.now() - started,
    error,
    source: 'advid-api'
  }

  await sequelizeTypescript.query(
    `INSERT INTO "${TABLE_CACHE}" ("video_uuid", "creator_id", "video_api_id", "ads_json", "meta_json", "computed_at")
     VALUES (:uuid::uuid, :creatorId, :videoApiId, :adsJson::jsonb, :metaJson::jsonb, NOW())
     ON CONFLICT ("video_uuid") DO UPDATE SET
       "creator_id" = EXCLUDED."creator_id",
       "video_api_id" = EXCLUDED."video_api_id",
       "ads_json" = EXCLUDED."ads_json",
       "meta_json" = EXCLUDED."meta_json",
       "computed_at" = NOW()`,
    {
      type: QueryTypes.INSERT,
      replacements: {
        uuid: videoRow.uuid,
        creatorId,
        videoApiId: videoRow.id,
        adsJson: JSON.stringify(ads),
        metaJson: JSON.stringify(meta)
      }
    }
  )

  return { ads, meta }
}

async function processVideo (videoRef: number | string, options: { extract?: boolean, replacePhrases?: boolean } = {}) {
  const videoRow = await loadVideoRow(videoRef)
  if (!videoRow) return { ok: false as const, error: 'video_not_found' }

  const extract = options.extract === true
  let extractResult = null
  if (extract) {
    extractResult = await extractAndStorePhrases(videoRow, { replaceAll: options.replacePhrases !== false })
  }

  await clearAdCache(videoRow.uuid)
  const matchResult = await runAdMatching(videoRow)

  return {
    ok: true as const,
    videoUuid: videoRow.uuid,
    videoId: videoRow.id,
    creatorId: videoRow.creatorId,
    extract: extractResult,
    match: matchResult
  }
}

const _readyAttempts = new Map<string, number>()

/** First check shortly after upload/import; poll while transcoding or transcription jobs run. */
const READY_INITIAL_DELAY_MS = 8_000
const READY_POLL_DELAY_MS = 15_000
const READY_MAX_ATTEMPTS = 48 // ~12 min of polling after initial delay

async function countPendingVaprJobs (videoUuid: string) {
  const videoRow = await loadVideoRow(videoUuid)
  if (!videoRow) return { transcode: 0, transcription: 0 }

  const info = await VideoJobInfoModel.load(videoRow.id)
  return {
    transcode: info?.pendingTranscode ?? 0,
    transcription: info?.pendingTranscription ?? 0
  }
}

async function tryProcessVideoWhenReady (videoRef: number | string) {
  const videoRow = await loadVideoRow(videoRef)
  if (!videoRow) {
    _readyAttempts.delete(String(videoRef))
    return
  }

  const key = videoRow.uuid
  const attempt = (_readyAttempts.get(key) ?? 0) + 1
  _readyAttempts.set(key, attempt)

  const pending = await countPendingVaprJobs(key)
  const waitingForJobs = pending.transcode > 0 || pending.transcription > 0

  if (waitingForJobs && attempt < READY_MAX_ATTEMPTS) {
    logger.info(
      `${LOG} defer extract video=${key} pendingTranscode=${pending.transcode} pendingTranscription=${pending.transcription} attempt=${attempt}/${READY_MAX_ATTEMPTS}`
    )
    scheduleProcessVideoWhenReady(key, READY_POLL_DELAY_MS)
    return
  }

  _readyAttempts.delete(key)

  if (waitingForJobs) {
    logger.warn(`${LOG} extract video=${key} with pending jobs after max attempts — running anyway`)
  }

  logger.info(`${LOG} auto extract+match video=${key}`)
  await processVideo(key, { extract: true, replacePhrases: true })
}

function scheduleProcessVideoWhenReady (
  videoRef: number | string,
  delayMs = READY_INITIAL_DELAY_MS,
  options: { resetAttempts?: boolean } = {}
) {
  void loadVideoRow(videoRef).then(videoRow => {
    if (!videoRow) return

    const key = videoRow.uuid
    if (options.resetAttempts) _readyAttempts.delete(key)

    if (_pending.has(key)) clearTimeout(_pending.get(key))

    const timer = setTimeout(() => {
      _pending.delete(key)
      tryProcessVideoWhenReady(key).catch(err => {
        logger.error(`${LOG} process when ready failed video=${key}`, { err })
      })
    }, delayMs)

    _pending.set(key, timer)
  }).catch(err => {
    logger.error(`${LOG} schedule when ready failed`, { err })
  })
}

/** @deprecated Use scheduleProcessVideoWhenReady — kept as alias for callers. */
function scheduleProcessVideo (videoRef: number | string, delayMs = READY_INITIAL_DELAY_MS) {
  scheduleProcessVideoWhenReady(videoRef, delayMs)
}

async function loadAdCache (videoUuid: string) {
  const rows = await sequelizeTypescript.query<{ adsJson: unknown[], metaJson: Record<string, unknown>, computedAt: string }>(
    `SELECT "ads_json" AS "adsJson", "meta_json" AS "metaJson", "computed_at" AS "computedAt"
     FROM "${TABLE_CACHE}" WHERE "video_uuid" = :uuid::uuid LIMIT 1`,
    { type: QueryTypes.SELECT, replacements: { uuid: videoUuid } }
  )
  const row = rows[0]
  if (!row) return null
  return {
    ads: row.adsJson || [],
    meta: row.metaJson || {},
    computedAt: row.computedAt
  }
}

export {
  getWeights,
  listPhrasesForVideo,
  clearAdCache,
  processVideo,
  scheduleProcessVideo,
  scheduleProcessVideoWhenReady,
  loadAdCache,
  loadVideoRow,
  loadIgnoredPhrases,
  extractAndStorePhrases,
  VAPR_SEGMENTS
}
