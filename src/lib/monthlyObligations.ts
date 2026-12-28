import { useEffect, useState } from 'react'
import { isDebtInstallmentMode } from './debts'
import { JALALI_MONTHS } from './jalaali'
import { monthKey } from './reports'
import { persistSavedFilter, readLocalSavedFilter, type SavedFilterKey } from './savedFilters'
import type { MonthlyObligationPoint } from './dashboardChart'
import type { Cheque, DebtLoan, InstallmentItem, InstallmentPlan } from '../types'

export type MonthlyObligationSource = 'installments' | 'datedDebts' | 'undatedDebts' | 'cheques'
export type KpiIncomeSource = 'datedReceivables' | 'undatedReceivables' | 'receivableCheques'

export const MONTHLY_OBLIGATION_FILTER_KEY = 'hy_filter_monthly_obligations' as const
export const KPI_OBLIGATION_FILTER_KEY = 'hy_filter_kpi_obligations' as const
export const KPI_INFLOW_FILTER_KEY = 'hy_filter_kpi_inflows' as const

export const DEFAULT_MONTHLY_OBLIGATION_SOURCES: MonthlyObligationSource[] = ['installments']
export const DEFAULT_KPI_INFLOW_SOURCES: KpiIncomeSource[] = []

export const MONTHLY_OBLIGATION_SOURCE_META: Array<{
  key: MonthlyObligationSource
  label: string
  icon: string
}> = [
  { key: 'installments', label: 'اقساط ثابت', icon: '📅' },
  { key: 'datedDebts', label: 'بدهی‌های تاریخ‌دار', icon: '🗓️' },
  { key: 'undatedDebts', label: 'بدهی‌های بدون تاریخ', icon: '⏳' },
  { key: 'cheques', label: 'چک‌های صادره همان ماه', icon: '🧾' },
]

export const KPI_INFLOW_SOURCE_META: Array<{
  key: KpiIncomeSource
  label: string
  icon: string
}> = [
  { key: 'datedReceivables', label: 'طلب‌های تاریخ‌دار', icon: '🗓️' },
  { key: 'undatedReceivables', label: 'طلب‌های بدون تاریخ', icon: '⏳' },
  { key: 'receivableCheques', label: 'چک‌های دریافتی', icon: '💵' },
]

const VALID_KEYS = new Set<MonthlyObligationSource>([
  'installments',
  'datedDebts',
  'undatedDebts',
  'cheques',
])

const VALID_INFLOW_KEYS = new Set<KpiIncomeSource>([
  'datedReceivables',
  'undatedReceivables',
  'receivableCheques',
])

export function normalizeObligationSources(raw: unknown): MonthlyObligationSource[] {
  if (!Array.isArray(raw)) return [...DEFAULT_MONTHLY_OBLIGATION_SOURCES]
  const filtered = raw.filter(
    (k): k is MonthlyObligationSource => typeof k === 'string' && VALID_KEYS.has(k as MonthlyObligationSource),
  )
  return Array.from(new Set(filtered))
}

function readSourcesByKey(key: SavedFilterKey): MonthlyObligationSource[] {
  return normalizeObligationSources(
    readLocalSavedFilter<MonthlyObligationSource[]>(
      key,
      DEFAULT_MONTHLY_OBLIGATION_SOURCES,
    ),
  )
}

function saveSourcesByKey(key: SavedFilterKey, eventName: string, next: MonthlyObligationSource[]): void {
  const clean = normalizeObligationSources(next)
  persistSavedFilter(key, clean)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(eventName))
  }
}

function useSourcesByKey(
  key: SavedFilterKey,
  eventName: string,
): [MonthlyObligationSource[], (next: MonthlyObligationSource[]) => void] {
  const [sources, setSources] = useState<MonthlyObligationSource[]>(() => readSourcesByKey(key))

  useEffect(() => {
    const sync = () => setSources(readSourcesByKey(key))
    window.addEventListener(eventName, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(eventName, sync)
      window.removeEventListener('storage', sync)
    }
  }, [key, eventName])

  const update = (next: MonthlyObligationSource[]) => {
    const clean = normalizeObligationSources(next)
    setSources(clean)
    saveSourcesByKey(key, eventName, clean)
  }

  return [sources, update]
}

