import { pick } from '@peertube/peertube-core-utils'
import { HttpStatusCode, PluginType, UserCreate, UserCreateResult, UserRight, UserUpdate } from '@peertube/peertube-models'
import { tokensRouter } from '@server/controllers/api/users/token.js'
import { CONFIG } from '@server/initializers/config.js'
import { getResetPasswordUrl } from '@server/lib/client-urls.js'
import { Hooks } from '@server/lib/plugins/hooks.js'
import { OAuthTokenModel } from '@server/models/oauth/oauth-token.js'
import { MUserAccountDefault } from '@server/types/models/index.js'
import express from 'express'
import { auditLoggerFactory, getAuditIdFromRes, UserAuditView } from '../../../helpers/audit-logger.js'
import { logger, loggerTagsFactory } from '../../../helpers/logger.js'
import { comparePassword } from '../../../helpers/peertube-crypto.js'
import { generateRandomString, getFormattedObjects } from '../../../helpers/utils.js'
import { sequelizeTypescript } from '../../../initializers/database.js'
import { Emailer } from '../../../lib/emailer.js'
import { Redis } from '../../../lib/redis.js'
import { buildUser, createUserAccountAndChannelAndPlaylist } from '../../../lib/user.js'
import {
  adminUsersSortValidator,
  apiRateLimiter,
  asyncMiddleware,
  asyncRetryTransactionMiddleware,
  authenticate,
  buildRateLimiter,
  ensureUserHasRight,
  optionalAuthenticate,
  paginationValidator,
  setDefaultPagination,
  setDefaultSort,
  userAutocompleteValidator,
  usersAddValidator,
  usersGetValidator,
  usersListValidator,
  usersRemoveValidator,
  usersUpdateValidator
} from '../../../middlewares/index.js'
import {
  usersAskResetPasswordValidator,
  usersBlockToggleValidator,
  usersResetPasswordValidator
} from '../../../middlewares/validators/index.js'
import { PluginModel } from '../../../models/server/plugin.js'
import { UserModel } from '../../../models/user/user.js'
import { emailVerificationRouter } from './email-verification.js'
import { meRouter } from './me.js'
import { myAbusesRouter } from './my-abuses.js'
import { myBlocklistRouter } from './my-blocklist.js'
import { myVideosHistoryRouter } from './my-history.js'
import { myNotificationsRouter } from './my-notifications.js'
import { mySubscriptionsRouter } from './my-subscriptions.js'
import { myVideoPlaylistsRouter } from './my-video-playlists.js'
import { registrationsRouter } from './registrations.js'
import { twoFactorRouter } from './two-factor.js'
import { userExportsRouter } from './user-exports.js'
import { userImportRouter } from './user-imports.js'
import { retryTransactionWrapper } from '@server/helpers/database-utils.js'
import {
  loadRegistrationIdentityForGhl,
  loadUserIdentityForGhl,
  pushPeerTubeSignupToGhl
} from '@server/lib/ghl-signup-sync.js'
import { QueryTypes } from 'sequelize'

const auditLogger = auditLoggerFactory('users')
const lTags = loggerTagsFactory('api', 'users')

const askResetPasswordRateLimiter = buildRateLimiter({
  windowMs: CONFIG.RATES_LIMIT.ASK_SEND_EMAIL.WINDOW_MS,
  max: CONFIG.RATES_LIMIT.ASK_SEND_EMAIL.MAX
})

const usersRouter = express.Router()

usersRouter.use(apiRateLimiter)

usersRouter.use('/', emailVerificationRouter)
usersRouter.use('/', userExportsRouter)
usersRouter.use('/', userImportRouter)
usersRouter.use('/', registrationsRouter)
usersRouter.use('/', twoFactorRouter)
usersRouter.use('/', tokensRouter)
usersRouter.use('/', myNotificationsRouter)
usersRouter.use('/', mySubscriptionsRouter)
usersRouter.use('/', myBlocklistRouter)
usersRouter.use('/', myVideosHistoryRouter)
usersRouter.use('/', myVideoPlaylistsRouter)
usersRouter.use('/', myAbusesRouter)
usersRouter.use('/', meRouter)

usersRouter.get('/autocomplete', userAutocompleteValidator, asyncMiddleware(autocompleteUsers))

