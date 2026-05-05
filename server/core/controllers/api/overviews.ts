import { CategoryOverview, ChannelOverview, PluginType, TagOverview, VideosOverview } from '@peertube/peertube-models'
import { logger } from '@server/helpers/logger.js'
import { Hooks } from '@server/lib/plugins/hooks.js'
import { getServerActor } from '@server/models/application/application.js'
import { PluginModel } from '@server/models/server/plugin.js'
import { VideoModel } from '@server/models/video/video.js'
import express from 'express'
import { QueryTypes } from 'sequelize'
import { buildNSFWFilters } from '../../helpers/express-utils.js'
import { MEMOIZE_TTL, OVERVIEWS } from '../../initializers/constants.js'
import { apiRateLimiter, asyncMiddleware, optionalAuthenticate, videosOverviewValidator } from '../../middlewares/index.js'
import { TagModel } from '../../models/video/tag.js'

const overviewsRouter = express.Router()

overviewsRouter.use(apiRateLimiter)

overviewsRouter.get('/videos', videosOverviewValidator, optionalAuthenticate, asyncMiddleware(getVideosOverview))

// ---------------------------------------------------------------------------

export { overviewsRouter }

// ---------------------------------------------------------------------------

const DISCOVER_PAGE_STORAGE_KEY = 'discover-page-config-v1'
const DISCOVER_PAGE_NPM_NAME = 'peertube-plugin-discover-page'

type DiscoverSortMode = 'latest' | 'most-viewed' | 'most-liked' | 'hot'

type DiscoverPagePluginConfig = {
  enabled: boolean
  memoizeHours: number
  applyToLocalSearch: boolean
  categories: { ids: number[], count: number, sort: DiscoverSortMode }
  channels: { handles: string[], count: number, sort: DiscoverSortMode }
  tags: { names: string[], count: number, sort: DiscoverSortMode }
}

type OverviewSamples = {
  categories: number[]
  channels: number[]
  tags: string[]
  meta: {
    enabled: boolean
    cacheMs: number
    counts: { categories: number, channels: number, tags: number }
    sorts: { categories: string, channels: string, tags: string }
  }
}

let overviewSamplesCache:
  | { result: OverviewSamples, expiresAt: number, cacheKey: string }
  | undefined

function clampInt (n: unknown, min: number, max: number, fallback: number) {
  const x = typeof n === 'number' ? n : parseInt(String(n ?? ''), 10)
  if (!Number.isFinite(x)) return fallback
  return Math.min(max, Math.max(min, Math.floor(x)))
}

function uniqPositiveInts (values: unknown[]): number[] {
  const out: number[] = []
  const seen = new Set<number>()
  for (const v of values) {
    const n = typeof v === 'number' ? v : parseInt(String(v ?? '').trim(), 10)
    if (!Number.isInteger(n) || n <= 0) continue
    if (seen.has(n)) continue
    seen.add(n)
    out.push(n)
  }
  return out
}

function uniqStrings (values: unknown[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const v of values) {
    const s = String(v ?? '').trim()
    if (!s) continue
    const key = s.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(s)
  }
  return out
}

function normalizeDiscoverSort (raw: unknown): DiscoverSortMode {
  const s = String(raw ?? '').trim()
  if (s === 'most-viewed' || s === 'most-liked' || s === 'hot' || s === 'latest') return s
  return 'latest'
}

function discoverSortToListSort (mode: DiscoverSortMode) {
  switch (mode) {
    case 'most-viewed':
      return '-views'
    case 'most-liked':
      return '-likes'
    case 'hot':
      return '-hot'
    case 'latest':
    default:
      return '-publishedAt'
  }
}

function normalizeDiscoverConfig (raw: any): DiscoverPagePluginConfig {
  const cfg = raw && typeof raw === 'object' ? raw : {}

  return {
    enabled: cfg.enabled === true,
    memoizeHours: clampInt(cfg.memoizeHours, 1, 168, 4),
    applyToLocalSearch: cfg.applyToLocalSearch === true,

    categories: {
      ids: uniqPositiveInts(Array.isArray(cfg.categories?.ids) ? cfg.categories.ids : []),
      count: clampInt(cfg.categories?.count, 1, 50, 12),
      sort: normalizeDiscoverSort(cfg.categories?.sort)
    },

    channels: {
      handles: uniqStrings(Array.isArray(cfg.channels?.handles) ? cfg.channels.handles : [])
        .map(h => h.replace(/^@+/, '')),
      count: clampInt(cfg.channels?.count, 1, 50, 12),
      sort: normalizeDiscoverSort(cfg.channels?.sort)
    },

    tags: {
      names: uniqStrings(Array.isArray(cfg.tags?.names) ? cfg.tags.names : []),
      count: clampInt(cfg.tags?.count, 1, 50, 12),
      sort: normalizeDiscoverSort(cfg.tags?.sort)
    }
  }
}

