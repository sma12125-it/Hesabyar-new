import { useState } from 'react'
import { generateRecoveryCode, getLocalAccountEmail, logoutCompletely, rememberAccountPassword } from '../lib/account'
import {
  DEMO_ACCOUNT_ID,
  getActiveAccountId,
  getActiveAccountRecord,
  registerOrUpdateCloudAccount,
  setActiveAccountId,
} from '../lib/accountRegistry'
import * as db from '../db/db'
import { syncNow } from '../lib/cloudSync'
import { syncProfile } from '../lib/profileCloud'
import {
  EmailVerificationRequiredError,
  ensureSession,
  getLastSyncStatus,
  isOnlineSyncEnabled,
  loadSession,
  notifyUser,
  pullSnapshot,
  requestPasswordReset,
  saveRecoveryCode,
  saveSession,
  setOnlineSyncEnabled,
  signIn,
  signUp,
  type CloudSession,
  type SyncStatusRecord,
} from '../lib/sync'
import { useExtras } from '../store/Extras'
import { AppIcon } from './AppIcon'
import { SegmentedControl } from './SegmentedControl'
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

const SCOPED_PREF_KEYS = [
  'hy-lock',
  'hy-page-guides-enabled',
  'hy-page-guides-seen',
  'hy-home-widgets',
  'hy-dashboard-config',
  'hy-theme',
  'hy-currency-unit',
]

function migrateScopedPrefs(fromId: string, toId: string) {
  if (!fromId || !toId || fromId === toId || typeof localStorage === 'undefined') return
  for (const base of SCOPED_PREF_KEYS) {
    const srcKey = `${base}::${fromId}`
    const dstKey = `${base}::${toId}`
    const val = localStorage.getItem(srcKey)
    if (val !== null && localStorage.getItem(dstKey) === null) {
      localStorage.setItem(dstKey, val)
    }
  }
}

function formatSyncTime(ts?: number) {
  if (!ts) return 'هنوز انجام نشده'
  try {
    return new Date(ts).toLocaleString('fa-IR', {
      hour: '2-digit',
      minute: '2-digit',
      day: 'numeric',
      month: 'short',
    })
  } catch {
    return 'ثبت شده'
  }
}

