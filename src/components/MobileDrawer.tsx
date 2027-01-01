import { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { useExtras } from '../store/Extras'
import { displayNameOf } from '../lib/profile'
import { logoutCompletely } from '../lib/account'
import { showConfirm } from './ConfirmModal'
import { AppIcon } from './AppIcon'

export function MobileDrawer() {
  const [isOpen, setIsOpen] = useState(false)
  const { userProfile, activePlanId } = useExtras()

  useEffect(() => {
    const handleOpen = () => setIsOpen(true)
    const handleClose = () => setIsOpen(false)
    window.addEventListener('hy:open-drawer', handleOpen)
    window.addEventListener('hy:close-drawer', handleClose)
    return () => {
      window.removeEventListener('hy:open-drawer', handleOpen)
      window.removeEventListener('hy:close-drawer', handleClose)
    }
  }, [])

  const userDisplayName = userProfile ? displayNameOf(userProfile) : 'کاربر حساب‌یار'
  const userHandle = userProfile?.handle ? `@${userProfile.handle}` : '@hesabyar'
  const planLabel = activePlanId === 'vip' ? 'پلن VIP' : activePlanId === 'bronze' ? 'پلن برنزی' : 'نسخه پایه'

  return (
    <>
      <div
        className={`drawer-backdrop${isOpen ? ' is-open' : ''}`}
        onClick={() => setIsOpen(false)}
        aria-hidden={!isOpen}
      />

      <aside
        className={`drawer-panel${isOpen ? ' is-open' : ''}`}
        aria-label="منوی سایدبار موبایل"
      >
        <div className="drawer-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="hy-brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
                <path d="M16 14h2" />
              </svg>
            </span>
            <div>
              <div style={{ fontWeight: 800, fontSize: 15, color: 'var(--hy-text)' }}>حساب‌یار</div>
              <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)' }}>مدیریت مالی شخصی</div>
            </div>
          </div>
          <button
            type="button"
            className="action-menu-close"
            onClick={() => setIsOpen(false)}
            aria-label="بستن منو"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <NavLink
          to="/profile"
          onClick={() => setIsOpen(false)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '12px 14px',
            borderRadius: 14,
            background: 'var(--hy-input-bg)',
            border: '1px solid var(--hy-border-color)',
            textDecoration: 'none',
            color: 'inherit',
            marginBottom: 14,
          }}
        >
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              background: 'var(--hy-teal)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: 17,
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            {userProfile?.avatarUrl ? (
              <img
                src={userProfile.avatarUrl}
                alt={userDisplayName}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              userDisplayName.charAt(0) || '👤'
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--hy-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {userDisplayName}
            </div>
            <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }} dir="ltr">
              {userHandle}
            </div>
            <span
              style={{
                display: 'inline-block',
                marginTop: 4,
                fontSize: 11.5,
                fontWeight: 700,
                padding: '1px 6px',
                borderRadius: 6,
                background: 'color-mix(in srgb, var(--hy-teal) 16%, transparent)',
                color: 'var(--hy-teal)',
              }}
            >
              {planLabel}
            </span>
          </div>
          <span style={{ opacity: 0.6, display: 'inline-flex', alignItems: 'center' }} aria-hidden="true">
            <AppIcon name="chevronLeft" size={16} strokeWidth={2.2} />
          </span>
        </NavLink>

        <nav style={{ flex: 1 }}>
          <NavLink
            to="/"
            end
            className={({ isActive }) => `drawer-nav-item${isActive ? ' active' : ''}`}
            onClick={() => setIsOpen(false)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V10Z" />
              <path d="M9 22V12h6v10" />
            </svg>
            <span>خانه و داشبورد</span>
          </NavLink>

          <NavLink
            to="/accounts"
            className={({ isActive }) => `drawer-nav-item${isActive ? ' active' : ''}`}
            onClick={() => setIsOpen(false)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3" />
            </svg>
            <span>حساب‌ها و کارت‌ها</span>
          </NavLink>

          <NavLink
            to="/installments"
            className={({ isActive }) => `drawer-nav-item${isActive ? ' active' : ''}`}
            onClick={() => setIsOpen(false)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="18" rx="3" />
              <path d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4" />
            </svg>
            <span>تعهدات</span>
          </NavLink>

          <NavLink
            to="/dong"
            className={({ isActive }) => `drawer-nav-item${isActive ? ' active' : ''}`}
            onClick={() => setIsOpen(false)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="9" cy="8" r="3.5" />
              <path d="M2.5 20c0-3.2 2.9-5.5 6.5-5.5s6.5 2.3 6.5 5.5" />
              <circle cx="17.5" cy="9" r="2.5" />
              <path d="M16 14.5c2.5.4 4.5 2 5 5" />
            </svg>
            <span>محاسبه دونگ و سفر</span>
          </NavLink>

          <NavLink
            to="/reports"
            className={({ isActive }) => `drawer-nav-item${isActive ? ' active' : ''}`}
            onClick={() => setIsOpen(false)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 20V10M18 20V4M6 20v-4" />
            </svg>
            <span>بودجه‌بندی و اهداف</span>
          </NavLink>

          <NavLink
            to="/notifications"
            className={({ isActive }) => `drawer-nav-item${isActive ? ' active' : ''}`}
            onClick={() => setIsOpen(false)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
            <span>اعلان‌ها و یادآوری</span>
          </NavLink>

          <NavLink
            to="/settings"
            className={({ isActive }) => `drawer-nav-item${isActive ? ' active' : ''}`}
            onClick={() => setIsOpen(false)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
            </svg>
            <span>تنظیمات</span>
          </NavLink>
        </nav>

        <div style={{ padding: '12px 0 8px', borderTop: '1px solid var(--hy-border-color)' }}>
          <button
            type="button"
            onClick={() => {
              void showConfirm({
                title: 'خروج از حساب کاربری',
                message: 'آیا می‌خواهید از حساب کاربری خود خارج شوید؟',
                confirmLabel: 'خروج از حساب',
                tone: 'danger',
              }).then((ok) => {
                if (!ok) return
                setIsOpen(false)
                void logoutCompletely()
              })
            }}
            style={{
              width: '100%',
              padding: '10px 14px',
              minHeight: 44,
              borderRadius: 10,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer',
              background: 'var(--hy-danger-soft)',
              border: '1px solid color-mix(in srgb, var(--hy-expense) 35%, transparent)',
              color: 'var(--hy-expense)',
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" x2="9" y1="12" y2="12" />
            </svg>
            <span>خروج از حساب کاربری</span>
          </button>
        </div>

        <div style={{ paddingTop: 10, textAlign: 'center' }}>
          <div style={{ fontSize: 11, color: 'var(--hy-text-tertiary)' }}>
            حساب‌یار <span className="hy-sep" aria-hidden="true">|</span> دفتر مالی شخصی
          </div>
        </div>
      </aside>
    </>
  )
}
