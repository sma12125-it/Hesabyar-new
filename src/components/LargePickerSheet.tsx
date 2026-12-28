import { useEffect, type ReactNode } from 'react'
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
