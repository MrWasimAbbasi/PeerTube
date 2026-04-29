import { logger } from '@server/helpers/logger.js'
import { sequelizeTypescript } from '@server/initializers/database.js'
import { PluginModel } from '@server/models/server/plugin.js'
import { PluginType } from '@peertube/peertube-models'
import { QueryTypes } from 'sequelize'

type GhlSignupFieldKeys = {
  /** Legacy: one TEXT field containing full JSON payload */
  signupPayloadFieldKey: string
  peertubeEvent: string
  username: string
  displayName: string
  registrationReason: string
  channelHandle: string
  channelDisplayName: string
  onboardingPersona: string
  onboardingZip: string
  onboardingAgeRange: string
  onboardingInterestIds: string
  onboardingGender: string
}

type GhlPluginSettings = {
  enabled: boolean
  locationId: string
  accessToken: string
  apiVersion: string
  signupFieldKeys: GhlSignupFieldKeys
}

function normalizeBool (value: unknown, fallback = false): boolean {
  if (value == null || value === '') return fallback
  if (typeof value === 'boolean') return value
  const v = String(value).trim().toLowerCase()
  if (v === 'true' || v === '1' || v === 'yes' || v === 'on') return true
  if (v === 'false' || v === '0' || v === 'no' || v === 'off') return false
  return fallback
}

async function loadGhlPluginSettings (): Promise<GhlPluginSettings | null> {
  const plugin = await PluginModel.findOne({
    attributes: [ 'settings' ],
    where: {
      name: 'left-menu-hide-about',
      type: PluginType.PLUGIN,
      enabled: true,
      uninstalled: false
    }
  })

  const s = plugin?.settings as Record<string, unknown> | undefined
  if (!s) return null

  const enabled = normalizeBool(s.ghlContactEnabled, false)
  if (!enabled) return null

  const locationId = String(s.ghlLocationId || '').trim()
  const accessToken = String(s.ghlAccessToken || '').trim()
  const apiVersion = String(s.ghlApiVersion || '2021-07-28').trim() || '2021-07-28'

  const signupFieldKeys: GhlSignupFieldKeys = {
    signupPayloadFieldKey: String(s.ghlSignupPayloadFieldKey || '').trim(),
    peertubeEvent: String(s.ghlSignupFieldKeyPeertubeEvent || '').trim(),
    username: String(s.ghlSignupFieldKeyUsername || '').trim(),
    displayName: String(s.ghlSignupFieldKeyDisplayName || '').trim(),
    registrationReason: String(s.ghlSignupFieldKeyRegistrationReason || '').trim(),
    channelHandle: String(s.ghlSignupFieldKeyChannelHandle || '').trim(),
    channelDisplayName: String(s.ghlSignupFieldKeyChannelDisplayName || '').trim(),
    onboardingPersona: String(s.ghlSignupFieldKeyOnboardingPersona || '').trim(),
    onboardingZip: String(s.ghlSignupFieldKeyOnboardingZip || '').trim(),
    onboardingAgeRange: String(s.ghlSignupFieldKeyOnboardingAgeRange || '').trim(),
    onboardingInterestIds: String(s.ghlSignupFieldKeyOnboardingInterestIds || '').trim(),
    onboardingGender: String(s.ghlSignupFieldKeyOnboardingGender || '').trim()
  }

  if (!locationId || !accessToken) return null

  return { enabled, locationId, accessToken, apiVersion, signupFieldKeys }
}