usersRouter.get(
  '/',
  authenticate,
  ensureUserHasRight(UserRight.MANAGE_USERS),
  paginationValidator,
  adminUsersSortValidator,
  setDefaultSort,
  setDefaultPagination,
  usersListValidator,
  asyncMiddleware(listUsers)
)

usersRouter.post(
  '/:id/block',
  authenticate,
  ensureUserHasRight(UserRight.MANAGE_USERS),
  asyncMiddleware(usersBlockToggleValidator),
  asyncMiddleware(blockUser)
)
usersRouter.post(
  '/:id/unblock',
  authenticate,
  ensureUserHasRight(UserRight.MANAGE_USERS),
  asyncMiddleware(usersBlockToggleValidator),
  asyncMiddleware(unblockUser)
)

usersRouter.get('/:id', authenticate, ensureUserHasRight(UserRight.MANAGE_USERS), asyncMiddleware(usersGetValidator), getUser)

usersRouter.post(
  '/',
  authenticate,
  ensureUserHasRight(UserRight.MANAGE_USERS),
  asyncMiddleware(usersAddValidator),
  asyncRetryTransactionMiddleware(createUser)
)

usersRouter.put(
  '/:id',
  authenticate,
  ensureUserHasRight(UserRight.MANAGE_USERS),
  asyncMiddleware(usersUpdateValidator),
  asyncMiddleware(updateUser)
)

usersRouter.delete(
  '/:id',
  authenticate,
  ensureUserHasRight(UserRight.MANAGE_USERS),
  asyncMiddleware(usersRemoveValidator),
  asyncMiddleware(removeUser)
)

usersRouter.post(
  '/ask-reset-password',
  askResetPasswordRateLimiter,
  asyncMiddleware(usersAskResetPasswordValidator),
  asyncMiddleware(askResetUserPassword)
)

usersRouter.post('/onboarding', optionalAuthenticate, asyncMiddleware(saveSignupOnboarding))
usersRouter.post(
  '/:id/reset-password',
  asyncMiddleware(usersResetPasswordValidator),
  asyncMiddleware(resetUserPassword)
)

// ---------------------------------------------------------------------------

export {
  usersRouter
}

// ---------------------------------------------------------------------------

async function createUser (req: express.Request, res: express.Response) {
  const body: UserCreate = req.body

  const userToCreate = buildUser({
    ...pick(body, [ 'username', 'password', 'email', 'role', 'videoQuota', 'videoQuotaDaily', 'adminFlags' ]),

    emailVerified: null
  })

  // NB: due to the validator usersAddValidator, password==='' can only be true if we can send the mail.
  const createPassword = userToCreate.password === ''
  if (createPassword) {
    userToCreate.password = await generateRandomString(20)
  }

  const { user, account, videoChannel } = await createUserAccountAndChannelAndPlaylist({
    userToCreate,
    channelNames: body.channelName && { name: body.channelName, displayName: body.channelName }
  })

  auditLogger.create(getAuditIdFromRes(res), new UserAuditView(user.toFormattedJSON()))
  logger.info('User %s with its channel and account created.', body.username, lTags(user.username))

  if (createPassword) {
    // This will send an email for newly created users, so then can set their first password
    logger.info('Sending to user %s a create password email', body.username, lTags(user.username))

    const verificationString = await Redis.Instance.setCreatePasswordVerificationString(user.id)

    Emailer.Instance.addPasswordCreateEmailJob({
      username: userToCreate.username,
      to: user.email,
      language: user.getLanguage(),
      createPasswordUrl: getResetPasswordUrl(user, verificationString)
    })
  }

  Hooks.runAction('action:api.user.created', { body, user, account, videoChannel, req, res })

  return res.json({
    user: {
      id: user.id,
      account: {
        id: account.id
      }
    } as UserCreateResult
  })
}

async function unblockUser (req: express.Request, res: express.Response) {
  const user = res.locals.user
  const byUser = res.locals.oauth.token.User

  await changeUserBlock(res, user, false)

  logger.info(`Unblocked user ${user.username} by moderator ${byUser.username}.`, lTags(user.username, byUser.username))

  Hooks.runAction('action:api.user.unblocked', { user, req, res })

  return res.status(HttpStatusCode.NO_CONTENT_204).end()
}

