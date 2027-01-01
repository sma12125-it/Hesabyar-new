import crypto from 'node:crypto'
import tls from 'node:tls'

export type OtpChannel = 'email' | 'sms'
export type OtpPurpose = 'signup' | 'login' | 'reset' | 'verify_contact'

export const SUPPORT_SENDER_EMAIL = 'sma12125@gmail.com'
const OTP_TTL_MS = 5 * 60 * 1000 // 5 minutes
const RESEND_COOLDOWN_MS = 60 * 1000 // 60 seconds
const MAX_VERIFY_ATTEMPTS = 5
const TOKEN_TTL_MS = 10 * 60 * 1000 // 10 minutes
const RATE_WINDOW_MS = 10 * 60 * 1000 // 10 minutes
const MAX_SENDS_PER_IP_WINDOW = 10

// Server-side secret with ephemeral CSPRNG fallback (never hardcoded, never in client)
const OTP_HMAC_SECRET =
  process.env.OTP_HMAC_SECRET?.trim() || crypto.randomBytes(32).toString('hex')

interface OtpRecord {
  salt: string
  codeHash: string
  channel: OtpChannel
  purpose: OtpPurpose
  destination: string
  expiresAt: number
  lastSentAt: number
  attempts: number
}

interface IpBucket {
  count: number
  resetAt: number
}

const otpStore = new Map<string, OtpRecord>()
const ipBuckets = new Map<string, IpBucket>()
const usedNonces = new Map<string, number>()

function cleanupExpired() {
  const now = Date.now()
  for (const [k, v] of otpStore) {
    if (v.expiresAt < now && now - v.lastSentAt > RESEND_COOLDOWN_MS) otpStore.delete(k)
  }
  for (const [k, v] of ipBuckets) {
    if (v.resetAt < now) ipBuckets.delete(k)
  }
  for (const [k, exp] of usedNonces) {
    if (exp < now) usedNonces.delete(k)
  }
}

export function normalizeIranPhone(raw: string): string | null {
  const digits = raw
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\D/g, '')
  if (/^09\d{9}$/.test(digits)) return digits
  if (/^989\d{9}$/.test(digits)) return `0${digits.slice(2)}`
  if (/^9\d{9}$/.test(digits)) return `0${digits}`
  return null
}

export function normalizeEmail(raw: string): string | null {
  const clean = raw.trim().toLowerCase()
  if (clean.length < 5 || clean.length > 254) return null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return null
  return clean
}

export function normalizeDestination(channel: OtpChannel, raw: string): string | null {
  return channel === 'email' ? normalizeEmail(raw) : normalizeIranPhone(raw)
}

export function maskDestination(channel: OtpChannel, destination: string): string {
  if (channel === 'sms') {
    if (destination.length < 7) return destination
    return `${destination.slice(0, 4)}***${destination.slice(-4)}`
  }
  const [local, domain] = destination.split('@')
  if (!local || !domain) return destination
  const visible = local.length <= 2 ? local[0] ?? '' : local.slice(0, 2)
  return `${visible}***@${domain}`
}

function hashCode(code: string, salt: string): string {
  return crypto
    .createHmac('sha256', OTP_HMAC_SECRET)
    .update(`${salt}:${code}`)
    .digest('hex')
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  const bufA = Buffer.from(a, 'hex')
  const bufB = Buffer.from(b, 'hex')
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

function recordKey(channel: OtpChannel, purpose: OtpPurpose, destination: string): string {
  return `${channel}:${purpose}:${destination}`
}

function getNormalizedSmtpPass(): string {
  // Google displays 16-character App Passwords grouped with spaces; strip them safely.
  return (process.env.SMTP_PASS || '').replace(/\s+/g, '')
}

export function checkDeliveryStatus() {
  const smtpUser = (process.env.SMTP_USER || SUPPORT_SENDER_EMAIL).trim()
  const smtpPass = getNormalizedSmtpPass()
  const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim()
  const smsProvider = (process.env.SMS_PROVIDER || '').trim().toLowerCase()
  const smsApiKey = (process.env.SMS_API_KEY || '').trim()
  const webhookUrl = (process.env.SMS_WEBHOOK_URL || '').trim()

  const emailConfigured = Boolean(smtpHost && smtpUser && smtpPass)
  const smsConfigured = Boolean(
    (smsProvider === 'webhook' && webhookUrl && /^https?:\/\//i.test(webhookUrl)) ||
      (smsProvider && smsApiKey),
  )

  return {
    emailConfigured,
    smsConfigured,
    supportEmail: SUPPORT_SENDER_EMAIL,
    senderEmail: smtpUser || SUPPORT_SENDER_EMAIL,
    smsProvider: smsConfigured ? smsProvider : null,
    cloudAdminConfigured: Boolean((process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()),
  }
}

export function enforceIpRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  cleanupExpired()
  const now = Date.now()
  const key = ip || 'unknown'
  const existing = ipBuckets.get(key)
  if (!existing || existing.resetAt < now) {
    ipBuckets.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS })
    return { allowed: true }
  }
  if (existing.count >= MAX_SENDS_PER_IP_WINDOW) {
    return { allowed: false, retryAfterSec: Math.ceil((existing.resetAt - now) / 1000) }
  }
  existing.count += 1
  return { allowed: true }
}

