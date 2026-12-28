import { useState } from 'react'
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
import { LargePickerSheet } from './LargePickerSheet'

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

export function MonthlyObligationFilterButton({
  sources,
  onChange,
  incomeSources,
  onIncomeChange,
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

  return (
    <div
      className="home-controls-anchor"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className={`chq-filter-btn is-icon-only is-compact${isCustom || open ? ' is-active' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`فیلتر ${title}`}
        title={showIncomeGroup ? `انتخاب ${title} (طلب، چک، اقساط، بدهی)` : `انتخاب ${title} (اقساط، بدهی، چک)`}
        onClick={() => setOpen(true)}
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

      <LargePickerSheet
        open={open}
        title={title}
        subtitle={
          showIncomeGroup
            ? 'مواردی که در محاسبه دارایی ناخالص و خالص لحاظ می‌شوند را انتخاب کنید'
            : 'اقلام تعهدات ماهانه را انتخاب کنید'
        }
        onClose={() => setOpen(false)}
        headerExtra={
          isCustom ? (
            <button
              type="button"
              className="hy-picker-secondary-btn is-sm"
              onClick={() => {
                onChange([...DEFAULT_MONTHLY_OBLIGATION_SOURCES])
                onIncomeChange?.([...DEFAULT_KPI_INFLOW_SOURCES])
              }}
            >
              پیش‌فرض
            </button>
          ) : null
        }
        footer={
          <div className="hy-picker-footer-row">
            <span className="hy-picker-footer-meta">
              {badgeCount > 0 ? `${toFaDigits(badgeCount)} مورد انتخاب شده` : 'هیچ موردی انتخاب نشده'}
            </span>
            <button
              type="button"
              className="hy-picker-done-btn"
              onClick={() => setOpen(false)}
            >
              تأیید و بستن
            </button>
          </div>
        }
      >
        <div className="hy-picker-filter-sections">
          {showIncomeGroup ? (
            <section className="hy-picker-filter-section">
              <div className="hy-picker-section-head is-income">
                <span className="hy-picker-section-dot is-income" aria-hidden="true" />
                <span>منابع افزاینده درآمد (دارایی ناخالص)</span>
              </div>
              <div className="hy-picker-filter-list">
                {KPI_INFLOW_SOURCE_META.map((opt) => {
                  const checked = activeIncomeSources.includes(opt.key)
                  const tone = INCOME_SOURCE_TONE[opt.key]
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      className={`hy-picker-check-card is-income${checked ? ' is-checked' : ''}`}
                      onClick={() => toggleIncome(opt.key)}
                    >
                      <span
                        className="hy-picker-check-box"
                        style={checked ? { background: tone, borderColor: tone } : undefined}
                        aria-hidden="true"
                      >
                        {checked ? '✓' : ''}
                      </span>
                      <span className="hy-picker-check-ico" aria-hidden="true">{opt.icon}</span>
                      <span className="hy-picker-check-label">{opt.label}</span>
                      <span className="hy-picker-check-dot" style={{ background: tone }} aria-hidden="true" />
                    </button>
                  )
                })}
              </div>
            </section>
          ) : null}

          <section className="hy-picker-filter-section">
            <div className="hy-picker-section-head is-expense">
              <span className="hy-picker-section-dot is-expense" aria-hidden="true" />
              <span>منابع کسر از درآمد (تعهدات / خروجی)</span>
            </div>
            <div className="hy-picker-filter-list">
              {MONTHLY_OBLIGATION_SOURCE_META.map((opt) => {
                const checked = sources.includes(opt.key)
                const tone = SOURCE_TONE[opt.key]
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    className={`hy-picker-check-card is-outflow${checked ? ' is-checked' : ''}`}
                    onClick={() => toggle(opt.key)}
                  >
                    <span
                      className="hy-picker-check-box"
                      style={checked ? { background: tone, borderColor: tone } : undefined}
                      aria-hidden="true"
                    >
                      {checked ? '✓' : ''}
                    </span>
                    <span className="hy-picker-check-ico" aria-hidden="true">{opt.icon}</span>
                    <span className="hy-picker-check-label">{opt.label}</span>
                    <span className="hy-picker-check-dot" style={{ background: tone }} aria-hidden="true" />
                  </button>
                )
              })}
            </div>
          </section>
        </div>
      </LargePickerSheet>
    </div>
  )
}