async function blockUser (req: express.Request, res: express.Response) {
  const user = res.locals.user
  const byUser = res.locals.oauth.token.User
  const reason = req.body.reason

  await changeUserBlock(res, user, true, reason)

  logger.info(`Blocked user ${user.username} by moderator ${byUser.username}.`, lTags(user.username, byUser.username))

  Hooks.runAction('action:api.user.blocked', { user, req, res })

  return res.status(HttpStatusCode.NO_CONTENT_204).end()
}

function getUser (req: express.Request, res: express.Response) {
  return res.json(res.locals.user.toFormattedJSON({ withAdminFlags: true }))
}

async function autocompleteUsers (req: express.Request, res: express.Response) {
  const resultList = await UserModel.autoComplete(req.query.search as string)

  return res.json(resultList)
}

async function listUsers (req: express.Request, res: express.Response) {
  const resultList = await UserModel.listForAdminApi({
    start: req.query.start,
    count: req.query.count,
    sort: req.query.sort,
    search: req.query.search,
    blocked: req.query.blocked,
    role: req.query.role
  })

  return res.json(getFormattedObjects(resultList.data, resultList.total, { withAdminFlags: true }))
}

async function removeUser (req: express.Request, res: express.Response) {
  const user = res.locals.user
  const byUser = res.locals.oauth.token.User

  auditLogger.delete(getAuditIdFromRes(res), new UserAuditView(user.toFormattedJSON()))

  await retryTransactionWrapper(() => {
    return sequelizeTypescript.transaction(t => {
      // Use a transaction to avoid inconsistencies with hooks (account/channel deletion & federation)
      return user.destroy({ transaction: t })
    })
  })

  logger.info(`Removed user ${user.username} by moderator ${byUser.username}.`, lTags(user.username, byUser.username))

  Hooks.runAction('action:api.user.deleted', { user, req, res })

  return res.status(HttpStatusCode.NO_CONTENT_204).end()
}

async function updateUser (req: express.Request, res: express.Response) {
  const body: UserUpdate = req.body
  const userToUpdate = res.locals.user
  const byUser = res.locals.oauth.token.User
  const oldUserAuditView = new UserAuditView(userToUpdate.toFormattedJSON())
  const roleChanged = body.role !== undefined && body.role !== userToUpdate.role

  const keysToUpdate: (keyof UserUpdate)[] = [
    'password',
    'email',
    'emailVerified',
    'videoQuota',
    'videoQuotaDaily',
    'role',
    'adminFlags',
    'pluginAuth'
  ]

  for (const key of keysToUpdate) {
    if (body[key] !== undefined) userToUpdate.set(key, body[key])
  }

  const user = await userToUpdate.save()

  // Destroy user token to refresh rights
  if (roleChanged || body.password !== undefined) await OAuthTokenModel.deleteUserToken(userToUpdate.id)

  auditLogger.update(getAuditIdFromRes(res), new UserAuditView(user.toFormattedJSON()), oldUserAuditView)

  logger.info(`Updated user ${user.username} by moderator ${byUser.username}.`, lTags(user.username, byUser.username))

  Hooks.runAction('action:api.user.updated', { user, req, res })

  // Don't need to send this update to followers, these attributes are not federated

  return res.status(HttpStatusCode.NO_CONTENT_204).end()
}

async function askResetUserPassword (req: express.Request, res: express.Response) {
  const user = res.locals.user

  const verificationString = await Redis.Instance.setResetPasswordVerificationString(user.id)
  Emailer.Instance.addPasswordResetEmailJob({
    username: user.username,
    to: user.email,
    language: user.getLanguage(),
    resetPasswordUrl: getResetPasswordUrl(user, verificationString)
  })

  logger.info(`User ${user.username} asked password reset.`, lTags(user.username))

  return res.status(HttpStatusCode.NO_CONTENT_204).end()
}

async function resetUserPassword (req: express.Request, res: express.Response) {
  const user = res.locals.user
  user.password = req.body.password

  await user.save()
  await Redis.Instance.removePasswordVerificationString(user.id)

  logger.info(`User ${user.username} reset its password.`, lTags(user.username))

  return res.status(HttpStatusCode.NO_CONTENT_204).end()
}