export function readMonthlyObligationSources(): MonthlyObligationSource[] {
  return readSourcesByKey(MONTHLY_OBLIGATION_FILTER_KEY)
}

export function saveMonthlyObligationSources(next: MonthlyObligationSource[]): void {
  saveSourcesByKey(MONTHLY_OBLIGATION_FILTER_KEY, 'hy-filters-updated', next)
}

export function useMonthlyObligationSources(): [
  MonthlyObligationSource[],
  (next: MonthlyObligationSource[]) => void,
] {
  return useSourcesByKey(MONTHLY_OBLIGATION_FILTER_KEY, 'hy-filters-updated')
}

export function readKpiObligationSources(): MonthlyObligationSource[] {
  return readSourcesByKey(KPI_OBLIGATION_FILTER_KEY)
}

export function saveKpiObligationSources(next: MonthlyObligationSource[]): void {
  saveSourcesByKey(KPI_OBLIGATION_FILTER_KEY, 'hy-kpi-filters-updated', next)
}

export function useKpiObligationSources(): [
  MonthlyObligationSource[],
  (next: MonthlyObligationSource[]) => void,
] {
  return useSourcesByKey(KPI_OBLIGATION_FILTER_KEY, 'hy-kpi-filters-updated')
}

export function normalizeInflowSources(raw: unknown): KpiIncomeSource[] {
  if (!Array.isArray(raw)) return [...DEFAULT_KPI_INFLOW_SOURCES]
  const filtered = raw.filter(
    (k): k is KpiIncomeSource => typeof k === 'string' && VALID_INFLOW_KEYS.has(k as KpiIncomeSource),
  )
  return Array.from(new Set(filtered))
}

function readInflowSources(): KpiIncomeSource[] {
  return normalizeInflowSources(
    readLocalSavedFilter<KpiIncomeSource[]>(KPI_INFLOW_FILTER_KEY, DEFAULT_KPI_INFLOW_SOURCES),
  )
}

export function saveKpiInflowSources(next: KpiIncomeSource[]): void {
  const clean = normalizeInflowSources(next)
  persistSavedFilter(KPI_INFLOW_FILTER_KEY, clean)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('hy-kpi-filters-updated'))
  }
}

