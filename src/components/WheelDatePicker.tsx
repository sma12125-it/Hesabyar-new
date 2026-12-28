import { useEffect, useRef, useState } from 'react'
import { LargePickerSheet } from './LargePickerSheet'
import { JALALI_MONTHS } from '../lib/jalaali'
import { toFaDigits } from '../lib/money'

const WHEEL_ITEM_H = 44

export interface WheelOption<T extends string | number> {
  value: T
  label: string
}

function WheelColumn<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<WheelOption<T>>
  value: T
  onChange: (next: T) => void
  label: string
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const timerRef = useRef<number | null>(null)
  const isMountedInitRef = useRef(false)

  // Scroll instantly to initial value on mount / when options change
  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const idx = Math.max(
      0,
      options.findIndex((o) => o.value === value),
    )
    const targetTop = idx * WHEEL_ITEM_H
    if (!isMountedInitRef.current) {
      el.scrollTop = targetTop
      isMountedInitRef.current = true
    } else if (Math.abs(el.scrollTop - targetTop) > 2) {
      el.scrollTo({ top: targetTop, behavior: 'smooth' })
    }
  }, [value, options])

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    [],
  )

  const handleScroll = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      const el = scrollerRef.current
      if (!el) return
      const idx = Math.max(
        0,
        Math.min(options.length - 1, Math.round(el.scrollTop / WHEEL_ITEM_H)),
      )
      const picked = options[idx]
      if (picked && picked.value !== value) {
        onChange(picked.value)
      }
    }, 60)
  }

  const jumpTo = (idx: number) => {
    const el = scrollerRef.current
    const picked = options[idx]
    if (!el || !picked) return
    el.scrollTo({ top: idx * WHEEL_ITEM_H, behavior: 'smooth' })
    if (picked.value !== value) {
      onChange(picked.value)
    }
  }

  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )

  return (
    <div className="hy-wheel-col" aria-label={label}>
      <div className="hy-wheel-col-title">{label}</div>
      <div className="hy-wheel-viewport">
        <div className="hy-wheel-lens" aria-hidden="true" />
        <div
          ref={scrollerRef}
          className="hy-wheel-scroller"
          role="listbox"
          aria-label={label}
          onScroll={handleScroll}
        >
          <div className="hy-wheel-spacer" aria-hidden="true" />
          {options.map((opt, idx) => {
            const dist = Math.abs(idx - activeIdx)
            const isSelected = idx === activeIdx
            return (
              <button
                key={String(opt.value)}
                type="button"
                role="option"
                aria-selected={isSelected}
                className={`hy-wheel-item${isSelected ? ' is-selected' : dist === 1 ? ' is-near' : ''}`}
                onClick={() => jumpTo(idx)}
              >
                {opt.label}
              </button>
            )
          })}
          <div className="hy-wheel-spacer" aria-hidden="true" />
        </div>
      </div>
    </div>
  )
}

const MONTH_OPTIONS: Array<WheelOption<number>> = JALALI_MONTHS.map((name, idx) => ({
  value: idx + 1,
  label: name,
}))

export function MonthYearWheelButton({
  month,
  year,
  years,
  onChange,
  currentYear,
  currentMonth,
  title = 'انتخاب ماه و سال',
  ariaLabel,
}: {
  month: number
  year: number
  years: number[]
  onChange: (next: { year: number; month: number }) => void
  currentYear?: number
  currentMonth?: number
  title?: string
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [draftMonth, setDraftMonth] = useState(month)
  const [draftYear, setDraftYear] = useState(year)

  const openPicker = () => {
    setDraftMonth(month)
    setDraftYear(year)
    setOpen(true)
  }

  const yearOptions: Array<WheelOption<number>> = years.map((y) => ({
    value: y,
    label: toFaDigits(y),
  }))

  const activeMonthLabel = JALALI_MONTHS[month - 1] ?? ''
  const showToday =
    currentYear !== undefined &&
    currentMonth !== undefined &&
    (draftYear !== currentYear || draftMonth !== currentMonth)

  const commit = () => {
    onChange({ year: draftYear, month: draftMonth })
    setOpen(false)
  }

  return (
    <>
      <button
        type="button"
        className="hy-month-pill-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel ?? title}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          openPicker()
        }}
      >
        <span>{activeMonthLabel} {toFaDigits(year)}</span>
        <svg className="hy-month-pill-chev" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      <LargePickerSheet
        open={open}
        title={title}
        size="compact"
        onClose={() => setOpen(false)}
        headerExtra={
          showToday && currentYear !== undefined && currentMonth !== undefined ? (
            <button
              type="button"
              className="hy-picker-secondary-btn is-sm"
              onClick={() => {
                setDraftYear(currentYear)
                setDraftMonth(currentMonth)
              }}
            >
              ماه جاری
            </button>
          ) : null
        }
        footer={
          <div className="hy-picker-footer-row">
            <span className="hy-picker-footer-meta">
              {JALALI_MONTHS[draftMonth - 1] ?? ''} {toFaDigits(draftYear)}
            </span>
            <div className="hy-wheel-footer-btns">
              <button
                type="button"
                className="hy-picker-secondary-btn"
                onClick={() => setOpen(false)}
              >
                انصراف
              </button>
              <button
                type="button"
                className="hy-picker-done-btn"
                onClick={commit}
              >
                تأیید
              </button>
            </div>
          </div>
        }
      >
        <div className="hy-wheel-stage">
          <WheelColumn
            label="ماه"
            options={MONTH_OPTIONS}
            value={draftMonth}
            onChange={setDraftMonth}
          />
          <WheelColumn
            label="سال"
            options={yearOptions}
            value={draftYear}
            onChange={setDraftYear}
          />
        </div>
      </LargePickerSheet>
    </>
  )
}

export function MonthWheelButton({
  month,
  onChange,
  title = 'انتخاب ماه',
  ariaLabel,
}: {
  month: number
  onChange: (nextMonth: number) => void
  title?: string
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [draftMonth, setDraftMonth] = useState(month)

  const openPicker = () => {
    setDraftMonth(month)
    setOpen(true)
  }

  return (
    <>
      <button
        type="button"
        className="hy-month-pill-trigger is-compact"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel ?? title}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          openPicker()
        }}
      >
        <span>{JALALI_MONTHS[month - 1] ?? ''}</span>
        <svg className="hy-month-pill-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      <LargePickerSheet
        open={open}
        title={title}
        size="compact"
        onClose={() => setOpen(false)}
        footer={
          <div className="hy-picker-footer-row">
            <span className="hy-picker-footer-meta">
              {JALALI_MONTHS[draftMonth - 1] ?? ''}
            </span>
            <div className="hy-wheel-footer-btns">
              <button
                type="button"
                className="hy-picker-secondary-btn"
                onClick={() => setOpen(false)}
              >
                انصراف
              </button>
              <button
                type="button"
                className="hy-picker-done-btn"
                onClick={() => {
                  onChange(draftMonth)
                  setOpen(false)
                }}
              >
                تأیید
              </button>
            </div>
          </div>
        }
      >
        <div className="hy-wheel-stage is-single">
          <WheelColumn
            label="ماه"
            options={MONTH_OPTIONS}
            value={draftMonth}
            onChange={setDraftMonth}
          />
        </div>
      </LargePickerSheet>
    </>
  )
}
