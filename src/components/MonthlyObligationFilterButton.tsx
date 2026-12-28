import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  DEFAULT_KPI_INFLOW_SOURCES,
  DEFAULT_MONTHLY_OBLIGATION_SOURCES,
  KPI_INFLOW_SOURCE_META,
  MONTHLY_OBLIGATION_SOURCE_META,
  isDefaultObligationSources,
  type KpiIncomeSource,
  type MonthlyObligationSource,
} from '../lib/monthlyObligations'
import { toFaDigits } from '../lib/money'

const SOURCE_TONE: Record<MonthlyObligationSource, string> = {
  installments: '#0d9488',
  datedDebts: '#2563eb',
  undatedDebts: '#7c3aed',
  cheques: '#d97706',
}

const INCOME_SOURCE_TONE: Record<KpiIncomeSource, string> = {
  datedReceivables: '#10b981',
  undatedReceivables: '#059669',
  receivableCheques: '#0ea5e9',
}

interface PopoverPos {
  top: number
  left: number
  width: number
  maxHeight: number
  transformOrigin: string
}

export function MonthlyObligationFilterButton({
  sources,
  onChange,
  incomeSources,
  onIncomeChange,
  align = 'left',
  title = 'اقلام محاسبه ماهانه',
}: {
  sources: MonthlyObligationSource[]
  onChange: (next: MonthlyObligationSource[]) => void
  incomeSources?: KpiIncomeSource[]
  onIncomeChange?: (next: KpiIncomeSource[]) => void
  align?: 'left' | 'right'
  title?: string
}) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement | null>(null)
  const popRef = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState<PopoverPos | null>(null)
  const showIncomeGroup = Boolean(incomeSources && onIncomeChange)
  const activeIncomeSources = incomeSources ?? DEFAULT_KPI_INFLOW_SOURCES
  const isCustom = !isDefaultObligationSources(sources) || activeIncomeSources.length > 0
  const badgeCount = sources.length + activeIncomeSources.length

  const toggle = (key: MonthlyObligationSource) => {
    const exists = sources.includes(key)
    const next = exists ? sources.filter((s) => s !== key) : [...sources, key]
    onChange(next)
  }

  const toggleIncome = (key: KpiIncomeSource) => {
    if (!onIncomeChange || !incomeSources) return
    const exists = incomeSources.includes(key)
    const next = exists ? incomeSources.filter((s) => s !== key) : [...incomeSources, key]
    onIncomeChange(next)
  }

  const updatePosition = useCallback(() => {
    const btn = btnRef.current
    if (!btn || typeof window === 'undefined') return
    const rect = btn.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    const pad = 12
    const width = Math.min(showIncomeGroup ? 270 : 252, vw - pad * 2)
    const estHeight = showIncomeGroup ? 410 : 250

    // Prefer aligning to button edge, then strictly clamp inside viewport
    let left = align === 'right' ? rect.right - width : rect.left
    left = Math.max(pad, Math.min(vw - width - pad, left))

    const spaceBelow = vh - rect.bottom - pad
    const spaceAbove = rect.top - pad
    let top: number
    let maxHeight: number
    let originY = 'top'

    if (spaceBelow >= estHeight || spaceBelow >= spaceAbove) {
      top = Math.min(vh - pad - 120, rect.bottom + 8)
      maxHeight = Math.max(180, vh - top - pad)
      originY = 'top'
    } else {
      const targetH = Math.min(estHeight, spaceAbove - 8)
      maxHeight = Math.max(180, targetH)
      top = Math.max(pad, rect.top - maxHeight - 8)
      originY = 'bottom'
    }

    const btnCenterX = rect.left + rect.width / 2
    const originX = btnCenterX - left < width / 2 ? 'left' : 'right'

    setPos({
      top: Math.round(top),
      left: Math.round(left),
      width: Math.round(width),
      maxHeight: Math.round(maxHeight),
      transformOrigin: `${originY} ${originX}`,
    })
  }, [align, showIncomeGroup])

  useLayoutEffect(() => {
    if (!open) {
      setPos(null)
      return
    }
    updatePosition()
  }, [open, updatePosition])

  useEffect(() => {
    if (!open) return
    const onResize = () => updatePosition()
    const onScroll = () => updatePosition()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, updatePosition])

  return (
    <div
      className="home-controls-anchor"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        ref={btnRef}
        type="button"
        className={`chq-filter-btn is-icon-only is-compact${isCustom || open ? ' is-active' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`فیلتر ${title}`}
        title={showIncomeGroup ? `انتخاب ${title} (طلب، چک، اقساط، بدهی)` : `انتخاب ${title} (اقساط، بدهی، چک)`}
        onClick={() => setOpen((v) => !v)}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
        </svg>
        {isCustom ? (
          <span className="chq-filter-badge tabular-nums">{toFaDigits(badgeCount)}</span>
        ) : null}
      </button>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <>
              <div
                className="hy-obl-portal-scrim"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  setOpen(false)
                }}
                aria-hidden="true"
              />
              <div
                ref={popRef}
                className="hy-obl-portal-popover chq-filter-popover"
                role="menu"
                aria-label={`انتخاب ${title}`}
                dir="rtl"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                style={
                  pos
                    ? {
                        top: `${pos.top}px`,
                        left: `${pos.left}px`,
                        width: `${pos.width}px`,
                        maxHeight: `${pos.maxHeight}px`,
                        transformOrigin: pos.transformOrigin,
                      }
                    : { visibility: 'hidden' }
                }
              >
                <div className="chq-filter-head">
                  <span>{title}</span>
                  {isCustom ? (
                    <button
                      type="button"
                      className="chq-filter-reset"
                      onClick={() => {
                        onChange([...DEFAULT_MONTHLY_OBLIGATION_SOURCES])
                        onIncomeChange?.([...DEFAULT_KPI_INFLOW_SOURCES])
                      }}
                    >
                      پیش‌فرض
                    </button>
                  ) : null}
                </div>

                <div className="chq-filter-scroll">
                  {showIncomeGroup ? (
                    <>
                      <div className="chq-filter-group-label is-income-group">منابع افزاینده درآمد (دارایی ناخالص)</div>
                      {KPI_INFLOW_SOURCE_META.map((opt) => {
                        const checked = activeIncomeSources.includes(opt.key)
                        return (
                          <label
                            key={opt.key}
                            className={`chq-check-item${checked ? ' is-checked' : ''}`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleIncome(opt.key)}
                            />
                            <span
                              className="chq-check-dot"
                              style={{ background: INCOME_SOURCE_TONE[opt.key] }}
                              aria-hidden="true"
                            />
                            <span className="chq-check-label">{opt.label}</span>
                          </label>
                        )
                      })}
                      <div className="chq-filter-divider" />
                    </>
                  ) : null}

                  <div className="chq-filter-group-label">منابع کسر از درآمد (تعهدات / خروجی)</div>
                  {MONTHLY_OBLIGATION_SOURCE_META.map((opt) => {
                    const checked = sources.includes(opt.key)
                    return (
                      <label
                        key={opt.key}
                        className={`chq-check-item${checked ? ' is-checked' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggle(opt.key)}
                        />
                        <span
                          className="chq-check-dot"
                          style={{ background: SOURCE_TONE[opt.key] }}
                          aria-hidden="true"
                        />
                        <span className="chq-check-label">{opt.label}</span>
                      </label>
                    )
                  })}
                </div>
              </div>
            </>,
            document.body,
          )
        : null}
    </div>
  )
}
