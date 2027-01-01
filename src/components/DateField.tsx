import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatPersianDateFull } from '../lib/dates'
import { JalaliCalendarSheet } from './JalaliCalendarSheet'
import { AppIcon } from './AppIcon'

export function DateField({
  label,
  value,
  onChange,
  readOnly,
  variant = 'default',
}: {
  label: string
  value: string
  onChange: (iso: string) => void
  readOnly?: boolean
  variant?: 'default' | 'ledger'
}) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null)

  useLayoutEffect(() => {
    setPortalRoot(typeof document !== 'undefined' ? document.body : null)
  }, [])

  return (
    <>
      {variant === 'ledger' ? (
        <button
          ref={btnRef}
          className={`qe-row${readOnly ? ' is-readonly' : ''}`}
          type="button"
          disabled={readOnly}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            if (!readOnly) setOpen(true)
          }}
        >
          <span className="qe-row-ico tone-blue" aria-hidden="true">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="18" rx="3" />
              <path d="M16 2v4M8 2v4M3 10h18" />
            </svg>
          </span>
          <span className="qe-row-body">
            <span className="qe-row-label">{label}</span>
            <span className={`qe-row-value${value ? '' : ' is-placeholder'}`}>
              {value ? formatPersianDateFull(value) : 'انتخاب تاریخ…'}
            </span>
          </span>
          {readOnly ? <span className="readonly-tag">قفل</span> : <span className="qe-row-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>}
        </button>
      ) : (
        <button
          ref={btnRef}
          className={`field-chip${readOnly ? ' chip-readonly' : ''}`}
          type="button"
          disabled={readOnly}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            if (!readOnly) setOpen(true)
          }}
        >
          <span className="ficon">🗓️</span>
          <div>
            <div className="flabel">{label}</div>
            <div className={value ? 'fvalue' : 'fvalue placeholder-val'}>
              {value ? formatPersianDateFull(value) : 'انتخاب تاریخ…'}
            </div>
          </div>
          {readOnly ? <span className="readonly-tag">قفل</span> : <span className="fchev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>}
        </button>
      )}
      {open && portalRoot
        ? createPortal(
            <JalaliCalendarSheet
              value={value}
              onSelect={(iso) => {
                onChange(iso)
                setOpen(false)
              }}
              onClose={() => setOpen(false)}
            />,
            portalRoot,
          )
        : null}
    </>
  )
}
