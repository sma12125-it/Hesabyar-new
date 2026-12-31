import { describe, expect, it } from 'vitest'
import { evaluateAmountExpr, hasCalcOperator, normalizeCalcExpr } from '../lib/amountCalc'

describe('amountCalc', () => {
  it('normalizes Persian/Arabic digits, separators, and operators', () => {
    expect(normalizeCalcExpr('۱۲۰٬۰۰۰ + ۵۰٬۰۰۰')).toBe('120000+50000')
    expect(normalizeCalcExpr('۳×۵۰۰−۱۰۰÷۲')).toBe('3*500-100/2')
  })

  it('detects arithmetic operators correctly', () => {
    expect(hasCalcOperator('۱۲۵۰۰۰')).toBe(false)
    expect(hasCalcOperator('۱۲۵۰۰۰+۵۰۰۰۰')).toBe(true)
    expect(hasCalcOperator('2×3')).toBe(true)
  })

  it('evaluates linear expressions with standard precedence', () => {
    expect(evaluateAmountExpr('100000 + 50000')).toBe(150000)
    expect(evaluateAmountExpr('100 + 50 * 2')).toBe(200)
    expect(evaluateAmountExpr('۵۰۰٬۰۰۰ − ۱۲۰٬۰۰۰')).toBe(380000)
    expect(evaluateAmountExpr('۱٬۰۰۰٬۰۰۰ ÷ ۴')).toBe(250000)
  })

  it('handles trailing operators gracefully and clamps negatives to zero', () => {
    expect(evaluateAmountExpr('150000+')).toBe(150000)
    expect(evaluateAmountExpr('50 - 120')).toBe(0)
  })

  it('returns null for divide by zero or invalid syntax', () => {
    expect(evaluateAmountExpr('100 / 0')).toBeNull()
    expect(evaluateAmountExpr('abc')).toBeNull()
    expect(evaluateAmountExpr('')).toBeNull()
  })
})
