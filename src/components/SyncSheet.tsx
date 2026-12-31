import { useState } from 'react'
import { generateRecoveryCode, logoutCompletely } from '../lib/account'
import { syncNow } from '../lib/cloudSync'
import {
  ensureSession,
  isOnlineSyncEnabled,
  loadSession,
  notifyUser,
  pullSnapshot,
  saveRecoveryCode,
  setOnlineSyncEnabled,
  type CloudSession,
} from '../lib/sync'
import { useExtras } from '../store/Extras'
import { WindowPopup } from './WindowPopup'

interface Payload {
  updatedAt: number
  accounts: unknown
  transactions: unknown
  plans: unknown
  items: unknown
  customCategories: unknown
  budgets: unknown
  goals: unknown
  investments?: unknown
  dongEvents?: unknown
  cheques: unknown
  debts: unknown
  reminders: unknown
  cardVault: unknown
  currencyUnit?: unknown
}

export function SyncSheet({
  onClose,
  onMinimize,
}: {
  onClose: () => void
  onMinimize?: () => void
}) {
  const extras = useExtras()
  const [session] = useState<CloudSession | null>(() => loadSession())
  const [onlineEnabled, setOnlineEnabled] = useState<boolean>(() => isOnlineSyncEnabled())
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [recoveryCode, setRecoveryCode] = useState('')

  async function makeRecoveryCode() {
    if (!session) return
    setError(null)
    try {
      const active = await ensureSession()
      if (!active) throw new Error('اول وارد حساب شوید')
      const code = generateRecoveryCode()
      await saveRecoveryCode(active, code)
      setRecoveryCode(code)
      setInfo('کد تازه ساخته شد. کد قبلی دیگر کار نمی‌کند.')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'کد ساخته نشد'
      setError(message)
      notifyUser(message)
    }
  }

  async function push() {
    if (!session) return
    setError(null)
    setBusy(true)
    try {
      if (!isOnlineSyncEnabled()) {
        setOnlineSyncEnabled(true)
        setOnlineEnabled(true)
      }
      const res = await syncNow({ force: true })
      if (res.status === 'blocked') {
        setError('نسخهٔ ابر اختلاف زیادی با این دستگاه دارد؛ از بخش پشتیبان‌گیری تنظیمات بررسی کنید.')
        return
      }
      if (res.status === 'signed-out') {
        throw new Error('برای ذخیرهٔ زنده، از تنظیمات وارد حساب ابری شوید')
      }
      setInfo(res.status === 'synced' ? 'داده با ابر و میرور سرور همگام شد.' : 'همه‌چیز با ابر و میرور سرور به‌روز است.')
      notifyUser('همگام‌سازی با ابر انجام شد')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ارسال نشد'
      setError(message)
      notifyUser(message)
    } finally {
      setBusy(false)
    }
  }

  async function pull() {
    if (!session) return
    setError(null)
    setBusy(true)
    try {
      const active = await ensureSession()
      if (!active) throw new Error('برای ذخیرهٔ زنده، از تنظیمات وارد حساب ابری شوید')
      const remote = await pullSnapshot<Payload>(active)
      if (!remote) {
        setInfo('روی ابر هنوز داده‌ای نیست')
        return
      }
      const { replaceAllData, setKv } = await import('../db/db')
      const data = remote.data
      await replaceAllData(
        (data.accounts as never) ?? [],
        (data.transactions as never) ?? [],
        (data.plans as never) ?? [],
        (data.items as never) ?? [],
      )
      await setKv('customCategories', data.customCategories ?? [])
      await extras.importLocal(data as unknown as Record<string, unknown>)
      window.location.reload()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'دریافت نشد'
      setError(message)
      notifyUser(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <WindowPopup
      title="اتصال و همگام‌سازی ابری"
      subtitle={session ? `متصل به: ${session.email}` : 'پشتیبان‌گیری و همگام‌سازی بین دستگاه‌ها'}
      icon="cloud"
      isOpen={true}
      onClose={onClose}
      onMinimize={onMinimize}
      defaultWidth={480}
      defaultHeight={540}
    >
      <div className="sheet-body-scroll" style={{ padding: '4px 0 16px' }}>
        <p className="sheet-sub">
          {onlineEnabled
            ? 'همگام‌سازی آنلاین فعال است و هر تغییر با ابر و میرور سرور به‌روز می‌شود.'
            : 'در حال حاضر اطلاعات فقط روی حافظه این دستگاه ذخیره می‌شود.'}
        </p>
        {error ? <div className="banner error"><span>{error}</span></div> : null}
        {info ? <p className="sheet-sub">{info}</p> : null}
        <p className="sheet-sub">{session ? `متصل: ${session.email}` : 'با ایمیل وارد شوید تا بتوانید در صورت تمایل همگام‌سازی آنلاین را فعال کنید.'}</p>
        {session ? (
          <div className="confirm-actions" style={{ marginTop: 12 }}>
            <button className="cta-confirm" type="button" disabled={busy} onClick={() => void push()}>
              {busy ? 'در حال همگام‌سازی…' : 'همگام‌سازی و میرور فوری'}
            </button>
            <button className="cta-confirm" type="button" disabled={busy} onClick={() => void pull()}>دریافت از ابر</button>
            <button className="cat-mini" type="button" onClick={() => void makeRecoveryCode()}>کد بازیابی رمز حساب</button>
            {recoveryCode ? <p className="recovery-code">{recoveryCode}</p> : null}
            <button className="cat-mini danger" type="button" onClick={() => void logoutCompletely()}>خروج کامل</button>
          </div>
        ) : (
          <p className="sheet-sub">از بخش ورود / ثبت‌نام ابری با ایمیل و رمز وارد شوید.</p>
        )}
      </div>
    </WindowPopup>
  )
}
