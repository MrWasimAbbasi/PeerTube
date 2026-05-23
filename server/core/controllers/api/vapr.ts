import { HttpStatusCode } from '@peertube/peertube-models'
import { TABLE_GLOBAL, TABLE_PHRASES, VAPR_SEGMENTS } from '@server/lib/vapr/constants.js'
import {
  clearAdCache,
  getWeights,
  listPhrasesForVideo,
  loadAdCache,
  processVideo
} from '@server/lib/vapr/vapr-service.js'
import { sequelizeTypescript } from '@server/initializers/database.js'
import { logger } from '@server/helpers/logger.js'
import express from 'express'
import { QueryTypes } from 'sequelize'
import {
  apiRateLimiter,
  asyncMiddleware,
  authenticate
} from '../../middlewares/index.js'
import {
  addGlobalIgnoredPhraseValidator,
  addVideoVaprPhraseValidator,
  bulkDeleteVideoVaprPhrasesValidator,
  deleteGlobalIgnoredPhraseValidator,
  listGlobalIgnoredPhrasesValidator,
  listVideoVaprPhrasesValidator,
  recomputeVideoVaprValidator
} from '../../middlewares/validators/vapr.js'
import { doesVideoExist, isValidVideoIdParam, areValidationErrors } from '../../middlewares/validators/shared/index.js'

const vaprRouter = express.Router()

vaprRouter.use(apiRateLimiter)

async function ensureVaprStaff (_req: express.Request, res: express.Response, next: express.NextFunction) {
  const user = res.locals.oauth?.token?.User
  if (!user || (user.role !== 0 && user.role !== 1)) {
    return res.status(HttpStatusCode.FORBIDDEN_403).json({ error: 'forbidden' })
  }
  return next()
}

// ---------------------------------------------------------------------------
// Admin — global ignored phrases & weights
// ---------------------------------------------------------------------------

vaprRouter.get(
  '/admin/global-ignored-phrases',
  authenticate,
  asyncMiddleware(ensureVaprStaff),
  listGlobalIgnoredPhrasesValidator,
  asyncMiddleware(listGlobalIgnoredPhrases)
)

vaprRouter.post(
  '/admin/global-ignored-phrases',
  authenticate,
  asyncMiddleware(ensureVaprStaff),
  addGlobalIgnoredPhraseValidator,
  asyncMiddleware(addGlobalIgnoredPhrase)
)

vaprRouter.delete(
  '/admin/global-ignored-phrases/:id',
  authenticate,
  asyncMiddleware(ensureVaprStaff),
  deleteGlobalIgnoredPhraseValidator,
  asyncMiddleware(deleteGlobalIgnoredPhrase)
)

vaprRouter.get(
  '/admin/weights',
  authenticate,
  asyncMiddleware(ensureVaprStaff),
  asyncMiddleware(getAdminWeights)
)

// ---------------------------------------------------------------------------
// Per-video VAPR config
// ---------------------------------------------------------------------------

vaprRouter.get(
  '/videos/:videoId/phrases',
  authenticate,
  listVideoVaprPhrasesValidator,
  asyncMiddleware(getVideoVaprPhrases)
)

vaprRouter.post(
  '/videos/:videoId/phrases',
  authenticate,
  addVideoVaprPhraseValidator,
  asyncMiddleware(addVideoVaprPhrase)
)

vaprRouter.delete(
  '/videos/:videoId/phrases/bulk',
  authenticate,
  bulkDeleteVideoVaprPhrasesValidator,
  asyncMiddleware(bulkDeleteVideoVaprPhrases)
)

vaprRouter.post(
  '/videos/:videoId/recompute',
  authenticate,
  recomputeVideoVaprValidator,
  asyncMiddleware(recomputeVideoVapr)
)

vaprRouter.get(
  '/videos/:videoId/ads-cache',
  isValidVideoIdParam('videoId'),
  asyncMiddleware(getVideoVaprAdsCache)
)

export {
  vaprRouter
}

// ---------------------------------------------------------------------------

async function listGlobalIgnoredPhrases (_req: express.Request, res: express.Response) {
  try {
    const rows = await sequelizeTypescript.query<{ id: number, phrase: string, createdAt: string }>(
      `SELECT "id", "phrase", "created_at" AS "createdAt"
       FROM "${TABLE_GLOBAL}" ORDER BY "phrase" ASC`,
      { type: QueryTypes.SELECT }
    )
    return res.json({ phrases: rows })
  } catch (err) {
    logger.error('[vapr] list global phrases', { err })
    return res.status(HttpStatusCode.INTERNAL_SERVER_ERROR_500).json({ error: 'db_error' })
  }
}

