import { JALALI_MONTHS, addJalaliMonths, isoToJalali } from './jalaali'
import { isDebtInstallmentMode } from './debts'
import type { DebtLoan, InstallmentItem, Transaction } from '../types'

export interface MonthlyObligationPoint {
  year: number
  month: number // 1..12
  label: string
  shortLabel: string
  dueTotal: number
  paidTotal: number
  remainingTotal: number
  installmentsDue: number
  installmentsPaid: number
  debtsDue: number
  debtsPaid: number
  cumulativePaid: number
  remainingAfterMonth: number
}

export interface InstallmentDebtOverview {
  points: MonthlyObligationPoint[]
  selectedMonthPoint: MonthlyObligationPoint
  allInstallmentsTotal: number
  allInstallmentsPaid: number
  allInstallmentsRemaining: number
  allBorrowedDebtsRemaining: number
  yearDueTotal: number
  yearPaidTotal: number
  yearRemainingTotal: number
}

export function buildInstallmentDebtOverview(
  selectedYear: number,
  selectedMonth: number,
  items: InstallmentItem[],
  debts: DebtLoan[],
): InstallmentDebtOverview {
  const safeMonth = Math.min(12, Math.max(1, Math.floor(selectedMonth) || 1))
  const points: MonthlyObligationPoint[] = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1
    const fullName = JALALI_MONTHS[idx] ?? String(m)
    return {
      year: selectedYear,
      month: m,
      label: fullName,
      shortLabel: fullName.slice(0, 3),
      dueTotal: 0,
      paidTotal: 0,
      remainingTotal: 0,
      installmentsDue: 0,
      installmentsPaid: 0,
      debtsDue: 0,
      debtsPaid: 0,
      cumulativePaid: 0,
      remainingAfterMonth: 0,
    }
  })

  let allInstallmentsTotal = 0
  let allInstallmentsPaid = 0
  let allInstallmentsRemaining = 0

  for (const item of items) {
    const amt = Math.max(0, Number(item.amount) || 0)
    allInstallmentsTotal += amt
    if (item.status === 'paid') allInstallmentsPaid += amt
    else allInstallmentsRemaining += amt

    const j = isoToJalali(item.dueDate)
    if (!j || j.jy !== selectedYear) continue
    const pt = points[j.jm - 1]
    if (!pt) continue
    pt.installmentsDue += amt
    pt.dueTotal += amt
    if (item.status === 'paid') {
      pt.installmentsPaid += amt
      pt.paidTotal += amt
    }
  }

  let allBorrowedDebtsRemaining = 0

  for (const debt of debts) {
    if (debt.direction !== 'borrowed') continue
    if (isDebtInstallmentMode(debt) && debt.installments?.length) {
      for (const di of debt.installments) {
        const amt = Math.max(0, Number(di.amount) || 0)
        if (di.status !== 'paid' && debt.status !== 'settled') {
          allBorrowedDebtsRemaining += amt
        }
        const j = isoToJalali(di.dueDate)
        if (!j || j.jy !== selectedYear) continue
        const pt = points[j.jm - 1]
        if (!pt) continue
        pt.debtsDue += amt
        pt.dueTotal += amt
        if (di.status === 'paid' || debt.status === 'settled') {
          pt.debtsPaid += amt
          pt.paidTotal += amt
        }
      }
    } else {
      const amt = Math.max(0, Number(debt.amount) || 0)
      if (debt.status !== 'settled') {
        allBorrowedDebtsRemaining += Math.max(0, amt - (debt.repaidAmount ?? 0))
      }
      if (!debt.dueDate) continue
      const j = isoToJalali(debt.dueDate)
      if (!j || j.jy !== selectedYear) continue
      const pt = points[j.jm - 1]
      if (!pt) continue
      pt.debtsDue += amt
      pt.dueTotal += amt
      if (debt.status === 'settled') {
        pt.debtsPaid += amt
        pt.paidTotal += amt
      }
    }
  }

  let yearDueTotal = 0
  let yearPaidTotal = 0
  let runningPaid = 0

  for (const pt of points) {
    pt.remainingTotal = Math.max(0, pt.dueTotal - pt.paidTotal)
    yearDueTotal += pt.dueTotal
    yearPaidTotal += pt.paidTotal
    runningPaid += pt.paidTotal
    pt.cumulativePaid = runningPaid
  }

  const yearRemainingTotal = Math.max(0, yearDueTotal - yearPaidTotal)
  let runningRemaining = yearRemainingTotal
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
    allBorrowedDebtsRemaining,
    yearDueTotal,
    yearPaidTotal,
    yearRemainingTotal,
  }
}

