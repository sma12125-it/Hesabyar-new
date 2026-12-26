import type { ReactNode } from 'react'

export interface AppPageHeaderProps {
  /** Main single-line page heading */
  title: string
  /** Optional concise 1-line subtitle below the title */
  subtitle?: string
  /** Shows the standard hamburger menu button on mobile (< 900px). Defaults to true when `onBack` is not set. */
  showMenu?: boolean
  /** Optional custom drawer trigger handler; defaults to dispatching `hy:open-drawer` */
  onOpenMenu?: () => void
  /** When provided, displays the standard back button instead of the hamburger menu on ALL viewports */
  onBack?: () => void
  backLabel?: string
  /** Optional compact visual next to the title (e.g., bank avatar or section icon) */
  leadingVisual?: ReactNode
  /** Optional action buttons/controls placed at the inline-end (left side in RTL) */
  actions?: ReactNode
  /** Optional subtle accent color token class (e.g. 'is-home', 'is-accounts', 'is-commitments') */
  className?: string
  /** Optional bottom hairline border (defaults to true) */
  bordered?: boolean
}

export function openAppDrawer() {
  window.dispatchEvent(new CustomEvent('hy:open-drawer'))
}

export function AppPageHeader({
  title,
  subtitle,
  showMenu,
  onOpenMenu,
  onBack,
  backLabel = 'بازگشت',
  leadingVisual,
  actions,
  className,
  bordered = true,
}: AppPageHeaderProps) {
  const shouldShowMenu = !onBack && (showMenu ?? true)

  return (
    <header
      className={`hy-app-header${bordered ? ' is-bordered' : ''}${className ? ` ${className}` : ''}`}
    >
      <div className="hy-app-header-start">
        {onBack ? (
          <button
            type="button"
            className="hy-app-header-lead hy-app-header-back"
            onClick={onBack}
            aria-label={backLabel}
            title={backLabel}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 12h14" />
              <path d="m12 5 7 7-7 7" />
            </svg>
          </button>
        ) : shouldShowMenu ? (
          <button
            type="button"
            className="hy-app-header-lead hy-app-header-menu"
            onClick={onOpenMenu ?? openAppDrawer}
            aria-label="منوی ناوبری"
            title="منوی ناوبری"
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="4" x2="20" y1="7" y2="7" />
              <line x1="4" x2="20" y1="12" y2="12" />
              <line x1="4" x2="20" y1="17" y2="17" />
            </svg>
          </button>
        ) : null}

        {leadingVisual ? <div className="hy-app-header-visual">{leadingVisual}</div> : null}

        <div className="hy-app-header-titles">
          <h1>{title}</h1>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
      </div>

      {actions ? <div className="hy-app-header-actions">{actions}</div> : null}
    </header>
  )
}
