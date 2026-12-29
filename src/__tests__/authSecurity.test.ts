import { describe, expect, it, beforeEach } from 'vitest'
import {
  activeUnlockMethods,
  disableTotp,
  enableTotp,
  getTotpProvider,
  getTotpProviderLabel,
  isPasswordUnlockEnabled,
  isTotpActive,
  setPasswordUnlockEnabled,
  setPattern,
  setPin,
  setTotpProvider,
  shouldRequireUnlockOnLaunch,
  verifyTotpOrBackup,
} from '../lib/applock'
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  generateTotpCode,
  generateTotpSecret,
  verifyTotpCode,
} from '../lib/totp'
import { generateQrMatrix, generateQrSvgDataUrl } from '../lib/qrSvg'
import {
  SUPPORT_SENDER_EMAIL,
  consumeVerificationToken,
  normalizeIranPhone,
  maskDestination,
  checkDeliveryStatus,
  resetSupabasePasswordAsAdmin,
} from '../server/otpService'

function installStorage() {
  const store = new Map<string, string>()
  const sessionStore = new Map<string, string>()
  const localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size
    },
  }
  const sessionStorage = {
    getItem: (k: string) => sessionStore.get(k) ?? null,
    setItem: (k: string, v: string) => void sessionStore.set(k, v),
    removeItem: (k: string) => void sessionStore.delete(k),
    clear: () => sessionStore.clear(),
  }
  Object.assign(globalThis, { localStorage, sessionStorage })
}

