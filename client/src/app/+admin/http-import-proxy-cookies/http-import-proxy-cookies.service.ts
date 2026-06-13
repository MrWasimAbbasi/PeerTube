import { HttpClient } from '@angular/common/http'
import { Injectable, inject } from '@angular/core'
import { Observable } from 'rxjs'
import { environment } from '../../../environments/environment'

export type HttpImportProxyCookieSummary = {
  id: number
  label: string | null
  proxyHostPort: string
  enabled: boolean
  sortWeight: number
  rateLimited: boolean
  createdAt: string
  updatedAt: string
}

export type HttpImportProxyCookieAdmin = HttpImportProxyCookieSummary & {
  proxyUrl: string
  cookiesBody: string
}

export type HttpImportProxyCookieCreate = {
  label?: string | null
  proxyUrl: string
  cookiesBody: string
  enabled?: boolean
  sortWeight?: number
}

@Injectable()
export class HttpImportProxyCookiesService {
  private authHttp = inject(HttpClient)

  private static baseUrl = environment.apiUrl + '/api/v1/http-import-proxy-cookies'

  list (): Observable<HttpImportProxyCookieSummary[]> {
    return this.authHttp.get<HttpImportProxyCookieSummary[]>(HttpImportProxyCookiesService.baseUrl + '/')
  }

  get (id: number): Observable<HttpImportProxyCookieAdmin> {
    return this.authHttp.get<HttpImportProxyCookieAdmin>(HttpImportProxyCookiesService.baseUrl + '/' + id)
  }

  create (body: HttpImportProxyCookieCreate): Observable<HttpImportProxyCookieAdmin> {
    return this.authHttp.post<HttpImportProxyCookieAdmin>(HttpImportProxyCookiesService.baseUrl + '/', body)
  }

  update (id: number, body: Partial<HttpImportProxyCookieCreate>): Observable<HttpImportProxyCookieAdmin> {
    return this.authHttp.put<HttpImportProxyCookieAdmin>(HttpImportProxyCookiesService.baseUrl + '/' + id, body)
  }

  delete (id: number): Observable<void> {
    return this.authHttp.delete<void>(HttpImportProxyCookiesService.baseUrl + '/' + id)
  }
}
