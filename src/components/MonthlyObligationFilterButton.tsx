import { useState } from 'react'
import {
  DEFAULT_MONTHLY_OBLIGATION_SOURCES,
  MONTHLY_OBLIGATION_SOURCE_META,
  isDefaultObligationSources,
  type MonthlyObligationSource,
} from '../lib/monthlyObligations'
import { toFaDigits } from '../lib/money'

export function MonthlyObligationFilterButton({
  sources,
  onChange,
  align = 'left',
}: {
  sources: MonthlyObligationSource[]
  onChange: (next: MonthlyObligationSource[]) => void
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const isCustom = !isDefaultObligationSources(sources)

  const toggle = (key: MonthlyObligationSource) => {
    const exists = sources.includes(key)
    const next = exists ? sources.filter((s) => s !== key) : [...sources, key]
    onChange(next)
  }

  return (
    <div
      className="home-controls-anchor"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className={`chq-filter-btn is-icon-only is-compact${isCustom || open ? ' is-active' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="فیلتر اقلام محاسبه ماهانه"
        title="انتخاب اقلام محاسبه ماهانه (اقساط، بدهی، چک)"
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
          <span className="chq-filter-badge tabular-nums">{toFaDigits(sources.length)}</span>
        ) : null}
      </button>

      {open ? (
        <>
          <div
            className="home-controls-scrim"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            className={`home-controls-popover chq-filter-popover${align === 'right' ? ' is-align-right' : ''}`}
            role="menu"
            aria-label="انتخاب اقلام محاسبه ماهانه"
          >
            <div className="chq-filter-head">
              <span>اقلام محاسبه ماهانه</span>
              {isCustom ? (
                <button
                  type="button"
                  className="chq-filter-clear"
                  onClick={() => onChange([...DEFAULT_MONTHLY_OBLIGATION_SOURCES])}
                >
                  پیش‌فرض
                </button>
              ) : null}
            </div>
            <div className="chq-filter-list">
              {MONTHLY_OBLIGATION_SOURCE_META.map((opt) => {
                const checked = sources.includes(opt.key)
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={checked}
                    className={`chq-filter-opt${checked ? ' is-selected' : ''}`}
                    onClick={() => toggle(opt.key)}
                  >
                    <span className="chq-filter-opt-check" aria-hidden="true">
                      {checked ? '✓' : ''}
                    </span>
                    <span className="chq-filter-opt-label">
                      <span aria-hidden="true" style={{ marginLeft: 5 }}>
                        {opt.icon}
                      </span>
                      {opt.label}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}
