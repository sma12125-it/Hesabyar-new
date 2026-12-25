import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { dueReminderLines, notifyReminders } from '../lib/reminders'
import { useExtras } from '../store/Extras'
import { formatPersianDateFull } from '../lib/dates'
import {
  debtNextDueDate,
  debtPaidCount,
  debtRemainingAmount,
  debtRepaidTotal,
  isDebtInstallmentMode,
  normalizeDebtInstallments,
} from '../lib/debts'
import { nextPayableItem, overdueCount, paidCount, planBadge } from '../lib/installments'
import { todayIso } from '../lib/iso'
import { toFaDigits } from '../lib/money'
import { notifyUser } from '../lib/sync'
import {
  fetchIncomingShares,
  getStableUserId,
  isIncomingSharedAsset,
  respondIncomingShare,
  serializeChequeShareDetails,
  serializeDebtShareDetails,
  serializeInstallmentShareDetails,
  type IncomingSharedAsset,
} from '../lib/userShare'
import { useStore } from '../store/Store'
import { SharedAssetDetailSheet } from '../components/SharedAssetDetailSheet'
import { SwipeRow } from '../components/SwipeRow'
import { useUiActions } from '../components/UiActions'
import { ChequeSheet } from '../components/ChequeSheet'
import { ChequeBookSheet } from '../components/ChequeBookSheet'
import { DebtSheet } from '../components/DebtSheet'
import {
  CHEQUE_CONTEXT_STATUS_ACTIONS,
  CHEQUE_STATUS_META,
  getChequeBookAccent,
  getChequeBookStats,
  getEffectiveChequeDisplay,
  parseChequeStatus,
  sortChequeBookLeaves,
} from '../lib/cheques'
import type { Cheque, ChequeBook, ChequeStatus, DebtLoan, InstallmentItem, InstallmentPlan, PlanBadge } from '../types'

const BADGE_LABEL: Record<PlanBadge, string> = {
  overdue: 'معوق',
  'due-soon': 'به‌زودی',
  ok: 'به‌روز',
}

function splitMoneyText(formatted: string): { value: string; unit: string } {
  const parts = formatted.trim().split(/\s+/)
  if (parts.length < 2) return { value: formatted, unit: '' }
  const unit = parts.pop() ?? ''
  return { value: parts.join(' '), unit }
}

function ShareIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  )
}

function InfoIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </svg>
  )
}

