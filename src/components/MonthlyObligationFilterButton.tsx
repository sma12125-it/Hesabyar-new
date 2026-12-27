import { useState } from 'react'
import {
  DEFAULT_MONTHLY_OBLIGATION_SOURCES,
  MONTHLY_OBLIGATION_SOURCE_META,
  isDefaultObligationSources,
  type MonthlyObligationSource,
} from '../lib/monthlyObligations'
import { toFaDigits } from '../lib/money'

const SOURCE_TONE: Record<MonthlyObligationSource, string> = {
  installments: '#0d9488',
  datedDebts: '#2563eb',
  undatedDebts: '#7c3aed',
  cheques: '#d97706',
}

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
            className={`home-controls-popover chq-filter-popover${align === 'left' ? ' is-left' : ''}`}
            role="menu"
            aria-label="انتخاب اقلام محاسبه ماهانه"
          >
            <div className="chq-filter-head">
              <span>اقلام محاسبه ماهانه</span>
              {isCustom ? (
                <button
                  type="button"
                  className="chq-filter-reset"
                  onClick={() => onChange([...DEFAULT_MONTHLY_OBLIGATION_SOURCES])}
                >
                  پیش‌فرض
                </button>
              ) : null}
            </div>

            <div className="chq-filter-group-label">منابع کسر از درآمد ماه</div>
            <div className="chq-filter-scroll">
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
        </>
      ) : null}
    </div>
  )
}

