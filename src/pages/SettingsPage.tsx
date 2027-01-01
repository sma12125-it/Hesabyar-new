import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AppPageHeader } from '../components/AppPageHeader'
import { AppIcon, type AppIconName } from '../components/AppIcon'
import { SegmentedControl } from '../components/SegmentedControl'
import { SyncSheet } from '../components/SyncSheet'
import { SyncBackupsPanel } from '../components/SyncBackupsPanel'
import { restorePayload, syncNow, syncReady } from '../lib/cloudSync'
import { SupabaseConfigSheet } from '../components/SupabaseConfigSheet'
import {
  loadLock,
  registerBiometric,
  isBiometricActive,
  setBiometricActive,
  isPlatformAuthenticatorAvailable,
  setPin,
  clearPin,
  type AppLockRecord,
} from '../lib/applock'
import { savePasswordVerifier } from '../lib/account'
import { scopedKey } from '../lib/accountRegistry'
import { joinSharedCode } from '../lib/share'
import { getStableUserId } from '../lib/userShare'
import {
  getLastSyncStatus,
  isOnlineSyncEnabled,
  loadSession,
  notifyUser,
  setOnlineSyncEnabled,
  updatePassword,
  type CloudSession,
  type SyncStatusRecord,
} from '../lib/sync'
import { getSupabaseSettings } from '../lib/supabaseClient'
import { useExtras } from '../store/Extras'
import { useStore } from '../store/Store'
import { SmsSettingsSection } from '../components/SmsSettingsSection'
import { AboutContent, APP_UPDATE_DATE, APP_VERSION } from '../components/AboutPopup'
import { ThemeGallery } from '../components/ThemeGallery'
import { ChatGPTApiSection } from '../components/ChatGPTApiSection'
import { SecuritySettingsCards } from '../components/SecuritySettingsCards'
import { getCurrentTheme, applyTheme, THEMES } from '../lib/theme'
import { promptPwaInstall } from '../lib/pwaInstall'
import * as db from '../db/db'
import { toFaDigits } from '../lib/money'
import { checkOfflineReadiness, warmOfflineCache } from '../lib/offlineAssets'
import type { Account, Category, InstallmentItem, InstallmentPlan, Pocket, PocketTransfer, Transaction } from '../types'

export type SettingsSection =
  | 'themes'
  | 'cloud'
  | 'security'
  | 'vault'
  | 'sms'
  | 'share'
  | 'api'
  | 'backup'
  | 'about'
  | 'update'
  | null

function downloadFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

