import { Router, type Request, type Response } from 'express'
import { z } from 'zod'
import {
  checkDeliveryStatus,
  confirmAccountDeletionWithToken,
  consumeVerificationToken,
  enforceIpRateLimit,
  inspectAccountDeletionToken,
  issueAccountDeletionLink,
  resetSupabasePasswordAsAdmin,
  sendOtpChallenge,
  verifyOtpChallenge,
} from './otpService'

let mirrorSnapshotDeleter: ((userId: string) => boolean) | null = null

export function setMirrorSnapshotDeleter(fn: (userId: string) => boolean): void {
  mirrorSnapshotDeleter = fn
}

export const authRouter = Router()

const sendOtpSchema = z.object({
  channel: z.enum(['email', 'sms']),
  purpose: z.enum(['signup', 'login', 'reset', 'verify_contact']),
  destination: z.string().min(4).max(254),
})

const verifyOtpSchema = z.object({
  channel: z.enum(['email', 'sms']),
  purpose: z.enum(['signup', 'login', 'reset', 'verify_contact']),
  destination: z.string().min(4).max(254),
  code: z.string().min(4).max(12),
})

const resetWithOtpSchema = z.object({
  verificationToken: z.string().min(10).max(1024),
  newPassword: z.string().min(6).max(128),
})

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for']
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0]!.trim()
  return req.socket?.remoteAddress || 'unknown'
}

/**
 * GET /api/v1/auth/delivery-status
 * Public non-secret flags showing whether email (sma12125@gmail.com) and SMS gateways are configured.
 */
authRouter.get('/delivery-status', (_req: Request, res: Response) => {
  res.json({ success: true, ...checkDeliveryStatus() })
})

/**
 * POST /api/v1/auth/otp/send
 * Sends a 6-digit CSPRNG one-time verification code via real SMTP email or configured SMS provider.
 */
authRouter.post('/otp/send', async (req: Request, res: Response) => {
  try {
    const parsed = sendOtpSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        error: 'اطلاعات ارسال کد تأیید نامعتبر است.',
      })
      return
    }

    const rate = enforceIpRateLimit(getClientIp(req))
    if (!rate.allowed) {
      res.status(429).json({
        success: false,
        code: 'RATE_LIMITED',
        error: `تعداد درخواست‌ها بیش از حد مجاز است. لطفاً ${rate.retryAfterSec ?? 60} ثانیه دیگر تلاش کنید.`,
      })
      return
    }

    const result = await sendOtpChallenge({
      channel: parsed.data.channel,
      purpose: parsed.data.purpose,
      rawDestination: parsed.data.destination,
    })

    if (!result.ok) {
      res.status(result.status).json({
        success: false,
        code: result.code,
        error: result.error,
      })
      return
    }

    res.json({
      success: true,
      maskedDestination: result.maskedDestination,
      expiresInSec: result.expiresInSec,
      resendAfterSec: result.resendAfterSec,
    })
  } catch (err) {
    res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      error: err instanceof Error ? err.message : 'خطای داخلی سرور هنگام ارسال کد تأیید.',
    })
  }
})

/**
 * POST /api/v1/auth/otp/verify
 * Verifies a 6-digit OTP code in constant time and issues a single-use HMAC verification token.
 */
authRouter.post('/otp/verify', (req: Request, res: Response) => {
  try {
    const parsed = verifyOtpSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        error: 'کد تأیید یا مشخصات مقصد نامعتبر است.',
      })
      return
    }

    const result = verifyOtpChallenge({
      channel: parsed.data.channel,
      purpose: parsed.data.purpose,
      rawDestination: parsed.data.destination,
      rawCode: parsed.data.code,
    })

    if (!result.ok) {
      res.status(result.status).json({
        success: false,
        code: result.code,
        error: result.error,
      })
      return
    }

    res.json({
      success: true,
      verificationToken: result.verificationToken,
      destination: result.destination,
    })
  } catch {
    res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      error: 'خطای داخلی سرور هنگام بررسی کد تأیید.',
    })
  }
})

/**
 * POST /api/v1/auth/password/reset-with-otp
 * Resets a user's cloud password using a single-use server-verified OTP token.
 */
