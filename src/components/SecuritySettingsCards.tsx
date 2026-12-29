import { useEffect, useState } from 'react'
import { PatternLock } from './PatternLock'
import { showConfirm } from './ConfirmModal'
import {
  clearPattern,
  disableTotp,
  enableTotp,
  getTotpProvider,
  getTotpProviderLabel,
  isBiometricActive,
  isPasswordUnlockEnabled,
  isTotpActive,
  loadLock,
  regenerateTotpBackupCodes,
  setPasswordUnlockEnabled,
  setPattern,
  setTotpProvider,
  setVerifiedContact,
  verifyTotpOrBackup,
  type AppLockRecord,
  type TotpProvider,
} from '../lib/applock'
import {
  SUPPORT_SENDER_EMAIL,
  fetchDeliveryStatus,
  normalizeIranPhoneClient,
  sendOtpCode,
  verifyOtpCode,
  type DeliveryStatus,
  type OtpChannel,
} from '../lib/authOtpClient'
import { generateQrSvgDataUrl } from '../lib/qrSvg'
import {
  buildOtpAuthUri,
  formatSecretForDisplay,
  generateTotpSecret,
  normalizeDigits,
  verifyTotpCode,
} from '../lib/totp'
import { notifyUser } from '../lib/sync'

interface SecuritySettingsCardsProps {
  lock: AppLockRecord
  accountEmail?: string
  onLockChange: (next: AppLockRecord) => void
  onInfo: (message: string | null) => void
}