export function SyncSheet({
  initialMode = 'up',
  onClose,
  onMinimize,
}: {
  initialMode?: 'in' | 'up'
  onClose: () => void
  onMinimize?: () => void
}) {
  const extras = useExtras()
  const isDemo = getActiveAccountId() === DEMO_ACCOUNT_ID
  const initialEmail = getActiveAccountRecord()?.email || getLocalAccountEmail() || ''

  const [session, setSession] = useState<CloudSession | null>(() => loadSession())
  const [onlineEnabled, setOnlineEnabled] = useState<boolean>(() => isOnlineSyncEnabled())
  const [syncStatus, setSyncStatus] = useState<SyncStatusRecord>(() => getLastSyncStatus())
  const [authMode, setAuthMode] = useState<'up' | 'in'>(initialMode)

  const [email, setEmail] = useState(initialEmail)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [recoveryCode, setRecoveryCode] = useState('')
  const [confirmAction, setConfirmAction] = useState<'pull' | 'logout' | null>(null)

  async function finalizeCloudConnection(nextSession: CloudSession, pwd: string, mode: 'in' | 'up') {
    const prevRecord = getActiveAccountRecord()
    const record = await registerOrUpdateCloudAccount(nextSession, pwd, prevRecord?.displayName)
    const switchingDifferentDb = Boolean(prevRecord && prevRecord.id !== record.id && prevRecord.dbName !== record.dbName)

    if (prevRecord && prevRecord.id !== record.id && prevRecord.dbName === record.dbName) {
      migrateScopedPrefs(prevRecord.id, record.id)
    }

    setActiveAccountId(record.id)
    saveSession(nextSession)
    setOnlineSyncEnabled(true)
    rememberAccountPassword(pwd)

    setSession(nextSession)
    setOnlineEnabled(true)

    if (switchingDifferentDb) {
      db.resetDbConnection()
      notifyUser('ورود به حساب ابری انجام شد؛ اطلاعات حساب بارگذاری می‌شود.')
      window.setTimeout(() => {
        window.location.reload()
      }, 350)
      return
    }

    try {
      const res = await syncNow({ force: true })
      setSyncStatus(getLastSyncStatus())
      void syncProfile().catch(() => undefined)
      if (res.status === 'blocked') {
        setError('حساب ابری متصل شد، اما اختلاف زیادی با داده‌های این دستگاه وجود داشت. لطفاً از بخش پشتیبان‌گیری تنظیمات بررسی کنید.')
      } else {
        const msg =
          mode === 'up'
            ? 'حساب ابری با موفقیت ساخته شد و اطلاعات این دستگاه روی دیتابیس آنلاین همگام شد.'
            : 'ورود به حساب ابری انجام شد و اطلاعات با موفقیت همگام‌سازی شد.'
        setInfo(msg)
        notifyUser(mode === 'up' ? 'حساب ابری فعال و همگام شد' : 'ورود و همگام‌سازی ابری انجام شد')
      }
    } catch (err) {
      setSyncStatus(getLastSyncStatus())
      const msg = err instanceof Error ? err.message : 'همگام‌سازی اولیه با تأخیر انجام می‌شود.'
      setInfo(
        mode === 'up'
          ? `حساب ابری ساخته و متصل شد. همگام‌سازی خودکار در ادامه تلاش خواهد شد (${msg})`
          : `ورود به حساب ابری انجام شد. (${msg})`,
      )
      notifyUser('حساب ابری متصل شد')
    }
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (isDemo) {
      setError('در حالت دمو امکان ساخت یا اتصال حساب ابری وجود ندارد. لطفاً یک حساب کاربری واقعی بسازید یا وارد شوید.')
      return
    }

    const cleanEmail = email.trim().toLowerCase()
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('لطفاً یک نشانی ایمیل معتبر وارد کنید.')
      return
    }
    if (password.length < 6) {
      setError('رمز عبور باید حداقل ۶ کاراکتر باشد.')
      return
    }
    if (authMode === 'up' && password !== confirmPassword) {
      setError('رمز عبور و تکرار آن یکسان نیستند.')
      return
    }

    setError(null)
    setInfo(null)
    setBusy(true)
    try {
      const nextSession =
        authMode === 'up' ? await signUp(cleanEmail, password) : await signIn(cleanEmail, password)
      await finalizeCloudConnection(nextSession, password, authMode)
      setPassword('')
      setConfirmPassword('')
    } catch (err) {
      if (err instanceof EmailVerificationRequiredError) {
        setInfo(err.message)
        setAuthMode('in')
        setConfirmPassword('')
        notifyUser('ایمیل تأیید ارسال شد')
      } else {
        const message = err instanceof Error ? err.message : 'عملیات ناموفق بود'
        setError(message)
        if (authMode === 'up' && message.includes('قبلاً ثبت شده')) {
          setAuthMode('in')
          setConfirmPassword('')
        }
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleForgotPassword() {
    const cleanEmail = email.trim().toLowerCase()
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('ابتدا ایمیل حساب ابری خود را وارد کنید تا لینک بازیابی ارسال شود.')
      return
    }
    setError(null)
    setInfo(null)
    setBusy(true)
    try {
      await requestPasswordReset(cleanEmail)
      setInfo('لینک بازیابی رمز عبور به ایمیل شما ارسال شد.')
      notifyUser('ایمیل بازیابی ارسال شد')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ارسال ایمیل بازیابی ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  function handleToggleOnline() {
    const next = !onlineEnabled
    setOnlineSyncEnabled(next)
    setOnlineEnabled(next)
    setInfo(next ? 'همگام‌سازی آنلاین فعال شد.' : 'همگام‌سازی آنلاین متوقف شد؛ تغییرات فعلاً روی این دستگاه ذخیره می‌شوند.')
    notifyUser(next ? 'همگام‌سازی آنلاین فعال شد' : 'حالت محلی فعال شد')
    if (next) {
      void push()
    }
  }

  async function makeRecoveryCode() {
    if (!session) return
    setError(null)
    setInfo(null)
    setBusy(true)
    try {
      const active = await ensureSession()
      if (!active) throw new Error('نشست ابری معتبر نیست؛ دوباره وارد شوید.')
      const code = generateRecoveryCode()
      await saveRecoveryCode(active, code)
      setRecoveryCode(code)
      setInfo('کد بازیابی جدید ساخته شد. آن را در جای امنی یادداشت کنید.')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ساخت کد بازیابی ناموفق بود'
      setError(message)
      notifyUser(message)
    } finally {
      setBusy(false)
    }
  }

  async function push() {
    if (!session) return
    setError(null)
    setInfo(null)
    setBusy(true)
    try {
      if (!isOnlineSyncEnabled()) {
        setOnlineSyncEnabled(true)
        setOnlineEnabled(true)
      }
      const res = await syncNow({ force: true })
      setSyncStatus(getLastSyncStatus())
      if (res.status === 'blocked') {
        setError('نسخه آنلاین اختلاف زیادی با این دستگاه دارد؛ از بخش پشتیبان‌گیری تنظیمات بررسی کنید.')
        return
      }
      if (res.status === 'signed-out') {
        throw new Error('نشست ابری منقضی شده است؛ لطفاً دوباره وارد حساب شوید.')
      }
      setInfo(res.status === 'synced' ? 'اطلاعات با دیتابیس آنلاین همگام‌سازی شد.' : 'همه‌چیز با نسخه آنلاین به‌روز است.')
      notifyUser('همگام‌سازی آنلاین انجام شد')
    } catch (err) {
      setSyncStatus(getLastSyncStatus())
      const message = err instanceof Error ? err.message : 'ارسال اطلاعات ناموفق بود'
      setError(message)
      notifyUser(message)
    } finally {
      setBusy(false)
    }
  }

  async function pull() {
    if (!session) return
    setConfirmAction(null)
    setError(null)
    setInfo(null)
    setBusy(true)
    try {
      const active = await ensureSession()
      if (!active) throw new Error('نشست ابری معتبر نیست؛ دوباره وارد شوید.')
      const remote = await pullSnapshot<Payload>(active)
      if (!remote) {
        setInfo('هنوز نسخه‌ای روی دیتابیس آنلاین ذخیره نشده است.')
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
      const message = err instanceof Error ? err.message : 'دریافت نسخه آنلاین ناموفق بود'
      setError(message)
      notifyUser(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <WindowPopup
      title="حساب ابری و همگام‌سازی"
      subtitle={session ? `متصل به: ${session.email}` : 'ساخت خودکار حساب در دیتابیس آنلاین بدون نیاز به تنظیم دستی'}
      icon="cloud"
      isOpen={true}
      onClose={onClose}
      onMinimize={onMinimize}
      defaultWidth={470}
      defaultHeight={session ? 480 : 520}
    >
      <div className="sheet-body-scroll hy-sync-sheet" style={{ padding: '4px 2px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {error ? (
          <div className="banner error" style={{ borderRadius: 12, padding: '10px 12px', fontSize: 12.5, lineHeight: 1.7 }}>
            <span>{error}</span>
          </div>
        ) : null}

        {info ? (
          <div
            className="banner success"
            style={{
              borderRadius: 12,
              padding: '10px 12px',
              fontSize: 12.5,
              lineHeight: 1.7,
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid rgba(16, 185, 129, 0.3)',
              color: 'var(--hy-income, #059669)',
            }}
          >
            <span>{info}</span>
          </div>
        ) : null}

        {!session ? (
          isDemo ? (
            <div
              style={{
                padding: '16px',
                borderRadius: 14,
                background: 'var(--hy-surface-2, rgba(148,163,184,0.12))',
                border: '1px solid var(--hy-border-color, rgba(148,163,184,0.22))',
                fontSize: 13,
                lineHeight: 1.8,
                color: 'var(--hy-text)',
                textAlign: 'center',
              }}
            >
              <div style={{ display: 'inline-flex', marginBottom: 8, color: 'var(--hy-teal, #0d9488)' }}>
                <AppIcon name="info" size={26} />
              </div>
              <div style={{ fontWeight: 700 }}>شما در حالت دمو هستید</div>
              <div style={{ fontSize: 12, color: 'var(--hy-text-secondary)', marginTop: 4 }}>
                برای جلوگیری از ارسال اطلاعات نمونه به حساب واقعی، ابتدا از دمو خارج شده و با حساب کاربری خود وارد شوید.
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleAuthSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <SegmentedControl
                ariaLabel="نوع اتصال ابری"
                fullWidth
                value={authMode}
                onChange={(next) => {
                  setAuthMode(next)
                  setError(null)
                  setInfo(null)
                }}
                options={[
                  { value: 'up', label: 'ساخت حساب ابری' },
                  { value: 'in', label: 'ورود به حساب قبلی' },
                ]}
              />

              <p className="sheet-sub" style={{ margin: 0, fontSize: 12, lineHeight: 1.75 }}>
                {authMode === 'up'
                  ? 'با ثبت ایمیل و رمز عبور، حساب ابری شما به‌صورت خودکار در دیتابیس آنلاین ساخته می‌شود و اطلاعات فعلی این دستگاه روی تمام دستگاه‌ها همگام می‌ماند.'
                  : 'با ایمیل و رمز عبور حساب ابری قبلی خود وارد شوید تا اطلاعات بین دستگاه‌های شما به‌روز و یکپارچه شود.'}
              </p>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--hy-text)' }}>ایمیل</span>
                <input
                  className="field-input"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={busy}
                  required
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--hy-text)' }}>رمز عبور</span>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    className="field-input"
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete={authMode === 'up' ? 'new-password' : 'current-password'}
                    placeholder="حداقل ۶ کاراکتر"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={busy}
                    minLength={6}
                    required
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
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <AppIcon name={showPassword ? 'eyeOff' : 'eye'} size={17} />
                  </button>
                </div>
              </label>

              {authMode === 'up' ? (
                <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--hy-text)' }}>تکرار رمز عبور</span>
                  <input
                    className="field-input"
                    type={showPassword ? 'text' : 'password'}
                    dir="ltr"
                    autoComplete="new-password"
                    placeholder="تکرار رمز عبور"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={busy}
                    minLength={6}
                    required
                  />
                </label>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() => void handleForgotPassword()}
                    style={{ fontSize: 12, padding: 0, background: 'none', border: 'none', cursor: 'pointer' }}
                  >
                    فراموشی رمز عبور حساب ابری
                  </button>
                </div>
              )}

              <button
                type="submit"
                className="cta-confirm"
                disabled={busy}
                style={{ width: '100%', minHeight: 44, marginTop: 4, fontSize: 13.5, fontWeight: 800 }}
              >
                {busy
                  ? 'در حال اتصال به دیتابیس آنلاین…'
                  : authMode === 'up'
                    ? 'ساخت حساب ابری و فعال‌سازی همگام‌سازی'
                    : 'ورود و همگام‌سازی اطلاعات'}
              </button>
            </form>
          )
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 14,
                background: 'var(--hy-surface-2, rgba(148, 163, 184, 0.1))',
                border: '1px solid var(--hy-border-color, rgba(148, 163, 184, 0.2))',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                fontSize: 12.5,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span style={{ color: onlineEnabled ? 'var(--hy-income, #059669)' : 'var(--hy-text-secondary)', display: 'inline-flex' }}>
                    <AppIcon name="cloud" size={18} />
                  </span>
                  <strong style={{ color: 'var(--hy-text)', direction: 'ltr', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {session.email}
                  </strong>
                </div>
                <span className={`badge ${onlineEnabled ? 'ok' : 'pending'}`}>
                  {onlineEnabled ? 'آنلاین' : 'متوقف'}
                </span>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--hy-text-secondary)' }}>
                آخرین همگام‌سازی: <strong style={{ color: 'var(--hy-text)' }}>{formatSyncTime(syncStatus.lastSyncAt)}</strong>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--hy-text-secondary)' }}>
                دیتابیس آنلاین:{' '}
                <strong style={{ color: syncStatus.supabaseOk === false ? '#ef4444' : syncStatus.supabaseOk ? '#10b981' : 'var(--hy-text)' }}>
                  {syncStatus.supabaseOk === true ? 'همگام و آماده' : syncStatus.supabaseOk === false ? 'نیاز به تلاش مجدد' : 'در انتظار'}
                </strong>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                className="cta-confirm"
                type="button"
                disabled={busy}
                onClick={() => void push()}
                style={{ width: '100%', minHeight: 42 }}
              >
                {busy ? 'در حال همگام‌سازی…' : 'همگام‌سازی فوری با نسخه آنلاین'}
              </button>

              <button
                className="home-pill ghost"
                type="button"
                disabled={busy}
                onClick={handleToggleOnline}
                style={{ width: '100%', minHeight: 40, justifyContent: 'center' }}
              >
                {onlineEnabled ? 'توقف موقت همگام‌سازی (حالت محلی)' : 'فعال‌سازی مجدد همگام‌سازی آنلاین'}
              </button>

              {confirmAction === 'pull' ? (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 12,
                    background: 'rgba(245, 158, 11, 0.1)',
                    border: '1px solid rgba(245, 158, 11, 0.35)',
                    fontSize: 12,
                    lineHeight: 1.7,
                  }}
                >
                  <div>اطلاعات فعلی این دستگاه با آخرین نسخه آنلاین جایگزین شود؟</div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button className="cta-confirm" type="button" disabled={busy} onClick={() => void pull()} style={{ flex: 1, minHeight: 36 }}>
                      بله، دریافت کن
                    </button>
                    <button className="home-pill ghost" type="button" onClick={() => setConfirmAction(null)} style={{ flex: 1, minHeight: 36, justifyContent: 'center' }}>
                      انصراف
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  className="home-pill ghost"
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmAction('pull')}
                  style={{ width: '100%', minHeight: 40, justifyContent: 'center' }}
                >
                  دریافت و جایگزینی با نسخه آنلاین
                </button>
              )}

              <button
                className="home-pill ghost"
                type="button"
                disabled={busy}
                onClick={() => void makeRecoveryCode()}
                style={{ width: '100%', minHeight: 40, justifyContent: 'center' }}
              >
                ساخت کد بازیابی رمز عبور
              </button>
              {recoveryCode ? (
                <p className="recovery-code" style={{ margin: '2px 0', textAlign: 'center', fontWeight: 800 }}>
                  {recoveryCode}
                </p>
              ) : null}

              {confirmAction === 'logout' ? (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 12,
                    background: 'rgba(239, 68, 68, 0.08)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    fontSize: 12,
                    lineHeight: 1.7,
                  }}
                >
                  <div>از حساب ابری خارج شوید؟ داده‌های محلی دستگاه پاک نمی‌شوند.</div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    <button className="cat-mini danger" type="button" onClick={() => void logoutCompletely()} style={{ flex: 1, minHeight: 36 }}>
                      خروج کامل
                    </button>
                    <button className="home-pill ghost" type="button" onClick={() => setConfirmAction(null)} style={{ flex: 1, minHeight: 36, justifyContent: 'center' }}>
                      انصراف
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  className="cat-mini danger"
                  type="button"
                  onClick={() => setConfirmAction('logout')}
                  style={{ width: '100%', minHeight: 40, marginTop: 4 }}
                >
                  خروج از حساب ابری
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </WindowPopup>
  )
}