authRouter.post('/password/reset-with-otp', async (req: Request, res: Response) => {
  try {
    const parsed = resetWithOtpSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        error: 'توکن تأیید یا رمز عبور جدید (حداقل ۶ حرف) نامعتبر است.',
      })
      return
    }

    const claims = consumeVerificationToken(parsed.data.verificationToken, 'reset')
    if (!claims) {
      res.status(401).json({
        success: false,
        code: 'INVALID_TOKEN',
        error: 'تأیید هویت منقضی یا نامعتبر است. دوباره کد دریافت کنید.',
      })
      return
    }

    const result = await resetSupabasePasswordAsAdmin(
      claims.destination,
      claims.channel,
      parsed.data.newPassword,
    )

    if (!result.ok) {
      res.status(result.status).json({
        success: false,
        code: result.status === 503 ? 'CLOUD_ADMIN_NOT_CONFIGURED' : 'RESET_FAILED',
        error: result.error,
        verifiedDestination: claims.destination,
        channel: claims.channel,
      })
      return
    }

    res.json({
      success: true,
      destination: claims.destination,
      channel: claims.channel,
    })
  } catch {
    res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      error: 'خطای داخلی سرور هنگام تغییر رمز عبور.',
    })
  }
})

const deleteRequestSchema = z.object({
  appOrigin: z.string().max(300).optional(),
})

const deleteTokenSchema = z.object({
  token: z.string().min(20).max(2048),
})

/**
 * POST /api/v1/auth/delete-account/request
 * Sends a single-use account deletion confirmation link from the admin email (sma12125@gmail.com).
 * Requires a valid Supabase Bearer access token.
 */
authRouter.post('/delete-account/request', async (req: Request, res: Response) => {
  try {
    const authHeader = String(req.headers.authorization || '').trim()
    const match = /^Bearer\s+(.+)$/i.exec(authHeader)
    const accessToken = match?.[1]?.trim() || ''
    if (!accessToken) {
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'برای درخواست حذف حساب ابری، ابتدا وارد حساب کاربری شوید.',
      })
      return
    }

    const rate = enforceIpRateLimit(getClientIp(req))
    if (!rate.allowed) {
      res.status(429).json({
        success: false,
        code: 'RATE_LIMITED',
        error: `تعداد درخواست‌ها بیش از حد مجاز است. لطفاً ${rate.retryAfterSec ?? 60} ثانیه دیگر تلاش کنید.`,
      })
      return
    }

    const parsed = deleteRequestSchema.safeParse(req.body ?? {})
    const result = await issueAccountDeletionLink({
      accessToken,
      appOrigin: parsed.success ? parsed.data.appOrigin : undefined,
    })

    if (!result.ok) {
      res.status(result.status).json({
        success: false,
        code: result.code,
        error: result.error,
      })
      return
    }

    res.json({
      success: true,
      maskedEmail: result.maskedEmail,
      expiresInSec: result.expiresInSec,
      senderEmail: result.senderEmail,
    })
  } catch {
    res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      error: 'خطای داخلی سرور هنگام ارسال ایمیل تأیید حذف حساب.',
    })
  }
})

/**
 * POST /api/v1/auth/delete-account/inspect
 * Verifies a deletion link token without consuming it so the UI can show the target email.
 */
authRouter.post('/delete-account/inspect', (req: Request, res: Response) => {
  const parsed = deleteTokenSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      code: 'INVALID_INPUT',
      error: 'لینک تأیید حذف حساب نامعتبر است.',
    })
    return
  }

  const result = inspectAccountDeletionToken(parsed.data.token)
  if (!result.ok) {
    res.status(result.status).json({
      success: false,
      code: result.code,
      error: result.error,
    })
    return
  }

  res.json({
    success: true,
    email: result.email,
    expiresAt: result.expiresAt,
  })
})

/**
 * POST /api/v1/auth/delete-account/confirm
 * Consumes a single-use deletion token and permanently deletes the cloud account and mirror data.
 */
authRouter.post('/delete-account/confirm', async (req: Request, res: Response) => {
  try {
    const parsed = deleteTokenSchema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: 'INVALID_INPUT',
        error: 'لینک تأیید حذف حساب نامعتبر است.',
      })
      return
    }

    const result = await confirmAccountDeletionWithToken(parsed.data.token, (userId) => {
      mirrorSnapshotDeleter?.(userId)
    })

    if (!result.ok) {
      res.status(result.status).json({
        success: false,
        code: result.code,
        error: result.error,
      })
      return
    }

    res.json({
      success: true,
      userId: result.userId,
      email: result.email,
    })
  } catch {
    res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      error: 'خطای داخلی سرور هنگام حذف دائمی حساب کاربری.',
    })
  }
})

