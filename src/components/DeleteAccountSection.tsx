import { useState } from 'react'
import { hasPasswordVerifier } from '../lib/account'
import {
  deleteLocalAccountWithPassword,
  requestOnlineAccountDeletion,
} from '../lib/accountDelete'
import { DEMO_ACCOUNT_ID, getActiveAccountId } from '../lib/accountRegistry'
import { SUPPORT_SENDER_EMAIL } from '../lib/authOtpClient'
import { loadSession, notifyUser } from '../lib/sync'
import { AppIcon } from './AppIcon'

export function DeleteAccountSection() {
  const isDemo = getActiveAccountId() === DEMO_ACCOUNT_ID
  const session = loadSession()
  const isOnline = Boolean(session?.accessToken)
  const needsPassword = hasPasswordVerifier()

  const [expanded, setExpanded] = useState(false)
  const [confirmedCheck, setConfirmedCheck] = useState(false)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  async function handleRequestOnlineDelete() {
    if (!confirmedCheck) {
      setError('لطفاً ابتدا تأیید کنید که از غیرقابل بازگشت بودن حذف حساب مطلع هستید.')
      return
    }
    setError(null)
    setSuccessMsg(null)
    setBusy(true)
    try {
      const res = await requestOnlineAccountDeletion()
      if (!res.ok) {
        setError(res.error)
        return
      }
      setSuccessMsg(
        `ایمیل تأیید حذف حساب از طرف ${res.senderEmail} به نشانی ${res.maskedEmail} ارسال شد. لطفاً ایمیل خود را باز کرده و روی لینک تأیید بزنید.`,
      )
      setExpanded(false)
      setConfirmedCheck(false)
      notifyUser('ایمیل تأیید حذف حساب ارسال شد')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteLocal() {
    if (!confirmedCheck) {
      setError('لطفاً ابتدا تأیید کنید که از غیرقابل بازگشت بودن حذف حساب مطلع هستید.')
      return
    }
    if (needsPassword && !password) {
      setError('لطفاً رمز عبور ورود خود را وارد کنید.')
      return
    }
    setError(null)
    setSuccessMsg(null)
    setBusy(true)
    try {
      const res = await deleteLocalAccountWithPassword(password)
      if (!res.ok) {
        setError(res.error)
        return
      }
      notifyUser('حساب کاربری محلی حذف شد')
      window.location.reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      className="lg settings-block"
      style={{
        marginTop: 14,
        borderColor: 'rgba(239, 68, 68, 0.35)',
        background: 'rgba(239, 68, 68, 0.04)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            className="settings-nav-icon-wrap"
            style={{
              background: 'rgba(239, 68, 68, 0.12)',
              color: '#dc2626',
            }}
            aria-hidden="true"
          >
            <AppIcon name="trash" size={18} />
          </div>
          <div>
            <h2 style={{ fontSize: 14, fontWeight: 800, margin: 0, color: '#dc2626' }}>حذف حساب کاربری</h2>
            <div style={{ fontSize: 11.5, color: 'var(--hy-text-secondary)', marginTop: 2, lineHeight: 1.6 }}>
              {isDemo
                ? 'حالت دمو قابل حذف نیست'
                : isOnline
                  ? `ارسال لینک تأیید حذف به ایمیل (${session?.email})`
                  : 'حذف کامل حساب محلی از این دستگاه با تأیید رمز عبور'}
            </div>
          </div>
        </div>
      </div>

      {error ? (
        <div
          className="banner error"
          style={{
            marginTop: 12,
            borderRadius: 12,
            padding: '10px 12px',
            fontSize: 12,
            lineHeight: 1.7,
          }}
        >
          <span>{error}</span>
        </div>
      ) : null}

      {successMsg ? (
        <div
          style={{
            marginTop: 12,
            borderRadius: 12,
            padding: '10px 12px',
            fontSize: 12,
            lineHeight: 1.8,
            background: 'rgba(16, 185, 129, 0.12)',
            border: '1px solid rgba(16, 185, 129, 0.3)',
            color: 'var(--hy-income, #059669)',
          }}
        >
          {successMsg}
        </div>
      ) : null}

      {!isDemo && !expanded ? (
        <button
          type="button"
          className="cat-mini danger"
          onClick={() => {
            setExpanded(true)
            setError(null)
            setConfirmedCheck(false)
            setPassword('')
          }}
          style={{
            width: '100%',
            minHeight: 40,
            marginTop: 12,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            fontWeight: 700,
          }}
        >
          <AppIcon name="trash" size={16} />
          <span>{isOnline ? 'درخواست حذف حساب ابری' : 'حذف حساب کاربری محلی'}</span>
        </button>
      ) : null}

      {!isDemo && expanded ? (
        <div
          style={{
            marginTop: 12,
            padding: '12px',
            borderRadius: 12,
            background: 'var(--hy-surface, rgba(255, 255, 255, 0.6))',
            border: '1px solid rgba(239, 68, 68, 0.28)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.8, color: 'var(--hy-text)' }}>
            {isOnline ? (
              <>
                برای امنیت شما، لینک تأیید حذف دائمی حساب کاربری از ایمیل رسمی ادمین (
                <strong dir="ltr">{SUPPORT_SENDER_EMAIL}</strong>) به نشانی{' '}
                <strong dir="ltr">{session?.email}</strong> ارسال می‌شود. حساب شما تنها پس از باز کردن لینک و تأیید نهایی حذف خواهد شد.
              </>
            ) : (
              'با حذف حساب محلی، تمام حساب‌ها، تراکنش‌ها، اقساط، چک‌ها و تنظیمات این حساب از روی این دستگاه به‌طور دائم پاک می‌شوند.'
            )}
          </p>

          {!isOnline && needsPassword ? (
            <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--hy-text)' }}>
                رمز ورود برای تأیید حذف:
              </span>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <input
                  className="field-input"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="current-password"
                  placeholder="رمز ورود حساب"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  style={{ width: '100%', paddingLeft: 42 }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'مخفی کردن رمز' : 'نمایش رمز'}
                  style={{
                    position: 'absolute',
                    left: 8,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--hy-text-secondary)',
                    cursor: 'pointer',
                    padding: 4,
                    display: 'inline-flex',
                  }}
                >
                  <AppIcon name={showPassword ? 'eyeOff' : 'eye'} size={16} />
                </button>
              </div>
            </label>
          ) : null}

          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: 12, lineHeight: 1.7, color: 'var(--hy-text)' }}>
            <input
              type="checkbox"
              checked={confirmedCheck}
              onChange={(e) => setConfirmedCheck(e.target.checked)}
              disabled={busy}
              style={{ marginTop: 4 }}
            />
            <span>می‌دانم حذف حساب کاربری غیرقابل بازگشت است و تمام اطلاعات من پاک خواهد شد.</span>
          </label>

          <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
            <button
              type="button"
              disabled={busy || !confirmedCheck}
              onClick={() => void (isOnline ? handleRequestOnlineDelete() : handleDeleteLocal())}
              style={{
                flex: 1.3,
                minHeight: 40,
                borderRadius: 12,
                border: 'none',
                background: busy || !confirmedCheck ? 'rgba(220, 38, 38, 0.45)' : '#dc2626',
                color: '#ffffff',
                fontFamily: 'inherit',
                fontSize: 12.5,
                fontWeight: 800,
                cursor: busy || !confirmedCheck ? 'not-allowed' : 'pointer',
              }}
            >
              {busy
                ? 'در حال انجام…'
                : isOnline
                  ? 'ارسال ایمیل تأیید حذف'
                  : 'تأیید و حذف دائمی حساب'}
            </button>
            <button
              type="button"
              className="home-pill ghost"
              disabled={busy}
              onClick={() => {
                setExpanded(false)
                setError(null)
                setPassword('')
                setConfirmedCheck(false)
              }}
              style={{ flex: 0.8, minHeight: 40, justifyContent: 'center' }}
            >
              انصراف
            </button>
          </div>
        </div>
      ) : null}
    </section>
  )
}
