import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type KeyboardEvent,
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

const CALC_OPS = [
  { label: '+', insert: '+' },
  { label: '−', insert: '−' },
  { label: '×', insert: '×' },
  { label: '÷', insert: '÷' },
]

function isDigitChar(ch: string): boolean {
  return (ch >= '0' && ch <= '9') || (ch >= '۰' && ch <= '۹') || (ch >= '٠' && ch <= '٩')
}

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
    pendingDigitsBefore.current = null
    if (document.activeElement !== el) return
    const pos = caretFromRialDigitCount(el.value, digits)
    try {
      el.setSelectionRange(pos, pos)
    } catch {
      // ignore selection errors on unsupported input modes
    }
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
    pendingDigitsBefore.current = digitsBefore
    const nextRials = toRials(parsedDisplay)
    if (nextRials !== value) {
      onChange(nextRials)
    } else if (inputRef.current) {
      const pos = caretFromRialDigitCount(display, digitsBefore)
      pendingDigitsBefore.current = null
      try {
        inputRef.current.setSelectionRange(pos, pos)
      } catch {
        // ignore selection errors
      }
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    const el = e.currentTarget
    const start = el.selectionStart
    const end = el.selectionEnd
    if (start == null || end == null || start !== end) return

    if (e.key === 'Backspace' && start > 0 && !isDigitChar(el.value[start - 1]!)) {
      let targetIdx = start - 1
      while (targetIdx >= 0 && !isDigitChar(el.value[targetIdx]!)) targetIdx--
      if (targetIdx < 0) return
      e.preventDefault()
      const nextRaw = el.value.slice(0, targetIdx) + el.value.slice(targetIdx + 1)
      pendingDigitsBefore.current = countRialDigits(el.value.slice(0, targetIdx))
      const parsedDisplay = parseRialInput(nextRaw)
      onChange(toRials(parsedDisplay))
    } else if (e.key === 'Delete' && start < el.value.length && !isDigitChar(el.value[start]!)) {
      let targetIdx = start
      while (targetIdx < el.value.length && !isDigitChar(el.value[targetIdx]!)) targetIdx++
      if (targetIdx >= el.value.length) return
      e.preventDefault()
      const nextRaw = el.value.slice(0, targetIdx) + el.value.slice(targetIdx + 1)
      pendingDigitsBefore.current = countRialDigits(el.value.slice(0, start))
      const parsedDisplay = parseRialInput(nextRaw)
      onChange(toRials(parsedDisplay))
    }
  }

  function clearAmount() {
    pendingDigitsBefore.current = 0
    onChange(0)
    inputRef.current?.focus()
  }

  function toggleUnit() {
    setEntryUnit((prev) => (prev === 'IRT' ? 'IRR' : 'IRT'))
  }

  function appendTripleZero() {
    if (displayValue <= 0) return
    const next = Math.min(displayValue * 1000, Math.floor(Number.MAX_SAFE_INTEGER / (isToman ? 10 : 1)))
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
      <div className="hy-amount-chips-row" role="group" aria-label="ابزار سریع مبلغ">
        <button
          type="button"
          className="hy-amount-chip is-zeros"
          disabled={displayValue <= 0}
          onClick={appendTripleZero}
          title="افزودن سه صفر (×۱۰۰۰)"
        >
          ۰۰۰
        </button>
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
        {value > 0 ? (
          <button
            type="button"
            className="hy-amount-chip is-clear"
            onClick={clearAmount}
            title="پاک کردن مبلغ"
            aria-label="پاک کردن مبلغ"
          >
            پاک کردن
          </button>
        ) : null}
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
            {calcExpr.trim() ? (
              <span className="hy-calc-preview tabular-nums">
                {calcPreview != null
                  ? `= ${formatRial(calcPreview)} ${unitText}`
                  : 'عبارت نامعتبر'}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  ) : null

  if (variant === 'field') {
    return (
      <div className={`hy-amount-field-wrap${className ? ` ${className}` : ''}`} style={style}>
        <div className="hy-amount-field-row">
          <input
            ref={inputRef}
            className="field-input amount-field tabular-nums"
            type="text"
            inputMode="numeric"
            dir="ltr"
            autoComplete="off"
            autoFocus={autoFocus}
            value={display}
            placeholder={placeholder}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            aria-label={resolvedAriaLabel}
            style={{ touchAction: 'manipulation' }}
          />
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
        className={`big tabular-nums hy-amount-hero-big${value <= 0 ? ' placeholder-val' : ''}`}
        style={over ? { color: 'var(--hy-expense)' } : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="hy-amount-hero-sizer-wrap">
          <span className="hy-amount-hero-sizer tabular-nums" aria-hidden="true">
            {display || '۰'}
          </span>
          <input
            ref={inputRef}
            className={`hy-amount-hero-input tabular-nums${caret ? ` is-${caret}` : ''}`}
            type="text"
            inputMode="numeric"
            dir="ltr"
            autoComplete="off"
            autoFocus={autoFocus}
            value={display}
            placeholder="۰"
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            aria-label={resolvedAriaLabel}
            style={{ touchAction: 'manipulation' }}
          />
        </div>
        <span className="cur">{unitText}</span>
      </div>
      {equivalentText ? (
        <div className="hy-amount-hero-eq tabular-nums">
          <bdi>{equivalentText}</bdi>
        </div>
      ) : null}
      {quickToolbar}
    </div>
  )
}