async function upsertGhlContact (cfg: GhlPluginSettings, payload: Record<string, unknown>) {
  const res = await fetch('https://services.leadconnectorhq.com/contacts/upsert', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.accessToken}`,
      Version: cfg.apiVersion,
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  })

  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, status: res.status, data }
}

const GHL_CUSTOM_FIELD_MAX_LEN = 50000

export type PeerTubeSignupGhlPayload = {
  email: string
  username: string
  displayName?: string | null
  registrationReason?: string | null
  channel?: { name: string, displayName: string } | null
  onboarding?: {
    interestIds: number[]
    persona: string
    zip: string
    ageRange: string
    genderMale: boolean
    genderFemale: boolean
  } | null
  event: 'direct_register' | 'onboarding_complete'
}

function appendGhlCustomField (
  customFields: { key: string, field_value: string }[],
  fieldKey: string,
  value: unknown
) {
  const key = String(fieldKey || '').trim()
  if (!key) return

  let str: string
  if (value == null) str = ''
  else if (typeof value === 'string') str = value
  else if (typeof value === 'boolean' || typeof value === 'number') str = String(value)
  else str = JSON.stringify(value)

  str = str.trim()
  if (str === '') return

  customFields.push({
    key,
    field_value: str.slice(0, GHL_CUSTOM_FIELD_MAX_LEN)
  })
}

function onboardingGenderLabel (onboarding: PeerTubeSignupGhlPayload['onboarding']): string {
  if (!onboarding) return ''
  const m = !!onboarding.genderMale
  const f = !!onboarding.genderFemale
  if (m && f) return 'male,female'
  if (m) return 'male'
  if (f) return 'female'
  return ''
}

function splitDisplayName (displayName: string): { firstName: string, lastName: string } {
  const t = String(displayName || '').trim()
  if (!t) return { firstName: 'PeerTube', lastName: 'User' }

  const parts = t.split(/\s+/).filter(Boolean)
  if (parts.length === 1) return { firstName: parts[0], lastName: '-' }

  return { firstName: parts[0], lastName: parts.slice(1).join(' ') }
}

export async function loadUserIdentityForGhl (userId: number) {
  const rows = await sequelizeTypescript.query(
    `SELECT u.email, u.username, a.name AS "displayName"
     FROM "user" u
     LEFT JOIN "account" a ON a."userId" = u.id
     WHERE u.id = :userId
     LIMIT 1`,
    { replacements: { userId }, type: QueryTypes.SELECT }
  ) as { email?: string, username?: string, displayName?: string | null }[]

  return rows[0] || null
}

export async function loadRegistrationIdentityForGhl (registrationId: number) {
  const rows = await sequelizeTypescript.query(
    `SELECT email, username, "accountDisplayName" AS "displayName", "registrationReason",
            "channelHandle", "channelDisplayName"
     FROM "userRegistration"
     WHERE id = :registrationId
     LIMIT 1`,
    { replacements: { registrationId }, type: QueryTypes.SELECT }
  ) as {
    email?: string
    username?: string
    displayName?: string | null
    registrationReason?: string | null
    channelHandle?: string | null
    channelDisplayName?: string | null
  }[]

  return rows[0] || null
}

/**
 * Upserts a GoHighLevel contact using the same private integration as
 * `peertube-plugin-left-menu-hide-about` (plugin name `left-menu-hide-about`).
 *
 * Optional custom fields (plugin `left-menu-hide-about` settings):
 * - Legacy: `ghlSignupPayloadFieldKey` — one TEXT field; value is JSON of the full payload.
 * - Per-field: `ghlSignupFieldKeyPeertubeEvent`, `ghlSignupFieldKeyUsername`, … (see plugin
 *   registerSetting labels). Each value is the GHL contact custom fieldKey to fill for that
 *   piece of signup/onboarding data.
 */
export async function pushPeerTubeSignupToGhl (options: PeerTubeSignupGhlPayload): Promise<void> {
  try {
    const cfg = await loadGhlPluginSettings()
    if (!cfg) return

    const email = String(options.email || '').trim()
    if (!email) return

    const display = String(options.displayName || options.username || '').trim()
    const { firstName, lastName } = splitDisplayName(display)

    const fk = cfg.signupFieldKeys
    const payloadJson: Record<string, unknown> = {
      peertubeEvent: options.event,
      username: options.username,
      displayName: options.displayName ?? null,
      registrationReason: options.registrationReason ?? null,
      channel: options.channel ?? null,
      onboarding: options.onboarding ?? null
    }

    const customFields: { key: string, field_value: string }[] = []

    if (fk.signupPayloadFieldKey) {
      customFields.push({
        key: fk.signupPayloadFieldKey,
        field_value: JSON.stringify(payloadJson).slice(0, GHL_CUSTOM_FIELD_MAX_LEN)
      })
    }

    appendGhlCustomField(customFields, fk.peertubeEvent, options.event)
    appendGhlCustomField(customFields, fk.username, options.username)
    appendGhlCustomField(customFields, fk.displayName, options.displayName ?? '')
    appendGhlCustomField(customFields, fk.registrationReason, options.registrationReason ?? '')

    const ch = options.channel
    appendGhlCustomField(customFields, fk.channelHandle, ch?.name ?? '')
    appendGhlCustomField(customFields, fk.channelDisplayName, ch?.displayName ?? '')

    const ob = options.onboarding
    if (ob) {
      appendGhlCustomField(customFields, fk.onboardingPersona, ob.persona)
      appendGhlCustomField(customFields, fk.onboardingZip, ob.zip)
      appendGhlCustomField(customFields, fk.onboardingAgeRange, ob.ageRange)
      appendGhlCustomField(customFields, fk.onboardingInterestIds, JSON.stringify(ob.interestIds ?? []))
      appendGhlCustomField(customFields, fk.onboardingGender, onboardingGenderLabel(ob))
    }

    const body: Record<string, unknown> = {
      locationId: cfg.locationId,
      email,
      firstName,
      lastName,
      source: 'PeerTube Signup',
      tags: [ 'PeerTube', options.event === 'direct_register' ? 'Signup' : 'Signup-Onboarding' ]
    }

    if (customFields.length) body.customFields = customFields

    const r = await upsertGhlContact(cfg, body)
    if (!r.ok) {
      logger.warn('GoHighLevel signup sync failed.', { status: r.status, response: r.data })
    }
  } catch (err) {
    logger.warn('GoHighLevel signup sync error.', { err })
  }
}
