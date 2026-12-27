import { useEffect, useState } from 'react'

export interface SortOption<T extends string> {
  value: T
  label: string
  tone?: string
}

export function SortMenuButton<T extends string>({
  value,
  defaultValue,
  options,
  label,
  onChange,
  align = 'left',
}: {
  value: T
  defaultValue: T
  options: ReadonlyArray<SortOption<T>>
  label: string
  onChange: (next: T) => void
  align?: 'left' | 'right'
}) {
  const [open, setOpen] = useState(false)
  const isCustom = value !== defaultValue

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const activeOption = options.find((opt) => opt.value === value)

  return (
    <div className="home-controls-anchor">
      <button
        type="button"
        className={`chq-filter-btn is-icon-only${isCustom || open ? ' is-active' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={activeOption ? `${label}: ${activeOption.label}` : label}
        title={activeOption ? `${label}: ${activeOption.label}` : label}
        onClick={() => setOpen((v) => !v)}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 6h18" />
          <path d="M7 12h10" />
          <path d="M10 18h4" />
        </svg>
        {isCustom ? <span className="chq-sort-active-dot" aria-hidden="true" /> : null}
      </button>

      {open ? (
        <>
          <div className="home-controls-scrim" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            className={`home-controls-popover chq-filter-popover chq-sort-popover${align === 'left' ? ' is-left' : ''}`}
            role="menu"
            aria-label={label}
          >
            <div className="chq-filter-head">
              <span>{label}</span>
              {isCustom ? (
                <button
                  type="button"
                  className="chq-filter-reset"
                  onClick={() => {
                    onChange(defaultValue)
                    setOpen(false)
                  }}
                >
                  پیش‌فرض
                </button>
              ) : null}
            </div>

            <div className="chq-sort-list">
              {options.map((opt) => {
                const selected = opt.value === value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    className={`chq-check-item chq-sort-item${selected ? ' is-checked' : ''}`}
                    onClick={() => {
                      onChange(opt.value)
                      setOpen(false)
                    }}
                  >
                    <span
                      className="chq-check-dot"
                      style={{
                        background:
                          opt.tone ||
                          (selected ? 'var(--hy-accent, var(--hy-teal, #0d9488))' : 'rgba(148, 163, 184, 0.45)'),
                      }}
                      aria-hidden="true"
                    />
                    <span className="chq-check-label">{opt.label}</span>
                    {selected ? (
                      <span className="chq-sort-check" aria-hidden="true">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M20 6 9 17l-5-5" />
                        </svg>
                      </span>
                    ) : null}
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
