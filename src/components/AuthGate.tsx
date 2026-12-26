import { useEffect, useState } from 'react'
import { PatternLock } from './PatternLock'
import { HesabyarLogoMark } from './SplashScreen'
import {
  checkPasswordVerifier,
  logoutCompletely,
  rememberAccountPassword,
  savePasswordVerifier,
  generateRecoveryCode,
} from '../lib/account'
import {
  checkPattern,
  checkPin,
  loadLock,
  lockEnabled,
  isBiometricActive,
  isWebAuthnSupported,
  authenticateWithBiometrics,
} from '../lib/applock'
import {
  clearCloudDirty,
  loadSession,
  notifyUser,
  pullSnapshot,
  recoverWithCode,
  requestPasswordReset,
  saveRecoveryCode,
  saveSession,
  signIn,
  signUp,
  clearRecoveryFromUrl,
  takeRecoveryFromUrl,
  updatePassword,
  userFromToken,
  withoutSync,
  type CloudSession,
} from '../lib/sync'
import { syncProfile } from '../lib/profileCloud'
import { useExtras } from '../store/Extras'
import { useStore } from '../store/Store'

interface Payload {
  accounts: never[]
  transactions: never[]
  plans: never[]
  items: never[]
  customCategories: unknown
  budgets: unknown
  goals: unknown
  reminders: unknown
  cardVault: unknown
}

type Mode = 'in' | 'up' | 'forgot' | 'code' | 'renew' | 'unlock' | 'code-show'

function EyeIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" x2="22" y1="2" y2="22" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

function FingerprintSvg() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
      <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
      <path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
      <path d="M2 12a10 10 0 0 1 18-6" />
      <path d="M2 16h.01" />
      <path d="M21.8 16c.2-2 .131-5.354 0-6" />
      <path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" />
      <path d="M8.65 22c.21-.66.45-1.32.57-2" />
      <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
    </svg>
  )
}

