import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { WIDGET_CATALOG, type DashboardWidgetId, type DashboardWidgetMeta } from '../lib/dashboardWidgets'

interface WidgetGallerySheetProps {
  open: boolean
  activeIds: DashboardWidgetId[]
  onAddEnd: (id: DashboardWidgetId) => void
  onStartFloatingAdd: (id: DashboardWidgetId, pointerId: number, clientX: number, clientY: number) => void
  onClose: () => void
}

export function WidgetMiniPreview({ kind }: { kind: DashboardWidgetMeta['preview'] }) {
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

export function WidgetGallerySheet({
  open,
  activeIds,
  onAddEnd,
  onStartFloatingAdd,
  onClose,
}: WidgetGallerySheetProps) {
  const [pressingId, setPressingId] = useState<DashboardWidgetId | null>(null)
  const [addingId, setAddingId] = useState<DashboardWidgetId | null>(null)
  const pressTimerRef = useRef<number | null>(null)
  const addTimerRef = useRef<number | null>(null)
  const handledByHoldRef = useRef<DashboardWidgetId | null>(null)
  const startPosRef = useRef<{ x: number; y: number; pointerId: number } | null>(null)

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

  // Lock background dashboard scroll cleanly while the gallery sheet is open
  useEffect(() => {
    if (!open) {
      clearTimers()
      setPressingId(null)
      setAddingId(null)
      handledByHoldRef.current = null
      startPosRef.current = null
      return
    }

    const scrollers = Array.from(document.querySelectorAll<HTMLElement>('.app-scroll.page-home'))
    const prevOverflows = scrollers.map((el) => el.style.overflowY)
    scrollers.forEach((el) => {
      el.style.overflowY = 'hidden'
    })
    const prevBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)

    return () => {
      window.removeEventListener('keydown', onKey)
      clearTimers()
      scrollers.forEach((el, idx) => {
        el.style.overflowY = prevOverflows[idx] ?? ''
      })
      document.body.style.overflow = prevBodyOverflow
    }
  }, [open, onClose])

  if (!open || typeof document === 'undefined') return null

  const activeSet = new Set(activeIds)
  const available = WIDGET_CATALOG.filter((w) => !activeSet.has(w.id))
  const placed = WIDGET_CATALOG.filter((w) => activeSet.has(w.id))

  const triggerSingleClickAdd = (id: DashboardWidgetId) => {
    if (addingId) return
    clearTimers()
    setPressingId(null)
    setAddingId(id)
    try {
      navigator.vibrate?.(14)
    } catch {
      // ignore unsupported vibrate
    }
    addTimerRef.current = window.setTimeout(() => {
      onAddEnd(id)
      setAddingId(null)
      onClose()
    }, 200)
  }

  const cancelPress = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current)
      pressTimerRef.current = null
    }
    setPressingId(null)
    startPosRef.current = null
  }

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>, id: DashboardWidgetId) => {
    if (activeSet.has(id) || addingId) return
    if (e.button !== 0 && e.pointerType === 'mouse') return
    const { clientX, clientY, pointerId } = e
    startPosRef.current = { x: clientX, y: clientY, pointerId }
    setPressingId(id)
    handledByHoldRef.current = null

    // Hold ~260ms lifts the widget floating onto the live dashboard for custom placement
    pressTimerRef.current = window.setTimeout(() => {
      handledByHoldRef.current = id
      setPressingId(null)
      const pos = startPosRef.current ?? { x: clientX, y: clientY, pointerId }
      startPosRef.current = null
      try {
        navigator.vibrate?.(20)
      } catch {
        // ignore unsupported vibrate
      }
      onStartFloatingAdd(id, pos.pointerId, pos.x, pos.y)
    }, 260)
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!startPosRef.current || startPosRef.current.pointerId !== e.pointerId) return
    const dx = Math.abs(e.clientX - startPosRef.current.x)
    const dy = Math.abs(e.clientY - startPosRef.current.y)
    if (dx > 8 || dy > 8) {
      // User is scrolling inside the gallery sheet — cancel hold cleanly
      cancelPress()
      return
    }
    startPosRef.current.x = e.clientX
    startPosRef.current.y = e.clientY
  }

  return createPortal(
    <div
      className="wg-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="گالری ویجت‌های داشبورد"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onWheel={(e) => {
        // Prevent wheel events on backdrop from scrolling the dashboard underneath
        if (e.target === e.currentTarget) e.preventDefault()
      }}
    >
      <div className="wg-sheet" onWheel={(e) => e.stopPropagation()}>
        <div className="wg-grabber" aria-hidden="true" />
        <header className="wg-head">
          <div>
            <h2>افزودن ویجت</h2>
            <p>تک‌کلیک: افزودن به انتها · نگه داشتن و کشیدن: جانمایی دلخواه روی داشبورد</p>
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
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={() => {
                      if (handledByHoldRef.current === w.id) {
                        handledByHoldRef.current = null
                        return
                      }
                      triggerSingleClickAdd(w.id)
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
    </div>,
    document.body,
  )
}