function legacyDiscoverConfigFromPluginSettings (settings: any): DiscoverPagePluginConfig | undefined {
  if (!settings || typeof settings !== 'object') return undefined

  const enabled = settings['discover-page-enabled'] === true
  const memoizeHours = clampInt(settings['discover-page-memoize-hours'], 1, 168, 4)

  const ids = String(settings['discover-page-category-ids'] ?? '')
    .split(',')
    .map(s => parseInt(String(s).trim(), 10))
    .filter(n => Number.isInteger(n) && n > 0)

  if (!enabled) return undefined

  return normalizeDiscoverConfig({
    enabled,
    memoizeHours,
    applyToLocalSearch: false,
    categories: { ids, count: 12, sort: 'latest' },
    channels: { handles: [], count: 12, sort: 'latest' },
    tags: { names: [], count: 12, sort: 'latest' }
  })
}

async function readDiscoverPagePluginConfig (): Promise<DiscoverPagePluginConfig | undefined> {
  try {
    const plugin = await PluginModel.loadByNpmName(DISCOVER_PAGE_NPM_NAME)
    if (!plugin?.enabled) return undefined

    const stored = await PluginModel.getData('discover-page', PluginType.PLUGIN, DISCOVER_PAGE_STORAGE_KEY) as any
    if (stored && typeof stored === 'object') return normalizeDiscoverConfig(stored)

    return legacyDiscoverConfigFromPluginSettings(plugin.settings)
  } catch (err) {
    logger.warn('Could not read discover-page plugin config. Falling back to default overview behavior.', { err })
    return undefined
  }
}

async function resolveChannelIdsOrdered (handles: string[]): Promise<number[]> {
  const cleaned = uniqStrings(handles).map(h => h.replace(/^@+/, ''))
  if (cleaned.length === 0) return []

  const cases: string[] = []
  const bind: Record<string, string> = {}
  cleaned.forEach((h, idx) => {
    const p = `h${idx}`
    bind[p] = h
    cases.push(`WHEN lower(act."preferredUsername") = lower($${p}) THEN ${idx}`)
  })

  const inList = cleaned.map((_, idx) => `lower($h${idx})`).join(', ')

  const sql =
    'SELECT ch.id AS id, min(' +
    `CASE ${cases.join(' ')} ELSE 999999 END` +
    ') AS ord ' +
    'FROM "videoChannel" ch ' +
    'INNER JOIN "actor" act ON act."videoChannelId" = ch.id ' +
    `WHERE lower(act."preferredUsername") IN (${inList}) ` +
    'GROUP BY ch.id ' +
    'ORDER BY ord ASC, ch.id ASC'

  cleaned.forEach((h, idx) => {
    bind[`h${idx}`] = h
  })

  const rows = await VideoModel.sequelize.query(sql, {
    bind,
    type: QueryTypes.SELECT
  }) as { id: number }[]

  const ids = (Array.isArray(rows) ? rows : []).map(r => r.id).filter(n => Number.isInteger(n))
  return ids
}

