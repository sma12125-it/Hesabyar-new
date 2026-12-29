export type OtpChannel = 'email' | 'sms'
export type OtpPurpose = 'signup' | 'login' | 'reset' | 'verify_contact'

export const SUPPORT_SENDER_EMAIL = 'sma12125@gmail.com'

export interface DeliveryStatus {
  emailConfigured: boolean
  smsConfigured: boolean
  supportEmail: string
  senderEmail: string
  smsProvider: string | null
  cloudAdminConfigured: boolean
}

export function normalizeIranPhoneClient(raw: string): string | null {
  const digits = raw
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\D/g, '')
  if (/^09\d{9}$/.test(digits)) return digits
  if (/^989\d{9}$/.test(digits)) return `0${digits.slice(2)}`
  if (/^9\d{9}$/.test(digits)) return `0${digits}`
  return null
}

export function toE164IranPhone(raw: string): string | null {
  const local = normalizeIranPhoneClient(raw)
  if (!local) return null
  return `+98${local.slice(1)}`
}

export async function fetchDeliveryStatus(): Promise<DeliveryStatus | null> {
  try {
    const res = await fetch('/api/v1/auth/delivery-status')
    if (!res.ok) return null
    const data = (await res.json()) as DeliveryStatus & { success?: boolean }
    if (!data?.success) return null
    return data
  } catch {
    return null
  }
}

export interface SendOtpResponse {
  ok: true
  maskedDestination: string
  expiresInSec: number
  resendAfterSec: number
}

export interface OtpErrorResponse {
  ok: false
  code: string
  error: string
}

export async function sendOtpCode(input: {
  channel: OtpChannel
  purpose: OtpPurpose
  destination: string
}): Promise<SendOtpResponse | OtpErrorResponse> {
  try {
    const res = await fetch('/api/v1/auth/otp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok || json.success !== true) {
      return {
        ok: false,
        code: typeof json.code === 'string' ? json.code : 'REQUEST_FAILED',
        error: typeof json.error === 'string' ? json.error : 'ارسال کد تأیید انجام نشد.',
      }
    }
    return {
      ok: true,
      maskedDestination: String(json.maskedDestination || input.destination),
      expiresInSec: Number(json.expiresInSec || 300),
      resendAfterSec: Number(json.resendAfterSec || 60),
    }
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'اتصال به سرور ارسال کد تأیید برقرار نشد.',
    }
  }
}

export async function verifyOtpCode(input: {
  channel: OtpChannel
  purpose: OtpPurpose
  destination: string
  code: string
}): Promise<{ ok: true; verificationToken: string; destination: string } | OtpErrorResponse> {
  try {
    const res = await fetch('/api/v1/auth/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok || json.success !== true || typeof json.verificationToken !== 'string') {
      return {
        ok: false,
        code: typeof json.code === 'string' ? json.code : 'VERIFY_FAILED',
        error: typeof json.error === 'string' ? json.error : 'کد تأیید نادرست یا منقضی است.',
      }
    }
    return {
      ok: true,
      verificationToken: json.verificationToken,
      destination: String(json.destination || input.destination),
    }
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'اتصال به سرور تأیید کد برقرار نشد.',
    }
  }
}

export async function resetPasswordWithVerifiedOtp(input: {
  verificationToken: string
  newPassword: string
}): Promise<{ ok: true } | OtpErrorResponse> {
  try {
    const res = await fetch('/api/v1/auth/password/reset-with-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok || json.success !== true) {
      return {
        ok: false,
        code: typeof json.code === 'string' ? json.code : 'RESET_FAILED',
        error: typeof json.error === 'string' ? json.error : 'بازنشانی رمز عبور انجام نشد.',
      }
    }
    return { ok: true }
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: 'اتصال به سرور بازیابی رمز عبور برقرار نشد.',
    }
  }
}
