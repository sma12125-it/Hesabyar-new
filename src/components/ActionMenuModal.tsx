import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface ActionMenuItem {
  id: string
  title: string
  icon: ReactNode
  color: string
  badge?: string
  featured?: boolean
  onClick: () => void
}

interface ActionMenuModalProps {
  isOpen: boolean
  onClose: () => void
  items: ActionMenuItem[]
}

export function ActionMenuModal({ isOpen, onClose, items }: ActionMenuModalProps) {
  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  return createPortal(
    <div
      className="action-menu-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="منوی دسترسی سریع ثبت"
    >
      <div className="action-menu-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="action-menu-handle" aria-hidden="true" />

        <div className="action-menu-title-row">
          <div className="action-menu-heading">
            <span className="action-menu-sparkle" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </span>
            <h2 className="action-menu-title">ثبت سریع و ابزارها</h2>
          </div>
          <button type="button" className="action-menu-close" onClick={onClose} aria-label="بستن منو">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="action-menu-grid">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`action-menu-card${item.featured ? ' is-featured' : ''}`}
              onClick={() => {
                onClose()
                item.onClick()
              }}
              style={{ '--action-color': item.color } as React.CSSProperties}
            >
              <span className="action-menu-icon-wrap" aria-hidden="true">
                {item.icon}
              </span>
              <span className="action-menu-card-title">{item.title}</span>
              {item.badge ? <span className="action-menu-badge">{item.badge}</span> : null}
              {item.featured ? (
                <span className="action-menu-chevron" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}