export function SecuritySettingsCards({
  lock,
  accountEmail,
  onLockChange,
  onInfo,
}: SecuritySettingsCardsProps) {
  const passwordEnabled = isPasswordUnlockEnabled(lock)
  const bioActive = isBiometricActive(lock)
  const pinActive = Boolean(lock.pinHash)
  const patternActive = Boolean(lock.patternHash)
  const totpActive = isTotpActive(lock)

  // Pattern setup state
  const [patternStep, setPatternStep] = useState<'idle' | 'draw' | 'confirm'>('idle')
  const [draftPattern, setDraftPattern] = useState<number[]>([])
  const [firstPattern, setFirstPattern] = useState<string>('')
  const [patternStatus, setPatternStatus] = useState<'idle' | 'error' | 'success'>('idle')

  // Authenticator (Google / Microsoft TOTP) setup state — strictly for password recovery
  const currentTotpProvider = getTotpProvider(lock)
  const currentTotpLabel = getTotpProviderLabel(currentTotpProvider)
  const [selectedTotpProvider, setSelectedTotpProvider] = useState<TotpProvider>(currentTotpProvider)
  const [totpSetupSecret, setTotpSetupSecret] = useState<string | null>(null)
  const [totpQrUrl, setTotpQrUrl] = useState<string | null>(null)
  const [totpOtpAuthUri, setTotpOtpAuthUri] = useState<string>('')
  const [totpVerifyInput, setTotpVerifyInput] = useState('')
  const [totpBusy, setTotpBusy] = useState(false)
  const [totpError, setTotpError] = useState<string | null>(null)
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null)
  const [disableTotpOpen, setDisableTotpOpen] = useState(false)
  const [disableTotpCode, setDisableTotpCode] = useState('')

  // Recovery contact verification state
  const [deliveryStatus, setDeliveryStatus] = useState<DeliveryStatus | null>(null)
  const [deliveryStatusFailed, setDeliveryStatusFailed] = useState(false)
  const [contactChannel, setContactChannel] = useState<OtpChannel>('email')
  const [contactValue, setContactValue] = useState(() => accountEmail || lock.verifiedEmail || '')
  const [contactOtpSentTo, setContactOtpSentTo] = useState<string | null>(null)
  const [contactOtpCode, setContactOtpCode] = useState('')
  const [contactBusy, setContactBusy] = useState(false)
  const [contactCooldown, setContactCooldown] = useState(0)
  const [contactFeedback, setContactFeedback] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)

  const smsEnabled = Boolean(deliveryStatus?.smsConfigured)

  useEffect(() => {
    void fetchDeliveryStatus().then((st) => {
      if (st) {
        setDeliveryStatus(st)
        setDeliveryStatusFailed(false)
      } else {
        setDeliveryStatusFailed(true)
      }
    })
  }, [])

  useEffect(() => {
    if (contactCooldown <= 0) return
    const id = window.setTimeout(() => setContactCooldown((c) => Math.max(0, c - 1)), 1000)
    return () => window.clearTimeout(id)
  }, [contactCooldown])

  useEffect(() => {
    if (!smsEnabled && contactChannel === 'sms') {
      setContactChannel('email')
      setContactOtpSentTo(null)
      setContactOtpCode('')
    }
  }, [smsEnabled, contactChannel])

  const activeLabels = [
    bioActive ? 'اثر انگشت / چهره' : null,
    pinActive ? 'پین عددی' : null,
    patternActive ? 'الگو' : null,
    passwordEnabled ? 'رمز عبور حساب' : null,
  ].filter(Boolean) as string[]

  async function togglePasswordUnlock() {
    if (passwordEnabled) {
      const hasOther = bioActive || pinActive || patternActive
      if (!hasOther) {
        const ok = await showConfirm({
          title: 'غیرفعال‌سازی کامل قفل ورود؟',
          message:
            'با غیرفعال کردن رمز عبور و نبود روش دیگر، حساب‌یار بدون درخواست رمز مستقیماً باز می‌شود. هر کسی که به این دستگاه دسترسی داشته باشد می‌تواند اطلاعات شما را ببیند.',
          confirmLabel: 'بله، غیرفعال شود',
          tone: 'danger',
        })
        if (!ok) return
      }
      setPasswordUnlockEnabled(false)
      onLockChange(loadLock())
      onInfo(
        hasOther
          ? 'ورود با رمز عبور از صفحه لاگین مخفی شد. فقط روش‌های فعال دیگر نمایش داده می‌شوند.'
          : 'قفل ورود به برنامه به‌طور کامل غیرفعال شد.',
      )
      notifyUser('ورود با رمز عبور غیرفعال شد')
    } else {
      setPasswordUnlockEnabled(true)
      onLockChange(loadLock())
      onInfo('ورود با رمز عبور حساب دوباره در صفحه ورود فعال شد.')
      notifyUser('ورود با رمز عبور فعال شد')
    }
  }

  function handlePatternRelease(next: number[]) {
    if (next.length < 4) {
      setPatternStatus('error')
      onInfo('الگو باید حداقل ۴ نقطه را به هم وصل کند.')
      window.setTimeout(() => {
        setDraftPattern([])
        setPatternStatus('idle')
      }, 360)
      return
    }
    const serialized = next.join('-')
    if (patternStep === 'draw') {
      setFirstPattern(serialized)
      setPatternStatus('success')
      window.setTimeout(() => {
        setDraftPattern([])
        setPatternStatus('idle')
        setPatternStep('confirm')
      }, 220)
      return
    }
    if (patternStep === 'confirm') {
      if (serialized !== firstPattern) {
        setPatternStatus('error')
        onInfo('الگوی تکرار شده با الگوی اول یکسان نیست. دوباره تلاش کنید.')
        window.setTimeout(() => {
          setDraftPattern([])
          setPatternStatus('idle')
        }, 360)
        return
      }
      void setPattern(serialized).then(() => {
        setPatternStatus('success')
        onLockChange(loadLock())
        window.setTimeout(() => {
          setPatternStep('idle')
          setDraftPattern([])
          setFirstPattern('')
          setPatternStatus('idle')
        }, 250)
        onInfo('ورود با الگو با موفقیت ثبت و فعال شد.')
        notifyUser('الگوی ورود فعال شد')
      })
    }
  }

  function startTotpSetup(provider: TotpProvider = selectedTotpProvider) {
    setSelectedTotpProvider(provider)
    setTotpError(null)
    setBackupCodes(null)
    const secret = generateTotpSecret(20)
    const label = accountEmail || lock.verifiedEmail || lock.verifiedPhone || 'HesabYar User'
    const uri = buildOtpAuthUri({ secret, accountName: label, issuer: 'HesabYar' })
    setTotpSetupSecret(secret)
    setTotpOtpAuthUri(uri)
    setTotpQrUrl(generateQrSvgDataUrl(uri, 3))
    setTotpVerifyInput('')
  }

  async function confirmTotpSetup() {
    if (!totpSetupSecret) return
    setTotpError(null)
    setTotpBusy(true)
    try {
      const check = await verifyTotpCode({ secret: totpSetupSecret, code: totpVerifyInput })
      if (!check.ok) {
        setTotpError('کد ۶ رقمی واردشده صحیح نیست. ساعت گوشی را بررسی کرده و کد لحظه‌ای اپلیکیشن را وارد کنید.')
        return
      }
      const label = accountEmail || lock.verifiedEmail || lock.verifiedPhone || 'HesabYar User'
      const providerLabel = getTotpProviderLabel(selectedTotpProvider)
      const codes = await enableTotp(totpSetupSecret, label, selectedTotpProvider)
      setBackupCodes(codes)
      setTotpSetupSecret(null)
      setTotpQrUrl(null)
      setTotpVerifyInput('')
      onLockChange(loadLock())
      onInfo(`${providerLabel} برای بازیابی رمز عبور فعال شد. کدهای پشتیبان یک‌بارمصرف را ذخیره کنید.`)
      notifyUser(`${providerLabel} فعال شد`)
    } finally {
      setTotpBusy(false)
    }
  }

  async function handleDisableTotp() {
    setTotpError(null)
    setTotpBusy(true)
    try {
      const check = await verifyTotpOrBackup(disableTotpCode)
      if (!check.ok) {
        setTotpError('کد تأیید یا کد پشتیبان نادرست است.')
        return
      }
      disableTotp()
      setDisableTotpOpen(false)
      setDisableTotpCode('')
      setBackupCodes(null)
      onLockChange(loadLock())
      onInfo('Google Authenticator غیرفعال شد.')
      notifyUser('Google Authenticator غیرفعال شد')
    } finally {
      setTotpBusy(false)
    }
  }

  async function handleSendContactOtp() {
    onInfo(null)
    setContactFeedback(null)
    const raw = contactValue.trim()
    if (contactChannel === 'email' && !raw.includes('@')) {
      const msg = 'نشانی ایمیل معتبر وارد کنید.'
      setContactFeedback({ kind: 'error', text: msg })
      onInfo(msg)
      return
    }
    if (contactChannel === 'sms' && !normalizeIranPhoneClient(raw)) {
      const msg = 'شماره موبایل معتبر وارد کنید (مثال: 09123456789).'
      setContactFeedback({ kind: 'error', text: msg })
      onInfo(msg)
      return
    }
    setContactBusy(true)
    try {
      const res = await sendOtpCode({ channel: contactChannel, purpose: 'verify_contact', destination: raw })
      if (!res.ok) {
        setContactFeedback({ kind: 'error', text: res.error })
        onInfo(res.error)
        return
      }
      setContactOtpSentTo(res.maskedDestination)
      setContactCooldown(res.resendAfterSec)
      const msg =
        contactChannel === 'email'
          ? `کد تأیید از ${SUPPORT_SENDER_EMAIL} به ${res.maskedDestination} ارسال شد. لطفاً صندوق ورودی یا پوشه Spam را بررسی کنید.`
          : `کد تأیید پیامکی به ${res.maskedDestination} ارسال شد.`
      setContactFeedback({ kind: 'info', text: msg })
      onInfo(msg)
    } finally {
      setContactBusy(false)
    }
  }

  async function handleVerifyContactOtp() {
    setContactFeedback(null)
    setContactBusy(true)
    try {
      const res = await verifyOtpCode({
        channel: contactChannel,
        purpose: 'verify_contact',
        destination: contactValue.trim(),
        code: normalizeDigits(contactOtpCode),
      })
      if (!res.ok) {
        setContactFeedback({ kind: 'error', text: res.error })
        onInfo(res.error)
        return
      }
      setVerifiedContact(contactChannel, res.destination)
      onLockChange(loadLock())
      setContactOtpSentTo(null)
      setContactOtpCode('')
      setContactCooldown(0)
      const msg = contactChannel === 'email' ? 'ایمیل بازیابی با موفقیت تأیید و ثبت شد.' : 'شماره موبایل بازیابی با موفقیت تأیید و ثبت شد.'
      setContactFeedback({ kind: 'info', text: msg })
      onInfo(msg)
      notifyUser('اطلاعات بازیابی تأیید شد')
    } finally {
      setContactBusy(false)
    }
  }

  async function copyText(text: string, msg: string) {
    try {
      await navigator.clipboard.writeText(text)
      notifyUser(msg)
    } catch {
      notifyUser('کپی خودکار انجام نشد؛ به‌صورت دستی کپی کنید')
    }
  }

  return (
    <>
      {/* 0. Login Mode & Password Toggle */}
      <section className="lg settings-block" style={{ marginTop: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              className="settings-nav-icon-wrap"
              style={{
                background: activeLabels.length > 0 ? 'rgba(13, 148, 136, 0.14)' : 'rgba(148, 163, 184, 0.18)',
                color: activeLabels.length > 0 ? 'var(--hy-teal)' : 'var(--hy-text-secondary)',
              }}
            >
              🛡️
            </div>
            <div>
              <h2 style={{ fontSize: 14, fontWeight: 800, margin: 0 }}>ورود با رمز عبور حساب</h2>
              <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                {passwordEnabled
                  ? 'گزینه رمز عبور در صفحه ورود نمایش داده می‌شود'
                  : 'غیرفعال — گزینه رمز عبور در صفحه ورود مخفی است'}
              </div>
            </div>
          </div>
          <span className={`badge ${passwordEnabled ? 'ok' : 'pending'}`}>
            {passwordEnabled ? 'فعال' : 'غیرفعال'}
          </span>
        </div>

        <div className="sec-active-methods">
          <div className="sec-active-title">روش‌های فعال در صفحه ورود:</div>
          {activeLabels.length > 0 ? (
            <div className="sec-chip-row">
              {activeLabels.map((lbl) => (
                <span key={lbl} className="sec-method-chip">✓ {lbl}</span>
              ))}
            </div>
          ) : (
            <div className="sec-open-note">
              هیچ قفل ورودی فعال نیست؛ هنگام باز کردن اپ، حساب‌یار مستقیماً نمایش داده می‌شود.
            </div>
          )}
        </div>

        <button
          className={passwordEnabled ? 'home-pill ghost' : 'cta-confirm'}
          type="button"
          style={{
            width: '100%',
            height: 42,
            marginTop: 10,
            justifyContent: 'center',
            ...(passwordEnabled ? { color: '#f87171' } : {}),
          }}
          onClick={() => void togglePasswordUnlock()}
        >
          {passwordEnabled ? 'غیرفعال‌سازی ورود با رمز عبور' : 'فعال‌سازی ورود با رمز عبور'}
        </button>
      </section>

      {/* Pattern Lock Setup & Disable */}
      <section className="lg settings-block" style={{ marginTop: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              className="settings-nav-icon-wrap"
              style={{
                background: patternActive ? 'rgba(16, 185, 129, 0.14)' : undefined,
                color: patternActive ? 'var(--hy-income)' : 'var(--hy-teal)',
              }}
            >
              ⠿
            </div>
            <div>
              <h2 style={{ fontSize: 14, fontWeight: 800, margin: 0 }}>ورود با الگو (Pattern)</h2>
              <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                {patternActive
                  ? 'الگوی ورود فعال است و در صفحه لاگین نمایش داده می‌شود'
                  : 'غیرفعال — در صفحه ورود نمایش داده نمی‌شود'}
              </div>
            </div>
          </div>
          <span className={`badge ${patternActive ? 'ok' : 'pending'}`}>
            {patternActive ? 'فعال' : 'غیرفعال'}
          </span>
        </div>

        {patternStep !== 'idle' ? (
          <div className="sec-pattern-box">
            <p className="sheet-sub" style={{ margin: '0 0 8px', textAlign: 'center', fontWeight: 700 }}>
              {patternStep === 'draw'
                ? 'الگوی جدید خود را رسم کنید (حداقل ۴ نقطه)'
                : 'برای تأیید، همان الگو را دوباره رسم کنید'}
            </p>
            <PatternLock
              value={draftPattern}
              onChange={setDraftPattern}
              onRelease={handlePatternRelease}
              status={patternStatus}
            />
            <button
              className="home-pill ghost"
              type="button"
              style={{ width: '100%', height: 38, justifyContent: 'center', marginTop: 10 }}
              onClick={() => {
                setPatternStep('idle')
                setDraftPattern([])
                setFirstPattern('')
                setPatternStatus('idle')
              }}
            >
              انصراف
            </button>
          </div>
        ) : patternActive ? (
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button
              className="home-pill ghost"
              type="button"
              style={{ flex: 1, height: 40, justifyContent: 'center' }}
              onClick={() => {
                setPatternStep('draw')
                setDraftPattern([])
                setFirstPattern('')
              }}
            >
              تغییر الگو
            </button>
            <button
              className="home-pill ghost"
              type="button"
              style={{ flex: 1, height: 40, justifyContent: 'center', color: '#f87171' }}
              onClick={() => {
                clearPattern()
                onLockChange(loadLock())
                onInfo('الگوی ورود غیرفعال شد و دیگر در صفحه لاگین نمایش داده نمی‌شود.')
                notifyUser('الگوی ورود حذف شد')
              }}
            >
              🗑️ حذف الگو
            </button>
          </div>
        ) : (
          <button
            className="cta-confirm"
            type="button"
            style={{ width: '100%', height: 42, justifyContent: 'center', marginTop: 6 }}
            onClick={() => {
              setPatternStep('draw')
              setDraftPattern([])
              setFirstPattern('')
            }}
          >
            تعریف و فعال‌سازی الگو
          </button>
        )}
      </section>

      {/* Authenticator (Google / Microsoft TOTP) — strictly for Password Recovery */}
      <section className="lg settings-block" style={{ marginTop: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              className="settings-nav-icon-wrap"
              style={{
                background: totpActive ? 'rgba(16, 185, 129, 0.14)' : undefined,
                color: totpActive ? 'var(--hy-income)' : 'var(--hy-teal)',
              }}
            >
              📲
            </div>
            <div>
              <h2 style={{ fontSize: 14, fontWeight: 800, margin: 0 }}>اپلیکیشن احراز هویت (کد بازیابی)</h2>
              <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                {totpActive
                  ? `متصل به ${currentTotpLabel} — فقط برای بازیابی رمز عبور (جایگزین ایمیل)`
                  : 'انتخاب بین Google Authenticator یا Microsoft Authenticator جهت بازیابی رمز عبور'}
              </div>
            </div>
          </div>
          <span className={`badge ${totpActive ? 'ok' : 'pending'}`}>
            {totpActive ? 'فعال' : 'غیرفعال'}
          </span>
        </div>

        {totpError ? (
          <div className="auth-alert is-error" style={{ marginBottom: 10 }}>
            <span>{totpError}</span>
          </div>
        ) : null}

        {backupCodes ? (
          <div className="sec-backup-box">
            <div style={{ fontSize: 12.5, fontWeight: 800, marginBottom: 6 }}>
              کدهای پشتیبان یک‌بارمصرف (حتماً ذخیره کنید)
            </div>
            <p className="sheet-sub" style={{ fontSize: 11, margin: '0 0 8px', lineHeight: 1.6 }}>
              اگر زمانی به {currentTotpLabel} دسترسی نداشتید، هر کدام از این کدها فقط یک‌بار برای بازیابی رمز عبور قابل استفاده هستند.
            </p>
            <div className="sec-backup-grid" dir="ltr">
              {backupCodes.map((c) => (
                <code key={c} className="sec-backup-code tabular-nums">{c}</code>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <button
                type="button"
                className="cta-confirm"
                style={{ flex: 1, height: 38 }}
                onClick={() => void copyText(backupCodes.join('\n'), 'تمام کدهای پشتیبان کپی شدند')}
              >
                کپی همه کدها
              </button>
              <button
                type="button"
                className="home-pill ghost"
                style={{ height: 38, padding: '0 14px' }}
                onClick={() => setBackupCodes(null)}
              >
                بستن
              </button>
            </div>
          </div>
        ) : null}

        {!totpActive && !totpSetupSecret ? (
          <div style={{ marginTop: 6 }}>
            <div className="seg" role="radiogroup" aria-label="انتخاب اپلیکیشن احراز هویت" style={{ marginBottom: 10 }}>
              <button
                type="button"
                role="radio"
                aria-checked={selectedTotpProvider === 'google'}
                className={`seg-btn${selectedTotpProvider === 'google' ? ' active' : ''}`}
                onClick={() => setSelectedTotpProvider('google')}
              >
                Google Authenticator
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={selectedTotpProvider === 'microsoft'}
                className={`seg-btn${selectedTotpProvider === 'microsoft' ? ' active' : ''}`}
                onClick={() => setSelectedTotpProvider('microsoft')}
              >
                Microsoft Authenticator
              </button>
            </div>
            <button
              className="cta-confirm"
              type="button"
              style={{ width: '100%', height: 42, justifyContent: 'center' }}
              onClick={() => startTotpSetup(selectedTotpProvider)}
            >
              اتصال به {getTotpProviderLabel(selectedTotpProvider)}
            </button>
          </div>
        ) : null}

        {!totpActive && totpSetupSecret ? (
          <div className="sec-totp-setup">
            <div className="seg" role="radiogroup" aria-label="اپلیکیشن احراز هویت" style={{ marginBottom: 10 }}>
              <button
                type="button"
                role="radio"
                aria-checked={selectedTotpProvider === 'google'}
                className={`seg-btn${selectedTotpProvider === 'google' ? ' active' : ''}`}
                onClick={() => setSelectedTotpProvider('google')}
              >
                Google Authenticator
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={selectedTotpProvider === 'microsoft'}
                className={`seg-btn${selectedTotpProvider === 'microsoft' ? ' active' : ''}`}
                onClick={() => setSelectedTotpProvider('microsoft')}
              >
                Microsoft Authenticator
              </button>
            </div>
            <p className="sheet-sub" style={{ fontSize: 11.5, lineHeight: 1.7, margin: '0 0 10px' }}>
              ۱. اپلیکیشن <strong>{getTotpProviderLabel(selectedTotpProvider)}</strong> را باز کنید و کد QR زیر را اسکن کنید (هر دو اپلیکیشن از یک کد استاندارد آفلاین پشتیبانی می‌کنند):
            </p>
            {totpQrUrl ? (
              <div className="sec-qr-frame">
                <img src={totpQrUrl} alt={`کد QR برای ${getTotpProviderLabel(selectedTotpProvider)}`} width={180} height={180} />
              </div>
            ) : null}

            <div className="sec-secret-row">
              <code dir="ltr" className="tabular-nums">{formatSecretForDisplay(totpSetupSecret)}</code>
              <button
                type="button"
                className="home-pill ghost"
                style={{ height: 30, padding: '0 10px', fontSize: 11.5 }}
                onClick={() => void copyText(totpSetupSecret, 'کلید مخفی کپی شد')}
              >
                کپی کلید
              </button>
            </div>

            <a
              href={totpOtpAuthUri}
              className="sec-deep-link"
            >
              باز کردن مستقیم در {getTotpProviderLabel(selectedTotpProvider)}
            </a>

            <div className="field-stack" style={{ marginTop: 12 }}>
              <input
                className="field-input"
                type="text"
                inputMode="numeric"
                maxLength={6}
                dir="ltr"
                placeholder="۲. کد ۶ رقمی انگلیسی نمایش‌داده‌شده در اپ"
                style={{ textAlign: 'center', letterSpacing: 4, fontWeight: 800 }}
                value={totpVerifyInput}
                onChange={(e) => setTotpVerifyInput(normalizeDigits(e.target.value).slice(0, 6))}
              />
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="cta-confirm"
                  disabled={totpBusy || totpVerifyInput.length !== 6}
                  style={{ flex: 1, height: 42 }}
                  onClick={() => void confirmTotpSetup()}
                >
                  {totpBusy ? 'در حال تأیید…' : 'تأیید و فعال‌سازی'}
                </button>
                <button
                  type="button"
                  className="home-pill ghost"
                  style={{ height: 42, padding: '0 14px' }}
                  onClick={() => {
                    setTotpSetupSecret(null)
                    setTotpQrUrl(null)
                    setTotpVerifyInput('')
                    setTotpError(null)
                  }}
                >
                  انصراف
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {totpActive && !disableTotpOpen ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
            <div className="seg" role="radiogroup" aria-label="اپلیکیشن متصل">
              <button
                type="button"
                role="radio"
                aria-checked={currentTotpProvider === 'google'}
                className={`seg-btn${currentTotpProvider === 'google' ? ' active' : ''}`}
                onClick={() => {
                  setTotpProvider('google')
                  onLockChange(loadLock())
                  notifyUser('Google Authenticator انتخاب شد')
                }}
              >
                Google Authenticator
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={currentTotpProvider === 'microsoft'}
                className={`seg-btn${currentTotpProvider === 'microsoft' ? ' active' : ''}`}
                onClick={() => {
                  setTotpProvider('microsoft')
                  onLockChange(loadLock())
                  notifyUser('Microsoft Authenticator انتخاب شد')
                }}
              >
                Microsoft Authenticator
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="home-pill ghost"
                type="button"
                style={{ flex: 1, height: 40, justifyContent: 'center' }}
                onClick={() => {
                  void regenerateTotpBackupCodes().then((codes) => {
                    setBackupCodes(codes)
                    onLockChange(loadLock())
                    notifyUser('کدهای پشتیبان جدید ساخته شد')
                  })
                }}
              >
                تولید کد پشتیبان جدید
              </button>
              <button
                className="home-pill ghost"
                type="button"
                style={{ flex: 1, height: 40, justifyContent: 'center', color: '#f87171' }}
                onClick={() => {
                  setDisableTotpOpen(true)
                  setTotpError(null)
                }}
              >
                غیرفعال‌سازی
              </button>
            </div>
          </div>
        ) : null}

        {totpActive && disableTotpOpen ? (
          <div className="field-stack" style={{ marginTop: 10 }}>
            <input
              className="field-input"
              type="text"
              dir="ltr"
              maxLength={9}
              placeholder="کد ۶ رقمی Authenticator یا کد پشتیبان"
              value={disableTotpCode}
              onChange={(e) => setDisableTotpCode(e.target.value.toUpperCase().slice(0, 9))}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="home-pill ghost"
                style={{ flex: 1, height: 40, justifyContent: 'center', color: '#f87171' }}
                disabled={totpBusy || disableTotpCode.trim().length < 6}
                onClick={() => void handleDisableTotp()}
              >
                تأیید حذف
              </button>
              <button
                type="button"
                className="home-pill ghost"
                style={{ height: 40, padding: '0 14px' }}
                onClick={() => {
                  setDisableTotpOpen(false)
                  setDisableTotpCode('')
                  setTotpError(null)
                }}
              >
                انصراف
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {/* Recovery Contact Verification (Email from sma12125@gmail.com; SMS shown only when configured) */}
      <section className="lg settings-block" style={{ marginTop: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <div className="settings-nav-icon-wrap">📩</div>
          <div>
            <h2 style={{ fontSize: 14, fontWeight: 800, margin: 0 }}>
              {smsEnabled ? 'تأیید ایمیل و شماره موبایل بازیابی' : 'تأیید ایمیل بازیابی'}
            </h2>
            <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
              فرستنده رسمی کد ایمیل: <span dir="ltr">{SUPPORT_SENDER_EMAIL}</span>
            </div>
          </div>
        </div>

        {deliveryStatus ? (
          <div className="sec-chip-row" style={{ marginBottom: 10 }}>
            <span className={`badge ${deliveryStatus.emailConfigured ? 'ok' : 'pending'}`}>
              {deliveryStatus.emailConfigured ? '✓ ارسال ایمیل آماده است' : 'ارسال ایمیل: در انتظار تنظیم سرور'}
            </span>
            <span className={`badge ${deliveryStatus.cloudAdminConfigured ? 'ok' : 'pending'}`}>
              {deliveryStatus.cloudAdminConfigured ? '✓ تغییر مستقیم رمز ابری آماده است' : 'تغییر مستقیم رمز ابری: در انتظار کلید سرور'}
            </span>
          </div>
        ) : deliveryStatusFailed ? (
          <div className="auth-alert is-warn" style={{ marginBottom: 10 }}>
            <span>ارتباط با سرور ارسال کد برقرار نشد. مطمئن شوید برنامه را از آدرس اصلی سرور باز کرده‌اید.</span>
          </div>
        ) : null}

        <div className="sec-contact-summary">
          <div>
            <span className="sec-contact-lbl">ایمیل بازیابی حساب:</span>{' '}
            <strong dir="ltr">{lock.verifiedEmail || accountEmail || 'ایمیل حساب کاربری'}</strong>
          </div>
          {smsEnabled || lock.verifiedPhone ? (
            <div>
              <span className="sec-contact-lbl">موبایل بازیابی:</span>{' '}
              <strong dir="ltr" className="tabular-nums">{lock.verifiedPhone || 'ثبت نشده'}</strong>
            </div>
          ) : null}
          <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 4, lineHeight: 1.7 }}>
            نیازی به ثبت دستی نیست؛ در بخش «فراموشی رمز عبور»، کد ۶ رقمی انگلیسی مستقیم از <span dir="ltr">{SUPPORT_SENDER_EMAIL}</span> به ایمیل حساب شما ارسال می‌شود.
          </div>
        </div>

        {smsEnabled ? (
          <div className="seg" style={{ marginTop: 10 }}>
            <button
              type="button"
              className={`seg-btn${contactChannel === 'email' ? ' active' : ''}`}
              onClick={() => {
                setContactChannel('email')
                setContactOtpSentTo(null)
                setContactOtpCode('')
              }}
            >
              تأیید ایمیل
            </button>
            <button
              type="button"
              className={`seg-btn${contactChannel === 'sms' ? ' active' : ''}`}
              onClick={() => {
                setContactChannel('sms')
                setContactOtpSentTo(null)
                setContactOtpCode('')
              }}
            >
              تأیید موبایل (SMS)
            </button>
          </div>
        ) : null}

        {contactFeedback ? (
          <div
            className={`auth-alert ${contactFeedback.kind === 'error' ? 'is-error' : 'is-info'}`}
            style={{ marginTop: 10 }}
            role={contactFeedback.kind === 'error' ? 'alert' : undefined}
          >
            <span>{contactFeedback.text}</span>
          </div>
        ) : null}

        <div className="field-stack" style={{ marginTop: 10 }}>
          <input
            className="field-input"
            type={contactChannel === 'email' ? 'email' : 'tel'}
            dir="ltr"
            disabled={Boolean(contactOtpSentTo)}
            placeholder={contactChannel === 'email' ? 'example@gmail.com' : '09123456789'}
            value={contactValue}
            onChange={(e) =>
              setContactValue(
                contactChannel === 'email' ? e.target.value : normalizeDigits(e.target.value).slice(0, 11),
              )
            }
          />
          {!contactOtpSentTo ? (
            <button
              type="button"
              className="cta-confirm"
              disabled={contactBusy || contactCooldown > 0}
              style={{ height: 40 }}
              onClick={() => void handleSendContactOtp()}
            >
              {contactBusy
                ? 'در حال ارسال…'
                : contactCooldown > 0
                  ? `ارسال مجدد (${contactCooldown}ث)`
                  : contactChannel === 'email'
                    ? 'ارسال کد به ایمیل'
                    : 'ارسال کد پیامکی'}
            </button>
          ) : (
            <>
              <input
                className="field-input"
                type="text"
                inputMode="numeric"
                maxLength={6}
                dir="ltr"
                placeholder="کد ۶ رقمی دریافت‌شده"
                value={contactOtpCode}
                onChange={(e) => setContactOtpCode(normalizeDigits(e.target.value).slice(0, 6))}
              />
              <button
                type="button"
                className="cta-confirm"
                disabled={contactBusy || contactOtpCode.length !== 6}
                style={{ height: 40 }}
                onClick={() => void handleVerifyContactOtp()}
              >
                {contactBusy ? 'در حال تأیید…' : 'تأیید و ثبت نهایی'}
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="home-pill ghost"
                  disabled={contactBusy || contactCooldown > 0}
                  style={{ flex: 1, height: 36, justifyContent: 'center' }}
                  onClick={() => void handleSendContactOtp()}
                >
                  {contactCooldown > 0 ? `ارسال مجدد (${contactCooldown}ث)` : 'ارسال مجدد کد'}
                </button>
                <button
                  type="button"
                  className="home-pill ghost"
                  style={{ height: 36, padding: '0 14px' }}
                  onClick={() => {
                    setContactOtpSentTo(null)
                    setContactOtpCode('')
                    setContactFeedback(null)
                  }}
                >
                  تغییر ایمیل
                </button>
              </div>
            </>
          )}
        </div>
      </section>
    </>
  )
}