export function InstallmentsPage({
  onScroll,
  onCreate,
  initialTab,
}: {
  onScroll: (compact: boolean) => void
  onCreate: () => void
  initialTab?: 'plans' | 'cheques' | 'debts'
}) {
  const { plans, items, upsertSharedInstallmentPlan } = useStore()
  const {
    reminders,
    cheques,
    chequeBooks,
    debts,
    formatMoney,
    deleteCheque,
    resetChequeIssue,
    updateChequeStatus,
    deleteChequeBook,
    deleteDebt,
    unsettleDebt,
    toggleDebtInstallment,
    upsertSharedCheque,
    upsertSharedDebt,
  } = useExtras()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const today = todayIso()
  const myUserId = getStableUserId()
  const [incomingShares, setIncomingShares] = useState<IncomingSharedAsset[]>([])
  const [selectedSharedAsset, setSelectedSharedAsset] = useState<{
    kind: 'installment' | 'debt' | 'cheque'
    plan?: InstallmentPlan
    planItems?: InstallmentItem[]
    debt?: DebtLoan
    cheque?: Cheque
  } | null>(null)

  const loadIncomingShares = async () => {
    try {
      const list = await fetchIncomingShares()
      setIncomingShares(list)
    } catch {}
  }

  useEffect(() => {
    void loadIncomingShares()
    window.addEventListener('hy-share-assets-updated', loadIncomingShares)
    return () => window.removeEventListener('hy-share-assets-updated', loadIncomingShares)
  }, [])

  const pendingCommitmentShares = useMemo(() => {
    const myIdLower = myUserId.trim().toLowerCase()
    return incomingShares.filter((s) => {
      if (s.assetKind !== 'installment' && s.assetKind !== 'debt' && s.assetKind !== 'cheque') return false
      if (s.status === 'rejected') return false
      const ownerIdLower = (s.ownerUserId || '').trim().toLowerCase()
      if (ownerIdLower && ownerIdLower === myIdLower) return false
      if (s.assetKind === 'installment') {
        return !plans.some((p) => p.shareId === s.id || p.sourceAssetId === s.assetId || p.id === s.assetId)
      }
      if (s.assetKind === 'debt') {
        return !debts.some((d) => d.shareId === s.id || d.sourceAssetId === s.assetId || d.id === s.assetId)
      }
      return !cheques.some((c) => c.shareId === s.id || c.sourceAssetId === s.assetId || c.id === s.assetId)
    })
  }, [incomingShares, plans, debts, cheques, myUserId])

  const pathTab = location.pathname.includes('/debts')
    ? 'debts'
    : location.pathname.includes('/cheques')
      ? 'cheques'
      : undefined
  const queryTab = searchParams.get('tab') as 'plans' | 'cheques' | 'debts' | null

  const [activeTab, setActiveTabState] = useState<'hub' | 'plans' | 'cheques' | 'debts'>(
    initialTab || pathTab || queryTab || 'hub',
  )

  const setActiveTab = (tab: 'hub' | 'plans' | 'cheques' | 'debts') => {
    setActiveTabState(tab)
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (tab === 'hub') {
          next.delete('tab')
        } else {
          next.set('tab', tab)
        }
        return next
      },
      { replace: true },
    )
  }

  // Modals
  const [chequeSheetOpen, setChequeSheetOpen] = useState(false)
  const [chequeBookSheetOpen, setChequeBookSheetOpen] = useState(false)
  const [editingCheque, setEditingCheque] = useState<Cheque | undefined>(undefined)
  const [editingBook, setEditingBook] = useState<ChequeBook | undefined>(undefined)
  const [contextCheque, setContextCheque] = useState<Cheque | null>(null)
  const [contextBook, setContextBook] = useState<ChequeBook | null>(null)
  const [chequeSubView, setChequeSubView] = useState<'cheques' | 'books'>('cheques')
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null)
  const [bookLeafFilter, setBookLeafFilter] = useState<'all' | ChequeStatus>('all')
  const [chequeFilter, setChequeFilter] = useState<
    'all' | 'payable' | 'receivable' | 'due' | 'guarantee' | 'bounced' | 'cancelled' | 'cleared'
  >('all')

  // Long-press pointer tracking for cheques & chequebooks
  const longPressTimerRef = useRef<number | null>(null)
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null)
  const suppressNextClickRef = useRef(false)

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
    longPressOriginRef.current = null
  }

  useEffect(() => () => clearLongPress(), [])

  useEffect(() => {
    if (!contextCheque && !contextBook) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextCheque(null)
        setContextBook(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [contextCheque, contextBook])

  const makeLongPressHandlers = (onLongPress: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return
      clearLongPress()
      longPressOriginRef.current = { x: e.clientX, y: e.clientY }
      suppressNextClickRef.current = false
      longPressTimerRef.current = window.setTimeout(() => {
        longPressTimerRef.current = null
        longPressOriginRef.current = null
        suppressNextClickRef.current = true
        try {
          navigator.vibrate?.(12)
        } catch {
          /* ignore */
        }
        onLongPress()
      }, 450)
    },
    onPointerMove: (e: React.PointerEvent) => {
      const origin = longPressOriginRef.current
      if (!origin) return
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 10) {
        clearLongPress()
      }
    },
    onPointerUp: clearLongPress,
    onPointerCancel: clearLongPress,
    onPointerLeave: clearLongPress,
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault()
      clearLongPress()
      suppressNextClickRef.current = true
      onLongPress()
    },
  })

  const consumeSuppressedClick = () => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false
      return true
    }
    return false
  }

  const [debtSheetOpen, setDebtSheetOpen] = useState(false)
  const [editingDebt, setEditingDebt] = useState<DebtLoan | undefined>(undefined)
  const [debtFilter, setDebtFilter] = useState<'all' | 'borrowed' | 'lent' | 'settled'>('all')
  const [expandedDebtIds, setExpandedDebtIds] = useState<Set<string>>(() => new Set())
  const [planFilter, setPlanFilter] = useState<'all' | 'fixed' | 'loans'>('all')

  // Sorting for Installments
  const [planSort, setPlanSort] = useState<'due-date' | 'overdue' | 'amount' | 'manual'>('due-date')
  const [planManualOrder, setPlanManualOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('hy_plans_manual_order')
      return saved ? JSON.parse(saved) : []
    } catch {
      return []
    }
  })

  // Sorting for Debts
  const [debtSort, setDebtSort] = useState<'due-date' | 'overdue' | 'amount' | 'manual'>('due-date')
  const [debtManualOrder, setDebtManualOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('hy_debts_manual_order')
      return saved ? JSON.parse(saved) : []
    } catch {
      return []
    }
  })

  // Sorting for Cheques
  const [chequeSort, setChequeSort] = useState<'due-date' | 'overdue' | 'amount' | 'manual'>('due-date')
  const [chequeManualOrder, setChequeManualOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('hy_cheques_manual_order')
      return saved ? JSON.parse(saved) : []
    } catch {
      return []
    }
  })

  // Listen for event from InstallmentPlanSheet when user converts plan to debt
  useEffect(() => {
    const onOpenDebt = (event: Event) => {
      const detail = (event as CustomEvent<{ amount?: number; party?: string }>).detail
      if (detail) {
        setEditingDebt({
          id: '',
          direction: 'borrowed',
          party: detail.party || '',
          amount: detail.amount || 0,
          note: '',
          status: 'active',
          createdAt: Date.now(),
        })
      } else {
        setEditingDebt(undefined)
      }
      setActiveTabState('debts')
      setDebtSheetOpen(true)
    }
    window.addEventListener('hy-open-debt-sheet', onOpenDebt)
    return () => window.removeEventListener('hy-open-debt-sheet', onOpenDebt)
  }, [])

  // Active plans and sorting
  const activePlans = useMemo(() => {
    const raw = plans.filter((p) => p.status === 'active')

    if (planSort === 'due-date') {
      return raw.slice().sort((a, b) => {
        const aItems = items.filter((i) => i.planId === a.id)
        const bItems = items.filter((i) => i.planId === b.id)
        const nextA = nextPayableItem(aItems, today)?.dueDate || '9999-99-99'
        const nextB = nextPayableItem(bItems, today)?.dueDate || '9999-99-99'
        return nextA.localeCompare(nextB)
      })
    }
    if (planSort === 'overdue') {
      return raw.slice().sort((a, b) => {
        const aItems = items.filter((i) => i.planId === a.id)
        const bItems = items.filter((i) => i.planId === b.id)
        const overA = overdueCount(aItems, today)
        const overB = overdueCount(bItems, today)
        return overB - overA
      })
    }
    if (planSort === 'amount') {
      return raw.slice().sort((a, b) => b.installmentAmount - a.installmentAmount)
    }
    if (planSort === 'manual') {
      return raw.slice().sort((a, b) => {
        const idxA = planManualOrder.indexOf(a.id)
        const idxB = planManualOrder.indexOf(b.id)
        if (idxA === -1 && idxB === -1) return 0
        if (idxA === -1) return 1
        if (idxB === -1) return -1
        return idxA - idxB
      })
    }
    return raw
  }, [plans, items, today, planSort, planManualOrder])

  const isLoanPlan = (p: InstallmentPlan) =>
    p.kind === 'loan' || p.name.includes('وام') || p.name.includes('بانک') || p.name.includes('تسهیلات')

  const filteredActivePlans = useMemo(() => {
    if (planFilter === 'loans') return activePlans.filter(isLoanPlan)
    if (planFilter === 'fixed') return activePlans.filter((p) => !isLoanPlan(p))
    return activePlans
  }, [activePlans, planFilter])

  const fixedPlansCount = useMemo(() => activePlans.filter((p) => !isLoanPlan(p)).length, [activePlans])
  const loanPlansCount = useMemo(() => activePlans.filter(isLoanPlan).length, [activePlans])
  const monthlyPlansTotal = useMemo(
    () => activePlans.reduce((sum, p) => sum + p.installmentAmount, 0),
    [activePlans],
  )
  const totalOverduePlansCount = useMemo(
    () =>
      activePlans.reduce((sum, p) => {
        const pItems = items.filter((i) => i.planId === p.id)
        return sum + overdueCount(pItems, today)
      }, 0),
    [activePlans, items, today],
  )

  function movePlanUp(id: string) {
    const currentList = activePlans.map((p) => p.id)
    const index = currentList.indexOf(id)
    if (index <= 0) return
    const next = [...currentList]
    const temp = next[index - 1]
    next[index - 1] = next[index]
    next[index] = temp
    setPlanManualOrder(next)
    try {
      localStorage.setItem('hy_plans_manual_order', JSON.stringify(next))
    } catch {
      /* ignore */
    }
  }

  function movePlanDown(id: string) {
    const currentList = activePlans.map((p) => p.id)
    const index = currentList.indexOf(id)
    if (index === -1 || index >= currentList.length - 1) return
    const next = [...currentList]
    const temp = next[index + 1]
    next[index + 1] = next[index]
    next[index] = temp
    setPlanManualOrder(next)
    try {
      localStorage.setItem('hy_plans_manual_order', JSON.stringify(next))
    } catch {
      /* ignore */
    }
  }

  const finished = plans.filter((p) => p.status === 'completed' || p.status === 'archived')
  const empty = plans.length === 0
  // Reminders continue syncing silently to the Notification Center without cluttering this page
  const lines = dueReminderLines(plans, items, today, reminders.leadDays)
  useEffect(() => {
    if (reminders.enabled) void notifyReminders(lines)
  }, [reminders.enabled, reminders.leadDays, lines.join('|')])

  // Issued active cheques exclude cleared, cancelled archive and blank unissued chequebook leaves
  const issuedCheques = useMemo(() => cheques.filter((c) => c.status !== 'unissued'), [cheques])
  const activeCheques = useMemo(
    () => issuedCheques.filter((c) => c.status !== 'cleared' && c.status !== 'cancelled'),
    [issuedCheques],
  )
  const dueCheques = useMemo(
    () => issuedCheques.filter((c) => c.status === 'pending' && Boolean(c.dueDate) && c.dueDate <= today),
    [issuedCheques, today],
  )
  const clearedCheques = useMemo(() => issuedCheques.filter((c) => c.status === 'cleared'), [issuedCheques])
  const guaranteeCheques = useMemo(() => issuedCheques.filter((c) => c.status === 'guarantee'), [issuedCheques])
  const bouncedCheques = useMemo(() => issuedCheques.filter((c) => c.status === 'bounced'), [issuedCheques])
  const cancelledCheques = useMemo(() => issuedCheques.filter((c) => c.status === 'cancelled'), [issuedCheques])

  const filteredCheques = useMemo(() => {
    if (chequeFilter === 'cleared') return clearedCheques
    if (chequeFilter === 'cancelled') return cancelledCheques
    if (chequeFilter === 'guarantee') return guaranteeCheques
    if (chequeFilter === 'bounced') return bouncedCheques
    if (chequeFilter === 'due') return dueCheques
    if (chequeFilter === 'payable') return activeCheques.filter((c) => c.direction === 'payable')
    if (chequeFilter === 'receivable') return activeCheques.filter((c) => c.direction === 'receivable')
    return activeCheques
  }, [activeCheques, clearedCheques, cancelledCheques, guaranteeCheques, bouncedCheques, dueCheques, chequeFilter])

  const selectedBook = useMemo(
    () => (selectedBookId ? chequeBooks.find((b) => b.id === selectedBookId) ?? null : null),
    [selectedBookId, chequeBooks],
  )

  const selectedBookLeaves = useMemo(() => {
    if (!selectedBook) return []
    return sortChequeBookLeaves(cheques.filter((c) => c.chequeBookId === selectedBook.id))
  }, [selectedBook, cheques])

  const filteredBookLeaves = useMemo(() => {
    if (bookLeafFilter === 'all') return selectedBookLeaves
    return selectedBookLeaves.filter((c) => c.status === bookLeafFilter)
  }, [selectedBookLeaves, bookLeafFilter])

  const totalPayablePending = activeCheques
    .filter((c) => c.direction === 'payable' && c.status === 'pending')
    .reduce((sum, c) => sum + c.amount, 0)

  const totalReceivablePending = activeCheques
    .filter((c) => c.direction === 'receivable' && c.status === 'pending')
    .reduce((sum, c) => sum + c.amount, 0)

  // Debt calculations
  const filteredDebts = useMemo(() => {
    if (debtFilter === 'settled') return debts.filter((d) => d.status === 'settled')
    if (debtFilter === 'borrowed') return debts.filter((d) => d.status === 'active' && d.direction === 'borrowed')
    if (debtFilter === 'lent') return debts.filter((d) => d.status === 'active' && d.direction === 'lent')
    return debts.filter((d) => d.status === 'active')
  }, [debts, debtFilter])

  const activeBorrowedCount = debts.filter((d) => d.direction === 'borrowed' && d.status === 'active').length
  const activeLentCount = debts.filter((d) => d.direction === 'lent' && d.status === 'active').length
  const settledDebtsCount = debts.filter((d) => d.status === 'settled').length

  const totalBorrowedActive = debts
    .filter((d) => d.direction === 'borrowed' && d.status === 'active')
    .reduce((sum, d) => sum + d.amount, 0)

  const totalLentActive = debts
    .filter((d) => d.direction === 'lent' && d.status === 'active')
    .reduce((sum, d) => sum + d.amount, 0)

  // Cheque sorting
  const sortedCheques = useMemo(() => {
    const list = filteredCheques.slice()
    if (chequeSort === 'due-date') {
      return list.sort((a, b) => (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99'))
    }
    if (chequeSort === 'overdue') {
      return list.sort((a, b) => {
        const isOverA = a.status === 'pending' && Boolean(a.dueDate) && a.dueDate < today
        const isOverB = b.status === 'pending' && Boolean(b.dueDate) && b.dueDate < today
        if (isOverA && !isOverB) return -1
        if (!isOverA && isOverB) return 1
        return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99')
      })
    }
    if (chequeSort === 'amount') {
      return list.sort((a, b) => b.amount - a.amount)
    }
    if (chequeSort === 'manual') {
      return list.sort((a, b) => {
        const idxA = chequeManualOrder.indexOf(a.id)
        const idxB = chequeManualOrder.indexOf(b.id)
        if (idxA === -1 && idxB === -1) return 0
        if (idxA === -1) return 1
        if (idxB === -1) return -1
        return idxA - idxB
      })
    }
    return list
  }, [filteredCheques, chequeSort, chequeManualOrder, today])

  function moveChequeUp(id: string) {
    const currentList = sortedCheques.map((c) => c.id)
    const index = currentList.indexOf(id)
    if (index <= 0) return
    const next = [...currentList]
    const temp = next[index - 1]
    next[index - 1] = next[index]
    next[index] = temp
    setChequeManualOrder(next)
    try {
      localStorage.setItem('hy_cheques_manual_order', JSON.stringify(next))
    } catch {}
  }

  function moveChequeDown(id: string) {
    const currentList = sortedCheques.map((c) => c.id)
    const index = currentList.indexOf(id)
    if (index === -1 || index >= currentList.length - 1) return
    const next = [...currentList]
    const temp = next[index + 1]
    next[index + 1] = next[index]
    next[index] = temp
    setChequeManualOrder(next)
    try {
      localStorage.setItem('hy_cheques_manual_order', JSON.stringify(next))
    } catch {}
  }

  // Debt sorting
  const sortedDebts = useMemo(() => {
    const list = filteredDebts.slice()
    if (debtSort === 'due-date') {
      return list.sort((a, b) => (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99'))
    }
    if (debtSort === 'overdue') {
      return list.sort((a, b) => {
        const isOverA = a.status === 'active' && a.dueDate && a.dueDate < today
        const isOverB = b.status === 'active' && b.dueDate && b.dueDate < today
        if (isOverA && !isOverB) return -1
        if (!isOverA && isOverB) return 1
        return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99')
      })
    }
    if (debtSort === 'amount') {
      return list.sort((a, b) => b.amount - a.amount)
    }
    if (debtSort === 'manual') {
      return list.sort((a, b) => {
        const idxA = debtManualOrder.indexOf(a.id)
        const idxB = debtManualOrder.indexOf(b.id)
        if (idxA === -1 && idxB === -1) return 0
        if (idxA === -1) return 1
        if (idxB === -1) return -1
        return idxA - idxB
      })
    }
    return list
  }, [filteredDebts, debtSort, debtManualOrder, today])

  function moveDebtUp(id: string) {
    const currentList = sortedDebts.map((d) => d.id)
    const index = currentList.indexOf(id)
    if (index <= 0) return
    const next = [...currentList]
    const temp = next[index - 1]
    next[index - 1] = next[index]
    next[index] = temp
    setDebtManualOrder(next)
    try {
      localStorage.setItem('hy_debts_manual_order', JSON.stringify(next))
    } catch {}
  }

  function moveDebtDown(id: string) {
    const currentList = sortedDebts.map((d) => d.id)
    const index = currentList.indexOf(id)
    if (index === -1 || index >= currentList.length - 1) return
    const next = [...currentList]
    const temp = next[index + 1]
    next[index + 1] = next[index]
    next[index] = temp
    setDebtManualOrder(next)
    try {
      localStorage.setItem('hy_debts_manual_order', JSON.stringify(next))
    } catch {}
  }

  // Quick Action Handlers
  async function handleDeleteDebt(id: string) {
    if (confirm('آیا از حذف این مورد بدهی / طلب مطمئن هستید؟')) {
      await deleteDebt(id)
      notifyUser('مورد بدهی / طلب حذف شد')
    }
  }

  async function handleUnsettleDebtQuick(id: string) {
    try {
      await unsettleDebt(id)
      notifyUser('بدهی / طلب به وضعیت پرداخت‌نشده (جاری) بازگردانده شد')
    } catch (err) {
      notifyUser(err instanceof Error ? err.message : 'خطا در بازگردانی وضعیت')
    }
  }

  async function handleDeleteCheque(id: string) {
    if (confirm('آیا از حذف کامل این چک اطمینان دارید؟')) {
      await deleteCheque(id)
      notifyUser('چک حذف شد')
    }
  }

  async function handleResetChequeIssue(cheque: Cheque) {
    const msg = cheque.chequeBookId
      ? 'همه اطلاعات درج‌شده این برگ پاک شود و به چک صادر نشده تبدیل شود؟'
      : 'همه اطلاعات درج‌شده این چک پاک شود و به وضعیت صادر نشده برگردد؟'
    if (!confirm(msg)) return
    await resetChequeIssue(cheque.id)
    setContextCheque(null)
    notifyUser('صدور چک حذف شد و به وضعیت صادر نشده برگشت')
  }

  async function handleSetChequeStatus(cheque: Cheque, status: 'cleared' | 'bounced' | 'cancelled') {
    if (cheque.status === status) {
      const revertTo: ChequeStatus =
        cheque.prevStatus && cheque.prevStatus !== status && cheque.prevStatus !== 'unissued'
          ? cheque.prevStatus
          : 'pending'
      await updateChequeStatus(cheque.id, revertTo)
      setContextCheque(null)
      const revertLabel =
        revertTo === 'pending' ? 'در جریان / سررسید' : CHEQUE_STATUS_META[revertTo].label
      notifyUser(`وضعیت چک به حالت قبلی (${revertLabel}) بازگردانده شد`)
      return
    }
    await updateChequeStatus(cheque.id, status)
    setContextCheque(null)
    notifyUser(`وضعیت چک به «${CHEQUE_STATUS_META[status].label}» تغییر کرد`)
  }

  function renderInlineChequeMenu(item: Cheque) {
    const isUnissued = item.status === 'unissued'
    return (
      <div
        className={`chb-inline-menu${isUnissued ? ' is-compact-single' : ''}`}
        role="menu"
        aria-label={isUnissued ? 'صدور چک' : 'منوی عملیات چک'}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {isUnissued ? (
          <button
            type="button"
            className="chb-inline-btn is-primary"
            onClick={() => {
              setContextCheque(null)
              setEditingCheque(item)
              setChequeSheetOpen(true)
            }}
          >
            <span>📝</span>
            <span>صدور چک</span>
          </button>
        ) : (
          <>
            <div className="chb-inline-status-row">
              {CHEQUE_CONTEXT_STATUS_ACTIONS.map((st) => {
                const meta = CHEQUE_STATUS_META[st]
                const active = item.status === st
                return (
                  <button
                    key={st}
                    type="button"
                    className={`chb-inline-chip${active ? ' is-current' : ''}`}
                    style={{
                      color: meta.color,
                      background: active ? meta.bg : undefined,
                      borderColor: active ? meta.color : meta.border,
                    }}
                    title={active ? 'کلیک مجدد برای برگشت به حالت قبلی' : `تغییر به ${meta.label}`}
                    onClick={() => void handleSetChequeStatus(item, st)}
                  >
                    <span>{meta.icon}</span>
                    <span>{meta.shortLabel}</span>
                  </button>
                )
              })}
            </div>
            <div className="chb-inline-action-row">
              <button
                type="button"
                className="chb-inline-btn"
                onClick={() => {
                  setContextCheque(null)
                  setEditingCheque(item)
                  setChequeSheetOpen(true)
                }}
              >
                <span>✏️</span>
                <span>ویرایش</span>
              </button>
              <button
                type="button"
                className="chb-inline-btn is-reset"
                onClick={() => void handleResetChequeIssue(item)}
              >
                <span>↩️</span>
                <span>حذف صدور</span>
              </button>
              {!item.chequeBookId ? (
                <button
                  type="button"
                  className="chb-inline-btn is-danger"
                  onClick={async () => {
                    const id = item.id
                    setContextCheque(null)
                    await handleDeleteCheque(id)
                  }}
                >
                  <span>🗑</span>
                  <span>حذف</span>
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>
    )
  }

  function renderInlineBookMenu(book: ChequeBook) {
    return (
      <div
        className="chb-inline-menu is-book"
        role="menu"
        aria-label="منوی دسته چک"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="chb-inline-action-row">
          <button
            type="button"
            className="chb-inline-btn is-primary"
            onClick={() => {
              setContextBook(null)
              setEditingBook(book)
              setChequeBookSheetOpen(true)
            }}
          >
            <span>✏️</span>
            <span>ویرایش</span>
          </button>
          <button
            type="button"
            className="chb-inline-btn is-danger"
            onClick={() => void handleDeleteBook(book)}
          >
            <span>🗑</span>
            <span>حذف</span>
          </button>
        </div>
      </div>
    )
  }

  async function handleDeleteBook(book: ChequeBook) {
    const leaves = cheques.filter((c) => c.chequeBookId === book.id)
    const hasIssued = leaves.some((c) => c.status !== 'unissued')
    const msg = hasIssued
      ? 'این دسته چک حذف شود؟ (چک‌های صادرشده در لیست چک‌ها باقی می‌مانند و فقط برگ‌های صادر نشده حذف می‌شوند)'
      : 'آیا از حذف کامل این دسته چک مطمئن هستید؟'
    if (!confirm(msg)) return
    await deleteChequeBook(book.id, 'keep-issued')
    if (selectedBookId === book.id) setSelectedBookId(null)
    setContextBook(null)
    notifyUser('دسته چک حذف شد')
  }

  // Contextual primary CTA based on active tab
  const handlePrimaryCreate = () => {
    if (activeTab === 'plans') {
      onCreate()
    } else if (activeTab === 'debts') {
      setEditingDebt(undefined)
      setDebtSheetOpen(true)
    } else if (chequeSubView === 'books' && !selectedBookId) {
      setEditingBook(undefined)
      setChequeBookSheetOpen(true)
    } else {
      setEditingCheque(undefined)
      setChequeSheetOpen(true)
    }
  }

  const primaryCtaLabel =
    activeTab === 'plans'
      ? '＋ برنامه جدید'
      : activeTab === 'debts'
        ? '＋ بدهی / طلب'
        : chequeSubView === 'books' && !selectedBookId
          ? '＋ دسته‌چک'
          : '＋ ثبت چک'

  // Live proportion bar totals
  const plansWeight = Math.max(0, monthlyPlansTotal)
  const debtsWeight = Math.max(0, totalBorrowedActive + totalLentActive)
  const chequesWeight = Math.max(0, totalPayablePending + totalReceivablePending)
  const totalSummaryWeight = plansWeight + debtsWeight + chequesWeight
  const plansPct = totalSummaryWeight > 0 ? (plansWeight / totalSummaryWeight) * 100 : 0
  const debtsPct = totalSummaryWeight > 0 ? (debtsWeight / totalSummaryWeight) * 100 : 0
  const chequesPct = totalSummaryWeight > 0 ? (chequesWeight / totalSummaryWeight) * 100 : 0

  const payableMoneyParts = splitMoneyText(formatMoney(totalPayablePending))
  const receivableMoneyParts = splitMoneyText(formatMoney(totalReceivablePending))
  const borrowedMoneyParts = splitMoneyText(formatMoney(totalBorrowedActive))
  const lentMoneyParts = splitMoneyText(formatMoney(totalLentActive))

  const pageTitle =
    activeTab === 'plans'
      ? 'اقساط و وام‌ها'
      : activeTab === 'debts'
        ? 'بدهی و طلب'
        : activeTab === 'cheques'
          ? 'چک‌ها و دسته‌چک‌ها'
          : 'تعهدات'

  const monthlyPlansParts = splitMoneyText(formatMoney(monthlyPlansTotal))
  const totalPlansInstallmentsCount = activePlans.reduce((sum, p) => sum + p.totalCount, 0)
  const totalPlansPaidCount = activePlans.reduce(
    (sum, p) => sum + paidCount(items.filter((i) => i.planId === p.id), today),
    0,
  )
  const overallPlansPct =
    totalPlansInstallmentsCount > 0
      ? Math.min(100, Math.round((totalPlansPaidCount / totalPlansInstallmentsCount) * 100))
      : 0
  const pendingChequesCount = activeCheques.filter((c) => c.status === 'pending').length

  return (
    <div
      className={`app-scroll page-installments ins-tone-${activeTab === 'hub' ? 'plans' : activeTab}`}
      onScroll={(e) => onScroll(e.currentTarget.scrollTop > 28)}
    >
      {/* Unified Compact Header */}
      <header className="acc-header ins-header">
        <div className="acc-header-title">
          {activeTab === 'hub' ? (
            <button
              type="button"
              className="icon-btn mobile-only-icon acc-menu-btn"
              onClick={() => window.dispatchEvent(new CustomEvent('hy:open-drawer'))}
              title="منوی ناوبری"
              aria-label="منوی ناوبری"
            >
              ☰
            </button>
          ) : (
            <button
              type="button"
              className="icon-btn ins-back-btn"
              onClick={() => {
                if (activeTab === 'cheques' && selectedBookId) {
                  setSelectedBookId(null)
                  setBookLeafFilter('all')
                  return
                }
                setActiveTab('hub')
              }}
              title="بازگشت به صفحه تعهدات"
              aria-label="بازگشت به صفحه تعهدات"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
            </button>
          )}
          <h1>{pageTitle}</h1>
        </div>

        {activeTab === 'hub' ? (
          <span className="ins-hub-count-badge">
            {toFaDigits(activePlans.length + activeBorrowedCount + activeLentCount + activeCheques.length)} مورد فعال
          </span>
        ) : (
          <button type="button" className="acc-primary-btn ins-primary-btn" onClick={handlePrimaryCreate}>
            {primaryCtaLabel}
          </button>
        )}
      </header>

      {/* Pending incoming commitment shares */}
      {pendingCommitmentShares.length > 0 ? (
        <section className="acc-share-banner" aria-label="دعوتنامه‌های اشتراک">
          <div className="acc-share-banner-head">
            <span className="acc-share-banner-title">دعوتنامه اشتراک قسط، بدهی یا چک</span>
            <span className="acc-share-banner-count">{toFaDigits(pendingCommitmentShares.length)} مورد</span>
          </div>

          <div className="acc-share-list">
            {pendingCommitmentShares.map((share) => {
              const kindBadge =
                share.assetKind === 'installment'
                  ? 'قسط مشترک: '
                  : share.assetKind === 'debt'
                    ? 'بدهی/طلب مشترک: '
                    : 'چک مشترک: '
              return (
                <div key={share.id} className="acc-share-item">
                  <div className="acc-share-item-info">
                    <div className="acc-share-item-name">
                      {kindBadge}
                      {share.assetName}
                    </div>
                    <div className="acc-share-item-owner">
                      از طرف {share.ownerDisplayName || `کاربر ${share.ownerUserId}`}
                    </div>
                  </div>

                  <div className="acc-share-item-actions">
                    <button
                      type="button"
                      className="acc-share-accept"
                      onClick={async () => {
                        await respondIncomingShare(share.id, 'accept')
                        const resolvedOwner = share.ownerDisplayName || `کاربر ${share.ownerUserId}`
                        const details = share.assetDetails ?? {}
                        if (share.assetKind === 'installment') {
                          const targetPlanId = `shared_plan_${share.id}`
                          const rawItems = Array.isArray(details.items) ? details.items : []
                          const mappedItems: InstallmentItem[] = rawItems.map((it, idx) => ({
                            id: `${targetPlanId}_i_${it.index ?? idx + 1}`,
                            planId: targetPlanId,
                            index: Number(it.index ?? idx + 1),
                            dueDate: String(it.dueDate ?? ''),
                            amount: Number(it.amount ?? details.installmentAmount ?? 0),
                            status: it.status === 'paid' || it.status === 'overdue' ? it.status : 'pending',
                            paidAt: typeof it.paidAt === 'string' ? it.paidAt : undefined,
                          }))
                          const statusRaw = details.status
                          const planStatus: InstallmentPlan['status'] =
                            statusRaw === 'completed' || statusRaw === 'archived' ? statusRaw : 'active'
                          await upsertSharedInstallmentPlan({
                            plan: {
                              id: targetPlanId,
                              name: String(details.name || share.assetName || 'برنامه اقساط مشترک'),
                              installmentAmount: Number(details.installmentAmount ?? mappedItems[0]?.amount ?? 0),
                              totalCount: Number(details.totalCount ?? mappedItems.length),
                              startDate: String(details.startDate ?? mappedItems[0]?.dueDate ?? today),
                              categoryId: 'installments',
                              status: planStatus,
                              kind: details.kind === 'loan' ? 'loan' : 'fixed',
                              principal: typeof details.principal === 'number' ? details.principal : undefined,
                              annualRatePercent: typeof details.annualRatePercent === 'number' ? details.annualRatePercent : undefined,
                              createdAt: Date.parse(share.sharedAt) || Date.now(),
                              updatedAt: Date.now(),
                              shareId: share.id,
                              sourceAssetId: share.assetId,
                              isShared: true,
                              ownerDisplayName: resolvedOwner,
                              ownerUserId: share.ownerUserId,
                              recipientUserId: myUserId,
                            },
                            items: mappedItems,
                          })
                          setActiveTab('plans')
                        } else if (share.assetKind === 'debt') {
                          const normalizedInstallments = normalizeDebtInstallments(details.installments)
                          await upsertSharedDebt({
                            id: `shared_debt_${share.id}`,
                            direction: details.direction === 'lent' ? 'lent' : 'borrowed',
                            party: String(details.party || share.assetName || 'طرف حساب'),
                            amount: Number(details.amount ?? 0),
                            dueDate: typeof details.dueDate === 'string' && details.dueDate ? details.dueDate : undefined,
                            note: typeof details.note === 'string' ? details.note : '',
                            status: details.status === 'settled' ? 'settled' : 'active',
                            settledAt: typeof details.settledAt === 'string' ? details.settledAt : undefined,
                            repaidAmount: typeof details.repaidAmount === 'number' ? details.repaidAmount : undefined,
                            repaymentMode:
                              details.repaymentMode === 'installment' || Boolean(normalizedInstallments?.length)
                                ? 'installment'
                                : 'lump-sum',
                            installmentCount:
                              typeof details.installmentCount === 'number'
                                ? details.installmentCount
                                : normalizedInstallments?.length,
                            installmentStartDate:
                              typeof details.installmentStartDate === 'string'
                                ? details.installmentStartDate
                                : undefined,
                            installments: normalizedInstallments,
                            createdAt: Date.parse(share.sharedAt) || Date.now(),
                            updatedAt: Date.now(),
                            shareId: share.id,
                            sourceAssetId: share.assetId,
                            isShared: true,
                            ownerDisplayName: resolvedOwner,
                            ownerUserId: share.ownerUserId,
                            recipientUserId: myUserId,
                          })
                          setActiveTab('debts')
                        } else {
                          const chequeStatus: Cheque['status'] = parseChequeStatus(details.status)
                          await upsertSharedCheque({
                            id: `shared_cheque_${share.id}`,
                            direction: details.direction === 'receivable' ? 'receivable' : 'payable',
                            sayadId: String(details.sayadId ?? ''),
                            bankName: String(details.bankName || 'بانک'),
                            amount: Number(details.amount ?? 0),
                            dueDate: String(details.dueDate ?? today),
                            party: String(details.party || share.assetName || 'طرف حساب'),
                            status: chequeStatus,
                            note: typeof details.note === 'string' ? details.note : '',
                            clearedAt: typeof details.clearedAt === 'string' ? details.clearedAt : undefined,
                            createdAt: Date.parse(share.sharedAt) || Date.now(),
                            updatedAt: Date.now(),
                            shareId: share.id,
                            sourceAssetId: share.assetId,
                            isShared: true,
                            ownerDisplayName: resolvedOwner,
                            ownerUserId: share.ownerUserId,
                            recipientUserId: myUserId,
                          })
                          setActiveTab('cheques')
                        }
                        notifyUser(`«${share.assetName}» به لیست شما افزوده شد ✨`)
                        void loadIncomingShares()
                      }}
                    >
                      تأیید
                    </button>

                    <button
                      type="button"
                      className="acc-share-reject"
                      onClick={async () => {
                        await respondIncomingShare(share.id, 'reject')
                        notifyUser('دعوتنامه رد شد')
                        void loadIncomingShares()
                      }}
                    >
                      رد
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ) : null}

      {/* HUB VIEW: 3 LARGE SUMMARY CARDS */}
      {activeTab === 'hub' ? (
        <section className="ins-hub-wrap" aria-label="خلاصه تعهدات">
          {totalSummaryWeight > 0 ? (
            <div className="acc-ratio-bar ins-ratio-bar ins-hub-ratio" aria-hidden="true">
              {plansPct > 0 ? <span className="seg-plans" style={{ width: `${plansPct}%` }} /> : null}
              {debtsPct > 0 ? <span className="seg-debts" style={{ width: `${debtsPct}%` }} /> : null}
              {chequesPct > 0 ? <span className="seg-cheques" style={{ width: `${chequesPct}%` }} /> : null}
            </div>
          ) : null}

          <div className="ins-hub-grid">
            {/* Large Card 1: Installments & Loans */}
            <button
              type="button"
              className="ins-hub-card tone-plans"
              onClick={() => setActiveTab('plans')}
            >
              <div className="ins-hub-card-head">
                <div className="ins-hub-card-title">
                  <span className="ins-hub-ico" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="3" />
                      <path d="M16 2v4M8 2v4M3 10h18" />
                    </svg>
                  </span>
                  <div>
                    <h2>اقساط و وام‌ها</h2>
                    <span className="ins-hub-sub">
                      {toFaDigits(activePlans.length)} برنامه فعال · {toFaDigits(finished.length)} بایگانی
                    </span>
                  </div>
                </div>
                <span className="ins-hub-enter">
                  <span>مشاهده</span>
                  <span aria-hidden="true">‹</span>
                </span>
              </div>

              <div className="ins-hub-hero-metric">
                <span className="ins-hub-metric-label">مجموع قسط ماهانه</span>
                <div className="ins-hub-metric-value">
                  <strong>{monthlyPlansParts.value}</strong>
                  {monthlyPlansParts.unit ? <small>{monthlyPlansParts.unit}</small> : null}
                </div>
              </div>

              <div className="ins-hub-progress-wrap">
                <div className="ins-progress ins-hub-progress">
                  <span style={{ width: `${overallPlansPct}%` }} />
                </div>
                <div className="ins-hub-progress-meta">
                  <span>پیشرفت تسویه: {toFaDigits(overallPlansPct)}٪</span>
                  <span>{toFaDigits(totalPlansPaidCount)} از {toFaDigits(totalPlansInstallmentsCount)} قسط</span>
                </div>
              </div>

              <div className="ins-hub-chips is-plans">
                <span className="ins-hub-chip is-teal">ثابت: {toFaDigits(fixedPlansCount)}</span>
                <span className="ins-hub-chip is-blue">وام: {toFaDigits(loanPlansCount)}</span>
                <span className={`ins-hub-chip${totalOverduePlansCount > 0 ? ' is-rose' : ' is-muted'}`}>
                  {totalOverduePlansCount > 0 ? `⚠️ ${toFaDigits(totalOverduePlansCount)} معوق` : '✓ بدون معوق'}
                </span>
              </div>
            </button>

            {/* Large Card 2: Debts & Credits */}
            <button
              type="button"
              className="ins-hub-card tone-debts"
              onClick={() => setActiveTab('debts')}
            >
              <div className="ins-hub-card-head">
                <div className="ins-hub-card-title">
                  <span className="ins-hub-ico" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m17 11-5-5-5 5" />
                      <path d="m7 13 5 5 5-5" />
                    </svg>
                  </span>
                  <div>
                    <h2>بدهی و طلب</h2>
                    <span className="ins-hub-sub">
                      {toFaDigits(activeBorrowedCount + activeLentCount)} مورد جاری · {toFaDigits(settledDebtsCount)} تسویه
                    </span>
                  </div>
                </div>
                <span className="ins-hub-enter">
                  <span>مشاهده</span>
                  <span aria-hidden="true">‹</span>
                </span>
              </div>

              <div className="ins-hub-dual">
                <div className="ins-hub-dual-col is-rose">
                  <span className="ins-hub-metric-label">بدهی فعال</span>
                  <div className="ins-hub-dual-val">
                    <strong>{borrowedMoneyParts.value}</strong>
                    {borrowedMoneyParts.unit ? <small>{borrowedMoneyParts.unit}</small> : null}
                  </div>
                  <span className="ins-hub-dual-count">{toFaDigits(activeBorrowedCount)} مورد</span>
                </div>

                <div className="ins-hub-dual-col is-emerald">
                  <span className="ins-hub-metric-label">طلب فعال</span>
                  <div className="ins-hub-dual-val">
                    <strong>{lentMoneyParts.value}</strong>
                    {lentMoneyParts.unit ? <small>{lentMoneyParts.unit}</small> : null}
                  </div>
                  <span className="ins-hub-dual-count">{toFaDigits(activeLentCount)} مورد</span>
                </div>
              </div>
            </button>

            {/* Large Card 3: Cheques & Chequebooks */}
            <button
              type="button"
              className="ins-hub-card tone-cheques"
              onClick={() => setActiveTab('cheques')}
            >
              <div className="ins-hub-card-head">
                <div className="ins-hub-card-title">
                  <span className="ins-hub-ico" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
                      <path d="M8 10h8M8 14h5" />
                    </svg>
                  </span>
                  <div>
                    <h2>چک‌ها و دسته‌چک‌ها</h2>
                    <span className="ins-hub-sub">
                      {toFaDigits(activeCheques.length)} چک جاری · {toFaDigits(chequeBooks.length)} دسته‌چک
                    </span>
                  </div>
                </div>
                <span className="ins-hub-enter">
                  <span>مشاهده</span>
                  <span aria-hidden="true">‹</span>
                </span>
              </div>

              <div className="ins-hub-dual">
                <div className="ins-hub-dual-col is-rose">
                  <span className="ins-hub-metric-label">پرداختی در جریان</span>
                  <div className="ins-hub-dual-val">
                    <strong>{payableMoneyParts.value}</strong>
                    {payableMoneyParts.unit ? <small>{payableMoneyParts.unit}</small> : null}
                  </div>
                  <span className="ins-hub-dual-count">
                    {toFaDigits(activeCheques.filter((c) => c.direction === 'payable' && c.status === 'pending').length)} فقره
                  </span>
                </div>

                <div className="ins-hub-dual-col is-emerald">
                  <span className="ins-hub-metric-label">دریافتی در جریان</span>
                  <div className="ins-hub-dual-val">
                    <strong>{receivableMoneyParts.value}</strong>
                    {receivableMoneyParts.unit ? <small>{receivableMoneyParts.unit}</small> : null}
                  </div>
                  <span className="ins-hub-dual-count">
                    {toFaDigits(activeCheques.filter((c) => c.direction === 'receivable' && c.status === 'pending').length)} فقره
                  </span>
                </div>
              </div>

              <div className="chb-book-chips ins-hub-chq-chips">
                <span className="chb-mini-stat is-cleared">✅ {toFaDigits(clearedCheques.length)} پاس</span>
                <span className="chb-mini-stat is-pending">⏳ {toFaDigits(pendingChequesCount)} در جریان</span>
                <span className="chb-mini-stat is-guarantee">🛡️ {toFaDigits(guaranteeCheques.length)} ضمانت</span>
                <span className="chb-mini-stat is-bounced">⚠️ {toFaDigits(bouncedCheques.length)} برگشتی</span>
                <span className="chb-mini-stat is-cancelled">🚫 {toFaDigits(cancelledCheques.length)} ابطال</span>
                <span className="chb-mini-stat is-unissued">📒 {toFaDigits(chequeBooks.length)} دسته</span>
              </div>
            </button>
          </div>
        </section>
      ) : activeTab === 'plans' ? (
        <section aria-label="برنامه‌های اقساط و وام">
          {!empty && activePlans.length > 0 ? (
            <div className="acc-toolbar ins-toolbar">
              <div className="acc-subtabs" role="tablist" aria-label="فیلتر برنامه‌ها">
                <button
                  type="button"
                  role="tab"
                  aria-selected={planFilter === 'all'}
                  className={`acc-subtab${planFilter === 'all' ? ' active' : ''}`}
                  onClick={() => setPlanFilter('all')}
                >
                  همه ({toFaDigits(activePlans.length)})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={planFilter === 'fixed'}
                  className={`acc-subtab${planFilter === 'fixed' ? ' active' : ''}`}
                  onClick={() => setPlanFilter('fixed')}
                >
                  ثابت ({toFaDigits(fixedPlansCount)})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={planFilter === 'loans'}
                  className={`acc-subtab${planFilter === 'loans' ? ' active' : ''}`}
                  onClick={() => setPlanFilter('loans')}
                >
                  وام ({toFaDigits(loanPlansCount)})
                </button>
              </div>

              <label className="acc-sort-control">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 6h18" />
                  <path d="M7 12h10" />
                  <path d="M10 18h4" />
                </svg>
                <select
                  className="acc-sort-select"
                  value={planSort}
                  onChange={(e) => setPlanSort(e.target.value as 'due-date' | 'overdue' | 'amount' | 'manual')}
                  aria-label="مرتب‌سازی اقساط"
                >
                  <option value="due-date">نزدیک‌ترین سررسید</option>
                  <option value="overdue">بیشترین معوق</option>
                  <option value="amount">مبلغ قسط</option>
                  <option value="manual">جابه‌جایی دستی</option>
                </select>
              </label>
            </div>
          ) : null}

          {empty ? (
            <div className="empty-state acc-empty">
              <div className="acc-empty-icon" aria-hidden="true">📅</div>
              <h3>برنامه قسطی ثبت نشده است</h3>
              <p>وام، خرید اقساطی یا اجاره را ثبت کنید تا سررسیدها در مرکز اعلان یادآوری شوند.</p>
              <button className="cta-confirm acc-empty-cta" type="button" onClick={onCreate}>
                ＋ ساخت برنامه اقساط
              </button>
            </div>
          ) : activePlans.length === 0 ? (
            <div className="empty-state acc-empty">
              <div className="acc-empty-icon" aria-hidden="true">📦</div>
              <h3>برنامه فعالی نیست</h3>
              <p>اقساط پایان‌یافته به بایگانی منتقل شده‌اند.</p>
              <button className="cta-confirm acc-empty-cta" type="button" onClick={onCreate}>
                ＋ ساخت برنامه جدید
              </button>
            </div>
          ) : filteredActivePlans.length === 0 ? (
            <div className="empty-state acc-empty">
              <p className="sheet-sub">برنامه‌ای در این دسته یافت نشد.</p>
            </div>
          ) : (
            <div className="ins-list">
              {filteredActivePlans.map((plan, idx, arr) => {
                const planItems = items.filter((i) => i.planId === plan.id)
                return (
                  <div key={plan.id} className="ins-reorder-row">
                    {planSort === 'manual' ? (
                      <div className="ins-move-col">
                        <button
                          type="button"
                          className="ins-move-btn"
                          onClick={(e) => {
                            e.stopPropagation()
                            movePlanUp(plan.id)
                          }}
                          disabled={idx === 0}
                          title="انتقال به بالا"
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          className="ins-move-btn"
                          onClick={(e) => {
                            e.stopPropagation()
                            movePlanDown(plan.id)
                          }}
                          disabled={idx === arr.length - 1}
                          title="انتقال به پایین"
                        >
                          ▼
                        </button>
                      </div>
                    ) : null}

                    <div className="ins-row-main">
                      <PlanCard
                        plan={plan}
                        items={planItems}
                        today={today}
                        onClick={() => navigate(`/installments/${plan.id}`)}
                        onInspectShare={(p, pItems) =>
                          setSelectedSharedAsset({ kind: 'installment', plan: p, planItems: pItems })
                        }
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Compact slim Archive link row */}
          <button
            className="ins-archive-row"
            type="button"
            onClick={() => navigate('/installments/archive')}
          >
            <span className="ins-archive-ico" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="4" width="20" height="5" rx="2" />
                <path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9" />
                <path d="M10 13h4" />
              </svg>
            </span>
            <span className="ins-archive-title">بایگانی اقساط</span>
            <span className="ins-archive-count">{toFaDigits(finished.length)} برنامه</span>
            <span className="ins-archive-chev" aria-hidden="true">‹</span>
          </button>
        </section>
      ) : activeTab === 'debts' ? (
        /* TAB 2: DEBTS AND LENT VIEW */
        <section aria-label="بدهی و طلب">
          {/* Crisp 2-Column KPI Pair */}
          <div className="ins-kpi-pair">
            <div className="ins-kpi-card is-rose">
              <div className="ins-kpi-head">
                <span className="ins-kpi-ico" aria-hidden="true">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 5v14" />
                    <path d="m19 12-7 7-7-7" />
                  </svg>
                </span>
                <span>بدهی فعال</span>
              </div>
              <div className="ins-kpi-value">
                <strong>{borrowedMoneyParts.value}</strong>
                {borrowedMoneyParts.unit ? <small>{borrowedMoneyParts.unit}</small> : null}
              </div>
              <span className="ins-kpi-sub">{toFaDigits(activeBorrowedCount)} مورد</span>
            </div>

            <div className="ins-kpi-card is-emerald">
              <div className="ins-kpi-head">
                <span className="ins-kpi-ico" aria-hidden="true">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 19V5" />
                    <path d="m5 12 7-7 7 7" />
                  </svg>
                </span>
                <span>طلب فعال</span>
              </div>
              <div className="ins-kpi-value">
                <strong>{lentMoneyParts.value}</strong>
                {lentMoneyParts.unit ? <small>{lentMoneyParts.unit}</small> : null}
              </div>
              <span className="ins-kpi-sub">{toFaDigits(activeLentCount)} مورد</span>
            </div>
          </div>

          {/* Toolbar: Filter Pills + Sort Dropdown */}
          <div className="ins-toolbar-stack">
            <div className="ins-pill-strip" role="tablist" aria-label="فیلتر بدهی و طلب">
              <button
                className={`ins-pill${debtFilter === 'all' ? ' active' : ''}`}
                type="button"
                onClick={() => setDebtFilter('all')}
              >
                فعال‌ها ({toFaDigits(activeBorrowedCount + activeLentCount)})
              </button>
              <button
                className={`ins-pill is-rose${debtFilter === 'borrowed' ? ' active' : ''}`}
                type="button"
                onClick={() => setDebtFilter('borrowed')}
              >
                بدهی من ({toFaDigits(activeBorrowedCount)})
              </button>
              <button
                className={`ins-pill is-emerald${debtFilter === 'lent' ? ' active' : ''}`}
                type="button"
                onClick={() => setDebtFilter('lent')}
              >
                طلب من ({toFaDigits(activeLentCount)})
              </button>
              <button
                className={`ins-pill${debtFilter === 'settled' ? ' active' : ''}`}
                type="button"
                onClick={() => setDebtFilter('settled')}
              >
                تسویه‌شده ({toFaDigits(settledDebtsCount)})
              </button>
            </div>

            {debts.length > 0 ? (
              <div className="ins-sort-row">
                <label className="acc-sort-control">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 6h18" />
                    <path d="M7 12h10" />
                    <path d="M10 18h4" />
                  </svg>
                  <select
                    className="acc-sort-select"
                    value={debtSort}
                    onChange={(e) => setDebtSort(e.target.value as 'due-date' | 'overdue' | 'amount' | 'manual')}
                    aria-label="مرتب‌سازی بدهی و طلب"
                  >
                    <option value="due-date">نزدیک‌ترین سررسید</option>
                    <option value="overdue">بیشترین معوق</option>
                    <option value="amount">مبلغ کل</option>
                    <option value="manual">جابه‌جایی دستی</option>
                  </select>
                </label>
              </div>
            ) : null}
          </div>

          {debts.length === 0 ? (
            <div className="empty-state acc-empty">
              <div className="acc-empty-icon" aria-hidden="true">🤝</div>
              <h3>بدهی یا طلبی ثبت نشده است</h3>
              <p>قرض‌های یکجا یا اقساطی خود را ثبت کنید تا سررسید و وضعیت بازپرداخت مشخص باشد.</p>
              <button
                className="cta-confirm acc-empty-cta"
                type="button"
                onClick={() => {
                  setEditingDebt(undefined)
                  setDebtSheetOpen(true)
                }}
              >
                ＋ ثبت اولین بدهی / طلب
              </button>
            </div>
          ) : sortedDebts.length === 0 ? (
            <div className="empty-state acc-empty">
              <p className="sheet-sub">موردی در این دسته یافت نشد.</p>
            </div>
          ) : (
            <div className="ins-list">
              {sortedDebts.map((d, idx, arr) => {
                const nextDue = debtNextDueDate(d)
                const isOverdue = d.status === 'active' && Boolean(nextDue && nextDue < today)
                const isDueToday = d.status === 'active' && Boolean(nextDue && nextDue === today)
                const isShared = isIncomingSharedAsset(d, myUserId)
                const isInstallmentDebt = isDebtInstallmentMode(d) && Boolean(d.installments?.length)
                const paidInst = isInstallmentDebt ? debtPaidCount(d) : 0
                const totalInst = isInstallmentDebt ? d.installments!.length : 0
                const remainingInst = isInstallmentDebt ? debtRemainingAmount(d) : d.amount
                const progressPct = d.amount > 0 ? Math.min(100, Math.round((debtRepaidTotal(d) / d.amount) * 100)) : 0
                const isExpanded = expandedDebtIds.has(d.id)
                const amountParts = splitMoneyText(formatMoney(isInstallmentDebt && d.status === 'active' ? remainingInst : d.amount))
                const accentTone = d.status === 'settled' ? 'is-settled' : d.direction === 'borrowed' ? 'is-rose' : 'is-emerald'

                return (
                  <div key={d.id} className="ins-reorder-row">
                    {debtSort === 'manual' ? (
                      <div className="ins-move-col">
                        <button
                          type="button"
                          className="ins-move-btn"
                          onClick={(e) => {
                            e.stopPropagation()
                            moveDebtUp(d.id)
                          }}
                          disabled={idx === 0}
                          title="انتقال به بالا"
                        >
                          ▲
                        </button>
                        <button
                          type="button"
                          className="ins-move-btn"
                          onClick={(e) => {
                            e.stopPropagation()
                            moveDebtDown(d.id)
                          }}
                          disabled={idx === arr.length - 1}
                          title="انتقال به پایین"
                        >
                          ▼
                        </button>
                      </div>
                    ) : null}

                    <div className="ins-row-main">
                      <SwipeRow
                        onEdit={
                          isShared
                            ? undefined
                            : () => {
                                setEditingDebt(d)
                                setDebtSheetOpen(true)
                              }
                        }
                        onDelete={isShared ? undefined : () => void handleDeleteDebt(d.id)}
                      >
                        <div
                          className={`ins-item-card ins-debt-card ${accentTone}${isDueToday ? ' is-due-today' : ''}`}
                          onClick={() => {
                            if (isShared) {
                              setSelectedSharedAsset({ kind: 'debt', debt: d })
                            } else {
                              setEditingDebt(d)
                              setDebtSheetOpen(true)
                            }
                          }}
                        >
                          <div className="ins-item-head">
                            <div className="ins-item-title-group">
                              <span className={`ins-dir-ico ${accentTone}`} aria-hidden="true">
                                {d.status === 'settled' ? (
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M20 6 9 17l-5-5" />
                                  </svg>
                                ) : d.direction === 'borrowed' ? (
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M12 5v14" />
                                    <path d="m19 12-7 7-7-7" />
                                  </svg>
                                ) : (
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M12 19V5" />
                                    <path d="m5 12 7-7 7 7" />
                                  </svg>
                                )}
                              </span>
                              <div className="ins-item-title-text">
                                <div className="ins-item-name-line">
                                  <span className="ins-item-name">{d.party}</span>
                                  <span className="ins-item-tag">
                                    {d.direction === 'borrowed' ? 'بدهی من' : 'طلب من'}
                                  </span>
                                  {d.autoSyncedFromPocket ? (
                                    <span className="pk-debt-sync-note">· متصل به جیب</span>
                                  ) : null}
                                  {isShared ? (
                                    <span className="ins-shared-tag">
                                      مشترک · {d.ownerDisplayName || 'کاربر'}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>

                            <span className={`ins-status-pill ${d.status === 'settled' ? 'is-ok' : isOverdue ? 'is-overdue' : isDueToday ? 'is-today' : 'is-neutral'}`}>
                              {d.status === 'settled' ? 'تسویه' : isOverdue ? 'معوق' : isDueToday ? 'امروز' : 'جاری'}
                            </span>
                          </div>

                          <div className="ins-item-mid">
                            <div className="ins-item-meta">
                              {d.status === 'settled'
                                ? `تسویه: ${d.settledAt ? formatPersianDateFull(d.settledAt) : 'نامشخص'}`
                                : isInstallmentDebt
                                  ? `${toFaDigits(paidInst)} از ${toFaDigits(totalInst)} قسط${nextDue ? (isDueToday ? ' · سررسید امروز' : ` · بعدی: ${formatPersianDateFull(nextDue)}`) : ''}`
                                  : d.dueDate
                                    ? isDueToday
                                      ? `سررسید امروز · ${formatPersianDateFull(d.dueDate)}`
                                      : `موعد: ${formatPersianDateFull(d.dueDate)}`
                                    : 'بدون موعد مشخص'}
                            </div>

                            <div className={`ins-item-amount ${d.status === 'settled' ? '' : d.direction === 'borrowed' ? 'is-rose' : 'is-emerald'}`}>
                              <strong>{amountParts.value}</strong>
                              {amountParts.unit ? <small>{amountParts.unit}</small> : null}
                            </div>
                          </div>

                          {isInstallmentDebt ? (
                            <div className="ins-progress">
                              <span
                                className={d.direction === 'borrowed' ? 'is-rose' : 'is-emerald'}
                                style={{ width: `${progressPct}%` }}
                              />
                            </div>
                          ) : null}

                          {d.note ? <div className="ins-item-note">{d.note}</div> : null}

                          {isInstallmentDebt && isExpanded && d.installments ? (
                            <div className="ins-subinst-list" onClick={(e) => e.stopPropagation()}>
                              {d.installments.map((item) => {
                                const paid = item.status === 'paid'
                                const itemOverdue = !paid && item.dueDate < today
                                const itemDueToday = !paid && item.dueDate === today
                                return (
                                  <div
                                    key={item.id}
                                    className={`ins-subinst-row${paid ? ' is-paid' : itemOverdue ? ' is-overdue' : itemDueToday ? ' is-today' : ''}`}
                                  >
                                    <div className="ins-subinst-info">
                                      <strong>قسط {toFaDigits(item.index)}</strong>
                                      <span>{formatPersianDateFull(item.dueDate)} · {formatMoney(item.amount)}</span>
                                    </div>
                                    {!isShared ? (
                                      <button
                                        type="button"
                                        className={`ins-subinst-btn${paid ? ' is-paid' : ''}`}
                                        onClick={() => {
                                          void toggleDebtInstallment(d.id, item.id, !paid)
                                            .then((updated) => {
                                              if (updated?.status === 'settled') {
                                                notifyUser('تمام اقساط پرداخت شد و بدهی / طلب تسویه گردید')
                                              }
                                            })
                                            .catch((err) => {
                                              notifyUser(err instanceof Error ? err.message : 'خطا در به‌روزرسانی قسط')
                                            })
                                        }}
                                      >
                                        {paid ? '✓ پرداخت شد' : 'پرداخت'}
                                      </button>
                                    ) : (
                                      <span className={`ins-subinst-state${paid ? ' is-paid' : ''}`}>
                                        {paid ? '✓ پرداخت شده' : 'در انتظار'}
                                      </span>
                                    )}
                                  </div>
                                )
                              })}
                            </div>
                          ) : null}

                          <div className="ins-item-foot">
                            <div className="ins-foot-group">
                              {isInstallmentDebt ? (
                                <button
                                  type="button"
                                  className="ins-ghost-btn is-neutral"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setExpandedDebtIds((prev) => {
                                      const next = new Set(prev)
                                      if (next.has(d.id)) next.delete(d.id)
                                      else next.add(d.id)
                                      return next
                                    })
                                  }}
                                >
                                  {isExpanded ? 'بستن اقساط' : `اقساط (${toFaDigits(paidInst)}/${toFaDigits(totalInst)})`}
                                </button>
                              ) : null}

                              {isShared ? (
                                <button
                                  type="button"
                                  className="ins-ghost-btn"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setSelectedSharedAsset({ kind: 'debt', debt: d })
                                  }}
                                >
                                  <InfoIcon />
                                  <span>جزئیات اشتراک</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="ins-ghost-btn"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    window.dispatchEvent(
                                      new CustomEvent('hy-open-share', {
                                        detail: {
                                          kind: 'debt',
                                          item: {
                                            id: d.id,
                                            name: `${d.direction === 'borrowed' ? 'بدهی به' : 'طلب از'} ${d.party}`,
                                            party: d.party,
                                            direction: d.direction,
                                            amount: d.amount,
                                            dueDate: d.dueDate,
                                            status: d.status,
                                            note: d.note,
                                            settledAt: d.settledAt,
                                            repaidAmount: d.repaidAmount,
                                            repaymentMode: d.repaymentMode,
                                            installmentCount: d.installmentCount,
                                            installmentStartDate: d.installmentStartDate,
                                            installments: d.installments,
                                            details: serializeDebtShareDetails(d),
                                          },
                                        },
                                      }),
                                    )
                                  }}
                                >
                                  <ShareIcon />
                                  <span>اشتراک</span>
                                </button>
                              )}
                            </div>

                            {d.status === 'settled' && !isShared ? (
                              <button
                                type="button"
                                className="ins-ghost-btn is-blue"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void handleUnsettleDebtQuick(d.id)
                                }}
                              >
                                بازگردانی به جاری
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </SwipeRow>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      ) : (
        /* TAB 3: CHEQUES & CHEQUEBOOKS VIEW */
        <section className="chb-tab-wrap" aria-label="چک‌ها و دسته‌چک‌ها">
          {/* Clean mode switcher + secondary quick button */}
          <div className="ins-cheque-bar">
            <div className="acc-subtabs" role="tablist" aria-label="بخش چک‌ها">
              <button
                type="button"
                role="tab"
                aria-selected={chequeSubView === 'cheques'}
                className={`acc-subtab${chequeSubView === 'cheques' ? ' active' : ''}`}
                onClick={() => {
                  setChequeSubView('cheques')
                  setSelectedBookId(null)
                }}
              >
                چک‌ها ({toFaDigits(activeCheques.length)})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chequeSubView === 'books'}
                className={`acc-subtab${chequeSubView === 'books' ? ' active' : ''}`}
                onClick={() => setChequeSubView('books')}
              >
                دسته‌چک‌ها ({toFaDigits(chequeBooks.length)})
              </button>
            </div>

            <button
              type="button"
              className="ins-secondary-btn"
              onClick={() => {
                if (chequeSubView === 'books' && !selectedBookId) {
                  setEditingCheque(undefined)
                  setChequeSheetOpen(true)
                } else {
                  setEditingBook(undefined)
                  setChequeBookSheetOpen(true)
                }
              }}
            >
              {chequeSubView === 'books' && !selectedBookId ? '＋ ثبت چک' : '＋ دسته‌چک'}
            </button>
          </div>

          {chequeSubView === 'books' ? (
            selectedBook ? (
              /* ── CHEQUEBOOK DETAIL VIEW (AT-A-GLANCE LEAF LIST) ── */
              (() => {
                const accent = getChequeBookAccent(selectedBook.bankName)
                const stats = getChequeBookStats(selectedBookLeaves)
                const firstSerial = selectedBookLeaves[0]?.serialNumber ?? selectedBook.startSerial
                const lastSerial = selectedBookLeaves[selectedBookLeaves.length - 1]?.serialNumber ?? selectedBook.startSerial
                return (
                  <div className="chb-detail-wrap">
                    <div className="chb-detail-nav">
                      <button
                        type="button"
                        className="chb-back-btn"
                        onClick={() => {
                          setSelectedBookId(null)
                          setBookLeafFilter('all')
                        }}
                      >
                        ← بازگشت به دسته‌چک‌ها
                      </button>
                      <div className="chb-detail-nav-actions">
                        <button
                          type="button"
                          className="chb-edit-book-btn"
                          onClick={() => {
                            setEditingBook(selectedBook)
                            setChequeBookSheetOpen(true)
                          }}
                        >
                          ویرایش
                        </button>
                        <button
                          type="button"
                          className="chb-del-book-btn"
                          onClick={() => void handleDeleteBook(selectedBook)}
                        >
                          حذف
                        </button>
                      </div>
                    </div>

                    {/* Vibrant Chequebook Hero */}
                    <div className="chb-hero-card" style={{ background: accent.gradient }}>
                      <div className="chb-hero-top">
                        <div>
                          <div className="chb-hero-title">{selectedBook.title}</div>
                          <div className="chb-hero-sub">
                            {selectedBook.bankName} · سریال{' '}
                            <span dir="ltr">{firstSerial} — {lastSerial}</span>
                          </div>
                        </div>
                        <span className="chb-hero-count">{toFaDigits(stats.total)} برگ</span>
                      </div>

                      <div className="chb-progress-track is-on-dark" aria-label="وضعیت برگ‌های دسته چک">
                        {stats.cleared > 0 && <span style={{ flex: stats.cleared, background: '#34d399' }} />}
                        {stats.guarantee > 0 && <span style={{ flex: stats.guarantee, background: '#fbbf24' }} />}
                        {stats.pending > 0 && <span style={{ flex: stats.pending, background: '#38bdf8' }} />}
                        {stats.bounced > 0 && <span style={{ flex: stats.bounced, background: '#fb7185' }} />}
                        {stats.cancelled > 0 && <span style={{ flex: stats.cancelled, background: 'rgba(203, 213, 225, 0.72)' }} />}
                        {stats.unissued > 0 && <span style={{ flex: stats.unissued, background: 'rgba(255,255,255,0.34)' }} />}
                      </div>

                      <div className="chb-hero-stats">
                        <span>✅ پاس‌شده: {toFaDigits(stats.cleared)}</span>
                        <span>🛡️ ضمانت: {toFaDigits(stats.guarantee)}</span>
                        <span>⏳ در جریان: {toFaDigits(stats.pending)}</span>
                        <span>⚠️ برگشتی: {toFaDigits(stats.bounced)}</span>
                        <span>🚫 ابطال: {toFaDigits(stats.cancelled)}</span>
                        <span>📄 صادر نشده: {toFaDigits(stats.unissued)}</span>
                      </div>
                    </div>

                    {/* Leaf Status Filter Pills */}
                    <div className="ins-pill-strip">
                      <button
                        type="button"
                        className={`ins-pill${bookLeafFilter === 'all' ? ' active' : ''}`}
                        onClick={() => setBookLeafFilter('all')}
                      >
                        همه ({toFaDigits(stats.total)})
                      </button>
                      {(
                        ['cleared', 'guarantee', 'pending', 'bounced', 'cancelled', 'unissued'] as ChequeStatus[]
                      ).map((st) => {
                        const meta = CHEQUE_STATUS_META[st]
                        const count = stats[st]
                        const active = bookLeafFilter === st
                        return (
                          <button
                            key={st}
                            type="button"
                            className={`ins-pill${active ? ' active' : ''}`}
                            style={
                              active
                                ? { background: meta.bg, color: meta.color, borderColor: meta.border }
                                : undefined
                            }
                            onClick={() => setBookLeafFilter(st)}
                          >
                            <span
                              className="chb-status-dot"
                              style={{ background: meta.color }}
                              aria-hidden="true"
                            />
                            {meta.shortLabel} ({toFaDigits(count)})
                          </button>
                        )
                      })}
                    </div>

                    <div className="ins-hint-line">
                      برای صدور، ویرایش یا تغییر وضعیت هر برگ، روی آن کلیک کنید و نگه دارید.
                    </div>

                    {filteredBookLeaves.length === 0 ? (
                      <div className="empty-state acc-empty">
                        <p className="sheet-sub">برگ چکی با این وضعیت در این دسته چک وجود ندارد.</p>
                      </div>
                    ) : (
                      <div className="chb-leaf-list">
                        {filteredBookLeaves.map((leaf, i) => {
                          const display = getEffectiveChequeDisplay(leaf, today)
                          const leafNum = leaf.leafIndex ?? i + 1
                          const isUnissued = leaf.status === 'unissued'
                          const isGuarantee = leaf.status === 'guarantee'
                          const isMenuOpen = contextCheque?.id === leaf.id
                          const primaryDesc = leaf.party?.trim()
                            ? leaf.party.trim()
                            : isUnissued
                              ? 'برگ سفید'
                              : isGuarantee
                                ? 'چک ضمانت'
                                : 'بدون نام طرف حساب'
                          const shortDesc = leaf.note?.trim() || display.defaultNote

                          return (
                            <div
                              key={leaf.id}
                              className={`chb-item-anchor${isMenuOpen ? ' is-open' : ''}`}
                            >
                              <div
                                className={`chb-leaf-row is-${display.variant}${isMenuOpen ? ' is-menu-open' : ''}`}
                                style={{
                                  background: isUnissued ? undefined : display.cardBg,
                                  borderColor: display.border,
                                  borderRightColor: display.color,
                                }}
                                {...makeLongPressHandlers(() => setContextCheque(leaf))}
                              >
                                <div className="chb-leaf-main">
                                  <div className="chb-leaf-head">
                                    <span className="chb-leaf-index">برگ {toFaDigits(leafNum)}</span>
                                    <span className="chb-leaf-serial" dir="ltr">
                                      {leaf.serialNumber || '—'}
                                    </span>
                                    <span
                                      className="chb-leaf-badge"
                                      style={{
                                        color: display.color,
                                        background: display.bg,
                                        borderColor: display.border,
                                      }}
                                    >
                                      {display.icon} {display.label}
                                    </span>
                                  </div>
                                  <div className="chb-leaf-desc">
                                    <strong className={isUnissued ? 'is-muted' : ''}>{primaryDesc}</strong>
                                    <span className="chb-leaf-note"> · {shortDesc}</span>
                                  </div>
                                </div>

                                <div className="chb-leaf-side">
                                  {leaf.amount > 0 ? (
                                    <div
                                      className={`chb-leaf-amount ${
                                        leaf.direction === 'receivable' ? 'up' : 'down'
                                      }`}
                                    >
                                      {formatMoney(leaf.amount)}
                                    </div>
                                  ) : (
                                    <div className="chb-leaf-amount is-muted">
                                      {isUnissued ? 'صادر نشده' : 'بدون مبلغ'}
                                    </div>
                                  )}
                                  <div className="chb-leaf-date">
                                    {leaf.status === 'cleared' && leaf.clearedAt
                                      ? formatPersianDateFull(leaf.clearedAt)
                                      : leaf.dueDate
                                        ? formatPersianDateFull(leaf.dueDate)
                                        : isGuarantee
                                          ? 'بدون سررسید'
                                          : '—'}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  className="chb-more-btn"
                                  aria-label="منوی برگ چک"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setContextCheque((prev) => (prev?.id === leaf.id ? null : leaf))
                                  }}
                                  onPointerDown={(e) => e.stopPropagation()}
                                >
                                  ⋯
                                </button>
                              </div>
                              {isMenuOpen ? renderInlineChequeMenu(leaf) : null}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })()
            ) : chequeBooks.length === 0 ? (
              <div className="empty-state acc-empty">
                <div className="acc-empty-icon" aria-hidden="true">📒</div>
                <h3>هنوز دسته‌چکی نساخته‌اید</h3>
                <p>شماره سریال شروع و تعداد برگ را وارد کنید تا همه برگ‌ها به‌ترتیب ساخته شوند.</p>
                <button
                  className="cta-confirm acc-empty-cta"
                  type="button"
                  onClick={() => setChequeBookSheetOpen(true)}
                >
                  ＋ ساخت اولین دسته‌چک
                </button>
              </div>
            ) : (
              <>
                <div className="ins-hint-line">
                  برای ویرایش یا حذف دسته‌چک، روی آن کلیک کنید و نگه دارید.
                </div>
                <div className="chb-books-grid">
                  {chequeBooks.map((book) => {
                    const leaves = sortChequeBookLeaves(cheques.filter((c) => c.chequeBookId === book.id))
                    const stats = getChequeBookStats(leaves)
                    const accent = getChequeBookAccent(book.bankName)
                    const firstSerial = leaves[0]?.serialNumber ?? book.startSerial
                    const lastSerial = leaves[leaves.length - 1]?.serialNumber ?? book.startSerial
                    const isBookMenuOpen = contextBook?.id === book.id

                    return (
                      <div
                        key={book.id}
                        className={`chb-item-anchor${isBookMenuOpen ? ' is-open' : ''}`}
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          className={`chb-book-card${isBookMenuOpen ? ' is-menu-open' : ''}`}
                          {...makeLongPressHandlers(() => setContextBook(book))}
                          onClick={() => {
                            if (consumeSuppressedClick()) return
                            if (isBookMenuOpen) {
                              setContextBook(null)
                              return
                            }
                            setSelectedBookId(book.id)
                            setBookLeafFilter('all')
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              setSelectedBookId(book.id)
                              setBookLeafFilter('all')
                            }
                          }}
                        >
                          <div className="chb-book-strip" style={{ background: accent.gradient }}>
                            <div className="chb-book-strip-top">
                              <span className="chb-book-title">{book.title}</span>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <span className="chb-book-leaf-count">{toFaDigits(stats.total)} برگ</span>
                                <button
                                  type="button"
                                  className="chb-more-btn is-on-dark"
                                  aria-label="گزینه‌های دسته چک"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setContextBook((prev) => (prev?.id === book.id ? null : book))
                                  }}
                                  onPointerDown={(e) => e.stopPropagation()}
                                >
                                  ⋯
                                </button>
                              </div>
                            </div>
                            <div className="chb-book-range" dir="ltr">
                              {firstSerial} — {lastSerial}
                            </div>
                          </div>

                          <div className="chb-book-body">
                            <div className="chb-progress-track">
                              {stats.cleared > 0 && <span style={{ flex: stats.cleared, background: '#10b981' }} />}
                              {stats.guarantee > 0 && <span style={{ flex: stats.guarantee, background: '#f59e0b' }} />}
                              {stats.pending > 0 && <span style={{ flex: stats.pending, background: '#0ea5e9' }} />}
                              {stats.bounced > 0 && <span style={{ flex: stats.bounced, background: '#f43f5e' }} />}
                              {stats.cancelled > 0 && <span style={{ flex: stats.cancelled, background: '#94a3b8' }} />}
                              {stats.unissued > 0 && <span style={{ flex: stats.unissued, background: 'rgba(148, 163, 184, 0.25)' }} />}
                            </div>

                            <div className="chb-book-chips">
                              <span className="chb-mini-stat is-cleared">✅ {toFaDigits(stats.cleared)} پاس</span>
                              <span className="chb-mini-stat is-pending">⏳ {toFaDigits(stats.pending)} در جریان</span>
                              <span className="chb-mini-stat is-guarantee">🛡️ {toFaDigits(stats.guarantee)} ضمانت</span>
                              <span className="chb-mini-stat is-bounced">⚠️ {toFaDigits(stats.bounced)} برگشتی</span>
                              <span className="chb-mini-stat is-cancelled">🚫 {toFaDigits(stats.cancelled)} ابطال</span>
                              <span className="chb-mini-stat is-unissued">📄 {toFaDigits(stats.unissued)} سفید</span>
                            </div>

                            <div className="chb-book-foot">
                              <span>{book.bankName}</span>
                              <span className="chb-book-open-hint">مشاهده برگ‌ها ←</span>
                            </div>
                          </div>
                        </div>
                        {isBookMenuOpen ? renderInlineBookMenu(book) : null}
                      </div>
                    )
                  })}
                </div>
              </>
            )
          ) : (
            /* ── SINGLE CHEQUES LIST VIEW ── */
            <div>
              {/* Crisp 2-Column KPI Pair */}
              <div className="ins-kpi-pair">
                <div className="ins-kpi-card is-rose">
                  <div className="ins-kpi-head">
                    <span className="ins-kpi-ico" aria-hidden="true">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 5v14" />
                        <path d="m19 12-7 7-7-7" />
                      </svg>
                    </span>
                    <span>پرداختی در جریان</span>
                  </div>
                  <div className="ins-kpi-value">
                    <strong>{payableMoneyParts.value}</strong>
                    {payableMoneyParts.unit ? <small>{payableMoneyParts.unit}</small> : null}
                  </div>
                  <span className="ins-kpi-sub">
                    {toFaDigits(activeCheques.filter((c) => c.direction === 'payable' && c.status === 'pending').length)} فقره
                  </span>
                </div>

                <div className="ins-kpi-card is-emerald">
                  <div className="ins-kpi-head">
                    <span className="ins-kpi-ico" aria-hidden="true">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 19V5" />
                        <path d="m5 12 7-7 7 7" />
                      </svg>
                    </span>
                    <span>دریافتی در جریان</span>
                  </div>
                  <div className="ins-kpi-value">
                    <strong>{receivableMoneyParts.value}</strong>
                    {receivableMoneyParts.unit ? <small>{receivableMoneyParts.unit}</small> : null}
                  </div>
                  <span className="ins-kpi-sub">
                    {toFaDigits(activeCheques.filter((c) => c.direction === 'receivable' && c.status === 'pending').length)} فقره
                  </span>
                </div>
              </div>

              {/* Filter Pills + Sort Row */}
              <div className="ins-toolbar-stack">
                <div className="ins-pill-strip" role="tablist" aria-label="فیلتر وضعیت چک">
                  <button
                    className={`ins-pill${chequeFilter === 'all' ? ' active' : ''}`}
                    type="button"
                    onClick={() => setChequeFilter('all')}
                  >
                    جاری ({toFaDigits(activeCheques.length)})
                  </button>
                  <button
                    className={`ins-pill is-rose${chequeFilter === 'payable' ? ' active' : ''}`}
                    type="button"
                    onClick={() => setChequeFilter('payable')}
                  >
                    پرداختی ({toFaDigits(activeCheques.filter((c) => c.direction === 'payable').length)})
                  </button>
                  <button
                    className={`ins-pill is-emerald${chequeFilter === 'receivable' ? ' active' : ''}`}
                    type="button"
                    onClick={() => setChequeFilter('receivable')}
                  >
                    دریافتی ({toFaDigits(activeCheques.filter((c) => c.direction === 'receivable').length)})
                  </button>
                  <button
                    className={`ins-pill${chequeFilter === 'due' ? ' active' : ''}`}
                    type="button"
                    style={
                      chequeFilter === 'due'
                        ? { background: 'rgba(220, 38, 38, 0.14)', color: '#dc2626', borderColor: 'rgba(220, 38, 38, 0.42)' }
                        : undefined
                    }
                    onClick={() => setChequeFilter('due')}
                  >
                    سررسید شده ({toFaDigits(dueCheques.length)})
                  </button>
                  <button
                    className={`ins-pill${chequeFilter === 'guarantee' ? ' active' : ''}`}
                    type="button"
                    style={
                      chequeFilter === 'guarantee'
                        ? { background: CHEQUE_STATUS_META.guarantee.bg, color: CHEQUE_STATUS_META.guarantee.color, borderColor: CHEQUE_STATUS_META.guarantee.border }
                        : undefined
                    }
                    onClick={() => setChequeFilter('guarantee')}
                  >
                    ضمانت ({toFaDigits(guaranteeCheques.length)})
                  </button>
                  <button
                    className={`ins-pill${chequeFilter === 'bounced' ? ' active' : ''}`}
                    type="button"
                    style={
                      chequeFilter === 'bounced'
                        ? { background: CHEQUE_STATUS_META.bounced.bg, color: CHEQUE_STATUS_META.bounced.color, borderColor: CHEQUE_STATUS_META.bounced.border }
                        : undefined
                    }
                    onClick={() => setChequeFilter('bounced')}
                  >
                    برگشتی ({toFaDigits(bouncedCheques.length)})
                  </button>
                  <button
                    className={`ins-pill${chequeFilter === 'cancelled' ? ' active' : ''}`}
                    type="button"
                    style={
                      chequeFilter === 'cancelled'
                        ? { background: CHEQUE_STATUS_META.cancelled.bg, color: CHEQUE_STATUS_META.cancelled.color, borderColor: CHEQUE_STATUS_META.cancelled.border }
                        : undefined
                    }
                    onClick={() => setChequeFilter('cancelled')}
                  >
                    ابطال ({toFaDigits(cancelledCheques.length)})
                  </button>
                  <button
                    className={`ins-pill${chequeFilter === 'cleared' ? ' active' : ''}`}
                    type="button"
                    style={
                      chequeFilter === 'cleared'
                        ? { background: CHEQUE_STATUS_META.cleared.bg, color: CHEQUE_STATUS_META.cleared.color, borderColor: CHEQUE_STATUS_META.cleared.border }
                        : undefined
                    }
                    onClick={() => setChequeFilter('cleared')}
                  >
                    پاس‌شده ({toFaDigits(clearedCheques.length)})
                  </button>
                </div>

                {issuedCheques.length > 0 ? (
                  <div className="ins-sort-row is-between">
                    <span className="ins-hint-inline">نگه‌داشتن روی چک برای تغییر وضعیت یا ویرایش</span>
                    <label className="acc-sort-control">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3 6h18" />
                        <path d="M7 12h10" />
                        <path d="M10 18h4" />
                      </svg>
                      <select
                        className="acc-sort-select"
                        value={chequeSort}
                        onChange={(e) => setChequeSort(e.target.value as 'due-date' | 'overdue' | 'amount' | 'manual')}
                        aria-label="مرتب‌سازی چک‌ها"
                      >
                        <option value="due-date">سررسید</option>
                        <option value="overdue">معوق</option>
                        <option value="amount">مبلغ</option>
                        <option value="manual">دستی</option>
                      </select>
                    </label>
                  </div>
                ) : null}
              </div>

              {issuedCheques.length === 0 ? (
                <div className="empty-state acc-empty">
                  <div className="acc-empty-icon" aria-hidden="true">🧾</div>
                  <h3>چکی ثبت نشده است</h3>
                  <p>چک‌های پرداختی، دریافتی یا ضمانت را ثبت کنید یا یک دسته‌چک بسازید.</p>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                    <button
                      className="cta-confirm acc-empty-cta"
                      type="button"
                      onClick={() => {
                        setEditingCheque(undefined)
                        setChequeSheetOpen(true)
                      }}
                    >
                      ＋ ثبت اولین چک
                    </button>
                    <button
                      className="ins-secondary-btn"
                      type="button"
                      onClick={() => setChequeBookSheetOpen(true)}
                    >
                      ＋ ساخت دسته‌چک
                    </button>
                  </div>
                </div>
              ) : sortedCheques.length === 0 ? (
                <div className="empty-state acc-empty">
                  <p className="sheet-sub">
                    {chequeFilter === 'cleared'
                      ? 'هنوز چکی به عنوان پاس‌شده ثبت نشده است.'
                      : 'چکی در این دسته یافت نشد.'}
                  </p>
                </div>
              ) : (
                <div className="ins-list">
                  {sortedCheques.map((c, idx, arr) => {
                    const display = getEffectiveChequeDisplay(c, today)
                    const isCleared = c.status === 'cleared'
                    const isCancelled = c.status === 'cancelled'
                    const isGuarantee = c.status === 'guarantee'
                    const isShared = isIncomingSharedAsset(c, myUserId)
                    const linkedBook = c.chequeBookId ? chequeBooks.find((b) => b.id === c.chequeBookId) : undefined
                    const moneyParts = c.amount > 0 ? splitMoneyText(formatMoney(c.amount)) : null

                    return (
                      <div key={c.id} className="ins-reorder-row">
                        {chequeSort === 'manual' ? (
                          <div className="ins-move-col">
                            <button
                              type="button"
                              className="ins-move-btn"
                              onClick={(e) => {
                                e.stopPropagation()
                                moveChequeUp(c.id)
                              }}
                              disabled={idx === 0}
                              title="انتقال چک به بالا"
                            >
                              ▲
                            </button>
                            <button
                              type="button"
                              className="ins-move-btn"
                              onClick={(e) => {
                                e.stopPropagation()
                                moveChequeDown(c.id)
                              }}
                              disabled={idx === arr.length - 1}
                              title="انتقال چک به پایین"
                            >
                              ▼
                            </button>
                          </div>
                        ) : null}

                        <div
                          className={`chb-item-anchor ins-row-main${contextCheque?.id === c.id ? ' is-open' : ''}`}
                        >
                          <SwipeRow
                            onEdit={
                              isShared
                                ? undefined
                                : () => {
                                    setEditingCheque(c)
                                    setChequeSheetOpen(true)
                                  }
                            }
                            onDelete={isShared || c.chequeBookId ? undefined : () => void handleDeleteCheque(c.id)}
                          >
                            <div
                              className={`ins-item-card ins-cheque-card chb-cheque-card is-${display.variant}${contextCheque?.id === c.id ? ' is-menu-open' : ''}`}
                              style={{
                                background: display.cardBg,
                                borderColor: display.border,
                                borderRightColor: display.color,
                                cursor: isShared ? 'pointer' : 'default',
                              }}
                              {...(!isShared ? makeLongPressHandlers(() => setContextCheque(c)) : {})}
                              onClick={
                                isShared
                                  ? () => setSelectedSharedAsset({ kind: 'cheque', cheque: c })
                                  : undefined
                              }
                            >
                              <div className="ins-item-head">
                                <div className="ins-item-title-group">
                                  <span
                                    className={`ins-dir-ico ${c.direction === 'payable' ? 'is-rose' : 'is-emerald'}`}
                                    aria-hidden="true"
                                  >
                                    {c.direction === 'payable' ? (
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M12 5v14" />
                                        <path d="m19 12-7 7-7-7" />
                                      </svg>
                                    ) : (
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M12 19V5" />
                                        <path d="m5 12 7-7 7 7" />
                                      </svg>
                                    )}
                                  </span>
                                  <div className="ins-item-title-text">
                                    <div className="ins-item-name-line">
                                      <span
                                        className="ins-item-name"
                                        style={isCancelled ? { textDecoration: 'line-through', opacity: 0.72 } : undefined}
                                      >
                                        {c.party || (isGuarantee ? 'چک ضمانت' : c.bankName)}
                                      </span>
                                      <span className="ins-item-tag">{c.bankName}</span>
                                      {c.serialNumber ? (
                                        <span className="chb-inline-serial" dir="ltr">#{c.serialNumber}</span>
                                      ) : null}
                                      {isShared ? (
                                        <span className="ins-shared-tag">
                                          مشترک · {c.ownerDisplayName || 'کاربر'}
                                        </span>
                                      ) : null}
                                    </div>
                                  </div>
                                </div>

                                <div className="ins-head-actions">
                                  <span
                                    className="chb-leaf-badge"
                                    style={{
                                      color: display.color,
                                      background: display.bg,
                                      borderColor: display.border,
                                    }}
                                  >
                                    {display.icon} {display.label}
                                  </span>
                                  {!isShared ? (
                                    <button
                                      type="button"
                                      className="chb-more-btn"
                                      aria-label="منوی وضعیت چک"
                                      onClick={(e) => {
                                        e.stopPropagation()
                                        setContextCheque((prev) => (prev?.id === c.id ? null : c))
                                      }}
                                      onPointerDown={(e) => e.stopPropagation()}
                                    >
                                      ⋯
                                    </button>
                                  ) : null}
                                </div>
                              </div>

                              <div className="ins-item-mid">
                                <div className="ins-item-meta">
                                  {isCleared
                                    ? `وصول شده: ${c.clearedAt ? formatPersianDateFull(c.clearedAt) : 'نامشخص'}`
                                    : display.isDueOrOverdue
                                      ? <span style={{ color: display.color, fontWeight: 800 }}>{display.label} · {formatPersianDateFull(c.dueDate)}</span>
                                      : c.dueDate
                                        ? `سررسید: ${formatPersianDateFull(c.dueDate)}`
                                        : 'بدون تاریخ سررسید'}
                                  {c.sayadId ? ` · صیاد ${toFaDigits(c.sayadId.slice(-4))}` : ''}
                                  {linkedBook ? ` · ${linkedBook.title}` : ''}
                                </div>

                                <div className={`ins-item-amount ${moneyParts ? (c.direction === 'payable' ? 'is-rose' : 'is-emerald') : 'is-muted'}`}>
                                  {moneyParts ? (
                                    <>
                                      <strong>{moneyParts.value}</strong>
                                      {moneyParts.unit ? <small>{moneyParts.unit}</small> : null}
                                    </>
                                  ) : (
                                    <span className="ins-no-amt">بدون مبلغ</span>
                                  )}
                                </div>
                              </div>

                              {c.note ? <div className="ins-item-note">بابت: {c.note}</div> : null}

                              <div className="ins-item-foot">
                                {isShared ? (
                                  <button
                                    type="button"
                                    className="ins-ghost-btn"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setSelectedSharedAsset({ kind: 'cheque', cheque: c })
                                    }}
                                  >
                                    <InfoIcon />
                                    <span>جزئیات اشتراک</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="ins-ghost-btn"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      window.dispatchEvent(
                                        new CustomEvent('hy-open-share', {
                                          detail: {
                                            kind: 'cheque',
                                            item: {
                                              id: c.id,
                                              name: `چک ${c.party || c.bankName}`,
                                              party: c.party,
                                              bankName: c.bankName,
                                              direction: c.direction,
                                              amount: c.amount,
                                              dueDate: c.dueDate,
                                              status: c.status,
                                              sayadId: c.sayadId,
                                              note: c.note,
                                              clearedAt: c.clearedAt,
                                              details: serializeChequeShareDetails(c),
                                            },
                                          },
                                        }),
                                      )
                                    }}
                                  >
                                    <ShareIcon />
                                    <span>اشتراک</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </SwipeRow>
                          {contextCheque?.id === c.id && !isShared ? renderInlineChequeMenu(c) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Sheets */}
      {chequeSheetOpen ? (
        <ChequeSheet
          cheque={editingCheque}
          initialChequeBookId={chequeSubView === 'books' && selectedBookId ? selectedBookId : undefined}
          onClose={() => {
            setChequeSheetOpen(false)
            setEditingCheque(undefined)
          }}
        />
      ) : null}

      {chequeBookSheetOpen ? (
        <ChequeBookSheet
          chequeBook={editingBook}
          onClose={() => {
            setChequeBookSheetOpen(false)
            setEditingBook(undefined)
          }}
          onCreated={(book) => {
            setChequeSubView('books')
            setSelectedBookId(book.id)
            setBookLeafFilter('all')
          }}
        />
      ) : null}

      {/* Transparent click-outside layer for compact inline menus */}
      {contextCheque || contextBook ? (
        <div
          className="chb-inline-scrim"
          aria-hidden="true"
          onClick={() => {
            setContextCheque(null)
            setContextBook(null)
          }}
        />
      ) : null}

      {debtSheetOpen ? (
        <DebtSheet
          debt={editingDebt}
          onClose={() => {
            setDebtSheetOpen(false)
            setEditingDebt(undefined)
          }}
        />
      ) : null}

      {selectedSharedAsset ? (
        <SharedAssetDetailSheet
          kind={selectedSharedAsset.kind}
          plan={selectedSharedAsset.plan}
          planItems={selectedSharedAsset.planItems}
          debt={selectedSharedAsset.debt}
          cheque={selectedSharedAsset.cheque}
          onClose={() => setSelectedSharedAsset(null)}
        />
      ) : null}
    </div>
  )
}

export function PlanCard({
  plan,
  items,
  today,
  onClick,
  onInspectShare,
}: {
  plan: InstallmentPlan
  items: InstallmentItem[]
  today: string
  onClick: () => void
  onInspectShare?: (plan: InstallmentPlan, items: InstallmentItem[]) => void
}) {
  const actions = useUiActions()
  const { formatMoney } = useExtras()
  const isShared = isIncomingSharedAsset(plan, getStableUserId())
  const paid = paidCount(items, today)
  const overdue = overdueCount(items, today)
  const badge = plan.status === 'completed' ? 'ok' : planBadge(items, today)
  const next = items
    .filter((i) => i.status !== 'paid' && !i.transactionId)
    .sort((a, b) => a.index - b.index)[0]
  const isDueToday = plan.status === 'active' && overdue === 0 && Boolean(next && next.dueDate === today)
  const percent = plan.totalCount > 0 ? Math.round((paid / plan.totalCount) * 100) : 0
  const moneyParts = splitMoneyText(formatMoney(plan.installmentAmount))
  const isOverdueState = badge === 'overdue' && plan.status === 'active'
  const statusTone =
    plan.status === 'archived'
      ? 'is-neutral'
      : isDueToday
        ? 'is-today'
        : isOverdueState
          ? 'is-overdue'
          : badge === 'due-soon'
            ? 'is-today'
            : 'is-ok'

  return (
    <SwipeRow
      onEdit={!isShared && actions ? () => actions.editPlan(plan.id) : undefined}
      onDelete={!isShared && actions ? () => actions.deletePlan(plan.id) : undefined}
    >
      <div
        className={`ins-item-card ins-plan-card ${statusTone}`}
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onClick()
          }
        }}
      >
        <div className="ins-item-head">
          <div className="ins-item-name-line">
            <span className="ins-item-name">{plan.name}</span>
            {isShared ? (
              <span className="ins-shared-tag">مشترک · {plan.ownerDisplayName || 'کاربر'}</span>
            ) : null}
            {overdue > 0 && plan.status === 'active' ? (
              <span className="ins-overdue-chip">{toFaDigits(overdue)} معوق</span>
            ) : null}
          </div>

          <span className={`ins-status-pill ${statusTone}`}>
            {plan.status === 'archived'
              ? 'آرشیو'
              : plan.status === 'completed'
                ? 'تمام'
                : isDueToday
                  ? 'امروز'
                  : BADGE_LABEL[badge]}
          </span>
        </div>

        <div className="ins-item-mid">
          <div className="ins-item-meta">
            {plan.status === 'archived'
              ? 'آرشیو شده'
              : plan.status === 'completed'
                ? 'همه اقساط پرداخت شد'
                : next
                  ? isDueToday
                    ? `سررسید امروز · ${formatPersianDateFull(next.dueDate)}`
                    : `سررسید بعدی: ${formatPersianDateFull(next.dueDate)}`
                  : 'بدون سررسید مانده'}
          </div>

          <div className="ins-item-amount">
            <strong>{moneyParts.value}</strong>
            {moneyParts.unit ? <small>{moneyParts.unit}</small> : null}
          </div>
        </div>

        <div className="ins-progress">
          <span
            className={isOverdueState ? 'is-rose' : plan.status === 'completed' ? 'is-emerald' : 'is-teal'}
            style={{ width: `${percent}%` }}
          />
        </div>

        <div className="ins-plan-foot">
          <div className="ins-plan-stats">
            <span>{toFaDigits(paid)} از {toFaDigits(plan.totalCount)} قسط</span>
            {overdue > 0 && plan.status === 'active' ? (
              <span className="is-overdue-text">{toFaDigits(overdue)} معوق</span>
            ) : null}
            <span>مانده: {toFaDigits(Math.max(plan.totalCount - paid, 0))}</span>
          </div>

          {isShared ? (
            <button
              type="button"
              className="ins-ghost-btn"
              onClick={(e) => {
                e.stopPropagation()
                onInspectShare?.(plan, items)
              }}
            >
              <InfoIcon />
              <span>اشتراک</span>
            </button>
          ) : (
            <button
              type="button"
              className="ins-ghost-btn"
              onClick={(e) => {
                e.stopPropagation()
                window.dispatchEvent(
                  new CustomEvent('hy-open-share', {
                    detail: {
                      kind: 'installment',
                      item: {
                        id: plan.id,
                        name: plan.name,
                        installmentAmount: plan.installmentAmount,
                        totalCount: plan.totalCount,
                        startDate: plan.startDate,
                        status: plan.status,
                        planKind: plan.kind,
                        principal: plan.principal,
                        annualRatePercent: plan.annualRatePercent,
                        items,
                        details: serializeInstallmentShareDetails(plan, items),
                      },
                    },
                  }),
                )
              }}
            >
              <ShareIcon />
              <span>اشتراک</span>
            </button>
          )}
        </div>
      </div>
    </SwipeRow>
  )
}
