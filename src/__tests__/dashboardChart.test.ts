import { describe, expect, it } from 'vitest'
import { buildCategoryMonthlyOverview, getCategoryMonthTransactions } from '../lib/dashboardChart'
import { jalaliToIso } from '../lib/jalaali'
import type { Transaction } from '../types'

function makeTx(
  id: string,
  kind: Transaction['kind'],
  categoryId: string,
  amount: number,
  jy: number,
  jm: number,
  jd = 10,
): Transaction {
  const date = jalaliToIso(jy, jm, jd)
  if (!date) throw new Error(`Invalid jalali date: ${jy}/${jm}/${jd}`)
  return {
    id,
    kind,
    amount,
    accountId: 'acc-1',
    categoryId,
    date,
    note: '',
    source: 'manual',
    createdAt: Date.now(),
  }
}

describe('buildCategoryMonthlyOverview', () => {
  it('filters strictly by category and kind while excluding transfers', () => {
    const txs: Transaction[] = [
      makeTx('1', 'expense', 'food', 200_000, 1405, 1),
      makeTx('2', 'expense', 'food', 300_000, 1405, 1),
      makeTx('3', 'expense', 'transport', 900_000, 1405, 1),
      makeTx('4', 'income', 'food', 500_000, 1405, 1),
      makeTx('5', 'transferOut', 'food', 700_000, 1405, 1),
      makeTx('6', 'expense', 'food', 1_000_000, 1405, 3),
    ]

    const ov = buildCategoryMonthlyOverview(1405, 1, 'food', 'expense', txs)
    expect(ov.selectedMonthPoint.amount).toBe(500_000)
    expect(ov.selectedMonthPoint.txCount).toBe(2)
    expect(ov.yearTotal).toBe(1_500_000)
    expect(ov.activeMonthCount).toBe(2)
    expect(ov.monthlyAverage).toBe(750_000)
    expect(ov.peakMonth?.month).toBe(3)
    expect(ov.peakMonth?.amount).toBe(1_000_000)
  })

  it('compares Farvardin against Esfand of the previous Jalali year', () => {
    const txs: Transaction[] = [
      makeTx('1', 'expense', 'bills', 400_000, 1404, 12),
      makeTx('2', 'expense', 'bills', 500_000, 1405, 1),
    ]

    const ov = buildCategoryMonthlyOverview(1405, 1, 'bills', 'expense', txs)
    expect(ov.prevMonthYear).toBe(1404)
    expect(ov.prevMonthLabel).toBe('اسفند')
    expect(ov.prevMonthAmount).toBe(400_000)
    expect(ov.deltaFromPrev).toBe(100_000)
    expect(ov.deltaPercent).toBe(25)
  })

  it('handles income categories and empty years gracefully', () => {
    const txs: Transaction[] = [
      makeTx('1', 'income', 'salary', 10_000_000, 1405, 2),
      makeTx('2', 'income', 'salary', 8_000_000, 1405, 3),
    ]

    const ov = buildCategoryMonthlyOverview(1405, 3, 'salary', 'income', txs)
    expect(ov.selectedMonthPoint.amount).toBe(8_000_000)
    expect(ov.deltaFromPrev).toBe(-2_000_000)
    expect(ov.deltaPercent).toBe(-20)

    const empty = buildCategoryMonthlyOverview(1403, 5, 'salary', 'income', txs)
    expect(empty.yearTotal).toBe(0)
    expect(empty.monthlyAverage).toBe(0)
    expect(empty.peakMonth).toBeNull()
    expect(empty.deltaPercent).toBeNull()
  })
})

describe('getCategoryMonthTransactions', () => {
  it('returns only matching category and kind for the selected Jalali month sorted newest first', () => {
    const txs: Transaction[] = [
      makeTx('old', 'expense', 'food', 100_000, 1405, 2, 5),
      makeTx('new', 'expense', 'food', 250_000, 1405, 2, 18),
      makeTx('other-month', 'expense', 'food', 300_000, 1405, 3, 1),
      makeTx('other-cat', 'expense', 'bills', 400_000, 1405, 2, 20),
      makeTx('other-kind', 'income', 'food', 500_000, 1405, 2, 21),
    ]

    const list = getCategoryMonthTransactions(1405, 2, 'food', 'expense', txs)
    expect(list.map((t) => t.id)).toEqual(['new', 'old'])
  })
})
