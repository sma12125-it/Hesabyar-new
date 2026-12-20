import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { WIDGET_CATALOG, type DashboardWidgetId, type DashboardWidgetMeta } from '../lib/dashboardWidgets'

interface WidgetGallerySheetProps {
  open: boolean
  activeIds: DashboardWidgetId[]
  onAdd: (id: DashboardWidgetId) => void
  onClose: () => void
}

function WidgetMiniPreview({ kind }: { kind: DashboardWidgetMeta['preview'] }) {
  switch (kind) {
    case 'kpis':
      return (
        <div className="wg-prev-kpis" aria-hidden="true">
          <span /><span /><span /><span />
        </div>
      )
    case 'insight':
      return (
        <div className="wg-prev-lines" aria-hidden="true">
          <span className="accent" style={{ width: '58%' }} />
          <span style={{ width: '92%' }} />
          <span style={{ width: '74%' }} />
        </div>
      )
    case 'bars':
      return (
        <div className="wg-prev-bars" aria-hidden="true">
          <span style={{ height: '42%' }} />
          <span style={{ height: '76%' }} className="paid" />
          <span style={{ height: '58%' }} />
          <span style={{ height: '90%' }} className="accent" />
          <span style={{ height: '50%' }} className="paid" />
          <span style={{ height: '68%' }} />
        </div>
      )
    case 'list':
      return (
        <div className="wg-prev-rows" aria-hidden="true">
          <div><i /><span /></div>
          <div><i className="warn" /><span /></div>
          <div><i className="paid" /><span /></div>
        </div>
      )
    case 'pending':
      return (
        <div className="wg-prev-pending" aria-hidden="true">
          <span className="dot" />
          <div className="wg-prev-lines" style={{ flex: 1 }}>
            <span className="accent" style={{ width: '65%' }} />
            <span style={{ width: '48%' }} />
          </div>
        </div>
      )
    case 'line':
      return (
        <svg className="wg-prev-svg" viewBox="0 0 100 42" aria-hidden="true">
          <path d="M4 32 L24 22 L44 26 L64 12 L82 18 L96 8" fill="none" stroke="var(--hy-income)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4 26 L24 30 L44 18 L64 25 L82 14 L96 22" fill="none" stroke="#d97706" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.88" />
        </svg>
      )
    case 'donut':
      return (
        <svg className="wg-prev-svg" viewBox="0 0 48 48" aria-hidden="true" style={{ width: 42, height: 42 }}>
          <circle cx="24" cy="24" r="17" fill="none" stroke="var(--hy-track)" strokeWidth="6" />
          <circle
            cx="24"
            cy="24"
            r="17"
            fill="none"
            stroke="var(--hy-teal)"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray="72 35"
            transform="rotate(-90 24 24)"
          />
        </svg>
      )
    case 'hbars':
      return (
        <div className="wg-prev-hbars" aria-hidden="true">
          <span style={{ width: '88%' }} />
          <span style={{ width: '64%' }} />
          <span style={{ width: '44%' }} />
        </div>
      )
    case 'txs':
      return (
        <div className="wg-prev-rows" aria-hidden="true">
          <div><span style={{ width: '56%' }} /><b className="paid" /></div>
          <div><span style={{ width: '46%' }} /><b className="down" /></div>
          <div><span style={{ width: '62%' }} /><b className="down" /></div>
        </div>
      )
  }
}