export function stepJalaliMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const next = addJalaliMonths(year, month, delta)
  return { year: next.jy, month: next.jm }
}

export interface MonthlyCategoryPoint {
  year: number
  month: number // 1..12
  label: string
  shortLabel: string
  amount: number
  txCount: number
}

export interface CategoryMonthlyOverview {
  points: MonthlyCategoryPoint[]
  selectedMonthPoint: MonthlyCategoryPoint
  prevMonthAmount: number
  prevMonthLabel: string
  prevMonthYear: number
  deltaFromPrev: number
  deltaPercent: number | null
  yearTotal: number
  activeMonthCount: number
  monthlyAverage: number
  maxMonthAmount: number
  peakMonth: MonthlyCategoryPoint | null
}

export function buildCategoryMonthlyOverview(
  selectedYear: number,
  selectedMonth: number,
  categoryId: string,
  kind: 'expense' | 'income',
  transactions: Transaction[],
): CategoryMonthlyOverview {
  const safeMonth = Math.min(12, Math.max(1, Math.floor(selectedMonth) || 1))
  const prev = addJalaliMonths(selectedYear, safeMonth, -1)
  const prevMonthLabel = JALALI_MONTHS[prev.jm - 1] ?? String(prev.jm)

  const points: MonthlyCategoryPoint[] = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1
    const fullName = JALALI_MONTHS[idx] ?? String(m)
    return {
      year: selectedYear,
      month: m,
      label: fullName,
      shortLabel: fullName.slice(0, 3),
      amount: 0,
      txCount: 0,
    }
  })

  let prevMonthAmount = 0

  for (const tx of transactions) {
    if (tx.kind !== kind || tx.categoryId !== categoryId) continue
    const j = isoToJalali(tx.date)
    if (!j) continue
    const amt = Math.max(0, Number(tx.amount) || 0)

    if (j.jy === selectedYear) {
      const pt = points[j.jm - 1]
      if (pt) {
        pt.amount += amt
        pt.txCount += 1
      }
    }

    if (j.jy === prev.jy && j.jm === prev.jm) {
      prevMonthAmount += amt
    }
  }

  let yearTotal = 0
  let activeMonthCount = 0
  let maxMonthAmount = 0
  let peakMonth: MonthlyCategoryPoint | null = null

  for (const pt of points) {
    yearTotal += pt.amount
    if (pt.amount > 0) activeMonthCount += 1
    if (pt.amount > maxMonthAmount) {
      maxMonthAmount = pt.amount
      peakMonth = pt
    }
  }

  const selectedMonthPoint = points[safeMonth - 1]!
  const monthlyAverage = activeMonthCount > 0 ? Math.round(yearTotal / activeMonthCount) : 0
  const deltaFromPrev = selectedMonthPoint.amount - prevMonthAmount
  const deltaPercent = prevMonthAmount > 0 ? Math.round((deltaFromPrev / prevMonthAmount) * 100) : null

  return {
    points,
    selectedMonthPoint,
    prevMonthAmount,
    prevMonthLabel,
    prevMonthYear: prev.jy,
    deltaFromPrev,
    deltaPercent,
    yearTotal,
    activeMonthCount,
    monthlyAverage,
    maxMonthAmount,
    peakMonth,
  }
}

export function getCategoryMonthTransactions(
  year: number,
  month: number,
  categoryId: string,
  kind: 'expense' | 'income',
  transactions: Transaction[],
): Transaction[] {
  const safeMonth = Math.min(12, Math.max(1, Math.floor(month) || 1))
  return transactions
    .filter((tx) => {
      if (tx.kind !== kind || tx.categoryId !== categoryId) return false
      const j = isoToJalali(tx.date)
      return Boolean(j && j.jy === year && j.jm === safeMonth)
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1
      return (b.createdAt ?? 0) - (a.createdAt ?? 0)
    })
}
