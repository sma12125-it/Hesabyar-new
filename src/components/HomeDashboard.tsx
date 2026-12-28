import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { JALALI_MONTHS, isoToJalali } from '../lib/jalaali'
import {
  buildCategoryMonthlyOverview,
  getCategoryMonthTransactions,
  stepJalaliMonth,
  type MonthlyCategoryPoint,
  type MonthlyObligationPoint,
} from '../lib/dashboardChart'
import {
  buildMonthlyObligationsYearSeries,
  computeKpiInflowsSummary,
  computeMonthlyObligationsSummary,
  isDefaultObligationSources,
  kpiInflowLabel,
  monthlyObligationLabel,
  useKpiInflowSources,
  useKpiObligationSources,
  useMonthlyObligationSources,
} from '../lib/monthlyObligations'
import { MonthlyObligationFilterButton } from './MonthlyObligationFilterButton'
import { KpiLayoutSheet } from './KpiLayoutSheet'
import {
  DEFAULT_KPI_LAYOUT,
  KPI_CARD_META,
  loadKpiLayout,
  placeKpiCardRelative,
  saveKpiLayout,
  type KpiCardId,
  type KpiDropZone,
  type KpiLayoutConfig,
} from '../lib/kpiLayout'
import { categoriesFor } from '../lib/categories'
import {
  DEFAULT_WIDGET_ORDER,
  WIDGET_META_MAP,
  addWidgetToDashboard,
  insertWidgetAt,
  loadDashboardWidgets,
  moveWidgetByStep,
  removeWidgetFromDashboard,
  saveDashboardWidgets,
  type DashboardWidgetId,
} from '../lib/dashboardWidgets'
import { debtNextDueDate, debtRemainingAmount, isDebtInstallmentMode } from '../lib/debts'
import { expenseByCategory, lastJalaliMonths, monthKey, monthTotals, monthlySeries, spentInCategory } from '../lib/reports'
import { formatPersianDate, formatPersianDateFull, formatRelativeFromIso } from '../lib/dates'
import { homeInstallmentHints } from '../lib/installments'
import { todayIso, compareIso } from '../lib/iso'
import { toFaDigits } from '../lib/money'
import { txTitle, visibleLedger } from './TxRow'
import { useUiActions } from './UiActions'
import { useExtras } from '../store/Extras'
import { useSmsDrafts } from '../lib/sms/useSmsDrafts'
import { useStore } from '../store/Store'
import { WidgetGallerySheet, WidgetMiniPreview } from './WidgetGallerySheet'

function percent(part: number, whole: number) {
  if (whole <= 0) return 0
  return Math.max(0, Math.round((part / whole) * 100))
}

type CashflowPeriod = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'sixMonths' | 'yearly' | 'custom'
type ObligationChartMode = 'monthly' | 'overall'

type FloatingDragState = {
  source: 'gallery' | 'reorder'
  id: DashboardWidgetId
  pointerId: number
  x: number
  y: number
  insertIndex: number
  originIndex?: number
}

type WidgetSlotMetric = {
  id: DashboardWidgetId
  midDocY: number
}

type KpiDragState = {
  cardId: KpiCardId
  pointerId: number
  x: number
  y: number
  targetCardId: KpiCardId | null
  zone: KpiDropZone | null
}

const KPI_DROP_ZONE_LABELS: Record<KpiDropZone, string> = {
  right: 'کنار راست (۲‌ستونه)',
  left: 'کنار چپ (۲‌ستونه)',
  center: 'ادغام (سوایپی)',
  top: 'ردیف جدا بالا',
  bottom: 'ردیف جدا پایین',
}

