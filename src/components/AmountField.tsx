import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
} from 'react'
import { evaluateAmountExpr } from '../lib/amountCalc'
import {
  caretFromRialDigitCount,
  countRialDigits,
  formatRial,
  formatRialInput,
  parseRialInput,
} from '../lib/money'
import { useExtras } from '../store/Extras'

const QUICK_CHIPS_TOMAN = [
  { label: '+۵۰ هزار', delta: 50_000 },
  { label: '+۱۰۰ هزار', delta: 100_000 },
  { label: '+۵۰۰ هزار', delta: 500_000 },
  { label: '+۱ میلیون', delta: 1_000_000 },
]

const QUICK_CHIPS_RIAL = [
  { label: '+۵۰ هزار', delta: 50_000 },
  { label: '+۵۰۰ هزار', delta: 500_000 },
  { label: '+۱ میلیون', delta: 1_000_000 },
  { label: '+۵ میلیون', delta: 5_000_000 },
]

const CALC_OPS = [
  { label: '+', insert: '+' },
  { label: '−', insert: '−' },
  { label: '×', insert: '×' },
  { label: '÷', insert: '÷' },
]

export function AmountField({
  value,
  onChange,
  variant = 'field',
  placeholder = '۰',
  autoFocus,
  ariaLabel = 'مبلغ به ریال',
  hint = 'مبلغ به ریال',
  caret,
  over = false,
  showQuickTools,
  className,
  style,
}: {
  value: number
  onChange: (amount: number) => void
  variant?: 'field' | 'hero'
  placeholder?: string
  autoFocus?: boolean
  ariaLabel?: string
  hint?: string
  caret?: 'expense' | 'income' | 'transfer'
  over?: boolean
  showQuickTools?: boolean
  className?: string
  style?: CSSProperties
}) {
  const { currencyUnit } = useExtras()
  const [entryUnit, setEntryUnit] = useState<'IRT' | 'IRR'>(currencyUnit)
  const [calcOpen, setCalcOpen] = useState(false)
  const [calcExpr, setCalcExpr] = useState('')
  const calcInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setEntryUnit(currencyUnit)
  }, [currencyUnit])

  const isToman = entryUnit === 'IRT'
  const unitText = isToman ? 'تومان' : 'ریال'
  const altUnitText = isToman ? 'ریال' : 'تومان'
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingDigitsBefore = useRef<number | null>(null)
  const toolsEnabled = showQuickTools ?? variant === 'hero'

  const displayValue = isToman ? Math.round(value / 10) : value
  const display = formatRialInput(displayValue)
  const resolvedAriaLabel = ariaLabel === 'مبلغ به ریال' ? `مبلغ به ${unitText}` : ariaLabel
  const resolvedHint = hint === 'مبلغ به ریال' ? `مبلغ به ${unitText}` : hint

  const calcPreview = useMemo(() => {
    if (!calcOpen || !calcExpr.trim()) return null
    return evaluateAmountExpr(calcExpr)
  }, [calcOpen, calcExpr])

  useLayoutEffect(() => {
    const el = inputRef.current
    const digits = pendingDigitsBefore.current
    if (!el || digits == null) return
    const pos = caretFromRialDigitCount(el.value, digits)
    el.setSelectionRange(pos, pos)
    pendingDigitsBefore.current = null
  }, [display])

  function toRials(displayAmount: number): number {
    const clamped = Math.max(0, Math.round(displayAmount))
    const rials = isToman ? clamped * 10 : clamped
    return Math.min(rials, Number.MAX_SAFE_INTEGER)
  }

  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value
    const caretPos = e.target.selectionStart ?? raw.length
    const digitsBefore = countRialDigits(raw.slice(0, caretPos))
    const parsedDisplay = parseRialInput(raw)
    const masked = formatRialInput(parsedDisplay)
    pendingDigitsBefore.current = digitsBefore
    if (raw !== masked) {
      e.target.value = masked
      const pos = caretFromRialDigitCount(masked, digitsBefore)
      e.target.setSelectionRange(pos, pos)
    }
    const nextRials = toRials(parsedDisplay)
    if (nextRials !== value) onChange(nextRials)
  }

  function toggleUnit() {
    setEntryUnit((prev) => (prev === 'IRT' ? 'IRR' : 'IRT'))
  }

  function appendTripleZero() {
    if (displayValue <= 0) return
    const next = Math.min(displayValue * 1000, Math.floor(Number.MAX_SAFE_INTEGER / (isToman ? 10 : 1)))
    onChange(toRials(next))
  }

  function addQuickDelta(delta: number) {
    const next = Math.min(displayValue + delta, Math.floor(Number.MAX_SAFE_INTEGER / (isToman ? 10 : 1)))
    onChange(toRials(next))
  }

  function openCalc() {
    if (calcOpen) {
      setCalcOpen(false)
      return
    }
    setCalcExpr(displayValue > 0 ? String(displayValue) : '')
    setCalcOpen(true)
    setTimeout(() => calcInputRef.current?.focus(), 20)
  }

  function commitCalc() {
    const res = evaluateAmountExpr(calcExpr)
    if (res == null) return
    onChange(toRials(res))
    setCalcExpr('')
    setCalcOpen(false)
  }

  function insertCalcOp(op: string) {
    setCalcExpr((prev) => {
      const trimmed = prev.trim()
      if (!trimmed) return displayValue > 0 ? `${displayValue}${op}` : ''
      if (/[+\-−×÷*/]$/.test(trimmed)) return `${trimmed.slice(0, -1)}${op}`
      return `${trimmed}${op}`
    })
    calcInputRef.current?.focus()
  }

  const quickChips = isToman ? QUICK_CHIPS_TOMAN : QUICK_CHIPS_RIAL
  const equivalentText =
    value > 0
      ? isToman
        ? `معادل ${formatRial(value)} ریال`
        : value >= 10
          ? `معادل ${formatRial(Math.round(value / 10))} تومان`
          : null
      : null

  const quickToolbar = toolsEnabled ? (
    <div
      className="hy-amount-tools"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="hy-amount-chips-row" role="group" aria-label="مبالغ سریع">
        <button
          type="button"
          className="hy-amount-chip is-zeros"
          disabled={displayValue <= 0}
          onClick={appendTripleZero}
          title="افزودن سه صفر (×۱۰۰۰)"
        >
          ۰۰۰
        </button>
        {quickChips.map((chip) => (
          <button
            key={chip.label}
            type="button"
            className="hy-amount-chip"
            onClick={() => addQuickDelta(chip.delta)}
          >
            {chip.label}
          </button>
        ))}
        <button
          type="button"
          className={`hy-amount-chip is-calc${calcOpen ? ' is-active' : ''}`}
          onClick={openCalc}
          aria-expanded={calcOpen}
          title="ماشین‌حساب خطی داخل کادر مبلغ"
          aria-label="ماشین‌حساب خطی"
        >
          +−×÷
        </button>
      </div>

      {calcOpen ? (
        <div className="hy-calc-bar">
          <div className="hy-calc-input-row">
            <input
              ref={calcInputRef}
              type="text"
              className="hy-calc-input tabular-nums"
              dir="ltr"
              inputMode="text"
              placeholder="مثال: 120000+45000*2"
              value={calcExpr}
              onChange={(e) => setCalcExpr(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') {
                  e.preventDefault()
                  commitCalc()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  setCalcOpen(false)
                }
              }}
              aria-label="عبارت محاسباتی مبلغ"
            />
            <button
              type="button"
              className="hy-calc-apply"
              disabled={calcPreview == null}
              onClick={commitCalc}
              aria-label="اعمال نتیجه"
              title="اعمال نتیجه"
            >
              =
            </button>
          </div>
          <div className="hy-calc-ops-row">
            {CALC_OPS.map((op) => (
              <button
                key={op.label}
                type="button"
                className="hy-calc-op"
                onClick={() => insertCalcOp(op.insert)}
              >
                {op.label}
              </button>
            ))}
            <button
              type="button"
              className="hy-calc-op is-muted"
              onClick={() => setCalcExpr((prev) => prev.slice(0, -1))}
              aria-label="پاک کردن آخرین کاراکتر"
            >
              ⌫
            </button>
            <button
              type="button"
              className="hy-calc-op is-muted"
              onClick={() => setCalcExpr('')}
              aria-label="پاک کردن عبارت"
            >
              پاک
            </button>
            <span className="hy-calc-preview tabular-nums">
              {calcExpr.trim()
                ? calcPreview != null
                  ? `= ${formatRial(calcPreview)} ${unitText}`
                  : 'عبارت نامعتبر'
                : 'جمع فاکتورها را بنویسید'}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  ) : null

  const input = (
    <input
      ref={inputRef}
      className={variant === 'hero' ? 'amount-input' : 'field-input amount-field'}
      inputMode="numeric"
      autoComplete="off"
      autoFocus={autoFocus}
      value={display}
      placeholder={variant === 'field' ? placeholder : undefined}
      onChange={handleChange}
      aria-label={resolvedAriaLabel}
      style={{ touchAction: 'manipulation' }}
    />
  )

  if (variant === 'field') {
    return (
      <div className={`hy-amount-field-wrap${className ? ` ${className}` : ''}`} style={style}>
        <div className="hy-amount-field-row">
          {input}
          <button
            type="button"
            className="hy-amount-unit-toggle"
            onClick={toggleUnit}
            title={`تغییر سریع واحد به ${altUnitText}`}
            aria-label={`واحد فعلی ${unitText}، تغییر به ${altUnitText}`}
          >
            <span>{unitText}</span>
            <span className="hy-unit-swap" aria-hidden="true">⇄</span>
          </button>
        </div>
        {equivalentText ? (
          <div className="hy-amount-field-eq tabular-nums">
            <bdi>{equivalentText}</bdi>
          </div>
        ) : null}
        {quickToolbar}
      </div>
    )
  }

  return (
    <div
      className={`amount-block${className ? ` ${className}` : ''}`}
      style={{ touchAction: 'manipulation', cursor: 'text', ...style }}
      onClick={() => inputRef.current?.focus()}
    >
      <div className="hy-amount-hero-top" onClick={(e) => e.stopPropagation()}>
        <span className="hint">{resolvedHint}</span>
        <button
          type="button"
          className="hy-amount-hero-unit-btn"
          onClick={toggleUnit}
          title={`تغییر سریع واحد به ${altUnitText}`}
          aria-label={`تغییر واحد از ${unitText} به ${altUnitText}`}
        >
          <span>{unitText}</span>
          <span className="hy-unit-swap" aria-hidden="true">⇄</span>
          <span>{altUnitText}</span>
        </button>
      </div>
      <div
        className={`big tabular-nums${value <= 0 ? ' placeholder-val' : ''}`}
        style={over ? { color: 'var(--hy-expense)' } : undefined}
      >
        {caret ? (
          <span
            className={`amount-caret${caret === 'income' ? ' income' : caret === 'transfer' ? ' transfer' : ''}`}
          />
        ) : null}
        <bdi dir="ltr">{displayValue > 0 ? formatRial(displayValue) : '۰'}</bdi>
        <span className="cur">{unitText}</span>
      </div>
      {equivalentText ? (
        <div className="hy-amount-hero-eq tabular-nums">
          <bdi>{equivalentText}</bdi>
        </div>
      ) : null}
      {input}
      {quickToolbar}
    </div>
  )
}