/** Encode non-ASCII header text safely per RFC 2047 (Base64 UTF-8) */
function encodeMimeHeader(text: string): string {
  return `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`
}

/** Wrap Base64 payload to 76-character lines per RFC 2045 / RFC 5321 */
function encodeBase64Wrapped(content: string): string {
  const b64 = Buffer.from(content, 'utf8').toString('base64')
  return b64.replace(/(.{76})/g, '$1\r\n')
}

/** Minimal strict RFC 5321 SMTP-over-TLS sender (port 465) with zero external packages */
async function sendSmtpEmail(to: string, subject: string, htmlBody: string, textBody: string): Promise<void> {
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim()
  const port = Number(process.env.SMTP_PORT || 465)
  const user = (process.env.SMTP_USER || SUPPORT_SENDER_EMAIL).trim()
  const pass = getNormalizedSmtpPass()
  const from = (process.env.SMTP_FROM || user).trim()

  if (!host || !user || !pass) {
    const err = new Error('EMAIL_PROVIDER_NOT_CONFIGURED')
    ;(err as Error & { code?: string }).code = 'PROVIDER_NOT_CONFIGURED'
    throw err
  }

  // Strip CRLF to prevent SMTP header injection
  const safeTo = to.replace(/[\r\n]/g, '')
  const safeFrom = from.replace(/[\r\n]/g, '')
  const boundary = `hy_${crypto.randomBytes(12).toString('hex')}`

  const mimeMessage = [
    `From: ${encodeMimeHeader('حساب‌یار (پشتیبانی امنیت)')} <${safeFrom}>`,
    `To: <${safeTo}>`,
    `Subject: ${encodeMimeHeader(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@hesabyar.local>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(textBody, 'utf8').length > 0 ? encodeBase64Wrapped(textBody) : '',
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    encodeBase64Wrapped(htmlBody),
    '',
    `--${boundary}--`,
    '.',
    '',
  ].join('\r\n')

  // Dot-stuff lines beginning with "." inside body (only our MIME boundaries & closing dot)
  await new Promise<void>((resolve, reject) => {
    const socket = tls.connect({ host, port, servername: host, rejectUnauthorized: true })
    let buffer = ''
    let step = 0
    let settled = false

    const finish = (err?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        socket.end()
        socket.destroy()
      } catch {
        // ignore close errors
      }
      if (err) reject(err)
      else resolve()
    }

    const timer = setTimeout(() => finish(new Error('اتصال به سرور ایمیل منقضی شد')), 15000)

    const sendLine = (line: string) => {
      socket.write(`${line}\r\n`)
    }

    socket.on('error', (err) => finish(err))

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''

      for (const line of lines) {
        if (!line || line.length < 3) continue
        // Wait until final line of multiline SMTP reply (space at index 3, not '-')
        if (line[3] === '-') continue
        const code = Number(line.slice(0, 3))
        if (Number.isNaN(code)) continue

        if (code >= 400) {
          if (code === 535 || code === 534) {
            finish(
              new Error(
                `رمز برنامه جیمیل (SMTP_PASS) برای ${user} پذیرفته نشد. فعال بودن تأیید دومرحله‌ای و صحیح بودن رمز ۱۶ کاراکتری App Password را بررسی کنید.`,
              ),
            )
            return
          }
          finish(new Error(`خطای سرور ایمیل (${code})`))
          return
        }

        if (step === 0 && code === 220) {
          step = 1
          sendLine('EHLO hesabyar.app')
        } else if (step === 1 && code === 250) {
          step = 2
          sendLine('AUTH LOGIN')
        } else if (step === 2 && code === 334) {
          step = 3
          sendLine(Buffer.from(user, 'utf8').toString('base64'))
        } else if (step === 3 && code === 334) {
          step = 4
          sendLine(Buffer.from(pass, 'utf8').toString('base64'))
        } else if (step === 4 && code === 235) {
          step = 5
          sendLine(`MAIL FROM:<${safeFrom}>`)
        } else if (step === 5 && code === 250) {
          step = 6
          sendLine(`RCPT TO:<${safeTo}>`)
        } else if (step === 6 && (code === 250 || code === 251)) {
          step = 7
          sendLine('DATA')
        } else if (step === 7 && code === 354) {
          step = 8
          socket.write(mimeMessage)
        } else if (step === 8 && code === 250) {
          step = 9
          sendLine('QUIT')
          finish()
          return
        } else if (step < 9) {
          finish(new Error(`پاسخ غیرمنتظره سرور ایمیل (${code})`))
          return
        }
      }
    })
  })
}

function purposeLabelFa(purpose: OtpPurpose): string {
  switch (purpose) {
    case 'signup':
      return 'فعال‌سازی حساب کاربری'
    case 'reset':
      return 'بازیابی رمز عبور'
    case 'verify_contact':
      return 'تأیید ایمیل بازیابی'
    default:
      return 'تأیید امنیت حساب'
  }
}

function toAsciiDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\D/g, '')
}

async function deliverEmailOtp(to: string, rawCode: string, purpose: OtpPurpose): Promise<void> {
  const code = toAsciiDigits(rawCode)
  const label = purposeLabelFa(purpose)
  const subject = `کد ${label} حساب‌یار: ${code}`
  const textBody = [
    'سلام کاربر گرامی حساب‌یار،',
    '',
    `درخواست ${label} برای حساب کاربری شما ثبت شد.`,
    `کد یک‌بارمصرف شما (با اعداد انگلیسی):`,
    '',
    `    ${code}`,
    '',
    'این کد فقط تا ۵ دقیقه معتبر است و تنها یک‌بار قابل استفاده خواهد بود.',
    'لطفاً این کد را در اختیار هیچ فرد دیگری قرار ندهید.',
    'اگر این درخواست توسط شما انجام نشده است، می‌توانید این ایمیل را نادیده بگیرید.',
    '',
    `با احترام،`,
    `تیم پشتیبانی حساب‌یار`,
    `${SUPPORT_SENDER_EMAIL}`,
  ].join('\n')

  const htmlBody = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${subject}</title>
</head>
<body style="margin:0;padding:24px 12px;background:#eef3f7;font-family:Tahoma,Arial,sans-serif;color:#0f172a;direction:rtl;text-align:right">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:20px;border:1px solid #dce5ec;overflow:hidden">
    <tr>
      <td style="background:linear-gradient(155deg,#16656f,#0b444c);padding:26px 28px;color:#ffffff">
        <div style="font-size:22px;font-weight:800;letter-spacing:-0.3px">حساب‌یار</div>
        <div style="font-size:13px;opacity:.9;margin-top:6px">سامانه مدیریت مالی شخصی · ${label}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px">
        <p style="margin:0 0 12px;font-size:15px;font-weight:700;color:#0f172a">
          سلام کاربر گرامی،
        </p>
        <p style="margin:0 0 20px;font-size:13.5px;line-height:1.9;color:#334155">
          درخواست <strong>${label}</strong> برای حساب کاربری شما در <strong>حساب‌یار</strong> ثبت شده است. لطفاً کد ۶ رقمی زیر را در صفحه برنامه وارد کنید:
        </p>
        <div style="background:#f0fdfa;border:2px solid #0d9488;border-radius:16px;padding:18px 14px;text-align:center">
          <span lang="en" dir="ltr" style="display:inline-block;font-family:'Courier New',Consolas,monospace;font-size:32px;font-weight:800;letter-spacing:10px;padding-left:10px;color:#0b444c;font-variant-numeric:lining-nums tabular-nums">${code}</span>
        </div>
        <p style="margin:18px 0 0;font-size:12.5px;color:#475569;line-height:1.9">
          ⏱ این کد تنها تا <strong>۵ دقیقه</strong> معتبر و یک‌بارمصرف است.
        </p>
        <div style="margin-top:16px;padding:12px 14px;background:#fef2f2;border:1px solid #fecaca;border-radius:12px;font-size:12px;line-height:1.8;color:#991b1b">
          برای امنیت حساب خود، این کد را در اختیار هیچ فردی قرار ندهید. اگر این درخواست از طرف شما نبوده است، این پیام را نادیده بگیرید.
        </div>
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:22px 0 16px" />
        <p style="margin:0;font-size:11.5px;color:#64748b;line-height:1.8">
          ارسال‌شده از ایمیل رسمی پشتیبانی حساب‌یار:<br />
          <a href="mailto:${SUPPORT_SENDER_EMAIL}" dir="ltr" style="color:#0e4f58;font-weight:700;text-decoration:none">${SUPPORT_SENDER_EMAIL}</a>
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`

  await sendSmtpEmail(to, subject, htmlBody, textBody)
}

async function deliverSmsOtp(phone: string, code: string, purpose: OtpPurpose): Promise<void> {
  const provider = (process.env.SMS_PROVIDER || '').trim().toLowerCase()
  const apiKey = (process.env.SMS_API_KEY || '').trim()
  const sender = (process.env.SMS_SENDER || '').trim()
  const templateId = (process.env.SMS_TEMPLATE_ID || '').trim()
  const webhookUrl = (process.env.SMS_WEBHOOK_URL || '').trim()
  const label = purposeLabelFa(purpose)
  const message = `حساب‌یار - کد ${label}: ${code}\nاعتبار: ۵ دقیقه`

  if (provider === 'kavenegar' && apiKey) {
    const url = templateId
      ? `https://api.kavenegar.com/v1/${encodeURIComponent(apiKey)}/verify/lookup.json`
      : `https://api.kavenegar.com/v1/${encodeURIComponent(apiKey)}/sms/send.json`
    const params = templateId
      ? new URLSearchParams({ receptor: phone, token: code, template: templateId })
      : new URLSearchParams({ receptor: phone, message, ...(sender ? { sender } : {}) })
    const res = await fetch(url, { method: 'POST', body: params })
    if (!res.ok) throw new Error(`ارسال پیامک از طریق کاوه‌نگار ناموفق بود (${res.status})`)
    return
  }

  if (provider === 'smsir' && apiKey) {
    const res = await fetch('https://api.sms.ir/v1/send/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-KEY': apiKey,
      },
      body: JSON.stringify({
        mobile: phone,
        templateId: Number(templateId || 100000),
        parameters: [{ name: 'CODE', value: code }],
      }),
    })
    if (!res.ok) throw new Error(`ارسال پیامک از طریق SMS.ir ناموفق بود (${res.status})`)
    return
  }

  if (provider === 'melipayamak' && apiKey) {
    const res = await fetch(`https://console.melipayamak.com/api/send/otp/${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: phone }),
    })
    if (!res.ok) throw new Error(`ارسال پیامک از طریق ملی‌پیامک ناموفق بود (${res.status})`)
    return
  }

  if (provider === 'webhook' && webhookUrl && /^https?:\/\//i.test(webhookUrl)) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ to: phone, code, purpose, message, sender: sender || undefined }),
    })
    if (!res.ok) throw new Error(`ارسال پیامک از طریق وب‌هوک ناموفق بود (${res.status})`)
    return
  }

  const err = new Error('SMS_PROVIDER_NOT_CONFIGURED')
  ;(err as Error & { code?: string }).code = 'PROVIDER_NOT_CONFIGURED'
  throw err
}

export async function sendOtpChallenge(input: {
  channel: OtpChannel
  purpose: OtpPurpose
  rawDestination: string
}): Promise<{
  ok: true
  maskedDestination: string
  expiresInSec: number
  resendAfterSec: number
} | {
  ok: false
  status: number
  code: string
  error: string
}> {
  cleanupExpired()
  const destination = normalizeDestination(input.channel, input.rawDestination)
  if (!destination) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_DESTINATION',
      error: input.channel === 'email' ? 'نشانی ایمیل معتبر نیست' : 'شماره موبایل معتبر نیست (مثال: 09123456789)',
    }
  }

  const status = checkDeliveryStatus()
  if (input.channel === 'email' && !status.emailConfigured) {
    return {
      ok: false,
      status: 503,
      code: 'PROVIDER_NOT_CONFIGURED',
      error: `سرویس ارسال ایمیل (${SUPPORT_SENDER_EMAIL}) هنوز روی سرور تنظیم نشده است. لطفاً مقدار SMTP_PASS را در تنظیمات سرور قرار دهید.`,
    }
  }
  if (input.channel === 'sms' && !status.smsConfigured) {
    return {
      ok: false,
      status: 503,
      code: 'PROVIDER_NOT_CONFIGURED',
      error: 'پنل ارسال پیامک هنوز روی سرور تنظیم نشده است. لطفاً مقادیر SMS_PROVIDER و SMS_API_KEY را در تنظیمات سرور وارد کنید.',
    }
  }

  const key = recordKey(input.channel, input.purpose, destination)
  const existing = otpStore.get(key)
  const now = Date.now()
  if (existing && now - existing.lastSentAt < RESEND_COOLDOWN_MS) {
    const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - existing.lastSentAt)) / 1000)
    return {
      ok: false,
      status: 429,
      code: 'COOLDOWN',
      error: `لطفاً ${waitSec} ثانیه دیگر برای ارسال مجدد صبر کنید.`,
    }
  }

  const code = String(crypto.randomInt(100000, 1000000))
  const salt = crypto.randomBytes(16).toString('hex')
  const codeHash = hashCode(code, salt)

  try {
    if (input.channel === 'email') {
      await deliverEmailOtp(destination, code, input.purpose)
    } else {
      await deliverSmsOtp(destination, code, input.purpose)
    }
  } catch (err) {
    const errCode = (err as Error & { code?: string })?.code
    if (errCode === 'PROVIDER_NOT_CONFIGURED') {
      return {
        ok: false,
        status: 503,
        code: 'PROVIDER_NOT_CONFIGURED',
        error: input.channel === 'email'
          ? `ارسال ایمیل از ${SUPPORT_SENDER_EMAIL} فعال نیست. مقدار SMTP_PASS را تنظیم کنید.`
          : 'پنل پیامک روی سرور فعال نیست.',
      }
    }
    return {
      ok: false,
      status: 502,
      code: 'DELIVERY_FAILED',
      error: err instanceof Error ? err.message : 'ارسال کد تأیید ناموفق بود',
    }
  }

  otpStore.set(key, {
    salt,
    codeHash,
    channel: input.channel,
    purpose: input.purpose,
    destination,
    expiresAt: now + OTP_TTL_MS,
    lastSentAt: now,
    attempts: 0,
  })

  return {
    ok: true,
    maskedDestination: maskDestination(input.channel, destination),
    expiresInSec: Math.round(OTP_TTL_MS / 1000),
    resendAfterSec: Math.round(RESEND_COOLDOWN_MS / 1000),
  }
}

export interface VerifiedOtpClaims {
  channel: OtpChannel
  purpose: OtpPurpose
  destination: string
  nonce: string
  exp: number
}

function signVerificationToken(claims: VerifiedOtpClaims): string {
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url')
  const sig = crypto
    .createHmac('sha256', OTP_HMAC_SECRET)
    .update(payload)
    .digest('base64url')
  return `${payload}.${sig}`
}

export function consumeVerificationToken(
  token: string,
  expectedPurpose: OtpPurpose,
): VerifiedOtpClaims | null {
  cleanupExpired()
  if (!token || typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [payload, sig] = parts
  if (!payload || !sig) return null

  const expectedSig = crypto
    .createHmac('sha256', OTP_HMAC_SECRET)
    .update(payload)
    .digest('base64url')
  const a = Buffer.from(sig, 'utf8')
  const b = Buffer.from(expectedSig, 'utf8')
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null

  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as VerifiedOtpClaims
    if (!claims || claims.purpose !== expectedPurpose) return null
    if (typeof claims.exp !== 'number' || claims.exp < Date.now()) return null
    if (!claims.nonce || usedNonces.has(claims.nonce)) return null
    usedNonces.set(claims.nonce, claims.exp)
    return claims
  } catch {
    return null
  }
}

export function verifyOtpChallenge(input: {
  channel: OtpChannel
  purpose: OtpPurpose
  rawDestination: string
  rawCode: string
}): {
  ok: true
  verificationToken: string
  destination: string
} | {
  ok: false
  status: number
  code: string
  error: string
} {
  cleanupExpired()
  const destination = normalizeDestination(input.channel, input.rawDestination)
  const cleanCode = input.rawCode
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\D/g, '')

  if (!destination || cleanCode.length !== 6) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      error: 'کد تأیید باید ۶ رقم باشد.',
    }
  }

  const key = recordKey(input.channel, input.purpose, destination)
  const record = otpStore.get(key)
  if (!record || record.expiresAt < Date.now()) {
    otpStore.delete(key)
    return {
      ok: false,
      status: 400,
      code: 'EXPIRED_OR_NOT_FOUND',
      error: 'کد تأیید منقضی شده یا وجود ندارد. دوباره کد دریافت کنید.',
    }
  }

  record.attempts += 1
  if (record.attempts > MAX_VERIFY_ATTEMPTS) {
    otpStore.delete(key)
    return {
      ok: false,
      status: 429,
      code: 'TOO_MANY_ATTEMPTS',
      error: 'تعداد تلاش‌های ناموفق بیش از حد مجاز است. کد جدید دریافت کنید.',
    }
  }

  const actualHash = hashCode(cleanCode, record.salt)
  if (!safeEqualHex(actualHash, record.codeHash)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_CODE',
      error: 'کد تأیید واردشده نادرست است.',
    }
  }

  // Single-use OTP: remove immediately upon match
  otpStore.delete(key)

  const verificationToken = signVerificationToken({
    channel: input.channel,
    purpose: input.purpose,
    destination,
    nonce: crypto.randomUUID(),
    exp: Date.now() + TOKEN_TTL_MS,
  })

  return {
    ok: true,
    verificationToken,
    destination,
  }
}

/**
 * Updates a Supabase user's password via Admin API when SUPABASE_SERVICE_ROLE_KEY is configured.
 * Strictly requires a server-verified OTP token before calling this helper.
 */
export async function resetSupabasePasswordAsAdmin(
  destination: string,
  channel: OtpChannel,
  newPassword: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://yiluruldxtgfuxqwosri.supabase.co'
  ).trim()

  if (!serviceKey) {
    return {
      ok: false,
      status: 503,
      error: 'تغییر مستقیم رمز ابری نیازمند تنظیم SUPABASE_SERVICE_ROLE_KEY روی سرور است.',
    }
  }

  try {
    const targetNorm = destination.trim().toLowerCase()
    const perPage = 200
    const maxPages = 50
    let match: { id: string; email?: string; phone?: string } | undefined

    for (let page = 1; page <= maxPages; page += 1) {
      const listRes = await fetch(
        `${supabaseUrl}/auth/v1/admin/users?page=${page}&per_page=${perPage}`,
        {
          headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
          },
        },
      )
      if (!listRes.ok) {
        return { ok: false, status: 502, error: 'ارتباط با سرویس حساب کاربری ناموفق بود.' }
      }
      const listData = (await listRes.json()) as {
        users?: Array<{ id: string; email?: string; phone?: string }>
      }
      const users = listData.users || []
      match = users.find((u) => {
        if (channel === 'email') return (u.email || '').toLowerCase() === targetNorm
        const p = normalizeIranPhone(u.phone || '')
        return p === destination
      })
      if (match || users.length < perPage) break
    }

    if (!match) {
      return { ok: false, status: 404, error: 'حساب کاربری با این مشخصات یافت نشد.' }
    }
    const patchRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(match.id)}`, {
      method: 'PUT',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ password: newPassword }),
    })
    if (!patchRes.ok) {
      return { ok: false, status: 502, error: 'به‌روزرسانی رمز عبور ناموفق بود.' }
    }
    return { ok: true }
  } catch {
    return { ok: false, status: 502, error: 'خطای شبکه هنگام تغییر رمز عبور ابری.' }
  }
}

