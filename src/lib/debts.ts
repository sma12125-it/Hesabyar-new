import { addJalaliMonthsIso } from './jalaali'
import { isValidIsoDate } from './iso'
import type { DebtInstallmentItem, DebtLoan } from '../types'

export function isDebtInstallmentMode(debt: Pick<DebtLoan, 'repaymentMode' | 'installments'>): boolean {
  return debt.repaymentMode === 'installment' || Boolean(debt.installments && debt.installments.length > 0)
}

export function clampInstallmentCount(count: number): number {
  const n = Math.floor(Number(count))
  if (!Number.isFinite(n) || n < 2) return 2
  return Math.min(120, n)
}

/**
 * Splits a debt/loan total evenly across `count` monthly Jalali installments,
 * putting any integer remainder on the final installment so the sum equals `totalAmount`.
 */
export function buildDebtInstallments(
  totalAmount: number,
  count: number,
  startDate: string,
  existing: DebtInstallmentItem[] = [],
  idPrefix = 'di',
): DebtInstallmentItem[] {
  const safeTotal = Math.max(0, Math.round(Number(totalAmount) || 0))
  const safeCount = clampInstallmentCount(count)
  const anchor = isValidIsoDate(startDate) ? startDate : new Date().toISOString().slice(0, 10)
  const baseAmount = Math.floor(safeTotal / safeCount)
  const remainder = safeTotal - baseAmount * safeCount

  const existingByIndex = new Map<number, DebtInstallmentItem>()
  for (const row of existing) {
    if (Number.isInteger(row.index) && row.index >= 1) {
      existingByIndex.set(row.index, row)
    }
  }

  const out: DebtInstallmentItem[] = []
  for (let i = 1; i <= safeCount; i++) {
    const dueDate = i === 1 ? anchor : addJalaliMonthsIso(anchor, i - 1)
    const prev = existingByIndex.get(i)
    const amount = i === safeCount ? baseAmount + remainder : baseAmount
    out.push({
      id: prev?.id || `${idPrefix}_${i}`,
      index: i,
      dueDate,
      amount,
      status: prev?.status === 'paid' ? 'paid' : 'pending',
      paidAt: prev?.status === 'paid' ? prev.paidAt : undefined,
      transactionId: prev?.status === 'paid' ? prev.transactionId : undefined,
    })
  }
  return out
}

export function normalizeDebtInstallments(raw: unknown): DebtInstallmentItem[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  const out: DebtInstallmentItem[] = []
  raw.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return
    const item = entry as Record<string, unknown>
    const index = Number(item.index ?? idx + 1)
    const amount = Math.max(0, Math.round(Number(item.amount ?? 0)))
    const dueDate = typeof item.dueDate === 'string' && isValidIsoDate(item.dueDate) ? item.dueDate : ''
    if (!dueDate) return
    const status = item.status === 'paid' ? 'paid' : 'pending'
    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `di_${index}`,
      index: Number.isInteger(index) && index >= 1 ? index : idx + 1,
      dueDate,
      amount,
      status,
      paidAt: status === 'paid' && typeof item.paidAt === 'string' ? item.paidAt : undefined,
      transactionId: typeof item.transactionId === 'string' ? item.transactionId : undefined,
    })
  })
  if (out.length === 0) return undefined
  return out.sort((a, b) => a.index - b.index)
}

export function debtPaidCount(debt: DebtLoan): number {
  if (!debt.installments?.length) return debt.status === 'settled' ? 1 : 0
  return debt.installments.filter((it) => it.status === 'paid').length
}

export function debtRepaidTotal(debt: DebtLoan): number {
  if (debt.installments?.length) {
    return debt.installments.reduce((sum, it) => sum + (it.status === 'paid' ? it.amount : 0), 0)
  }
  if (debt.status === 'settled') return debt.amount
  return Math.max(0, debt.repaidAmount ?? 0)
}

export function debtRemainingAmount(debt: DebtLoan): number {
  if (debt.status === 'settled') return 0
  if (debt.installments?.length) {
    return debt.installments.reduce((sum, it) => sum + (it.status === 'paid' ? 0 : it.amount), 0)
  }
  return Math.max(0, debt.amount - (debt.repaidAmount ?? 0))
}

export function debtNextDueDate(debt: DebtLoan): string | undefined {
  if (debt.status === 'settled') return undefined
  if (debt.installments?.length) {
    const nextPending = debt.installments
      .filter((it) => it.status !== 'paid')
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]
    return nextPending?.dueDate ?? debt.dueDate
  }
  return debt.dueDate
}

export function debtInstallmentsSig(items: DebtInstallmentItem[] | undefined): string {
  if (!items?.length) return ''
  return items
    .slice()
    .sort((a, b) => a.index - b.index)
    .map((it) => `${it.id}:${it.index}:${it.dueDate}:${it.amount}:${it.status}:${it.paidAt ?? ''}`)
    .join('|')
}
