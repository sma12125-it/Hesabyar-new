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
import { settleDebt, unsettleDebt } from '../lib/business/hesabyarBusiness'
import { deleteTransactionCascade, type AppData } from '../lib/cascade'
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
  it('aggregates fixed installments by Jalali month and excludes debts', () => {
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
    expect(overview.selectedMonthPoint.dueTotal).toBe(1_200_000)
    expect(overview.selectedMonthPoint.paidTotal).toBe(500_000)
    expect(overview.selectedMonthPoint.remainingTotal).toBe(700_000)
    expect(overview.allBorrowedDebtsRemaining).toBe(0)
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

describe('debt settlement account balance integration', () => {
  const baseData = (debts: DebtLoan[], openingBalance = 5_000_000): AppData => ({
    accounts: [
      {
        id: 'acc-1',
        name: 'بانک ملی',
        type: 'bank',
        openingBalance,
        balance: openingBalance,
        archived: false,
        createdAt: 1,
        updatedAt: 1,
      },
    ],
    transactions: [],
    plans: [],
    items: [],
    debts,
  })

  it('deducts from connected account when settling a borrowed debt and restores on unsettle', () => {
    const debt: DebtLoan = {
      id: 'd-borrow',
      direction: 'borrowed',
      party: 'علی',
      amount: 1_500_000,
      accountId: 'acc-1',
      note: '',
      status: 'active',
      createdAt: 1,
    }
    const settled = settleDebt(baseData([debt]), 'd-borrow')
    expect(settled.debt.status).toBe('settled')
    expect(settled.debt.settlementTransactionId).toBeTruthy()
    expect(settled.nextData.accounts[0]!.balance).toBe(3_500_000)
    expect(settled.nextData.transactions[0]!.kind).toBe('expense')

    const unsettled = unsettleDebt(settled.nextData, 'd-borrow')
    expect(unsettled.debt.status).toBe('active')
    expect(unsettled.debt.settlementTransactionId).toBeUndefined()
    expect(unsettled.nextData.accounts[0]!.balance).toBe(5_000_000)
    expect(unsettled.nextData.transactions).toHaveLength(0)
  })

  it('deposits into connected account when settling a lent loan and restores on unsettle', () => {
    const debt: DebtLoan = {
      id: 'd-lent',
      direction: 'lent',
      party: 'سارا',
      amount: 2_000_000,
      accountId: 'acc-1',
      note: '',
      status: 'active',
      createdAt: 1,
    }
    const settled = settleDebt(baseData([debt]), 'd-lent')
    expect(settled.nextData.accounts[0]!.balance).toBe(7_000_000)
    expect(settled.nextData.transactions[0]!.kind).toBe('income')

    const reverted = deleteTransactionCascade(settled.debt.settlementTransactionId!, settled.nextData)
    expect(reverted.accounts[0]!.balance).toBe(5_000_000)
    expect(reverted.debts).toHaveLength(1)
    expect(reverted.debts![0]!.status).toBe('active')
    expect(reverted.debts![0]!.settlementTransactionId).toBeUndefined()
  })

  it('rejects settling a borrowed debt if connected account balance is insufficient', () => {
    const debt: DebtLoan = {
      id: 'd-big',
      direction: 'borrowed',
      party: 'رضا',
      amount: 9_000_000,
      accountId: 'acc-1',
      note: '',
      status: 'active',
      createdAt: 1,
    }
    expect(() => settleDebt(baseData([debt], 1_000_000), 'd-big')).toThrow()
  })

  it('reverts only the deleted installment payment on cascade delete', () => {
    const debt: DebtLoan = {
      id: 'd-inst',
      direction: 'lent',
      party: 'مینا',
      amount: 1_000_000,
      accountId: 'acc-1',
      note: '',
      status: 'settled',
      createdAt: 1,
      repaymentMode: 'installment',
      repaidAmount: 1_000_000,
      installments: [
        { id: 'i1', index: 1, dueDate: '2026-03-21', amount: 500_000, status: 'paid', paidAt: '2026-03-21', transactionId: 'tx-1' },
        { id: 'i2', index: 2, dueDate: '2026-04-21', amount: 500_000, status: 'paid', paidAt: '2026-04-21', transactionId: 'tx-2' },
      ],
    }
    const data = baseData([debt])
    data.transactions = [
      { id: 'tx-1', kind: 'income', amount: 500_000, accountId: 'acc-1', categoryId: 'other-inc', note: '', date: '2026-03-21', createdAt: 1 },
      { id: 'tx-2', kind: 'income', amount: 500_000, accountId: 'acc-1', categoryId: 'other-inc', note: '', date: '2026-04-21', createdAt: 2 },
    ]
    const next = deleteTransactionCascade('tx-2', data)
    expect(next.accounts[0]!.balance).toBe(5_500_000)
    expect(next.debts![0]!.status).toBe('active')
    expect(next.debts![0]!.repaidAmount).toBe(500_000)
    expect(next.debts![0]!.installments![0]!.status).toBe('paid')
    expect(next.debts![0]!.installments![1]!.status).toBe('pending')
    expect(next.debts![0]!.installments![1]!.transactionId).toBeUndefined()
  })
})