async function addGlobalIgnoredPhrase (req: express.Request, res: express.Response) {
  const phrase = String(req.body.phrase || '').trim().toLowerCase()
  try {
    await sequelizeTypescript.query(
      `INSERT INTO "${TABLE_GLOBAL}" ("phrase") VALUES (:phrase)
       ON CONFLICT ("phrase") DO NOTHING`,
      { type: QueryTypes.INSERT, replacements: { phrase } }
    )
    return res.status(HttpStatusCode.CREATED_201).json({ ok: true, phrase })
  } catch (err) {
    logger.error('[vapr] add global phrase', { err })
    return res.status(HttpStatusCode.INTERNAL_SERVER_ERROR_500).json({ error: 'db_error' })
  }
}

async function deleteGlobalIgnoredPhrase (req: express.Request, res: express.Response) {
  const id = parseInt(req.params.id, 10)
  try {
    await sequelizeTypescript.query(
      `DELETE FROM "${TABLE_GLOBAL}" WHERE "id" = :id`,
      { type: QueryTypes.DELETE, replacements: { id } }
    )
    return res.json({ ok: true })
  } catch (err) {
    return res.status(HttpStatusCode.INTERNAL_SERVER_ERROR_500).json({ error: 'db_error' })
  }
}

async function getAdminWeights (_req: express.Request, res: express.Response) {
  return res.json({ weights: getWeights() })
}

async function getVideoVaprPhrases (_req: express.Request, res: express.Response) {
  const video = res.locals.videoAll
  try {
    const grouped = await listPhrasesForVideo(video.uuid)
    const cache = await loadAdCache(video.uuid)
    return res.json({
      segments: VAPR_SEGMENTS,
      phrases: grouped,
      cache
    })
  } catch (err) {
    logger.error('[vapr] get phrases', { err })
    return res.status(HttpStatusCode.INTERNAL_SERVER_ERROR_500).json({ error: 'db_error' })
  }
}

async function addVideoVaprPhrase (req: express.Request, res: express.Response) {
  const video = res.locals.videoAll
  const segment = String(req.body.segment || '').toLowerCase()
  const phrase = String(req.body.phrase || '').trim().toLowerCase()

  try {
    await sequelizeTypescript.query(
      `INSERT INTO "${TABLE_PHRASES}" ("video_uuid", "segment", "phrase")
       VALUES (:uuid::uuid, :segment, :phrase)
       ON CONFLICT ON CONSTRAINT "unique_video_segment_phrase" DO NOTHING`,
      {
        type: QueryTypes.INSERT,
        replacements: { uuid: video.uuid, segment, phrase }
      }
    )
    await clearAdCache(video.uuid)
    return res.status(HttpStatusCode.CREATED_201).json({ ok: true })
  } catch (err) {
    return res.status(HttpStatusCode.INTERNAL_SERVER_ERROR_500).json({ error: 'db_error' })
  }
}

async function bulkDeleteVideoVaprPhrases (req: express.Request, res: express.Response) {
  const video = res.locals.videoAll
  const ids = (req.body.ids as unknown[])
    .map(x => parseInt(String(x), 10))
    .filter(Number.isFinite)

  try {
    await sequelizeTypescript.query(
      `DELETE FROM "${TABLE_PHRASES}"
       WHERE "video_uuid" = :uuid::uuid AND "id" = ANY(:ids::int[])`,
      { type: QueryTypes.DELETE, replacements: { uuid: video.uuid, ids } }
    )
    await clearAdCache(video.uuid)
    return res.json({ ok: true, deleted: ids.length })
  } catch (err) {
    return res.status(HttpStatusCode.INTERNAL_SERVER_ERROR_500).json({ error: 'db_error' })
  }
}

async function recomputeVideoVapr (req: express.Request, res: express.Response) {
  const video = res.locals.videoAll
  const extract = req.body.extract === true

  try {
    const result = await processVideo(video.uuid, { extract, replacePhrases: extract })
    if (!result.ok) return res.status(HttpStatusCode.NOT_FOUND_404).json(result)
    return res.json(result)
  } catch (err) {
    logger.error('[vapr] recompute', { err })
    return res.status(HttpStatusCode.INTERNAL_SERVER_ERROR_500).json({ error: 'recompute_failed' })
  }
}

async function getVideoVaprAdsCache (req: express.Request, res: express.Response) {
  if (areValidationErrors(req, res)) return
  if (!await doesVideoExist(req.params.videoId, res, 'for-api')) return

  const uuid = res.locals.onlyVideo.uuid
  try {
    const cache = await loadAdCache(uuid)
    if (!cache) return res.status(HttpStatusCode.NOT_FOUND_404).json({ error: 'not_cached' })
    return res.json(cache)
  } catch (err) {
    return res.status(HttpStatusCode.INTERNAL_SERVER_ERROR_500).json({ error: 'db_error' })
  }
}
