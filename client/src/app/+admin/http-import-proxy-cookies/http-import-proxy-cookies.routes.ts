import { Routes } from '@angular/router'
import { UserRightGuard } from '@app/core'
import { UserRight } from '@peertube/peertube-models'
import { HttpImportProxyCookiesComponent } from './http-import-proxy-cookies.component'

export const httpImportProxyCookiesRoutes: Routes = [
  {
    path: 'http-import-proxy-cookies',
    canActivate: [ UserRightGuard ],
    component: HttpImportProxyCookiesComponent,
    data: {
      meta: {
        userRight: UserRight.MANAGE_CONFIGURATION,
        title: $localize`HTTP import proxies & cookies`
      }
    }
  }
]