/* ═══════════════ Online Account Deletion (Admin Email Link Confirmation) ═══════════════ */

const DELETE_TOKEN_TTL_MS = 30 * 60 * 1000 // 30 minutes
const DELETE_COOLDOWN_MS = 60 * 1000 // 60 seconds
const deleteCooldownByUser = new Map<string, number>()

interface DeleteTokenClaims {
  purpose: 'delete_account'
  userId: string
  email: string
  exp: number
  nonce: string
}

function getSupabaseServerConfig() {
  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://yiluruldxtgfuxqwosri.supabase.co'
  )
    .trim()
    .replace(/\/$/, '')
  const anonKey = (
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    'sb_publishable_tHV7NoCAC-3czs4yMG1Z7Q_bg05S1MI'
  ).trim()
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  return { supabaseUrl, anonKey, serviceKey }
}

function signDeleteToken(claims: DeleteTokenClaims): string {
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url')
  const sig = crypto.createHmac('sha256', OTP_HMAC_SECRET).update(payloadB64).digest('base64url')
  return `${payloadB64}.${sig}`
}

function parseDeleteToken(rawToken: string): DeleteTokenClaims | null {
  cleanupExpired()
  const parts = rawToken.trim().split('.')
  if (parts.length !== 2) return null
  const [payloadB64, sigB64] = parts
  if (!payloadB64 || !sigB64) return null

  const expectedSig = crypto.createHmac('sha256', OTP_HMAC_SECRET).update(payloadB64).digest('base64url')
  const a = Buffer.from(sigB64, 'utf8')
  const b = Buffer.from(expectedSig, 'utf8')
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null

  try {
    const claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as DeleteTokenClaims
    if (!claims || claims.purpose !== 'delete_account') return null
    if (!claims.userId || !claims.email || !claims.nonce) return null
    if (typeof claims.exp !== 'number' || claims.exp < Date.now()) return null
    if (usedNonces.has(`del:${claims.nonce}`)) return null
    return claims
  } catch {
    return null
  }
}

