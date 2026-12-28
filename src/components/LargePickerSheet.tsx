import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export function LargePickerSheet({
  open,
  title,
  subtitle,
  onClose,
  headerExtra,
  footer,
  size = 'default',
  children,
}: {
  open: boolean
  title: string
  subtitle?: string
  onClose: () => void
  headerExtra?: ReactNode
  footer?: ReactNode
  size?: 'default' | 'compact'
  children: ReactNode
}) {
  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      className="hy-picker-overlay"
      role="presentation"
      dir="rtl"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onClose()
      }}
    >
      <div
        className={`hy-picker-sheet${size === 'compact' ? ' is-compact' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="hy-picker-handle" aria-hidden="true" />

        <div className="hy-picker-header">
          <div className="hy-picker-title-wrap">
            <h3 className="hy-picker-title">{title}</h3>
            {subtitle ? <p className="hy-picker-subtitle">{subtitle}</p> : null}
          </div>
          <div className="hy-picker-header-actions">
            {headerExtra}
            <button
              type="button"
              className="hy-picker-close"
              onClick={onClose}
              aria-label="بستن"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div className="hy-picker-body">{children}</div>

        {footer ? <div className="hy-picker-footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}

export interface GridPickerOption<T extends string | number> {
  value: T
  label: string
  sub?: string
}

export function OptionGridPickerButton<T extends string | number>({
  value,
  options,
  onChange,
  title,
  ariaLabel,
  className = 'hy-month-select',
  columns = 3,
}: {
  value: T
  options: Array<GridPickerOption<T>>
  onChange: (next: T) => void
  title: string
  ariaLabel?: string
  className?: string
  columns?: 2 | 3 | 4
}) {
  const [open, setOpen] = useState(false)
  const selected = options.find((o) => o.value === value)

  return (
    <>
      <button
        type="button"
        className={`hy-picker-trigger-btn ${className}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel ?? title}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
      >
        <span>{selected?.label ?? String(value)}</span>
        <svg className="hy-picker-trigger-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      <LargePickerSheet
        open={open}
        title={title}
        size="compact"
        onClose={() => setOpen(false)}
      >
        <div
          className={`hy-picker-opt-grid cols-${columns}`}
          role="listbox"
          aria-label={title}
        >
          {options.map((opt) => {
            const active = opt.value === value
            return (
              <button
                key={String(opt.value)}
                type="button"
                role="option"
                aria-selected={active}
                className={`hy-picker-opt-btn${active ? ' is-selected' : ''}`}
                onClick={() => {
                  onChange(opt.value)
                  setOpen(false)
                }}
              >
                <span className="hy-picker-opt-label">{opt.label}</span>
                {opt.sub ? <small className="hy-picker-opt-sub">{opt.sub}</small> : null}
              </button>
            )
          })}
        </div>
      </LargePickerSheet>
    </>
  )
}