export function WidgetGallerySheet({ open, activeIds, onAdd, onClose }: WidgetGallerySheetProps) {
  const [pressingId, setPressingId] = useState<DashboardWidgetId | null>(null)
  const [addingId, setAddingId] = useState<DashboardWidgetId | null>(null)
  const pressTimerRef = useRef<number | null>(null)
  const addTimerRef = useRef<number | null>(null)
  const handledByHoldRef = useRef<DashboardWidgetId | null>(null)
  const startPosRef = useRef<{ x: number; y: number } | null>(null)

  const clearTimers = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current)
      pressTimerRef.current = null
    }
    if (addTimerRef.current !== null) {
      window.clearTimeout(addTimerRef.current)
      addTimerRef.current = null
    }
  }

  useEffect(() => {
    if (!open) {
      clearTimers()
      setPressingId(null)
      setAddingId(null)
      handledByHoldRef.current = null
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      clearTimers()
    }
  }, [open, onClose])

  if (!open) return null

  const activeSet = new Set(activeIds)
  const available = WIDGET_CATALOG.filter((w) => !activeSet.has(w.id))
  const placed = WIDGET_CATALOG.filter((w) => activeSet.has(w.id))

  const triggerAdd = (id: DashboardWidgetId) => {
    if (addingId) return
    clearTimers()
    setPressingId(null)
    setAddingId(id)
    try {
      navigator.vibrate?.(16)
    } catch {
      // ignore unsupported vibrate
    }
    addTimerRef.current = window.setTimeout(() => {
      onAdd(id)
      setAddingId(null)
      onClose()
    }, 230)
  }

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>, id: DashboardWidgetId) => {
    if (activeSet.has(id) || addingId) return
    if (e.button !== 0 && e.pointerType === 'mouse') return
    startPosRef.current = { x: e.clientX, y: e.clientY }
    setPressingId(id)
    handledByHoldRef.current = null
    pressTimerRef.current = window.setTimeout(() => {
      handledByHoldRef.current = id
      triggerAdd(id)
    }, 300)
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!startPosRef.current) return
    const dx = Math.abs(e.clientX - startPosRef.current.x)
    const dy = Math.abs(e.clientY - startPosRef.current.y)
    if (dx > 10 || dy > 10) {
      if (pressTimerRef.current !== null) {
        window.clearTimeout(pressTimerRef.current)
        pressTimerRef.current = null
      }
      setPressingId(null)
      startPosRef.current = null
    }
  }

  const cancelPress = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current)
      pressTimerRef.current = null
    }
    setPressingId(null)
    startPosRef.current = null
  }

  return (
    <div
      className="wg-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="گالری ویجت‌های داشبورد"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="wg-sheet">
        <div className="wg-grabber" aria-hidden="true" />
        <header className="wg-head">
          <div>
            <h2>افزودن ویجت</h2>
            <p>روی هر ویجت بزنید یا لحظه‌ای نگه دارید تا به داشبورد اضافه شود.</p>
          </div>
          <button
            type="button"
            className="wg-close-btn"
            onClick={onClose}
            aria-label="بستن گالری ویجت‌ها"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </header>

        <div className="wg-scroll">
          {available.length === 0 ? (
            <div className="wg-all-added">
              <strong>همه ویجت‌ها روی داشبورد فعال هستند</strong>
              <p>برای جایگزینی، در حالت ویرایش روی علامت − گوشه هر ویجت بزنید تا به این لیست برگردد.</p>
            </div>
          ) : (
            <div className="wg-grid">
              {available.map((w) => {
                const isPressing = pressingId === w.id
                const isAdding = addingId === w.id
                return (
                  <button
                    key={w.id}
                    type="button"
                    className={`wg-card${isPressing ? ' pressing' : ''}${isAdding ? ' adding' : ''}`}
                    onPointerDown={(e) => handlePointerDown(e, w.id)}
                    onPointerMove={handlePointerMove}
                    onPointerUp={cancelPress}
                    onPointerCancel={cancelPress}
                    onPointerLeave={cancelPress}
                    onClick={() => {
                      if (handledByHoldRef.current === w.id) {
                        handledByHoldRef.current = null
                        return
                      }
                      triggerAdd(w.id)
                    }}
                  >
                    <div className="wg-card-preview">
                      <WidgetMiniPreview kind={w.preview} />
                      <span className="wg-add-plus" aria-hidden="true">+</span>
                    </div>
                    <div className="wg-card-meta">
                      <strong>{w.title}</strong>
                      <span>{w.description}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}

          {placed.length > 0 ? (
            <div className="wg-placed-section">
              <div className="wg-placed-title">اضافه‌شده به داشبورد</div>
              <div className="wg-placed-list">
                {placed.map((w) => (
                  <div key={w.id} className="wg-placed-chip">
                    <span className="wg-placed-check" aria-hidden="true">✓</span>
                    <span>{w.title}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