export function AuthGate({ onUnlock }: { onUnlock: () => void }) {
  const store = useStore()
  const extras = useExtras()
  const existing = loadSession()
  const [recovery] = useState(() => takeRecoveryFromUrl())
  const [mode, setMode] = useState<Mode>(recovery?.accessToken ? 'renew' : (existing || lockEnabled()) ? 'unlock' : 'in')
  const [recoveryToken] = useState(recovery?.accessToken ?? '')

  useEffect(() => {
    if (recovery) clearRecoveryFromUrl()
  }, [recovery])

  const [email, setEmail] = useState(existing?.email ?? '')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [code, setCode] = useState('')
  const [copiedCode, setCopiedCode] = useState(false)
  const [pattern, setPattern] = useState<number[]>([])
  const [patternStatus, setPatternStatus] = useState<'idle' | 'error' | 'success'>('idle')
  const [pinInput, setPinInput] = useState('')
  const [error, setError] = useState<string | null>(recovery?.error ? 'لینک بازیابی منقضی شده است. کد بازیابی را وارد کنید.' : null)
  const [info, setInfo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = loadLock()

  const biometricAvailable = isBiometricActive(lock) && isWebAuthnSupported()
  const [biometricStatus, setBiometricStatus] = useState<'idle' | 'prompting' | 'success' | 'error'>('idle')
  const [biometricMsg, setBiometricMsg] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'biometric' | 'pin' | 'password' | 'pattern'>(() =>
    biometricAvailable ? 'biometric' : lock.pinHash ? 'pin' : lock.patternHash ? 'pattern' : 'password',
  )

  async function adopt(session: CloudSession, _kind: 'in' | 'up') {
    const remote = await pullSnapshot<Payload>(session)
    if (remote?.data) {
      const data = remote.data
      await withoutSync(async () => {
        const localTxs = store.transactions || []
        const remoteTxs = (data.transactions || []) as any[]
        const remoteTxIds = new Set(remoteTxs.map((t: any) => t.id))
        const preservedLocal = localTxs.filter((t) => !remoteTxIds.has(t.id))
        const mergedTxs = [...remoteTxs, ...preservedLocal]

        const localAccs = store.accounts || []
        const remoteAccs = (data.accounts || []) as any[]
        const remoteAccIds = new Set(remoteAccs.map((a: any) => a.id))
        const preservedAccs = localAccs.filter((a) => !remoteAccIds.has(a.id))
        const mergedAccs = [...remoteAccs, ...preservedAccs]

        await store.importCloud({
          accounts: (mergedAccs.length > 0 ? mergedAccs : data.accounts) ?? [],
          transactions: (mergedTxs.length > 0 ? mergedTxs : data.transactions) ?? [],
          plans: data.plans ?? [],
          items: data.items ?? [],
          customCategories: (data.customCategories as never) ?? [],
        })
        await extras.importLocal(data as unknown as Record<string, unknown>)
      })
      clearCloudDirty()
      localStorage.setItem('hy-cloud-seen', String(remote.updatedAt))
      return
    }
    localStorage.setItem('hy-cloud-dirty', '1')
  }

  /**
   * Unlocks the UI IMMEDIATELY without blocking on card-vault decryption
   * or the 8-second network profile sync. Heavy work runs smoothly in the background.
   */
  function enterApp(accountPassword?: string) {
    onUnlock()
    window.setTimeout(() => {
      void extras.syncVaultWithAccountPassword(accountPassword).catch(() => {
        /* fallback unlock remains available inside the app */
      })
      void syncProfile().catch(() => {
        /* profile sync retries when online */
      })
    }, 0)
  }

  async function finish(session: CloudSession, kind: 'in' | 'up', phrase: string) {
    saveSession(session)
    await savePasswordVerifier(session.email, phrase)
    await adopt(session, kind)
    enterApp(phrase)
  }

  async function submitAccount() {
    setError(null)
    const trimmed = email.trim()
    if (!trimmed.includes('@')) {
      setError('ایمیل را به‌صورت کامل وارد کنید')
      return
    }
    if (password.length < 6) {
      setError('رمز عبور حداقل ۶ کاراکتر است')
      return
    }
    if (mode === 'up' && password !== again) {
      setError('تکرار رمز عبور یکسان نیست')
      return
    }
    setBusy(true)
    try {
      const session = mode === 'up' ? await signUp(trimmed, password) : await signIn(trimmed, password)
      if (mode === 'up') {
        const recoveryCode = generateRecoveryCode()
        await saveRecoveryCode(session, recoveryCode)
        saveSession(session)
        await savePasswordVerifier(session.email, password)
        await adopt(session, 'up')
        setCode(recoveryCode)
        setMode('code-show')
        return
      }
      await finish(session, 'in', password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ورود ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  async function unlockWithPassword() {
    setError(null)
    if (!password.trim()) {
      setError('رمز حساب را وارد کنید')
      return
    }
    const session = loadSession()
    if (!session) {
      setMode('in')
      return
    }
    setBusy(true)
    try {
      if (await checkPasswordVerifier(password)) {
        rememberAccountPassword(password)
        enterApp(password)
        return
      }
      const next = await signIn(session.email, password)
      saveSession(next)
      await savePasswordVerifier(next.email, password)
      enterApp(password)
    } catch {
      setError('رمز حساب نادرست است')
    } finally {
      setBusy(false)
    }
  }

  async function unlockWithPin() {
    setError(null)
    if (!pinInput.trim()) {
      setError('پین ورود را وارد کنید')
      return
    }
    setBusy(true)
    try {
      if (await checkPin(pinInput.trim())) {
        enterApp()
        return
      }
      setError('پین واردشده نادرست است')
      setPinInput('')
    } finally {
      setBusy(false)
    }
  }

  async function finishPattern(next: number[]) {
    if (next.length < 4) {
      setPattern([])
      return
    }
    if (await checkPattern(next.join('-'))) {
      setPatternStatus('success')
      setError(null)
      window.setTimeout(() => enterApp(), 120)
      return
    }
    setPatternStatus('error')
    setError('الگوی واردشده نادرست است')
    window.setTimeout(() => {
      setPattern([])
      setPatternStatus('idle')
    }, 360)
  }

  async function triggerBiometricPrompt(isAuto = false) {
    if (biometricStatus === 'prompting' || biometricStatus === 'success') return
    setBiometricStatus('prompting')
    setBiometricMsg('در انتظار تأیید اثر انگشت یا چهره…')
    setError(null)
    try {
      const result = await authenticateWithBiometrics({ allowRegistration: false })
      if (result.ok) {
        setBiometricStatus('success')
        setBiometricMsg('تأیید شد، خوش آمدید')
        window.setTimeout(() => enterApp(), 140)
        return
      }
      if (isAuto) {
        setBiometricStatus('idle')
        setBiometricMsg('برای باز کردن قفل حسگر را لمس کنید')
      } else {
        setBiometricStatus('error')
        setBiometricMsg(result.error || 'احراز هویت انجام نشد')
      }
    } catch {
      if (isAuto) {
        setBiometricStatus('idle')
        setBiometricMsg('برای باز کردن قفل حسگر را لمس کنید')
      } else {
        setBiometricStatus('error')
        setBiometricMsg('دسترسی به حسگر بیومتریک ناموفق بود')
      }
    }
  }

  async function sendReset() {
    setError(null)
    setBusy(true)
    try {
      await requestPasswordReset(email.trim())
      setInfo('اگر ایمیل برسد، لینک آن را باز کنید یا کد بازیابی را در بخش بعد وارد نمایید.')
      setMode('code')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ایمیل فرستاده نشد')
    } finally {
      setBusy(false)
    }
  }

  async function resetWithCode() {
    setError(null)
    if (password.length < 6 || password !== again) {
      setError('رمز تازه حداقل ۶ حرف است و تکرار آن باید یکسان باشد')
      return
    }
    setBusy(true)
    try {
      await recoverWithCode(email.trim(), code.trim(), password)
      const session = await signIn(email.trim(), password)
      await finish(session, 'in', password)
      notifyUser('رمز حساب با موفقیت تغییر یافت')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'بازیابی ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  async function resetFromLink() {
    setError(null)
    if (password.length < 6 || password !== again) {
      setError('رمز تازه حداقل ۶ حرف است و تکرار آن باید یکسان باشد')
      return
    }
    setBusy(true)
    try {
      await updatePassword(recoveryToken, password)
      const user = await userFromToken(recoveryToken)
      const session = await signIn(user.email, password)
      await finish(session, 'in', password)
      notifyUser('رمز حساب با موفقیت تغییر یافت')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تغییر رمز ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  async function handleCopyRecovery() {
    try {
      await navigator.clipboard.writeText(code)
      setCopiedCode(true)
      notifyUser('کد بازیابی کپی شد')
      window.setTimeout(() => setCopiedCode(false), 1800)
    } catch {
      notifyUser('کپی خودکار انجام نشد؛ کد را یادداشت کنید')
    }
  }

  const emailInitial = (existing?.email || email || 'ح').trim().charAt(0).toUpperCase()
  const unlockHeading =
    mode === 'unlock'
      ? 'خوش آمدید'
      : mode === 'up'
        ? 'ساخت حساب جدید'
        : mode === 'forgot' || mode === 'code' || mode === 'renew'
          ? 'بازیابی رمز عبور'
          : mode === 'code-show'
            ? 'کد بازیابی حساب'
            : 'ورود به حساب‌یار'

  const unlockSubtitle =
    mode === 'unlock'
      ? 'برای ادامه یکی از روش‌های ورود را انتخاب کنید'
      : mode === 'up'
        ? 'اطلاعات مالی شما به‌صورت امن و ابری ذخیره می‌شود'
        : mode === 'in'
          ? 'مدیریت یکپارچه حساب‌ها، اقساط، چک و بدهی‌ها'
          : mode === 'code-show'
            ? 'این کد را در جای امنی نگه دارید'
            : 'برای تنظیم رمز جدید اطلاعات زیر را وارد کنید'

  return (
    <div className="auth-screen">
      <div className="auth-ambient is-a" aria-hidden="true" />
      <div className="auth-ambient is-b" aria-hidden="true" />

      <div className="auth-container">
        {/* Brand Header */}
        <header className="auth-brand">
          <div className="auth-logo-wrap">
            <HesabyarLogoMark size={62} />
          </div>
          <h1 className="auth-title">{unlockHeading}</h1>
          <p className="auth-subtitle">{unlockSubtitle}</p>

          {mode === 'unlock' && existing?.email ? (
            <div className="auth-account-chip">
              <span className="auth-account-avatar" aria-hidden="true">{emailInitial}</span>
              <span className="auth-account-email" dir="ltr">{existing.email}</span>
            </div>
          ) : null}
        </header>

        {/* Main Glass / Solid Surface Card */}
        <main className="auth-card">
          {store.error ? (
            <div className="auth-alert is-error" role="alert">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" x2="12" y1="8" y2="12" />
                <line x1="12" x2="12.01" y1="16" y2="16" />
              </svg>
              <span>{store.error}</span>
            </div>
          ) : null}

          {error ? (
            <div className="auth-alert is-error" role="alert">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" x2="12" y1="8" y2="12" />
                <line x1="12" x2="12.01" y1="16" y2="16" />
              </svg>
              <span>{error}</span>
            </div>
          ) : null}

          {info ? (
            <div className="auth-alert is-info">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 16v-4" />
                <path d="M12 8h.01" />
              </svg>
              <span>{info}</span>
            </div>
          ) : null}

          {/* ── 1. RETURNING UNLOCK SCREEN ── */}
          {mode === 'unlock' ? (
            <div className="auth-body">
              <div className="auth-tabs" role="tablist" aria-label="روش ورود">
                {biometricAvailable ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'biometric'}
                    className={`auth-tab${activeTab === 'biometric' ? ' is-active' : ''}`}
                    onClick={() => {
                      setActiveTab('biometric')
                      setError(null)
                      if (biometricStatus === 'error' || biometricStatus === 'idle') {
                        void triggerBiometricPrompt(false)
                      }
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
                      <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
                      <path d="M2 12a10 10 0 0 1 18-6" />
                      <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
                    </svg>
                    <span>بیومتریک</span>
                  </button>
                ) : null}

                {lock.pinHash ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'pin'}
                    className={`auth-tab${activeTab === 'pin' ? ' is-active' : ''}`}
                    onClick={() => {
                      setActiveTab('pin')
                      setError(null)
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="3" width="6" height="6" rx="1.5" />
                      <rect x="15" y="3" width="6" height="6" rx="1.5" />
                      <rect x="3" y="15" width="6" height="6" rx="1.5" />
                      <rect x="15" y="15" width="6" height="6" rx="1.5" />
                    </svg>
                    <span>پین</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'password'}
                  className={`auth-tab${activeTab === 'password' ? ' is-active' : ''}`}
                  onClick={() => {
                    setActiveTab('password')
                    setError(null)
                  }}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="11" width="18" height="11" rx="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  <span>رمز</span>
                </button>

                {lock.patternHash ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'pattern'}
                    className={`auth-tab${activeTab === 'pattern' ? ' is-active' : ''}`}
                    onClick={() => {
                      setActiveTab('pattern')
                      setError(null)
                      setPattern([])
                      setPatternStatus('idle')
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="6" cy="6" r="2" />
                      <circle cx="18" cy="6" r="2" />
                      <circle cx="6" cy="18" r="2" />
                      <circle cx="18" cy="18" r="2" />
                      <path d="m7.5 7.5 9 9M16.5 7.5l-4.5 4.5" />
                    </svg>
                    <span>الگو</span>
                  </button>
                ) : null}
              </div>

              {/* Biometric Panel */}
              {activeTab === 'biometric' && biometricAvailable ? (
                <div className="auth-bio-panel">
                  <div className={`auth-bio-stage is-${biometricStatus}`}>
                    <span className="auth-bio-ring is-outer" aria-hidden="true" />
                    <span className="auth-bio-ring is-inner" aria-hidden="true" />
                    <button
                      type="button"
                      className="auth-bio-btn"
                      disabled={busy || biometricStatus === 'prompting' || biometricStatus === 'success'}
                      onClick={() => void triggerBiometricPrompt(false)}
                      aria-label="اسکن اثر انگشت یا تشخیص چهره"
                    >
                      {biometricStatus === 'success' ? (
                        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="auth-bio-check" aria-hidden="true">
                          <path d="M20 6 9 17l-5-5" />
                        </svg>
                      ) : biometricStatus === 'error' ? (
                        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                          <path d="M21 3v5h-5" />
                        </svg>
                      ) : (
                        <FingerprintSvg />
                      )}
                    </button>
                  </div>

                  <p className={`auth-bio-status is-${biometricStatus}`}>
                    {biometricStatus === 'prompting'
                      ? (biometricMsg || 'در انتظار تأیید اثر انگشت یا چهره…')
                      : biometricStatus === 'success'
                        ? (biometricMsg || 'تأیید شد، خوش آمدید')
                        : biometricStatus === 'error'
                          ? (biometricMsg || 'احراز هویت انجام نشد')
                          : (biometricMsg || 'برای اسکن اثر انگشت یا چهره لمس کنید')}
                  </p>

                  <button
                    type="button"
                    className="auth-primary-btn"
                    disabled={busy || biometricStatus === 'prompting' || biometricStatus === 'success'}
                    onClick={() => void triggerBiometricPrompt(false)}
                  >
                    {biometricStatus === 'prompting' ? <span className="auth-spinner" aria-hidden="true" /> : null}
                    <span>
                      {biometricStatus === 'prompting'
                        ? 'در حال بررسی…'
                        : biometricStatus === 'success'
                          ? 'در حال ورود…'
                          : biometricStatus === 'error'
                            ? 'تلاش مجدد با اثر انگشت یا چهره'
                            : 'اسکن اثر انگشت یا تشخیص چهره'}
                    </span>
                  </button>
                </div>
              ) : null}

              {/* PIN Panel */}
              {activeTab === 'pin' && lock.pinHash ? (
                <div className="auth-form">
                  <div className="auth-pin-dots" aria-hidden="true">
                    {Array.from({ length: 6 }, (_, i) => (
                      <span key={i} className={`auth-pin-dot${i < pinInput.length ? ' is-filled' : ''}`} />
                    ))}
                  </div>
                  <div className="auth-input-wrap">
                    <span className="auth-input-ico" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                    <input
                      className="auth-input is-pin tabular-nums"
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="پین ورود (۴ تا ۶ رقم)"
                      dir="ltr"
                      autoFocus
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void unlockWithPin()
                      }}
                    />
                  </div>
                  <button
                    className="auth-primary-btn"
                    type="button"
                    disabled={busy || pinInput.length < 4}
                    onClick={() => void unlockWithPin()}
                  >
                    {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                    <span>{busy ? 'در حال بررسی…' : 'ورود با پین'}</span>
                  </button>
                </div>
              ) : null}

              {/* Password Panel */}
              {activeTab === 'password' || (!biometricAvailable && activeTab !== 'pattern' && activeTab !== 'pin') ? (
                <div className="auth-form">
                  <div className="auth-input-wrap">
                    <span className="auth-input-ico" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                    <input
                      className="auth-input"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="رمز عبور حساب"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void unlockWithPassword()
                      }}
                    />
                    <button
                      type="button"
                      className="auth-input-action"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'مخفی‌سازی رمز' : 'نمایش رمز'}
                    >
                      <EyeIcon visible={showPassword} />
                    </button>
                  </div>
                  <button
                    className="auth-primary-btn"
                    type="button"
                    disabled={busy}
                    onClick={() => void unlockWithPassword()}
                  >
                    {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                    <span>{busy ? 'در حال ورود…' : 'ورود با رمز'}</span>
                  </button>
                </div>
              ) : null}

              {/* Pattern Panel */}
              {activeTab === 'pattern' && lock.patternHash ? (
                <div className="auth-pattern-panel">
                  <p className="auth-pattern-hint">برای باز کردن قفل، الگوی خود را رسم کنید</p>
                  <PatternLock
                    value={pattern}
                    onChange={setPattern}
                    onRelease={(next) => void finishPattern(next)}
                    status={patternStatus}
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {/* ── 2. FIRST-TIME LOGIN / SIGN UP ── */}
          {mode === 'in' || mode === 'up' ? (
            <div className="auth-body">
              <div className="auth-tabs" role="tablist" aria-label="ورود یا ثبت‌نام">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'in'}
                  className={`auth-tab${mode === 'in' ? ' is-active' : ''}`}
                  onClick={() => { setError(null); setMode('in') }}
                >
                  ورود
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'up'}
                  className={`auth-tab${mode === 'up' ? ' is-active' : ''}`}
                  onClick={() => { setError(null); setMode('up') }}
                >
                  ساخت حساب
                </button>
              </div>

              <div className="auth-form">
                <div className="auth-input-wrap">
                  <span className="auth-input-ico" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="2" y="4" width="20" height="16" rx="2" />
                      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                    </svg>
                  </span>
                  <input
                    className="auth-input"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    dir="ltr"
                    placeholder="ایمیل"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div className="auth-input-wrap">
                  <span className="auth-input-ico" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="11" width="18" height="11" rx="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </span>
                  <input
                    className="auth-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'up' ? 'new-password' : 'current-password'}
                    placeholder="رمز عبور (حداقل ۶ حرف)"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && mode === 'in') void submitAccount()
                    }}
                  />
                  <button
                    type="button"
                    className="auth-input-action"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'مخفی‌سازی رمز' : 'نمایش رمز'}
                  >
                    <EyeIcon visible={showPassword} />
                  </button>
                </div>

                {mode === 'up' ? (
                  <div className="auth-input-wrap">
                    <span className="auth-input-ico" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                    </span>
                    <input
                      className="auth-input"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="تکرار رمز عبور"
                      value={again}
                      onChange={(e) => setAgain(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void submitAccount()
                      }}
                    />
                  </div>
                ) : null}

                <button
                  className="auth-primary-btn"
                  type="button"
                  disabled={busy}
                  onClick={() => void submitAccount()}
                >
                  {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                  <span>
                    {busy
                      ? (mode === 'up' ? 'در حال ساخت حساب…' : 'در حال ورود…')
                      : mode === 'up'
                        ? 'ساخت حساب و ورود'
                        : 'ورود به حساب'}
                  </span>
                </button>

                {mode === 'in' ? (
                  <button
                    className="auth-text-btn"
                    type="button"
                    onClick={() => { setError(null); setMode('code') }}
                  >
                    رمز عبور را فراموش کرده‌ام
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* ── 3. FORGOT PASSWORD ── */}
          {mode === 'forgot' ? (
            <div className="auth-form">
              <div className="auth-input-wrap">
                <span className="auth-input-ico" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="4" width="20" height="16" rx="2" />
                    <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                  </svg>
                </span>
                <input
                  className="auth-input"
                  type="email"
                  dir="ltr"
                  placeholder="ایمیل حساب"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <button className="auth-primary-btn" type="button" disabled={busy} onClick={() => void sendReset()}>
                {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                <span>ارسال لینک بازیابی</span>
              </button>
              <div className="auth-sub-links">
                <button className="auth-text-btn" type="button" onClick={() => { setError(null); setMode('code') }}>
                  کد بازیابی دارم
                </button>
                <button className="auth-text-btn" type="button" onClick={() => { setError(null); setMode(existing ? 'unlock' : 'in') }}>
                  بازگشت
                </button>
              </div>
            </div>
          ) : null}

          {/* ── 4. RECOVER WITH CODE ── */}
          {mode === 'code' ? (
            <div className="auth-form">
              <div className="auth-input-wrap">
                <input className="auth-input is-plain" type="email" dir="ltr" placeholder="ایمیل" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="auth-input-wrap">
                <input className="auth-input is-plain tabular-nums" dir="ltr" placeholder="کد بازیابی" value={code} onChange={(e) => setCode(e.target.value)} />
              </div>
              <div className="auth-input-wrap">
                <input className="auth-input is-plain" type={showPassword ? 'text' : 'password'} placeholder="رمز تازه (حداقل ۶ حرف)" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <div className="auth-input-wrap">
                <input className="auth-input is-plain" type={showPassword ? 'text' : 'password'} placeholder="تکرار رمز تازه" value={again} onChange={(e) => setAgain(e.target.value)} />
              </div>
              <button className="auth-primary-btn" type="button" disabled={busy} onClick={() => void resetWithCode()}>
                {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                <span>ثبت رمز تازه</span>
              </button>
              <div className="auth-sub-links">
                <button className="auth-text-btn" type="button" onClick={() => { setError(null); setMode('forgot') }}>
                  ارسال لینک به ایمیل
                </button>
                <button className="auth-text-btn" type="button" onClick={() => { setError(null); setMode(existing ? 'unlock' : 'in') }}>
                  بازگشت
                </button>
              </div>
            </div>
          ) : null}

          {/* ── 5. RENEW FROM LINK ── */}
          {mode === 'renew' ? (
            <div className="auth-form">
              <div className="auth-input-wrap">
                <input className="auth-input is-plain" type="password" placeholder="رمز تازه" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <div className="auth-input-wrap">
                <input className="auth-input is-plain" type="password" placeholder="تکرار رمز تازه" value={again} onChange={(e) => setAgain(e.target.value)} />
              </div>
              <button className="auth-primary-btn" type="button" disabled={busy} onClick={() => void resetFromLink()}>
                {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                <span>ثبت رمز تازه</span>
              </button>
            </div>
          ) : null}

          {/* ── 6. SHOW RECOVERY CODE AFTER SIGN UP ── */}
          {mode === 'code-show' ? (
            <div className="auth-form">
              <p className="auth-note-center">
                اگر روزی رمز خود را فراموش کنید، با این کد می‌توانید رمز جدید بسازید. این کد فقط یک‌بار نمایش داده می‌شود.
              </p>
              <button
                type="button"
                className="auth-recovery-box"
                onClick={() => void handleCopyRecovery()}
                aria-label="کپی کد بازیابی"
              >
                <span className="tabular-nums" dir="ltr">{code}</span>
                <small>{copiedCode ? '✓ کپی شد' : 'لمس برای کپی'}</small>
              </button>
              <button className="auth-primary-btn" type="button" onClick={() => enterApp(password)}>
                <span>ذخیره کردم، ورود به برنامه</span>
              </button>
            </div>
          ) : null}
        </main>

        {/* Footer Actions for Returning Unlock Screen */}
        {mode === 'unlock' ? (
          <footer className="auth-footer">
            <button
              className="auth-text-btn"
              type="button"
              onClick={() => {
                setError(null)
                setMode('code')
              }}
            >
              فراموشی رمز عبور
            </button>
            <button
              className="auth-logout-btn"
              type="button"
              onClick={() => void logoutCompletely()}
            >
              خروج کامل
            </button>
          </footer>
        ) : null}
      </div>
    </div>
  )
}
