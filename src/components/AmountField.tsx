import { useLayoutEffect, useRef, type ChangeEvent, type CSSProperties } from 'react'
import {
  caretFromRialDigitCount,
  countRialDigits,
  formatRial,
  formatRialInput,
  parseRialInput,
} from '../lib/money'
import { useExtras } from '../store/Extras'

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
  className?: string
  style?: CSSProperties
}) {
  const { currencyUnit } = useExtras()
  const isToman = currencyUnit === 'IRT'
  const unitText = isToman ? 'تومان' : 'ریال'
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingDigitsBefore = useRef<number | null>(null)

  const displayValue = isToman ? Math.round(value / 10) : value
  const display = formatRialInput(displayValue)
  const resolvedAriaLabel = ariaLabel === 'مبلغ به ریال' ? `مبلغ به ${unitText}` : ariaLabel
  const resolvedHint = hint === 'مبلغ به ریال' ? `مبلغ به ${unitText}` : hint

  useLayoutEffect(() => {
    const el = inputRef.current
    const digits = pendingDigitsBefore.current
    if (!el || digits == null) return
    const pos = caretFromRialDigitCount(el.value, digits)
    el.setSelectionRange(pos, pos)
    pendingDigitsBefore.current = null
  }, [display])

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
    const nextRials = isToman
      ? Math.min(parsedDisplay * 10, Number.MAX_SAFE_INTEGER)
      : parsedDisplay
    if (nextRials !== value) onChange(nextRials)
  }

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
          <span className="hy-amount-field-unit" aria-hidden="true">{unitText}</span>
        </div>
        {value > 0 && isToman ? (
          <div className="hy-amount-field-eq">
            معادل <bdi dir="ltr">{formatRial(value)}</bdi> ریال
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div
      className={`amount-block${className ? ` ${className}` : ''}`}
      style={{ touchAction: 'manipulation', cursor: 'text', ...style }}
      onClick={() => inputRef.current?.focus()}
    >
      <div className="hint">{resolvedHint}</div>
      <div
        className={`big${value <= 0 ? ' placeholder-val' : ''}`}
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
      {value > 0 && isToman ? (
        <div className="hy-amount-hero-eq">
          معادل <bdi dir="ltr">{formatRial(value)}</bdi> ریال
        </div>
      ) : null}
      {input}
    </div>
  )
}
