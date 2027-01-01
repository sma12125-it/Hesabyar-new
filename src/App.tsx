import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { PhoneShell } from './components/PhoneShell'
import { TabBar } from './components/TabBar'
import { AppIcon, type AppIconName } from './components/AppIcon'
import { Toast } from './components/Toast'
import { ConfirmModalHost } from './components/ConfirmModal'
import { AppUpdatePrompt } from './components/AppUpdatePrompt'
import { QuickEntrySheet } from './components/QuickEntrySheet'
import { AccountFormSheet } from './components/AccountFormSheet'
import { TransferSheet } from './components/TransferSheet'
import { InstallmentPlanSheet } from './components/InstallmentPlanSheet'
import { InstallmentPaySheet } from './components/InstallmentPaySheet'
import { InstallmentItemSheet } from './components/InstallmentItemSheet'
import { ConfirmSheet } from './components/ConfirmSheet'
import { UiActionsContext, type UiActions } from './components/UiActions'
import { HomePage } from './pages/HomePage'
import { AccountsPage } from './pages/AccountsPage'
import { AccountDetailPage } from './pages/AccountDetailPage'
import { PocketDetailPage } from './pages/PocketDetailPage'
import { ReportsPage } from './pages/ReportsPage'
import { DongPage } from './pages/DongPage'
import { InvestmentDetailPage } from './pages/InvestmentDetailPage'
import { SettingsPage } from './pages/SettingsPage'
import { AuthGate } from './components/AuthGate'
import { DeleteAccountConfirmModal } from './components/DeleteAccountConfirmModal'
import { OnboardingWizard } from './components/OnboardingWizard'
import { PageGuideTour } from './components/PageGuideTour'
import { SplashScreen } from './components/SplashScreen'
import { VoiceSheet } from './components/VoiceSheet'
import { MobileDrawer } from './components/MobileDrawer'
import { getCurrentTheme, applyTheme } from './lib/theme'
import { getActiveAccountId } from './lib/accountRegistry'
import { hasPasswordVerifier } from './lib/account'
import { shouldRequireUnlockOnLaunch } from './lib/applock'
import { isOnlineSyncEnabled, loadSession, setShowSecurityOnboarding, shouldShowSecurityOnboarding } from './lib/sync'
import { SyncSheet } from './components/SyncSheet'
import { AllTransactionsPage } from './pages/AllTransactionsPage'
import { InstallmentsPage } from './pages/InstallmentsPage'
import { InstallmentsArchivePage } from './pages/InstallmentsArchivePage'
import { InstallmentDetailPage } from './pages/InstallmentDetailPage'
import { remainingAmount } from './lib/installments'
import { todayIso } from './lib/iso'
import { LiveSync } from './components/LiveSync'
import { SharedSync } from './components/SharedSync'
import { ProfileSync } from './components/ProfileSync'
import { UnifiedShareSheet, type ShareTargetItem } from './components/UnifiedShareSheet'
import { QuickCardsSheet } from './components/QuickCardsSheet'
import { autoRegisterCurrentProfile } from './lib/userShare'
import { SmsBridge } from './components/SmsBridge'
import { ChequeSheet } from './components/ChequeSheet'
import { DebtSheet } from './components/DebtSheet'
import { DongCreateSheet } from './components/DongCreateSheet'
import { PendingTransactionsPage } from './pages/PendingTransactionsPage'
import { ProfilePage } from './pages/ProfilePage'
import { NotificationsPage } from './pages/NotificationsPage'
import { NotificationEngine } from './components/NotificationEngine'
import { ExtrasProvider } from './store/Extras'
import { StoreProvider, useStore } from './store/Store'
import type { ShareAssetKind } from './types'

export type Sheet =
  | { type: 'quick'; kind: 'expense' | 'income'; accountId?: string; returnToAll?: string }
  | { type: 'account'; accountId?: string }
  | { type: 'transfer'; fromId?: string; transferId?: string; returnToAll?: string }
  | { type: 'installment-plan'; planId?: string }
  | { type: 'installment-pay'; itemId: string }
  | { type: 'installment-item'; itemId: string }
  | { type: 'tx-edit'; txId: string; returnToAll?: string }
  | { type: 'all-tx'; search?: string }
  | { type: 'settings' }
  | { type: 'voice' }
  | { type: 'cheque'; chequeId?: string }
  | { type: 'debt'; debtId?: string }
  | { type: 'dong-create' }
  | { type: 'sync' }
  | { type: 'share'; kind: ShareAssetKind; item: ShareTargetItem }
  | { type: 'quick-cards'; initialTab?: 'cards' | 'accounts' }
  | { type: 'confirm'; title: string; message: string; confirmLabel?: string; run: () => Promise<void>; returnToAll?: string }

