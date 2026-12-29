/**
 * Pure TypeScript RFC 6238 TOTP (Google Authenticator / Authy / Microsoft Authenticator)
 * using Web Crypto API (HMAC-SHA1) — works identically offline in browser, PWA, APK, and Node.js.
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function generateTotpSecret(byteLength = 20): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength))
  return base32Encode(bytes)
}

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0
  let value = 0
  let output = ''
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i]!
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]!
      bits -= 5
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31]!
  }
  return output
}

export function base32Decode(input: string): Uint8Array<ArrayBuffer> {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]!)
    if (idx === -1) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  const buf = new ArrayBuffer(out.length)
  const arr = new Uint8Array(buf)
  arr.set(out)
  return arr
}

export function formatSecretForDisplay(secret: string): string {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '')
  return clean.replace(/(.{4})/g, '$1 ').trim()
}

export function normalizeDigits(raw: string): string {
  return raw
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\D/g, '')
}

export function buildOtpAuthUri(options: {
  secret: string
  accountName: string
  issuer?: string
}): string {
  const issuer = options.issuer ?? 'HesabYar'
  const account = options.accountName.trim() || 'user@hesabyar'
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`
  const params = new URLSearchParams({
    secret: options.secret.toUpperCase().replace(/[^A-Z2-7]/g, ''),
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  })
  return `otpauth://totp/${label}?${params.toString()}`
}

async function hotp(secretBytes: Uint8Array<ArrayBuffer>, counter: number): Promise<string> {
  const counterBuf = new ArrayBuffer(8)
  const view = new DataView(counterBuf)
  const high = Math.floor(counter / 0x100000000)
  const low = counter >>> 0
  view.setUint32(0, high, false)
  view.setUint32(4, low, false)

  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  )
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBuf))
  const offset = sig[sig.length - 1]! & 0x0f
  const binary =
    ((sig[offset]! & 0x7f) << 24) |
    ((sig[offset + 1]! & 0xff) << 16) |
    ((sig[offset + 2]! & 0xff) << 8) |
    (sig[offset + 3]! & 0xff)
  return String(binary % 1_000_000).padStart(6, '0')
}

export async function generateTotpCode(secret: string, timestampMs = Date.now(), periodSec = 30): Promise<string> {
  const secretBytes = base32Decode(secret)
  const counter = Math.floor(timestampMs / 1000 / periodSec)
  return hotp(secretBytes, counter)
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export async function verifyTotpCode(options: {
  secret: string
  code: string
  timestampMs?: number
  windowSteps?: number
  lastUsedStep?: number
}): Promise<{ ok: boolean; step?: number }> {
  const cleanCode = normalizeDigits(options.code)
  if (cleanCode.length !== 6) return { ok: false }
  const secretBytes = base32Decode(options.secret)
  if (secretBytes.byteLength < 10) return { ok: false }

  const periodSec = 30
  const baseStep = Math.floor((options.timestampMs ?? Date.now()) / 1000 / periodSec)
  const windowSteps = options.windowSteps ?? 1

  for (let delta = -windowSteps; delta <= windowSteps; delta += 1) {
    const step = baseStep + delta
    if (step < 0) continue
    const expected = await hotp(secretBytes, step)
    if (timingSafeEqualStr(cleanCode, expected)) {
      if (options.lastUsedStep !== undefined && step <= options.lastUsedStep) {
        return { ok: false }
      }
      return { ok: true, step }
    }
  }
  return { ok: false }
}

export function generateBackupCodes(count = 8): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const out: string[] = []
  for (let i = 0; i < count; i += 1) {
    const bytes = crypto.getRandomValues(new Uint8Array(8))
    const raw = [...bytes].map((b) => alphabet[b % alphabet.length]).join('')
    out.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`)
  }
  return out
}

export async function hashBackupCode(code: string, salt: string): Promise<string> {
  const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, '')
  const data = new TextEncoder().encode(`${salt}:${normalized}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function getTotpSecondsRemaining(timestampMs = Date.now(), periodSec = 30): number {
  const elapsed = Math.floor(timestampMs / 1000) % periodSec
  return periodSec - elapsed
}
