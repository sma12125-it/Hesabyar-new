import { describe, expect, it } from 'vitest'
import {
  buildDebtInstallments,
  debtNextDueDate,
  debtPaidCount,
  debtRemainingAmount,
  debtRepaidTotal,
  normalizeDebtInstallments,
} from '../lib/debts'
import { buildInstallmentDebtOverview, stepJalaliMonth } from '../lib/dashboardChart'
import { isSafeReceiptImageUrl, validateReceiptFile } from '../lib/receipts'
import { serializeDebtShareDetails } from '../lib/userShare'
import type { DebtLoan, InstallmentItem } from '../types'

describe('debt installments helpers', () => {
  it('splits total evenly and places remainder on the final installment', () => {
    const items = buildDebtInstallments(1_000_000, 3, '2026-03-21', [], 'd1')
    expect(items).toHaveLength(3)
    expect(items.map((x) => x.amount)).toEqual([333_333, 333_333, 333_334])
    expect(items.reduce((s, x) => s + x.amount, 0)).toBe(1_000_000)
    expect(items[0]!.dueDate).toBe('2026-03-21') // 1 Farvardin 1405
    expect(items[1]!.dueDate).toBe('2026-04-21') // 1 Ordibehesht 1405
    expect(items[2]!.dueDate).toBe('2026-05-22') // 1 Khordad 1405
  })

  it('preserves paid status when regenerating installment schedule', () => {
    const existing = [
      { id: 'd1_1', index: 1, dueDate: '2026-03-21', amount: 500_000, status: 'paid' as const, paidAt: '2026-03-22' },
    ]
    const next = buildDebtInstallments(1_000_000, 2, '2026-03-21', existing, 'd1')
    expect(next[0]!.status).toBe('paid')
    expect(next[0]!.paidAt).toBe('2026-03-22')
    expect(next[1]!.status).toBe('pending')
  })

  it('computes paid count, repaid total, remaining amount, and next due date', () => {
    const debt: DebtLoan = {
      id: 'debt_1',
      direction: 'borrowed',
      party: 'علی',
      amount: 900_000,
      note: '',
      status: 'active',
      createdAt: 1,
      repaymentMode: 'installment',
      installmentCount: 3,
      installments: [
        { id: 'i1', index: 1, dueDate: '2026-03-21', amount: 300_000, status: 'paid', paidAt: '2026-03-20' },
        { id: 'i2', index: 2, dueDate: '2026-04-21', amount: 300_000, status: 'pending' },
        { id: 'i3', index: 3, dueDate: '2026-05-21', amount: 300_000, status: 'pending' },
      ],
    }
    expect(debtPaidCount(debt)).toBe(1)
    expect(debtRepaidTotal(debt)).toBe(300_000)
    expect(debtRemainingAmount(debt)).toBe(600_000)
    expect(debtNextDueDate(debt)).toBe('2026-04-21')

    const serialized = serializeDebtShareDetails(debt)
    expect(serialized.repaymentMode).toBe('installment')
    expect(normalizeDebtInstallments(serialized.installments)).toHaveLength(3)
  })
})

describe('dashboard monthly installments and debts overview', () => {
  it('aggregates installments and borrowed debts by Jalali month and year', () => {
    const items: InstallmentItem[] = [
      { id: 'p1', planId: 'pl1', index: 1, dueDate: '2026-12-10', amount: 500_000, status: 'paid' }, // 19 Azar 1405
      { id: 'p2', planId: 'pl1', index: 2, dueDate: '2026-12-19', amount: 700_000, status: 'pending' }, // 28 Azar 1405
      { id: 'p3', planId: 'pl1', index: 3, dueDate: '2027-01-10', amount: 400_000, status: 'pending' }, // 20 Dey 1405
    ]
    const debts: DebtLoan[] = [
      {
        id: 'd1',
        direction: 'borrowed',
        party: 'رضا',
        amount: 300_000,
        dueDate: '2026-12-15', // 24 Azar 1405
        note: '',
        status: 'active',
        createdAt: 1,
      },
      {
        id: 'd2',
        direction: 'lent',
        party: 'سارا',
        amount: 999_000,
        dueDate: '2026-12-15',
        note: '',
        status: 'active',
        createdAt: 1,
      },
    ]

    const overview = buildInstallmentDebtOverview(1405, 9, items, debts)
    expect(overview.selectedMonthPoint.month).toBe(9)
    expect(overview.selectedMonthPoint.dueTotal).toBe(1_500_000)
    expect(overview.selectedMonthPoint.paidTotal).toBe(500_000)
    expect(overview.selectedMonthPoint.remainingTotal).toBe(1_000_000)
    expect(overview.allInstallmentsPaid).toBe(500_000)
    expect(overview.allInstallmentsRemaining).toBe(1_100_000)
    expect(overview.points[9]!.dueTotal).toBe(400_000) // Dey
  })

  it('steps Jalali month cleanly across year boundary', () => {
    expect(stepJalaliMonth(1405, 12, 1)).toEqual({ year: 1406, month: 1 })
    expect(stepJalaliMonth(1405, 1, -1)).toEqual({ year: 1404, month: 12 })
  })
})

describe('receipt validation helpers', () => {
  it('accepts safe base64 jpeg/png/webp data URLs and rejects unsafe schemes', () => {
    expect(isSafeReceiptImageUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==')).toBe(true)
    expect(isSafeReceiptImageUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true)
    expect(isSafeReceiptImageUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeReceiptImageUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false)
    expect(isSafeReceiptImageUrl('https://evil.example/x.png')).toBe(false)
  })

  it('validates allowed MIME types and file size limit', () => {
    expect(validateReceiptFile({ type: 'image/jpeg', size: 500_000 })).toBeNull()
    expect(validateReceiptFile({ type: 'image/svg+xml', size: 1000 })).toBeTruthy()
    expect(validateReceiptFile({ type: 'image/png', size: 0 })).toBeTruthy()
    expect(validateReceiptFile({ type: 'image/webp', size: 12 * 1024 * 1024 })).toBeTruthy()
  })
})