function Shell() {
  const navigate = useNavigate()
  const { ready, error, totalBalance, accounts, transactions, plans, items, resetDemo, wipeAll, deleteTransaction, deleteAccount, deleteInstallmentPlan, deleteInstallmentItem, unpayInstallment } = useStore()
  const [toast, setToast] = useState<string | null>(null)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [minimizedSheets, setMinimizedSheets] = useState<Sheet[]>([])
  const [showSecurityOnboardingModal, setShowSecurityOnboardingModal] = useState(() => shouldShowSecurityOnboarding())
  const [showOnboardingWizard, setShowOnboardingWizard] = useState(() => {
    try {
      return sessionStorage.getItem('hy-open-onboarding') === '1'
    } catch {
      return false
    }
  })

  const sheetRef = useRef<Sheet | null>(null)
  sheetRef.current = sheet
  const sheetHistoryActiveRef = useRef(false)
  const ignoreNextPopRef = useRef(false)

  useEffect(() => {
    if (sheet && !sheetHistoryActiveRef.current) {
      try {
        window.history.pushState({ hySheet: true }, '')
        sheetHistoryActiveRef.current = true
      } catch {
        // ignore history API issues
      }
    }
  }, [sheet])

  useEffect(() => {
    const onPopState = () => {
      if (ignoreNextPopRef.current) {
        ignoreNextPopRef.current = false
        return
      }
      if (showSecurityOnboardingModal) {
        setShowSecurityOnboarding(false)
        setShowSecurityOnboardingModal(false)
        return
      }
      const current = sheetRef.current
      if (!current) return
      if ('returnToAll' in current && current.returnToAll !== undefined) {
        setSheet({ type: 'all-tx', search: current.returnToAll })
        try {
          window.history.pushState({ hySheet: true }, '')
          sheetHistoryActiveRef.current = true
        } catch {}
        return
      }
      sheetHistoryActiveRef.current = false
      setSheet(null)
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [showSecurityOnboardingModal])

  const dismissSecurityOnboarding = useCallback((goToSettings = false) => {
    setShowSecurityOnboarding(false)
    setShowSecurityOnboardingModal(false)
    if (goToSettings) {
      navigate('/settings?section=cloud')
    }
  }, [navigate])

  const closeSheet = useCallback((currentSheet?: Sheet | null) => {
    if (currentSheet && 'returnToAll' in currentSheet && currentSheet.returnToAll !== undefined) {
      setSheet({ type: 'all-tx', search: currentSheet.returnToAll })
    } else {
      setSheet(null)
      if (sheetHistoryActiveRef.current) {
        sheetHistoryActiveRef.current = false
        ignoreNextPopRef.current = true
        try {
          window.history.back()
        } catch {
          ignoreNextPopRef.current = false
        }
      }
    }
  }, [])

  const minimizeCurrentSheet = useCallback(() => {
    if (!sheet) return
    setMinimizedSheets((prev) => {
      const exists = prev.some((s) => JSON.stringify(s) === JSON.stringify(sheet))
      if (exists) return prev
      return [...prev, sheet]
    })
    setSheet(null)
    if (sheetHistoryActiveRef.current) {
      sheetHistoryActiveRef.current = false
      ignoreNextPopRef.current = true
      try {
        window.history.back()
      } catch {
        ignoreNextPopRef.current = false
      }
    }
  }, [sheet])

  const restoreMinimizedSheet = useCallback((index: number) => {
    setMinimizedSheets((prev) => {
      const target = prev[index]
      if (!target) return prev
      setSheet(target)
      return prev.filter((_, i) => i !== index)
    })
  }, [])

  const closeMinimizedSheet = useCallback((index: number) => {
    setMinimizedSheets((prev) => prev.filter((_, i) => i !== index))
  }, [])

  const getSheetMeta = useCallback((s: Sheet): { icon: AppIconName; title: string } => {
    switch (s.type) {
      case 'quick':
        return {
          icon: s.kind === 'income' ? 'trendingUp' : 'receipt',
          title: s.kind === 'income' ? 'ثبت سریع درآمد' : 'ثبت سریع هزینه',
        }
      case 'account':
        return { icon: 'card', title: s.accountId ? 'ویرایش حساب' : 'حساب جدید' }
      case 'transfer':
        return { icon: 'swap', title: 'انتقال وجه بین حساب‌ها' }
      case 'installment-plan':
        return { icon: 'calendar', title: s.planId ? 'ویرایش برنامه اقساط' : 'برنامه اقساط جدید' }
      case 'installment-item':
        return { icon: 'calendar', title: 'ویرایش قسط' }
      case 'installment-pay':
        return { icon: 'wallet', title: 'پرداخت قسط' }
      case 'tx-edit':
        return { icon: 'edit', title: 'ویرایش تراکنش' }
      case 'all-tx':
        return { icon: 'receipt', title: 'دفتر کل تمام تراکنش‌ها' }
      case 'voice':
        return { icon: 'mic', title: 'دستیار صوتی' }
      case 'cheque':
        return { icon: 'receipt', title: 'چک صیادی جدید' }
      case 'debt':
        return { icon: 'swap', title: 'بدهی / طلب جدید' }
      case 'dong-create':
        return { icon: 'users', title: 'رویداد دونگ جدید' }
      case 'sync':
        return { icon: 'cloud', title: 'همگام‌سازی ابری' }
      case 'quick-cards':
        return { icon: 'card', title: 'کیف کارت سریع' }
      case 'settings':
        return { icon: 'settings', title: 'داده محلی' }
      case 'confirm':
        return { icon: 'warning', title: s.title || 'تأیید عملیات' }
      default:
        return { icon: 'layers', title: 'پنجره باز' }
    }
  }, [])

  const onScroll = useCallback((_next: boolean) => {}, [])

  useEffect(() => {
    if (isOnlineSyncEnabled()) void autoRegisterCurrentProfile()

    const onOpenShare = (event: Event) => {
      const detail = (event as CustomEvent<{ kind: ShareAssetKind; item: ShareTargetItem }>).detail
      if (detail && detail.kind && detail.item) {
        setSheet({ type: 'share', kind: detail.kind, item: detail.item })
      }
    }
    const onShareAccount = (event: Event) => {
      const accountId = (event as CustomEvent<string>).detail
      const acc = accounts.find((a) => a.id === accountId)
      if (acc) {
        setSheet({
          type: 'share',
          kind: 'account',
          item: {
            id: acc.id,
            name: acc.name,
            balance: acc.balance,
            accountNumber: acc.accountNumber,
            shareId: acc.shareId,
          },
        })
      }
    }
    window.addEventListener('hy-open-share', onOpenShare)
    window.addEventListener('hy-share-account', onShareAccount)
    return () => {
      window.removeEventListener('hy-open-share', onOpenShare)
      window.removeEventListener('hy-share-account', onShareAccount)
    }
  }, [accounts])

  useEffect(() => {
    const onNotice = (event: Event) => {
      const message = (event as CustomEvent<{ message?: string }>).detail?.message
      if (message) setToast(message)
    }
    window.addEventListener('hy-notice', onNotice)
    return () => window.removeEventListener('hy-notice', onNotice)
  }, [])

  useEffect(() => {
    const onNewAccount = () => {
      setSheet({ type: 'account' })
    }
    const onOpenVoice = () => setSheet({ type: 'voice' })
    const onOpenInstallment = () => setSheet({ type: 'installment-plan' })
    const onOpenCheque = () => setSheet({ type: 'cheque' })
    const onOpenDebt = () => setSheet({ type: 'debt' })
    const onOpenDong = () => setSheet({ type: 'dong-create' })
    const onOpenQuickCards = (e?: Event) => {
      const tab = (e as CustomEvent<{ tab?: 'cards' | 'accounts' }> | undefined)?.detail?.tab
      setSheet({ type: 'quick-cards', initialTab: tab ?? 'cards' })
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'c') {
        e.preventDefault()
        setSheet((prev) => (prev?.type === 'quick-cards' ? null : { type: 'quick-cards', initialTab: 'cards' }))
      }
    }

    window.addEventListener('hy-new-account', onNewAccount)
    window.addEventListener('hy:open-voice-sheet', onOpenVoice)
    window.addEventListener('hy:open-installment-sheet', onOpenInstallment)
    window.addEventListener('hy:open-cheque-sheet', onOpenCheque)
    window.addEventListener('hy-open-cheque-sheet', onOpenCheque)
    window.addEventListener('hy:open-debt-sheet', onOpenDebt)
    window.addEventListener('hy-open-debt-sheet', onOpenDebt)
    window.addEventListener('hy:open-create-dong', onOpenDong)
    window.addEventListener('hy:open-quick-cards', onOpenQuickCards)
    window.addEventListener('keydown', onKeyDown)

    // Handle launcher/widget URL query parameters like ?action=voice or ?action=cards
    try {
      const searchParams = new URLSearchParams(window.location.search)
      const action = searchParams.get('action')
      if (action === 'voice') {
        setSheet({ type: 'voice' })
      } else if (action === 'quick-entry') {
        setSheet({ type: 'quick', kind: 'expense' })
      } else if (action === 'cheque') {
        setSheet({ type: 'cheque' })
      } else if (action === 'debt') {
        setSheet({ type: 'debt' })
      } else if (action === 'dong') {
        setSheet({ type: 'dong-create' })
      } else if (action === 'installment') {
        setSheet({ type: 'installment-plan' })
      } else if (action === 'cards') {
        setSheet({ type: 'quick-cards', initialTab: 'cards' })
      }
    } catch {}

    return () => {
      window.removeEventListener('hy-new-account', onNewAccount)
      window.removeEventListener('hy:open-voice-sheet', onOpenVoice)
      window.removeEventListener('hy:open-installment-sheet', onOpenInstallment)
      window.removeEventListener('hy:open-cheque-sheet', onOpenCheque)
      window.removeEventListener('hy-open-cheque-sheet', onOpenCheque)
      window.removeEventListener('hy:open-debt-sheet', onOpenDebt)
      window.removeEventListener('hy-open-debt-sheet', onOpenDebt)
      window.removeEventListener('hy:open-create-dong', onOpenDong)
      window.removeEventListener('hy:open-quick-cards', onOpenQuickCards)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const sheetOpen = sheet !== null
  const editingAccount =
    sheet?.type === 'account' && sheet.accountId
      ? accounts.find((a) => a.id === sheet.accountId)
      : undefined
  const editingPlan =
    sheet?.type === 'installment-plan' && sheet.planId
      ? plans.find((p) => p.id === sheet.planId)
      : undefined
  const payingItem =
    sheet?.type === 'installment-pay' ? items.find((i) => i.id === sheet.itemId) : undefined
  const payingPlan = payingItem ? plans.find((p) => p.id === payingItem.planId) : undefined
  const editingItem =
    sheet?.type === 'installment-item' ? items.find((i) => i.id === sheet.itemId) : undefined
  const editingTx = sheet?.type === 'tx-edit' ? transactions.find((t) => t.id === sheet.txId) : undefined

  const uiActions = useMemo<UiActions>(
    () => ({
      editTransaction: (id) => {
        const tx = transactions.find((row) => row.id === id)
        if (!tx) return
        const returnToAll = sheet?.type === 'all-tx' ? sheet.search || '' : undefined
        if (tx.kind === 'transferOut' || tx.kind === 'transferIn') {
          setSheet({ type: 'transfer', transferId: tx.transferId, returnToAll })
        } else {
          setSheet({ type: 'tx-edit', txId: id, returnToAll })
        }
      },
      deleteTransaction: (id) => {
        const tx = transactions.find((row) => row.id === id)
        if (!tx) return
        const returnToAll = sheet?.type === 'all-tx' ? sheet.search || '' : undefined
        const transfer = tx.kind === 'transferOut' || tx.kind === 'transferIn'
        const linked = Boolean(tx.installmentItemId)
        setSheet({
          type: 'confirm',
          title: 'حذف تراکنش؟',
          message: transfer
            ? 'هر دو پایهٔ انتقال حذف می‌شود و موجودی مبدأ و مقصد اصلاح می‌گردد.'
            : linked
              ? 'پرداخت قسط لغو می‌شود؛ خود قسط در برنامه می‌ماند و موجودی برمی‌گردد.'
              : 'این تراکنش حذف می‌شود و موجودی حساب به‌روز می‌گردد.',
          run: () => deleteTransaction(id),
          returnToAll,
        })
      },
      editAccount: (id) => setSheet({ type: 'account', accountId: id }),
      deleteAccount: (id) =>
        setSheet({
          type: 'confirm',
          title: 'حذف حساب؟',
          message:
            'حساب و تراکنش‌هایش حذف می‌شوند. پایه‌های انتقال در حساب‌های دیگر هم پاک می‌شوند. پرداخت اقساط این حساب لغو می‌شود ولی خود اقساط می‌مانند.',
          run: () => deleteAccount(id),
        }),
      editPlan: (id) => setSheet({ type: 'installment-plan', planId: id }),
      deletePlan: (id) =>
        setSheet({
          type: 'confirm',
          title: 'حذف برنامه اقساط؟',
          message: 'برنامه، همه اقساط و هزینه‌های پرداخت‌شده حذف می‌شوند و موجودی حساب‌ها برمی‌گردد.',
          run: () => deleteInstallmentPlan(id),
        }),
      editItem: (id) => setSheet({ type: 'installment-item', itemId: id }),
      deleteItem: (id) => {
        const item = items.find((row) => row.id === id)
        const paid = Boolean(item?.transactionId || item?.status === 'paid')
        setSheet({
          type: 'confirm',
          title: 'حذف قسط؟',
          message: paid
            ? 'این قسط و هزینهٔ پرداخت‌شده حذف می‌شوند؛ موجودی حساب برمی‌گردد و قسط از جدول خارج می‌شود.'
            : 'این قسط از برنامه حذف می‌شود و شماره‌گذاری بقیه به‌روز می‌گردد.',
          run: () => deleteInstallmentItem(id),
        })
      },
      unpayItem: (id) =>
        setSheet({
          type: 'confirm',
          title: 'برگشت به پرداخت‌نشده؟',
          confirmLabel: 'برگشت',
          message: 'هزینهٔ این قسط حذف می‌شود، موجودی حساب برمی‌گردد و قسط دوباره مانده می‌شود. اگر برنامه تمام شده باشد به لیست فعال برمی‌گردد.',
          run: () => unpayInstallment(id),
        }),
    }),
    [transactions, items, deleteTransaction, deleteAccount, deleteInstallmentPlan, deleteInstallmentItem, unpayInstallment],
  )

  if (!ready) {
    return <div className="loading-center">{error ?? 'در حال بارگذاری…'}</div>
  }

  return (
    <>
      <LiveSync />
      <SharedSync />
      <ProfileSync />
      <SmsBridge />
      <NotificationEngine />
      <MobileDrawer />
      <UiActionsContext.Provider value={uiActions}>
      <div className="app">
        {error ? <div className="banner error"><span>{error}</span></div> : null}
        <Routes>
          <Route
            path="/"
            element={
              <HomePage
                onScroll={onScroll}
                setToast={setToast}
                onQuickEntry={(kind) => setSheet({ type: 'quick', kind })}
                onTransfer={() => setSheet({ type: 'transfer' })}
                onQuickCards={() => setSheet({ type: 'quick-cards', initialTab: 'cards' })}
                onAll={(search) => setSheet({ type: 'all-tx', search })}
                onSettings={() => setSheet({ type: 'settings' })}
              />
            }
          />
          <Route
            path="/accounts"
            element={<AccountsPage onScroll={onScroll} />}
          />
          <Route path="/accounts/:id" element={<AccountDetailRoute onScroll={onScroll} setSheet={setSheet} />} />
          <Route path="/accounts/:accountId/pockets/:pocketId" element={<PocketDetailPage onScroll={onScroll} />} />
          <Route
            path="/installments/archive"
            element={<InstallmentsArchivePage onScroll={onScroll} />}
          />
          <Route
            path="/installments"
            element={
              <InstallmentsPage
                onScroll={onScroll}
                onCreate={() => setSheet({ type: 'installment-plan' })}
              />
            }
          />
          <Route
            path="/installments/:id"
            element={
              <InstallmentDetailRoute
                onScroll={onScroll}
                onEdit={(planId) => setSheet({ type: 'installment-plan', planId })}
                onPay={(itemId) => setSheet({ type: 'installment-pay', itemId })}
              />
            }
          />
          <Route
            path="/reports/investments/:id"
            element={<InvestmentDetailPage onScroll={onScroll} />}
          />
          <Route
            path="/reports"
            element={<ReportsPage onScroll={onScroll} />}
          />
          <Route path="/dong" element={<DongPage onScroll={onScroll} />} />
          <Route path="/dong/:id" element={<DongPage onScroll={onScroll} />} />
          <Route path="/settings" element={<SettingsPage onScroll={onScroll} />} />
          <Route path="/profile" element={<ProfilePage onScroll={onScroll} />} />
          <Route path="/transactions/pending" element={<PendingTransactionsPage onScroll={onScroll} />} />
          <Route path="/pending" element={<PendingTransactionsPage onScroll={onScroll} />} />
          <Route path="/notifications" element={<NotificationsPage onScroll={onScroll} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>

        {!sheetOpen ? (
          <TabBar
            onQuickEntry={() => setSheet({ type: 'quick', kind: 'expense' })}
            onQuickCards={() => setSheet({ type: 'quick-cards', initialTab: 'cards' })}
            onVoiceEntry={() => setSheet({ type: 'voice' })}
            onInstallmentEntry={() => setSheet({ type: 'installment-plan' })}
            onChequeEntry={() => setSheet({ type: 'cheque' })}
            onDebtEntry={() => setSheet({ type: 'debt' })}
            onDongEntry={() => setSheet({ type: 'dong-create' })}
          />
        ) : null}
      </div>

      {sheet?.type === 'quick' ? (
        <QuickEntrySheet
          initialKind={sheet.kind}
          presetAccountId={sheet.accountId}
          totalBalance={totalBalance}
          onClose={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}

      {sheet?.type === 'tx-edit' && editingTx && (editingTx.kind === 'expense' || editingTx.kind === 'income') ? (
        <QuickEntrySheet
          initialKind={editingTx.kind}
          transaction={editingTx}
          totalBalance={totalBalance}
          onClose={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}

      {sheet?.type === 'account' ? (
        <AccountFormSheet
          account={editingAccount}
          totalBalance={totalBalance}
          onClose={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}

      {sheet?.type === 'transfer' ? (
        <TransferSheet
          presetFromId={sheet.fromId}
          transferId={sheet.transferId}
          totalBalance={totalBalance}
          onClose={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}

      {sheet?.type === 'installment-plan' ? (
        <InstallmentPlanSheet
          plan={editingPlan}
          onClose={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}

      {sheet?.type === 'installment-item' && editingItem ? (
        <InstallmentItemSheet
          item={editingItem}
          onClose={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}

      {sheet?.type === 'installment-pay' && payingItem && payingPlan ? (
        <InstallmentPaySheet
          plan={payingPlan}
          item={payingItem}
          remaining={remainingAmount(
            items.filter((i) => i.planId === payingPlan.id),
            todayIso(),
          )}
          onClose={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}

      {sheet?.type === 'all-tx' ? (
        <AllTransactionsPage
          initialSearch={sheet.search || ''}
          onBack={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}

      {sheet?.type === 'confirm' ? (
        <ConfirmSheet
          title={sheet.title}
          message={sheet.message}
          confirmLabel={sheet.confirmLabel}
          onConfirm={sheet.run}
          onClose={() => closeSheet(sheet)}
        />
      ) : null}

      {sheet?.type === 'voice' ? (
        <VoiceSheet
          onClose={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}

      {sheet?.type === 'cheque' ? (
        <ChequeSheet
          onClose={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}

      {sheet?.type === 'debt' ? (
        <DebtSheet
          onClose={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}

      {sheet?.type === 'dong-create' ? (
        <DongCreateSheet
          onClose={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}
      {sheet?.type === 'share' && sheet.item ? (
        <UnifiedShareSheet
          kind={sheet.kind}
          item={sheet.item}
          onClose={() => closeSheet(sheet)}
        />
      ) : null}
      {sheet?.type === 'quick-cards' ? (
        <QuickCardsSheet
          initialTab={sheet.initialTab}
          onClose={() => closeSheet(sheet)}
        />
      ) : null}
      {sheet?.type === 'sync' ? (
        <SyncSheet
          onClose={() => closeSheet(sheet)}
          onMinimize={minimizeCurrentSheet}
        />
      ) : null}

      {sheet?.type === 'settings' ? (
        <>
          <div className="sheet-scrim" onClick={() => closeSheet(sheet)} />
          <div className="glass-sheet" role="dialog" aria-label="داده محلی">
            <div className="sheet-handle" />
            <div className="sheet-header">
              <h1>داده محلی</h1>
              <button className="sheet-close" type="button" onClick={() => closeSheet(sheet)} aria-label="بستن">
                ✕
              </button>
            </div>
            <p className="sheet-sub">همه چیز روی همین مرورگر در IndexedDB ذخیره می‌شود. واحد پول فقط ریال است.</p>
            <div className="confirm-actions">
              <button
                className="cta-confirm"
                type="button"
                onClick={() => {
                  void resetDemo()
                  closeSheet(sheet)
                  setToast('داده نمونه بارگذاری شد')
                }}
              >
                بازنشانی داده نمونه
              </button>
              <button
                className="btn-ghost-danger"
                type="button"
                onClick={() => {
                  void wipeAll()
                  closeSheet(sheet)
                  setToast('همه داده‌ها پاک شد')
                }}
              >
                شروع از صفر
              </button>
            </div>
          </div>
        </>
      ) : null}

      {/* Minimized Sheets Taskbar Dock at bottom-right */}
      {minimizedSheets.length > 0 ? (
        <div className="desktop-dock">
          {minimizedSheets.map((s, idx) => {
            const meta = getSheetMeta(s)
            return (
              <div
                key={idx}
                className="minimized-window-pill"
                onClick={() => restoreMinimizedSheet(idx)}
                title="کلیک برای بازگشت پنجره (ری‌استور)"
              >
                <span className="hy-dock-ico" aria-hidden="true">
                  <AppIcon name={meta.icon} size={16} />
                </span>
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    maxWidth: 190,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {meta.title}
                </span>
                <button
                  type="button"
                  className="dock-restore"
                  onClick={(e) => {
                    e.stopPropagation()
                    restoreMinimizedSheet(idx)
                  }}
                >
                  <AppIcon name="restore" size={14} />
                  <span>باز کردن</span>
                </button>
                <button
                  type="button"
                  className="dock-close"
                  onClick={(e) => {
                    e.stopPropagation()
                    closeMinimizedSheet(idx)
                  }}
                  title="بستن پنجره"
                  aria-label="بستن"
                >
                  <AppIcon name="close" size={14} />
                </button>
              </div>
            )
          })}
        </div>
      ) : null}

      {showSecurityOnboardingModal ? (
        <div
          className="chb-ctx-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="تنظیمات امنیتی و کد تأیید"
          onClick={() => dismissSecurityOnboarding(false)}
        >
          <div className="chb-ctx-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 360 }}>
            <div className="chb-ctx-head">
              <div>
                <div className="chb-ctx-title">حساب شما با موفقیت ساخته شد</div>
                <div className="chb-ctx-sub">اطلاعات فعلاً فقط روی حافظه این دستگاه ذخیره می‌شود</div>
              </div>
              <span className="chb-ctx-badge" style={{ background: 'rgba(13, 148, 136, 0.14)', color: 'var(--hy-teal, #0f766e)' }}>
                محلی
              </span>
            </div>
            <p style={{ fontSize: 13, lineHeight: 1.8, color: 'var(--hy-text-secondary)', margin: '4px 4px 12px' }}>
              برای امنیت بیشتر و بازیابی راحت رمز عبور، توصیه می‌شود <strong>کد تأیید</strong> (ایمیل یا Authenticator) را از بخش تنظیمات فعال کنید. همچنین هیچ داده‌ای بدون اجازه شما به دیتابیس آنلاین ارسال نمی‌شود و در صورت نیاز می‌توانید همگام‌سازی ابری را در تنظیمات روشن کنید.
            </p>
            <div className="chb-ctx-actions">
              <button
                type="button"
                className="chb-ctx-item is-primary"
                onClick={() => dismissSecurityOnboarding(true)}
              >
                <span className="chb-ctx-ico" aria-hidden="true">
                  <AppIcon name="settings" size={18} />
                </span>
                <span className="chb-ctx-copy">
                  <strong>رفتن به تنظیمات آنلاین و امنیت</strong>
                  <small>فعالسازی کد تأیید و همگام‌سازی ابری</small>
                </span>
              </button>
              <button
                type="button"
                className="chb-ctx-cancel"
                onClick={() => dismissSecurityOnboarding(false)}
              >
                بستن و ادامه بدون فعالسازی
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showOnboardingWizard ? (
        <OnboardingWizard
          onComplete={() => {
            try {
              sessionStorage.removeItem('hy-open-onboarding')
            } catch {}
            setShowOnboardingWizard(false)
          }}
        />
      ) : null}

      <PageGuideTour
        blocked={sheetOpen || showSecurityOnboardingModal || showOnboardingWizard}
      />

      {toast ? <Toast message={toast} onDone={() => setToast(null)} /> : null}
      </UiActionsContext.Provider>
    </>
  )
}

function AccountDetailRoute({
  onScroll,
  setSheet,
}: {
  onScroll: (compact: boolean) => void
  setSheet: (sheet: Sheet) => void
}) {
  const { id } = useParams()
  return (
    <AccountDetailPage
      onScroll={onScroll}
      onQuickEntry={() => setSheet({ type: 'quick', kind: 'expense', accountId: id })}
      onTransfer={() => setSheet({ type: 'transfer', fromId: id })}
      onEdit={() => setSheet({ type: 'account', accountId: id })}
      onShare={() => id && window.dispatchEvent(new CustomEvent('hy-share-account', { detail: id }))}
    />
  )
}

function InstallmentDetailRoute({
  onScroll,
  onEdit,
  onPay,
}: {
  onScroll: (compact: boolean) => void
  onEdit: (planId: string) => void
  onPay: (itemId: string) => void
}) {
  const { id } = useParams()
  return (
    <InstallmentDetailPage
      onScroll={onScroll}
      onEdit={() => id && onEdit(id)}
      onPay={onPay}
    />
  )
}

function AppRoot({
  forceOpen = false,
  onAccountSwitch,
}: {
  forceOpen?: boolean
  onAccountSwitch: () => void
}) {
  const { ready } = useStore()
  const [open, setOpen] = useState(() => {
    if (forceOpen) return true
    try {
      if (sessionStorage.getItem('hy-just-entered') === '1' && getActiveAccountId()) {
        return true
      }
    } catch {
      // ignore sessionStorage errors
    }
    const hasAccount = Boolean(loadSession()) || (Boolean(getActiveAccountId()) && hasPasswordVerifier())
    return !shouldRequireUnlockOnLaunch(hasAccount)
  })
  const [splashVisible, setSplashVisible] = useState(!forceOpen)

  useEffect(() => {
    try {
      sessionStorage.removeItem('hy-just-entered')
    } catch {
      // ignore sessionStorage errors
    }
  }, [])

  return (
    <PhoneShell>
      {open ? (
        <Shell />
      ) : (
        <AuthGate
          onUnlock={() => setOpen(true)}
          onAccountSwitch={onAccountSwitch}
        />
      )}
      {splashVisible ? (
        <SplashScreen ready={ready} onDone={() => setSplashVisible(false)} />
      ) : null}
      <ConfirmModalHost />
      <DeleteAccountConfirmModal />
      <AppUpdatePrompt />
    </PhoneShell>
  )
}

export default function App() {
  const [sessionKey, setSessionKey] = useState(0)
  const handleAccountSwitch = useCallback(() => {
    setSessionKey((k) => k + 1)
  }, [])

  useEffect(() => {
    const theme = getCurrentTheme()
    applyTheme(theme)
  }, [])
  return (
    <StoreProvider key={`store-${sessionKey}`}>
      <ExtrasProvider key={`extras-${sessionKey}`}>
        <AppRoot forceOpen={sessionKey > 0} onAccountSwitch={handleAccountSwitch} />
      </ExtrasProvider>
    </StoreProvider>
  )
}
