import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { dueReminderLines, notifyReminders } from '../lib/reminders'
import { useExtras } from '../store/Extras'
import { AppPageHeader } from '../components/AppPageHeader'
import { AppIcon } from '../components/AppIcon'
import { SortMenuButton } from '../components/SortMenuButton'
import { persistSavedFilter } from '../lib/savedFilters'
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
import { JALALI_MONTHS, isoToJalali } from '../lib/jalaali'
import { stepJalaliMonth } from '../lib/dashboardChart'
import { monthKey } from '../lib/reports'
import {
  DEFAULT_MONTHLY_OBLIGATION_SOURCES,
  computeMonthlyObligationsSummary,
} from '../lib/monthlyObligations'
import { todayIso } from '../lib/iso'
import { toFaDigits } from '../lib/money'
import { MASKED_AMOUNT, useHideAmounts } from '../lib/hideAmounts'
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
    settleDebt,
    unsettleDebt,
    toggleDebtInstallment,
    upsertSharedCheque,
    upsertSharedDebt,
  } = useExtras()
  const navigate = useNavigate()
  const actions = useUiActions()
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

  useEffect(() => {
    const nextTab = initialTab || pathTab || queryTab || 'hub'
    setActiveTabState((prev) => (prev === nextTab ? prev : nextTab))
  }, [initialTab, pathTab, queryTab])

  const setActiveTab = (tab: 'hub' | 'plans' | 'cheques' | 'debts') => {
    if (tab === activeTab && !searchParams.get('book')) return
    setActiveTabState(tab)
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.delete('book')
      if (tab === 'hub') {
        next.delete('tab')
      } else {
        next.set('tab', tab)
      }
      return next
    })
  }

  // Modals
  const [chequeSheetOpen, setChequeSheetOpen] = useState(false)
  const [chequeBookSheetOpen, setChequeBookSheetOpen] = useState(false)
  const [editingCheque, setEditingCheque] = useState<Cheque | undefined>(undefined)
  const [editingBook, setEditingBook] = useState<ChequeBook | undefined>(undefined)
  const [contextCheque, setContextCheque] = useState<Cheque | null>(null)
  const [contextBook, setContextBook] = useState<ChequeBook | null>(null)
  const [contextPlan, setContextPlan] = useState<{ plan: InstallmentPlan; items: InstallmentItem[] } | null>(null)
  const [contextDebt, setContextDebt] = useState<DebtLoan | null>(null)
  const [chequeSubView, setChequeSubView] = useState<'cheques' | 'books'>('cheques')
  const queryBookId = searchParams.get('book')
  const [selectedBookId, setSelectedBookIdState] = useState<string | null>(queryBookId)

  useEffect(() => {
    setSelectedBookIdState((prev) => (prev === queryBookId ? prev : queryBookId))
  }, [queryBookId])

  const setSelectedBookId = (bookId: string | null) => {
    setSelectedBookIdState(bookId)
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      if (bookId) {
        next.set('book', bookId)
      } else {
        next.delete('book')
      }
      return next
    })
  }
  const [bookLeafFilter, setBookLeafFilter] = useState<'all' | ChequeStatus>('all')
  const [bookHeaderMenuOpen, setBookHeaderMenuOpen] = useState(false)
  const [chequeFilterMenuOpen, setChequeFilterMenuOpen] = useState(false)
  const [debtFilterMenuOpen, setDebtFilterMenuOpen] = useState(false)
  const [planFilterMenuOpen, setPlanFilterMenuOpen] = useState(false)
  type ChequeFilterKey = 'payable' | 'receivable' | 'due' | 'pending' | 'guarantee' | 'bounced' | 'cancelled' | 'cleared'
  type DebtFilterKey = 'borrowed' | 'lent' | 'active' | 'overdue' | 'settled'
  type PlanFilterKey = 'fixed' | 'loan' | 'overdue' | 'due-soon' | 'ok'

  const [chequeFilters, setChequeFilters] = useState<ChequeFilterKey[]>(() => {
    try {
      const raw = localStorage.getItem('hy_filter_cheques')
      const parsed = raw ? JSON.parse(raw) : []
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  })

  useEffect(() => {
    persistSavedFilter('hy_filter_cheques', chequeFilters)
  }, [chequeFilters])

  // Swipeable month state for the Installments & Loans overview dashboard card (matches Home balance card)
  const [planMonthOffset, setPlanMonthOffset] = useState(0)
  const [planSwipeDx, setPlanSwipeDx] = useState(0)
  const [planSlideAnim, setPlanSlideAnim] = useState<{ seq: number; dir: 'left' | 'right' } | null>(null)
  const planSwipeRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    swiping: boolean
    captured: boolean
  } | null>(null)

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
    if (!contextCheque && !contextBook && !contextPlan && !contextDebt && !bookHeaderMenuOpen && !chequeFilterMenuOpen && !debtFilterMenuOpen && !planFilterMenuOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextCheque(null)
        setContextBook(null)
        setContextPlan(null)
        setContextDebt(null)
        setBookHeaderMenuOpen(false)
        setChequeFilterMenuOpen(false)
        setDebtFilterMenuOpen(false)
        setPlanFilterMenuOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [contextCheque, contextBook, contextPlan, contextDebt, bookHeaderMenuOpen, chequeFilterMenuOpen, debtFilterMenuOpen, planFilterMenuOpen])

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
  const [debtFilters, setDebtFilters] = useState<DebtFilterKey[]>(() => {
    try {
      const raw = localStorage.getItem('hy_filter_debts')
      const parsed = raw ? JSON.parse(raw) : []
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  })
  const [expandedDebtIds, setExpandedDebtIds] = useState<Set<string>>(() => new Set())
  const [planFilters, setPlanFilters] = useState<PlanFilterKey[]>(() => {
    try {
      const raw = localStorage.getItem('hy_filter_plans')
      const parsed = raw ? JSON.parse(raw) : []
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  })

  useEffect(() => {
    persistSavedFilter('hy_filter_debts', debtFilters)
  }, [debtFilters])

  useEffect(() => {
    persistSavedFilter('hy_filter_plans', planFilters)
  }, [planFilters])

  useEffect(() => {
    const readArray = <T extends string>(key: string): T[] => {
      try {
        const raw = localStorage.getItem(key)
        const parsed = raw ? JSON.parse(raw) : []
        return Array.isArray(parsed) ? (parsed as T[]) : []
      } catch {
        return []
      }
    }
    const onFiltersUpdated = () => {
      setChequeFilters(readArray<ChequeFilterKey>('hy_filter_cheques'))
      setDebtFilters(readArray<DebtFilterKey>('hy_filter_debts'))
      setPlanFilters(readArray<PlanFilterKey>('hy_filter_plans'))
    }
    window.addEventListener('hy-filters-updated', onFiltersUpdated)
    return () => window.removeEventListener('hy-filters-updated', onFiltersUpdated)
  }, [])

  const toggleDebtFilter = (key: DebtFilterKey) => {
    setDebtFilters((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }

  const togglePlanFilter = (key: PlanFilterKey) => {
    setPlanFilters((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }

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
    if (planFilters.length === 0) return activePlans
    const kindFilters = planFilters.filter((k) => k === 'fixed' || k === 'loan')
    const badgeFilters = planFilters.filter((k) => k === 'overdue' || k === 'due-soon' || k === 'ok')
    return activePlans.filter((p) => {
      if (kindFilters.length > 0) {
        const isLoan = isLoanPlan(p)
        const matchKind = (kindFilters.includes('loan') && isLoan) || (kindFilters.includes('fixed') && !isLoan)
        if (!matchKind) return false
      }
      if (badgeFilters.length > 0) {
        const pItems = items.filter((i) => i.planId === p.id)
        const badge = planBadge(pItems, today)
        if (!badgeFilters.includes(badge)) return false
      }
      return true
    })
  }, [activePlans, planFilters, items, today])

  const overduePlansBadgeCount = useMemo(
    () => activePlans.filter((p) => planBadge(items.filter((i) => i.planId === p.id), today) === 'overdue').length,
    [activePlans, items, today],
  )
  const dueSoonPlansBadgeCount = useMemo(
    () => activePlans.filter((p) => planBadge(items.filter((i) => i.planId === p.id), today) === 'due-soon').length,
    [activePlans, items, today],
  )
  const okPlansBadgeCount = useMemo(
    () => activePlans.filter((p) => planBadge(items.filter((i) => i.planId === p.id), today) === 'ok').length,
    [activePlans, items, today],
  )

  const fixedPlansCount = useMemo(() => activePlans.filter((p) => !isLoanPlan(p)).length, [activePlans])
  const loanPlansCount = useMemo(() => activePlans.filter(isLoanPlan).length, [activePlans])

  const todayJalali = useMemo(() => isoToJalali(today), [today])
  const currentPlanYear = todayJalali?.jy ?? 1405
  const currentPlanMonth = todayJalali?.jm ?? 1
  const currentPlanFlowKey = `${currentPlanYear}-${String(currentPlanMonth).padStart(2, '0')}`
  const selectedPlanDate = useMemo(
    () => stepJalaliMonth(currentPlanYear, currentPlanMonth, planMonthOffset),
    [currentPlanYear, currentPlanMonth, planMonthOffset],
  )
  const selectedPlanFlowKey = `${selectedPlanDate.year}-${String(selectedPlanDate.month).padStart(2, '0')}`
  const selectedPlanMonthName = JALALI_MONTHS[selectedPlanDate.month - 1] ?? ''
  const selectedPlanMonthLabel =
    selectedPlanDate.year === currentPlanYear
      ? selectedPlanMonthName
      : `${selectedPlanMonthName} ${toFaDigits(selectedPlanDate.year)}`
  const isShiftedPlanMonth = planMonthOffset !== 0

  // Installments page strictly tracks fixed installment plans (no cheques or other debts)
  const computeMonthPlanStats = (flowKey: string) => {
    const summary = computeMonthlyObligationsSummary({
      flowKey,
      sources: DEFAULT_MONTHLY_OBLIGATION_SOURCES,
      plans,
      items,
      debts,
      cheques,
    })
    const progressPct =
      summary.totalCount > 0
        ? Math.min(100, Math.round((summary.paidCount / summary.totalCount) * 100))
        : 0

    let settledCount = 0
    for (const plan of plans) {
      const pItems = items.filter((i) => i.planId === plan.id)
      const isFullySettled =
        pItems.length > 0 && pItems.every((i) => i.status === 'paid')
      if (!isFullySettled) continue
      const sortedByDue = [...pItems].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
      const lastDue = sortedByDue[sortedByDue.length - 1]?.dueDate
      const lastPaid = pItems
        .map((i) => i.paidAt)
        .filter((d): d is string => Boolean(d))
        .sort()
        .pop()
      const settleDate = lastPaid ?? lastDue
      if (settleDate && monthKey(settleDate) === flowKey) {
        settledCount += 1
      }
    }

    return {
      dueTotal: summary.total,
      paidItemsCount: summary.paidCount,
      totalItemsCount: summary.totalCount,
      progressPct,
      duePlanCount: summary.dueEntityCount,
      settledCount,
    }
  }

  const currentMonthPlanStats = useMemo(
    () => computeMonthPlanStats(currentPlanFlowKey),
    [items, plans, debts, cheques, currentPlanFlowKey],
  )
  const selectedMonthPlanStats = useMemo(
    () => computeMonthPlanStats(selectedPlanFlowKey),
    [items, plans, debts, cheques, selectedPlanFlowKey],
  )
  const monthlyPlansTotal = currentMonthPlanStats.dueTotal

  const totalOverduePlansCount = useMemo(
    () =>
      activePlans.reduce((sum, p) => {
        const pItems = items.filter((i) => i.planId === p.id)
        return sum + overdueCount(pItems, today)
      }, 0),
    [activePlans, items, today],
  )

  const stepPlanMonth = (delta: number, dir: 'left' | 'right') => {
    setPlanMonthOffset((o) => o + delta)
    setPlanSlideAnim((prev) => ({ seq: (prev?.seq ?? 0) + 1, dir }))
  }

  const resetPlanMonth = (e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation()
    const dir: 'left' | 'right' = planMonthOffset > 0 ? 'left' : 'right'
    setPlanMonthOffset(0)
    setPlanSlideAnim((prev) => ({ seq: (prev?.seq ?? 0) + 1, dir }))
  }

  const handlePlanPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    planSwipeRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      swiping: false,
      captured: false,
    }
  }

  const handlePlanPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const st = planSwipeRef.current
    if (!st || st.pointerId !== e.pointerId) return
    const dx = e.clientX - st.startX
    const dy = e.clientY - st.startY
    if (!st.swiping) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
        planSwipeRef.current = null
        setPlanSwipeDx(0)
        return
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        st.swiping = true
        if (!st.captured) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
            st.captured = true
          } catch {
            // ignore capture errors
          }
        }
      } else {
        return
      }
    }
    setPlanSwipeDx(Math.max(-32, Math.min(32, dx)))
  }

  const finishPlanPointer = (e: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
    const st = planSwipeRef.current
    if (!st || st.pointerId !== e.pointerId) return
    const dx = e.clientX - st.startX
    const wasSwiping = st.swiping
    if (st.captured) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        // ignore release errors
      }
    }
    planSwipeRef.current = null
    setPlanSwipeDx(0)
    if (wasSwiping && !cancelled) {
      if (dx <= -32) {
        stepPlanMonth(-1, 'left')
      } else if (dx >= 32) {
        stepPlanMonth(1, 'right')
      }
    }
  }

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

  const pendingStatusCheques = useMemo(() => issuedCheques.filter((c) => c.status === 'pending'), [issuedCheques])

  const toggleChequeFilter = (
    key: 'payable' | 'receivable' | 'due' | 'pending' | 'guarantee' | 'bounced' | 'cancelled' | 'cleared',
  ) => {
    setChequeFilters((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }

  const filteredCheques = useMemo(() => {
    if (chequeFilters.length === 0) return activeCheques
    const dirFilters = chequeFilters.filter((k) => k === 'payable' || k === 'receivable')
    const stateFilters = chequeFilters.filter((k) => k !== 'payable' && k !== 'receivable')

    return issuedCheques.filter((c) => {
      if (dirFilters.length > 0 && !dirFilters.includes(c.direction)) return false
      if (stateFilters.length === 0) {
        return c.status !== 'cleared' && c.status !== 'cancelled'
      }
      return stateFilters.some((st) => {
        if (st === 'due') return c.status === 'pending' && Boolean(c.dueDate) && c.dueDate <= today
        return c.status === st
      })
    })
  }, [issuedCheques, activeCheques, chequeFilters, today])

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
  const isDebtOverdue = (d: DebtLoan) => {
    if (d.status !== 'active') return false
    const nextDue = debtNextDueDate(d)
    return Boolean(nextDue && nextDue < today)
  }

  const filteredDebts = useMemo(() => {
    if (debtFilters.length === 0) return debts.filter((d) => d.status === 'active')
    const dirFilters = debtFilters.filter((k) => k === 'borrowed' || k === 'lent')
    const stateFilters = debtFilters.filter((k) => k !== 'borrowed' && k !== 'lent')

    return debts.filter((d) => {
      if (dirFilters.length > 0 && !dirFilters.includes(d.direction)) return false
      if (stateFilters.length === 0) return d.status === 'active'
      return stateFilters.some((st) => {
        if (st === 'active') return d.status === 'active'
        if (st === 'settled') return d.status === 'settled'
        if (st === 'overdue') return isDebtOverdue(d)
        return false
      })
    })
  }, [debts, debtFilters, today])

  const activeBorrowedCount = debts.filter((d) => d.direction === 'borrowed' && d.status === 'active').length
  const activeLentCount = debts.filter((d) => d.direction === 'lent' && d.status === 'active').length
  const overdueDebtsCount = debts.filter(isDebtOverdue).length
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

  async function handleSettleDebtQuick(debt: DebtLoan) {
    const label = debt.direction === 'borrowed' ? 'پرداخت و تسویه این بدهی' : 'دریافت و تسویه این طلب'
    if (!confirm(`آیا از ${label} مطمئن هستید؟`)) return
    try {
      await settleDebt(debt.id, debt.accountId)
      notifyUser(debt.direction === 'borrowed' ? 'بدهی تسویه شد ✓' : 'طلب تسویه شد ✓')
    } catch (err) {
      notifyUser(err instanceof Error ? err.message : 'خطا در تسویه')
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

  function renderChequeStatusSvg(status: 'cleared' | 'bounced' | 'cancelled') {
    if (status === 'cleared') {
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
          <path d="m9 11 3 3L22 4" />
        </svg>
      )
    }
    if (status === 'bounced') {
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
          <path d="M12 9v4" />
          <path d="M12 17h.01" />
        </svg>
      )
    }
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d="m4.9 4.9 14.2 14.2" />
      </svg>
    )
  }

  function renderPlanContextOverlay(plan: InstallmentPlan, planItems: InstallmentItem[]) {
    const isShared = isIncomingSharedAsset(plan, getStableUserId())
    const paid = paidCount(planItems, today)
    const overdue = overdueCount(planItems, today)
    const badge = plan.status === 'completed' ? 'ok' : planBadge(planItems, today)
    const isOverdueState = badge === 'overdue' && plan.status === 'active'
    const accentColor = isOverdueState ? '#e11d48' : plan.status === 'completed' ? '#10b981' : '#0d9488'
    const statusText =
      plan.status === 'archived'
        ? 'آرشیو'
        : plan.status === 'completed'
          ? 'تمام'
          : BADGE_LABEL[badge]

    return createPortal(
      <div
        className="chb-ctx-overlay"
        role="presentation"
        onClick={() => setContextPlan(null)}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div
          className="chb-ctx-card"
          role="menu"
          aria-label="منوی عملیات قسط"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="chb-ctx-head" style={{ borderRightColor: accentColor }}>
            <div className="chb-ctx-head-top">
              <span className="chb-ctx-leaf-tag">{plan.kind === 'loan' ? 'وام' : 'قسط ثابت'}</span>
              <span
                className="chb-ctx-status-pill"
                style={{
                  color: accentColor,
                  background: isOverdueState ? 'rgba(225, 29, 72, 0.12)' : 'rgba(13, 148, 136, 0.12)',
                  borderColor: isOverdueState ? 'rgba(225, 29, 72, 0.28)' : 'rgba(13, 148, 136, 0.28)',
                }}
              >
                {statusText}
              </span>
              {overdue > 0 && plan.status === 'active' ? (
                <span className="ins-overdue-chip">{toFaDigits(overdue)} معوق</span>
              ) : null}
            </div>
            <div className="chb-ctx-head-main">
              <strong className="chb-ctx-party">{plan.name}</strong>
              <span className="chb-ctx-amount">{hideAmounts ? MASKED_AMOUNT : formatMoney(plan.installmentAmount)}</span>
            </div>
            <div style={{ fontSize: 11, opacity: 0.72, marginTop: 2 }}>
              {toFaDigits(paid)} از {toFaDigits(plan.totalCount)} قسط پرداخت شده
            </div>
          </div>

          <div className="chb-ctx-list">
            <button
              type="button"
              role="menuitem"
              className="chb-ctx-item is-primary"
              style={{ animationDelay: '20ms' }}
              onClick={() => {
                setContextPlan(null)
                navigate(`/installments/${plan.id}`)
              }}
            >
              <span className="chb-ctx-ico" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </span>
              <span className="chb-ctx-text">
                <span className="chb-ctx-label">مشاهده</span>
                <span className="chb-ctx-sub">مشاهده جزئیات، سررسیدها و سوابق پرداخت</span>
              </span>
              <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>

            <button
              type="button"
              role="menuitem"
              className="chb-ctx-item"
              style={{ animationDelay: '55ms' }}
              onClick={() => {
                setContextPlan(null)
                if (isShared) {
                  setSelectedSharedAsset({ kind: 'installment', plan, planItems })
                } else {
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
                          items: planItems,
                          details: serializeInstallmentShareDetails(plan, planItems),
                        },
                      },
                    }),
                  )
                }
              }}
            >
              <span className="chb-ctx-ico" aria-hidden="true">
                {isShared ? <InfoIcon /> : <ShareIcon />}
              </span>
              <span className="chb-ctx-text">
                <span className="chb-ctx-label">اشتراک</span>
                <span className="chb-ctx-sub">
                  {isShared ? 'مشاهده جزئیات اشتراک‌گذاری' : 'ارسال یا اشتراک‌گذاری با دیگران'}
                </span>
              </span>
              <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>

            {!isShared && actions ? (
              <>
                <div className="chb-ctx-divider" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="chb-ctx-item is-edit"
                  style={{ animationDelay: '125ms' }}
                  onClick={() => {
                    setContextPlan(null)
                    actions.editPlan(plan.id)
                  }}
                >
                  <span className="chb-ctx-ico" aria-hidden="true">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                    </svg>
                  </span>
                  <span className="chb-ctx-text">
                    <span className="chb-ctx-label">ویرایش</span>
                    <span className="chb-ctx-sub">تغییر مبلغ، عنوان یا تاریخ اقساط</span>
                  </span>
                  <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
              </>
            ) : null}
          </div>

          <button
            type="button"
            className="chb-ctx-close-btn"
            onClick={() => setContextPlan(null)}
          >
            بستن
          </button>
        </div>
      </div>,
      document.body,
    )
  }

  function renderDebtContextOverlay(d: DebtLoan) {
    const isShared = isIncomingSharedAsset(d, myUserId)
    const nextDue = debtNextDueDate(d)
    const isOverdue = d.status === 'active' && Boolean(nextDue && nextDue < today)
    const isDueToday = d.status === 'active' && Boolean(nextDue && nextDue === today)
    const isSettled = d.status === 'settled'
    const isInstallmentDebt = isDebtInstallmentMode(d) && Boolean(d.installments?.length)
    const displayAmount = isInstallmentDebt && !isSettled ? debtRemainingAmount(d) : d.amount
    const accentColor = isSettled ? '#10b981' : d.direction === 'borrowed' ? '#e11d48' : '#0d9488'
    const statusText = isSettled ? 'تسویه' : isOverdue ? 'معوق' : isDueToday ? 'امروز' : 'جاری'

    return createPortal(
      <div
        className="chb-ctx-overlay"
        role="presentation"
        onClick={() => setContextDebt(null)}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div
          className="chb-ctx-card"
          role="menu"
          aria-label="منوی عملیات بدهی یا طلب"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="chb-ctx-head" style={{ borderRightColor: accentColor }}>
            <div className="chb-ctx-head-top">
              <span className="chb-ctx-leaf-tag">
                {d.direction === 'borrowed' ? 'بدهی من' : 'طلب من'}
              </span>
              <span
                className="chb-ctx-status-pill"
                style={{
                  color: accentColor,
                  background: isSettled
                    ? 'rgba(16, 185, 129, 0.12)'
                    : d.direction === 'borrowed'
                      ? 'rgba(225, 29, 72, 0.12)'
                      : 'rgba(13, 148, 136, 0.12)',
                  borderColor: isSettled
                    ? 'rgba(16, 185, 129, 0.28)'
                    : d.direction === 'borrowed'
                      ? 'rgba(225, 29, 72, 0.28)'
                      : 'rgba(13, 148, 136, 0.28)',
                }}
              >
                {statusText}
              </span>
            </div>
            <div className="chb-ctx-head-main">
              <strong className="chb-ctx-party">{d.party}</strong>
              <span className="chb-ctx-amount">{hideAmounts ? MASKED_AMOUNT : formatMoney(displayAmount)}</span>
            </div>
            <div style={{ fontSize: 11, opacity: 0.72, marginTop: 2 }}>
              {isSettled && d.settledAt
                ? `تسویه‌شده در ${formatPersianDateFull(d.settledAt)}`
                : nextDue
                  ? `موعد: ${formatPersianDateFull(nextDue)}`
                  : d.note?.trim() || 'بدون موعد مشخص'}
            </div>
          </div>

          <div className="chb-ctx-list">
            <button
              type="button"
              role="menuitem"
              className="chb-ctx-item is-primary"
              style={{ animationDelay: '20ms' }}
              onClick={() => {
                setContextDebt(null)
                if (isShared) {
                  setSelectedSharedAsset({ kind: 'debt', debt: d })
                } else {
                  setEditingDebt(d)
                  setDebtSheetOpen(true)
                }
              }}
            >
              <span className="chb-ctx-ico" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </span>
              <span className="chb-ctx-text">
                <span className="chb-ctx-label">مشاهده</span>
                <span className="chb-ctx-sub">
                  {isShared ? 'مشاهده اطلاعات بدهی / طلب مشترک' : 'مشاهده و ویرایش جزئیات'}
                </span>
              </span>
              <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>

            <button
              type="button"
              role="menuitem"
              className="chb-ctx-item"
              style={{ animationDelay: '55ms' }}
              onClick={() => {
                setContextDebt(null)
                if (isShared) {
                  setSelectedSharedAsset({ kind: 'debt', debt: d })
                } else {
                  window.dispatchEvent(
                    new CustomEvent('hy-open-share', {
                      detail: {
                        kind: 'debt',
                        item: {
                          id: d.id,
                          name: `${d.direction === 'borrowed' ? 'بدهی به' : 'طلب از'} ${d.party}`,
                          party: d.party,
                          amount: d.amount,
                          direction: d.direction,
                          dueDate: d.dueDate,
                          status: d.status,
                          details: serializeDebtShareDetails(d),
                        },
                      },
                    }),
                  )
                }
              }}
            >
              <span className="chb-ctx-ico" aria-hidden="true">
                {isShared ? <InfoIcon /> : <ShareIcon />}
              </span>
              <span className="chb-ctx-text">
                <span className="chb-ctx-label">اشتراک</span>
                <span className="chb-ctx-sub">
                  {isShared ? 'مشاهده جزئیات اشتراک‌گذاری' : 'ارسال یا اشتراک‌گذاری با دیگران'}
                </span>
              </span>
              <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>

            {!isShared ? (
              !isSettled ? (
                <button
                  type="button"
                  role="menuitem"
                  className="chb-ctx-item"
                  style={{ animationDelay: '90ms' }}
                  onClick={() => {
                    setContextDebt(null)
                    void handleSettleDebtQuick(d)
                  }}
                >
                  <span className="chb-ctx-ico" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  </span>
                  <span className="chb-ctx-text">
                    <span className="chb-ctx-label">تسویه</span>
                    <span className="chb-ctx-sub">
                      {d.direction === 'borrowed'
                        ? 'ثبت پرداخت کامل و تسویه بدهی'
                        : 'ثبت دریافت کامل و تسویه طلب'}
                    </span>
                  </span>
                  <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  className="chb-ctx-item is-reset"
                  style={{ animationDelay: '90ms' }}
                  onClick={() => {
                    setContextDebt(null)
                    void handleUnsettleDebtQuick(d.id)
                  }}
                >
                  <span className="chb-ctx-ico" aria-hidden="true">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                      <path d="M3 3v5h5" />
                    </svg>
                  </span>
                  <span className="chb-ctx-text">
                    <span className="chb-ctx-label">بازگردانی به جاری</span>
                    <span className="chb-ctx-sub">لغو وضعیت تسویه</span>
                  </span>
                  <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
              )
            ) : null}

            {!isShared ? (
              <>
                <div className="chb-ctx-divider" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="chb-ctx-item is-danger"
                  style={{ animationDelay: '125ms' }}
                  onClick={() => {
                    setContextDebt(null)
                    void handleDeleteDebt(d.id)
                  }}
                >
                  <span className="chb-ctx-ico" aria-hidden="true">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 6h18" />
                      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                    </svg>
                  </span>
                  <span className="chb-ctx-text">
                    <span className="chb-ctx-label">حذف کامل</span>
                  </span>
                  <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
              </>
            ) : null}
          </div>

          <button
            type="button"
            className="chb-ctx-close-btn"
            onClick={() => setContextDebt(null)}
          >
            بستن
          </button>
        </div>
      </div>,
      document.body,
    )
  }

  function renderChequeContextOverlay(item: Cheque) {
    const isUnissued = item.status === 'unissued'
    const display = getEffectiveChequeDisplay(item, today)
    const leafTitle = item.leafIndex ? `برگ ${toFaDigits(item.leafIndex)}` : item.bankName || 'برگ چک'
    const primaryDesc = item.party?.trim()
      ? item.party.trim()
      : isUnissued
        ? 'برگ سفید صادر نشده'
        : item.status === 'guarantee'
          ? 'چک ضمانت'
          : 'بدون نام طرف حساب'

    return createPortal(
      <div
        className="chb-ctx-overlay"
        role="presentation"
        onClick={() => setContextCheque(null)}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div
          className={`chb-ctx-card${isUnissued ? ' is-single' : ''}`}
          role="menu"
          aria-label={isUnissued ? 'صدور چک' : 'منوی عملیات چک'}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="chb-ctx-head" style={{ borderRightColor: display.color }}>
            <div className="chb-ctx-head-top">
              <span className="chb-ctx-leaf-tag">{leafTitle}</span>
              {item.serialNumber ? (
                <span className="chb-ctx-serial" dir="ltr">
                  {item.serialNumber}
                </span>
              ) : null}
              <span
                className="chb-ctx-status-pill"
                style={{
                  color: display.color,
                  background: display.bg,
                  borderColor: display.border,
                }}
              >
                {display.label}
              </span>
            </div>
            <div className="chb-ctx-head-main">
              <strong className="chb-ctx-party">{primaryDesc}</strong>
              {item.amount > 0 ? (
                <span className="chb-ctx-amount">{hideAmounts ? MASKED_AMOUNT : formatMoney(item.amount)}</span>
              ) : null}
            </div>
          </div>

          <div className="chb-ctx-list">
            {isUnissued ? (
              <button
                type="button"
                role="menuitem"
                className="chb-ctx-item is-primary"
                style={{ animationDelay: '30ms' }}
                onClick={() => {
                  setContextCheque(null)
                  setEditingCheque(item)
                  setChequeSheetOpen(true)
                }}
              >
                <span className="chb-ctx-ico" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                  </svg>
                </span>
                <span className="chb-ctx-text">
                  <span className="chb-ctx-label">صدور چک</span>
                  <span className="chb-ctx-sub">ثبت مبلغ، طرف حساب و تاریخ سررسید</span>
                </span>
                <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
            ) : (
              <>
                {CHEQUE_CONTEXT_STATUS_ACTIONS.map((st, idx) => {
                  const meta = CHEQUE_STATUS_META[st]
                  const active = item.status === st
                  return (
                    <button
                      key={st}
                      type="button"
                      role="menuitem"
                      className={`chb-ctx-item is-status is-${st}${active ? ' is-current' : ''}`}
                      style={{
                        animationDelay: `${25 + idx * 28}ms`,
                        ...(active
                          ? {
                              background: meta.bg,
                              borderColor: meta.border,
                            }
                          : undefined),
                      }}
                      onClick={() => void handleSetChequeStatus(item, st)}
                    >
                      <span
                        className="chb-ctx-ico"
                        style={{
                          color: meta.color,
                          background: meta.bg,
                          borderColor: meta.border,
                        }}
                        aria-hidden="true"
                      >
                        {renderChequeStatusSvg(st)}
                      </span>
                      <span className="chb-ctx-text">
                        <span className="chb-ctx-label" style={{ color: active ? meta.color : undefined }}>
                          {meta.shortLabel}
                        </span>
                        {active ? (
                          <span className="chb-ctx-sub">وضعیت فعلی | لمس مجدد برای بازگشت</span>
                        ) : null}
                      </span>
                      {active ? (
                        <svg className="chb-ctx-check" style={{ color: meta.color }} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M20 6 9 17l-5-5" />
                        </svg>
                      ) : (
                        <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m15 18-6-6 6-6" />
                        </svg>
                      )}
                    </button>
                  )
                })}

                <div className="chb-ctx-divider" role="separator" />

                <button
                  type="button"
                  role="menuitem"
                  className="chb-ctx-item is-edit"
                  style={{ animationDelay: '115ms' }}
                  onClick={() => {
                    setContextCheque(null)
                    setEditingCheque(item)
                    setChequeSheetOpen(true)
                  }}
                >
                  <span className="chb-ctx-ico" aria-hidden="true">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                      <path d="m15 5 4 4" />
                    </svg>
                  </span>
                  <span className="chb-ctx-text">
                    <span className="chb-ctx-label">ویرایش</span>
                  </span>
                  <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  className="chb-ctx-item is-reset"
                  style={{ animationDelay: '145ms' }}
                  onClick={() => void handleResetChequeIssue(item)}
                >
                  <span className="chb-ctx-ico" aria-hidden="true">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                      <path d="M3 3v5h5" />
                    </svg>
                  </span>
                  <span className="chb-ctx-text">
                    <span className="chb-ctx-label">حذف صدور</span>
                    <span className="chb-ctx-sub">بازگشت به برگ صادر نشده</span>
                  </span>
                  <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>

                {!item.chequeBookId ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="chb-ctx-item is-danger"
                    style={{ animationDelay: '175ms' }}
                    onClick={async () => {
                      const id = item.id
                      setContextCheque(null)
                      await handleDeleteCheque(id)
                    }}
                  >
                    <span className="chb-ctx-ico" aria-hidden="true">
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 6h18" />
                        <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                        <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                      </svg>
                    </span>
                    <span className="chb-ctx-text">
                      <span className="chb-ctx-label">حذف کامل</span>
                    </span>
                    <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m15 18-6-6 6-6" />
                    </svg>
                  </button>
                ) : null}
              </>
            )}
          </div>

          <button
            type="button"
            className="chb-ctx-close-btn"
            onClick={() => setContextCheque(null)}
          >
            بستن
          </button>
        </div>
      </div>,
      document.body,
    )
  }

  function renderBookContextOverlay(book: ChequeBook) {
    return createPortal(
      <div
        className="chb-ctx-overlay"
        role="presentation"
        onClick={() => setContextBook(null)}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div
          className="chb-ctx-card"
          role="menu"
          aria-label="منوی دسته چک"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="chb-ctx-head" style={{ borderRightColor: getChequeBookAccent(book.bankName).color }}>
            <div className="chb-ctx-head-top">
              <span className="chb-ctx-leaf-tag">دسته‌چک</span>
              <span className="chb-ctx-serial">{toFaDigits(book.leafCount)} برگ</span>
            </div>
            <div className="chb-ctx-head-main">
              <strong className="chb-ctx-party">{book.title}</strong>
              <span className="chb-ctx-amount">{book.bankName}</span>
            </div>
          </div>

          <div className="chb-ctx-list">
            <button
              type="button"
              role="menuitem"
              className="chb-ctx-item is-primary"
              style={{ animationDelay: '20ms' }}
              onClick={() => {
                setContextBook(null)
                setSelectedBookId(book.id)
                setBookLeafFilter('all')
              }}
            >
              <span className="chb-ctx-ico" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </span>
              <span className="chb-ctx-text">
                <span className="chb-ctx-label">مشاهده برگ‌های دسته‌چک</span>
                <span className="chb-ctx-sub">لیست برگ‌ها، صدور و تغییر وضعیت</span>
              </span>
              <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>

            <div className="chb-ctx-divider" role="separator" />

            <button
              type="button"
              role="menuitem"
              className="chb-ctx-item is-edit"
              style={{ animationDelay: '55ms' }}
              onClick={() => {
                setContextBook(null)
                setEditingBook(book)
                setChequeBookSheetOpen(true)
              }}
            >
              <span className="chb-ctx-ico" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                  <path d="m15 5 4 4" />
                </svg>
              </span>
              <span className="chb-ctx-text">
                <span className="chb-ctx-label">ویرایش دسته‌چک</span>
              </span>
              <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>

            <button
              type="button"
              role="menuitem"
              className="chb-ctx-item is-danger"
              style={{ animationDelay: '90ms' }}
              onClick={() => void handleDeleteBook(book)}
            >
              <span className="chb-ctx-ico" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 6h18" />
                  <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                  <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                </svg>
              </span>
              <span className="chb-ctx-text">
                <span className="chb-ctx-label">حذف دسته‌چک</span>
              </span>
              <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
          </div>

          <button
            type="button"
            className="chb-ctx-close-btn"
            onClick={() => setContextBook(null)}
          >
            بستن
          </button>
        </div>
      </div>,
      document.body,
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
      ? '＋ قسط جدید'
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

  const [hideAmounts] = useHideAmounts()
  const payableMoneyParts = hideAmounts ? { value: MASKED_AMOUNT, unit: '' } : splitMoneyText(formatMoney(totalPayablePending))
  const receivableMoneyParts = hideAmounts ? { value: MASKED_AMOUNT, unit: '' } : splitMoneyText(formatMoney(totalReceivablePending))
  const borrowedMoneyParts = hideAmounts ? { value: MASKED_AMOUNT, unit: '' } : splitMoneyText(formatMoney(totalBorrowedActive))
  const lentMoneyParts = hideAmounts ? { value: MASKED_AMOUNT, unit: '' } : splitMoneyText(formatMoney(totalLentActive))

  const isBookDetailView = activeTab === 'cheques' && chequeSubView === 'books' && Boolean(selectedBook)

  const pageTitle = isBookDetailView && selectedBook
    ? selectedBook.title
    : activeTab === 'plans'
      ? 'اقساط و وام‌ها'
      : activeTab === 'debts'
        ? 'بدهی و طلب'
        : activeTab === 'cheques'
          ? 'چک‌ها و دسته‌چک‌ها'
          : 'تعهدات'

  const maskParts = (text: string) =>
    hideAmounts ? { value: MASKED_AMOUNT, unit: '' } : splitMoneyText(text)
  const monthlyPlansParts = maskParts(formatMoney(monthlyPlansTotal))
  const selectedMonthPlansParts = maskParts(formatMoney(selectedMonthPlanStats.dueTotal))
  const activePlanIdSet = useMemo(() => new Set(activePlans.map((p) => p.id)), [activePlans])
  const allActivePlanItems = useMemo(
    () => items.filter((it) => activePlanIdSet.has(it.planId)),
    [items, activePlanIdSet],
  )
  const totalPlansInstallmentsCount = allActivePlanItems.length
  const totalPlansPaidCount = allActivePlanItems.filter((it) => it.status === 'paid').length
  const totalPlansRemainingCount = Math.max(0, totalPlansInstallmentsCount - totalPlansPaidCount)
  const overallPlansPct =
    totalPlansInstallmentsCount > 0
      ? Math.min(100, Math.round((totalPlansPaidCount / totalPlansInstallmentsCount) * 100))
      : 0
  const pendingChequesCount = activeCheques.filter((c) => c.status === 'pending').length

  return (
    <div
      className={`app-scroll page-installments ins-tone-${activeTab === 'hub' ? 'plans' : activeTab}${activeTab === 'hub' ? ' is-hub-fit' : ''}`}
      onScroll={(e) => onScroll(e.currentTarget.scrollTop > 28)}
    >
      {/* Unified Hesabyar Page Header */}
      <AppPageHeader
        title={pageTitle}
        subtitle={
          activeTab === 'hub'
            ? `${toFaDigits(activePlans.length + activeBorrowedCount + activeLentCount + activeCheques.length)} مورد فعال`
            : isBookDetailView && selectedBook
              ? selectedBook.bankName
              : undefined
        }
        onBack={
          activeTab === 'hub'
            ? undefined
            : () => {
                setBookHeaderMenuOpen(false)
                setChequeFilterMenuOpen(false)
                setDebtFilterMenuOpen(false)
                setPlanFilterMenuOpen(false)
                if (activeTab === 'cheques' && selectedBookId) {
                  setSelectedBookId(null)
                  setBookLeafFilter('all')
                  return
                }
                setActiveTab('hub')
              }
        }
        backLabel={isBookDetailView ? 'بازگشت به دسته‌چک‌ها' : 'بازگشت به صفحه تعهدات'}
        actions={
          isBookDetailView && selectedBook ? (
            <div className="home-controls-anchor">
              <button
                type="button"
                className={`hy-app-icon-btn${bookHeaderMenuOpen ? ' is-active' : ''}`}
                aria-haspopup="menu"
                aria-expanded={bookHeaderMenuOpen}
                aria-label="گزینه‌های دسته‌چک"
                onClick={() => setBookHeaderMenuOpen((v) => !v)}
              >
                <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <circle cx="5" cy="12" r="2" />
                  <circle cx="12" cy="12" r="2" />
                  <circle cx="19" cy="12" r="2" />
                </svg>
              </button>
              {bookHeaderMenuOpen ? (
                <>
                  <div className="home-controls-scrim" onClick={() => setBookHeaderMenuOpen(false)} aria-hidden="true" />
                  <div className="home-controls-popover chb-header-menu" role="menu" aria-label="عملیات دسته‌چک">
                    <button
                      type="button"
                      role="menuitem"
                      className="home-controls-item"
                      onClick={() => {
                        setBookHeaderMenuOpen(false)
                        setEditingBook(selectedBook)
                        setChequeBookSheetOpen(true)
                      }}
                    >
                      <span className="home-controls-item-label">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                        </svg>
                        <span>ویرایش دسته‌چک</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="home-controls-item is-danger"
                      onClick={() => {
                        setBookHeaderMenuOpen(false)
                        void handleDeleteBook(selectedBook)
                      }}
                    >
                      <span className="home-controls-item-label">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M3 6h18" />
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                          <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        </svg>
                        <span>حذف دسته‌چک</span>
                      </span>
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          ) : undefined
        }
      />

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
                        await respondIncomingShare(share.id, 'accept', {
                          assetKind: share.assetKind,
                          assetId: share.assetId,
                          ownerUserId: share.ownerUserId,
                        })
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
                        await respondIncomingShare(share.id, 'reject', {
                          assetKind: share.assetKind,
                          assetId: share.assetId,
                          ownerUserId: share.ownerUserId,
                        })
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
                      {toFaDigits(activePlans.length)} برنامه فعال | {toFaDigits(finished.length)} بایگانی
                    </span>
                  </div>
                </div>
                <span className="ins-hub-enter">
                  <span>مشاهده</span>
                  <AppIcon name="chevronLeft" size={16} strokeWidth={2.2} />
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
                  <span>پیشرفت کل طرح‌ها: {toFaDigits(overallPlansPct)}٪</span>
                  <span>
                    {toFaDigits(totalPlansPaidCount)} از {toFaDigits(totalPlansInstallmentsCount)} قسط
                    {totalPlansRemainingCount > 0 ? ` (${toFaDigits(totalPlansRemainingCount)} مانده)` : ''}
                  </span>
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
                      {toFaDigits(activeBorrowedCount + activeLentCount)} مورد جاری | {toFaDigits(settledDebtsCount)} تسویه
                    </span>
                  </div>
                </div>
                <span className="ins-hub-enter">
                  <span>مشاهده</span>
                  <AppIcon name="chevronLeft" size={16} strokeWidth={2.2} />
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
                      {toFaDigits(activeCheques.length)} چک جاری | {toFaDigits(chequeBooks.length)} دسته‌چک
                    </span>
                  </div>
                </div>
                <span className="ins-hub-enter">
                  <span>مشاهده</span>
                  <AppIcon name="chevronLeft" size={16} strokeWidth={2.2} />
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
        <section aria-label="اقساط و وام‌ها">
          {/* Swipeable Overview Dashboard Card (matches Home Balance card month swipe) */}
          <div
            className={`ins-overview-shell ins-overview-swipeable${isShiftedPlanMonth ? ' is-shifted' : ''}`}
            tabIndex={0}
            aria-label={`داشبورد اقساط ${selectedPlanMonthLabel}، برای ماه قبل یا بعد به چپ و راست بکشید`}
            onPointerDown={handlePlanPointerDown}
            onPointerMove={handlePlanPointerMove}
            onPointerUp={(e) => finishPlanPointer(e, false)}
            onPointerCancel={(e) => finishPlanPointer(e, true)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault()
                stepPlanMonth(-1, 'left')
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault()
                stepPlanMonth(1, 'right')
              }
            }}
          >
            <div className="ins-overview-nav-wrap">
              <button
                type="button"
                className="ins-overview-nav-btn is-prev"
                aria-label="ماه قبل"
                title="ماه قبل"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  stepPlanMonth(-1, 'left')
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>

              <div className="ins-overview-stage-clip">
                <div
                  key={`plan-ov-${planSlideAnim?.seq ?? 0}`}
                  className={`ins-overview-stage${
                    planSwipeDx
                      ? ' is-dragging'
                      : planSlideAnim
                        ? planSlideAnim.dir === 'left'
                          ? ' is-slide-from-right'
                          : ' is-slide-from-left'
                        : ''
                  }`}
                  style={planSwipeDx ? { transform: `translateX(${planSwipeDx}px)` } : undefined}
                >
                  <div className="ins-kpi-pair">
                    <div className="ins-kpi-card is-teal">
                      <div className="ins-kpi-head ins-kpi-head-spread">
                        <span className="ins-kpi-head-main">
                          <span className="ins-kpi-ico" aria-hidden="true">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                              <rect x="3" y="4" width="18" height="18" rx="3" />
                              <path d="M16 2v4M8 2v4M3 10h18" />
                            </svg>
                          </span>
                          <span>مجموع قسط ماهانه</span>
                          <em className={`home-kpi-month-inline${isShiftedPlanMonth ? ' is-shifted' : ''}`}>
                            | {selectedPlanMonthLabel}
                          </em>
                        </span>
                      </div>
                      <div className="ins-kpi-value">
                        <strong>{selectedMonthPlansParts.value}</strong>
                        {selectedMonthPlansParts.unit ? <small>{selectedMonthPlansParts.unit}</small> : null}
                      </div>
                      <span className="ins-kpi-sub">
                        {toFaDigits(selectedMonthPlanStats.duePlanCount)} مورد دارای سررسید
                      </span>
                    </div>

                    <div className={`ins-kpi-card${!isShiftedPlanMonth && totalOverduePlansCount > 0 ? ' is-rose' : ' is-emerald'}`}>
                      <div className="ins-kpi-head">
                        <span className="ins-kpi-ico" aria-hidden="true">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                            <path d="m9 11 3 3L22 4" />
                          </svg>
                        </span>
                        <span>پیشرفت تسویه {isShiftedPlanMonth ? selectedPlanMonthName : 'این ماه'}</span>
                      </div>
                      <div className="ins-kpi-value">
                        <strong>{toFaDigits(selectedMonthPlanStats.progressPct)}٪</strong>
                      </div>
                      <span className="ins-kpi-sub">
                        {toFaDigits(selectedMonthPlanStats.paidItemsCount)} از {toFaDigits(selectedMonthPlanStats.totalItemsCount)} قسط ماه
                        {totalPlansRemainingCount > 0 ? ` | کل مانده: ${toFaDigits(totalPlansRemainingCount)}` : ''}
                      </span>
                    </div>
                  </div>

                  <div className="ins-overview-progress">
                    <div className="ins-progress ins-hub-progress">
                      <span style={{ width: `${selectedMonthPlanStats.progressPct}%` }} />
                    </div>
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="ins-overview-nav-btn is-next"
                aria-label="ماه بعد"
                title="ماه بعد"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  stepPlanMonth(1, 'right')
                }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
            </div>

            <div className="hy-card-fab-row">
              <div className="ins-overview-chips">
                <span className="ins-hub-chip is-teal">ثابت: {toFaDigits(fixedPlansCount)}</span>
                <span className="ins-hub-chip is-blue">وام: {toFaDigits(loanPlansCount)}</span>
                <span className={`ins-hub-chip${totalOverduePlansCount > 0 ? ' is-rose' : ' is-muted'}`}>
                  {totalOverduePlansCount > 0 ? `${toFaDigits(totalOverduePlansCount)} معوق` : 'بدون معوق'}
                </span>
                <span className={`ins-hub-chip${selectedMonthPlanStats.settledCount > 0 ? ' is-emerald' : ' is-muted'}`}>
                  ✓ {toFaDigits(selectedMonthPlanStats.settledCount)} تسویه {isShiftedPlanMonth ? selectedPlanMonthName : 'این ماه'}
                </span>
              </div>
              <div className="ins-overview-actions">
                {isShiftedPlanMonth ? (
                  <button
                    type="button"
                    className="ins-month-reset-btn"
                    aria-label="بازگشت به ماه جاری"
                    title="بازگشت به ماه جاری"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={resetPlanMonth}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                      <path d="M3 3v5h5" />
                    </svg>
                    <span>ماه جاری</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  className="hy-card-fab-btn tone-plans"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={handlePrimaryCreate}
                >
                  {primaryCtaLabel}
                </button>
              </div>
            </div>
          </div>

          {!empty && activePlans.length > 0 ? (
            <div className="chq-toolbar-row">
              <div className="home-controls-anchor">
                <button
                  type="button"
                  className={`chq-filter-btn is-icon-only${planFilters.length > 0 || planFilterMenuOpen ? ' is-active' : ''}`}
                  aria-haspopup="menu"
                  aria-expanded={planFilterMenuOpen}
                  aria-label="فیلتر اقساط"
                  title="فیلتر اقساط"
                  onClick={() => setPlanFilterMenuOpen((v) => !v)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                  </svg>
                  {planFilters.length > 0 ? (
                    <span className="chq-filter-badge tabular-nums">{toFaDigits(planFilters.length)}</span>
                  ) : null}
                </button>

                {planFilterMenuOpen ? (
                  <>
                    <div className="home-controls-scrim" onClick={() => setPlanFilterMenuOpen(false)} aria-hidden="true" />
                    <div className="home-controls-popover chq-filter-popover" role="menu" aria-label="فیلتر سفارشی اقساط">
                      <div className="chq-filter-head">
                        <span>فیلتر سفارشی</span>
                        {planFilters.length > 0 ? (
                          <button type="button" className="chq-filter-reset" onClick={() => setPlanFilters([])}>
                            پاک کردن
                          </button>
                        ) : null}
                      </div>

                      <div className="chq-filter-group-label">نوع قسط</div>
                      {(
                        [
                          { key: 'fixed', label: 'قسط ثابت', count: fixedPlansCount, tone: '#0d9488' },
                          { key: 'loan', label: 'وام بانکی', count: loanPlansCount, tone: '#2563eb' },
                        ] as const
                      ).map((opt) => {
                        const checked = planFilters.includes(opt.key)
                        return (
                          <label key={opt.key} className={`chq-check-item${checked ? ' is-checked' : ''}`}>
                            <input type="checkbox" checked={checked} onChange={() => togglePlanFilter(opt.key)} />
                            <span className="chq-check-dot" style={{ background: opt.tone }} aria-hidden="true" />
                            <span className="chq-check-label">{opt.label}</span>
                            <span className="chq-check-count tabular-nums">{toFaDigits(opt.count)}</span>
                          </label>
                        )
                      })}

                      <div className="home-controls-divider" />
                      <div className="chq-filter-group-label">وضعیت سررسید</div>
                      {(
                        [
                          { key: 'overdue', label: 'معوق', count: overduePlansBadgeCount, tone: '#dc2626' },
                          { key: 'due-soon', label: 'به‌زودی', count: dueSoonPlansBadgeCount, tone: '#d97706' },
                          { key: 'ok', label: 'به‌روز', count: okPlansBadgeCount, tone: '#059669' },
                        ] as const
                      ).map((opt) => {
                        const checked = planFilters.includes(opt.key)
                        return (
                          <label key={opt.key} className={`chq-check-item${checked ? ' is-checked' : ''}`}>
                            <input type="checkbox" checked={checked} onChange={() => togglePlanFilter(opt.key)} />
                            <span className="chq-check-dot" style={{ background: opt.tone }} aria-hidden="true" />
                            <span className="chq-check-label">{opt.label}</span>
                            <span className="chq-check-count tabular-nums">{toFaDigits(opt.count)}</span>
                          </label>
                        )
                      })}
                    </div>
                  </>
                ) : null}
              </div>

              <SortMenuButton<'due-date' | 'overdue' | 'amount' | 'manual'>
                value={planSort}
                defaultValue="due-date"
                label="مرتب‌سازی اقساط"
                onChange={setPlanSort}
                options={[
                  { value: 'due-date', label: 'نزدیک‌ترین سررسید', tone: '#0d9488' },
                  { value: 'overdue', label: 'بیشترین معوق', tone: '#e11d48' },
                  { value: 'amount', label: 'مبلغ قسط', tone: '#2563eb' },
                  { value: 'manual', label: 'جابه‌جایی دستی', tone: '#64748b' },
                ]}
              />
            </div>
          ) : null}

          {empty ? (
            <div className="empty-state acc-empty">
              <div className="acc-empty-icon" aria-hidden="true">📅</div>
              <h3>قسطی ثبت نشده است</h3>
              <p>وام، خرید اقساطی یا اجاره را ثبت کنید تا سررسیدها در مرکز اعلان یادآوری شوند.</p>
              <button className="cta-confirm acc-empty-cta" type="button" onClick={onCreate}>
                ＋ ثبت قسط جدید
              </button>
            </div>
          ) : activePlans.length === 0 ? (
            <div className="empty-state acc-empty">
              <div className="acc-empty-icon" aria-hidden="true">📦</div>
              <h3>قسط فعالی نیست</h3>
              <p>اقساط پایان‌یافته به بایگانی منتقل شده‌اند.</p>
              <button className="cta-confirm acc-empty-cta" type="button" onClick={onCreate}>
                ＋ قسط جدید
              </button>
            </div>
          ) : filteredActivePlans.length === 0 ? (
            <div className="empty-state acc-empty">
              <p className="sheet-sub">قسطی مطابق فیلتر انتخابی یافت نشد.</p>
              {planFilters.length > 0 ? (
                <button type="button" className="ins-secondary-btn" onClick={() => setPlanFilters([])}>
                  پاک کردن فیلتر
                </button>
              ) : null}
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
                        isMenuOpen={contextPlan?.plan.id === plan.id}
                        longPressHandlers={makeLongPressHandlers(() =>
                          setContextPlan({ plan, items: planItems }),
                        )}
                        onClick={() => {
                          if (consumeSuppressedClick()) return
                          setContextPlan({ plan, items: planItems })
                        }}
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
            <span className="ins-archive-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
          </button>
        </section>
      ) : activeTab === 'debts' ? (
        /* TAB 2: DEBTS AND LENT VIEW */
        <section aria-label="بدهی و طلب">
          {/* Overview Dashboard Card with bottom-left Create Button */}
          <div className="ins-overview-shell">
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

            <div className="hy-card-fab-row">
              <div className="ins-overview-chips">
                {overdueDebtsCount > 0 ? (
                  <span className="ins-hub-chip is-rose">{toFaDigits(overdueDebtsCount)} معوق</span>
                ) : null}
                <span className="ins-hub-chip is-muted">{toFaDigits(settledDebtsCount)} تسویه‌شده</span>
              </div>
              <button
                type="button"
                className="hy-card-fab-btn tone-debts"
                onClick={handlePrimaryCreate}
              >
                {primaryCtaLabel}
              </button>
            </div>
          </div>

          {/* Custom Multi-Select Filter Popover + Sort Row */}
          {debts.length > 0 ? (
            <div className="chq-toolbar-row">
              <div className="home-controls-anchor">
                <button
                  type="button"
                  className={`chq-filter-btn is-icon-only${debtFilters.length > 0 || debtFilterMenuOpen ? ' is-active' : ''}`}
                  aria-haspopup="menu"
                  aria-expanded={debtFilterMenuOpen}
                  aria-label="فیلتر بدهی و طلب"
                  title="فیلتر بدهی و طلب"
                  onClick={() => setDebtFilterMenuOpen((v) => !v)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                  </svg>
                  {debtFilters.length > 0 ? (
                    <span className="chq-filter-badge tabular-nums">{toFaDigits(debtFilters.length)}</span>
                  ) : null}
                </button>

                {debtFilterMenuOpen ? (
                  <>
                    <div className="home-controls-scrim" onClick={() => setDebtFilterMenuOpen(false)} aria-hidden="true" />
                    <div className="home-controls-popover chq-filter-popover" role="menu" aria-label="فیلتر سفارشی بدهی و طلب">
                      <div className="chq-filter-head">
                        <span>فیلتر سفارشی</span>
                        {debtFilters.length > 0 ? (
                          <button type="button" className="chq-filter-reset" onClick={() => setDebtFilters([])}>
                            پاک کردن
                          </button>
                        ) : null}
                      </div>

                      <div className="chq-filter-group-label">نوع مورد</div>
                      {(
                        [
                          { key: 'borrowed', label: 'بدهی من', count: debts.filter((d) => d.direction === 'borrowed').length, tone: '#e11d48' },
                          { key: 'lent', label: 'طلب من', count: debts.filter((d) => d.direction === 'lent').length, tone: '#059669' },
                        ] as const
                      ).map((opt) => {
                        const checked = debtFilters.includes(opt.key)
                        return (
                          <label key={opt.key} className={`chq-check-item${checked ? ' is-checked' : ''}`}>
                            <input type="checkbox" checked={checked} onChange={() => toggleDebtFilter(opt.key)} />
                            <span className="chq-check-dot" style={{ background: opt.tone }} aria-hidden="true" />
                            <span className="chq-check-label">{opt.label}</span>
                            <span className="chq-check-count tabular-nums">{toFaDigits(opt.count)}</span>
                          </label>
                        )
                      })}

                      <div className="home-controls-divider" />
                      <div className="chq-filter-group-label">وضعیت</div>
                      {(
                        [
                          { key: 'active', label: 'جاری', count: activeBorrowedCount + activeLentCount, tone: '#7c3aed' },
                          { key: 'overdue', label: 'دارای معوق', count: overdueDebtsCount, tone: '#dc2626' },
                          { key: 'settled', label: 'تسویه‌شده', count: settledDebtsCount, tone: '#64748b' },
                        ] as const
                      ).map((opt) => {
                        const checked = debtFilters.includes(opt.key)
                        return (
                          <label key={opt.key} className={`chq-check-item${checked ? ' is-checked' : ''}`}>
                            <input type="checkbox" checked={checked} onChange={() => toggleDebtFilter(opt.key)} />
                            <span className="chq-check-dot" style={{ background: opt.tone }} aria-hidden="true" />
                            <span className="chq-check-label">{opt.label}</span>
                            <span className="chq-check-count tabular-nums">{toFaDigits(opt.count)}</span>
                          </label>
                        )
                      })}
                    </div>
                  </>
                ) : null}
              </div>

              <SortMenuButton<'due-date' | 'overdue' | 'amount' | 'manual'>
                value={debtSort}
                defaultValue="due-date"
                label="مرتب‌سازی بدهی و طلب"
                onChange={setDebtSort}
                options={[
                  { value: 'due-date', label: 'نزدیک‌ترین سررسید', tone: '#0d9488' },
                  { value: 'overdue', label: 'بیشترین معوق', tone: '#e11d48' },
                  { value: 'amount', label: 'مبلغ کل', tone: '#2563eb' },
                  { value: 'manual', label: 'جابه‌جایی دستی', tone: '#64748b' },
                ]}
              />
            </div>
          ) : null}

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
              <p className="sheet-sub">موردی مطابق فیلتر انتخابی یافت نشد.</p>
              {debtFilters.length > 0 ? (
                <button type="button" className="ins-secondary-btn" onClick={() => setDebtFilters([])}>
                  پاک کردن فیلتر
                </button>
              ) : null}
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
                const amountParts = hideAmounts
                  ? { value: MASKED_AMOUNT, unit: '' }
                  : splitMoneyText(formatMoney(isInstallmentDebt && d.status === 'active' ? remainingInst : d.amount))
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
                            if (consumeSuppressedClick()) return
                            setContextDebt(d)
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
                                    <span className="pk-debt-sync-note">| متصل به جیب</span>
                                  ) : null}
                                  {isShared ? (
                                    <span className="ins-shared-tag">
                                      مشترک | {d.ownerDisplayName || 'کاربر'}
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
                                  ? `${toFaDigits(paidInst)} از ${toFaDigits(totalInst)} قسط${nextDue ? (isDueToday ? ' | سررسید امروز' : ` | بعدی: ${formatPersianDateFull(nextDue)}`) : ''}`
                                  : d.dueDate
                                    ? isDueToday
                                      ? `سررسید امروز | ${formatPersianDateFull(d.dueDate)}`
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
                                      <span>{formatPersianDateFull(item.dueDate)} | {hideAmounts ? MASKED_AMOUNT : formatMoney(item.amount)}</span>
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
          {/* Clean mode switcher (hidden inside chequebook detail) */}
          {!isBookDetailView ? (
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
                  onClick={() => {
                    setChequeSubView('books')
                    setChequeFilterMenuOpen(false)
                  }}
                >
                  دسته‌چک‌ها ({toFaDigits(chequeBooks.length)})
                </button>
              </div>
            </div>
          ) : null}

          {chequeSubView === 'books' ? (
            selectedBook ? (
              /* ── CHEQUEBOOK DETAIL VIEW (AT-A-GLANCE LEAF LIST) ── */
              (() => {
                const accent = getChequeBookAccent(selectedBook.bankName)
                const stats = getChequeBookStats(selectedBookLeaves)
                const firstSerial = selectedBookLeaves[0]?.serialNumber ?? selectedBook.startSerial
                const lastSerial = selectedBookLeaves[selectedBookLeaves.length - 1]?.serialNumber ?? selectedBook.startSerial
                const heroStatusFilters: Array<{ key: ChequeStatus; icon: string; label: string; count: number }> = [
                  { key: 'cleared', icon: '✅', label: 'پاس‌شده', count: stats.cleared },
                  { key: 'guarantee', icon: '🛡️', label: 'ضمانت', count: stats.guarantee },
                  { key: 'pending', icon: '⏳', label: 'در جریان', count: stats.pending },
                  { key: 'bounced', icon: '⚠️', label: 'برگشتی', count: stats.bounced },
                  { key: 'cancelled', icon: '🚫', label: 'ابطال', count: stats.cancelled },
                  { key: 'unissued', icon: '📄', label: 'صادر نشده', count: stats.unissued },
                ]
                return (
                  <div className="chb-detail-wrap">
                    {/* Vibrant Chequebook Hero with Interactive Filter Stat Chips */}
                    <div className="chb-hero-card" style={{ background: accent.gradient }}>
                      <div className="chb-hero-top">
                        <div>
                          <div className="chb-hero-title">{selectedBook.title}</div>
                          <div className="chb-hero-sub">
                            {selectedBook.bankName} | سریال{' '}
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

                      <div
                        className={`chb-hero-stats${bookLeafFilter !== 'all' ? ' has-filter' : ''}`}
                        role="group"
                        aria-label="فیلتر برگ‌ها بر اساس وضعیت"
                      >
                        {heroStatusFilters.map((item) => {
                          const isActive = bookLeafFilter === item.key
                          return (
                            <button
                              key={item.key}
                              type="button"
                              aria-pressed={isActive}
                              className={`chb-hero-stat-btn${isActive ? ' is-active' : ''}`}
                              onClick={() =>
                                setBookLeafFilter((prev) => (prev === item.key ? 'all' : item.key))
                              }
                            >
                              {item.icon} {item.label}: {toFaDigits(item.count)}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div className="ins-hint-line chb-detail-hint">
                      <span>برای صدور، ویرایش یا تغییر وضعیت هر برگ، روی آن کلیک کنید.</span>
                      {bookLeafFilter !== 'all' ? (
                        <button
                          type="button"
                          className="chb-clear-filter-btn"
                          onClick={() => setBookLeafFilter('all')}
                        >
                          نمایش همه
                        </button>
                      ) : null}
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
                                role="button"
                                tabIndex={0}
                                style={{
                                  background: isUnissued ? undefined : display.cardBg,
                                  borderColor: display.border,
                                  borderRightColor: display.color,
                                  cursor: 'pointer',
                                }}
                                onClick={() => setContextCheque((prev) => (prev?.id === leaf.id ? null : leaf))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault()
                                    setContextCheque((prev) => (prev?.id === leaf.id ? null : leaf))
                                  }
                                }}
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
                                    <span className="chb-leaf-note"> | {shortDesc}</span>
                                  </div>
                                </div>

                                <div className="chb-leaf-side">
                                  {leaf.amount > 0 ? (
                                    <div
                                      className={`chb-leaf-amount ${
                                        leaf.direction === 'receivable' ? 'up' : 'down'
                                      }`}
                                    >
                                      {hideAmounts ? MASKED_AMOUNT : formatMoney(leaf.amount)}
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
                <div className="ins-overview-shell">
                  <div className="ins-books-summary-row">
                    <div className="ins-books-summary-info">
                      <strong>{toFaDigits(chequeBooks.length)} دسته‌چک فعال</strong>
                      <span>
                        {toFaDigits(cheques.filter((c) => Boolean(c.chequeBookId) && c.status === 'unissued').length)} برگ صادر نشده آماده مصرف
                      </span>
                    </div>
                    <button
                      type="button"
                      className="hy-card-fab-btn tone-cheques"
                      onClick={() => {
                        setEditingBook(undefined)
                        setChequeBookSheetOpen(true)
                      }}
                    >
                      ＋ دسته‌چک
                    </button>
                  </div>
                </div>
                <div className="ins-hint-line">
                  برای مشاهده برگ‌ها، ویرایش یا حذف دسته‌چک، روی آن کلیک کنید.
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
                          onClick={() => {
                            setContextBook((prev) => (prev?.id === book.id ? null : book))
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              setContextBook((prev) => (prev?.id === book.id ? null : book))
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
                      </div>
                    )
                  })}
                </div>
              </>
            )
          ) : (
            /* ── SINGLE CHEQUES LIST VIEW ── */
            <div>
              {/* Overview Dashboard Card with bottom-left Create Button */}
              <div className="ins-overview-shell">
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

                <div className="hy-card-fab-row">
                  <div className="ins-overview-chips">
                    <span className="ins-hub-chip is-muted">{toFaDigits(pendingChequesCount)} در جریان</span>
                    <span className="ins-hub-chip is-muted">{toFaDigits(clearedCheques.length)} پاس‌شده</span>
                  </div>
                  <button
                    type="button"
                    className="hy-card-fab-btn tone-cheques"
                    onClick={() => {
                      setEditingCheque(undefined)
                      setChequeSheetOpen(true)
                    }}
                  >
                    ＋ ثبت چک
                  </button>
                </div>
              </div>

              {/* Custom Multi-Select Filter Popover + Sort Row */}
              <div className="chq-toolbar-row">
                <div className="home-controls-anchor">
                  <button
                    type="button"
                    className={`chq-filter-btn is-icon-only${chequeFilters.length > 0 || chequeFilterMenuOpen ? ' is-active' : ''}`}
                    aria-haspopup="menu"
                    aria-expanded={chequeFilterMenuOpen}
                    aria-label="فیلتر چک‌ها"
                    title="فیلتر چک‌ها"
                    onClick={() => setChequeFilterMenuOpen((v) => !v)}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                    </svg>
                    {chequeFilters.length > 0 ? (
                      <span className="chq-filter-badge tabular-nums">{toFaDigits(chequeFilters.length)}</span>
                    ) : null}
                  </button>

                  {chequeFilterMenuOpen ? (
                    <>
                      <div className="home-controls-scrim" onClick={() => setChequeFilterMenuOpen(false)} aria-hidden="true" />
                      <div className="home-controls-popover chq-filter-popover" role="menu" aria-label="فیلتر سفارشی چک‌ها">
                        <div className="chq-filter-head">
                          <span>فیلتر سفارشی</span>
                          {chequeFilters.length > 0 ? (
                            <button
                              type="button"
                              className="chq-filter-reset"
                              onClick={() => setChequeFilters([])}
                            >
                              پاک کردن
                            </button>
                          ) : null}
                        </div>

                        <div className="chq-filter-group-label">جهت چک</div>
                        {(
                          [
                            { key: 'payable', label: 'پرداختی', count: activeCheques.filter((c) => c.direction === 'payable').length, tone: '#e11d48' },
                            { key: 'receivable', label: 'دریافتی', count: activeCheques.filter((c) => c.direction === 'receivable').length, tone: '#059669' },
                          ] as const
                        ).map((opt) => {
                          const checked = chequeFilters.includes(opt.key)
                          return (
                            <label key={opt.key} className={`chq-check-item${checked ? ' is-checked' : ''}`}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleChequeFilter(opt.key)}
                              />
                              <span className="chq-check-dot" style={{ background: opt.tone }} aria-hidden="true" />
                              <span className="chq-check-label">{opt.label}</span>
                              <span className="chq-check-count tabular-nums">{toFaDigits(opt.count)}</span>
                            </label>
                          )
                        })}

                        <div className="home-controls-divider" />
                        <div className="chq-filter-group-label">وضعیت چک</div>
                        {(
                          [
                            { key: 'pending', label: 'در جریان', count: pendingStatusCheques.length, tone: '#0284c7' },
                            { key: 'due', label: 'سررسید شده', count: dueCheques.length, tone: '#dc2626' },
                            { key: 'guarantee', label: 'ضمانت', count: guaranteeCheques.length, tone: CHEQUE_STATUS_META.guarantee.color },
                            { key: 'bounced', label: 'برگشتی', count: bouncedCheques.length, tone: CHEQUE_STATUS_META.bounced.color },
                            { key: 'cancelled', label: 'ابطال', count: cancelledCheques.length, tone: CHEQUE_STATUS_META.cancelled.color },
                            { key: 'cleared', label: 'پاس‌شده', count: clearedCheques.length, tone: CHEQUE_STATUS_META.cleared.color },
                          ] as const
                        ).map((opt) => {
                          const checked = chequeFilters.includes(opt.key)
                          return (
                            <label key={opt.key} className={`chq-check-item${checked ? ' is-checked' : ''}`}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleChequeFilter(opt.key)}
                              />
                              <span className="chq-check-dot" style={{ background: opt.tone }} aria-hidden="true" />
                              <span className="chq-check-label">{opt.label}</span>
                              <span className="chq-check-count tabular-nums">{toFaDigits(opt.count)}</span>
                            </label>
                          )
                        })}
                      </div>
                    </>
                  ) : null}
                </div>

                {issuedCheques.length > 0 ? (
                  <SortMenuButton<'due-date' | 'overdue' | 'amount' | 'manual'>
                    value={chequeSort}
                    defaultValue="due-date"
                    label="مرتب‌سازی چک‌ها"
                    onChange={setChequeSort}
                    options={[
                      { value: 'due-date', label: 'نزدیک‌ترین سررسید', tone: '#0d9488' },
                      { value: 'overdue', label: 'بیشترین معوق', tone: '#e11d48' },
                      { value: 'amount', label: 'مبلغ چک', tone: '#2563eb' },
                      { value: 'manual', label: 'جابه‌جایی دستی', tone: '#64748b' },
                    ]}
                  />
                ) : null}
              </div>

              {issuedCheques.length === 0 ? (
                <div className="empty-state acc-empty">
                  <div className="acc-empty-icon" aria-hidden="true">🧾</div>
                  <h3>چکی ثبت نشده است</h3>
                  <p>برای شروع، اولین چک پرداختی، دریافتی یا ضمانت را ثبت کنید.</p>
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
                </div>
              ) : sortedCheques.length === 0 ? (
                <div className="empty-state acc-empty">
                  <p className="sheet-sub">
                    {chequeFilters.includes('cleared') && chequeFilters.length === 1
                      ? 'هنوز چکی به عنوان پاس‌شده ثبت نشده است.'
                      : 'چکی مطابق فیلتر انتخابی یافت نشد.'}
                  </p>
                  {chequeFilters.length > 0 ? (
                    <button
                      type="button"
                      className="ins-secondary-btn"
                      onClick={() => setChequeFilters([])}
                    >
                      نمایش همه چک‌های جاری
                    </button>
                  ) : null}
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
                    const moneyParts =
                      c.amount > 0
                        ? hideAmounts
                          ? { value: MASKED_AMOUNT, unit: '' }
                          : splitMoneyText(formatMoney(c.amount))
                        : null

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
                                cursor: 'pointer',
                              }}
                              onClick={() => {
                                if (isShared) {
                                  setSelectedSharedAsset({ kind: 'cheque', cheque: c })
                                } else {
                                  setContextCheque((prev) => (prev?.id === c.id ? null : c))
                                }
                              }}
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
                                          مشترک | {c.ownerDisplayName || 'کاربر'}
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
                                      ? <span style={{ color: display.color, fontWeight: 800 }}>{display.label} | {formatPersianDateFull(c.dueDate)}</span>
                                      : c.dueDate
                                        ? `سررسید: ${formatPersianDateFull(c.dueDate)}`
                                        : 'بدون تاریخ سررسید'}
                                  {c.sayadId ? ` | صیاد ${toFaDigits(c.sayadId.slice(-4))}` : ''}
                                  {linkedBook ? ` | ${linkedBook.title}` : ''}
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

                              {c.note ? (
                                <div className="ins-item-note">
                                  {c.note.trim().startsWith('بابت') ? c.note.trim() : `بابت: ${c.note.trim()}`}
                                </div>
                              ) : null}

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

      {/* Full-screen dimmed vertical context menu overlay for cheques, chequebooks & installment plans */}
      {contextCheque ? renderChequeContextOverlay(contextCheque) : null}
      {contextBook && !contextCheque ? renderBookContextOverlay(contextBook) : null}
      {contextPlan && !contextCheque && !contextBook
        ? renderPlanContextOverlay(contextPlan.plan, contextPlan.items)
        : null}
      {contextDebt && !contextCheque && !contextBook && !contextPlan
        ? renderDebtContextOverlay(contextDebt)
        : null}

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
  longPressHandlers,
  isMenuOpen,
}: {
  plan: InstallmentPlan
  items: InstallmentItem[]
  today: string
  onClick: () => void
  onInspectShare?: (plan: InstallmentPlan, items: InstallmentItem[]) => void
  longPressHandlers?: {
    onPointerDown: (e: React.PointerEvent) => void
    onPointerMove: (e: React.PointerEvent) => void
    onPointerUp: () => void
    onPointerCancel: () => void
    onPointerLeave: () => void
    onContextMenu: (e: React.MouseEvent) => void
  }
  isMenuOpen?: boolean
}) {
  const actions = useUiActions()
  const { formatMoney } = useExtras()
  const [hideAmounts] = useHideAmounts()
  const isShared = isIncomingSharedAsset(plan, getStableUserId())
  const paid = paidCount(items, today)
  const overdue = overdueCount(items, today)
  const badge = plan.status === 'completed' ? 'ok' : planBadge(items, today)
  const next = items
    .filter((i) => i.status !== 'paid' && !i.transactionId)
    .sort((a, b) => a.index - b.index)[0]
  const isDueToday = plan.status === 'active' && overdue === 0 && Boolean(next && next.dueDate === today)
  const percent = plan.totalCount > 0 ? Math.round((paid / plan.totalCount) * 100) : 0
  const moneyParts = hideAmounts
    ? { value: MASKED_AMOUNT, unit: '' }
    : splitMoneyText(formatMoney(plan.installmentAmount))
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
        className={`ins-item-card ins-plan-card ${statusTone}${isMenuOpen ? ' is-menu-open' : ''}`}
        role="button"
        tabIndex={0}
        {...longPressHandlers}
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
              <span className="ins-shared-tag">مشترک | {plan.ownerDisplayName || 'کاربر'}</span>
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
                    ? `سررسید امروز | ${formatPersianDateFull(next.dueDate)}`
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
