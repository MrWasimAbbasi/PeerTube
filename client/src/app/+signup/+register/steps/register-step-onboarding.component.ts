import { NgClass } from '@angular/common'
import { HttpClient } from '@angular/common/http'
import {
  AfterViewInit,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  inject,
  input,
  output,
  viewChild
} from '@angular/core'
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms'
import { ServerService } from '@app/core/server/server.service'
import { AlertComponent } from '@app/shared/shared-main/common/alert.component'
import { VideoConstant } from '@peertube/peertube-models'
import { environment } from '../../../../environments/environment'
import { firstValueFrom } from 'rxjs'

/** jQuery + Select2 are provided globally via CDN (see index.html). */
function getJQuery (): any {
  const w = window as any
  return w.jQuery || w.$
}

const PERSONAS = [
  'Civilian',
  'Sworn law enforcement',
  'Military',
  'Industry professional',
  'Competition shooter',
  'New gun owner',
  'Training professional'
] as const

const AGE_RANGES = [ '18-24', '25-34', '35-44', '45-54', '55-64', '65+' ] as const

@Component({
  selector: 'my-register-step-onboarding',
  templateUrl: './register-step-onboarding.component.html',
  styleUrls: [ './register-step-onboarding.component.scss', './step.component.scss' ],
  imports: [ ReactiveFormsModule, NgClass, AlertComponent ]
})
export class RegisterStepOnboardingComponent implements OnInit, AfterViewInit, OnDestroy {
  private server = inject(ServerService)
  private http = inject(HttpClient)
  private fb = inject(FormBuilder)
  private zone = inject(NgZone)
  private host = inject(ElementRef<HTMLElement>)

  readonly interestSelect = viewChild<ElementRef<HTMLSelectElement>>('interestSelect')

  readonly complete = output<void>()
  readonly skip = output<void>()

  /**
   * When set, POST includes username/password (and optional registrationId) so the plugin
   * can save onboarding before OAuth login exists (email verification or approval signup).
   */
  readonly postAuth = input<{ username: string, password: string, registrationId?: number } | null>(null)

  categories: VideoConstant<number>[] = []

  readonly personas = [ ...PERSONAS ]
  readonly ageRanges = [ ...AGE_RANGES ]

  readonly form = this.fb.nonNullable.group({
    persona: [ '', Validators.required ],
    zip: [ '', [ Validators.required, Validators.maxLength(5), Validators.pattern(/^\d{1,5}$/) ] ],
    ageRange: [ '', Validators.required ],
    genderMale: [ false ],
    genderFemale: [ false ]
  })

  selectedInterestIds: number[] = []

  submitting = false
  submitError: string

  readonly maxInterests = 5

  private select2Bound = false

  /** Must match `package.json` "name" of the server plugin. */
  private static readonly GREYHIVE_SIGNUP_PLUGIN_NPM = 'peertube-plugin-greyhive-signup'

  /**
   * Prefer `/plugins/:name/:version/router/...` (see PeerTube `plugins.ts` + `getBaseRouterRoute`).
   * If the plugin failed to register, it may be missing from HTML config — fall back to unversioned URL.
   */
  private resolveOnboardingPostUrl (): string {
    const registered = this.server.getHTMLConfig()?.plugin?.registered
    const plugin = registered?.find(p =>
      p.npmName === RegisterStepOnboardingComponent.GREYHIVE_SIGNUP_PLUGIN_NPM ||
      p.name === 'greyhive-signup'
    )
    if (plugin?.name && plugin?.version) {
      return `${environment.apiUrl}/plugins/${plugin.name}/${plugin.version}/router/onboarding`
    }

    return `${environment.apiUrl}/plugins/greyhive-signup/router/onboarding`
  }

  ngOnInit () {
    this.server.getVideoCategories()
      .subscribe(cats => {
        this.categories = cats
        setTimeout(() => this.initOrRefreshSelect2(), 0)
      })
  }

  ngAfterViewInit () {
    setTimeout(() => this.initOrRefreshSelect2(), 0)
  }

  ngOnDestroy () {
    this.destroySelect2()
  }

  private destroySelect2 () {
    const el = this.interestSelect()?.nativeElement
    if (!el) return

    const $ = getJQuery()
    if (!$?.fn?.select2) return

    const $el = $(el)
    if ($el.data('select2')) {
      $el.off('change.greyhiveInterests')
      $el.select2('destroy')
    }
    this.select2Bound = false
  }

  private initOrRefreshSelect2 () {
    const el = this.interestSelect()?.nativeElement
    if (!el || this.categories.length === 0) return

    this.destroySelect2()

    const $ = getJQuery()
    if (!$?.fn?.select2) return

    const $el = $(el)
    const $host = $(this.host.nativeElement)
    $el.select2({
      width: '100%',
      placeholder: $localize`Choose up to 5 interests`,
      maximumSelectionLength: this.maxInterests,
      closeOnSelect: false,
      allowClear: true,
      /** Keep dropdown under host so :host ::ng-deep Select2 styles apply (default body = white). */
      dropdownParent: $host
    })

    $el.on('change.greyhiveInterests', () => {
      const raw = $el.val()
      const ids = (Array.isArray(raw) ? raw : raw ? [ raw ] : [])
        .map(v => parseInt(String(v), 10))
        .filter(n => Number.isFinite(n))
      this.zone.run(() => {
        this.selectedInterestIds = ids.slice(0, this.maxInterests)
      })
    })

    if (this.selectedInterestIds.length > 0) {
      $el.val(this.selectedInterestIds.map(String) as unknown as string).trigger('change')
    }

    this.select2Bound = true
  }

  onSkip () {
    this.skip.emit()
  }

  async onSubmit () {
    this.submitError = undefined

    if (this.selectedInterestIds.length === 0 || this.selectedInterestIds.length > this.maxInterests) {
      this.submitError = $localize`Please choose between 1 and 5 interests.`
      return
    }

    this.form.markAllAsTouched()
    if (this.form.invalid) {
      this.submitError = $localize`Please complete all fields.`
      return
    }

    const { persona, zip, ageRange, genderMale, genderFemale } = this.form.getRawValue()
    if (!genderMale && !genderFemale) {
      this.submitError = $localize`Please select Male and/or Female.`
      return
    }

    const onboardingUrl = this.resolveOnboardingPostUrl()

    this.submitting = true
    try {
      const pa = this.postAuth()
      const payload: Record<string, unknown> = {
        interestIds: this.selectedInterestIds,
        persona,
        zip,
        ageRange,
        genderMale,
        genderFemale
      }
      if (pa) {
        payload.username = pa.username
        payload.password = pa.password
        if (pa.registrationId != null) payload.registrationId = pa.registrationId
      }

      await firstValueFrom(this.http.post(onboardingUrl, payload))
      this.complete.emit()
    } catch (err: any) {
      const body = err?.error
      this.submitError =
        (typeof body?.error === 'string' ? body.error : undefined) ||
        (typeof body?.detail === 'string' ? body.detail : undefined) ||
        err?.message ||
        $localize`Could not save your answers.`
    } finally {
      this.submitting = false
    }
  }
}