describe('multi-factor authentication, TOTP, QR, and unlock visibility', () => {
  beforeEach(() => {
    installStorage()
  })

  it('encodes and decodes Base32 accurately and verifies RFC 6238 TOTP codes with replay protection', async () => {
    const sample = new Uint8Array([0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x30])
    const encoded = base32Encode(sample)
    expect(base32Decode(encoded)).toEqual(sample)

    const secret = generateTotpSecret(20)
    const now = 1_700_000_000_000
    const code = await generateTotpCode(secret, now)
    expect(code).toMatch(/^\d{6}$/)

    const ok1 = await verifyTotpCode({ secret, code, timestampMs: now })
    expect(ok1.ok).toBe(true)

    // Replay within the same 30s step must be rejected
    const replay = await verifyTotpCode({ secret, code, timestampMs: now, lastUsedStep: ok1.step })
    expect(replay.ok).toBe(false)

    // Wrong code must fail
    const bad = await verifyTotpCode({ secret, code: '000000' === code ? '111111' : '000000', timestampMs: now })
    expect(bad.ok).toBe(false)
  })

  it('builds a valid otpauth URI and generates offline SVG QR code without network calls', () => {
    const secret = generateTotpSecret(20)
    const uri = buildOtpAuthUri({ secret, accountName: 'user@example.com', issuer: 'HesabYar' })
    expect(uri.startsWith('otpauth://totp/HesabYar:user%40example.com?')).toBe(true)
    expect(uri).toContain(`secret=${secret}`)

    const matrix = generateQrMatrix(uri)
    expect(matrix.length).toBeGreaterThanOrEqual(21)
    expect(matrix.length).toBe(matrix[0]!.length)

    const dataUrl = generateQrSvgDataUrl(uri)
    expect(dataUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
  })

  it('enables TOTP with single-use backup codes and enforces dynamic login method visibility', async () => {
    expect(isPasswordUnlockEnabled()).toBe(true)
    expect(activeUnlockMethods(undefined, { biometricSupported: false })).toEqual(['password'])
    expect(shouldRequireUnlockOnLaunch(true)).toBe(true)

    // Turn off password unlock with no other method -> app launches straight in
    setPasswordUnlockEnabled(false)
    expect(isPasswordUnlockEnabled()).toBe(false)
    expect(activeUnlockMethods(undefined, { biometricSupported: false })).toEqual([])
    expect(shouldRequireUnlockOnLaunch(true)).toBe(false)

    // Add PIN -> ONLY pin appears (pattern & password stay hidden)
    await setPin('2468')
    expect(activeUnlockMethods(undefined, { biometricSupported: false })).toEqual(['pin'])
    expect(shouldRequireUnlockOnLaunch(true)).toBe(true)

    // Add Pattern -> pin + pattern appear (password still hidden)
    await setPattern('0-1-2-5')
    expect(activeUnlockMethods(undefined, { biometricSupported: false })).toEqual(['pin', 'pattern'])

    // Enable Microsoft Authenticator -> backup codes work strictly once; NEVER shown as a login tab
    const secret = generateTotpSecret(20)
    const backupCodes = await enableTotp(secret, 'user@example.com', 'microsoft')
    expect(isTotpActive()).toBe(true)
    expect(getTotpProvider()).toBe('microsoft')
    expect(getTotpProviderLabel(getTotpProvider())).toBe('Microsoft Authenticator')
    expect(backupCodes).toHaveLength(8)
    expect(activeUnlockMethods(undefined, { biometricSupported: false })).toEqual(['pin', 'pattern'])

    // Switching provider label to Google Authenticator preserves active TOTP recovery
    setTotpProvider('google')
    expect(getTotpProvider()).toBe('google')
    expect(getTotpProviderLabel(getTotpProvider())).toBe('Google Authenticator')

    const firstUse = await verifyTotpOrBackup(backupCodes[0]!)
    expect(firstUse).toEqual({ ok: true, usedBackup: true })
    const secondUse = await verifyTotpOrBackup(backupCodes[0]!)
    expect(secondUse.ok).toBe(false)

    disableTotp()
    expect(isTotpActive()).toBe(false)
  })

  it('normalizes Iranian mobile numbers, exposes sma12125@gmail.com as support sender, and rejects forged tokens', () => {
    expect(SUPPORT_SENDER_EMAIL).toBe('sma12125@gmail.com')
    expect(normalizeIranPhone('۰۹۱۲۳۴۵۶۷۸۹')).toBe('09123456789')
    expect(normalizeIranPhone('+989123456789')).toBe('09123456789')
    expect(normalizeIranPhone('12345')).toBeNull()
    expect(maskDestination('sms', '09123456789')).toBe('0912***6789')
    expect(maskDestination('email', 'user@example.com')).toBe('us***@example.com')

    const status = checkDeliveryStatus()
    expect(status.supportEmail).toBe('sma12125@gmail.com')

    expect(consumeVerificationToken('invalid.token', 'reset')).toBeNull()
  })

  it('handles Gmail App Password whitespace safely, hides secrets from status, and guards cloud reset when unconfigured', async () => {
    const prevPass = process.env.SMTP_PASS
    const prevService = process.env.SUPABASE_SERVICE_ROLE_KEY
    try {
      process.env.SMTP_PASS = '   '
      expect(checkDeliveryStatus().emailConfigured).toBe(false)

      process.env.SMTP_PASS = 'abcd efgh ijkl mnop'
      const ready = checkDeliveryStatus()
      expect(ready.emailConfigured).toBe(true)
      expect(ready.supportEmail).toBe('sma12125@gmail.com')
      expect('smtpPass' in ready).toBe(false)
      expect(JSON.stringify(ready)).not.toContain('abcd')

      delete process.env.SUPABASE_SERVICE_ROLE_KEY
      expect(checkDeliveryStatus().cloudAdminConfigured).toBe(false)
      const resetRes = await resetSupabasePasswordAsAdmin('user@example.com', 'email', 'newpass123')
      expect(resetRes.ok).toBe(false)
      if (!resetRes.ok) expect(resetRes.status).toBe(503)
    } finally {
      if (prevPass === undefined) delete process.env.SMTP_PASS
      else process.env.SMTP_PASS = prevPass
      if (prevService === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY
      else process.env.SUPABASE_SERVICE_ROLE_KEY = prevService
    }
  })
})
