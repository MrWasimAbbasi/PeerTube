import { CommonModule } from '@angular/common'
import { Component, OnInit, inject } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { Notifier, RestExtractor } from '@app/core'
import { ButtonComponent } from '@app/shared/shared-main/buttons/button.component'
import {
  HttpImportProxyCookieAdmin,
  HttpImportProxyCookieSummary,
  HttpImportProxyCookiesService
} from './http-import-proxy-cookies.service'

@Component({
  selector: 'my-http-import-proxy-cookies',
  templateUrl: './http-import-proxy-cookies.component.html',
  styleUrls: [ './http-import-proxy-cookies.component.scss' ],
  imports: [ CommonModule, FormsModule, ButtonComponent ],
  providers: [ HttpImportProxyCookiesService ]
})
export class HttpImportProxyCookiesComponent implements OnInit {
  private service = inject(HttpImportProxyCookiesService)
  private notifier = inject(Notifier)
  private restExtractor = inject(RestExtractor)

  rows: HttpImportProxyCookieSummary[] = []

  editing: Partial<HttpImportProxyCookieAdmin> & { id?: number } = this.emptyForm()
  isCreating = false

  ngOnInit () {
    this.reload()
  }

  emptyForm (): Partial<HttpImportProxyCookieAdmin> & { id?: number } {
    return {
      id: undefined,
      label: '',
      proxyUrl: '',
      cookiesBody: '',
      enabled: true,
      sortWeight: 0
    }
  }

  reload () {
    this.service.list()
      .subscribe({
        next: data => (this.rows = data),
        error: err => this.restExtractor.handleError(err)
      })
  }

  startCreate () {
    this.isCreating = true
    this.editing = this.emptyForm()
  }

  cancelEdit () {
    this.isCreating = false
    this.editing = this.emptyForm()
  }

  edit (row: HttpImportProxyCookieSummary) {
    this.isCreating = false
    this.service.get(row.id)
      .subscribe({
        next: full => {
          this.editing = { ...full }
        },
        error: err => this.restExtractor.handleError(err)
      })
  }

  save () {
    const body = {
      label: this.editing.label || null,
      proxyUrl: this.editing.proxyUrl ?? '',
      cookiesBody: this.editing.cookiesBody ?? '',
      enabled: this.editing.enabled !== false,
      sortWeight: Number(this.editing.sortWeight) || 0
    }

    const obs = this.editing.id
      ? this.service.update(this.editing.id, body)
      : this.service.create(body)

    obs.subscribe({
      next: () => {
        this.notifier.success($localize`Saved`)
        this.cancelEdit()
        this.reload()
      },
      error: err => this.restExtractor.handleError(err)
    })
  }

  remove (row: HttpImportProxyCookieSummary) {
    if (!confirm($localize`Delete this proxy/cookie pair?`)) return

    this.service.delete(row.id)
      .subscribe({
        next: () => {
          this.notifier.success($localize`Deleted`)
          this.reload()
        },
        error: err => this.restExtractor.handleError(err)
      })
  }
}
