import { HttpClient } from '@angular/common/http'
import { Injectable, inject } from '@angular/core'
import { RestExtractor } from '@app/core'
import { catchError } from 'rxjs'
import { environment } from 'src/environments/environment'

export type VaprSegment = 'name' | 'description' | 'tags' | 'captions'

export type VaprPhrase = {
  id: number
  phrase: string
  createdAt?: string
}

export type VaprPhrasesResponse = {
  segments: VaprSegment[]
  phrases: Record<VaprSegment, VaprPhrase[]>
  cache: {
    ads: Record<string, unknown>[]
    meta: Record<string, unknown>
    computedAt: string
  } | null
}

@Injectable({ providedIn: 'root' })
export class VaprConfigService {
  private authHttp = inject(HttpClient)
  private restExtractor = inject(RestExtractor)

  private static BASE = environment.apiUrl + '/api/v1/vapr'

  getPhrases (videoUuid: string) {
    return this.authHttp.get<VaprPhrasesResponse>(`${VaprConfigService.BASE}/videos/${videoUuid}/phrases`)
      .pipe(catchError(err => this.restExtractor.handleError(err)))
  }

  addPhrase (videoUuid: string, segment: VaprSegment, phrase: string) {
    return this.authHttp.post(`${VaprConfigService.BASE}/videos/${videoUuid}/phrases`, { segment, phrase })
      .pipe(catchError(err => this.restExtractor.handleError(err)))
  }

  bulkDeletePhrases (videoUuid: string, ids: number[]) {
    return this.authHttp.delete(`${VaprConfigService.BASE}/videos/${videoUuid}/phrases/bulk`, { body: { ids } })
      .pipe(catchError(err => this.restExtractor.handleError(err)))
  }

  recompute (videoUuid: string, extract: boolean) {
    return this.authHttp.post(`${VaprConfigService.BASE}/videos/${videoUuid}/recompute`, { extract })
      .pipe(catchError(err => this.restExtractor.handleError(err)))
  }
}
