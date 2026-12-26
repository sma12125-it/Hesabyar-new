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
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingDigitsBefore = useRef<number | null>(null)
  const display = formatRialInput(value)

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
    const next = parseRialInput(raw)
    const masked = formatRialInput(next)
    pendingDigitsBefore.current = digitsBefore
    if (raw !== masked) {
      e.target.value = masked
      const pos = caretFromRialDigitCount(masked, digitsBefore)
      e.target.setSelectionRange(pos, pos)
    }
    if (next !== value) onChange(next)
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
      aria-label={ariaLabel}
      style={{ touchAction: 'manipulation' }}
    />
  )

  if (variant === 'field') return input

  const tomanEquivalent = Math.trunc(value / 10)

  return (
    <div
      className={`amount-block${className ? ` ${className}` : ''}`}
      style={{ touchAction: 'manipulation', cursor: 'text', ...style }}
      onClick={() => inputRef.current?.focus()}
    >
      <div className="hint">{hint}</div>
      <div
        className={`big${value <= 0 ? ' placeholder-val' : ''}`}
        style={over ? { color: 'var(--hy-expense)' } : undefined}
      >
        {caret ? (
          <span
            className={`amount-caret${caret === 'income' ? ' income' : caret === 'transfer' ? ' transfer' : ''}`}
          />
        ) : null}
        {value > 0 ? formatRial(value) : '۰'}
        <span className="cur">ریال</span>
      </div>
      {value > 0 && currencyUnit === 'IRT' ? (
        <div style={{ fontSize: '13px', color: 'var(--hy-text-tertiary)', marginTop: '4px', fontWeight: 600 }}>
          معادل {formatRial(tomanEquivalent)} تومان
        </div>
      ) : null}
      {input}
    </div>
  )
}
