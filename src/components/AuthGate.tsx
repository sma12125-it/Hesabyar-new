import { useEffect, useMemo, useState } from 'react'
import { PatternLock } from './PatternLock'
import { HesabyarLogoMark } from './SplashScreen'
import {
  checkPasswordVerifier,
  getLocalAccountEmail,
  hasPasswordVerifier,
  logoutCompletely,
  rememberAccountPassword,
  savePasswordVerifier,
} from '../lib/account'
import {
  DEMO_ACCOUNT_ID,
  getActiveAccountId,
  registerLocalAccount,
  registerOrUpdateCloudAccount,
  scopedKey,
  setActiveAccountId,
  verifyLocalAccountCredentials,
} from '../lib/accountRegistry'
import * as db from '../db/db'
import { demoDataset } from '../db/seed'
import { enablePageGuides } from '../lib/pageGuides'
import { takeAccountDeletedNotice } from '../lib/accountDelete'
import {
  activeUnlockMethods,
  checkPattern,
  checkPin,
  getTotpProvider,
  getTotpProviderLabel,
  loadLock,
  lockEnabled,
  isBiometricActive,
  isPasswordUnlockEnabled,
  isTotpActive,
  isWebAuthnSupported,
  setVerifiedContact,
  authenticateWithBiometrics,
  verifyTotpOrBackup,
  type UnlockMethod,
} from '../lib/applock'
import {
  SUPPORT_SENDER_EMAIL,
  fetchDeliveryStatus,
  normalizeIranPhoneClient,
  resetPasswordWithVerifiedOtp,
  sendOtpCode,
  toE164IranPhone,
  verifyOtpCode,
  type DeliveryStatus,
  type OtpChannel,
} from '../lib/authOtpClient'
import { getTotpSecondsRemaining, normalizeDigits } from '../lib/totp'
import {
  clearCloudDirty,
  isOnlineSyncEnabled,
  loadSession,
  notifyUser,
  pullSnapshot,
  recoverWithCode,
  setOnlineSyncEnabled,
  setShowSecurityOnboarding,
  saveSession,
  signIn,
  signInWithPhone,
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
type RecoveryChannel = 'email' | 'sms' | 'totp' | 'recovery'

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

function TotpCountdown() {
  const [sec, setSec] = useState(() => getTotpSecondsRemaining())
  useEffect(() => {
    const id = window.setInterval(() => setSec(getTotpSecondsRemaining()), 1000)
    return () => window.clearInterval(id)
  }, [])
  return (
    <span className="auth-totp-timer tabular-nums" aria-label="زمان باقی‌مانده کد">
      {sec}ث
    </span>
  )
}

export function AuthGate({
  onUnlock,
  onAccountSwitch,
}: {
  onUnlock: () => void
  onAccountSwitch?: () => void
}) {
  const store = useStore()
  const extras = useExtras()
  const existing = loadSession()
  const activeAccountId = getActiveAccountId()
  const hasLocalAccount = Boolean(activeAccountId && hasPasswordVerifier())
  const localEmail = activeAccountId ? getLocalAccountEmail() : ''
  const [recovery] = useState(() => takeRecoveryFromUrl())
  const [mode, setMode] = useState<Mode>(
    recovery?.accessToken ? 'renew' : (activeAccountId && (existing || hasLocalAccount || lockEnabled())) ? 'unlock' : 'in',
  )
  const [recoveryToken] = useState(recovery?.accessToken ?? '')

  useEffect(() => {
    if (recovery) clearRecoveryFromUrl()
  }, [recovery])

  const lock = loadLock()
  const biometricAvailable = isBiometricActive(lock) && isWebAuthnSupported()
  const totpAvailable = isTotpActive(lock)
  const totpProviderLabel = getTotpProviderLabel(getTotpProvider(lock))
  const passwordEnabled = isPasswordUnlockEnabled(lock)

  const availableMethods = useMemo<UnlockMethod[]>(
    () => activeUnlockMethods(lock, { biometricSupported: isWebAuthnSupported() }),
    [lock],
  )

  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState(existing?.email ?? localEmail ?? lock.verifiedEmail ?? '')
  const [phone, setPhone] = useState(lock.verifiedPhone ?? '')
  const [loginId, setLoginId] = useState(existing?.email ?? localEmail ?? '')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [code, setCode] = useState('')
  const [copiedCode, setCopiedCode] = useState(false)
  const [pattern, setPattern] = useState<number[]>([])
  const [patternStatus, setPatternStatus] = useState<'idle' | 'error' | 'success'>('idle')
  const [pinInput, setPinInput] = useState('')
  const [totpInput, setTotpInput] = useState('')
  const [error, setError] = useState<string | null>(
    recovery?.error ? 'لینک بازیابی منقضی شده است. از روش‌های بازیابی زیر استفاده کنید.' : null,
  )
  const [info, setInfo] = useState<string | null>(() => takeAccountDeletedNotice())
  const [busy, setBusy] = useState(false)

  // OTP signup & reset state
  const [deliveryStatus, setDeliveryStatus] = useState<DeliveryStatus | null>(null)
  const [signupChannel, setSignupChannel] = useState<OtpChannel>('email')
  const [otpSentTo, setOtpSentTo] = useState<string | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [otpVerifiedToken, setOtpVerifiedToken] = useState<string | null>(null)
  const [otpVerifiedDest, setOtpVerifiedDest] = useState<string | null>(null)
  const [otpCooldown, setOtpCooldown] = useState(0)
  const [providerMissingNote, setProviderMissingNote] = useState<string | null>(null)
  const [recoveryChannel, setRecoveryChannel] = useState<RecoveryChannel>('email')

  const [biometricStatus, setBiometricStatus] = useState<'idle' | 'prompting' | 'success' | 'error'>('idle')
  const [biometricMsg, setBiometricMsg] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<UnlockMethod>(() => availableMethods[0] ?? 'password')

  // Keep activeTab strictly inside enabled methods whenever lock configuration changes
  useEffect(() => {
    if (availableMethods.length > 0 && !availableMethods.includes(activeTab)) {
      setActiveTab(availableMethods[0]!)
    }
  }, [availableMethods, activeTab])

  const smsEnabled = Boolean(deliveryStatus?.smsConfigured)

  useEffect(() => {
    void fetchDeliveryStatus().then((st) => setDeliveryStatus(st))
  }, [])

  useEffect(() => {
    if (!smsEnabled) {
      if (signupChannel === 'sms') setSignupChannel('email')
      if (recoveryChannel === 'sms') setRecoveryChannel('email')
    }
  }, [smsEnabled, signupChannel, recoveryChannel])

  useEffect(() => {
    if (otpCooldown <= 0) return
    const id = window.setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000)
    return () => window.clearTimeout(id)
  }, [otpCooldown])

  function resetOtpFlow() {
    setOtpSentTo(null)
    setOtpCode('')
    setOtpVerifiedToken(null)
    setOtpVerifiedDest(null)
    setProviderMissingNote(null)
    setError(null)
    setInfo(null)
  }

  async function adopt(session: CloudSession, _kind: 'in' | 'up') {
    // Only pull remote data into THIS account's own isolated database.
    // Never merge in-memory rows from a previously opened account!
    const remote = await pullSnapshot<Payload>(session)
    if (remote?.data) {
      const data = remote.data
      await withoutSync(async () => {
        await store.importCloud({
          accounts: data.accounts ?? [],
          transactions: data.transactions ?? [],
          plans: data.plans ?? [],
          items: data.items ?? [],
          customCategories: (data.customCategories as never) ?? [],
        })
        await extras.importLocal(data as unknown as Record<string, unknown>)
      })
      clearCloudDirty()
      localStorage.setItem(scopedKey('hy-cloud-seen'), String(remote.updatedAt))
      return
    }
    localStorage.setItem(scopedKey('hy-cloud-dirty'), '1')
  }

  function enterApp(accountPassword?: string) {
    onUnlock()
    window.setTimeout(() => {
      void extras.syncVaultWithAccountPassword(accountPassword).catch(() => {
        /* fallback unlock remains available inside the app */
      })
      if (isOnlineSyncEnabled()) {
        void syncProfile().catch(() => {
          /* profile sync retries when online */
        })
      }
    }, 0)
  }

  function switchAccountAndEnter() {
    if (onAccountSwitch) {
      onAccountSwitch()
      return
    }
    try {
      sessionStorage.setItem('hy-just-entered', '1')
    } catch {}
    window.location.reload()
  }

  async function enterDemoMode() {
    setError(null)
    setBusy(true)
    try {
      saveSession(null)
      setActiveAccountId(DEMO_ACCOUNT_ID)
      setOnlineSyncEnabled(false)
      clearCloudDirty()
      db.resetDbConnection()
      try {
        sessionStorage.setItem('hy-demo-mode', '1')
        sessionStorage.removeItem('hy-open-onboarding')
      } catch {}
      const existingAccounts = await db.listAccounts().catch(() => [])
      if (existingAccounts.length === 0) {
        const demo = demoDataset()
        await withoutSync(async () => {
          await db.replaceAllData(demo.accounts, demo.transactions, demo.plans, demo.items)
          await db.putPockets(demo.pockets)
          await db.putPocketTransfers([])
          await db.setKv('seeded', true)
        })
      }
      switchAccountAndEnter()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ورود به حالت دمو انجام نشد')
    } finally {
      setBusy(false)
    }
  }

  async function finish(session: CloudSession, kind: 'in' | 'up', phrase: string) {
    const prevAccountId = getActiveAccountId()
    const record = await registerOrUpdateCloudAccount(session, phrase, undefined, {
      forceFreshDb: kind === 'up',
    })
    setActiveAccountId(record.id)
    saveSession(session)
    if (kind === 'up') {
      enablePageGuides(record.id)
    }
    if (prevAccountId !== record.id) {
      db.resetDbConnection()
      switchAccountAndEnter()
      return
    }
    rememberAccountPassword(phrase)
    if (isOnlineSyncEnabled()) {
      await adopt(session, kind)
    }
    enterApp(phrase)
  }

  async function handleSendOtp(channel: OtpChannel, purpose: 'signup' | 'reset') {
    setError(null)
    setInfo(null)
    setProviderMissingNote(null)
    const rawDest = channel === 'email' ? email.trim() : phone.trim()
    if (channel === 'email' && !rawDest.includes('@')) {
      setError('لطفاً یک ایمیل معتبر وارد کنید.')
      return
    }
    if (channel === 'sms' && !normalizeIranPhoneClient(rawDest)) {
      setError('لطفاً شماره موبایل معتبر وارد کنید (مثال: 09123456789).')
      return
    }
    setBusy(true)
    try {
      const res = await sendOtpCode({ channel, purpose, destination: rawDest })
      if (!res.ok) {
        if (res.code === 'PROVIDER_NOT_CONFIGURED') {
          setProviderMissingNote(res.error)
        } else {
          setError(res.error)
        }
        return
      }
      setOtpSentTo(res.maskedDestination)
      setOtpCooldown(res.resendAfterSec)
      setInfo(
        channel === 'email'
          ? `کد تأیید ۶ رقمی از طرف ${SUPPORT_SENDER_EMAIL} به ${res.maskedDestination} ارسال شد.`
          : `کد تأیید ۶ رقمی به شماره ${res.maskedDestination} پیامک شد.`,
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyOtp(channel: OtpChannel, purpose: 'signup' | 'reset') {
    setError(null)
    const rawDest = channel === 'email' ? email.trim() : phone.trim()
    const cleanCode = normalizeDigits(otpCode)
    if (cleanCode.length !== 6) {
      setError('کد تأیید ۶ رقمی را به‌صورت کامل وارد کنید.')
      return
    }
    setBusy(true)
    try {
      const res = await verifyOtpCode({ channel, purpose, destination: rawDest, code: cleanCode })
      if (!res.ok) {
        setError(res.error)
        return
      }
      setOtpVerifiedToken(res.verificationToken)
      setOtpVerifiedDest(res.destination)
      setVerifiedContact(channel, res.destination)
      setInfo(channel === 'email' ? 'ایمیل شما با موفقیت تأیید شد.' : 'شماره موبایل شما با موفقیت تأیید شد.')
    } finally {
      setBusy(false)
    }
  }

  async function submitLogin() {
    setError(null)
    const identifier = loginId.trim()
    const isPhone = smsEnabled && Boolean(normalizeIranPhoneClient(identifier))
    if (!isPhone && !identifier.includes('@')) {
      setError(smsEnabled ? 'ایمیل یا شماره موبایل معتبر وارد کنید' : 'ایمیل معتبر وارد کنید')
      return
    }
    if (password.length < 6) {
      setError('رمز عبور حداقل ۶ کاراکتر است')
      return
    }
    setBusy(true)
    try {
      // 1. Check isolated local accounts first (enables instant offline login for local-only accounts).
      if (!isPhone) {
        const localMatch = await verifyLocalAccountCredentials(identifier, password)
        if (localMatch && localMatch.kind === 'local') {
          saveSession(null)
          setActiveAccountId(localMatch.id)
          db.resetDbConnection()
          rememberAccountPassword(password)
          switchAccountAndEnter()
          return
        }
        // If it's a registered cloud account on this device, try cloud login first, fallback offline if unreachable.
        if (localMatch && localMatch.kind === 'cloud') {
          try {
            const session = await signIn(identifier, password)
            await finish(session, 'in', password)
            return
          } catch {
            setActiveAccountId(localMatch.id)
            db.resetDbConnection()
            rememberAccountPassword(password)
            switchAccountAndEnter()
            return
          }
        }
      }

      // 2. Cloud sign-in (gives each cloud user their own isolated IndexedDB database).
      const session = isPhone
        ? await signInWithPhone(toE164IranPhone(identifier)!, password)
        : await signIn(identifier, password)
      await finish(session, 'in', password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ایمیل یا رمز عبور نادرست است')
    } finally {
      setBusy(false)
    }
  }

  async function submitSignUp() {
    setError(null)
    const trimmedEmail = email.trim().toLowerCase()
    const cleanFirst = firstName.trim()
    const cleanLast = lastName.trim()

    if (!trimmedEmail.includes('@')) {
      setError('لطفاً یک ایمیل معتبر وارد کنید')
      return
    }
    if (password.length < 6) {
      setError('رمز عبور حداقل ۶ کاراکتر است')
      return
    }
    if (password !== again) {
      setError('تکرار رمز عبور یکسان نیست')
      return
    }

    setBusy(true)
    try {
      const displayName = [cleanFirst, cleanLast].filter(Boolean).join(' ') || trimmedEmail.split('@')[0] || 'کاربر حساب‌یار'
      // 1. Register a brand-new account with its OWN isolated IndexedDB database & PBKDF2 hash.
      const account = await registerLocalAccount({
        email: trimmedEmail,
        password,
        displayName,
      })

      // 2. Detach any previous cloud session and switch strictly into the new account's database.
      saveSession(null)
      setActiveAccountId(account.id)
      db.resetDbConnection()

      // 3. New accounts default strictly to local device storage — zero online DB writes.
      setOnlineSyncEnabled(false)
      clearCloudDirty()

      const localProfile = {
        id: account.id,
        email: trimmedEmail,
        firstName: cleanFirst,
        lastName: cleanLast,
        displayName,
        updatedAt: Date.now(),
      }
      await db.setKv('userProfile', localProfile)
      await Promise.all([
        db.setKv('cheques', []),
        db.setKv('chequeBooks', []),
        db.setKv('debts', []),
        db.setKv('investments', []),
        db.setKv('dongEvents', []),
        db.setKv('budgets', []),
        db.setKv('goals', []),
      ])
      enablePageGuides(account.id)
      setShowSecurityOnboarding(true)
      rememberAccountPassword(password)

      // 4. Switch cleanly into the new isolated account without reloading the iframe.
      switchAccountAndEnter()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ساخت حساب محلی ناموفق بود')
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
    if (!session && !hasPasswordVerifier()) {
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
      if (!session) {
        setError('رمز حساب نادرست است')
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

  async function unlockWithTotp() {
    setError(null)
    if (!totpInput.trim()) {
      setError('کد ۶ رقمی Google Authenticator یا کد پشتیبان را وارد کنید')
      return
    }
    setBusy(true)
    try {
      const res = await verifyTotpOrBackup(totpInput)
      if (res.ok) {
        if (res.usedBackup) notifyUser('با کد پشتیبان یک‌بارمصرف وارد شدید')
        enterApp()
        return
      }
      setError('کد نامعتبر یا منقضی شده است')
      setTotpInput('')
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

  async function submitResetWithOtp() {
    setError(null)
    if (!otpVerifiedToken) {
      setError('ابتدا کد تأیید ۶ رقمی را تأیید کنید.')
      return
    }
    if (password.length < 6 || password !== again) {
      setError('رمز تازه حداقل ۶ حرف است و تکرار آن باید یکسان باشد')
      return
    }
    setBusy(true)
    try {
      const res = await resetPasswordWithVerifiedOtp({
        verificationToken: otpVerifiedToken,
        newPassword: password,
      })
      if (!res.ok) {
        if (res.code === 'CLOUD_ADMIN_NOT_CONFIGURED') {
          const targetEmail = existing?.email || email.trim()
          await savePasswordVerifier(targetEmail, password)
          notifyUser('رمز ورود محلی تغییر یافت')
          setInfo('هویت شما تأیید و رمز محلی این دستگاه به‌روزرسانی شد. برای تغییر مستقیم رمز ابری، تنظیم کلید سرور الزامی است.')
          enterApp(password)
          return
        }
        setError(res.error)
        return
      }
      const dest =
        otpVerifiedDest ||
        (recoveryChannel === 'email' ? email.trim().toLowerCase() : toE164IranPhone(phone.trim())!)
      const session = recoveryChannel === 'email'
        ? await signIn(dest, password)
        : await signInWithPhone(dest, password)
      await finish(session, 'in', password)
      notifyUser('رمز حساب با موفقیت بازیابی شد')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تغییر رمز ناموفق بود')
    } finally {
      setBusy(false)
    }
  }

  async function submitResetWithTotp() {
    setError(null)
    if (!totpInput.trim()) {
      setError(`کد ۶ رقمی ${totpProviderLabel} یا کد پشتیبان را وارد کنید`)
      return
    }
    if (password.length < 6 || password !== again) {
      setError('رمز تازه حداقل ۶ حرف است و تکرار آن باید یکسان باشد')
      return
    }
    setBusy(true)
    try {
      const check = await verifyTotpOrBackup(totpInput)
      if (!check.ok) {
        setError(`کد ${totpProviderLabel} نامعتبر یا منقضی است`)
        return
      }
      const currentSession = loadSession()
      if (currentSession) {
        try {
          await updatePassword(currentSession.accessToken, password)
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : 'تغییر رمز حساب ابری انجام نشد. از روش کد بازیابی ایمیل استفاده کنید.',
          )
          return
        }
        await savePasswordVerifier(currentSession.email, password)
      } else {
        await savePasswordVerifier(email.trim() || 'local@hesabyar', password)
      }
      notifyUser(`هویت با ${totpProviderLabel} تأیید و رمز عبور جدید ثبت شد`)
      enterApp(password)
    } finally {
      setBusy(false)
    }
  }

  async function resetWithRecoveryCode() {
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
      ? availableMethods.length > 1
        ? 'برای ادامه یکی از روش‌های فعال ورود را انتخاب کنید'
        : 'هویت خود را برای ورود تأیید کنید'
      : mode === 'up'
        ? smsEnabled
          ? 'ثبت‌نام امن با تأیید ایمیل یا شماره موبایل'
          : 'ثبت‌نام امن با تأیید ایمیل'
        : mode === 'in'
          ? 'مدیریت یکپارچه حساب‌ها، اقساط، چک و بدهی‌ها'
          : mode === 'code-show'
            ? 'این کد را در جای امنی نگه دارید'
            : 'یکی از روش‌های تأیید هویت را برای تغییر رمز انتخاب کنید'

  const tabMeta: Record<UnlockMethod, { label: string; icon: React.ReactNode }> = {
    biometric: {
      label: 'بیومتریک',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" />
          <path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
          <path d="M2 12a10 10 0 0 1 18-6" />
          <path d="M9 6.8a6 6 0 0 1 9 5.2v2" />
        </svg>
      ),
    },
    pin: {
      label: 'پین',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="6" height="6" rx="1.5" />
          <rect x="15" y="3" width="6" height="6" rx="1.5" />
          <rect x="3" y="15" width="6" height="6" rx="1.5" />
          <rect x="15" y="15" width="6" height="6" rx="1.5" />
        </svg>
      ),
    },
    pattern: {
      label: 'الگو',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="6" cy="6" r="2" />
          <circle cx="18" cy="6" r="2" />
          <circle cx="6" cy="18" r="2" />
          <circle cx="18" cy="18" r="2" />
          <path d="m7.5 7.5 9 9M16.5 7.5l-4.5 4.5" />
        </svg>
      ),
    },
    totp: {
      label: 'کد تأیید',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      ),
    },
    password: {
      label: 'رمز',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="11" width="18" height="11" rx="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
      ),
    },
  }

  return (
    <div className="auth-screen">
      <div className="auth-ambient is-a" aria-hidden="true" />
      <div className="auth-ambient is-b" aria-hidden="true" />

      <div className="auth-container">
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

        <main className="auth-card">
          {store.error ? (
            <div className="auth-alert is-error" role="alert">
              <span>{store.error}</span>
            </div>
          ) : null}

          {error ? (
            <div className="auth-alert is-error" role="alert">
              <span>{error}</span>
            </div>
          ) : null}

          {info ? (
            <div className="auth-alert is-info">
              <span>{info}</span>
            </div>
          ) : null}

          {providerMissingNote ? (
            <div className="auth-alert is-warn">
              <span>{providerMissingNote}</span>
            </div>
          ) : null}

          {/* ── 1. RETURNING UNLOCK SCREEN (ONLY ENABLED METHODS SHOWN) ── */}
          {mode === 'unlock' ? (
            <div className="auth-body">
              {availableMethods.length === 0 ? (
                <div className="auth-form">
                  <p className="auth-note-center">
                    تمام قفل‌های ورود در تنظیمات غیرفعال هستند. می‌توانید مستقیماً وارد شوید.
                  </p>
                  <button className="auth-primary-btn" type="button" onClick={() => enterApp()}>
                    <span>ورود به حساب‌یار</span>
                  </button>
                </div>
              ) : (
                <>
                  {availableMethods.length > 1 ? (
                    <div className="auth-tabs is-scrollable" role="tablist" aria-label="روش ورود">
                      {availableMethods.map((method) => (
                        <button
                          key={method}
                          type="button"
                          role="tab"
                          aria-selected={activeTab === method}
                          className={`auth-tab${activeTab === method ? ' is-active' : ''}`}
                          onClick={() => {
                            setActiveTab(method)
                            setError(null)
                            if (method === 'pattern') {
                              setPattern([])
                              setPatternStatus('idle')
                            }
                            if (method === 'biometric' && (biometricStatus === 'error' || biometricStatus === 'idle')) {
                              void triggerBiometricPrompt(false)
                            }
                          }}
                        >
                          {tabMeta[method].icon}
                          <span>{tabMeta[method].label}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}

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
                        <input
                          className="auth-input is-pin tabular-nums"
                          type="password"
                          inputMode="numeric"
                          maxLength={6}
                          placeholder="پین ورود (۴ تا ۶ رقم)"
                          dir="ltr"
                          autoFocus
                          value={pinInput}
                          onChange={(e) => setPinInput(normalizeDigits(e.target.value).slice(0, 6))}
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

                  {/* Google Authenticator Panel */}
                  {activeTab === 'totp' && totpAvailable ? (
                    <div className="auth-form">
                      <div className="auth-totp-head">
                        <span>کد ۶ رقمی Google Authenticator</span>
                        <TotpCountdown />
                      </div>
                      <div className="auth-input-wrap">
                        <input
                          className="auth-input is-pin tabular-nums"
                          type="text"
                          inputMode="text"
                          maxLength={9}
                          placeholder="• • • • • •"
                          dir="ltr"
                          autoComplete="one-time-code"
                          autoFocus
                          value={totpInput}
                          onChange={(e) => setTotpInput(e.target.value.toUpperCase().slice(0, 9))}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void unlockWithTotp()
                          }}
                        />
                      </div>
                      <p className="auth-hint-line">
                        می‌توانید کد پشتیبان یک‌بارمصرف (مثال: ABCD-EFGH) را هم وارد کنید.
                      </p>
                      <button
                        className="auth-primary-btn"
                        type="button"
                        disabled={busy || totpInput.trim().length < 6}
                        onClick={() => void unlockWithTotp()}
                      >
                        {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                        <span>{busy ? 'در حال بررسی…' : 'تأیید و ورود'}</span>
                      </button>
                    </div>
                  ) : null}

                  {/* Password Panel */}
                  {activeTab === 'password' && passwordEnabled ? (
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
                </>
              )}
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
                  onClick={() => { resetOtpFlow(); setMode('in') }}
                >
                  ورود
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'up'}
                  className={`auth-tab${mode === 'up' ? ' is-active' : ''}`}
                  onClick={() => { resetOtpFlow(); setMode('up') }}
                >
                  ساخت حساب
                </button>
              </div>

              {mode === 'in' ? (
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
                      type="text"
                      inputMode="email"
                      autoComplete="username"
                      dir="ltr"
                      placeholder={smsEnabled ? 'ایمیل یا شماره موبایل (09...)' : 'ایمیل'}
                      value={loginId}
                      onChange={(e) => setLoginId(e.target.value)}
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
                      autoComplete="current-password"
                      placeholder="رمز عبور (حداقل ۶ حرف)"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void submitLogin()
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

                  <button className="auth-primary-btn" type="button" disabled={busy} onClick={() => void submitLogin()}>
                    {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                    <span>{busy ? 'در حال ورود…' : 'ورود به حساب'}</span>
                  </button>

                  <button
                    className="auth-text-btn"
                    type="button"
                    onClick={() => { resetOtpFlow(); setRecoveryChannel('email'); setMode('forgot') }}
                  >
                    رمز عبور را فراموش کرده‌ام
                  </button>

                  <div className="hy-auth-demo-divider">
                    <span>یا بدون ثبت‌نام امتحان کنید</span>
                  </div>
                  <button
                    className="auth-secondary-btn hy-auth-demo-btn"
                    type="button"
                    disabled={busy}
                    onClick={() => void enterDemoMode()}
                  >
                    <span>ورود به حالت دمو (مشاهده صفحات داخلی)</span>
                  </button>
                </div>
              ) : (
                <div className="auth-form">
                  <div className="auth-input-wrap">
                    <input
                      className="auth-input is-plain"
                      type="text"
                      autoComplete="given-name"
                      placeholder="نام (اختیاری)"
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                    />
                  </div>
                  <div className="auth-input-wrap">
                    <input
                      className="auth-input is-plain"
                      type="text"
                      autoComplete="family-name"
                      placeholder="نام خانوادگی (اختیاری)"
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                    />
                  </div>
                  <div className="auth-input-wrap">
                    <input
                      className="auth-input is-plain"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      dir="ltr"
                      placeholder="example@gmail.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                  <div className="auth-input-wrap">
                    <input
                      className="auth-input is-plain"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="رمز عبور (حداقل ۶ حرف)"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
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
                  <div className="auth-input-wrap">
                    <input
                      className="auth-input is-plain"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="تکرار رمز عبور"
                      value={again}
                      onChange={(e) => setAgain(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void submitSignUp()
                      }}
                    />
                  </div>
                  <p className="auth-hint-line" style={{ lineHeight: 1.7 }}>
                    اطلاعات حساب به‌صورت پیش‌فرض فقط روی حافظه این دستگاه ذخیره می‌شود. کد تأیید و همگام‌سازی آنلاین را بعداً می‌توانید از تنظیمات فعال کنید.
                  </p>
                  <button
                    className="auth-primary-btn"
                    type="button"
                    disabled={busy}
                    onClick={() => void submitSignUp()}
                  >
                    {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                    <span>{busy ? 'در حال ساخت حساب…' : 'ساخت حساب و ورود'}</span>
                  </button>

                  <div className="hy-auth-demo-divider">
                    <span>یا برای بررسی سریع ظاهر برنامه</span>
                  </div>
                  <button
                    className="auth-secondary-btn hy-auth-demo-btn"
                    type="button"
                    disabled={busy}
                    onClick={() => void enterDemoMode()}
                  >
                    <span>ورود به حالت دمو (مشاهده صفحات داخلی)</span>
                  </button>
                </div>
              )}
            </div>
          ) : null}

          {/* ── 3. UNIFIED PASSWORD RECOVERY (SMS / EMAIL / AUTHENTICATOR / RECOVERY CODE) ── */}
          {mode === 'forgot' || mode === 'code' ? (
            <div className="auth-body">
              <div className="auth-tabs is-scrollable" role="tablist" aria-label="روش بازیابی">
                <button
                  type="button"
                  role="tab"
                  aria-selected={recoveryChannel === 'email'}
                  className={`auth-tab${recoveryChannel === 'email' ? ' is-active' : ''}`}
                  onClick={() => { setRecoveryChannel('email'); resetOtpFlow() }}
                >
                  ایمیل
                </button>
                {smsEnabled ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={recoveryChannel === 'sms'}
                    className={`auth-tab${recoveryChannel === 'sms' ? ' is-active' : ''}`}
                    onClick={() => { setRecoveryChannel('sms'); resetOtpFlow() }}
                  >
                    پیامک
                  </button>
                ) : null}
                {totpAvailable ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={recoveryChannel === 'totp'}
                    className={`auth-tab${recoveryChannel === 'totp' ? ' is-active' : ''}`}
                    onClick={() => { setRecoveryChannel('totp'); resetOtpFlow(); setTotpInput('') }}
                  >
                    {totpProviderLabel.replace(' Authenticator', '')} Auth
                  </button>
                ) : null}
                <button
                  type="button"
                  role="tab"
                  aria-selected={recoveryChannel === 'recovery'}
                  className={`auth-tab${recoveryChannel === 'recovery' ? ' is-active' : ''}`}
                  onClick={() => { setRecoveryChannel('recovery'); resetOtpFlow() }}
                >
                  کد بازیابی
                </button>
              </div>

              {/* Email / SMS OTP Recovery */}
              {recoveryChannel === 'email' || recoveryChannel === 'sms' ? (
                <div className="auth-form">
                  <div className="auth-input-wrap">
                    <input
                      className="auth-input is-plain tabular-nums"
                      type={recoveryChannel === 'email' ? 'email' : 'tel'}
                      dir="ltr"
                      disabled={Boolean(otpVerifiedToken)}
                      placeholder={recoveryChannel === 'email' ? 'ایمیل حساب کاربری' : 'شماره موبایل (09123456789)'}
                      value={recoveryChannel === 'email' ? email : phone}
                      onChange={(e) =>
                        recoveryChannel === 'email'
                          ? setEmail(e.target.value)
                          : setPhone(normalizeDigits(e.target.value).slice(0, 11))
                      }
                    />
                  </div>

                  {!otpVerifiedToken ? (
                    <>
                      <button
                        className="auth-primary-btn"
                        type="button"
                        disabled={busy || otpCooldown > 0}
                        onClick={() => void handleSendOtp(recoveryChannel, 'reset')}
                      >
                        {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                        <span>
                          {otpCooldown > 0
                            ? `ارسال مجدد (${otpCooldown}ث)`
                            : recoveryChannel === 'email'
                              ? 'ارسال کد به ایمیل'
                              : 'ارسال کد پیامکی'}
                        </span>
                      </button>

                      {recoveryChannel === 'email' ? (
                        <p className="auth-hint-line">
                          کد بازیابی ۶ رقمی انگلیسی از نشانی <span dir="ltr">{SUPPORT_SENDER_EMAIL}</span> به ایمیل شما ارسال می‌شود.
                        </p>
                      ) : null}

                      {otpSentTo ? (
                        <div className="auth-otp-box">
                          <div className="auth-input-wrap">
                            <input
                              className="auth-input is-pin tabular-nums"
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              dir="ltr"
                              placeholder="کد ۶ رقمی"
                              autoComplete="one-time-code"
                              value={otpCode}
                              onChange={(e) => setOtpCode(normalizeDigits(e.target.value).slice(0, 6))}
                            />
                          </div>
                          <button
                            className="auth-primary-btn"
                            type="button"
                            disabled={busy || otpCode.length !== 6}
                            onClick={() => void handleVerifyOtp(recoveryChannel, 'reset')}
                          >
                            <span>تأیید کد</span>
                          </button>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <div className="auth-verified-chip">✓ هویت شما تأیید شد — رمز جدید را وارد کنید</div>
                      <div className="auth-input-wrap">
                        <input
                          className="auth-input is-plain"
                          type={showPassword ? 'text' : 'password'}
                          placeholder="رمز تازه (حداقل ۶ حرف)"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                        />
                      </div>
                      <div className="auth-input-wrap">
                        <input
                          className="auth-input is-plain"
                          type={showPassword ? 'text' : 'password'}
                          placeholder="تکرار رمز تازه"
                          value={again}
                          onChange={(e) => setAgain(e.target.value)}
                        />
                      </div>
                      <button className="auth-primary-btn" type="button" disabled={busy} onClick={() => void submitResetWithOtp()}>
                        {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                        <span>ثبت رمز تازه</span>
                      </button>
                    </>
                  )}
                </div>
              ) : null}

              {/* Authenticator (Google / Microsoft) Recovery */}
              {recoveryChannel === 'totp' && totpAvailable ? (
                <div className="auth-form">
                  <div className="auth-totp-head">
                    <span>کد ۶ رقمی {totpProviderLabel} یا کد پشتیبان</span>
                    <TotpCountdown />
                  </div>
                  <div className="auth-input-wrap">
                    <input
                      className="auth-input is-pin tabular-nums"
                      dir="ltr"
                      maxLength={9}
                      placeholder="• • • • • •"
                      value={totpInput}
                      onChange={(e) => setTotpInput(e.target.value.toUpperCase().slice(0, 9))}
                    />
                  </div>
                  <div className="auth-input-wrap">
                    <input
                      className="auth-input is-plain"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="رمز تازه (حداقل ۶ حرف)"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                  <div className="auth-input-wrap">
                    <input
                      className="auth-input is-plain"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="تکرار رمز تازه"
                      value={again}
                      onChange={(e) => setAgain(e.target.value)}
                    />
                  </div>
                  <button className="auth-primary-btn" type="button" disabled={busy} onClick={() => void submitResetWithTotp()}>
                    {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                    <span>تأیید و ثبت رمز تازه</span>
                  </button>
                </div>
              ) : null}

              {/* Classic 12-char Recovery Code */}
              {recoveryChannel === 'recovery' ? (
                <div className="auth-form">
                  <div className="auth-input-wrap">
                    <input className="auth-input is-plain" type="email" dir="ltr" placeholder="ایمیل حساب" value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                  <div className="auth-input-wrap">
                    <input className="auth-input is-plain tabular-nums" dir="ltr" placeholder="کد بازیابی ۱۲ کاراکتری" value={code} onChange={(e) => setCode(e.target.value)} />
                  </div>
                  <div className="auth-input-wrap">
                    <input className="auth-input is-plain" type={showPassword ? 'text' : 'password'} placeholder="رمز تازه (حداقل ۶ حرف)" value={password} onChange={(e) => setPassword(e.target.value)} />
                  </div>
                  <div className="auth-input-wrap">
                    <input className="auth-input is-plain" type={showPassword ? 'text' : 'password'} placeholder="تکرار رمز تازه" value={again} onChange={(e) => setAgain(e.target.value)} />
                  </div>
                  <button className="auth-primary-btn" type="button" disabled={busy} onClick={() => void resetWithRecoveryCode()}>
                    {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                    <span>ثبت رمز تازه</span>
                  </button>
                </div>
              ) : null}

              <div className="auth-sub-links">
                <button
                  className="auth-text-btn"
                  type="button"
                  onClick={() => { resetOtpFlow(); setMode(existing ? 'unlock' : 'in') }}
                >
                  بازگشت به ورود
                </button>
              </div>
            </div>
          ) : null}

          {/* ── 4. RENEW FROM EMAIL LINK ── */}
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

          {/* ── 5. SHOW RECOVERY CODE AFTER SIGN UP ── */}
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

        {mode === 'unlock' ? (
          <footer className="auth-footer">
            <button
              className="auth-text-btn"
              type="button"
              onClick={() => {
                resetOtpFlow()
                if (!email && (existing?.email || localEmail)) setEmail(existing?.email || localEmail)
                setRecoveryChannel('email')
                setMode('forgot')
              }}
            >
              فراموشی رمز عبور
            </button>
            <button
              className="auth-text-btn"
              type="button"
              disabled={busy}
              onClick={() => void enterDemoMode()}
            >
              ورود به حالت دمو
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
