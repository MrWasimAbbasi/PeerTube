export const TABLE_GLOBAL = 'vapr_global_ignored_phrases'
export const TABLE_PHRASES = 'vapr_video_phrases'
export const TABLE_CACHE = 'vapr_video_ad_cache'

export const VAPR_SEGMENTS = [ 'name', 'description', 'tags', 'captions' ] as const
export type VaprSegment = typeof VAPR_SEGMENTS[number]

export type VaprPhraseRow = {
  id: number
  phrase: string
  createdAt?: string
}

export type VaprPhrasesGrouped = Record<VaprSegment, VaprPhraseRow[]>

export type VaprAdCache = {
  ads: Record<string, unknown>[]
  meta: Record<string, unknown>
  computedAt: string
}