function sanitizeOrigin(rawOrigin?: string): string {
  const fallback = (process.env.APP_URL || 'https://ais-pre-kqmjs4o3eys5du6mculhbf-600290647915.us-west2.run.app').trim()
  const candidate = (rawOrigin || '').trim()
  try {
    const u = new URL(candidate)
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return u.origin
    }
  } catch {
    // fallback below
  }
  try {
    return new URL(fallback).origin
  } catch {
    return 'https://sma12125-it.github.io'
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

async function deliverAccountDeletionEmail(to: string, confirmUrl: string): Promise<void> {
  const subject = 'تأیید حذف دائمی حساب کاربری حساب‌یار'
  const safeEmail = escapeHtml(to)
  const safeUrl = escapeHtml(confirmUrl)
  const textBody = [
    'سلام کاربر گرامی حساب‌یار،',
    '',
    `درخواست حذف دائمی حساب کاربری مرتبط با ایمیل ${to} ثبت شده است.`,
    'اگر شما این درخواست را ثبت کرده‌اید، برای تأیید نهایی و حذف کامل حساب و اطلاعات خود، روی لینک زیر بزنید:',
    '',
    confirmUrl,
    '',
    'توجه مهم: این عملیات غیرقابل بازگشت است و پس از تأیید، تمام اطلاعات ابری شما حذف خواهند شد.',
    'این لینک فقط تا ۳۰ دقیقه معتبر و یک‌بارمصرف است.',
    'اگر این درخواست توسط شما ثبت نشده است، این ایمیل را نادیده بگیرید؛ حساب شما هیچ تغییری نخواهد کرد.',
    '',
    'با احترام،',
    'تیم پشتیبانی حساب‌یار',
    SUPPORT_SENDER_EMAIL,
  ].join('\n')

  const htmlBody = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px 12px;background:#eef3f7;font-family:Tahoma,Arial,sans-serif;color:#0f172a;direction:rtl;text-align:right">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:500px;margin:0 auto;background:#ffffff;border-radius:20px;border:1px solid #dce5ec;overflow:hidden">
    <tr>
      <td style="background:linear-gradient(155deg,#b91c1c,#7f1d1d);padding:26px 28px;color:#ffffff">
        <div style="font-size:22px;font-weight:800">حساب‌یار</div>
        <div style="font-size:13px;opacity:.92;margin-top:6px">تأیید حذف دائمی حساب کاربری</div>
      </td>
    </tr>
    <tr>
      <td style="padding:28px">
        <p style="margin:0 0 12px;font-size:15px;font-weight:700;color:#0f172a">سلام کاربر گرامی،</p>
        <p style="margin:0 0 18px;font-size:13.5px;line-height:1.9;color:#334155">
          درخواست حذف دائمی حساب کاربری با ایمیل <strong dir="ltr">${safeEmail}</strong> در <strong>حساب‌یار</strong> ثبت شده است.
          اگر این درخواست توسط شما انجام شده است، برای تأیید نهایی روی دکمه زیر کلیک کنید:
        </p>
        <div style="text-align:center;margin:24px 0">
          <a href="${safeUrl}" style="display:inline-block;background:#dc2626;color:#ffffff;text-decoration:none;font-size:14px;font-weight:800;padding:13px 28px;border-radius:14px">
            تأیید و حذف دائمی حساب کاربری
          </a>
        </div>
        <p style="margin:0 0 14px;font-size:11.5px;color:#64748b;line-height:1.8;word-break:break-all">
          در صورت باز نشدن دکمه، این لینک را در مرورگر خود کپی کنید:<br />
          <a href="${safeUrl}" dir="ltr" style="color:#0e4f58">${safeUrl}</a>
        </p>
        <div style="margin-top:16px;padding:12px 14px;background:#fef2f2;border:1px solid #fecaca;border-radius:12px;font-size:12px;line-height:1.8;color:#991b1b">
          <strong>هشدار:</strong> پس از تأیید نهایی، حساب کاربری و تمام اطلاعات ذخیره‌شدهٔ شما روی دیتابیس آنلاین به‌طور دائمی حذف می‌شوند و امکان بازیابی وجود نخواهد داشت. این لینک تا <strong>۳۰ دقیقه</strong> معتبر است.
        </div>
        <p style="margin:16px 0 0;font-size:12px;color:#475569;line-height:1.8">
          اگر این درخواست از طرف شما نبوده است، این پیام را نادیده بگیرید؛ حساب کاربری شما ایمن خواهد ماند.
        </p>
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:22px 0 16px" />
        <p style="margin:0;font-size:11.5px;color:#64748b;line-height:1.8">
          ارسال‌شده از ایمیل رسمی ادمین حساب‌یار:<br />
          <a href="mailto:${SUPPORT_SENDER_EMAIL}" dir="ltr" style="color:#0e4f58;font-weight:700;text-decoration:none">${SUPPORT_SENDER_EMAIL}</a>
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`

  await sendSmtpEmail(to, subject, htmlBody, textBody)
}

export async function issueAccountDeletionLink(input: {
  accessToken: string
  appOrigin?: string
}): Promise<
  | { ok: true; maskedEmail: string; expiresInSec: number; senderEmail: string }
  | { ok: false; status: number; code: string; error: string }
> {
  const { supabaseUrl, anonKey, serviceKey } = getSupabaseServerConfig()
  const delivery = checkDeliveryStatus()

  if (!delivery.emailConfigured) {
    return {
      ok: false,
      status: 503,
      code: 'EMAIL_NOT_CONFIGURED',
      error: `سرویس ارسال ایمیل ادمین (${SUPPORT_SENDER_EMAIL}) روی سرور تنظیم نشده است.`,
    }
  }
  if (!serviceKey) {
    return {
      ok: false,
      status: 503,
      code: 'CLOUD_ADMIN_NOT_CONFIGURED',
      error: 'حذف دائمی حساب از دیتابیس آنلاین نیازمند تنظیم SUPABASE_SERVICE_ROLE_KEY روی سرور است.',
    }
  }

  let userId = ''
  let email = ''
  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${input.accessToken}`,
      },
    })
    if (!userRes.ok) {
      return {
        ok: false,
        status: 401,
        code: 'UNAUTHORIZED',
        error: 'نشست کاربری معتبر نیست. لطفاً دوباره وارد حساب خود شوید.',
      }
    }
    const userJson = (await userRes.json()) as { id?: string; email?: string }
    userId = typeof userJson.id === 'string' ? userJson.id : ''
    email = typeof userJson.email === 'string' ? userJson.email.trim().toLowerCase() : ''
  } catch {
    return {
      ok: false,
      status: 502,
      code: 'AUTH_LOOKUP_FAILED',
      error: 'ارتباط با سرویس احراز هویت برقرار نشد.',
    }
  }

  if (!userId || !email) {
    return {
      ok: false,
      status: 400,
      code: 'MISSING_EMAIL',
      error: 'برای ارسال لینک تأیید حذف، ایمیل معتبر برای این حساب ثبت نشده است.',
    }
  }

  const now = Date.now()
  const cooldownUntil = deleteCooldownByUser.get(userId) ?? 0
  if (cooldownUntil > now) {
    const waitSec = Math.ceil((cooldownUntil - now) / 1000)
    return {
      ok: false,
      status: 429,
      code: 'COOLDOWN',
      error: `لینک تأیید به‌تازگی ارسال شده است. لطفاً ${waitSec} ثانیه دیگر دوباره تلاش کنید.`,
    }
  }

  const nonce = crypto.randomBytes(16).toString('hex')
  const token = signDeleteToken({
    purpose: 'delete_account',
    userId,
    email,
    exp: now + DELETE_TOKEN_TTL_MS,
    nonce,
  })
  const origin = sanitizeOrigin(input.appOrigin)
  const confirmUrl = `${origin}/?deleteAccountToken=${encodeURIComponent(token)}`

  try {
    await deliverAccountDeletionEmail(email, confirmUrl)
    deleteCooldownByUser.set(userId, now + DELETE_COOLDOWN_MS)
    return {
      ok: true,
      maskedEmail: maskDestination('email', email),
      expiresInSec: Math.round(DELETE_TOKEN_TTL_MS / 1000),
      senderEmail: delivery.senderEmail,
    }
  } catch (err) {
    return {
      ok: false,
      status: 502,
      code: 'EMAIL_SEND_FAILED',
      error: err instanceof Error ? err.message : 'ارسال ایمیل تأیید حذف حساب ناموفق بود.',
    }
  }
}