async function buildSamples (): Promise<OverviewSamples> {
  const cfg = await readDiscoverPagePluginConfig()
  const cacheHours = cfg?.enabled ? cfg.memoizeHours : (MEMOIZE_TTL.OVERVIEWS_SAMPLE / (1000 * 3600))
  const cacheMs = cacheHours * 3600 * 1000

  const cacheKey = JSON.stringify({
    v: 2,
    cfg: cfg ?? null
  })
  const now = Date.now()
  if (overviewSamplesCache && overviewSamplesCache.expiresAt > now && overviewSamplesCache.cacheKey === cacheKey) {
    return overviewSamplesCache.result
  }

  const useCurated = cfg?.enabled === true

  const randomCategoriesPromise = VideoModel.getRandomFieldSamples(
    'category',
    OVERVIEWS.VIDEOS.SAMPLE_THRESHOLD,
    OVERVIEWS.VIDEOS.SAMPLES_COUNT
  )

  const randomChannelsPromise = VideoModel.getRandomFieldSamples(
    'channelId',
    OVERVIEWS.VIDEOS.SAMPLE_THRESHOLD,
    OVERVIEWS.VIDEOS.SAMPLES_COUNT
  )

  const randomTagsPromise = TagModel.getRandomSamples(
    OVERVIEWS.VIDEOS.SAMPLE_THRESHOLD,
    OVERVIEWS.VIDEOS.SAMPLES_COUNT
  )

  const [ randomCategories, randomChannels, randomTags ] = await Promise.all([
    randomCategoriesPromise,
    randomChannelsPromise,
    randomTagsPromise
  ])

  const curatedCategoryIds = useCurated
    ? cfg.categories.ids
    : []
  const curatedChannelIds = useCurated
    ? await resolveChannelIdsOrdered(cfg.channels.handles)
    : []
  const curatedTagNames = useCurated
    ? cfg.tags.names
    : []

  // In curated mode, only use configured filters (no random fallback).
  // In default mode (plugin disabled), preserve existing random behavior.
  const categories = useCurated ? curatedCategoryIds : randomCategories
  const channels = useCurated ? curatedChannelIds : randomChannels
  const tags = useCurated ? curatedTagNames : randomTags

  const result: OverviewSamples = {
    categories,
    channels,
    tags,
    meta: {
      enabled: useCurated,
      cacheMs,
      counts: {
        categories: cfg?.enabled ? cfg.categories.count : 12,
        channels: cfg?.enabled ? cfg.channels.count : 12,
        tags: cfg?.enabled ? cfg.tags.count : 12
      },
      sorts: {
        categories: discoverSortToListSort(cfg?.enabled ? cfg.categories.sort : 'latest'),
        channels: discoverSortToListSort(cfg?.enabled ? cfg.channels.sort : 'latest'),
        tags: discoverSortToListSort(cfg?.enabled ? cfg.tags.sort : 'latest')
      }
    }
  }

  logger.debug('Building samples for overview endpoint.', {
    curated: useCurated,
    categories,
    channels,
    tags,
    meta: result.meta
  })

  overviewSamplesCache = { result, expiresAt: now + cacheMs, cacheKey }
  return result
}

// This endpoint could be quite long, but we cache it
async function getVideosOverview (req: express.Request, res: express.Response) {
  const attributes = await buildSamples()

  const page = req.query.page || 1
  const index = page - 1

  const categories: CategoryOverview[] = []
  const channels: ChannelOverview[] = []
  const tags: TagOverview[] = []

  await Promise.all([
    getVideosByCategory(attributes.categories, index, res, categories, attributes.meta.counts.categories, attributes.meta.sorts.categories),
    getVideosByChannel(attributes.channels, index, res, channels, attributes.meta.counts.channels, attributes.meta.sorts.channels),
    getVideosByTag(attributes.tags, index, res, tags, attributes.meta.counts.tags, attributes.meta.sorts.tags)
  ])

  const result: VideosOverview = {
    categories,
    channels,
    tags
  }

  return res.json(result)
}

async function getVideosByTag (
  tagsSample: string[],
  index: number,
  res: express.Response,
  acc: TagOverview[],
  count: number,
  sort: string
) {
  if (tagsSample.length <= index) return

  const tag = tagsSample[index]
  const videos = await getVideos(res, { tagsOneOf: [ tag ] }, count, sort)

  if (videos.length === 0) return

  acc.push({
    tag,
    videos
  })
}

async function getVideosByCategory (
  categoriesSample: number[],
  index: number,
  res: express.Response,
  acc: CategoryOverview[],
  count: number,
  sort: string
) {
  if (categoriesSample.length <= index) return

  const category = categoriesSample[index]
  const videos = await getVideos(res, { categoryOneOf: [ category ] }, count, sort)

  if (videos.length === 0) return

  acc.push({
    category: videos[0].category,
    videos
  })
}

async function getVideosByChannel (
  channelsSample: number[],
  index: number,
  res: express.Response,
  acc: ChannelOverview[],
  count: number,
  sort: string
) {
  if (channelsSample.length <= index) return

  const channelId = channelsSample[index]
  const videos = await getVideos(res, { videoChannelId: channelId }, count, sort)

  if (videos.length === 0) return

  acc.push({
    channel: videos[0].channel,
    videos
  })
}

async function getVideos (
  res: express.Response,
  where: { videoChannelId?: number, tagsOneOf?: string[], categoryOneOf?: number[] },
  count: number,
  sort: string
) {
  const serverActor = await getServerActor()

  const query = await Hooks.wrapObject({
    ...buildNSFWFilters({ res }),

    start: 0,
    count,
    sort,
    displayOnlyForFollower: {
      actorId: serverActor.id,
      orLocalVideos: true
    },
    user: res.locals.oauth ? res.locals.oauth.token.User : undefined,
    countVideos: false,

    ...where
  }, 'filter:api.overviews.videos.list.params')

  const { data } = await Hooks.wrapPromiseFun(
    VideoModel.listForApi.bind(VideoModel),
    query,
    'filter:api.overviews.videos.list.result'
  )

  return data.map(d => d.toFormattedJSON())
}
