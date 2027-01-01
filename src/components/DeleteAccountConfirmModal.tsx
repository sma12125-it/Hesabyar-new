import { useEffect, useState } from 'react'
import {
  clearDeletionTokenFromUrl,
  confirmOnlineAccountDeletion,
  inspectDeletionToken,
  takeDeletionTokenFromUrl,
} from '../lib/accountDelete'
import { AppIcon } from './AppIcon'

export function DeleteAccountConfirmModal() {
  const [token, setToken] = useState<string | null>(() => takeDeletionTokenFromUrl())
  const [loading, setLoading] = useState(Boolean(token))
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleted, setDeleted] = useState(false)

  useEffect(() => {
    if (!token) return
    let cancelled = false
    setLoading(true)
    setError(null)
    void inspectDeletionToken(token).then((res) => {
      if (cancelled) return
      setLoading(false)
      if (!res.ok) {
        setError(res.error)
      } else {
        setEmail(res.email)
      }
    })
    return () => {
      cancelled = true
    }
  }, [token])

  if (!token) return null

  function handleDismiss() {
    clearDeletionTokenFromUrl()
    setToken(null)
    if (deleted) {
      window.location.reload()
    }
  }

  async function handleConfirm() {
    if (!token) return
    setBusy(true)
    setError(null)
    try {
      const res = await confirmOnlineAccountDeletion(token)
      if (!res.ok) {
        setError(res.error)
        return
      }
      setDeleted(true)
      clearDeletionTokenFromUrl()
      window.setTimeout(() => {
        window.location.reload()
      }, 1500)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="hy-onboard-backdrop" role="dialog" aria-modal="true" aria-labelledby="hy-del-title" dir="rtl">
      <div className="hy-onboard-card" style={{ maxWidth: 440, gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: deleted ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)',
              color: deleted ? '#059669' : '#dc2626',
              flexShrink: 0,
            }}
          >
            <AppIcon name={deleted ? 'check' : 'trash'} size={20} />
          </div>
          <div>
            <h2 id="hy-del-title" style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
              {deleted ? 'حساب کاربری حذف شد' : 'تأیید نهایی حذف حساب کاربری'}
            </h2>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--hy-text-secondary)' }}>
              {deleted ? 'انتقال به صفحه ورود…' : 'لینک تأیید ارسال‌شده از ایمیل ادمین'}
            </p>
          </div>
        </div>

        {loading ? (
          <p style={{ margin: '8px 0', fontSize: 13, color: 'var(--hy-text-secondary)', textAlign: 'center' }}>
            در حال بررسی اعتبار لینک تأیید…
          </p>
        ) : deleted ? (
          <p style={{ margin: '4px 0', fontSize: 13, lineHeight: 1.85, color: 'var(--hy-text)' }}>
            حساب کاربری <strong dir="ltr">{email}</strong> و تمام اطلاعات آن با موفقیت و به‌صورت دائمی حذف شدند.
          </p>
        ) : error ? (
          <>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 12,
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#dc2626',
                fontSize: 12.5,
                lineHeight: 1.8,
              }}
            >
              {error}
            </div>
            <button type="button" className="home-pill ghost" onClick={handleDismiss} style={{ width: '100%', minHeight: 42, justifyContent: 'center' }}>
              بستن
            </button>
          </>
        ) : (
          <>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.85, color: 'var(--hy-text)' }}>
              آیا مطمئن هستید که می‌خواهید حساب کاربری <strong dir="ltr">{email}</strong> و تمام اطلاعات ذخیره‌شده روی دیتابیس آنلاین و این دستگاه را برای همیشه حذف کنید؟
            </p>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 12,
                background: 'rgba(239, 68, 68, 0.08)',
                border: '1px solid rgba(239, 68, 68, 0.25)',
                color: '#b91c1c',
                fontSize: 12,
                lineHeight: 1.75,
              }}
            >
              این عملیات غیرقابل بازگشت است و پس از تأیید، امکان بازیابی اطلاعات وجود نخواهد داشت.
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirm()}
                style={{
                  flex: 1.3,
                  minHeight: 42,
                  borderRadius: 12,
                  border: 'none',
                  background: '#dc2626',
                  color: '#ffffff',
                  fontFamily: 'inherit',
                  fontSize: 13,
                  fontWeight: 800,
                  cursor: busy ? 'wait' : 'pointer',
                }}
              >
                {busy ? 'در حال حذف دائمی…' : 'تأیید و حذف دائمی حساب'}
              </button>
              <button
                type="button"
                className="home-pill ghost"
                disabled={busy}
                onClick={handleDismiss}
                style={{ flex: 0.7, minHeight: 42, justifyContent: 'center' }}
              >
                انصراف
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