export function inspectAccountDeletionToken(rawToken: string):
  | { ok: true; email: string; expiresAt: number }
  | { ok: false; status: number; code: string; error: string } {
  const claims = parseDeleteToken(rawToken)
  if (!claims) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_OR_EXPIRED',
      error: 'لینک تأیید حذف حساب نامعتبر، منقضی‌شده یا قبلاً استفاده شده است.',
    }
  }
  return {
    ok: true,
    email: claims.email,
    expiresAt: claims.exp,
  }
}

export async function confirmAccountDeletionWithToken(
  rawToken: string,
  onDeleteLocalMirror?: (userId: string) => void,
): Promise<
  | { ok: true; userId: string; email: string }
  | { ok: false; status: number; code: string; error: string }
> {
  const claims = parseDeleteToken(rawToken)
  if (!claims) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_OR_EXPIRED',
      error: 'لینک تأیید حذف حساب نامعتبر، منقضی‌شده یا قبلاً استفاده شده است.',
    }
  }

  const { supabaseUrl, serviceKey } = getSupabaseServerConfig()
  if (!serviceKey) {
    return {
      ok: false,
      status: 503,
      code: 'CLOUD_ADMIN_NOT_CONFIGURED',
      error: 'حذف دائمی حساب از دیتابیس آنلاین نیازمند تنظیم SUPABASE_SERVICE_ROLE_KEY روی سرور است.',
    }
  }

  const adminHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  }

  try {
    // 1. Delete cloud snapshot & profile rows (best-effort if table/row doesn't exist)
    await fetch(`${supabaseUrl}/rest/v1/snapshots?user_id=eq.${encodeURIComponent(claims.userId)}`, {
      method: 'DELETE',
      headers: adminHeaders,
    }).catch(() => undefined)

    await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${encodeURIComponent(claims.userId)}`, {
      method: 'DELETE',
      headers: adminHeaders,
    }).catch(() => undefined)

    // 2. Delete Supabase Auth user permanently
    const delRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(claims.userId)}`, {
      method: 'DELETE',
      headers: adminHeaders,
    })

    if (!delRes.ok && delRes.status !== 404) {
      return {
        ok: false,
        status: 502,
        code: 'DELETE_USER_FAILED',
        error: 'حذف حساب کاربری از دیتابیس آنلاین انجام نشد. لطفاً دوباره تلاش کنید.',
      }
    }

    // 3. Burn token nonce so it cannot be reused
    usedNonces.set(`del:${claims.nonce}`, claims.exp)

    // 4. Delete server mirror snapshot if present
    try {
      onDeleteLocalMirror?.(claims.userId)
    } catch {
      // mirror cleanup must not undo confirmed deletion
    }

    return {
      ok: true,
      userId: claims.userId,
      email: claims.email,
    }
  } catch {
    return {
      ok: false,
      status: 502,
      code: 'NETWORK_ERROR',
      error: 'خطای ارتباط با دیتابیس آنلاین هنگام حذف حساب کاربری.',
    }
  }
}