async function changeUserBlock (res: express.Response, user: MUserAccountDefault, block: boolean, reason?: string) {
  const oldUserAuditView = new UserAuditView(user.toFormattedJSON())

  user.blocked = block
  user.blockedReason = reason || null

  await sequelizeTypescript.transaction(async t => {
    await OAuthTokenModel.deleteUserToken(user.id, t)

    await user.save({ transaction: t })
  })

  Emailer.Instance.addUserBlockJob({ username: user.username, email: user.email, language: user.getLanguage(), blocked: block, reason })

  auditLogger.update(getAuditIdFromRes(res), new UserAuditView(user.toFormattedJSON()), oldUserAuditView)
}

type OnboardingBody = {
  interestIds?: number[]
  persona?: string
  zip?: string
  ageRange?: string
  genderMale?: boolean
  genderFemale?: boolean
  username?: string
  password?: string
  registrationId?: number
  recaptchaToken?: string
}

const REGISTRATION_STATE_PENDING = 1
let onboardingTableReady: Promise<void>
let onboardingRegistrationTableReady: Promise<void>

type RecaptchaConfig = {
  siteKey: string
  secretKey: string
}

function validateOnboardingBody (body: OnboardingBody): { error?: string, data?: Required<Pick<OnboardingBody, 'interestIds' | 'persona' | 'zip' | 'ageRange' | 'genderMale' | 'genderFemale'>> } {
  const interestIds = body.interestIds
  const persona = typeof body.persona === 'string' ? body.persona.trim() : ''
  const zip = typeof body.zip === 'string' ? body.zip.trim() : ''
  const ageRange = typeof body.ageRange === 'string' ? body.ageRange.trim() : ''
  const genderMale = body.genderMale === true
  const genderFemale = body.genderFemale === true

  if (!Array.isArray(interestIds) || interestIds.length === 0 || interestIds.length > 5) {
    return { error: 'Choose between 1 and 5 interests.' }
  }
  if (!interestIds.every(id => typeof id === 'number' && Number.isFinite(id))) {
    return { error: 'Invalid interest ids.' }
  }
  if (!persona) {
    return { error: 'Persona is required.' }
  }
  if (!/^\d{1,5}$/.test(zip)) {
    return { error: 'ZIP code must be 1–5 digits.' }
  }
  if (!ageRange) {
    return { error: 'Age range is required.' }
  }
  if (genderMale && genderFemale) {
    return { error: 'Select only one gender.' }
  }
  if (!genderMale && !genderFemale) {
    return { error: 'Gender selection is required.' }
  }

  return {
    data: { interestIds, persona, zip, ageRange, genderMale, genderFemale }
  }
}

async function ensureOnboardingTables () {
  if (!onboardingTableReady) {
    onboardingTableReady = sequelizeTypescript.query(
      `CREATE TABLE IF NOT EXISTS greyhive_signup_onboarding (
        id SERIAL PRIMARY KEY,
        "userId" INTEGER NOT NULL UNIQUE REFERENCES "user" (id) ON DELETE CASCADE,
        "interestIds" JSONB NOT NULL,
        persona VARCHAR(255) NOT NULL,
        zip VARCHAR(8) NOT NULL,
        "ageRange" VARCHAR(32) NOT NULL,
        "genderMale" BOOLEAN NOT NULL DEFAULT FALSE,
        "genderFemale" BOOLEAN NOT NULL DEFAULT FALSE,
        "savedAt" TIMESTAMP WITH TIME ZONE NOT NULL
      )`,
      { type: QueryTypes.RAW }
    ).then(() => sequelizeTypescript.query(
      'CREATE INDEX IF NOT EXISTS idx_greyhive_signup_onboarding_saved_at ON greyhive_signup_onboarding ("savedAt" DESC)',
      { type: QueryTypes.RAW }
    )).then(() => undefined).catch(err => {
      onboardingTableReady = undefined
      throw err
    })
  }

  if (!onboardingRegistrationTableReady) {
    onboardingRegistrationTableReady = sequelizeTypescript.query(
      `CREATE TABLE IF NOT EXISTS greyhive_signup_onboarding_registration (
        id SERIAL PRIMARY KEY,
        "registrationId" INTEGER NOT NULL UNIQUE REFERENCES "userRegistration" (id) ON DELETE CASCADE,
        "interestIds" JSONB NOT NULL,
        persona VARCHAR(255) NOT NULL,
        zip VARCHAR(8) NOT NULL,
        "ageRange" VARCHAR(32) NOT NULL,
        "genderMale" BOOLEAN NOT NULL DEFAULT FALSE,
        "genderFemale" BOOLEAN NOT NULL DEFAULT FALSE,
        "savedAt" TIMESTAMP WITH TIME ZONE NOT NULL
      )`,
      { type: QueryTypes.RAW }
    ).then(() => sequelizeTypescript.query(
      'CREATE INDEX IF NOT EXISTS idx_greyhive_onboarding_reg_saved_at ON greyhive_signup_onboarding_registration ("savedAt" DESC)',
      { type: QueryTypes.RAW }
    )).then(() => undefined).catch(err => {
      onboardingRegistrationTableReady = undefined
      throw err
    })
  }

  await onboardingTableReady
  await onboardingRegistrationTableReady
}