export function HomeDashboard({
  onAll,
  hideAmounts: hideAmountsProp,
  editMode: editModeProp,
  setEditMode: setEditModeProp,
  galleryOpen: galleryOpenProp,
  setGalleryOpen: setGalleryOpenProp,
}: {
  onAll: () => void
  hideAmounts?: boolean
  editMode?: boolean
  setEditMode?: (next: boolean | ((prev: boolean) => boolean)) => void
  galleryOpen?: boolean
  setGalleryOpen?: (next: boolean | ((prev: boolean) => boolean)) => void
}) {
  const { transactions, accounts, plans, items, customCategories, activeAccounts } = useStore()
  const { budgets, formatMoney, cheques, debts, currencyUnit, unitLabel } = useExtras()
  const [localHideAmounts] = useState<boolean>(() => {
    try {
      const saved = sessionStorage.getItem('hy_session_hide_amounts')
      return saved === null ? true : saved === '1'
    } catch {
      return true
    }
  })
  const hideAmounts = hideAmountsProp ?? localHideAmounts
  const [showMonthFlowDetail, setShowMonthFlowDetail] = useState(false)
  const [kpiObligationSources, setKpiObligationSources] = useKpiObligationSources()
  const [kpiInflowSources, setKpiInflowSources] = useKpiInflowSources()
  const [obligationSources, setObligationSources] = useMonthlyObligationSources()
  const [kpiLayout, setKpiLayout] = useState<KpiLayoutConfig>(() => loadKpiLayout())
  const [kpiLayoutOpen, setKpiLayoutOpen] = useState(false)
  const [kpiEditMode, setKpiEditMode] = useState(false)
  const [kpiDrag, setKpiDrag] = useState<KpiDragState | null>(null)
  const kpiEditModeRef = useRef(kpiEditMode)
  kpiEditModeRef.current = kpiEditMode
  const kpiDragRef = useRef<KpiDragState | null>(null)
  const kpiHoldRef = useRef<{
    cardId: KpiCardId
    pointerId: number
    startX: number
    startY: number
    timer: number
  } | null>(null)
  const kpiSlotRefs = useRef<Partial<Record<string, HTMLDivElement | null>>>({})
  const kpiSuppressClickRef = useRef(false)
  const [slotSlideMap, setSlotSlideMap] = useState<Record<string, number>>({})
  const [slotSwipe, setSlotSwipe] = useState<{ slotKey: string; dx: number } | null>(null)
  const slotSwipeRef = useRef<{
    slotKey: string
    pointerId: number
    startX: number
    startY: number
    swiping: boolean
    captured: boolean
  } | null>(null)
  const slotSuppressClickRef = useRef(false)
  const [flowMonthOffset, setFlowMonthOffset] = useState(0)
  const [flowSwipeDx, setFlowSwipeDx] = useState(0)
  const [flowSlideAnim, setFlowSlideAnim] = useState<{ seq: number; dir: 'left' | 'right' } | null>(null)
  const flowSwipeRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    swiping: boolean
    captured: boolean
  } | null>(null)
  const flowSuppressClickRef = useRef(false)

  // Keep KPI layout synced with remote cloud filter updates
  useEffect(() => {
    const syncPrefs = () => {
      setKpiLayout(loadKpiLayout())
    }
    window.addEventListener('hy-filters-updated', syncPrefs)
    window.addEventListener('storage', syncPrefs)
    return () => {
      window.removeEventListener('hy-filters-updated', syncPrefs)
      window.removeEventListener('storage', syncPrefs)
    }
  }, [])

  const updateKpiLayout = useCallback((next: KpiLayoutConfig) => {
    const saved = saveKpiLayout(next)
    setKpiLayout(saved)
    setSlotSlideMap({})
  }, [])

  // Auto-advance swipeable KPI slots (cards.length > 1) every 60 seconds when idle
  useEffect(() => {
    if (slotSwipe || kpiEditMode || kpiDrag) return
    const timer = window.setInterval(() => {
      setSlotSlideMap((prev) => {
        const next: Record<string, number> = { ...prev }
        let changed = false
        for (const row of kpiLayout) {
          row.slots.forEach((slot, sIdx) => {
            if (slot.cards.length > 1) {
              const key = `${row.id}::${sIdx}`
              next[key] = ((prev[key] ?? 0) + 1) % slot.cards.length
              changed = true
            }
          })
        }
        return changed ? next : prev
      })
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [kpiLayout, slotSwipe, kpiEditMode, kpiDrag])

  const clearKpiHold = useCallback(() => {
    if (kpiHoldRef.current) {
      window.clearTimeout(kpiHoldRef.current.timer)
      kpiHoldRef.current = null
    }
  }, [])

  const hitTestKpiDrop = useCallback(
    (clientX: number, clientY: number, draggedCardId: KpiCardId): { targetCardId: KpiCardId; zone: KpiDropZone } | null => {
      for (const el of Object.values(kpiSlotRefs.current)) {
        if (!el) continue
        const targetCardId = el.dataset.activeCardId as KpiCardId | undefined
        if (!targetCardId || targetCardId === draggedCardId) continue
        const rect = el.getBoundingClientRect()
        if (
          clientX >= rect.left - 4 &&
          clientX <= rect.right + 4 &&
          clientY >= rect.top - 4 &&
          clientY <= rect.bottom + 4
        ) {
          const relX = (clientX - rect.left) / Math.max(1, rect.width)
          const relY = (clientY - rect.top) / Math.max(1, rect.height)
          if (relX < 0.28) return { targetCardId, zone: 'left' }
          if (relX > 0.72) return { targetCardId, zone: 'right' }
          if (relY < 0.22) return { targetCardId, zone: 'top' }
          if (relY > 0.78) return { targetCardId, zone: 'bottom' }
          return { targetCardId, zone: 'center' }
        }
      }
      return null
    },
    [],
  )

  const beginKpiDrag = useCallback(
    (cardId: KpiCardId, pointerId: number, clientX: number, clientY: number) => {
      clearKpiHold()
      setKpiEditMode(true)
      kpiSuppressClickRef.current = true
      const hit = hitTestKpiDrop(clientX, clientY, cardId)
      const next: KpiDragState = {
        cardId,
        pointerId,
        x: clientX,
        y: clientY,
        targetCardId: hit?.targetCardId ?? null,
        zone: hit?.zone ?? null,
      }
      kpiDragRef.current = next
      setKpiDrag(next)
      if (typeof document !== 'undefined') {
        document.body.classList.add('hy-widget-dragging')
      }
      try {
        navigator.vibrate?.(18)
      } catch {
        // ignore unsupported vibrate
      }
    },
    [clearKpiHold, hitTestKpiDrop],
  )

  const cancelKpiDrag = useCallback(() => {
    clearKpiHold()
    kpiDragRef.current = null
    setKpiDrag(null)
    if (typeof document !== 'undefined') {
      document.body.classList.remove('hy-widget-dragging')
    }
  }, [clearKpiHold])

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const hold = kpiHoldRef.current
      if (hold && hold.pointerId === e.pointerId && !kpiDragRef.current) {
        const dx = e.clientX - hold.startX
        const dy = e.clientY - hold.startY
        if (Math.hypot(dx, dy) > 5) {
          clearKpiHold()
        }
      }
      const drag = kpiDragRef.current
      if (!drag || drag.pointerId !== e.pointerId) return
      e.preventDefault()
      const hit = hitTestKpiDrop(e.clientX, e.clientY, drag.cardId)
      const next: KpiDragState = {
        ...drag,
        x: e.clientX,
        y: e.clientY,
        targetCardId: hit?.targetCardId ?? null,
        zone: hit?.zone ?? null,
      }
      kpiDragRef.current = next
      setKpiDrag(next)
    }

    const onTouchMove = (e: TouchEvent) => {
      if (kpiDragRef.current) {
        e.preventDefault()
      }
    }

    const onUp = (e: PointerEvent) => {
      const hold = kpiHoldRef.current
      if (hold && hold.pointerId === e.pointerId) {
        clearKpiHold()
      }
      const drag = kpiDragRef.current
      if (!drag || drag.pointerId !== e.pointerId) return
      if (drag.targetCardId && drag.zone) {
        updateKpiLayout(placeKpiCardRelative(kpiLayout, drag.cardId, drag.targetCardId, drag.zone))
      }
      cancelKpiDrag()
      window.setTimeout(() => {
        kpiSuppressClickRef.current = false
      }, 120)
    }

    const onCancel = (e: PointerEvent) => {
      const hold = kpiHoldRef.current
      if (hold && hold.pointerId === e.pointerId) {
        clearKpiHold()
      }
      const drag = kpiDragRef.current
      if (drag && drag.pointerId === e.pointerId) {
        cancelKpiDrag()
        kpiSuppressClickRef.current = false
      }
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (kpiDragRef.current) cancelKpiDrag()
        else if (kpiEditModeRef.current) setKpiEditMode(false)
      }
    }

    window.addEventListener('pointermove', onMove, { passive: false, capture: true })
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('pointerup', onUp, { capture: true })
    window.addEventListener('pointercancel', onCancel, { capture: true })
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointermove', onMove, { capture: true })
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('pointerup', onUp, { capture: true })
      window.removeEventListener('pointercancel', onCancel, { capture: true })
      window.removeEventListener('keydown', onKey)
    }
  }, [cancelKpiDrag, clearKpiHold, hitTestKpiDrop, kpiLayout, updateKpiLayout])

  const startKpiCardPointerDown = (e: ReactPointerEvent<HTMLDivElement>, cardId: KpiCardId) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    if (editModeRef.current || kpiDragRef.current) return
    // Only drag-rearrange KPI cards when already inside KPI edit mode so swipes always switch cards cleanly.
    if (!kpiEditModeRef.current) return
    const target = e.target as HTMLElement | null
    if (target?.closest('.home-asset-dot') || target?.closest('.home-kpi-reset-btn') || target?.closest('.chq-filter-btn')) {
      return
    }
    e.stopPropagation()
    const { pointerId, clientX, clientY } = e
    const delay = 120
    clearKpiHold()
    kpiHoldRef.current = {
      cardId,
      pointerId,
      startX: clientX,
      startY: clientY,
      timer: window.setTimeout(() => {
        if (!kpiHoldRef.current || kpiHoldRef.current.pointerId !== pointerId) return
        slotSwipeRef.current = null
        setSlotSwipe(null)
        flowSwipeRef.current = null
        setFlowSwipeDx(0)
        beginKpiDrag(cardId, pointerId, clientX, clientY)
      }, delay),
    }
  }
  const [showAllObligations, setShowAllObligations] = useState(false)
  const [cashflowPeriod, setCashflowPeriod] = useState<CashflowPeriod>('sixMonths')
  const [customStart, setCustomStart] = useState<number>(1)
  const [localEditMode, setLocalEditMode] = useState(false)
  const [localGalleryOpen, setLocalGalleryOpen] = useState(false)
  const editMode = editModeProp ?? localEditMode
  const setEditMode = setEditModeProp ?? setLocalEditMode
  const galleryOpen = galleryOpenProp ?? localGalleryOpen
  const setGalleryOpen = setGalleryOpenProp ?? setLocalGalleryOpen
  const [widgetOrder, setWidgetOrder] = useState<DashboardWidgetId[]>(() => loadDashboardWidgets())
  const [removingId, setRemovingId] = useState<DashboardWidgetId | null>(null)
  const [enteringId, setEnteringId] = useState<DashboardWidgetId | null>(null)
  const [settlingId, setSettlingId] = useState<DashboardWidgetId | null>(null)
  const [floatingDrag, setFloatingDrag] = useState<FloatingDragState | null>(null)

  const widgetRefs = useRef<Partial<Record<DashboardWidgetId, HTMLDivElement | null>>>({})
  const prevRectsRef = useRef<Map<DashboardWidgetId, number>>(new Map())
  const pendingHoldRef = useRef<{
    id: DashboardWidgetId
    startX: number
    startY: number
    pointerId: number
    holdTimer: number
  } | null>(null)
  const floatingDragRef = useRef<FloatingDragState | null>(null)
  const slotMetricsRef = useRef<WidgetSlotMetric[]>([])
  const lastPointerYRef = useRef<number>(0)
  const autoScrollRafRef = useRef<number | null>(null)
  const autoScrollSpeedRef = useRef<number>(0)
  const settleTimerRef = useRef<number | null>(null)
  const orderRef = useRef<DashboardWidgetId[]>(widgetOrder)
  const editModeRef = useRef<boolean>(editMode)
  orderRef.current = widgetOrder
  editModeRef.current = editMode

  const actions = useUiActions()
  const navigate = useNavigate()
  const today = todayIso()
  const month = monthKey(today) ?? ''
  const jalali = isoToJalali(today)
  const currentJalaliYear = jalali?.jy ?? 1405
  const currentJalaliMonth = jalali?.jm ?? 1

  const [customEnd, setCustomEnd] = useState<number>(() => currentJalaliMonth)
  const [chartYear, setChartYear] = useState<number>(currentJalaliYear)
  const [chartMonth, setChartMonth] = useState<number>(currentJalaliMonth)
  const [chartMode, setChartMode] = useState<ObligationChartMode>('monthly')

  const [catChartIds, setCatChartIds] = useState<string[]>(() => {
    try {
      const multi = localStorage.getItem('hy_cat_chart_ids')
      if (multi) {
        const parsed = JSON.parse(multi)
        if (Array.isArray(parsed)) {
          const clean = parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
          if (clean.length > 0) return Array.from(new Set(clean))
        }
      }
      const legacy = localStorage.getItem('hy_cat_chart_id')
      return legacy ? [legacy] : ['food']
    } catch {
      return ['food']
    }
  })
  const [catChartYear, setCatChartYear] = useState<number>(currentJalaliYear)
  const [catChartMonth, setCatChartMonth] = useState<number>(currentJalaliMonth)
  const [catDetailOpen, setCatDetailOpen] = useState(false)
  const [catMenuOpen, setCatMenuOpen] = useState(false)
  const [catOpenGroup, setCatOpenGroup] = useState<'expense' | 'income' | null>('income')
  const catMenuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!catMenuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (catMenuRef.current && !catMenuRef.current.contains(e.target as Node)) {
        setCatMenuOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCatMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [catMenuOpen])

  const getScrollContainer = useCallback(() => {
    return (
      document.querySelector<HTMLElement>('.home-scroll-body') ??
      document.querySelector<HTMLElement>('.app-scroll.page-home')
    )
  }, [])

  const captureSlotMetrics = useCallback(() => {
    const scroller = getScrollContainer()
    const scrollTop = scroller?.scrollTop ?? 0
    const metrics: WidgetSlotMetric[] = []
    for (const id of orderRef.current) {
      const el = widgetRefs.current[id]
      if (!el) continue
      const rect = el.getBoundingClientRect()
      metrics.push({ id, midDocY: rect.top + rect.height / 2 + scrollTop })
    }
    slotMetricsRef.current = metrics
  }, [getScrollContainer])

  const computeInsertIndex = useCallback((clientY: number) => {
    const currentOrder = orderRef.current
    if (currentOrder.length === 0) return 0
    const metrics = slotMetricsRef.current
    if (metrics.length > 0) {
      const scrollTop = getScrollContainer()?.scrollTop ?? 0
      const pointerDocY = clientY + scrollTop
      for (const metric of metrics) {
        if (pointerDocY < metric.midDocY) {
          const idx = currentOrder.indexOf(metric.id)
          if (idx >= 0) return idx
        }
      }
      return currentOrder.length
    }
    for (let i = 0; i < currentOrder.length; i++) {
      const id = currentOrder[i]!
      const el = widgetRefs.current[id]
      if (!el) continue
      const rect = el.getBoundingClientRect()
      const mid = rect.top + rect.height / 2
      if (clientY < mid) return i
    }
    return currentOrder.length
  }, [getScrollContainer])

  const stopAutoScroll = useCallback(() => {
    autoScrollSpeedRef.current = 0
    if (autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current)
      autoScrollRafRef.current = null
    }
  }, [])

  const updateAutoScroll = useCallback((clientY: number) => {
    const scroller = getScrollContainer()
    if (!scroller) {
      stopAutoScroll()
      return
    }
    const rect = scroller.getBoundingClientRect()
    const zone = 88
    let speed = 0
    if (clientY < rect.top + zone) {
      const ratio = Math.min(1, (rect.top + zone - clientY) / zone)
      speed = -Math.round(5 + ratio * 13)
    } else if (clientY > rect.bottom - zone) {
      const ratio = Math.min(1, (clientY - (rect.bottom - zone)) / zone)
      speed = Math.round(5 + ratio * 13)
    }
    autoScrollSpeedRef.current = speed
    if (speed !== 0 && autoScrollRafRef.current === null) {
      const tick = () => {
        const s = autoScrollSpeedRef.current
        const el = getScrollContainer()
        if (s === 0 || !el) {
          autoScrollRafRef.current = null
          return
        }
        const prevScroll = el.scrollTop
        el.scrollTop += s
        // Recompute drop target continuously as page scrolls under a stationary finger
        const fl = floatingDragRef.current
        if (fl && el.scrollTop !== prevScroll) {
          const nextIdx = computeInsertIndex(lastPointerYRef.current)
          if (nextIdx !== fl.insertIndex) {
            const nextFl = { ...fl, insertIndex: nextIdx }
            floatingDragRef.current = nextFl
            setFloatingDrag(nextFl)
          }
        }
        autoScrollRafRef.current = window.requestAnimationFrame(tick)
      }
      autoScrollRafRef.current = window.requestAnimationFrame(tick)
    } else if (speed === 0) {
      stopAutoScroll()
    }
  }, [computeInsertIndex, getScrollContainer, stopAutoScroll])

  const captureRects = useCallback(() => {
    const map = new Map<DashboardWidgetId, number>()
    for (const id of orderRef.current) {
      const el = widgetRefs.current[id]
      if (el) map.set(id, el.getBoundingClientRect().top)
    }
    prevRectsRef.current = map
  }, [])

  const updateOrder = useCallback((next: DashboardWidgetId[]) => {
    captureRects()
    setWidgetOrder(next)
    saveDashboardWidgets(next)
  }, [captureRects])

  // Smooth FLIP spring slide whenever siblings reorder
  useLayoutEffect(() => {
    const prev = prevRectsRef.current
    if (prev.size === 0) return
    prevRectsRef.current = new Map()
    for (const id of widgetOrder) {
      const el = widgetRefs.current[id]
      const prevTop = prev.get(id)
      if (!el || prevTop === undefined) continue
      const nextTop = el.getBoundingClientRect().top
      const delta = prevTop - nextTop
      if (Math.abs(delta) < 1) continue
      el.style.transition = 'none'
      el.style.transform = `translate3d(0, ${delta}px, 0)`
      void el.offsetHeight
      el.style.transition = 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)'
      el.style.transform = 'translate3d(0, 0, 0)'
      const clear = () => {
        el.style.transition = ''
        el.style.transform = ''
      }
      el.addEventListener('transitionend', clear, { once: true })
    }
  }, [widgetOrder])

  const clearPendingHold = useCallback(() => {
    const hold = pendingHoldRef.current
    if (hold) {
      window.clearTimeout(hold.holdTimer)
      pendingHoldRef.current = null
    }
  }, [])

  const cancelFloatingDrag = useCallback(() => {
    clearPendingHold()
    floatingDragRef.current = null
    slotMetricsRef.current = []
    setFloatingDrag(null)
    stopAutoScroll()
    if (typeof document !== 'undefined') {
      document.body.classList.remove('hy-widget-dragging')
    }
  }, [clearPendingHold, stopAutoScroll])

  const beginFloatingDrag = useCallback((
    source: 'gallery' | 'reorder',
    id: DashboardWidgetId,
    pointerId: number,
    clientX: number,
    clientY: number,
  ) => {
    clearPendingHold()
    const enteringEdit = !editModeRef.current
    if (source === 'gallery') {
      setGalleryOpen(false)
    }
    if (enteringEdit) {
      setEditMode(true)
      setCatDetailOpen(false)
    }
    captureSlotMetrics()
    lastPointerYRef.current = clientY
    const originIndex = source === 'reorder' ? orderRef.current.indexOf(id) : undefined
    const insertIndex = computeInsertIndex(clientY)
    const state: FloatingDragState = {
      source,
      id,
      pointerId,
      x: clientX,
      y: clientY,
      insertIndex,
      originIndex: originIndex !== undefined && originIndex >= 0 ? originIndex : undefined,
    }
    floatingDragRef.current = state
    setFloatingDrag(state)
    if (enteringEdit) {
      window.requestAnimationFrame(() => {
        if (!floatingDragRef.current || floatingDragRef.current.pointerId !== pointerId) return
        captureSlotMetrics()
        const refreshed = computeInsertIndex(lastPointerYRef.current)
        if (refreshed !== floatingDragRef.current.insertIndex) {
          const nextFl = { ...floatingDragRef.current, insertIndex: refreshed }
          floatingDragRef.current = nextFl
          setFloatingDrag(nextFl)
        }
      })
    }
    if (typeof document !== 'undefined') {
      document.body.classList.add('hy-widget-dragging')
    }
    try {
      navigator.vibrate?.(18)
    } catch {
      // ignore unsupported vibrate
    }
  }, [captureSlotMetrics, clearPendingHold, computeInsertIndex])

  // Unified window pointer + touchmove tracking for smooth floating add & reorder
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const fl = floatingDragRef.current
      if (fl && e.pointerId === fl.pointerId) {
        e.preventDefault()
        lastPointerYRef.current = e.clientY
        updateAutoScroll(e.clientY)
        const insertIndex = computeInsertIndex(e.clientY)
        const nextFl: FloatingDragState = { ...fl, x: e.clientX, y: e.clientY, insertIndex }
        floatingDragRef.current = nextFl
        setFloatingDrag(nextFl)
        return
      }

      const hold = pendingHoldRef.current
      if (!hold || e.pointerId !== hold.pointerId) return
      const dx = e.clientX - hold.startX
      const dy = e.clientY - hold.startY
      if (Math.hypot(dx, dy) > 8) {
        // User is scrolling — cancel hold so native scroll runs uninterrupted
        clearPendingHold()
      }
    }

    const onTouchMove = (e: TouchEvent) => {
      // Prevent iOS/Android from aborting an active floating drag to scroll the viewport
      if (floatingDragRef.current) {
        e.preventDefault()
      }
    }

    const onUp = (e: PointerEvent) => {
      const fl = floatingDragRef.current
      if (fl && e.pointerId === fl.pointerId) {
        const finalIndex = computeInsertIndex(e.clientY)
        const currentOrder = orderRef.current
        const { source, id, originIndex } = fl
        cancelFloatingDrag()

        if (source === 'gallery') {
          const next = insertWidgetAt(currentOrder, id, finalIndex)
          updateOrder(next)
          setEnteringId(id)
          try {
            navigator.vibrate?.(16)
          } catch {
            // ignore
          }
          window.setTimeout(() => {
            setEnteringId((cur) => (cur === id ? null : cur))
          }, 560)
          return
        }

        // Reorder existing widget: adjust for removal shift when moving downward
        const fromIdx = originIndex ?? currentOrder.indexOf(id)
        if (fromIdx < 0) return
        const targetIdx = finalIndex > fromIdx ? finalIndex - 1 : finalIndex
        if (targetIdx !== fromIdx) {
          const next = insertWidgetAt(currentOrder, id, targetIdx)
          updateOrder(next)
          try {
            navigator.vibrate?.(16)
          } catch {
            // ignore
          }
        }
        setSettlingId(id)
        if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current)
        settleTimerRef.current = window.setTimeout(() => {
          setSettlingId((cur) => (cur === id ? null : cur))
          settleTimerRef.current = null
        }, 380)
        return
      }

      const hold = pendingHoldRef.current
      if (hold && e.pointerId === hold.pointerId) {
        clearPendingHold()
      }
    }

    const onCancel = (e: PointerEvent) => {
      const fl = floatingDragRef.current
      if (fl && e.pointerId === fl.pointerId) {
        cancelFloatingDrag()
        return
      }
      const hold = pendingHoldRef.current
      if (hold && e.pointerId === hold.pointerId) {
        clearPendingHold()
      }
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && floatingDragRef.current) {
        cancelFloatingDrag()
      }
    }

    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey)
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current)
        settleTimerRef.current = null
      }
      cancelFloatingDrag()
    }
  }, [cancelFloatingDrag, clearPendingHold, computeInsertIndex, updateAutoScroll, updateOrder])

  const startWidgetDragImmediate = (e: ReactPointerEvent<HTMLButtonElement>, id: DashboardWidgetId) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    if (removingId || floatingDragRef.current) return
    e.stopPropagation()
    e.preventDefault()
    beginFloatingDrag('reorder', id, e.pointerId, e.clientX, e.clientY)
  }

  const startWidgetPointerDown = (e: ReactPointerEvent<HTMLDivElement>, id: DashboardWidgetId) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    const target = e.target as HTMLElement | null
    if (target?.closest('.widget-remove-btn') || target?.closest('.widget-drag-handle')) return
    if (removingId || floatingDragRef.current) return

    const alreadyEditing = editModeRef.current
    const holdDelay = alreadyEditing ? 220 : 450
    const { pointerId, clientX, clientY } = e

    clearPendingHold()
    pendingHoldRef.current = {
      id,
      startX: clientX,
      startY: clientY,
      pointerId,
      holdTimer: window.setTimeout(() => {
        if (!pendingHoldRef.current || pendingHoldRef.current.pointerId !== pointerId) return
        beginFloatingDrag('reorder', id, pointerId, clientX, clientY)
      }, holdDelay),
    }
  }

  const handleStartFloatingAdd = useCallback((id: DashboardWidgetId, pointerId: number, clientX: number, clientY: number) => {
    beginFloatingDrag('gallery', id, pointerId, clientX, clientY)
  }, [beginFloatingDrag])

  const handleWidgetKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>, id: DashboardWidgetId) => {
    if (!editMode) return
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      updateOrder(moveWidgetByStep(widgetOrder, id, -1))
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      updateOrder(moveWidgetByStep(widgetOrder, id, 1))
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      handleRemoveWidget(id)
    }
  }

  const handleRemoveWidget = (id: DashboardWidgetId) => {
    if (removingId) return
    setRemovingId(id)
    try {
      navigator.vibrate?.(12)
    } catch {
      // ignore unsupported vibrate
    }
    window.setTimeout(() => {
      updateOrder(removeWidgetFromDashboard(orderRef.current, id))
      setRemovingId(null)
    }, 220)
  }

  const handleAddWidgetEnd = (id: DashboardWidgetId) => {
    if (orderRef.current.includes(id)) return
    const next = addWidgetToDashboard(orderRef.current, id)
    updateOrder(next)
    setEnteringId(id)
    window.setTimeout(() => {
      widgetRefs.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 60)
    window.setTimeout(() => {
      setEnteringId((cur) => (cur === id ? null : cur))
    }, 560)
  }

  const resetLayout = () => {
    updateOrder([...DEFAULT_WIDGET_ORDER])
  }

  const cashAccounts = useMemo(
    () => activeAccounts.filter((a) => (a.classification ?? 'cash') === 'cash'),
    [activeAccounts],
  )
  const creditAccounts = useMemo(
    () => activeAccounts.filter((a) => a.classification === 'credit'),
    [activeAccounts],
  )
  const investmentAccounts = useMemo(
    () => activeAccounts.filter((a) => a.classification === 'investment'),
    [activeAccounts],
  )

  const cashBalance = useMemo(() => cashAccounts.reduce((sum, a) => sum + a.balance, 0), [cashAccounts])
  const creditBalance = useMemo(() => creditAccounts.reduce((sum, a) => sum + a.balance, 0), [creditAccounts])
  const investmentBalance = useMemo(
    () => investmentAccounts.reduce((sum, a) => sum + a.balance, 0),
    [investmentAccounts],
  )

  const totals = monthTotals(transactions, month)
  const baseMonthlySeries = monthlySeries(transactions, today).map((point) => ({
    ...point,
    label: JALALI_MONTHS[Number(point.label) - 1] ?? point.label,
  }))

  const activeSeries = useMemo(() => {
    if (cashflowPeriod === 'daily') {
      const days: Array<{ label: string; income: number; expense: number }> = []
      for (let i = 6; i >= 0; i--) {
        const d = new Date()
        d.setDate(d.getDate() - i)
        const iso = d.toISOString().slice(0, 10)
        const j = isoToJalali(iso)
        let income = 0
        let expense = 0
        for (const tx of transactions) {
          if (tx.date === iso) {
            if (tx.kind === 'income') income += tx.amount
            if (tx.kind === 'expense') expense += tx.amount
          }
        }
        days.push({
          label: j ? `${toFaDigits(j.jd)} ${JALALI_MONTHS[j.jm - 1]?.slice(0, 3)}` : iso.slice(5),
          income,
          expense,
        })
      }
      return days
    }

    if (cashflowPeriod === 'weekly') {
      const weeks: Array<{ label: string; income: number; expense: number }> = []
      for (let i = 3; i >= 0; i--) {
        const dEnd = new Date()
        dEnd.setDate(dEnd.getDate() - i * 7)
        const dStart = new Date(dEnd)
        dStart.setDate(dStart.getDate() - 6)
        const isoStart = dStart.toISOString().slice(0, 10)
        const isoEnd = dEnd.toISOString().slice(0, 10)
        let income = 0
        let expense = 0
        for (const tx of transactions) {
          if (tx.date >= isoStart && tx.date <= isoEnd) {
            if (tx.kind === 'income') income += tx.amount
            if (tx.kind === 'expense') expense += tx.amount
          }
        }
        weeks.push({
          label: `هفته ${toFaDigits(4 - i)}`,
          income,
          expense,
        })
      }
      return weeks
    }

    if (cashflowPeriod === 'monthly') {
      const keys = lastJalaliMonths(today, 3)
      return keys.map((key) => {
        let income = 0
        let expense = 0
        for (const tx of transactions) {
          if (monthKey(tx.date) === key) {
            if (tx.kind === 'income') income += tx.amount
            if (tx.kind === 'expense') expense += tx.amount
          }
        }
        const [, m] = key.split('-')
        const monthNum = Number(m)
        return {
          label: JALALI_MONTHS[monthNum - 1] ?? key,
          income,
          expense,
        }
      })
    }

    if (cashflowPeriod === 'quarterly') {
      const keys = lastJalaliMonths(today, 4)
      return keys.map((key) => {
        let income = 0
        let expense = 0
        for (const tx of transactions) {
          if (monthKey(tx.date) === key) {
            if (tx.kind === 'income') income += tx.amount
            if (tx.kind === 'expense') expense += tx.amount
          }
        }
        const [, m] = key.split('-')
        const monthNum = Number(m)
        return {
          label: JALALI_MONTHS[monthNum - 1] ?? key,
          income,
          expense,
        }
      })
    }

    if (cashflowPeriod === 'yearly') {
      const keys = lastJalaliMonths(today, 12)
      return keys.map((key) => {
        let income = 0
        let expense = 0
        for (const tx of transactions) {
          if (monthKey(tx.date) === key) {
            if (tx.kind === 'income') income += tx.amount
            if (tx.kind === 'expense') expense += tx.amount
          }
        }
        const [, m] = key.split('-')
        const monthNum = Number(m)
        return {
          label: JALALI_MONTHS[monthNum - 1]?.slice(0, 3) ?? key,
          income,
          expense,
        }
      })
    }

    if (cashflowPeriod === 'custom') {
      const curYear = jalali ? jalali.jy : 1403
      const s = Math.min(customStart, customEnd)
      const e = Math.max(customStart, customEnd)
      const list: Array<{ label: string; income: number; expense: number }> = []
      for (let m = s; m <= e; m++) {
        const key = `${curYear}-${String(m).padStart(2, '0')}`
        let income = 0
        let expense = 0
        for (const tx of transactions) {
          if (monthKey(tx.date) === key) {
            if (tx.kind === 'income') income += tx.amount
            if (tx.kind === 'expense') expense += tx.amount
          }
        }
        list.push({
          label: JALALI_MONTHS[m - 1] ?? String(m),
          income,
          expense,
        })
      }
      return list.length > 0 ? list : baseMonthlySeries
    }

    return baseMonthlySeries
  }, [cashflowPeriod, customStart, customEnd, transactions, today, jalali, baseMonthlySeries])

  const yearOptions = useMemo(() => {
    const years = new Set<number>([currentJalaliYear - 1, currentJalaliYear, currentJalaliYear + 1, chartYear, catChartYear])
    for (const item of items) {
      const j = isoToJalali(item.dueDate)
      if (j) years.add(j.jy)
    }
    for (const debt of debts) {
      if (debt.dueDate) {
        const j = isoToJalali(debt.dueDate)
        if (j) years.add(j.jy)
      }
      for (const di of debt.installments ?? []) {
        const j = isoToJalali(di.dueDate)
        if (j) years.add(j.jy)
      }
    }
    for (const tx of transactions) {
      const j = isoToJalali(tx.date)
      if (j) years.add(j.jy)
    }
    return Array.from(years).sort((a, b) => a - b)
  }, [currentJalaliYear, chartYear, catChartYear, items, debts, transactions])

  const expenseCategories = useMemo(() => categoriesFor('expense', customCategories), [customCategories])
  const incomeCategories = useMemo(() => categoriesFor('income', customCategories), [customCategories])

  const selectedChartGroup = useMemo(() => {
    const incSelected = incomeCategories.filter((c) => catChartIds.includes(c.id))
    const expSelected = expenseCategories.filter((c) => catChartIds.includes(c.id))
    if (incSelected.length > 0) {
      return {
        categories: incSelected,
        ids: incSelected.map((c) => c.id),
        kind: 'income' as const,
      }
    }
    if (expSelected.length > 0) {
      return {
        categories: expSelected,
        ids: expSelected.map((c) => c.id),
        kind: 'expense' as const,
      }
    }
    const fallback = expenseCategories[0] ?? {
      id: 'food',
      name: 'خوراک و سوپرمارکت',
      icon: '🛒',
      kind: 'expense' as const,
    }
    return {
      categories: [fallback],
      ids: [fallback.id],
      kind: 'expense' as const,
    }
  }, [catChartIds, expenseCategories, incomeCategories])

  const persistCatChartIds = (nextIds: string[]) => {
    setCatChartIds(nextIds)
    try {
      localStorage.setItem('hy_cat_chart_ids', JSON.stringify(nextIds))
      if (nextIds[0]) localStorage.setItem('hy_cat_chart_id', nextIds[0])
    } catch {
      // ignore storage errors
    }
  }

  const handleToggleChartCategory = (id: string, kind: 'income' | 'expense') => {
    // Switching kind resets selection so income and expense comparisons stay cleanly separated
    if (selectedChartGroup.kind !== kind) {
      persistCatChartIds([id])
      return
    }
    const current = selectedChartGroup.ids
    if (current.includes(id)) {
      if (current.length <= 1) return
      persistCatChartIds(current.filter((item) => item !== id))
    } else {
      persistCatChartIds([...current, id])
    }
  }

  const categoryOverview = useMemo(
    () =>
      buildCategoryMonthlyOverview(
        catChartYear,
        catChartMonth,
        selectedChartGroup.ids,
        selectedChartGroup.kind,
        transactions,
      ),
    [catChartYear, catChartMonth, selectedChartGroup, transactions],
  )

  const categoryMonthTxs = useMemo(
    () =>
      getCategoryMonthTransactions(
        catChartYear,
        catChartMonth,
        selectedChartGroup.ids,
        selectedChartGroup.kind,
        transactions,
      ),
    [catChartYear, catChartMonth, selectedChartGroup, transactions],
  )

  const obligationOverview = useMemo(
    () =>
      buildMonthlyObligationsYearSeries({
        selectedYear: chartYear,
        selectedMonth: chartMonth,
        sources: obligationSources,
        plans,
        items,
        debts,
        cheques,
      }),
    [chartYear, chartMonth, obligationSources, plans, items, debts, cheques],
  )

  const bars = expenseByCategory(transactions, month, customCategories).slice(0, 5)
  const incomeCount = transactions.filter((tx) => tx.kind === 'income' && monthKey(tx.date) === month).length
  const budgetLimit = budgets.reduce((sum, budget) => sum + budget.monthlyLimit, 0)
  const budgetSpent = budgets.reduce((sum, budget) => sum + spentInCategory(transactions, month, budget.categoryId), 0)
  const usingBudget = budgetLimit > 0
  const ringSpent = usingBudget ? budgetSpent : totals.expense
  const ringLimit = usingBudget ? budgetLimit : totals.income
  const ringRatio = Math.min(100, percent(ringSpent, ringLimit))
  const ringLeft = Math.max(ringLimit - ringSpent, 0)
  const hints = homeInstallmentHints(plans, items, today)

  const obligations = useMemo(() => {
    const list: Array<{
      id: string
      title: string
      subtitle: string
      amount: number
      dueDate: string
      isOverdue: boolean
      badge: string
      badgeClass: string
    }> = []

    for (const hint of hints) {
      const isDueToday = hint.kind !== 'overdue' && compareIso(hint.item.dueDate, today) === 0
      list.push({
        id: `hint-${hint.plan.id}-${hint.item.id}`,
        title: `قسط ${hint.plan.name}`,
        subtitle: isDueToday
          ? `سررسید شده (امروز) · ${formatPersianDateFull(hint.item.dueDate)}`
          : `موعد قسط: ${formatPersianDateFull(hint.item.dueDate)}`,
        amount: hint.item.amount || hint.plan.installmentAmount,
        dueDate: hint.item.dueDate,
        isOverdue: hint.kind === 'overdue',
        badge: hint.kind === 'overdue' ? 'معوق' : isDueToday ? 'سررسید امروز' : 'نزدیک',
        badgeClass: hint.kind === 'overdue' ? 'overdue' : isDueToday ? 'due-today' : 'pending',
      })
    }

    for (const c of cheques.filter((c) => c.status === 'pending' && Boolean(c.dueDate))) {
      const isOverdue = compareIso(c.dueDate, today) < 0
      const isDueToday = compareIso(c.dueDate, today) === 0
      list.push({
        id: `cheque-${c.id}`,
        title: `چک ${c.bankName} (${c.direction === 'payable' ? 'صادره / پرداختی' : 'دریافتی'})`,
        subtitle: isDueToday
          ? `طرف‌حساب: ${c.party || 'نامشخص'} · سررسید شده (امروز)`
          : `طرف‌حساب: ${c.party || 'نامشخص'} · سررسید ${formatPersianDateFull(c.dueDate)}`,
        amount: c.amount,
        dueDate: c.dueDate,
        isOverdue,
        badge: isOverdue ? 'سررسید گذشته' : isDueToday ? 'سررسید امروز' : 'در جریان وصول',
        badgeClass: isOverdue ? 'overdue' : isDueToday ? 'due-today' : 'pending',
      })
    }

    for (const d of debts.filter((d) => d.status === 'active')) {
      const nextDue = debtNextDueDate(d)
      const isOverdue = Boolean(nextDue && compareIso(nextDue, today) < 0)
      const isDueToday = Boolean(nextDue && compareIso(nextDue, today) === 0)
      const instLabel = isDebtInstallmentMode(d) && d.installments?.length ? ' (اقساطی)' : ''
      list.push({
        id: `debt-${d.id}`,
        title: `${d.direction === 'borrowed' ? 'بدهی من به' : 'طلب من از'} ${d.party}${instLabel}`,
        subtitle: nextDue
          ? isDueToday
            ? `سررسید شده (امروز) · ${formatPersianDateFull(nextDue)}`
            : `سررسید: ${formatPersianDateFull(nextDue)}`
          : 'بدون تاریخ سررسید',
        amount: debtRemainingAmount(d),
        dueDate: nextDue || '9999',
        isOverdue,
        badge: isDueToday ? 'سررسید امروز' : d.direction === 'borrowed' ? 'بدهی' : 'طلب',
        badgeClass: isDueToday ? 'due-today' : d.direction === 'borrowed' ? 'overdue' : 'ok',
      })
    }

    return list.sort((a, b) => compareIso(a.dueDate, b.dueDate))
  }, [hints, cheques, debts, today])

  const { pending } = useSmsDrafts()
  const recent = visibleLedger(transactions).slice(0, 4)
  const chartMax = Math.max(1, ...activeSeries.flatMap((point) => [point.income, point.expense]))

  const formatHomeDigits = (value: number): string => {
    const rounded = Math.round(value * 10) / 10
    const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
    return toFaDigits(text).replace('.', '\u066b')
  }
  const splitHomeCompact = (amt: number, withSign = true): { num: string; unit: string } => {
    const isToman = currencyUnit === 'IRT'
    const value = isToman ? amt / 10 : amt
    const abs = Math.abs(value)
    const sign = withSign && value < 0 ? '−' : ''
    const u = isToman ? 'تومان' : 'ریال'
    if (abs >= 1_000_000_000) return { num: `${sign}${formatHomeDigits(abs / 1_000_000_000)}`, unit: `میلیارد ${u}` }
    if (abs >= 1_000_000) return { num: `${sign}${formatHomeDigits(abs / 1_000_000)}`, unit: `میلیون ${u}` }
    if (abs >= 1_000) return { num: `${sign}${formatHomeDigits(abs / 1_000)}`, unit: `هزار ${u}` }
    return { num: `${sign}${Math.trunc(abs).toLocaleString('fa-IR')}`, unit: u }
  }
  const formatHomeCompactText = (amt: number, withSign = true): string => {
    const { num, unit } = splitHomeCompact(amt, withSign)
    const isolatedNum = num.startsWith('−') ? `\u2066${num}\u2069` : num
    return `${isolatedNum} ${unit}`
  }
  const displayMoney = (amt: number, withSign = true) => {
    if (hideAmounts) return '••••••'
    const { num, unit } = splitHomeCompact(amt, withSign)
    return (
      <span className="hm-money">
        <bdi className="hm-num" dir="ltr">{num}</bdi>
        <small className="hm-unit">{unit}</small>
      </span>
    )
  }
  const displayMoneyAbs = (amt: number) => displayMoney(amt, false)

  const renderWidget = (id: DashboardWidgetId) => {
    switch (id) {
      case 'kpis': {
        const flowDate = stepJalaliMonth(currentJalaliYear, currentJalaliMonth, flowMonthOffset)
        const flowKey = `${flowDate.year}-${String(flowDate.month).padStart(2, '0')}`
        const flowTotals = flowMonthOffset === 0 ? totals : monthTotals(transactions, flowKey)
        const flowHasActivity =
          flowMonthOffset === 0
            ? incomeCount > 0 || totals.expense > 0
            : transactions.some(
                (tx) => (tx.kind === 'income' || tx.kind === 'expense') && monthKey(tx.date) === flowKey,
              )
        const flowMonthName = JALALI_MONTHS[flowDate.month - 1] ?? ''
        const flowMonthYearText =
          flowDate.year === currentJalaliYear ? flowMonthName : `${flowMonthName} ${toFaDigits(flowDate.year)}`
        const flowMonthLabel = flowMonthOffset === 0 ? 'این ماه' : flowMonthYearText

        // Gross & Net Assets with selected inflow sources (receivables & receivable cheques)
        // and selected outflow obligations (without double-counting paid linked transactions).
        const monthOblSummary = computeMonthlyObligationsSummary({
          flowKey,
          sources: kpiObligationSources,
          plans,
          items,
          debts,
          cheques,
        })
        const monthInflowSummary = computeKpiInflowsSummary({
          flowKey,
          sources: kpiInflowSources,
          debts,
          cheques,
        })

        let baseIncomeExclLinked = 0
        let otherExpensesExclLinked = 0
        for (const tx of transactions) {
          if (monthKey(tx.date) !== flowKey) continue
          const amt = Math.max(0, Number(tx.amount) || 0)
          if (tx.kind === 'income') {
            if (!monthInflowSummary.linkedReceivedTxIds.has(tx.id)) {
              baseIncomeExclLinked += amt
            }
          } else if (tx.kind === 'expense') {
            const isLinkedObligation =
              monthOblSummary.linkedPaidTxIds.has(tx.id) ||
              (tx.installmentItemId ? monthOblSummary.linkedInstallmentItemIds.has(tx.installmentItemId) : false)
            if (!isLinkedObligation) {
              otherExpensesExclLinked += amt
            }
          }
        }

        const selectedObligationsTotal = monthOblSummary.total
        const selectedInflowsTotal = monthInflowSummary.total
        const obligationSourceTitle = monthlyObligationLabel(kpiObligationSources)
        const inflowSourceTitle = kpiInflowLabel(kpiInflowSources)
        const grossAssets = baseIncomeExclLinked + selectedInflowsTotal
        const totalDeductions = otherExpensesExclLinked + selectedObligationsTotal
        const netAssets = grossAssets - totalDeductions
        const hasAssetsData = flowHasActivity || selectedInflowsTotal > 0 || selectedObligationsTotal > 0
        const isNetPositive = netAssets >= 0

        const ringPctRaw =
          grossAssets > 0
            ? Math.round((totalDeductions / grossAssets) * 100)
            : totalDeductions > 0
              ? 100
              : 0
        const ringPctClamped = Math.max(0, Math.min(100, ringPctRaw))
        const ringRadius = 24
        const ringCirc = 2 * Math.PI * ringRadius
        const ringOffset = ringCirc * (1 - ringPctClamped / 100)
        const ringColor =
          !hasAssetsData
            ? 'rgba(148, 163, 184, 0.45)'
            : ringPctRaw >= 100
              ? 'var(--hy-expense)'
              : ringPctRaw >= 80
                ? '#f59e0b'
                : 'var(--hy-income)'
        const isLongPct = ringPctRaw > 999
        const pctLabel = hideAmounts ? '•' : isLongPct ? '۹۹۹+٪' : `${toFaDigits(ringPctRaw)}٪`
        const isSurplus = hasAssetsData ? isNetPositive : flowTotals.net >= 0

        const stepFlowMonth = (delta: number, dir: 'left' | 'right') => {
          setFlowMonthOffset((o) => o + delta)
          setFlowSlideAnim((prev) => ({ seq: (prev?.seq ?? 0) + 1, dir }))
        }

        const handleFlowPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
          if (editModeRef.current) return
          if (e.button !== 0 && e.pointerType === 'mouse') return
          e.stopPropagation()
          flowSwipeRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            swiping: false,
            captured: false,
          }
        }

        const handleFlowPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
          const st = flowSwipeRef.current
          if (!st || st.pointerId !== e.pointerId) return
          const dx = e.clientX - st.startX
          const dy = e.clientY - st.startY
          if (!st.swiping) {
            if (Math.hypot(dx, dy) > 5) {
              clearKpiHold()
            }
            if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
              flowSwipeRef.current = null
              setFlowSwipeDx(0)
              return
            }
            if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
              st.swiping = true
              clearKpiHold()
              e.stopPropagation()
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
          e.stopPropagation()
          setFlowSwipeDx(Math.max(-30, Math.min(30, dx)))
        }

        const finishFlowPointer = (e: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
          const st = flowSwipeRef.current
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
          flowSwipeRef.current = null
          setFlowSwipeDx(0)
          if (wasSwiping) {
            e.stopPropagation()
            flowSuppressClickRef.current = true
            window.setTimeout(() => {
              flowSuppressClickRef.current = false
            }, 260)
            if (!cancelled) {
              // RTL timeline: right side = previous month, left side = next month
              if (dx <= -32) {
                stepFlowMonth(-1, 'left')
              } else if (dx >= 32) {
                stepFlowMonth(1, 'right')
              }
            }
          }
        }

        const frontSlideClass = flowSlideAnim
          ? flowSlideAnim.dir === 'left'
            ? ' is-slide-from-right'
            : ' is-slide-from-left'
          : ''
        const backSlideClass = flowSlideAnim
          ? flowSlideAnim.dir === 'left'
            ? ' is-slide-from-left'
            : ' is-slide-from-right'
          : ''
        const stageSeqKey = flowSlideAnim?.seq ?? 0

        const isShiftedFlowMonth = flowMonthOffset !== 0
        const resetFlowMonth = (e: ReactMouseEvent<HTMLButtonElement>) => {
          e.stopPropagation()
          const dir: 'left' | 'right' = flowMonthOffset > 0 ? 'left' : 'right'
          setFlowMonthOffset(0)
          setFlowSlideAnim((prev) => ({ seq: (prev?.seq ?? 0) + 1, dir }))
        }
        const renderResetMonthBtn = () =>
          isShiftedFlowMonth ? (
            <button
              type="button"
              className="home-kpi-reset-btn"
              aria-label="بازگشت به ماه جاری"
              title="بازگشت به ماه جاری"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={resetFlowMonth}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="4" width="18" height="17" rx="3" />
                <path d="M16 2v4M8 2v4M3 9.5h18" />
                <circle cx="12" cy="15" r="1.6" fill="currentColor" stroke="none" />
              </svg>
            </button>
          ) : null

        const assetCardMap: Record<
          Exclude<KpiCardId, 'balance'>,
          { key: string; cls: string; label: string; value: React.ReactNode; sub: string; icon: React.ReactNode }
        > = {
          cash: {
            key: 'cash',
            cls: 'is-cash',
            label: 'نقدینگی در دسترس',
            value: displayMoney(cashBalance),
            sub: `${toFaDigits(cashAccounts.length)} حساب بانکی و نقدی`,
            icon: (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
                <path d="M16 14h2" />
              </svg>
            ),
          },
          credit: {
            key: 'credit',
            cls: 'is-credit',
            label: 'اعتبار خرید',
            value: displayMoney(creditBalance),
            sub: `${toFaDigits(creditAccounts.length)} حساب اعتباری`,
            icon: (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="5" width="20" height="14" rx="2" />
                <path d="M2 10h20" />
              </svg>
            ),
          },
          savings: {
            key: 'savings',
            cls: 'is-invest',
            label: 'پس‌انداز و سرمایه',
            value: displayMoney(investmentBalance),
            sub: `${toFaDigits(investmentAccounts.length)} صندوق / سپرده`,
            icon: (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
                <polyline points="16 7 22 7 22 13" />
              </svg>
            ),
          },
        }

        const makeSlotHandlers = (slotKey: string, count: number) => ({
          onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
            if (editModeRef.current || count <= 1) return
            if (e.button !== 0 && e.pointerType === 'mouse') return
            e.stopPropagation()
            slotSwipeRef.current = {
              slotKey,
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              swiping: false,
              captured: false,
            }
          },
          onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
            const st = slotSwipeRef.current
            if (!st || st.slotKey !== slotKey || st.pointerId !== e.pointerId) return
            const dx = e.clientX - st.startX
            const dy = e.clientY - st.startY
            if (!st.swiping) {
              if (Math.hypot(dx, dy) > 5) {
                clearKpiHold()
              }
              if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
                slotSwipeRef.current = null
                setSlotSwipe(null)
                return
              }
              if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
                st.swiping = true
                clearKpiHold()
                e.stopPropagation()
                if (!st.captured) {
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    st.captured = true
                  } catch {
                    // ignore
                  }
                }
              } else {
                return
              }
            }
            e.stopPropagation()
            setSlotSwipe({ slotKey, dx: Math.max(-44, Math.min(44, dx)) })
          },
          finish: (e: ReactPointerEvent<HTMLDivElement>, cancelled = false) => {
            const st = slotSwipeRef.current
            if (!st || st.slotKey !== slotKey || st.pointerId !== e.pointerId) return
            const dx = e.clientX - st.startX
            const wasSwiping = st.swiping
            if (st.captured) {
              try {
                e.currentTarget.releasePointerCapture(e.pointerId)
              } catch {
                // ignore
              }
            }
            slotSwipeRef.current = null
            setSlotSwipe(null)
            if (wasSwiping && !cancelled) {
              slotSuppressClickRef.current = true
              e.stopPropagation()
              if (dx <= -32) {
                setSlotSlideMap((prev) => ({ ...prev, [slotKey]: ((prev[slotKey] ?? 0) + 1) % count }))
              } else if (dx >= 32) {
                setSlotSlideMap((prev) => ({ ...prev, [slotKey]: ((prev[slotKey] ?? 0) - 1 + count) % count }))
              }
            }
          },
        })

        const renderBalanceCard = (isCompactSlot: boolean, allowMonthSwipe: boolean) => (
          <div
            className={`home-kpi-flip-wrap${isCompactSlot ? ' is-compact-slot' : ' is-full-row'}${isShiftedFlowMonth ? ' is-shifted' : ''}`}
            role="button"
            tabIndex={0}
            aria-pressed={showMonthFlowDetail}
            aria-label={`درآمد و هزینه ${flowMonthLabel}، برای چرخش لمس کنید${allowMonthSwipe ? ' و برای ماه قبل یا بعد به چپ و راست بکشید' : ''}`}
            title={allowMonthSwipe ? 'لمس برای چرخش کارت · سوایپ چپ/راست برای ماه قبل و بعد' : 'لمس برای چرخش کارت'}
            onPointerDown={allowMonthSwipe && !kpiEditMode ? handleFlowPointerDown : undefined}
            onPointerMove={allowMonthSwipe && !kpiEditMode ? handleFlowPointerMove : undefined}
            onPointerUp={allowMonthSwipe && !kpiEditMode ? (e) => finishFlowPointer(e, false) : undefined}
            onPointerCancel={allowMonthSwipe && !kpiEditMode ? (e) => finishFlowPointer(e, true) : undefined}
            onClick={() => {
              if (kpiSuppressClickRef.current || kpiEditModeRef.current) {
                kpiSuppressClickRef.current = false
                return
              }
              if (slotSuppressClickRef.current) {
                slotSuppressClickRef.current = false
                return
              }
              if (flowSuppressClickRef.current) {
                flowSuppressClickRef.current = false
                return
              }
              setShowMonthFlowDetail((v) => !v)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setShowMonthFlowDetail((v) => !v)
              } else if (allowMonthSwipe && e.key === 'ArrowRight') {
                e.preventDefault()
                stepFlowMonth(-1, 'left')
              } else if (allowMonthSwipe && e.key === 'ArrowLeft') {
                e.preventDefault()
                stepFlowMonth(1, 'right')
              }
            }}
          >
            <div className={`home-kpi-flip-inner${showMonthFlowDetail ? ' is-flipped' : ''}`}>
              {/* Front Face */}
              <div className={`home-kpi home-kpi-face home-kpi-front ${isCompactSlot ? 'is-compact' : 'is-wide'} ${isSurplus ? 'is-surplus' : 'is-deficit'}${isShiftedFlowMonth ? ' is-shifted' : ''}`}>
                <div
                  key={`f-${stageSeqKey}`}
                  className={`home-kpi-swipe-stage${flowSwipeDx && allowMonthSwipe ? ' is-dragging' : frontSlideClass}`}
                  style={flowSwipeDx && allowMonthSwipe ? { transform: `translateX(${flowSwipeDx}px)` } : undefined}
                >
                  <span className="home-kpi-head-row">
                    <span className="home-kpi-top-line">
                      <span className={`home-kpi-icon-badge ${isSurplus ? 'is-surplus' : 'is-deficit'}`} aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M12 20V10" />
                          <path d="M18 20V4" />
                          <path d="M6 20v-4" />
                        </svg>
                      </span>
                      <span className="home-kpi-label-text">تراز ماه</span>
                      {!isCompactSlot ? (
                        <em className={`home-kpi-month-inline${isShiftedFlowMonth ? ' is-shifted' : ''}`}>
                          · {flowMonthYearText}
                        </em>
                      ) : null}
                    </span>
                    <span className="home-kpi-head-actions">
                      {renderResetMonthBtn()}
                      <svg
                        className="home-kpi-flip-ico"
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.1"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
                        <path d="M21 3v5h-5" />
                        <path d="M21 12a9 9 0 0 1-15 6.7L3 16" />
                        <path d="M8 16H3v5" />
                      </svg>
                    </span>
                  </span>

                  <div className={`home-kpi-net-row${isCompactSlot ? ' is-compact' : ' is-wide'}`}>
                    <div className="home-kpi-net-text">
                      <strong className={isSurplus ? 'up' : 'down'}>{displayMoneyAbs(flowTotals.net)}</strong>
                      <small className={isSurplus ? 'up' : 'down'}>
                        {!flowHasActivity
                          ? `بدون تراکنش ${flowMonthLabel}`
                          : isSurplus
                            ? `مازاد ${flowMonthLabel}`
                            : `کسری ${flowMonthLabel}`}
                      </small>
                    </div>

                    {isCompactSlot ? (
                      <div className="home-kpi-assets-stack is-compact">
                        <div className="home-kpi-buying-power is-compact-pill is-gross">
                          <span className="home-kpi-bp-label">دارایی ناخالص</span>
                          <b className="tabular-nums">{displayMoney(grossAssets, false)}</b>
                        </div>
                        <div
                          className={`home-kpi-buying-power is-compact-pill${
                            !hasAssetsData ? ' is-empty' : isNetPositive ? ' is-pos' : ' is-neg'
                          }`}
                        >
                          <span className="home-kpi-bp-label">دارایی خالص</span>
                          <b className="tabular-nums">{displayMoney(netAssets, hasAssetsData)}</b>
                        </div>
                      </div>
                    ) : (
                      <div className="home-kpi-bp-donut-row">
                        <div className="home-kpi-assets-stack is-wide">
                          <div className="home-kpi-buying-power is-wide-pill is-gross">
                            <span className="home-kpi-bp-label">دارایی ناخالص</span>
                            <b className="tabular-nums">{displayMoney(grossAssets, false)}</b>
                          </div>
                          <div
                            className={`home-kpi-buying-power is-wide-pill${
                              !hasAssetsData ? ' is-empty' : isNetPositive ? ' is-pos' : ' is-neg'
                            }`}
                          >
                            <span className="home-kpi-bp-label">دارایی خالص</span>
                            <b className="tabular-nums">{displayMoney(netAssets, hasAssetsData)}</b>
                          </div>
                        </div>

                        <div className="home-kpi-mini-donut" aria-label={`مصرف از دارایی ناخالص ${toFaDigits(ringPctRaw)} درصد`}>
                          <svg viewBox="0 0 60 60" width="52" height="52">
                            <circle
                              cx="30"
                              cy="30"
                              r={ringRadius}
                              fill="none"
                              stroke="rgba(148, 163, 184, 0.22)"
                              strokeWidth="4.6"
                            />
                            <circle
                              cx="30"
                              cy="30"
                              r={ringRadius}
                              fill="none"
                              stroke={ringColor}
                              strokeWidth="4.6"
                              strokeLinecap="round"
                              strokeDasharray={ringCirc}
                              strokeDashoffset={ringOffset}
                              transform="rotate(-90 30 30)"
                              style={{ transition: 'stroke-dashoffset 0.42s ease, stroke 0.25s ease' }}
                            />
                          </svg>
                          <span
                            className={`home-kpi-donut-pct${isLongPct ? ' is-long' : ''}`}
                            style={{ color: ringColor }}
                          >
                            {pctLabel}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Back Face */}
              <div className={`home-kpi home-kpi-face home-kpi-back ${isCompactSlot ? 'is-compact' : 'is-wide'} ${isSurplus ? 'is-surplus' : 'is-deficit'}${isShiftedFlowMonth ? ' is-shifted' : ''}`}>
                <div
                  key={`b-${stageSeqKey}`}
                  className={`home-kpi-swipe-stage${flowSwipeDx && allowMonthSwipe ? ' is-dragging' : backSlideClass}`}
                  style={flowSwipeDx && allowMonthSwipe ? { transform: `translateX(${-flowSwipeDx}px)` } : undefined}
                >
                  <span className="home-kpi-head-row">
                    <span className="home-kpi-head-title">
                      <span>تفکیک {flowMonthLabel}</span>
                    </span>
                    <span className="home-kpi-head-actions">
                      {renderResetMonthBtn()}
                      <svg
                        className="home-kpi-flip-ico"
                        width="13"
                        height="13"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.1"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
                        <path d="M21 3v5h-5" />
                      </svg>
                    </span>
                  </span>
                  <div className={`home-kpi-split${isCompactSlot ? ' is-compact-list' : ' is-wide-grid is-bp-clean'}`}>
                    <div className={`home-kpi-split-row is-income${selectedInflowsTotal <= 0 && !isCompactSlot ? ' is-span-full' : ''}`}>
                      <span>{selectedInflowsTotal > 0 ? 'درآمد (بدون موارد لینک‌شده)' : 'درآمد ماه'}</span>
                      <b className="tabular-nums">{displayMoneyAbs(selectedInflowsTotal > 0 ? baseIncomeExclLinked : flowTotals.income)}</b>
                    </div>
                    {selectedInflowsTotal > 0 ? (
                      <div className="home-kpi-split-row is-income">
                        <span>{inflowSourceTitle}</span>
                        <b className="tabular-nums">{displayMoneyAbs(selectedInflowsTotal)}</b>
                      </div>
                    ) : null}
                    <div className="home-kpi-split-row is-gross is-span-full">
                      <span>دارایی ناخالص</span>
                      <b className="tabular-nums">{displayMoneyAbs(grossAssets)}</b>
                    </div>
                    <div className="home-kpi-split-row is-expense">
                      <span>هزینه‌ها (به‌جز موارد لینک‌شده)</span>
                      <b className="tabular-nums">{displayMoneyAbs(otherExpensesExclLinked)}</b>
                    </div>
                    <div className="home-kpi-split-row is-installment">
                      <span>{obligationSourceTitle}</span>
                      <b className="tabular-nums">{displayMoneyAbs(selectedObligationsTotal)}</b>
                    </div>
                    <div
                      className={`home-kpi-split-row is-buying-power is-span-full ${
                        !hasAssetsData ? 'is-empty' : isNetPositive ? 'is-pos' : 'is-neg'
                      }`}
                    >
                      <span>دارایی خالص</span>
                      <b className="tabular-nums">
                        {displayMoney(netAssets, hasAssetsData)}
                      </b>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )

        const renderAssetCard = (cardId: Exclude<KpiCardId, 'balance'>, isCompactSlot: boolean) => {
          const item = assetCardMap[cardId]
          return (
            <div className={`home-kpi home-asset-static ${item.cls}${isCompactSlot ? ' is-compact-slot' : ' is-wide-slot'}`}>
              <div className="home-asset-slide-main">
                <div className="home-kpi-top-line">
                  <span className={`home-kpi-icon-badge ${item.cls}`} aria-hidden="true">
                    {item.icon}
                  </span>
                  <span className="home-kpi-label-text">{item.label}</span>
                </div>
                <small>{item.sub}</small>
              </div>
              <strong className="home-asset-slide-val">{item.value}</strong>
            </div>
          )
        }

        const renderDropOverlay = (cardId: KpiCardId) => {
          if (!kpiDrag || kpiDrag.targetCardId !== cardId || !kpiDrag.zone) return null
          return (
            <div className={`kpi-drop-overlay is-${kpiDrag.zone}`} aria-hidden="true">
              <span className="kpi-drop-badge">{KPI_DROP_ZONE_LABELS[kpiDrag.zone]}</span>
            </div>
          )
        }

        const renderKpiSlot = (slotKey: string, cards: KpiCardId[], isHalfRow: boolean) => {
          if (cards.length === 0) return null
          if (cards.length === 1) {
            const cardId = cards[0]!
            const isPicked = kpiDrag?.cardId === cardId
            const isDropTarget = kpiDrag?.targetCardId === cardId && !!kpiDrag?.zone
            return (
              <div
                key={slotKey}
                ref={(el) => {
                  kpiSlotRefs.current[slotKey] = el
                }}
                data-active-card-id={cardId}
                onPointerDown={(e) => startKpiCardPointerDown(e, cardId)}
                onContextMenu={(e) => {
                  if (kpiEditMode) e.preventDefault()
                }}
                className={[
                  'home-kpi-slot-wrap',
                  isHalfRow ? 'is-half' : 'is-full',
                  kpiEditMode ? 'is-kpi-editing' : '',
                  isPicked ? 'is-kpi-picked' : '',
                  isDropTarget && kpiDrag?.zone ? `is-drop-${kpiDrag.zone}` : '',
                ].filter(Boolean).join(' ')}
              >
                {cardId === 'balance'
                  ? renderBalanceCard(isHalfRow, true)
                  : renderAssetCard(cardId, isHalfRow)}
                {renderDropOverlay(cardId)}
              </div>
            )
          }

          const rawIdx = slotSlideMap[slotKey] ?? 0
          const activeIdx = ((rawIdx % cards.length) + cards.length) % cards.length
          const activeCardId = cards[activeIdx]!
          const dragDx = slotSwipe?.slotKey === slotKey ? slotSwipe.dx : 0
          const handlers = makeSlotHandlers(slotKey, cards.length)
          const activeTone =
            activeCardId === 'balance'
              ? isSurplus
                ? 'is-surplus'
                : 'is-deficit'
              : assetCardMap[activeCardId].cls
          const isPicked = kpiDrag?.cardId === activeCardId
          const isDropTarget = kpiDrag?.targetCardId === activeCardId && !!kpiDrag?.zone

          return (
            <div
              key={slotKey}
              ref={(el) => {
                kpiSlotRefs.current[slotKey] = el
              }}
              data-active-card-id={activeCardId}
              className={[
                'home-kpi-slot-wrap',
                'is-swipeable',
                isHalfRow ? 'is-half' : 'is-full',
                kpiEditMode ? 'is-kpi-editing' : '',
                isPicked ? 'is-kpi-picked' : '',
                isDropTarget && kpiDrag?.zone ? `is-drop-${kpiDrag.zone}` : '',
              ].filter(Boolean).join(' ')}
              role="region"
              aria-roledescription="carousel"
              aria-label="کارت چندصفحه‌ای — برای تعویض کارت به چپ و راست بکشید"
              onContextMenu={(e) => {
                if (kpiEditMode) e.preventDefault()
              }}
              onPointerDown={(e) => {
                startKpiCardPointerDown(e, activeCardId)
                if (!kpiEditModeRef.current) {
                  handlers.onPointerDown(e)
                }
              }}
              onPointerMove={handlers.onPointerMove}
              onPointerUp={(e) => handlers.finish(e, false)}
              onPointerCancel={(e) => handlers.finish(e, true)}
            >
              <div
                className={`home-kpi-slot-carousel${activeCardId === 'balance' ? ' has-balance' : ` home-kpi ${activeTone}`}${isHalfRow ? ' is-compact-slot' : ' is-wide-slot'}`}
              >
                <div
                  key={activeCardId}
                  className={`home-asset-slide${dragDx ? ' is-dragging' : ' is-entering'}${activeCardId === 'balance' ? ' is-balance-slide' : ''}`}
                  style={dragDx ? { transform: `translateX(${dragDx}px)` } : undefined}
                >
                  {activeCardId === 'balance' ? (
                    renderBalanceCard(isHalfRow, false)
                  ) : (
                    <>
                      <div className="home-asset-slide-main">
                        <div className="home-kpi-top-line">
                          <span className={`home-kpi-icon-badge ${assetCardMap[activeCardId].cls}`} aria-hidden="true">
                            {assetCardMap[activeCardId].icon}
                          </span>
                          <span className="home-kpi-label-text">{assetCardMap[activeCardId].label}</span>
                        </div>
                        <small>{assetCardMap[activeCardId].sub}</small>
                      </div>
                      <strong className="home-asset-slide-val">{assetCardMap[activeCardId].value}</strong>
                    </>
                  )}
                </div>

                <div className="home-asset-dots" role="tablist" aria-label="انتخاب صفحه کارت">
                  {cards.map((cid, idx) => {
                    const label = cid === 'balance' ? 'تراز ماه' : assetCardMap[cid].label
                    return (
                      <button
                        key={cid}
                        type="button"
                        role="tab"
                        aria-selected={idx === activeIdx}
                        aria-label={label}
                        className={`home-asset-dot${idx === activeIdx ? ' is-active' : ''}`}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation()
                          setSlotSlideMap((prev) => ({ ...prev, [slotKey]: idx }))
                        }}
                      />
                    )
                  })}
                </div>
              </div>
              {renderDropOverlay(activeCardId)}
            </div>
          )
        }

        return (
          <section className="home-card lg home-kpi-showcase" aria-label="شاخص‌های کلیدی مالی">
            <div className="home-kpi-showcase-head">
              <div className="home-kpi-showcase-title-group">
                <h2 className="home-kpi-showcase-title">شاخص‌های کلیدی</h2>
                <span className="home-kpi-showcase-sub">خلاصه دارایی‌ها و تراز {flowMonthLabel}</span>
              </div>
              <div className="home-kpi-head-btns">
                <button
                  type="button"
                  className="chq-filter-btn is-icon-only is-compact"
                  aria-label="تنظیم چیدمان کارت‌های شاخص‌های کلیدی"
                  title="چیدمان کارت‌ها (تمام‌عرض / دو‌ستونه / سوایپی)"
                  onClick={() => setKpiLayoutOpen(true)}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="7" rx="2" />
                    <rect x="3" y="14" width="8" height="7" rx="2" />
                    <rect x="13" y="14" width="8" height="7" rx="2" />
                  </svg>
                </button>
                <MonthlyObligationFilterButton
                  sources={kpiObligationSources}
                  onChange={setKpiObligationSources}
                  incomeSources={kpiInflowSources}
                  onIncomeChange={setKpiInflowSources}
                  title="فیلتر تراز ماه و دارایی"
                />
              </div>
            </div>

            <div className="home-kpis-stacked">
              {kpiLayout.map((row) => {
                const populatedSlots = row.slots
                  .map((slot, sIdx) => ({ slot, sIdx }))
                  .filter((x) => x.slot.cards.length > 0)
                if (populatedSlots.length === 0) return null
                const isHalfRow = row.span === 'half' && populatedSlots.length === 2
                return (
                  <div
                    key={row.id}
                    className={`home-kpi-custom-row${isHalfRow ? ' is-half' : ' is-full'}`}
                  >
                    {populatedSlots.map(({ slot, sIdx }) =>
                      renderKpiSlot(`${row.id}::${sIdx}`, slot.cards, isHalfRow),
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        )
      }

      case 'insight':
        return (
          <section className="home-card lg home-insight">
            <header>
              <div>
                <h2>💡 تحلیل سریع وضعیت</h2>
                <p>
                  درآمد ماه: {displayMoneyAbs(totals.income)} · هزینه ماه: {displayMoneyAbs(totals.expense)}
                </p>
              </div>
            </header>
            <p>{insightText(baseMonthlySeries, totals.income, totals.expense, totals.net, (a) => formatHomeCompactText(a, false))}</p>
          </section>
        )

      case 'installmentsChart': {
        const sel = obligationOverview.selectedMonthPoint
        const totalAll = obligationOverview.allInstallmentsTotal
        const paidAll = obligationOverview.allInstallmentsPaid
        const remainingAll = obligationOverview.allInstallmentsRemaining
        const paidPct = totalAll > 0 ? Math.min(100, Math.round((paidAll / totalAll) * 100)) : 0
        const remPct = totalAll > 0 ? Math.max(0, 100 - paidPct) : 0
        const stepMonth = (delta: number) => {
          const next = stepJalaliMonth(chartYear, chartMonth, delta)
          setChartYear(next.year)
          setChartMonth(next.month)
        }
        const isDefaultSrc = isDefaultObligationSources(obligationSources)
        return (
          <section className="home-card lg">
            <header style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-start' }}>
              <div>
                <h2>
                  {chartMode === 'monthly'
                    ? isDefaultSrc
                      ? 'اقساط ماهانه'
                      : 'تعهدات ماهانه'
                    : 'وضعیت کلی اقساط'}
                </h2>
                <p>
                  {chartMode === 'monthly' ? (
                    <>
                      {sel.label} {toFaDigits(chartYear)} · مجموع سررسید ماه: <b className="tabular-nums">{displayMoney(sel.dueTotal)}</b>
                    </>
                  ) : (
                    'خلاصه کل برنامه‌های اقساطی بدون تفکیک ماه'
                  )}
                </p>
              </div>

              {/* Month / Year selector + Source Filter — shown in monthly tab */}
              {chartMode === 'monthly' ? (
                <div className="hy-month-nav" style={{ alignItems: 'center' }}>
                  <MonthlyObligationFilterButton
                    sources={obligationSources}
                    onChange={setObligationSources}
                    title="اقلام اقساط ماهانه"
                  />
                  <button
                    type="button"
                    className="hy-month-step"
                    onClick={() => stepMonth(-1)}
                    title="ماه قبل"
                    aria-label="ماه قبل"
                  >
                    ‹
                  </button>
                  <select
                    className="hy-month-select"
                    aria-label="انتخاب ماه"
                    value={chartMonth}
                    onChange={(e) => setChartMonth(Number(e.target.value))}
                  >
                    {JALALI_MONTHS.map((name, idx) => (
                      <option key={idx + 1} value={idx + 1}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="hy-month-select is-year"
                    aria-label="انتخاب سال"
                    value={chartYear}
                    onChange={(e) => setChartYear(Number(e.target.value))}
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={y}>
                        {toFaDigits(y)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="hy-month-step"
                    onClick={() => stepMonth(1)}
                    title="ماه بعد"
                    aria-label="ماه بعد"
                  >
                    ›
                  </button>
                  {(chartYear !== currentJalaliYear || chartMonth !== currentJalaliMonth) ? (
                    <button
                      type="button"
                      className="hy-month-today"
                      onClick={() => {
                        setChartYear(currentJalaliYear)
                        setChartMonth(currentJalaliMonth)
                      }}
                    >
                      ماه جاری
                    </button>
                  ) : null}
                </div>
              ) : null}
            </header>

            {/* 2-Tab Mode Switcher */}
            <div className="ob-tabs" role="tablist" aria-label="حالت نمایش نمودار اقساط">
              <button
                type="button"
                role="tab"
                aria-selected={chartMode === 'monthly'}
                className={`ob-tab-btn${chartMode === 'monthly' ? ' active' : ''}`}
                onClick={() => setChartMode('monthly')}
              >
                {isDefaultSrc ? 'مجموع ماهیانه اقساط' : 'مجموع ماهیانه تعهدات'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chartMode === 'overall'}
                className={`ob-tab-btn${chartMode === 'overall' ? ' active' : ''}`}
                onClick={() => setChartMode('overall')}
              >
                مجموع کل، پرداختی و مانده اقساط
              </button>
            </div>

            {chartMode === 'monthly' ? (
              <>
                <div className="ob-kpi-grid">
                  <div className="ob-kpi-card">
                    <span className="ob-kpi-label">{isDefaultSrc ? `مجموع اقساط ${sel.label}` : `مجموع تعهدات ${sel.label}`}</span>
                    <strong className="ob-kpi-value">{displayMoney(sel.dueTotal)}</strong>
                  </div>
                  <div className="ob-kpi-card is-paid">
                    <span className="ob-kpi-label">پرداخت‌شده {sel.label}</span>
                    <strong className="ob-kpi-value">{displayMoney(sel.paidTotal)}</strong>
                  </div>
                  <div className="ob-kpi-card is-remaining">
                    <span className="ob-kpi-label">مانده {sel.label}</span>
                    <strong className="ob-kpi-value">{displayMoney(sel.remainingTotal)}</strong>
                  </div>
                </div>

                <InstallmentsMonthlyBarChart
                  points={obligationOverview.points}
                  selectedMonth={chartMonth}
                  onSelectMonth={(m) => setChartMonth(m)}
                />

                <div className="home-legend" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                  <span><i className="dot income" />پرداخت‌شده</span>
                  <span><i className="dot expense" />مانده ماه</span>
                </div>
              </>
            ) : (
              <>
                <div className="ob-kpi-grid">
                  <div className="ob-kpi-card">
                    <span className="ob-kpi-label">مجموع کل اقساط</span>
                    <strong className="ob-kpi-value">{displayMoney(totalAll)}</strong>
                  </div>
                  <div className="ob-kpi-card is-paid">
                    <span className="ob-kpi-label">میزان پرداختی کل اقساط</span>
                    <strong className="ob-kpi-value">{displayMoney(paidAll)}</strong>
                  </div>
                  <div className="ob-kpi-card is-remaining">
                    <span className="ob-kpi-label">مانده کلیه اقساط</span>
                    <strong className="ob-kpi-value">{displayMoney(remainingAll)}</strong>
                  </div>
                </div>

                <div className="ob-overall-panel">
                  <OverallProgressRing ratio={paidPct} />
                  <div className="ob-overall-meta">
                    <div className="ob-overall-meta-head">
                      <span>درصد تسویه کل اقساط</span>
                      <strong>{toFaDigits(paidPct)}٪</strong>
                    </div>
                    <div
                      className="ob-stacked-bar"
                      role="img"
                      aria-label={`${toFaDigits(paidPct)} درصد پرداخت شده و ${toFaDigits(remPct)} درصد مانده`}
                    >
                      <span className="seg-paid" style={{ width: `${paidPct}%` }} />
                      <span className="seg-remaining" style={{ width: `${remPct}%` }} />
                    </div>
                    <div className="home-legend" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
                      <span><i className="dot income" />پرداخت‌شده ({toFaDigits(paidPct)}٪)</span>
                      <span><i className="dot expense" />مانده ({toFaDigits(remPct)}٪)</span>
                    </div>
                  </div>
                </div>
              </>
            )}
          </section>
        )
      }

      case 'categoryMonthlyChart': {
        const sel = categoryOverview.selectedMonthPoint
        const { categories, ids, kind } = selectedChartGroup
        const primaryCategory = categories[0]!
        const isMulti = categories.length > 1
        const selectionTitle = isMulti
          ? `${primaryCategory.name} و ${toFaDigits(categories.length - 1)} دسته دیگر`
          : primaryCategory.name
        const headingTitle = isMulti
          ? `مقایسه ماهانه (${toFaDigits(categories.length)} دسته ${kind === 'income' ? 'درآمد' : 'هزینه'})`
          : `مقایسه ماهانه ${primaryCategory.name}`
        const isExpense = kind === 'expense'
        const stepCatMonth = (delta: number) => {
          const next = stepJalaliMonth(catChartYear, catChartMonth, delta)
          setCatChartYear(next.year)
          setCatChartMonth(next.month)
        }
        const delta = categoryOverview.deltaFromPrev
        const deltaPct = categoryOverview.deltaPercent
        const isPositiveOutcome = delta === 0 ? null : isExpense ? delta < 0 : delta > 0
        const compareClass = isPositiveOutcome === null ? '' : isPositiveOutcome ? ' is-paid' : ' is-remaining'
        const compareText =
          categoryOverview.prevMonthAmount === 0 && sel.amount === 0
            ? 'بدون تغییر'
            : deltaPct !== null
              ? `\u2066${delta > 0 ? '+' : delta < 0 ? '−' : ''}${toFaDigits(Math.abs(deltaPct))}٪\u2069`
              : `\u2066+\u2069${formatHomeCompactText(sel.amount, false)}`
        const prevMonthInSameYear = categoryOverview.prevMonthYear === catChartYear
          ? stepJalaliMonth(catChartYear, catChartMonth, -1).month
          : null

        return (
          <section className={`home-card lg cat-chart-card${catDetailOpen ? ' is-detail-open' : ''}${catMenuOpen ? ' is-menu-open' : ''}`}>
            <header style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-start' }}>
              <div>
                <h2>{headingTitle}</h2>
                <p>
                  {sel.label} {toFaDigits(catChartYear)} · {toFaDigits(sel.txCount)} تراکنش
                </p>
              </div>

              <div className="hy-month-nav">
                <button
                  type="button"
                  className="hy-month-step"
                  onClick={() => stepCatMonth(-1)}
                  title="ماه قبل"
                  aria-label="ماه قبل"
                >
                  ‹
                </button>
                <select
                  className="hy-month-select"
                  aria-label="انتخاب ماه دسته‌بندی"
                  value={catChartMonth}
                  onChange={(e) => setCatChartMonth(Number(e.target.value))}
                >
                  {JALALI_MONTHS.map((name, idx) => (
                    <option key={idx + 1} value={idx + 1}>
                      {name}
                    </option>
                  ))}
                </select>
                <select
                  className="hy-month-select is-year"
                  aria-label="انتخاب سال دسته‌بندی"
                  value={catChartYear}
                  onChange={(e) => setCatChartYear(Number(e.target.value))}
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {toFaDigits(y)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="hy-month-step"
                  onClick={() => stepCatMonth(1)}
                  title="ماه بعد"
                  aria-label="ماه بعد"
                >
                  ›
                </button>
                {(catChartYear !== currentJalaliYear || catChartMonth !== currentJalaliMonth) ? (
                  <button
                    type="button"
                    className="hy-month-today"
                    onClick={() => {
                      setCatChartYear(currentJalaliYear)
                      setCatChartMonth(currentJalaliMonth)
                    }}
                  >
                    ماه جاری
                  </button>
                ) : null}
              </div>
            </header>

            <div className="cat-chart-select-row">
              <div className="cat-tree-wrap" ref={catMenuRef}>
                <button
                  id="cat-monthly-chart-select"
                  type="button"
                  className={`cat-tree-trigger${catMenuOpen ? ' is-open' : ''}`}
                  aria-haspopup="listbox"
                  aria-expanded={catMenuOpen}
                  onClick={() => {
                    setCatMenuOpen((prev) => {
                      const next = !prev
                      if (next) setCatOpenGroup(kind)
                      return next
                    })
                  }}
                >
                  <span className="cat-tree-trigger-main">
                    <span className="cat-tree-ico" aria-hidden="true">{primaryCategory.icon}</span>
                    <span className="cat-tree-label">{selectionTitle}</span>
                  </span>
                  <svg
                    className="cat-tree-chev"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </button>

                {catMenuOpen ? (
                  <div className="cat-tree-menu" role="listbox" aria-multiselectable="true" aria-label="انتخاب چندگانه دسته‌بندی">
                    {/* Income Accordion Group (FIRST) */}
                    <div className="cat-tree-group">
                      <button
                        type="button"
                        className={`cat-tree-group-btn is-income${catOpenGroup === 'income' ? ' is-open' : ''}`}
                        aria-expanded={catOpenGroup === 'income'}
                        onClick={() => setCatOpenGroup((g) => (g === 'income' ? null : 'income'))}
                      >
                        <span className="cat-tree-group-title">
                          <span className="cat-tree-dot is-income" aria-hidden="true" />
                          <span>دسته درآمد</span>
                          <small>({toFaDigits(incomeCategories.length)})</small>
                          {kind === 'income' && ids.length > 0 ? (
                            <span className="cat-tree-sel-count is-income">{toFaDigits(ids.length)} انتخاب</span>
                          ) : null}
                        </span>
                        <svg className="cat-tree-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </button>
                      {catOpenGroup === 'income' ? (
                        <div className="cat-tree-items">
                          {incomeCategories.map((c) => {
                            const isChecked = kind === 'income' && ids.includes(c.id)
                            return (
                              <button
                                key={c.id}
                                type="button"
                                role="option"
                                aria-selected={isChecked}
                                className={`cat-tree-item is-multi${isChecked ? ' is-selected is-income' : ''}`}
                                onClick={() => handleToggleChartCategory(c.id, 'income')}
                              >
                                <span className={`cat-tree-check${isChecked ? ' is-checked is-income' : ''}`} aria-hidden="true">
                                  {isChecked ? '✓' : ''}
                                </span>
                                <span className="cat-tree-ico" aria-hidden="true">{c.icon}</span>
                                <span className="cat-tree-item-label">{c.name}</span>
                              </button>
                            )
                          })}
                        </div>
                      ) : null}
                    </div>

                    {/* Expense Accordion Group (SECOND) */}
                    <div className="cat-tree-group">
                      <button
                        type="button"
                        className={`cat-tree-group-btn is-expense${catOpenGroup === 'expense' ? ' is-open' : ''}`}
                        aria-expanded={catOpenGroup === 'expense'}
                        onClick={() => setCatOpenGroup((g) => (g === 'expense' ? null : 'expense'))}
                      >
                        <span className="cat-tree-group-title">
                          <span className="cat-tree-dot is-expense" aria-hidden="true" />
                          <span>دسته هزینه</span>
                          <small>({toFaDigits(expenseCategories.length)})</small>
                          {kind === 'expense' && ids.length > 0 ? (
                            <span className="cat-tree-sel-count is-expense">{toFaDigits(ids.length)} انتخاب</span>
                          ) : null}
                        </span>
                        <svg className="cat-tree-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </button>
                      {catOpenGroup === 'expense' ? (
                        <div className="cat-tree-items">
                          {expenseCategories.map((c) => {
                            const isChecked = kind === 'expense' && ids.includes(c.id)
                            return (
                              <button
                                key={c.id}
                                type="button"
                                role="option"
                                aria-selected={isChecked}
                                className={`cat-tree-item is-multi${isChecked ? ' is-selected is-expense' : ''}`}
                                onClick={() => handleToggleChartCategory(c.id, 'expense')}
                              >
                                <span className={`cat-tree-check${isChecked ? ' is-checked is-expense' : ''}`} aria-hidden="true">
                                  {isChecked ? '✓' : ''}
                                </span>
                                <span className="cat-tree-ico" aria-hidden="true">{c.icon}</span>
                                <span className="cat-tree-item-label">{c.name}</span>
                              </button>
                            )
                          })}
                        </div>
                      ) : null}
                    </div>

                    <div className="cat-tree-footer">
                      <span className="cat-tree-footer-info">
                        {toFaDigits(ids.length)} دسته {kind === 'income' ? 'درآمد' : 'هزینه'}
                      </span>
                      <div className="cat-tree-footer-actions">
                        {ids.length > 1 ? (
                          <button
                            type="button"
                            className="cat-tree-clear-btn"
                            onClick={() => persistCatChartIds([primaryCategory.id])}
                          >
                            فقط اولی
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="cat-tree-done-btn"
                          onClick={() => setCatMenuOpen(false)}
                        >
                          تأیید
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
              <span className={`cat-chart-kind-tag ${kind}`}>
                {isExpense ? 'هزینه' : 'درآمد'}
              </span>
              <button
                type="button"
                className={`cat-mini cat-chart-detail-btn${catDetailOpen ? ' active' : ''}`}
                onClick={() => setCatDetailOpen((v) => !v)}
                aria-expanded={catDetailOpen}
              >
                {catDetailOpen ? (
                  <>
                    <span aria-hidden="true">›</span>
                    <span>بستن</span>
                  </>
                ) : (
                  <>
                    <span>جزئیات ({toFaDigits(sel.txCount)})</span>
                    <span aria-hidden="true">‹</span>
                  </>
                )}
              </button>
            </div>

            <div className="cat-chart-stage">
              <div className="cat-chart-kpi-wrap" aria-hidden={catDetailOpen}>
                <div className="cat-chart-kpi-grid">
                  <div className="ob-kpi-card">
                    <span className="ob-kpi-label">مجموع {sel.label}</span>
                    <strong className="ob-kpi-value tabular-nums">{displayMoney(sel.amount)}</strong>
                  </div>
                  <div className="ob-kpi-card">
                    <span className="ob-kpi-label">میانگین {toFaDigits(catChartYear)}</span>
                    <strong className="ob-kpi-value tabular-nums">{displayMoney(categoryOverview.monthlyAverage)}</strong>
                  </div>
                  <div className={`ob-kpi-card${compareClass}`}>
                    <span className="ob-kpi-label">نسبت به {categoryOverview.prevMonthLabel}</span>
                    <strong className="ob-kpi-value tabular-nums">{compareText}</strong>
                  </div>
                </div>
              </div>

              <div className="cat-chart-plot-wrap">
                <CategoryMonthlyBarChart
                  points={categoryOverview.points}
                  selectedMonth={catChartMonth}
                  prevMonth={prevMonthInSameYear}
                  average={categoryOverview.monthlyAverage}
                  kind={kind}
                  categoryName={selectionTitle}
                  compact={catDetailOpen}
                  onSelectMonth={(m) => setCatChartMonth(m)}
                />
              </div>

              <div className="cat-chart-bottom-meta" aria-hidden={catDetailOpen}>
                <div className="home-legend" style={{ marginTop: 0, flexWrap: 'wrap' }}>
                  <span><i className={`dot ${isExpense ? 'cat-exp' : 'cat-inc'}`} />ماه انتخاب‌شده</span>
                  <span><i className={`dot ${isExpense ? 'cat-exp-soft' : 'cat-inc-soft'}`} />سایر ماه‌ها</span>
                  <span><i className="legend-avg-line" />میانگین سالانه</span>
                </div>

                <div className="cat-chart-footer">
                  <span>
                    مجموع سال {toFaDigits(catChartYear)}: <strong className="tabular-nums">{displayMoney(categoryOverview.yearTotal)}</strong>
                  </span>
                  {categoryOverview.peakMonth ? (
                    <span>
                      بیشترین: <strong>{categoryOverview.peakMonth.label}</strong> ({displayMoney(categoryOverview.peakMonth.amount)})
                    </span>
                  ) : (
                    <span>تراکنشی در سال {toFaDigits(catChartYear)} ثبت نشده</span>
                  )}
                </div>
              </div>

              <div className="cat-chart-table-panel" aria-hidden={!catDetailOpen}>
                <div className={`cat-chart-table-bar is-${kind}`}>
                  <span>
                    دفتر {sel.label} {toFaDigits(catChartYear)} · {toFaDigits(categoryMonthTxs.length)} ردیف
                  </span>
                  <strong className="tabular-nums">{displayMoney(sel.amount)}</strong>
                </div>

                {categoryMonthTxs.length === 0 ? (
                  <div className="cat-chart-detail-empty">
                    تراکنشی در «{selectionTitle}» برای {sel.label} {toFaDigits(catChartYear)} ثبت نشده است.
                  </div>
                ) : (
                  <div className="cat-chart-table-scroll">
                    <table className="cat-chart-ledger-table" aria-label={`جزئیات ${selectionTitle} در ${sel.label}`}>
                      <thead>
                        <tr>
                          <th>شرح</th>
                          <th>حساب</th>
                          <th>تاریخ</th>
                          <th style={{ textAlign: 'left' }}>مبلغ ({unitLabel})</th>
                        </tr>
                      </thead>
                      <tbody>
                        {categoryMonthTxs.map((tx) => {
                          const account = accounts.find((a) => a.id === tx.accountId)
                          const title = txTitle(tx, accounts, customCategories)
                          return (
                            <tr key={tx.id}>
                              <td className="col-title">
                                {title}
                                {tx.receiptPhoto ? ' 🧾' : ''}
                              </td>
                              <td className="col-account">{account?.name ?? '—'}</td>
                              <td className="col-date">{formatPersianDate(tx.date)}</td>
                              <td className={`col-amount tabular-nums is-${kind}`}>
                                <span dir="ltr">
                                  {isExpense ? '−' : '+'}
                                  {hideAmounts ? '••••••' : formatMoney(tx.amount, false)}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </section>
        )
      }

      case 'obligations':
        if (obligations.length === 0 && !editMode) return null
        return (
          <section className="home-card lg">
            <header>
              <div>
                <h2>تعهدات مالی پیش رو ({toFaDigits(obligations.length)})</h2>
                <p>اقساط نزدیک، چک‌های در جریان و بدهی‌ها</p>
              </div>
              <button
                className="home-chip"
                type="button"
                onClick={() => navigate('/installments')}
              >
                مدیریت همه
              </button>
            </header>
            {obligations.length === 0 ? (
              <p className="sheet-sub" style={{ margin: '6px 0 0' }}>در حال حاضر تعهد فعالی ثبت نشده است.</p>
            ) : (
              <>
                <div className="home-dues">
                  {(showAllObligations ? obligations : obligations.slice(0, 3)).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate('/installments')}
                    >
                      <span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong>{item.title}</strong>
                          <span className={`badge ${item.badgeClass}`}>
                            {item.badge}
                          </span>
                        </span>
                        <small>{item.subtitle}</small>
                      </span>
                      <b style={{ color: item.isOverdue ? 'var(--hy-expense)' : 'var(--hy-text)' }}>
                        {displayMoney(item.amount)}
                      </b>
                    </button>
                  ))}
                </div>

                {obligations.length > 3 ? (
                  <div style={{ textAlign: 'center', marginTop: 10 }}>
                    <button
                      type="button"
                      className="cat-mini"
                      onClick={() => setShowAllObligations((v) => !v)}
                    >
                      {showAllObligations ? '▲ نمایش کمتر' : `▼ مشاهده همه (${toFaDigits(obligations.length)} مورد)`}
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </section>
        )

      case 'pending':
        return (
          <Link to="/transactions/pending" className="home-card lg sms-pending-link">
            <div>
              <h2>📩 تراکنش‌های در انتظار تأیید</h2>
              <p>{pending.length === 0 ? 'مورد جدیدی نیست' : `${toFaDigits(pending.length)} تراکنش منتظر تأیید`}</p>
            </div>
            <span className="home-chip">مشاهده</span>
          </Link>
        )

      case 'cashflow':
        return (
          <section className="home-card lg">
            <header style={{ flexWrap: 'wrap', gap: 8, alignItems: 'flex-start' }}>
              <div>
                <h2>جریان نقدی</h2>
                <p>درآمد و هزینه بر اساس دوره انتخابی</p>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {(
                  [
                    { id: 'daily', label: 'روزانه' },
                    { id: 'weekly', label: 'هفتگی' },
                    { id: 'monthly', label: 'ماهانه' },
                    { id: 'quarterly', label: '۳ ماه' },
                    { id: 'sixMonths', label: '۶ ماه' },
                    { id: 'yearly', label: 'سالانه' },
                    { id: 'custom', label: 'بازه دستی' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`cat-mini${cashflowPeriod === p.id ? ' active' : ''}`}
                    onClick={() => setCashflowPeriod(p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </header>

            {cashflowPeriod === 'custom' ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '8px 0', fontSize: 12, flexWrap: 'wrap' }}>
                <span>از ماه:</span>
                <select
                  className="cat-mini"
                  value={customStart}
                  onChange={(e) => setCustomStart(Number(e.target.value))}
                  style={{ padding: '4px 8px' }}
                >
                  {JALALI_MONTHS.map((m, idx) => (
                    <option key={idx + 1} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>
                <span>تا ماه:</span>
                <select
                  className="cat-mini"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(Number(e.target.value))}
                  style={{ padding: '4px 8px' }}
                >
                  {JALALI_MONTHS.map((m, idx) => (
                    <option key={idx + 1} value={idx + 1}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            <CashflowChart series={activeSeries} max={chartMax} />
            <div className="home-legend">
              <span><i className="dot income" />درآمد</span>
              <span><i className="dot expense" />هزینه</span>
            </div>
          </section>
        )

      case 'budget':
        return (
          <section className="home-card lg">
            <header>
              <div>
                <h2>وضعیت بودجه</h2>
                <p>{usingBudget ? 'تا پایان این ماه' : 'سهم هزینه از درآمد ماه'}</p>
              </div>
            </header>
            <div className="home-donut-wrap">
              <Donut ratio={ringRatio} />
              <p>{usingBudget ? 'مصرف بودجه' : totals.income > 0 ? 'مصرف از درآمد' : 'بودجه‌ای تعیین نشده'}</p>
            </div>
            <div className="home-budget-lines">
              <div>
                <span>{usingBudget ? 'بودجه ماهانه' : 'درآمد ماه'}</span>
                <strong>{displayMoney(ringLimit)}</strong>
              </div>
              <div>
                <span>باقی‌مانده</span>
                <strong>{displayMoney(ringLeft)}</strong>
              </div>
            </div>
          </section>
        )

      case 'categories': {
        const piePalette = ['#0d9488', '#2563eb', '#7c3aed', '#f59e0b', '#e11d48']
        const catTotal = bars.reduce((sum, b) => sum + Math.max(0, b.amount), 0)
        const pieRadius = 50
        const pieCirc = 2 * Math.PI * pieRadius
        const catSegments = (() => {
          let offset = 0
          return bars.map((bar, idx) => {
            const value = Math.max(0, bar.amount)
            const ratio = catTotal > 0 ? value / catTotal : 0
            const dash = ratio * pieCirc
            const gap = bars.length > 1 ? Math.min(2.2, dash * 0.14) : 0
            const seg = {
              ...bar,
              color: piePalette[idx % piePalette.length],
              pct: Math.round(ratio * 100),
              dashArray: `${Math.max(0, dash - gap)} ${pieCirc}`,
              dashOffset: -offset,
            }
            offset += dash
            return seg
          })
        })()
        const monthText = jalali ? JALALI_MONTHS[jalali.jm - 1] : 'این ماه'
        return (
          <section className="home-card lg home-cat-pie-card">
            <header>
              <div>
                <h2>ترکیب هزینه‌ها</h2>
                <p>{monthText}</p>
              </div>
            </header>
            {catSegments.length === 0 || catTotal <= 0 ? (
              <p className="sheet-sub" style={{ margin: '6px 0 0' }}>هزینه‌ای در این ماه ثبت نشده.</p>
            ) : (
              <div className="home-cat-pie-body">
                <div className="home-cat-donut">
                  <svg viewBox="0 0 132 132" width="132" height="132" role="img" aria-label="نمودار دایره‌ای ترکیب هزینه‌ها">
                    <circle
                      cx="66"
                      cy="66"
                      r={pieRadius}
                      fill="none"
                      stroke="rgba(148, 163, 184, 0.18)"
                      strokeWidth="16"
                    />
                    {catSegments.map((seg) => (
                      <circle
                        key={seg.id}
                        cx="66"
                        cy="66"
                        r={pieRadius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="16"
                        strokeLinecap="butt"
                        strokeDasharray={seg.dashArray}
                        strokeDashoffset={seg.dashOffset}
                        transform="rotate(-90 66 66)"
                      />
                    ))}
                  </svg>
                  <div className="home-cat-donut-center">
                    <small>جمع هزینه</small>
                    <strong>{displayMoney(catTotal)}</strong>
                  </div>
                </div>
                <div className="home-cat-legend">
                  {catSegments.map((seg) => (
                    <div key={seg.id} className="home-cat-legend-row">
                      <span className="home-cat-legend-dot" style={{ background: seg.color }} />
                      <span className="home-cat-legend-name">{seg.name}</span>
                      <span className="home-cat-legend-pct">{toFaDigits(seg.pct)}٪</span>
                      <strong className="home-cat-legend-amt">{displayMoney(seg.amount)}</strong>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )
      }

      case 'recent':
        return (
          <section className="home-card lg">
            <header>
              <div>
                <h2>آخرین تراکنش‌ها</h2>
              </div>
              {recent.length > 0 ? (
                <button className="home-chip" type="button" onClick={onAll}>همه</button>
              ) : null}
            </header>
            {recent.length === 0 ? (
              <p className="sheet-sub" style={{ margin: '6px 0 0' }}>با دکمه هزینه یا درآمد، اولین تراکنش را ثبت کنید.</p>
            ) : (
              <div className="home-txs">
                {recent.map((tx) => {
                  const positive = tx.kind === 'income' || tx.kind === 'transferIn'
                  return (
                    <button key={tx.id} type="button" onClick={() => actions?.editTransaction(tx.id)}>
                      <span>
                        <strong>{txTitle(tx, accounts, customCategories)}</strong>
                        <small>
                          {formatRelativeFromIso(tx.date)}
                          {tx.source === 'sms' ? ' · پیامک' : ''}
                        </small>
                      </span>
                      <b className={positive ? 'up' : 'down'}>
                        {positive ? '+' : '−'}
                        {formatMoney(tx.amount)}
                      </b>
                    </button>
                  )
                })}
              </div>
            )}
          </section>
        )
    }
  }

  return (
    <div className="home-board">
      {/* Sticky contextual banner shown below fixed header while editing widgets OR KPI cards */}
      {editMode ? (
        <div className="home-edit-banner is-sticky" role="region" aria-label="نوار ویرایش ویجت‌ها">
          <span className="home-edit-banner-label">حالت ویرایش چیدمان</span>
          <div className="home-edit-banner-actions">
            <button type="button" className="home-edit-chip-btn" onClick={() => setGalleryOpen(true)}>
              + ویجت
            </button>
            <button type="button" className="home-edit-chip-btn" onClick={resetLayout}>
              پیش‌فرض
            </button>
            <button
              type="button"
              className="home-edit-chip-btn is-primary"
              onClick={() => {
                setGalleryOpen(false)
                setEditMode(false)
              }}
            >
              اتمام
            </button>
          </div>
        </div>
      ) : kpiEditMode ? (
        <div className="home-edit-banner is-sticky is-kpi-mode" role="region" aria-label="نوار ویرایش کارت‌های شاخص کلیدی">
          <span className="home-edit-banner-label">چیدمان کارت‌ها (درگ کن)</span>
          <div className="home-edit-banner-actions">
            <button type="button" className="home-edit-chip-btn" onClick={() => setKpiLayoutOpen(true)}>
              فرم چیدمان
            </button>
            <button type="button" className="home-edit-chip-btn" onClick={() => updateKpiLayout(DEFAULT_KPI_LAYOUT)}>
              پیش‌فرض
            </button>
            <button
              type="button"
              className="home-edit-chip-btn is-primary"
              onClick={() => {
                cancelKpiDrag()
                setKpiEditMode(false)
              }}
            >
              اتمام
            </button>
          </div>
        </div>
      ) : null}

      {/* Ordered Widgets Canvas */}
      {widgetOrder.length === 0 && !floatingDrag ? (
        <section className="home-card lg widget-empty-state">
          <h2>هیچ ویجتی روی داشبورد نیست</h2>
          <p>ویجت‌های دلخواه خود را از گالری اضافه کنید یا چیدمان پیش‌فرض را برگردانید.</p>
          <div className="widget-empty-actions">
            <button type="button" className="widget-add-trigger" onClick={() => setGalleryOpen(true)}>
              + افزودن ویجت
            </button>
            <button type="button" className="cat-mini" onClick={resetLayout}>
              بازگردانی پیش‌فرض
            </button>
          </div>
        </section>
      ) : (
        <div className={`widget-stack${editMode ? ' is-editing' : ''}${floatingDrag ? ' has-dragging' : ''}`}>
          {(() => {
            const isNoOpReorderSlot =
              floatingDrag !== null &&
              floatingDrag.source === 'reorder' &&
              floatingDrag.originIndex !== undefined &&
              (floatingDrag.insertIndex === floatingDrag.originIndex ||
                floatingDrag.insertIndex === floatingDrag.originIndex + 1)
            const activeDropIndex = floatingDrag && !isNoOpReorderSlot ? floatingDrag.insertIndex : -1
            return (
              <>
                {widgetOrder.map((id, idx) => {
                  const content = renderWidget(id)
                  if (!content) return null
                  const isPicked = floatingDrag?.source === 'reorder' && floatingDrag.id === id
                  const isRemoving = removingId === id
                  const isEntering = enteringId === id
                  const isSettling = settlingId === id
                  const label = WIDGET_META_MAP[id]?.title ?? id
                  const showDropBefore = activeDropIndex === idx
                  return (
                    <div key={id} className="widget-slot-group">
                      {showDropBefore ? (
                        <div className="widget-drop-slot" aria-hidden="true">
                          <span>اینجا رها کنید</span>
                        </div>
                      ) : null}

                      <div
                        ref={(el) => {
                          widgetRefs.current[id] = el
                        }}
                        tabIndex={editMode ? 0 : undefined}
                        aria-label={editMode ? `ویجت ${label} — برای جابه‌جایی نگه دارید یا دسته را بکشید` : undefined}
                        onPointerDown={(e) => startWidgetPointerDown(e, id)}
                        onContextMenu={(e) => {
                          if (editMode) e.preventDefault()
                        }}
                        onKeyDown={(e) => handleWidgetKeyDown(e, id)}
                        className={[
                          'widget-slot',
                          editMode ? 'editing' : '',
                          isPicked ? 'is-picked' : '',
                          isRemoving ? 'removing' : '',
                          isEntering ? 'entering' : '',
                          isSettling ? 'settling' : '',
                          `jiggle-phase-${idx % 3}`,
                        ].filter(Boolean).join(' ')}
                      >
                        {editMode ? (
                          <>
                            <button
                              type="button"
                              className="widget-remove-btn"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation()
                                handleRemoveWidget(id)
                              }}
                              title={`حذف ویجت ${label}`}
                              aria-label={`حذف ویجت ${label}`}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
                                <path d="M5 12h14" />
                              </svg>
                            </button>

                            <button
                              type="button"
                              className="widget-drag-handle"
                              onPointerDown={(e) => startWidgetDragImmediate(e, id)}
                              onContextMenu={(e) => e.preventDefault()}
                              title={`جابه‌جایی ویجت ${label}`}
                              aria-label={`جابه‌جایی ویجت ${label}`}
                            >
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <circle cx="9" cy="6" r="1.8" />
                                <circle cx="15" cy="6" r="1.8" />
                                <circle cx="9" cy="12" r="1.8" />
                                <circle cx="15" cy="12" r="1.8" />
                                <circle cx="9" cy="18" r="1.8" />
                                <circle cx="15" cy="18" r="1.8" />
                              </svg>
                            </button>
                          </>
                        ) : null}

                        <div className={editMode ? 'widget-inner locked' : 'widget-inner'}>
                          {content}
                        </div>
                      </div>
                    </div>
                  )
                })}

                {activeDropIndex >= widgetOrder.length && activeDropIndex !== -1 ? (
                  <div className="widget-drop-slot" aria-hidden="true">
                    <span>اینجا رها کنید</span>
                  </div>
                ) : null}
              </>
            )
          })()}
        </div>
      )}

      <WidgetGallerySheet
        open={galleryOpen}
        activeIds={widgetOrder}
        onAddEnd={handleAddWidgetEnd}
        onStartFloatingAdd={handleStartFloatingAdd}
        onClose={() => setGalleryOpen(false)}
      />

      {kpiLayoutOpen && typeof document !== 'undefined'
        ? createPortal(
            <KpiLayoutSheet
              open={kpiLayoutOpen}
              layout={kpiLayout}
              onChange={updateKpiLayout}
              onClose={() => setKpiLayoutOpen(false)}
            />,
            document.body,
          )
        : null}

      {floatingDrag && typeof document !== 'undefined' ? createPortal(
        (() => {
          const vw = typeof window !== 'undefined' ? window.innerWidth : 400
          const gx = Math.max(12, Math.min(vw - 202, floatingDrag.x - 95))
          const gy = Math.max(12, floatingDrag.y - 62)
          return (
            <div
              className="wg-floating-ghost"
              style={{
                transform: `translate3d(${gx}px, ${gy}px, 0) scale(1.04)`,
              }}
              aria-hidden="true"
            >
              <div className="wg-card-preview" style={{ height: 64 }}>
                <WidgetMiniPreview kind={WIDGET_META_MAP[floatingDrag.id].preview} />
              </div>
              <strong className="wg-floating-title">{WIDGET_META_MAP[floatingDrag.id].title}</strong>
              <span className="wg-floating-hint">
                {floatingDrag.source === 'reorder' ? 'در حال جابه‌جایی' : 'در حال افزودن'}
              </span>
            </div>
          )
        })(),
        document.body,
      ) : null}

      {kpiDrag && typeof document !== 'undefined' ? createPortal(
        (() => {
          const vw = typeof window !== 'undefined' ? window.innerWidth : 400
          const gx = Math.max(12, Math.min(vw - 196, kpiDrag.x - 92))
          const gy = Math.max(12, kpiDrag.y - 42)
          const hint = kpiDrag.zone ? KPI_DROP_ZONE_LABELS[kpiDrag.zone] : 'لبه کناری: ۲‌ستونه · مرکز: ادغام'
          return (
            <div
              className="kpi-floating-ghost"
              style={{ transform: `translate3d(${gx}px, ${gy}px, 0) scale(1.04)` }}
              aria-hidden="true"
            >
              <strong className="kpi-floating-title">{KPI_CARD_META[kpiDrag.cardId].label}</strong>
              <span className={`kpi-floating-hint${kpiDrag.zone ? ' is-active' : ''}`}>{hint}</span>
            </div>
          )
        })(),
        document.body,
      ) : null}
    </div>
  )
}

function OverallProgressRing({ ratio }: { ratio: number }) {
  const r = 38
  const c = 2 * Math.PI * r
  const clamped = Math.min(100, Math.max(0, ratio))
  const filled = (clamped / 100) * c
  return (
    <svg className="ob-overall-ring" viewBox="0 0 100 100" role="img" aria-label={`${toFaDigits(clamped)} درصد پرداخت شده`}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--hy-expense)" strokeOpacity="0.22" strokeWidth="11" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        stroke="var(--hy-income)"
        strokeWidth="11"
        strokeLinecap="round"
        strokeDasharray={`${filled} ${c - filled}`}
        transform="rotate(-90 50 50)"
      />
      <text x="50" y="56" textAnchor="middle">{toFaDigits(clamped)}٪</text>
    </svg>
  )
}

function InstallmentsMonthlyBarChart({
  points,
  selectedMonth,
  onSelectMonth,
}: {
  points: MonthlyObligationPoint[]
  selectedMonth: number
  onSelectMonth: (month: number) => void
}) {
  const values = points.map((pt) => pt.dueTotal)
  const maxVal = Math.max(1, ...values)
  const width = 480
  const height = 162
  const padX = 16
  const top = 16
  const base = 122
  const usableW = width - padX * 2
  const slotW = usableW / 12
  const barW = Math.min(22, slotW * 0.62)

  return (
    <div style={{ width: '100%', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
      <svg
        className="home-chart"
        viewBox={`0 0 ${width} ${height}`}
        style={{ minWidth: 380, width: '100%', height: 162, display: 'block' }}
        role="img"
        aria-label="نمودار ماهانه اقساط"
      >
        {[0, 0.5, 1].map((frac) => {
          const y = base - frac * (base - top)
          return <line key={frac} x1={padX} x2={width - padX} y1={y} y2={y} className="grid" />
        })}

        {points.map((pt, idx) => {
          // RTL visual order: Farvardin on the right, Esfand on the left
          const cx = padX + (11 - idx + 0.5) * slotW
          const x = cx - barW / 2
          const isSelected = pt.month === selectedMonth
          const barTotal = values[idx] ?? 0
          const totalH = (barTotal / maxVal) * (base - top)
          const paidH = pt.dueTotal > 0 ? (pt.paidTotal / maxVal) * (base - top) : 0
          const remH = Math.max(0, totalH - paidH)

          return (
            <g
              key={pt.month}
              onClick={() => onSelectMonth(pt.month)}
              style={{ cursor: 'pointer' }}
            >
              {isSelected ? (
                <rect
                  x={cx - slotW / 2 + 2}
                  y={top - 6}
                  width={slotW - 4}
                  height={base - top + 36}
                  rx={8}
                  fill="rgba(13, 148, 136, 0.12)"
                />
              ) : null}

              {paidH > 0 ? (
                <rect
                  x={x}
                  y={base - paidH}
                  width={barW}
                  height={paidH}
                  rx={3}
                  fill="var(--hy-income)"
                  opacity={isSelected ? 1 : 0.74}
                />
              ) : null}
              {remH > 0 ? (
                <rect
                  x={x}
                  y={base - paidH - remH}
                  width={barW}
                  height={remH}
                  rx={3}
                  fill="var(--hy-expense)"
                  opacity={isSelected ? 1 : 0.74}
                />
              ) : null}
              {totalH === 0 ? (
                <rect x={x} y={base - 2} width={barW} height={2} rx={1} fill="rgba(148, 163, 184, 0.38)" />
              ) : null}

              <text
                x={cx}
                y="144"
                textAnchor="middle"
                fontSize="11"
                fontWeight={isSelected ? 800 : 500}
                fill={isSelected ? 'var(--hy-teal)' : 'currentColor'}
              >
                {pt.shortLabel}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

function CategoryMonthlyBarChart({
  points,
  selectedMonth,
  prevMonth,
  average,
  kind,
  categoryName,
  compact = false,
  onSelectMonth,
}: {
  points: MonthlyCategoryPoint[]
  selectedMonth: number
  prevMonth: number | null
  average: number
  kind: 'expense' | 'income'
  categoryName: string
  compact?: boolean
  onSelectMonth: (month: number) => void
}) {
  const maxVal = Math.max(1, average, ...points.map((pt) => pt.amount))
  const width = 480
  const height = compact ? 104 : 162
  const padX = 16
  const top = compact ? 10 : 16
  const base = compact ? 78 : 122
  const bandPad = compact ? 24 : 36
  const labelY = compact ? 95 : 144
  const usableW = width - padX * 2
  const slotW = usableW / 12
  const barW = Math.min(22, slotW * 0.62)
  const isExpense = kind === 'expense'
  const activeColor = isExpense ? 'var(--hy-teal)' : 'var(--hy-income)'
  const bandFill = isExpense ? 'rgba(13, 148, 136, 0.12)' : 'rgba(22, 163, 74, 0.12)'
  const avgY = average > 0 ? base - (average / maxVal) * (base - top) : null

  return (
    <div style={{ width: '100%', height: '100%', overflowX: 'auto', overflowY: 'hidden', WebkitOverflowScrolling: 'touch' }}>
      <svg
        className="home-chart"
        viewBox={`0 0 ${width} ${height}`}
        style={{ minWidth: 380, width: '100%', height: `${height}px`, display: 'block' }}
        role="img"
        aria-label={`نمودار مقایسه ماهانه دسته ${categoryName}`}
      >
        {[0, 0.5, 1].map((frac) => {
          const y = base - frac * (base - top)
          return <line key={frac} x1={padX} x2={width - padX} y1={y} y2={y} className="grid" />
        })}

        {points.map((pt, idx) => {
          // RTL visual order: Farvardin on the right, Esfand on the left
          const cx = padX + (11 - idx + 0.5) * slotW
          const x = cx - barW / 2
          const isSelected = pt.month === selectedMonth
          const isPrev = prevMonth !== null && pt.month === prevMonth
          const barH = pt.amount > 0 ? Math.max(3, (pt.amount / maxVal) * (base - top)) : 0

          return (
            <g
              key={pt.month}
              onClick={() => onSelectMonth(pt.month)}
              style={{ cursor: 'pointer' }}
            >
              {isSelected ? (
                <rect
                  x={cx - slotW / 2 + 2}
                  y={top - 6}
                  width={slotW - 4}
                  height={base - top + bandPad}
                  rx={8}
                  fill={bandFill}
                />
              ) : null}

              {barH > 0 ? (
                <rect
                  x={x}
                  y={base - barH}
                  width={barW}
                  height={barH}
                  rx={4}
                  fill={activeColor}
                  opacity={isSelected ? 1 : isPrev ? 0.68 : 0.36}
                />
              ) : (
                <rect x={x} y={base - 2} width={barW} height={2} rx={1} fill="rgba(148, 163, 184, 0.38)" />
              )}

              <text
                x={cx}
                y={labelY}
                textAnchor="middle"
                fontSize={compact ? '10.5' : '11'}
                fontWeight={isSelected ? 800 : isPrev ? 700 : 500}
                fill={isSelected ? activeColor : 'currentColor'}
              >
                {pt.shortLabel}
              </text>
            </g>
          )
        })}

        {avgY !== null ? (
          <line
            x1={padX}
            x2={width - padX}
            y1={avgY}
            y2={avgY}
            stroke="var(--hy-text-secondary)"
            strokeWidth="1.4"
            strokeDasharray="4 4"
            opacity="0.72"
            pointerEvents="none"
          />
        ) : null}
      </svg>
    </div>
  )
}

function insightText(
  series: Array<{ income: number; expense: number }>,
  income: number,
  expense: number,
  net: number,
  formatCompact: (amount: number) => string,
) {
  if (series.every((point) => point.income === 0 && point.expense === 0)) {
    return 'با ثبت چند درآمد و هزینه، اینجا جمع‌بندی وضع حساب را می‌بینید.'
  }
  const prev = series[series.length - 2]
  const curr = series[series.length - 1]
  if (prev && curr && prev.expense > 0 && curr.expense > prev.expense) {
    const rise = Math.round(((curr.expense - prev.expense) / prev.expense) * 100)
    return `هزینه این ماه ${toFaDigits(rise)}٪ بیشتر از ماه قبل است. اگر همین روند بماند، تا پایان ماه فشار روی موجودی بیشتر می‌شود.`
  }
  if (net > 0 && income > 0) {
    return `این ماه ${formatCompact(net)} از هزینه جلو هستید. این مازاد می‌تواند به پس‌انداز یا قسط‌های نزدیک برسد.`
  }
  if (expense > income) {
    return 'هزینه این ماه از درآمد بیشتر شده است. دسته‌های بزرگ‌تر را در ترکیب هزینه‌ها ببینید تا موجودی حفظ شود.'
  }
  return 'درآمد و هزینه این ماه نزدیک هم‌اند. ثبت منظم، تصویر ماه بعد را دقیق‌تر می‌کند.'
}

function CashflowChart({
  series,
  max,
}: {
  series: Array<{ label: string; income: number; expense: number }>
  max: number
}) {
  const width = Math.max(320, series.length * 48)
  const height = 150
  const padX = 22
  const top = 16
  const base = 112
  const step = series.length > 1 ? (width - padX * 2) / (series.length - 1) : 0
  const xAt = (index: number) => padX + (series.length - 1 - index) * step
  const yAt = (value: number) => base - (value / max) * (base - top)
  const path = (key: 'income' | 'expense') =>
    series.map((point, index) => `${index === 0 ? 'M' : 'L'} ${xAt(index)} ${yAt(point[key])}`).join(' ')

  return (
    <div style={{ width: '100%', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
      <svg
        className="home-chart"
        viewBox={`0 0 ${width} ${height}`}
        style={{ minWidth: width, height: 150, display: 'block' }}
        role="img"
        aria-label="نمودار جریان نقدی"
      >
        {[0, 1, 2].map((line) => (
          <line key={line} x1={padX} x2={width - padX} y1={top + line * 32} y2={top + line * 32} className="grid" />
        ))}
        <path d={path('income')} className="line income" />
        <path d={path('expense')} className="line expense" />
        {series.map((point, index) => (
          <g key={index}>
            <circle cx={xAt(index)} cy={yAt(point.income)} r="3.2" className="point income" />
            <circle cx={xAt(index)} cy={yAt(point.expense)} r="3.2" className="point expense" />
            <text x={xAt(index)} y="138" textAnchor="middle" fontSize="11">{point.label}</text>
          </g>
        ))}
      </svg>
    </div>
  )
}

function Donut({ ratio }: { ratio: number }) {
  const r = 42
  const c = 2 * Math.PI * r
  const filled = (Math.min(100, Math.max(0, ratio)) / 100) * c
  return (
    <svg className="home-donut" viewBox="0 0 120 120" role="img" aria-label={`${toFaDigits(ratio)} درصد`}>
      <circle cx="60" cy="60" r={r} className="track" />
      <circle
        cx="60"
        cy="60"
        r={r}
        className="value"
        strokeDasharray={`${filled} ${c - filled}`}
        transform="rotate(-90 60 60)"
      />
      <text x="60" y="66" textAnchor="middle">{toFaDigits(ratio)}٪</text>
    </svg>
  )
}