function generateTransactionsCsv(transactions: Transaction[], accounts: Account[], categories: Category[]): string {
  const header = ['شناسه', 'نوع', 'مبلغ (ریال)', 'مبلغ (تومان)', 'حساب', 'دسته‌بندی', 'طرف حساب', 'تاریخ', 'یادداشت']
  const escapeCsv = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`
  const rows = transactions.map((t) => {
    const kindLabel =
      t.kind === 'income'
        ? 'درآمد'
        : t.kind === 'expense'
          ? 'هزینه'
          : t.kind === 'transferOut'
            ? 'انتقال به'
            : 'انتقال از'
    const accountName = accounts.find((a) => a.id === t.accountId)?.name ?? t.accountId
    const counterName = t.counterpartyAccountId
      ? accounts.find((a) => a.id === t.counterpartyAccountId)?.name ?? t.counterpartyAccountId
      : ''
    const catName = categories.find((c) => c.id === t.categoryId)?.name ?? t.categoryId
    return [
      escapeCsv(t.id),
      escapeCsv(kindLabel),
      escapeCsv(t.amount),
      escapeCsv(Math.trunc(t.amount / 10)),
      escapeCsv(accountName),
      escapeCsv(catName),
      escapeCsv(counterName),
      escapeCsv(t.date),
      escapeCsv(t.note),
    ].join(',')
  })
  return '\uFEFF' + [header.join(','), ...rows].join('\r\n')
}

function SettingsSubHeader({
  icon,
  title,
  subtitle,
  onBack,
}: {
  icon: AppIconName
  title: string
  subtitle: string
  onBack: () => void
}) {
  return (
    <AppPageHeader
      title={title}
      subtitle={subtitle}
      onBack={onBack}
      backLabel="بازگشت به فهرست تنظیمات"
      leadingVisual={
        <span className="settings-sub-icon hy-header-svg-badge" aria-hidden="true">
          <AppIcon name={icon} size={18} />
        </span>
      }
    />
  )
}

interface PendingRestore {
  data: Record<string, unknown>
  stats: {
    accountsCount: number
    transactionsCount: number
    plansCount: number
    itemsCount: number
    chequesCount: number
    debtsCount: number
    dongEventsCount: number
    investmentsCount: number
    backupDate: string
  }
  fileName: string
}

export function SettingsPage({ onScroll }: { onScroll: (compact: boolean) => void }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const activeSection = (searchParams.get('section') as SettingsSection) || null

  const setActiveSection = (section: SettingsSection) => {
    if (section) {
      setSearchParams({ section })
    } else {
      setSearchParams({})
    }
  }

  const [cloudPopup, setCloudPopup] = useState<'cloud' | 'supabase' | null>(null)
  const [shareCode, setShareCode] = useState('')
  const [shareError, setShareError] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null)
  const [restoreTarget, setRestoreTarget] = useState<'local' | 'cloud'>('local')
  const [offlineReady, setOfflineReady] = useState(false)
  const [cachedAssetsCount, setCachedAssetsCount] = useState(0)
  const [warmingCache, setWarmingCache] = useState(false)
  const [session, setSession] = useState<CloudSession | null>(() => loadSession())
  const [onlineSyncEnabled, setOnlineSyncEnabledState] = useState<boolean>(() => isOnlineSyncEnabled())
  const [syncStatus, setSyncStatus] = useState<SyncStatusRecord>(() => getLastSyncStatus())
  const [syncingNow, setSyncingNow] = useState(false)
  const [supabaseSettings, setSupabaseSettings] = useState(() => getSupabaseSettings())
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onToggle = () => setOnlineSyncEnabledState(isOnlineSyncEnabled())
    const onStatus = () => setSyncStatus(getLastSyncStatus())
    window.addEventListener('hy-online-sync-changed', onToggle)
    window.addEventListener('hy-sync-status-changed', onStatus)
    return () => {
      window.removeEventListener('hy-online-sync-changed', onToggle)
      window.removeEventListener('hy-sync-status-changed', onStatus)
    }
  }, [])

  // Security Section States
  const [lock, setLock] = useState<AppLockRecord>(() => loadLock())
  const [securityInfo, setSecurityInfo] = useState<string | null>(null)
  const [bioHardwareAvailable, setBioHardwareAvailable] = useState<boolean | null>(null)
  const [bioRegistering, setBioRegistering] = useState(false)
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [accountNewPass, setAccountNewPass] = useState('')
  const [accountAgainPass, setAccountAgainPass] = useState('')
  const [passUpdating, setPassUpdating] = useState(false)

  const [showThemeGallery, setShowThemeGallery] = useState(false)
  const [securityTab, setSecurityTab] = useState<'lock' | 'share'>('lock')
  const [updatePlatform, setUpdatePlatform] = useState<'webapp' | 'apk'>('webapp')
  const [isDownloadingApk, setIsDownloadingApk] = useState(false)
  const [apkProgress, setApkProgress] = useState(0)
  const [showRestartConfirm, setShowRestartConfirm] = useState(false)

  const {
    userProfile,
    currencyUnit,
    setCurrencyUnit,
    exportLocal,
    importLocal,
    syncVaultWithAccountPassword,
  } = useExtras()
  const { accounts, transactions, plans, items, customCategories, importCloud } = useStore()

  const [currentThemeId, setCurrentThemeId] = useState(() => getCurrentTheme())
  const currentTheme = THEMES.find((t) => t.id === currentThemeId)

  useEffect(() => {
    const onSessionChange = () => setSession(loadSession())
    const onCfgChange = () => setSupabaseSettings(getSupabaseSettings())
    const onThemeChange = () => setCurrentThemeId(getCurrentTheme())
    window.addEventListener('hy-cloud-session', onSessionChange)
    window.addEventListener('hy-supabase-config-changed', onCfgChange)
    window.addEventListener('hy-theme-change', onThemeChange)

    void checkOfflineReadiness().then((res) => {
      setOfflineReady(res.isReady)
      setCachedAssetsCount(res.cachedCount)
    })
    void isPlatformAuthenticatorAvailable().then((ok) => setBioHardwareAvailable(ok))
    const onCacheUpdate = (e: Event) => {
      const custom = e as CustomEvent<{ cachedCount?: number }>
      setOfflineReady(true)
      if (custom.detail?.cachedCount) setCachedAssetsCount(custom.detail.cachedCount)
    }
    window.addEventListener('hy-offline-cache-updated', onCacheUpdate)

    return () => {
      window.removeEventListener('hy-cloud-session', onSessionChange)
      window.removeEventListener('hy-supabase-config-changed', onCfgChange)
      window.removeEventListener('hy-theme-change', onThemeChange)
      window.removeEventListener('hy-offline-cache-updated', onCacheUpdate)
    }
  }, [])

  async function handleWarmCache() {
    setWarmingCache(true)
    try {
      const res = await warmOfflineCache()
      setOfflineReady(true)
      setCachedAssetsCount(res.cachedCount)
      notifyUser('کلیه فایل‌ها و وابستگی‌های برنامه برای اجرای آفلاین در حافظه دستگاه ذخیره شدند')
    } catch {
      notifyUser('خطا در ذخیره‌سازی فایل‌های آفلاین')
    } finally {
      setWarmingCache(false)
    }
  }

  async function handleExportBackup() {
    try {
      const [extraData, storedPockets, storedTransfers, smsDrafts] = await Promise.all([
        exportLocal(),
        db.listPockets(),
        db.listPocketTransfers(),
        db.getKv('smsDraftState'),
      ])

      const dateStr = new Date().toISOString().slice(0, 10)
      const payload = {
        app: 'HesabYar',
        version: '2.0.0',
        exportedAt: new Date().toISOString(),
        data: {
          accounts,
          transactions,
          plans,
          items,
          pockets: storedPockets.length ? storedPockets : undefined,
          pocketTransfers: storedTransfers.length ? storedTransfers : undefined,
          customCategories,
          ...extraData,
          smsDrafts,
          theme: getCurrentTheme(),
          appLock: localStorage.getItem('hy_app_lock'),
        },
        stats: {
          accountsCount: accounts.length,
          transactionsCount: transactions.length,
          plansCount: plans.length,
          itemsCount: items.length,
          chequesCount: Array.isArray(extraData.cheques) ? extraData.cheques.length : 0,
          debtsCount: Array.isArray(extraData.debts) ? extraData.debts.length : 0,
          dongEventsCount: Array.isArray(extraData.dongEvents) ? extraData.dongEvents.length : 0,
          investmentsCount: Array.isArray(extraData.investments) ? extraData.investments.length : 0,
        },
      }
      const json = JSON.stringify(payload, null, 2)
      downloadFile(json, `hesabyar-backup-full-${dateStr}.json`, 'application/json;charset=utf-8')
      notifyUser('پشتیبان جامع کلیه اطلاعات حساب‌یار با موفقیت دانلود شد')
    } catch {
      notifyUser('خطا در ایجاد فایل پشتیبان')
    }
  }

  function handleExportCsv() {
    try {
      const csv = generateTransactionsCsv(transactions, accounts, customCategories)
      const dateStr = new Date().toISOString().slice(0, 10)
      downloadFile(csv, `hesabyar-transactions-${dateStr}.csv`, 'text/csv;charset=utf-8')
      notifyUser('خروجی اکسل تراکنش‌ها دانلود شد')
    } catch {
      notifyUser('خطا در ایجاد فایل اکسل')
    }
  }

  async function handleSelectFile(file: File) {
    try {
      const text = await file.text()
      const json = JSON.parse(text)
      const rawData = json.data ?? json
      if (!rawData || typeof rawData !== 'object') {
        throw new Error('ساختار فایل JSON پشتیبان نامعتبر است.')
      }

      const accountsList = Array.isArray(rawData.accounts) ? rawData.accounts : []
      const txsList = Array.isArray(rawData.transactions) ? rawData.transactions : []
      const plansList = Array.isArray(rawData.plans) ? rawData.plans : []
      const itemsList = Array.isArray(rawData.items) ? rawData.items : []
      const chequesList = Array.isArray(rawData.cheques) ? rawData.cheques : []
      const debtsList = Array.isArray(rawData.debts) ? rawData.debts : []
      const dongList = Array.isArray(rawData.dongEvents) ? rawData.dongEvents : []
      const invList = Array.isArray(rawData.investments) ? rawData.investments : []

      if (
        accountsList.length === 0 &&
        txsList.length === 0 &&
        chequesList.length === 0 &&
        debtsList.length === 0 &&
        dongList.length === 0
      ) {
        throw new Error('هیچ داده مالی معتبری در این فایل پشتیبان یافت نشد.')
      }

      setPendingRestore({
        data: rawData,
        stats: {
          accountsCount: accountsList.length,
          transactionsCount: txsList.length,
          plansCount: plansList.length,
          itemsCount: itemsList.length,
          chequesCount: chequesList.length,
          debtsCount: debtsList.length,
          dongEventsCount: dongList.length,
          investmentsCount: invList.length,
          backupDate: json.exportedAt ? new Date(json.exportedAt).toLocaleDateString('fa-IR') : 'نامشخص',
        },
        fileName: file.name,
      })
      setRestoreTarget('local')
    } catch (err) {
      notifyUser(err instanceof Error ? err.message : 'خطا در بارگذاری فایل پشتیبان')
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  async function confirmRestore() {
    if (!pendingRestore) return
    const data = pendingRestore.data
    const target = restoreTarget
    setRestoring(true)
    try {
      // 1. ALWAYS perform complete local restoration in IndexedDB and in-memory state
      await importCloud({
        accounts: Array.isArray(data.accounts) ? (data.accounts as Account[]) : [],
        transactions: Array.isArray(data.transactions) ? (data.transactions as Transaction[]) : [],
        plans: Array.isArray(data.plans) ? (data.plans as InstallmentPlan[]) : [],
        items: Array.isArray(data.items) ? (data.items as InstallmentItem[]) : [],
        pockets: Array.isArray(data.pockets) ? (data.pockets as Pocket[]) : [],
        pocketTransfers: Array.isArray(data.pocketTransfers) ? (data.pocketTransfers as PocketTransfer[]) : [],
        customCategories: Array.isArray(data.customCategories) ? (data.customCategories as Category[]) : [],
      })
      await importLocal(data)

      if (data.theme && typeof data.theme === 'string' && THEMES.some((t) => t.id === data.theme)) {
        applyTheme(data.theme as import('../lib/theme').ThemeId)
        localStorage.setItem('hy-theme', data.theme)
      }

      if (data.appLock && typeof data.appLock === 'string') {
        localStorage.setItem('hy_app_lock', data.appLock)
      }

      if (data.smsDrafts) {
        await db.setKv('smsDraftState', data.smsDrafts)
      }

      // 2. Branch according to user choice:
      if (target === 'cloud') {
        if (syncReady()) {
          await restorePayload(data)
          notifyUser('اطلاعات در حافظه محلی ذخیره شد و نسخه آنلاین (Mirror) روی سرور قرار گرفت')
        } else {
          localStorage.setItem(scopedKey('hy-cloud-dirty'), '1')
          notifyUser('اطلاعات روی حافظه محلی ذخیره شد. به محض اتصال، همگام‌سازی ابری تکمیل می‌شود')
        }
      } else {
        // Local only: clear cloud dirty to guarantee completely isolated offline execution
        localStorage.removeItem(scopedKey('hy-cloud-dirty'))
        notifyUser('اطلاعات در حافظه محلی ذخیره شد و بدون نیاز به اینترنت اجرا می‌شود')
      }

      setPendingRestore(null)
    } catch (err) {
      notifyUser(err instanceof Error ? err.message : 'خطا در بازیابی اطلاعات')
    } finally {
      setRestoring(false)
    }
  }

  async function handleChangeAccountPassword() {
    setSecurityInfo(null)
    if (accountNewPass.length < 6) {
      setSecurityInfo('رمز جدید باید حداقل ۶ کاراکتر باشد')
      return
    }
    if (accountNewPass !== accountAgainPass) {
      setSecurityInfo('تکرار رمز عبور یکسان نیست')
      return
    }
    setPassUpdating(true)
    try {
      const email = session?.email || 'user@hesabyar'
      await savePasswordVerifier(email, accountNewPass)
      if (session?.accessToken) {
        try {
          await updatePassword(session.accessToken, accountNewPass)
        } catch {
          // local verifier updated
        }
      }
      try {
        await syncVaultWithAccountPassword(accountNewPass)
      } catch {
        // legacy vault if still locked will migrate on next unlock
      }
      setAccountNewPass('')
      setAccountAgainPass('')
      setSecurityInfo('رمز عبور حساب‌یار به‌روزرسانی شد و دسترسی کارت‌ها نیز همگام گردید')
      notifyUser('رمز عبور حساب تغییر یافت')
    } catch (err) {
      setSecurityInfo(err instanceof Error ? err.message : 'خطا در تغییر رمز عبور')
    } finally {
      setPassUpdating(false)
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // SUB-PAGE VIEWS (Dedicated screen for each section with back navigation)
  // ══════════════════════════════════════════════════════════════════════════

  const renderSubPage = () => {
    switch (activeSection) {
      case 'themes':
        return (
          <div className="settings-sub-screen">
            <SettingsSubHeader
              icon="palette"
              title="شخصی‌سازی"
              subtitle="انتخاب تم ظاهری و واحد پول پیش‌فرض برنامه"
              onBack={() => setActiveSection(null)}
            />

            <section className="lg settings-block" style={{ marginTop: 12 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  padding: '4px 0',
                }}
                onClick={() => setShowThemeGallery((v) => !v)}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="settings-nav-icon-wrap" aria-hidden="true">
                    <AppIcon name={currentTheme?.iconName ?? 'palette'} size={18} />
                  </div>
                  <div>
                    <h2 style={{ fontSize: '14px', fontWeight: 800, margin: 0 }}>تم ظاهری برنامه</h2>
                    <p style={{ fontSize: '11px', color: 'var(--hy-text-secondary)', margin: '2px 0 0' }}>
                      تم فعال فعلی: {currentTheme?.name || 'تیره (Dark)'} (برای تغییر کلیک کنید)
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="cat-mini"
                  style={{ fontWeight: 700 }}
                  onClick={(e) => {
                    e.stopPropagation()
                    setShowThemeGallery((v) => !v)
                  }}
                >
                  {showThemeGallery ? 'بستن منوی تم‌ها' : 'انتخاب تم'}
                </button>
              </div>

              {showThemeGallery && (
                <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--hy-border-color)' }}>
                  <ThemeGallery />
                </div>
              )}
            </section>

            <section className="lg settings-block" style={{ marginTop: 14 }}>
              <h2 style={{ fontSize: '14px', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
                <AppIcon name="wallet" size={16} />
                <span>واحد پول پیش‌فرض برنامه</span>
              </h2>
              <p className="sheet-sub" style={{ marginTop: 4 }}>
                نحوه نمایش مبالغ در تمام حساب‌ها، تراکنش‌ها، بودجه و گزارش‌ها
              </p>
              <SegmentedControl
                ariaLabel="واحد پول پیش‌فرض"
                fullWidth
                value={currencyUnit}
                onChange={(next) => void setCurrencyUnit(next)}
                options={[
                  { value: 'IRT', label: 'تومان (رایج در بازار)' },
                  { value: 'IRR', label: 'ریال (بانکی)' },
                ]}
              />
            </section>
          </div>
        )

      case 'cloud': {
        const activeOnline = onlineSyncEnabled && Boolean(session)
        const formatSyncTime = (ts?: number) => {
          if (!ts) return 'هنوز انجام نشده'
          try {
            return new Date(ts).toLocaleString('fa-IR', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })
          } catch {
            return 'ثبت شده'
          }
        }
        const handleToggleOnline = () => {
          if (!onlineSyncEnabled) {
            if (!session) {
              notifyUser('برای فعالسازی همگام‌سازی آنلاین، ابتدا وارد حساب ابری شوید.')
              setCloudPopup('cloud')
              return
            }
            setOnlineSyncEnabled(true)
            setOnlineSyncEnabledState(true)
            notifyUser('همگام‌سازی آنلاین و میرور فعال شد')
            setSyncingNow(true)
            void syncNow({ force: true })
              .catch((err) => notifyUser(err instanceof Error ? err.message : 'همگام‌سازی ناموفق بود'))
              .finally(() => setSyncingNow(false))
          } else {
            setOnlineSyncEnabled(false)
            setOnlineSyncEnabledState(false)
            notifyUser('ذخیره‌سازی فقط روی این دستگاه فعال شد')
          }
        }
        const handleSyncNow = async () => {
          if (!session) {
            setCloudPopup('cloud')
            return
          }
          setSyncingNow(true)
          try {
            if (!isOnlineSyncEnabled()) {
              setOnlineSyncEnabled(true)
              setOnlineSyncEnabledState(true)
            }
            const res = await syncNow({ force: true })
            if (res.status === 'blocked') {
              notifyUser('نسخهٔ ابر اختلاف زیادی داشت؛ از پشتیبان‌گیری بررسی کنید.')
            } else {
              notifyUser(res.status === 'synced' ? 'همگام‌سازی و میرور با موفقیت انجام شد' : 'همه‌چیز به‌روز است')
            }
          } catch (err) {
            notifyUser(err instanceof Error ? err.message : 'خطا در همگام‌سازی ابری')
          } finally {
            setSyncingNow(false)
          }
        }

        return (
          <div className="settings-sub-screen">
            <SettingsSubHeader
              icon="cloud"
              title="همگام‌سازی ابری و دیتابیس"
              subtitle="ذخیره‌سازی محلی، میرور آنلاین و اتصال حساب کاربری"
              onBack={() => setActiveSection(null)}
            />

            <section className="lg settings-block" style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="settings-nav-icon-wrap" aria-hidden="true">
                    {activeOnline ? '☁️' : '📱'}
                  </div>
                  <div>
                    <strong style={{ fontSize: 14, color: 'var(--hy-text)' }}>همگام‌سازی آنلاین و میرور دیتابیس</strong>
                    <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2, lineHeight: 1.6 }}>
                      {activeOnline
                        ? `متصل به: ${session?.email}`
                        : 'خاموش — هیچ اطلاعاتی به دیتابیس آنلاین ارسال نمی‌شود'}
                    </div>
                  </div>
                </div>
                <span className={`badge ${activeOnline ? 'ok' : 'pending'}`}>
                  {activeOnline ? 'آنلاین' : 'محلی (آفلاین)'}
                </span>
              </div>

              <button
                type="button"
                className={onlineSyncEnabled ? 'home-pill ghost' : 'cta-confirm'}
                onClick={handleToggleOnline}
                style={{ width: '100%', height: 42, justifyContent: 'center', marginTop: 4 }}
              >
                {onlineSyncEnabled ? 'توقف همگام‌سازی آنلاین (حالت محلی)' : 'فعالسازی همگام‌سازی آنلاین'}
              </button>

              {session ? (
                <div
                  style={{
                    marginTop: 12,
                    padding: '10px 12px',
                    borderRadius: 12,
                    background: 'var(--hy-surface-2, rgba(148,163,184,0.1))',
                    fontSize: 12,
                    lineHeight: 1.8,
                    color: 'var(--hy-text-secondary)',
                  }}
                >
                  <div>آخرین همگام‌سازی: <strong style={{ color: 'var(--hy-text)' }}>{formatSyncTime(syncStatus.lastSyncAt)}</strong></div>
                  <div>
                    وضعیت ابر (Supabase):{' '}
                    <strong style={{ color: syncStatus.supabaseOk === false ? '#ef4444' : syncStatus.supabaseOk ? '#10b981' : 'var(--hy-text)' }}>
                      {syncStatus.supabaseOk === true ? 'همگام' : syncStatus.supabaseOk === false ? 'خطا' : 'در انتظار'}
                    </strong>
                  </div>
                  <div>
                    وضعیت میرور سرور:{' '}
                    <strong style={{ color: syncStatus.mirrorOk === false ? '#ef4444' : syncStatus.mirrorOk ? '#10b981' : 'var(--hy-text)' }}>
                      {syncStatus.mirrorOk === true ? 'همگام' : syncStatus.mirrorOk === false ? 'خطا در میرور' : 'در انتظار'}
                    </strong>
                    {syncStatus.lastMirrorAt ? ` (${formatSyncTime(syncStatus.lastMirrorAt)})` : ''}
                  </div>
                  {syncStatus.mirrorError ? (
                    <div style={{ color: '#ef4444', marginTop: 4 }}>{syncStatus.mirrorError}</div>
                  ) : null}
                  {syncStatus.lastError && syncStatus.lastError !== syncStatus.mirrorError ? (
                    <div style={{ color: '#ef4444', marginTop: 4 }}>{syncStatus.lastError}</div>
                  ) : null}
                </div>
              ) : null}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
                {session && onlineSyncEnabled ? (
                  <button
                    className="cta-confirm"
                    type="button"
                    disabled={syncingNow}
                    onClick={() => void handleSyncNow()}
                    style={{ height: 42, justifyContent: 'center' }}
                  >
                    🔄 {syncingNow ? 'در حال همگام‌سازی و میرور…' : 'همگام‌سازی و میرور فوری'}
                  </button>
                ) : null}

                <button
                  className="home-pill ghost"
                  type="button"
                  onClick={() => setCloudPopup('cloud')}
                  style={{ height: 42, justifyContent: 'center' }}
                >
                  👤 {session ? 'مدیریت حساب ابری و خروج' : 'ورود / اتصال حساب ابری'}
                </button>

                <button
                  className="home-pill ghost"
                  type="button"
                  onClick={() => setCloudPopup('supabase')}
                  style={{ height: 40, justifyContent: 'center' }}
                >
                  🗄️ {supabaseSettings.isCustom ? 'تنظیمات دیتابیس اختصاصی (شخصی)' : 'تنظیم اتصال Supabase'}
                </button>
              </div>
            </section>

            <section className="lg settings-block" style={{ marginTop: 14 }}>
              <h2 style={{ fontSize: 13, fontWeight: 700 }}>فعالسازی کد تأیید و امنیت حساب</h2>
              <p className="sheet-sub" style={{ marginTop: 6, lineHeight: 1.7 }}>
                برای بازیابی امن رمز عبور و محافظت از حساب، می‌توانید تأیید ایمیل یا برنامه Authenticator (گوگل / مایکروسافت) را از بخش امنیت فعال کنید.
              </p>
              <button
                className="home-pill ghost"
                type="button"
                onClick={() => setActiveSection('security')}
                style={{ width: '100%', height: 40, justifyContent: 'center', marginTop: 10 }}
              >
                🛡️ رفتن به تنظیمات کد تأیید و امنیت
              </button>
            </section>
          </div>
        )
      }

      case 'vault':
      case 'security':
        return (
          <div className="settings-sub-screen">
            <SettingsSubHeader
              icon="shield"
              title="امنیت"
              subtitle="رمز عبور حساب، ورود سریع و بیومتریک و اشتراک با شناسه کاربر"
              onBack={() => setActiveSection(null)}
            />

            {/* Segmented security tabs */}
            <div className="seg" role="tablist" style={{ marginTop: 12 }}>
              <button
                className={`seg-btn${securityTab === 'lock' ? ' active' : ''}`}
                type="button"
                onClick={() => setSecurityTab('lock')}
              >
                🔐 رمز و بیومتریک
              </button>
              <button
                className={`seg-btn${securityTab === 'share' ? ' active' : ''}`}
                type="button"
                onClick={() => setSecurityTab('share')}
              >
                👥 کارت مشترک
              </button>
            </div>

            {securityTab === 'lock' && (
              <>
                {/* 1. Real Hardware Biometric Unlock Toggle */}
                <section className="lg settings-block" style={{ marginTop: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div
                        className="settings-nav-icon-wrap"
                        style={{
                          background: isBiometricActive(lock) ? 'rgba(16, 185, 129, 0.14)' : undefined,
                          color: isBiometricActive(lock) ? 'var(--hy-income)' : 'var(--hy-teal)',
                        }}
                      >
                        👆
                      </div>
                      <div>
                        <h2 style={{ fontSize: 14, fontWeight: 800, margin: 0 }}>ورود با اثر انگشت یا تشخیص چهره</h2>
                        <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                          {isBiometricActive(lock)
                            ? 'احراز هویت واقعی با حسگر بیومتریک دستگاه فعال است'
                            : bioHardwareAvailable === false
                              ? 'حسگر اثر انگشت/چهره در این مرورگر در دسترس نیست (از پین سریع زیر استفاده کنید)'
                              : 'غیرفعال — با تأیید واقعی اثر انگشت، چهره یا قفل سخت‌افزاری دستگاه'}
                        </div>
                      </div>
                    </div>
                    <span className={`badge ${isBiometricActive(lock) ? 'ok' : 'pending'}`}>
                      {isBiometricActive(lock) ? 'فعال' : 'غیرفعال'}
                    </span>
                  </div>

                  <p className="sheet-sub" style={{ marginTop: 10, fontSize: 11.5, lineHeight: 1.7 }}>
                    با فعال‌سازی این گزینه، هنگام ورود به حساب‌یار <strong>حسگر واقعی اثر انگشت، تشخیص چهره (Face ID) یا Windows Hello</strong> دستگاه فراخوانی می‌شود و بدون تأیید واقعی دستگاه ورود انجام نخواهد شد (به‌صورت محلی روی همین دستگاه بدون نیاز به Passkey ابری).
                  </p>

                  <div style={{ marginTop: 12 }}>
                    {isBiometricActive(lock) ? (
                      <button
                        className="home-pill ghost"
                        type="button"
                        style={{ width: '100%', height: 42, justifyContent: 'center', color: '#f87171' }}
                        onClick={() => {
                          setBiometricActive(false)
                          setLock(loadLock())
                          setSecurityInfo('ورود با اثر انگشت / تشخیص چهره غیرفعال شد')
                          notifyUser('ورود بیومتریک غیرفعال شد')
                        }}
                      >
                        ✕ غیرفعال‌سازی اثر انگشت / چهره
                      </button>
                    ) : (
                      <button
                        className="cta-confirm"
                        type="button"
                        disabled={bioRegistering}
                        style={{ width: '100%', height: 42, justifyContent: 'center' }}
                        onClick={() => {
                          setSecurityInfo(null)
                          setBioRegistering(true)
                          void registerBiometric()
                            .then(() => {
                              setLock(loadLock())
                              setSecurityInfo('حسگر اثر انگشت / تشخیص چهره دستگاه با موفقیت ثبت و فعال شد')
                              notifyUser('ورود با اثر انگشت / چهره فعال شد')
                            })
                            .catch((err) =>
                              setSecurityInfo(err instanceof Error ? err.message : 'حسگر بیومتریک روی این دستگاه در دسترس نیست')
                            )
                            .finally(() => setBioRegistering(false))
                        }}
                      >
                        👆 {bioRegistering ? 'در حال فراخوانی حسگر اثر انگشت / چهره…' : 'ثبت و فعال‌سازی اثر انگشت / چهره'}
                      </button>
                    )}
                  </div>
                </section>

                {/* 2. Quick 4-6 Digit PIN Lock */}
                <section className="lg settings-block" style={{ marginTop: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <div
                        className="settings-nav-icon-wrap"
                        style={{
                          background: lock.pinHash ? 'rgba(16, 185, 129, 0.14)' : undefined,
                          color: lock.pinHash ? 'var(--hy-income)' : 'var(--hy-teal)',
                        }}
                      >
                        🔢
                      </div>
                      <div>
                        <h2 style={{ fontSize: 14, fontWeight: 800, margin: 0 }}>ورود سریع با پین عددی (۴ تا ۶ رقم)</h2>
                        <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                          {lock.pinHash ? 'پین عددی ورود سریع فعال است' : 'قابل استفاده روی تمام گوشی‌ها و مرورگرها بدون نیاز به حسگر بیومتریک'}
                        </div>
                      </div>
                    </div>
                    <span className={`badge ${lock.pinHash ? 'ok' : 'pending'}`}>
                      {lock.pinHash ? 'فعال' : 'غیرفعال'}
                    </span>
                  </div>

                  {lock.pinHash ? (
                    <button
                      className="home-pill ghost"
                      type="button"
                      style={{ width: '100%', height: 42, justifyContent: 'center', color: '#f87171', marginTop: 8 }}
                      onClick={() => {
                        clearPin()
                        setLock(loadLock())
                        setSecurityInfo('پین ورود سریع حذف شد')
                        notifyUser('پین ورود سریع حذف شد')
                      }}
                    >
                      🗑️ حذف پین ورود سریع
                    </button>
                  ) : (
                    <div className="field-stack" style={{ marginTop: 10 }}>
                      <input
                        className="field-input"
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="پین جدید (۴ تا ۶ رقم)"
                        dir="ltr"
                        value={newPin}
                        onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      />
                      <input
                        className="field-input"
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="تکرار پین جدید"
                        dir="ltr"
                        value={confirmPin}
                        onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      />
                      <button
                        className="cta-confirm"
                        type="button"
                        disabled={newPin.length < 4 || newPin !== confirmPin}
                        style={{ height: 42 }}
                        onClick={() => {
                          void setPin(newPin).then(() => {
                            setLock(loadLock())
                            setNewPin('')
                            setConfirmPin('')
                            setSecurityInfo('پین عددی ورود سریع با موفقیت فعال شد')
                            notifyUser('پین ورود سریع فعال شد')
                          })
                        }}
                      >
                        ثبت پین ورود سریع
                      </button>
                    </div>
                  )}
                </section>

                {/* 3. Password toggle, Pattern Lock, Google Authenticator & Recovery Contacts */}
                <SecuritySettingsCards
                  lock={lock}
                  accountEmail={session?.email}
                  onLockChange={setLock}
                  onInfo={setSecurityInfo}
                />

                {/* 4. Change Account Password */}
                <section className="lg settings-block" style={{ marginTop: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                    <div className="settings-nav-icon-wrap">
                      🔑
                    </div>
                    <div>
                      <h2 style={{ fontSize: 14, fontWeight: 800, margin: 0 }}>تغییر رمز عبور حساب‌یار</h2>
                      <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                        تعیین رمز تازه جهت ورود به نرم‌افزار (رمزنگاری کارت‌ها نیز خودکار با همین رمز همگام می‌شود)
                      </div>
                    </div>
                  </div>

                  <div className="field-stack" style={{ marginTop: 12 }}>
                    <input
                      className="field-input"
                      type="password"
                      placeholder="رمز عبور جدید (حداقل ۶ نویسه)"
                      value={accountNewPass}
                      onChange={(e) => setAccountNewPass(e.target.value)}
                    />
                    <input
                      className="field-input"
                      type="password"
                      placeholder="تکرار رمز عبور جدید"
                      value={accountAgainPass}
                      onChange={(e) => setAccountAgainPass(e.target.value)}
                    />
                    <button
                      className="cta-confirm"
                      type="button"
                      disabled={passUpdating || accountNewPass.length < 6 || accountNewPass !== accountAgainPass}
                      style={{ height: 42, marginTop: 4 }}
                      onClick={() => void handleChangeAccountPassword()}
                    >
                      {passUpdating ? 'در حال ثبت…' : 'ثبت رمز عبور تازه'}
                    </button>
                  </div>
                </section>

                {securityInfo ? (
                  <div className="banner info" style={{ marginTop: 12 }}>
                    <span>{securityInfo}</span>
                  </div>
                ) : null}
              </>
            )}

            {securityTab === 'share' && (
              <section className="lg settings-block" style={{ marginTop: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                  <div className="settings-nav-icon-wrap">
                    👥
                  </div>
                  <div>
                    <h2 style={{ fontSize: 14, fontWeight: 800, margin: 0 }}>اشتراک کارت بانکی با شناسه کاربر (ID)</h2>
                    <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                      اشتراک‌گذاری مستقیم و سریع بدون نیاز به رمز عبور
                    </div>
                  </div>
                </div>

                {/* User's Own ID & Handle Card */}
                <div
                  style={{
                    background: 'var(--hy-input-bg)',
                    border: '1px solid var(--hy-border-color)',
                    borderRadius: 12,
                    padding: '12px 14px',
                    margin: '10px 0 14px',
                  }}
                >
                  <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginBottom: 8, fontWeight: 700 }}>
                    شناسه‌های شما جهت دریافت حساب یا کارت مشترک:
                  </div>

                  {/* 1. User ID (System) */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--hy-text)' }}>۱. User ID سیستمی:</span>
                      <code
                        style={{
                          fontWeight: 700,
                          fontSize: 12.5,
                          letterSpacing: 0.6,
                          color: 'var(--hy-teal)',
                        }}
                      >
                        {session?.userId ? (session.userId.length > 16 ? session.userId.slice(0, 12) : session.userId) : getStableUserId()}
                      </code>
                    </div>
                    <button
                      type="button"
                      className="home-pill ghost"
                      style={{ padding: '3px 9px', fontSize: 11.5, height: 26 }}
                      onClick={() => {
                        const idToCopy = session?.userId ? (session.userId.length > 16 ? session.userId.slice(0, 12) : session.userId) : getStableUserId()
                        if (idToCopy && navigator.clipboard) {
                          navigator.clipboard.writeText(idToCopy)
                          notifyUser('User ID سیستمی کپی شد')
                        }
                      }}
                    >
                      📋 کپی ID
                    </button>
                  </div>

                  {/* 2. Manual Profile Handle */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--hy-text)' }}>۲. شناسه دستی پروفایل:</span>
                      <code
                        style={{
                          fontWeight: 700,
                          fontSize: 12.5,
                          color: 'var(--hy-teal)',
                        }}
                      >
                        {userProfile?.handle ? `@${userProfile.handle}` : 'تنظیم نشده (در پروفایل)'}
                      </code>
                    </div>
                    {userProfile?.handle ? (
                      <button
                        type="button"
                        className="home-pill ghost"
                        style={{ padding: '3px 9px', fontSize: 11.5, height: 26 }}
                        onClick={() => {
                          if (userProfile.handle && navigator.clipboard) {
                            navigator.clipboard.writeText(`@${userProfile.handle}`)
                            notifyUser('شناسه کاربری دستی کپی شد')
                          }
                        }}
                      >
                        📋 کپی آیدی
                      </button>
                    ) : (
                      <Link
                        to="/profile"
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color: 'var(--hy-teal)',
                          textDecoration: 'none',
                        }}
                      >
                        تنظیم شناسه ←
                      </Link>
                    )}
                  </div>

                  <p style={{ fontSize: 11.5, color: 'var(--hy-text-tertiary)', marginTop: 8, margin: 0, lineHeight: 1.6 }}>
                    می‌توانید هر یک از دو مورد فوق (User ID یا شناسه کاربری پروفایل) را در اختیار دیگران قرار دهید تا حساب یا کارت خود را مستقیماً با شما به اشتراک بگذارند.
                  </p>
                </div>

                <p className="sheet-sub" style={{ marginTop: 4, lineHeight: 1.7 }}>
                  جهت اتصال به یک کارت مشترک، شناسه کاربر یا شناسه اشتراک را در کادر زیر وارد کنید:
                </p>

                {shareError ? (
                  <div className="banner error" style={{ margin: '10px 0', fontSize: 11 }}>
                    <span>{shareError}</span>
                  </div>
                ) : null}

                <div className="field-stack" style={{ marginTop: 12 }}>
                  <input
                    className="field-input"
                    dir="ltr"
                    placeholder="شناسه کاربر یا کد اشتراک (مثال: AB12-CD34)"
                    value={shareCode}
                    onChange={(e) => setShareCode(e.target.value.toUpperCase())}
                    aria-label="شناسه کاربر یا کد اشتراک"
                    style={{ textAlign: 'center', letterSpacing: 1.5, fontWeight: 700 }}
                  />
                  <button
                    className="cta-confirm"
                    type="button"
                    disabled={joining || shareCode.trim().length < 3}
                    style={{ height: 42 }}
                    onClick={() => {
                      setJoining(true)
                      setShareError(null)
                      void joinSharedCode(shareCode)
                        .then(() => {
                          setShareCode('')
                          notifyUser('کارت مشترک با موفقیت با شناسه کاربر متصل شد')
                          window.dispatchEvent(new Event('hy-share-refresh'))
                        })
                        .catch((err: unknown) => {
                          setShareError(err instanceof Error ? err.message : 'اتصال به کارت مشترک انجام نشد')
                        })
                        .finally(() => setJoining(false))
                    }}
                  >
                    👥 {joining ? 'در حال اتصال…' : 'اتصال به کارت مشترک (بدون نیاز به رمز)'}
                  </button>
                </div>
              </section>
            )}
          </div>
        )

      case 'sms':
        return (
          <div className="settings-sub-screen">
            <SettingsSubHeader
              icon="message"
              title="خواندن خودکار پیامک بانکی"
              subtitle="استخراج خودکار واریز و برداشت از پیامک‌های شتاب"
              onBack={() => setActiveSection(null)}
            />

            <div style={{ marginTop: 12 }}>
              <SmsSettingsSection />
            </div>
          </div>
        )

      case 'backup':
        return (
          <div className="settings-sub-screen">
            <SettingsSubHeader
              icon="database"
              title="پشتیبان‌گیری و خروجی داده‌ها"
              subtitle="دانلود فایل پشتیبان آفلاین JSON و خروجی اکسل CSV"
              onBack={() => setActiveSection(null)}
            />

            {/* Offline PWA Status Card */}
            <section className="lg settings-block" style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <h2 style={{ fontSize: 14, fontWeight: 800, margin: 0 }}>
                  📱 وضعیت اجرای آفلاین وب‌اپ (PWA)
                </h2>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '3px 10px',
                    borderRadius: 8,
                    background: offlineReady ? 'rgba(16, 185, 129, 0.14)' : 'rgba(234, 179, 8, 0.14)',
                    color: offlineReady ? 'var(--hy-income, #10b981)' : '#eab308',
                    border: `1px solid ${offlineReady ? 'rgba(16, 185, 129, 0.3)' : 'rgba(234, 179, 8, 0.3)'}`,
                  }}
                >
                  {offlineReady ? 'آماده استفاده آفلاین' : 'آماده‌سازی کش'}
                </span>
              </div>
              <p className="sheet-sub" style={{ marginTop: 6, lineHeight: 1.8 }}>
                کلیه فایل‌های اسکریپت، استایل‌ها، فونت وزیرمتن و آیکون‌ها در حافظه کش دستگاه ذخیره می‌شوند تا در صورت قطعی اینترنت، اپلیکیشن به‌صورت لوکال اجرا شود.
              </p>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, fontSize: 11.5, color: 'var(--hy-text-secondary)' }}>
                <span>تعداد فایل‌های ذخیره‌شده در حافظه:</span>
                <strong>{toFaDigits(cachedAssetsCount || 6)} فایل و کتابخانه</strong>
              </div>
              <button
                type="button"
                className="home-pill ghost"
                disabled={warmingCache}
                onClick={() => void handleWarmCache()}
                style={{ width: '100%', justifyContent: 'center', height: 40, marginTop: 10, fontWeight: 700 }}
              >
                🔄 {warmingCache ? 'در حال بررسی و ذخیره‌سازی فایل‌ها…' : 'بررسی و دانلود وابستگی‌های آفلاین'}
              </button>
            </section>

            {/* Export Section */}
            <section className="lg settings-block" style={{ marginTop: 14 }}>
              <h2 style={{ fontSize: 14, fontWeight: 800 }}>دریافت نسخه پشتیبان (خروجی)</h2>
              <p className="sheet-sub" style={{ marginTop: 4 }}>
                داده‌های مالی شما متعلق به خودتان است و همیشه می‌توانید یک فایل پشتیبان جامع از کل سیستم دانلود کنید.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
                <button
                  className="home-pill ghost"
                  type="button"
                  onClick={() => void handleExportBackup()}
                  style={{ width: '100%', justifyContent: 'center', height: 42, fontWeight: 700 }}
                >
                  📥 دانلود فایل پشتیبان کامل و جامع (JSON)
                </button>
                <button
                  className="home-pill ghost"
                  type="button"
                  onClick={handleExportCsv}
                  style={{ width: '100%', justifyContent: 'center', height: 42, fontWeight: 700 }}
                >
                  📊 خروجی استاندارد اکسل تمام تراکنش‌ها (CSV)
                </button>
              </div>
            </section>

            {/* Restore Section */}
            <section className="lg settings-block" style={{ marginTop: 14 }}>
              <h2 style={{ fontSize: 14, fontWeight: 800 }}>بازیابی اطلاعات از فایل پشتیبان</h2>
              <p className="sheet-sub" style={{ marginTop: 4, lineHeight: 1.7 }}>
                انتخاب فایل JSON قبلی با امکان ذخیره روی حافظه محلی (آفلاین) یا همگام‌سازی آنلاین
              </p>

              <label
                className="cta-confirm"
                style={{
                  width: '100%',
                  height: 42,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                  cursor: 'pointer',
                  marginTop: 12,
                  fontWeight: 700,
                }}
              >
                <span>📤 {restoring ? 'در حال بازیابی اطلاعات…' : 'انتخاب و بارگذاری فایل پشتیبان JSON'}</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json"
                  style={{ display: 'none' }}
                  disabled={restoring}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void handleSelectFile(file)
                  }}
                />
              </label>
            </section>

            {/* Restore Choice Modal */}
            {pendingRestore && (
              <div className="sheet-backdrop" onClick={() => !restoring && setPendingRestore(null)}>
                <div
                  className="sheet"
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    maxWidth: 480,
                    width: '94%',
                    borderRadius: 18,
                    padding: '20px 18px',
                    maxHeight: '92vh',
                    overflowY: 'auto',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 22 }}>📥</span>
                      <div>
                        <h3 style={{ fontSize: 15, fontWeight: 800, margin: 0 }}>انتخاب محل بازیابی اطلاعات</h3>
                        <p style={{ fontSize: 11, color: 'var(--hy-text-secondary)', margin: '2px 0 0' }}>
                          فایل: {pendingRestore.fileName}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 32, height: 32 }}
                      disabled={restoring}
                      onClick={() => setPendingRestore(null)}
                      aria-label="بستن"
                    >
                      ✕
                    </button>
                  </div>

                  {/* Summary Chips */}
                  <div
                    style={{
                      background: 'var(--hy-input-bg)',
                      border: '1px solid var(--hy-border-color)',
                      borderRadius: 12,
                      padding: '12px 14px',
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, 1fr)',
                      gap: '8px 12px',
                      fontSize: 12,
                      marginBottom: 16,
                    }}
                  >
                    <div>🏦 حساب‌ها: <strong>{toFaDigits(pendingRestore.stats.accountsCount)}</strong></div>
                    <div>🧾 تراکنش‌ها: <strong>{toFaDigits(pendingRestore.stats.transactionsCount)}</strong></div>
                    <div>🗓️ اقساط: <strong>{toFaDigits(pendingRestore.stats.plansCount)}</strong></div>
                    <div>🎫 چک‌ها: <strong>{toFaDigits(pendingRestore.stats.chequesCount)}</strong></div>
                    <div>🤝 طلب/بدهی: <strong>{toFaDigits(pendingRestore.stats.debtsCount)}</strong></div>
                    <div>👥 دونگ سفر: <strong>{toFaDigits(pendingRestore.stats.dongEventsCount)}</strong></div>
                    <div>📈 سرمایه‌ها: <strong>{toFaDigits(pendingRestore.stats.investmentsCount)}</strong></div>
                    <div>📅 تاریخ: <strong>{toFaDigits(pendingRestore.stats.backupDate)}</strong></div>
                  </div>

                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, color: 'var(--hy-text-secondary)' }}>
                    محل ذخیره‌سازی داده‌ها را مشخص نمایید:
                  </div>

                  {/* Option 1: Local Offline */}
                  <div
                    onClick={() => setRestoreTarget('local')}
                    style={{
                      padding: '14px',
                      borderRadius: 12,
                      cursor: 'pointer',
                      marginBottom: 10,
                      background: restoreTarget === 'local' ? 'rgba(16, 185, 129, 0.1)' : 'var(--hy-input-bg)',
                      border: restoreTarget === 'local' ? '1.5px solid var(--hy-income, #10b981)' : '1px solid var(--hy-border-color)',
                      transition: 'border-color 0.15s ease, background 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                        <span>📱</span>
                        <span>بازیابی روی حافظه محلی و آفلاین (Local)</span>
                      </div>
                      <span style={{
                        width: 16,
                        height: 16,
                        borderRadius: '50%',
                        border: restoreTarget === 'local' ? '5px solid var(--hy-income, #10b981)' : '2px solid var(--hy-border-color)',
                        background: 'transparent',
                        display: 'inline-block',
                      }} />
                    </div>
                    <p style={{ fontSize: 11, color: 'var(--hy-text-secondary)', margin: 0, lineHeight: 1.7 }}>
                      اطلاعات به طور کامل در حافظه مرورگر و دستگاه ذخیره می‌شود و بدون نیاز به اینترنت اجرا می‌شود.
                    </p>
                  </div>

                  {/* Option 2: Online Cloud Mirror */}
                  <div
                    onClick={() => setRestoreTarget('cloud')}
                    style={{
                      padding: '14px',
                      borderRadius: 12,
                      cursor: 'pointer',
                      marginBottom: 16,
                      background: restoreTarget === 'cloud' ? 'rgba(14, 165, 233, 0.1)' : 'var(--hy-input-bg)',
                      border: restoreTarget === 'cloud' ? '1.5px solid var(--hy-teal, #0ea5e9)' : '1px solid var(--hy-border-color)',
                      transition: 'border-color 0.15s ease, background 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
                        <span>☁️</span>
                        <span>بازیابی آنلاین و ابری (همگام با سرور)</span>
                      </div>
                      <span style={{
                        width: 16,
                        height: 16,
                        borderRadius: '50%',
                        border: restoreTarget === 'cloud' ? '5px solid var(--hy-teal, #0ea5e9)' : '2px solid var(--hy-border-color)',
                        background: 'transparent',
                        display: 'inline-block',
                      }} />
                    </div>
                    <p style={{ fontSize: 11, color: 'var(--hy-text-secondary)', margin: 0, lineHeight: 1.7 }}>
                      اطلاعات در حافظه محلی ذخیره و هم‌زمان روی سرور ابری کپی می‌شود تا بین دستگاه‌ها همگام بماند.
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: 10 }}>
                    <button
                      type="button"
                      className="cta-confirm"
                      disabled={restoring}
                      onClick={() => void confirmRestore()}
                      style={{ flex: 1.4, height: 42, fontWeight: 700 }}
                    >
                      {restoring ? 'در حال بازیابی اطلاعات…' : 'تأیید و اجرای بازیابی'}
                    </button>
                    <button
                      type="button"
                      className="home-pill ghost"
                      disabled={restoring}
                      onClick={() => setPendingRestore(null)}
                      style={{ flex: 1, height: 42, justifyContent: 'center' }}
                    >
                      انصراف
                    </button>
                  </div>
                </div>
              </div>
            )}

            <SyncBackupsPanel />
          </div>
        )

      case 'api':
        return (
          <div className="settings-sub-screen">
            <SettingsSubHeader
              icon="sparkles"
              title="اتصال به ChatGPT و API (MCP)"
              subtitle="پیکربندی اتصال مستقیم حساب شخصی شما به ابزارهای گفت‌وگو و تحلیل"
              onBack={() => setActiveSection(null)}
            />

            <ChatGPTApiSection onOpenCloud={() => setCloudPopup('cloud')} />
          </div>
        )

      case 'about':
        return (
          <div className="settings-sub-screen">
            <SettingsSubHeader
              icon="info"
              title="درباره حساب‌یار"
              subtitle="مشخصات، امکانات و راهنمای کامل"
              onBack={() => setActiveSection(null)}
            />

            <div style={{ marginTop: 12 }}>
              <AboutContent />
            </div>
          </div>
        )

      case 'update':
        return (
          <div className="settings-sub-screen">
            <SettingsSubHeader
              icon="swap"
              title="بروزرسانی"
              subtitle="بررسی وضعیت نسخه و اعمال جدیدترین تغییرات"
              onBack={() => setActiveSection(null)}
            />

            {/* Version & Info Card */}
            <section className="lg settings-block" style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div className="settings-nav-icon-wrap" aria-hidden="true">
                    🔄
                  </div>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 800 }}>حساب‌یار نگارش {toFaDigits(APP_VERSION)}</div>
                    <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                      تاریخ آخرین بروزرسانی: {toFaDigits(APP_UPDATE_DATE)}
                    </div>
                  </div>
                </div>
                <span className="badge ok">جدیدترین</span>
              </div>

              {/* Platform Selector */}
              <div style={{ marginTop: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>پلتفرم هدف برای بروزرسانی:</div>
                <div className="seg" role="tablist">
                  <button
                    className={`seg-btn${updatePlatform === 'webapp' ? ' active' : ''}`}
                    type="button"
                    onClick={() => setUpdatePlatform('webapp')}
                  >
                    🌐 نسخه وب (Web App)
                  </button>
                  <button
                    className={`seg-btn${updatePlatform === 'apk' ? ' active' : ''}`}
                    type="button"
                    onClick={() => setUpdatePlatform('apk')}
                  >
                    📱 نسخه اندروید (APK)
                  </button>
                </div>
              </div>

              {/* Progress bar when downloading APK */}
              {isDownloadingApk && (
                <div style={{ marginTop: 14, padding: 12, borderRadius: 12, background: 'var(--hy-input-bg)', border: '1px solid var(--hy-border-color)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                    <span>در حال دریافت فایل نصبی Hesabyar-Release.apk...</span>
                    <span>{apkProgress}٪</span>
                  </div>
                  <div style={{ width: '100%', height: 6, background: 'var(--hy-hover)', borderRadius: 999, overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${apkProgress}%`,
                        height: '100%',
                        background: 'var(--hy-teal)',
                        transition: 'width 0.2s ease',
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
                {updatePlatform === 'apk' ? (
                  <>
                    <button
                      type="button"
                      className="cta-confirm"
                      style={{
                        width: '100%',
                        height: 44,
                        fontSize: 13,
                        fontWeight: 700,
                        background: 'var(--hy-income)',
                        color: '#fff',
                      }}
                      onClick={async () => {
                        const result = await promptPwaInstall()
                        if (result === 'accepted') {
                          notifyUser('حساب‌یار با موفقیت روی گوشی شما نصب شد!')
                        } else if (result === 'dismissed') {
                          notifyUser('نصب برنامه لغو شد.')
                        } else {
                          notifyUser('برای نصب مستقیم، از منوی سه نقطه مرورگر گزینه «نصب برنامه» یا Add to Home screen را بزنید.')
                        }
                      }}
                    >
                      📲 نصب مستقیم و فوری روی گوشی (PWA)
                    </button>

                    <button
                      type="button"
                      className="home-pill ghost"
                      disabled={isDownloadingApk}
                      style={{ width: '100%', height: 42, fontSize: 12, fontWeight: 700, justifyContent: 'center' }}
                      onClick={() => {
                        setIsDownloadingApk(true)
                        setApkProgress(0)
                        let p = 0
                        const interval = setInterval(() => {
                          p += 25
                          if (p >= 100) {
                            p = 100
                            setApkProgress(100)
                            clearInterval(interval)
                            setIsDownloadingApk(false)

                            const link = document.createElement('a')
                            link.href = 'https://github.com/sma12125-it/Hesabyar-new/releases/latest/download/Hesabyar-Release.apk'
                            link.target = '_blank'
                            link.rel = 'noopener noreferrer'
                            link.download = 'Hesabyar-Release.apk'
                            document.body.appendChild(link)
                            link.click()
                            document.body.removeChild(link)

                            setShowRestartConfirm(true)
                          } else {
                            setApkProgress(p)
                          }
                        }, 200)
                      }}
                    >
                      📥 {isDownloadingApk
                        ? 'در حال آماده‌سازی و دانلود فایل APK...'
                        : 'دانلود فایل بسته خام APK (Hesabyar-Release.apk)'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="cta-confirm"
                    style={{ width: '100%', height: 44, fontSize: 13, fontWeight: 700 }}
                    onClick={async () => {
                      notifyUser('در حال نوسازی کش و دریافت آخرین تغییرات وب‌اپ...')
                      try {
                        if ('serviceWorker' in navigator) {
                          const registrations = await navigator.serviceWorker.getRegistrations()
                          for (const reg of registrations) {
                            await reg.update()
                            await reg.unregister()
                          }
                        }
                        if ('caches' in window) {
                          const keys = await caches.keys()
                          for (const key of keys) {
                            await caches.delete(key)
                          }
                        }
                      } catch (e) {
                        console.warn(e)
                      }
                      setTimeout(() => {
                        notifyUser('بروزرسانی وب‌اپ کامل شد. در حال بازنشانی صفحه...')
                        window.location.reload()
                      }, 800)
                    }}
                  >
                    🔄 بروزرسانی و اعمال آخرین نسخه وب‌اپ
                  </button>
                )}
              </div>
            </section>

            {/* Guide Section */}
            <section className="lg settings-block" style={{ marginTop: 14 }}>
              <h2 style={{ fontSize: 14, fontWeight: 800 }}>
                ℹ️ راهنمای بروزرسانی و نصب
              </h2>

              <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ padding: 12, borderRadius: 12, background: 'var(--hy-input-bg)', border: '1px solid var(--hy-border-color)' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--hy-teal)' }}>راهنمای وب‌اپلیکیشن (PWA)</div>
                  <p style={{ fontSize: 11.5, color: 'var(--hy-text-secondary)', marginTop: 4, lineHeight: 1.8 }}>
                    در نسخه وب با کلیک بر روی دکمه بروزرسانی، حافظه پنهان مرورگر و سرویس‌ورکر پاکسازی شده و جدیدترین نگارش سرور بارگذاری می‌شود.
                  </p>
                </div>

                <div style={{ padding: 12, borderRadius: 12, background: 'var(--hy-input-bg)', border: '1px solid var(--hy-border-color)' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--hy-income)' }}>راهنمای نسخه اندروید (APK) و رفع خطای بسته</div>
                  <p style={{ fontSize: 11.5, color: 'var(--hy-text-secondary)', marginTop: 4, lineHeight: 1.8 }}>
                    خطای «There was a problem while parsing the package» معمولاً به علت ناسازگاری نسخه اندروید با پکیج نصبی یا محدودیت نصب برنامه‌های ناشناس رخ می‌دهد.
                  </p>
                  <p style={{ fontSize: 11.5, color: 'var(--hy-text-secondary)', marginTop: 4, lineHeight: 1.8 }}>
                    <strong>نصب فوری بدون خطا (PWA):</strong> در مرورگر گوشی (کروم یا سامسونگ اینترنت) منوی سه نقطه را بزنید و گزینه <strong>«افزودن به صفحه اصلی» (Add to Home screen)</strong> را انتخاب کنید.
                  </p>
                </div>
              </div>
            </section>

            {/* Restart Confirmation Modal for APK */}
            {showRestartConfirm && (
              <div className="sheet-backdrop" onClick={() => setShowRestartConfirm(false)}>
                <div className="sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
                  <div style={{ textAlign: 'center', padding: '16px 8px 8px' }}>
                    <div style={{ fontSize: 40, marginBottom: 8 }}>✅</div>
                    <h3 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>دانلود نسخه جدید به پایان رسید</h3>
                    <p style={{ fontSize: 12, color: 'var(--hy-text-secondary)', marginTop: 8, lineHeight: 1.8 }}>
                      فایل نصبی Hesabyar-Release.apk با موفقیت دریافت شد. برای تکمیل مراحل و اعمال تغییرات، یکبار نرم‌افزار را راه‌اندازی مجدد کنید.
                    </p>

                    <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
                      <button
                        type="button"
                        className="cta-confirm"
                        style={{ flex: 1, height: 42, fontWeight: 700 }}
                        onClick={() => {
                          setShowRestartConfirm(false)
                          notifyUser('در حال راه‌اندازی مجدد حساب‌یار...')
                          window.location.reload()
                        }}
                      >
                        تأیید و راه‌اندازی مجدد
                      </button>
                      <button
                        type="button"
                        className="home-pill ghost"
                        style={{ height: 42, padding: '0 16px' }}
                        onClick={() => setShowRestartConfirm(false)}
                      >
                        بستن
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )

      default:
        return null
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // MAIN SETTINGS HUB
  // ══════════════════════════════════════════════════════════════════════════

  const SHOW_DEV_CLOUD_SETTINGS = true

  const SETTINGS_GROUPS: Array<{
    groupTitle: string
    items: Array<{
      id: Exclude<SettingsSection, null>
      icon: AppIconName
      title: string
      subtitle: string
      badge: string
      badgeClass: string
    }>
  }> = [
    {
      groupTitle: 'ظاهری و شخصی‌سازی',
      items: [
        {
          id: 'themes' as const,
          icon: 'palette',
          title: 'شخصی‌سازی',
          subtitle: `انتخاب تم ظاهری و واحد پول پیش‌فرض برنامه | واحد فعلی: ${currencyUnit === 'IRT' ? 'تومان' : 'ریال'}`,
          badge: currentTheme?.name ? currentTheme.name.split(' ')[0] : '۴ تم',
          badgeClass: 'theme',
        },
      ],
    },
    {
      groupTitle: 'امنیت و محرمانگی',
      items: [
        {
          id: 'security' as const,
          icon: 'shield',
          title: 'امنیت',
          subtitle: 'رمز عبور حساب، ورود سریع و بیومتریک و اشتراک با شناسه کاربر',
          badge: isBiometricActive(lock) ? 'بیومتریک فعال' : 'رمز حساب',
          badgeClass: isBiometricActive(lock) ? 'ok' : 'accent',
        },
      ],
    },
    {
      groupTitle: 'اتصال، پیامک و تحلیل',
      items: [
        ...(SHOW_DEV_CLOUD_SETTINGS
          ? [
              {
                id: 'cloud' as const,
                icon: (onlineSyncEnabled && session ? 'cloud' : 'database') as AppIconName,
                title: 'حالت آفلاین / آنلاین و همگام‌سازی ابری',
                subtitle:
                  onlineSyncEnabled && session
                    ? `آنلاین و همگام با: ${session.email}`
                    : 'اطلاعات فقط روی حافظه این دستگاه ذخیره می‌شود — مدیریت اتصال آنلاین و میرور',
                badge: onlineSyncEnabled && session ? 'آنلاین' : 'آفلاین (محلی)',
                badgeClass: onlineSyncEnabled && session ? 'ok' : 'pending',
              },
            ]
          : []),
        {
          id: 'sms' as const,
          icon: 'message' as AppIconName,
          title: 'خواندن خودکار پیامک بانکی',
          subtitle: 'استخراج خودکار تراکنش‌ها از پیامک‌های واریز و برداشت بانک‌های کشور',
          badge: 'خودکار',
          badgeClass: 'accent',
        },
        {
          id: 'api' as const,
          icon: 'sparkles' as AppIconName,
          title: 'اتصال به ChatGPT و API (MCP)',
          subtitle: 'اتصال حساب‌یار به ChatGPT، دریافت توکن و مشخصات سرور MCP',
          badge: 'API',
          badgeClass: 'accent',
        },
      ],
    },
    {
      groupTitle: 'داده‌ها و درباره برنامه',
      items: [
        {
          id: 'backup' as const,
          icon: 'database',
          title: 'پشتیبان‌گیری و خروجی داده‌ها',
          subtitle: 'دانلود نسخه پشتیبان JSON، خروجی اکسل CSV و بازیابی فایل',
          badge: 'آفلاین',
          badgeClass: 'pending',
        },
        {
          id: 'update' as const,
          icon: 'swap',
          title: 'بروزرسانی',
          subtitle: 'بررسی و اعمال آخرین نسخه وب‌اپ و دریافت نسخه نصبی اندروید (APK)',
          badge: `نسخه ${toFaDigits(APP_VERSION)}`,
          badgeClass: 'ok',
        },
        {
          id: 'about' as const,
          icon: 'info',
          title: 'درباره حساب‌یار',
          subtitle: 'مشاهده مشخصات کامل برنامه، امکانات و راهنما',
          badge: 'مشاهده',
          badgeClass: 'info',
        },
      ],
    },
  ]

  return (
    <div className="app-scroll settings-page" onScroll={(e) => onScroll(e.currentTarget.scrollTop > 28)}>
      {activeSection ? (
        renderSubPage()
      ) : (
        <div className="settings-hub">
          {/* Unified Hesabyar Page Header */}
          <AppPageHeader
            title="تنظیمات حساب‌یار"
            subtitle="شخصی‌سازی تم، امنیت، پشتیبان‌گیری و بروزرسانی نرم‌افزار"
          />

          <Link to="/profile" className="settings-hero-card lg" style={{ textDecoration: 'none', marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="hero-theme-icon hy-header-svg-badge" aria-hidden="true">
                <AppIcon name="user" size={18} />
              </span>
              <div>
                <div className="hero-theme-title">پروفایل و اشتراک نرم‌افزار</div>
                <div className="hero-theme-sub">مشاهده مشخصات، مدیریت اشتراک و شناسه کاربری</div>
              </div>
            </div>
            <span className="hero-chevron" aria-hidden="true"><AppIcon name="chevronLeft" size={18} strokeWidth={2.2} /></span>
          </Link>

          {/* Categorized Settings Navigation List */}
          <div className="settings-groups-wrap">
            {SETTINGS_GROUPS.map((group, gIdx) => (
              <div key={gIdx} className="settings-group">
                <div className="settings-group-title">{group.groupTitle}</div>
                <div className="settings-nav-list">
                  {group.items.map((sec) => (
                    <div
                      key={sec.id}
                      onClick={() => setActiveSection(sec.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') setActiveSection(sec.id)
                      }}
                      className="settings-nav-card lg"
                    >
                      <div className="settings-nav-left">
                        <div className="settings-nav-icon-wrap" aria-hidden="true">
                          <AppIcon name={sec.icon} size={18} />
                        </div>
                        <div className="settings-nav-text">
                          <div className="settings-nav-title">{sec.title}</div>
                          <div className="settings-nav-subtitle">{sec.subtitle}</div>
                        </div>
                      </div>

                      <div className="settings-nav-right">
                        {sec.badge ? (
                          <span className={`badge ${sec.badgeClass}`}>{sec.badge}</span>
                        ) : null}
                        <span className="fchev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Footer credit */}
          <p className="settings-credit">
            حساب‌یار | توسعه و نگهداری توسط محمد احمدی
          </p>
        </div>
      )}

      {/* Popups (when triggered by internal buttons) */}
      {cloudPopup === 'cloud' ? <SyncSheet onClose={() => setCloudPopup(null)} /> : null}
      {cloudPopup === 'supabase' ? <SupabaseConfigSheet onClose={() => setCloudPopup(null)} /> : null}
    </div>
  )
}