async function getSignupRecaptchaConfig (): Promise<RecaptchaConfig> {
  const plugin = await PluginModel.findOne({
    attributes: [ 'settings', 'storage' ],
    where: {
      name: 'contact-form',
      type: PluginType.PLUGIN,
      enabled: true,
      uninstalled: false
    }
  })

  const fromStorage = plugin?.storage?.['contact-form-settings']
  const siteKey = String(
    fromStorage?.recaptchaSiteKey ||
    plugin?.settings?.['contact-recaptcha-site-key'] ||
    ''
  ).trim()
  const secretKey = String(
    fromStorage?.recaptchaSecretKey ||
    plugin?.settings?.['contact-recaptcha-secret-key'] ||
    ''
  ).trim()

  return { siteKey, secretKey }
}

async function verifyRecaptchaToken (options: { token: string, secret: string, remoteIp?: string }): Promise<boolean> {
  const params = new URLSearchParams()
  params.set('secret', options.secret)
  params.set('response', options.token)
  if (options.remoteIp) params.set('remoteip', options.remoteIp)

  const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString()
  })

  if (!response.ok) return false

  const data = await response.json().catch(() => ({} as any))
  return data?.success === true
}

async function saveSignupOnboarding (req: express.Request, res: express.Response) {
  const validated = validateOnboardingBody(req.body || {})
  if (validated.error) {
    return res.status(HttpStatusCode.BAD_REQUEST_400).json({ error: validated.error })
  }

  await ensureOnboardingTables()
  const body: OnboardingBody = req.body || {}

  const recaptcha = await getSignupRecaptchaConfig()
  if (recaptcha.siteKey && recaptcha.secretKey) {
    const recaptchaToken = typeof body.recaptchaToken === 'string' ? body.recaptchaToken.trim() : ''
    if (!recaptchaToken) {
      return res.status(HttpStatusCode.BAD_REQUEST_400).json({ error: 'recaptcha_required' })
    }

    const remoteIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').slice(0, 100)
    const ok = await verifyRecaptchaToken({ token: recaptchaToken, secret: recaptcha.secretKey, remoteIp })
    if (!ok) {
      return res.status(HttpStatusCode.BAD_REQUEST_400).json({ error: 'recaptcha_failed' })
    }
  }
  const userAuthed = res.locals.oauth?.token?.User
  const username = typeof body.username === 'string' ? body.username.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const registrationId = body.registrationId != null ? parseInt(String(body.registrationId), 10) : NaN

  let userId: number = userAuthed?.id
  let pendingRegistrationId: number | undefined

  if (!userId) {
    if (!password) {
      return res.status(HttpStatusCode.UNAUTHORIZED_401).json({ error: 'Unauthorized' })
    }

    if (Number.isFinite(registrationId)) {
      const rows = await sequelizeTypescript.query(
        'SELECT id, username, password, state FROM "userRegistration" WHERE id = :id',
        { replacements: { id: registrationId }, type: QueryTypes.SELECT }
      ) as any[]
      const registration = rows[0]

      if (!registration || registration.state !== REGISTRATION_STATE_PENDING) {
        return res.status(HttpStatusCode.FORBIDDEN_403).json({ error: 'Invalid registration.' })
      }
      if (username && registration.username !== username) {
        return res.status(HttpStatusCode.FORBIDDEN_403).json({ error: 'Invalid credentials.' })
      }
      if (!await comparePassword(password, registration.password)) {
        return res.status(HttpStatusCode.FORBIDDEN_403).json({ error: 'Invalid credentials.' })
      }

      pendingRegistrationId = registration.id
    } else if (username) {
      const rows = await sequelizeTypescript.query(
        'SELECT id, password FROM "user" WHERE username = :username',
        { replacements: { username }, type: QueryTypes.SELECT }
      ) as any[]
      const user = rows[0]
      if (!user || !await comparePassword(password, user.password)) {
        return res.status(HttpStatusCode.FORBIDDEN_403).json({ error: 'Invalid credentials.' })
      }
      userId = user.id
    } else {
      return res.status(HttpStatusCode.UNAUTHORIZED_401).json({ error: 'Unauthorized' })
    }
  }

  const { interestIds, persona, zip, ageRange, genderMale, genderFemale } = validated.data
  const savedAt = new Date()

  if (pendingRegistrationId) {
    await sequelizeTypescript.query(
      `INSERT INTO greyhive_signup_onboarding_registration
        ("registrationId", "interestIds", persona, zip, "ageRange", "genderMale", "genderFemale", "savedAt")
      VALUES (:registrationId, :interestIds::jsonb, :persona, :zip, :ageRange, :genderMale, :genderFemale, :savedAt)
      ON CONFLICT ("registrationId") DO UPDATE SET
        "interestIds" = EXCLUDED."interestIds",
        persona = EXCLUDED.persona,
        zip = EXCLUDED.zip,
        "ageRange" = EXCLUDED."ageRange",
        "genderMale" = EXCLUDED."genderMale",
        "genderFemale" = EXCLUDED."genderFemale",
        "savedAt" = EXCLUDED."savedAt"`,
      {
        replacements: {
          registrationId: pendingRegistrationId,
          interestIds: JSON.stringify(interestIds),
          persona,
          zip,
          ageRange,
          genderMale,
          genderFemale,
          savedAt
        },
        type: QueryTypes.RAW
      }
    )
  } else {
    await sequelizeTypescript.query(
      `INSERT INTO greyhive_signup_onboarding
        ("userId", "interestIds", persona, zip, "ageRange", "genderMale", "genderFemale", "savedAt")
      VALUES (:userId, :interestIds::jsonb, :persona, :zip, :ageRange, :genderMale, :genderFemale, :savedAt)
      ON CONFLICT ("userId") DO UPDATE SET
        "interestIds" = EXCLUDED."interestIds",
        persona = EXCLUDED.persona,
        zip = EXCLUDED.zip,
        "ageRange" = EXCLUDED."ageRange",
        "genderMale" = EXCLUDED."genderMale",
        "genderFemale" = EXCLUDED."genderFemale",
        "savedAt" = EXCLUDED."savedAt"`,
      {
        replacements: {
          userId,
          interestIds: JSON.stringify(interestIds),
          persona,
          zip,
          ageRange,
          genderMale,
          genderFemale,
          savedAt
        },
        type: QueryTypes.RAW
      }
    )
  }

  const onboardingSnapshot = { interestIds, persona, zip, ageRange, genderMale, genderFemale }

  void (async () => {
    try {
      if (pendingRegistrationId != null) {
        const row = await loadRegistrationIdentityForGhl(pendingRegistrationId)
        if (!row?.email || !row.username) return

        const channel = (row.channelHandle || row.channelDisplayName)
          ? {
            name: String(row.channelHandle || row.username),
            displayName: String(row.channelDisplayName || row.channelHandle || row.username)
          }
          : null

        await pushPeerTubeSignupToGhl({
          email: row.email,
          username: row.username,
          displayName: row.displayName || null,
          registrationReason: row.registrationReason || null,
          channel,
          onboarding: onboardingSnapshot,
          event: 'onboarding_complete'
        })

        return
      }

      const row = await loadUserIdentityForGhl(userId)
      if (!row?.email || !row.username) return

      await pushPeerTubeSignupToGhl({
        email: row.email,
        username: row.username,
        displayName: row.displayName || null,
        registrationReason: null,
        channel: null,
        onboarding: onboardingSnapshot,
        event: 'onboarding_complete'
      })
    } catch (err) {
      logger.warn('GoHighLevel onboarding sync failed (ignored).', { err })
    }
  })()

  return res.status(HttpStatusCode.NO_CONTENT_204).end()
}
