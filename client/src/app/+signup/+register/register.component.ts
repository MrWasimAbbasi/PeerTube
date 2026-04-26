import { CdkStep } from '@angular/cdk/stepper'
import { Component, OnInit, inject, viewChild } from '@angular/core'
import { FormGroup } from '@angular/forms'
import { ActivatedRoute, Router, RouterLink } from '@angular/router'
import { AuthService } from '@app/core'
import { HooksService } from '@app/core/plugins/hooks.service'
import { AlertComponent } from '@app/shared/shared-main/common/alert.component'
import { PeerTubeProblemDocument, ServerConfig } from '@peertube/peertube-models'
import { LoaderComponent } from '../../shared/shared-main/common/loader.component'
import { SignupSuccessBeforeEmailComponent } from '../shared/signup-success-before-email.component'
import { SignupService } from '../shared/signup.service'
import { RegisterStepperComponent } from './register-stepper.component'
import { RegisterStepOnboardingComponent } from './steps/register-step-onboarding.component'
import { RegisterStepTermsComponent } from './steps/register-step-terms.component'
import { RegisterStepUserComponent } from './steps/register-step-user.component'

@Component({
  selector: 'my-register',
  templateUrl: './register.component.html',
  styleUrls: [ './register.component.scss' ],
  imports: [
    RegisterStepperComponent,
    CdkStep,
    RegisterStepTermsComponent,
    RegisterStepUserComponent,
    RegisterStepOnboardingComponent,
    LoaderComponent,
    SignupSuccessBeforeEmailComponent,
    AlertComponent,
    RouterLink
  ]
})
export class RegisterComponent implements OnInit {
  private route = inject(ActivatedRoute)
  private router = inject(Router)
  private authService = inject(AuthService)
  private signupService = inject(SignupService)
  private hooks = inject(HooksService)

  readonly stepper = viewChild<RegisterStepperComponent>('stepper')

  /** Instance custom page; same path on local, staging, and production. */
  readonly greyhivePoliciesUrl = '/pages/policies'

  signupError: string
  signupSuccess = false
  signupPending = false

  /** After successful registration, first step is locked so users cannot resubmit. */
  signupAccountCreated = false

  videoUploadDisabled: boolean
  videoQuota: number

  formStepTerms: FormGroup
  formStepUser: FormGroup

  signupDisabled = false

  private serverConfig: ServerConfig

  get requiresEmailVerification () {
    return this.serverConfig.signup.requiresEmailVerification
  }

  get requiresApproval () {
    return this.serverConfig.signup.requiresApproval
  }

  get minimumAge () {
    return this.serverConfig.signup.minimumAge
  }

  get instanceName () {
    return this.serverConfig.instance.name
  }

  ngOnInit () {
    this.serverConfig = this.route.snapshot.data.serverConfig

    if (this.serverConfig.signup.allowed === false || this.serverConfig.signup.allowedForCurrentIP === false) {
      this.signupDisabled = true
      return
    }

    this.videoQuota = this.serverConfig.user.videoQuota
    this.videoUploadDisabled = this.videoQuota === 0

    this.hooks.runAction('action:signup.register.init', 'signup')
  }

  getUsername () {
    if (!this.formStepUser) return undefined

    return this.formStepUser.value['username']
  }

  onTermsFormBuilt (form: FormGroup) {
    this.formStepTerms = form
  }

  onUserFormBuilt (form: FormGroup) {
    this.formStepUser = form
  }

  onOnboardingFinished () {
    this.router.navigate([ '/' ])
  }

  async submitSignupStep () {
    this.signupError = undefined

    if (!this.formStepTerms?.valid || !this.formStepUser?.valid) return

    this.signupPending = true

    const termsForm = this.formStepTerms.value
    const userForm = this.formStepUser.value

    const body = await this.hooks.wrapObject(
      {
        username: userForm.username,
        password: userForm.password,
        email: userForm.email,
        displayName: userForm.displayName,

        registrationReason: termsForm.registrationReason,

        channel: undefined
      },
      'signup',
      'filter:api.signup.registration.create.params'
    )

    const obs = this.requiresApproval
      ? this.signupService.requestSignup(body)
      : this.signupService.directSignup(body)

    obs.subscribe({
      next: () => {
        this.signupAccountCreated = true

        if (this.requiresEmailVerification || this.requiresApproval) {
          this.signupPending = false
          this.signupSuccess = true
          const s = this.stepper()
          if (s) s.selectedIndex = 1
          return
        }

        this.authService.login({ username: body.username, password: body.password })
          .subscribe({
            next: () => {
              this.signupPending = false
              const s = this.stepper()
              if (s) s.selectedIndex = 1
            },

            error: err => {
              this.signupPending = false
              this.signupAccountCreated = false
              this.signupError = err.message
            }
          })
      },

      error: err => {
        this.signupPending = false
        this.signupAccountCreated = false
        this.signupError = (err.body as PeerTubeProblemDocument)?.detail || err.message
      }
    })
  }
}