export function useKpiInflowSources(): [
  KpiIncomeSource[],
  (next: KpiIncomeSource[]) => void,
] {
  const [sources, setSources] = useState<KpiIncomeSource[]>(() => readInflowSources())

  useEffect(() => {
    const sync = () => setSources(readInflowSources())
    window.addEventListener('hy-kpi-filters-updated', sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener('hy-kpi-filters-updated', sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  const update = (next: KpiIncomeSource[]) => {
    const clean = normalizeInflowSources(next)
    setSources(clean)
    saveKpiInflowSources(clean)
  }

  return [sources, update]
}

export function kpiInflowLabel(sources: KpiIncomeSource[]): string {
  if (sources.length === 0) return ''
  if (sources.length === 1) {
    switch (sources[0]) {
      case 'datedReceivables':
        return 'طلب تاریخ‌دار'
      case 'undatedReceivables':
        return 'طلب بدون تاریخ'
      case 'receivableCheques':
        return 'چک دریافتی'
    }
  }
  return 'مطالبات و چک‌های دریافتی'
}

export function monthlyObligationLabel(sources: MonthlyObligationSource[]): string {
  if (sources.length === 0) return 'تعهدات انتخاب‌شده'
  if (sources.length === 1) {
    switch (sources[0]) {
      case 'installments':
        return 'اقساط ثابت ماه'
      case 'datedDebts':
        return 'بدهی تاریخ‌دار'
      case 'undatedDebts':
        return 'بدهی بدون تاریخ'
      case 'cheques':
        return 'چک‌های صادره ماه'
    }
  }
  return 'تعهدات انتخاب‌شده'
}

export function isDefaultObligationSources(sources: MonthlyObligationSource[]): boolean {
  return sources.length === 1 && sources[0] === 'installments'
}

export interface MonthlyObligationsSummary {
  total: number
  paidTotal: number
  remainingTotal: number
  totalCount: number
  paidCount: number
  dueEntityCount: number
  installmentsDue: number
  installmentsPaid: number
  datedDebtsDue: number
  datedDebtsPaid: number
  undatedDebtsDue: number
  chequesDue: number
  chequesPaid: number
  linkedPaidTxIds: Set<string>
  linkedInstallmentItemIds: Set<string>
}

export interface KpiInflowsSummary {
  total: number
  datedReceivablesDue: number
  undatedReceivablesDue: number
  receivableChequesDue: number
  linkedReceivedTxIds: Set<string>
}

export function computeMonthlyObligationsSummary(params: {
  flowKey: string
  sources: MonthlyObligationSource[]
  plans: InstallmentPlan[]
  items: InstallmentItem[]
  debts: DebtLoan[]
  cheques: Cheque[]
}): MonthlyObligationsSummary {
  const { flowKey, sources, plans, items, debts, cheques } = params
  const enabled = new Set(sources)
  const validPlanIds = new Set(plans.map((p) => p.id))
  const linkedPaidTxIds = new Set<string>()
  const linkedInstallmentItemIds = new Set<string>()
  const entityIds = new Set<string>()

  let installmentsDue = 0
  let installmentsPaid = 0
  let datedDebtsDue = 0
  let datedDebtsPaid = 0
  let undatedDebtsDue = 0
  let chequesDue = 0
  let chequesPaid = 0
  let totalCount = 0
  let paidCount = 0

  if (enabled.has('installments')) {
    for (const item of items) {
      if (!validPlanIds.has(item.planId)) continue
      if (monthKey(item.dueDate) !== flowKey) continue
      const amt = Math.max(0, Number(item.amount) || 0)
      installmentsDue += amt
      totalCount += 1
      entityIds.add(`plan:${item.planId}`)
      if (item.status === 'paid') {
        installmentsPaid += amt
        paidCount += 1
        linkedInstallmentItemIds.add(item.id)
        if (item.transactionId) linkedPaidTxIds.add(item.transactionId)
      }
    }
  }

  if (enabled.has('datedDebts')) {
    for (const debt of debts) {
      if (debt.direction !== 'borrowed') continue
      if (isDebtInstallmentMode(debt) && debt.installments?.length) {
        for (const di of debt.installments) {
          if (!di.dueDate || monthKey(di.dueDate) !== flowKey) continue
          const amt = Math.max(0, Number(di.amount) || 0)
          datedDebtsDue += amt
          totalCount += 1
          entityIds.add(`debt:${debt.id}`)
          if (di.status === 'paid' || debt.status === 'settled') {
            datedDebtsPaid += amt
            paidCount += 1
            if (di.transactionId) linkedPaidTxIds.add(di.transactionId)
          }
        }
      } else if (debt.dueDate && monthKey(debt.dueDate) === flowKey) {
        const amt = Math.max(0, Number(debt.amount) || 0)
        const paid =
          debt.status === 'settled'
            ? amt
            : Math.min(amt, Math.max(0, Number(debt.repaidAmount) || 0))
        datedDebtsDue += amt
        datedDebtsPaid += paid
        totalCount += 1
        entityIds.add(`debt:${debt.id}`)
        if (debt.status === 'settled') {
          paidCount += 1
          if (debt.settlementTransactionId) linkedPaidTxIds.add(debt.settlementTransactionId)
        }
      }
    }
  }

  if (enabled.has('undatedDebts')) {
    for (const debt of debts) {
      if (debt.direction !== 'borrowed') continue
      if (debt.status === 'settled') continue
      if (isDebtInstallmentMode(debt) && debt.installments?.length) continue
      if (debt.dueDate) continue
      const remaining = Math.max(0, (Number(debt.amount) || 0) - (Number(debt.repaidAmount) || 0))
      if (remaining <= 0) continue
      undatedDebtsDue += remaining
      totalCount += 1
      entityIds.add(`debt:${debt.id}`)
    }
  }

  if (enabled.has('cheques')) {
    for (const cheque of cheques) {
      if (cheque.direction !== 'payable') continue
      if (cheque.status === 'unissued' || cheque.status === 'cancelled' || cheque.status === 'guarantee') {
        continue
      }
      if (!cheque.dueDate || monthKey(cheque.dueDate) !== flowKey) continue
      const amt = Math.max(0, Number(cheque.amount) || 0)
      chequesDue += amt
      totalCount += 1
      entityIds.add(`cheque:${cheque.id}`)
      if (cheque.status === 'cleared') {
        chequesPaid += amt
        paidCount += 1
        if (cheque.transactionId) linkedPaidTxIds.add(cheque.transactionId)
      }
    }
  }

  const total = installmentsDue + datedDebtsDue + undatedDebtsDue + chequesDue
  const paidTotal = installmentsPaid + datedDebtsPaid + chequesPaid
  const remainingTotal = Math.max(0, total - paidTotal)

  return {
    total,
    paidTotal,
    remainingTotal,
    totalCount,
    paidCount,
    dueEntityCount: entityIds.size,
    installmentsDue,
    installmentsPaid,
    datedDebtsDue,
    datedDebtsPaid,
    undatedDebtsDue,
    chequesDue,
    chequesPaid,
    linkedPaidTxIds,
    linkedInstallmentItemIds,
  }
}

export function computeKpiInflowsSummary(params: {
  flowKey: string
  sources: KpiIncomeSource[]
  debts: DebtLoan[]
  cheques: Cheque[]
}): KpiInflowsSummary {
  const { flowKey, sources, debts, cheques } = params
  const enabled = new Set(sources)
  const linkedReceivedTxIds = new Set<string>()

  let datedReceivablesDue = 0
  let undatedReceivablesDue = 0
  let receivableChequesDue = 0

  if (enabled.has('datedReceivables')) {
    for (const debt of debts) {
      if (debt.direction !== 'lent') continue
      if (isDebtInstallmentMode(debt) && debt.installments?.length) {
        for (const di of debt.installments) {
          if (!di.dueDate || monthKey(di.dueDate) !== flowKey) continue
          const amt = Math.max(0, Number(di.amount) || 0)
          if (di.status === 'paid' || debt.status === 'settled') {
            if (di.transactionId) {
              datedReceivablesDue += amt
              linkedReceivedTxIds.add(di.transactionId)
            }
          } else {
            datedReceivablesDue += amt
          }
        }
      } else if (debt.dueDate && monthKey(debt.dueDate) === flowKey) {
        const amt = Math.max(0, Number(debt.amount) || 0)
        if (debt.status === 'settled') {
          if (debt.settlementTransactionId) {
            datedReceivablesDue += amt
            linkedReceivedTxIds.add(debt.settlementTransactionId)
          }
        } else {
          const remaining = Math.max(0, amt - Math.max(0, Number(debt.repaidAmount) || 0))
          datedReceivablesDue += remaining
        }
      }
    }
  }

  if (enabled.has('undatedReceivables')) {
    for (const debt of debts) {
      if (debt.direction !== 'lent') continue
      if (debt.status === 'settled') continue
      if (isDebtInstallmentMode(debt) && debt.installments?.length) continue
      if (debt.dueDate) continue
      const remaining = Math.max(0, (Number(debt.amount) || 0) - (Number(debt.repaidAmount) || 0))
      if (remaining <= 0) continue
      undatedReceivablesDue += remaining
    }
  }

  if (enabled.has('receivableCheques')) {
    for (const cheque of cheques) {
      if (cheque.direction !== 'receivable') continue
      if (
        cheque.status === 'unissued' ||
        cheque.status === 'cancelled' ||
        cheque.status === 'guarantee' ||
        cheque.status === 'bounced'
      ) {
        continue
      }
      if (!cheque.dueDate || monthKey(cheque.dueDate) !== flowKey) continue
      const amt = Math.max(0, Number(cheque.amount) || 0)
      if (cheque.status === 'cleared') {
        if (cheque.transactionId) {
          receivableChequesDue += amt
          linkedReceivedTxIds.add(cheque.transactionId)
        }
      } else {
        receivableChequesDue += amt
      }
    }
  }

  return {
    total: datedReceivablesDue + undatedReceivablesDue + receivableChequesDue,
    datedReceivablesDue,
    undatedReceivablesDue,
    receivableChequesDue,
    linkedReceivedTxIds,
  }
}

export function buildMonthlyObligationsYearSeries(params: {
  selectedYear: number
  selectedMonth: number
  sources: MonthlyObligationSource[]
  plans: InstallmentPlan[]
  items: InstallmentItem[]
  debts: DebtLoan[]
  cheques: Cheque[]
}): {
  points: MonthlyObligationPoint[]
  selectedMonthPoint: MonthlyObligationPoint
  allInstallmentsTotal: number
  allInstallmentsPaid: number
  allInstallmentsRemaining: number
} {
  const { selectedYear, selectedMonth, sources, plans, items, debts, cheques } = params
  const safeMonth = Math.min(12, Math.max(1, Math.floor(selectedMonth) || 1))
  const validPlanIds = new Set(plans.map((p) => p.id))

  let allInstallmentsTotal = 0
  let allInstallmentsPaid = 0
  let allInstallmentsRemaining = 0
  for (const item of items) {
    if (!validPlanIds.has(item.planId)) continue
    const amt = Math.max(0, Number(item.amount) || 0)
    allInstallmentsTotal += amt
    if (item.status === 'paid') allInstallmentsPaid += amt
    else allInstallmentsRemaining += amt
  }

  let runningPaid = 0
  const points: MonthlyObligationPoint[] = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1
    const fullName = JALALI_MONTHS[idx] ?? String(m)
    const flowKey = `${selectedYear}-${String(m).padStart(2, '0')}`
    const s = computeMonthlyObligationsSummary({
      flowKey,
      sources,
      plans,
      items,
      debts,
      cheques,
    })
    runningPaid += s.paidTotal
    return {
      year: selectedYear,
      month: m,
      label: fullName,
      shortLabel: fullName.slice(0, 3),
      dueTotal: s.total,
      paidTotal: s.paidTotal,
      remainingTotal: s.remainingTotal,
      installmentsDue: s.installmentsDue,
      installmentsPaid: s.installmentsPaid,
      debtsDue: s.datedDebtsDue + s.undatedDebtsDue,
      debtsPaid: s.datedDebtsPaid,
      cumulativePaid: runningPaid,
      remainingAfterMonth: 0,
    }
  })

  const yearDue = points.reduce((sum, pt) => sum + pt.dueTotal, 0)
  const yearPaid = points.reduce((sum, pt) => sum + pt.paidTotal, 0)
  let runningRemaining = Math.max(0, yearDue - yearPaid)
  for (const pt of points) {
    pt.remainingAfterMonth = runningRemaining
    runningRemaining = Math.max(0, runningRemaining - pt.remainingTotal)
  }

  return {
    points,
    selectedMonthPoint: points[safeMonth - 1]!,
    allInstallmentsTotal,
    allInstallmentsPaid,
    allInstallmentsRemaining,
  }
}
