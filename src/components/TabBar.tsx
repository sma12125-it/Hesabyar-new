import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { getCurrentTheme, applyTheme, THEMES, type ThemeId } from '../lib/theme'
import { ActionMenuModal, type ActionMenuItem } from './ActionMenuModal'
import { AppIcon } from './AppIcon'

type MobileTabId = 'home' | 'accounts' | 'installments' | 'dong'

const MOBILE_TAB_ITEMS: Array<{ id: MobileTabId; path: string }> = [
  { id: 'home', path: '/' },
  { id: 'accounts', path: '/accounts' },
  { id: 'installments', path: '/installments' },
  { id: 'dong', path: '/dong' },
]

interface TabBarProps {
  compact?: boolean
  onQuickEntry: () => void
  onQuickCards?: () => void
  onVoiceEntry?: () => void
  onInstallmentEntry?: () => void
  onChequeEntry?: () => void
  onDebtEntry?: () => void
  onDongEntry?: () => void
}

export function TabBar({
  onQuickEntry,
  onQuickCards,
  onVoiceEntry,
  onInstallmentEntry,
  onChequeEntry,
  onDebtEntry,
  onDongEntry,
}: TabBarProps) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [isActionMenuOpen, setIsActionMenuOpen] = useState(false)
  const accountsActive = pathname.startsWith('/accounts')
  const installmentsActive = pathname.startsWith('/installments')
  const dongActive = pathname.startsWith('/dong')
  const reportsActive = pathname.startsWith('/reports')
  const settingsActive = pathname.startsWith('/settings')
  const profileActive = pathname.startsWith('/profile')
  const activeMobileTab: MobileTabId | null = accountsActive
    ? 'accounts'
    : installmentsActive
      ? 'installments'
      : dongActive
        ? 'dong'
        : pathname === '/'
          ? 'home'
          : null

  const mobileNavRef = useRef<HTMLElement | null>(null)
  const tabRefs = useRef<Partial<Record<MobileTabId, HTMLAnchorElement | null>>>({})
  const dragStateRef = useRef<{
    pointerId: number
    startX: number
    dragging: boolean
    hoveredTab: MobileTabId | null
  } | null>(null)
  const suppressClickRef = useRef(false)
  const [dragHoverTab, setDragHoverTab] = useState<MobileTabId | null>(null)
  const [pillRect, setPillRect] = useState<{ left: number; width: number; visible: boolean }>({
    left: 0,
    width: 0,
    visible: false,
  })

  const visualMobileTab = dragHoverTab ?? activeMobileTab

  const measurePill = useCallback((tabId: MobileTabId | null) => {
    const navEl = mobileNavRef.current
    if (!navEl || !tabId) {
      setPillRect((prev) => (prev.visible ? { ...prev, visible: false } : prev))
      return
    }
    const targetEl = tabRefs.current[tabId]
    if (!targetEl) return
    const navBox = navEl.getBoundingClientRect()
    const targetBox = targetEl.getBoundingClientRect()
    if (targetBox.width <= 0) return
    const nextLeft = targetBox.left - navBox.left
    const nextWidth = targetBox.width
    setPillRect({ left: nextLeft, width: nextWidth, visible: true })
  }, [])

  useLayoutEffect(() => {
    measurePill(visualMobileTab)
  }, [visualMobileTab, measurePill])

  useEffect(() => {
    const onResize = () => measurePill(visualMobileTab)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [visualMobileTab, measurePill])

  const findTabAtX = (clientX: number): MobileTabId | null => {
    let best: MobileTabId | null = null
    let bestDist = Infinity
    for (const item of MOBILE_TAB_ITEMS) {
      const el = tabRefs.current[item.id]
      if (!el) continue
      const rect = el.getBoundingClientRect()
      if (rect.width <= 0) continue
      if (clientX >= rect.left && clientX <= rect.right) return item.id
      const center = rect.left + rect.width / 2
      const dist = Math.abs(clientX - center)
      if (dist < bestDist) {
        bestDist = dist
        best = item.id
      }
    }
    return best
  }

  const handleNavPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null
    if (!target || target.closest('.tab-center-action')) return
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      dragging: false,
      hoveredTab: findTabAtX(e.clientX),
    }
  }

  const handleNavPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const st = dragStateRef.current
    if (!st || st.pointerId !== e.pointerId) return
    const dx = Math.abs(e.clientX - st.startX)
    if (!st.dragging && dx >= 8) {
      st.dragging = true
      try {
        mobileNavRef.current?.setPointerCapture(e.pointerId)
      } catch {}
    }
    if (!st.dragging) return
    const hovered = findTabAtX(e.clientX)
    if (hovered && hovered !== st.hoveredTab) {
      st.hoveredTab = hovered
      setDragHoverTab(hovered)
      try {
        navigator.vibrate?.(8)
      } catch {}
    }
  }

  const finishNavDrag = (e: ReactPointerEvent<HTMLElement>, cancel = false) => {
    const st = dragStateRef.current
    if (!st || st.pointerId !== e.pointerId) return
    dragStateRef.current = null
    try {
      if (mobileNavRef.current?.hasPointerCapture(e.pointerId)) {
        mobileNavRef.current.releasePointerCapture(e.pointerId)
      }
    } catch {}
    const wasDragging = st.dragging
    const targetTab = st.hoveredTab
    setDragHoverTab(null)
    if (wasDragging && !cancel && targetTab) {
      suppressClickRef.current = true
      window.setTimeout(() => {
        suppressClickRef.current = false
      }, 120)
      const dest = MOBILE_TAB_ITEMS.find((item) => item.id === targetTab)?.path
      if (dest && dest !== pathname) navigate(dest)
    }
  }

  const handleTabClick = (e: React.MouseEvent) => {
    if (suppressClickRef.current) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('hy_sidebar_collapsed') === 'true'
    } catch {
      return false
    }
  })

  const [currentTheme, setCurrentThemeState] = useState<ThemeId>(() => getCurrentTheme())

  const actionMenuItems: ActionMenuItem[] = [
    {
      id: 'tx',
      title: 'تراکنش جدید (درآمد / هزینه)',
      featured: true,
      color: '#10b981',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      ),
      onClick: onQuickEntry,
    },
    {
      id: 'quick-cards',
      title: 'کیف کارت سریع',
      color: '#0d9488',
      badge: 'Alt+C',
      icon: (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="5" width="20" height="14" rx="3" />
          <path d="M2 10h20M6 15h4" />
        </svg>
      ),
      onClick: () => {
        if (onQuickCards) {
          onQuickCards()
        } else {
          window.dispatchEvent(new CustomEvent('hy:open-quick-cards'))
        }
      },
    },
    {
      id: 'voice',
      title: 'ثبت صوتی',
      color: '#8b5cf6',
      icon: (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="9" y="2" width="6" height="12" rx="3" />
          <path d="M5 10a7 7 0 0 0 14 0M12 17v5M8 22h8" />
        </svg>
      ),
      onClick: () => {
        if (onVoiceEntry) {
          onVoiceEntry()
        } else {
          window.dispatchEvent(new CustomEvent('hy:open-voice-sheet'))
        }
      },
    },
    {
      id: 'installment',
      title: 'قسط و وام جدید',
      color: '#f59e0b',
      icon: (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="17" rx="3" />
          <path d="M8 2v4M16 2v4M3 10h18M9 15l2 2 4-4" />
        </svg>
      ),
      onClick: () => {
        if (onInstallmentEntry) {
          onInstallmentEntry()
        } else {
          window.dispatchEvent(new CustomEvent('hy:open-installment-sheet'))
        }
      },
    },
    {
      id: 'debt',
      title: 'بدهی و طلب جدید',
      color: '#ec4899',
      icon: (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="m17 3 4 4-4 4" />
          <path d="M21 7H7" />
          <path d="m7 21-4-4 4-4" />
          <path d="M3 17h14" />
        </svg>
      ),
      onClick: () => {
        if (onDebtEntry) {
          onDebtEntry()
        } else {
          window.dispatchEvent(new CustomEvent('hy:open-debt-sheet'))
        }
      },
    },
    {
      id: 'cheque',
      title: 'چک جدید',
      color: '#0ea5e9',
      icon: (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" />
          <path d="M6 10h8M6 14h5M16 14h2" />
        </svg>
      ),
      onClick: () => {
        if (onChequeEntry) {
          onChequeEntry()
        } else {
          window.dispatchEvent(new CustomEvent('hy:open-cheque-sheet'))
        }
      },
    },
    {
      id: 'dong',
      title: 'دونگ و سفر جدید',
      color: '#6366f1',
      icon: (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 19.5c0-3 2.9-5 6.5-5s6.5 2 6.5 5" />
          <circle cx="17.2" cy="9" r="2.6" />
          <path d="M16 14.8c2.4.2 4.5 1.8 4.8 4.7" />
        </svg>
      ),
      onClick: () => {
        if (onDongEntry) {
          onDongEntry()
        } else {
          window.dispatchEvent(new CustomEvent('hy:open-create-dong'))
        }
      },
    },
  ]

  useEffect(() => {
    try {
      localStorage.setItem('hy_sidebar_collapsed', String(isCollapsed))
    } catch {}
    document.documentElement.classList.toggle('hy-sidebar-collapsed', isCollapsed)
  }, [isCollapsed])

  useEffect(() => {
    const onThemeChange = (e: Event) => {
      const custom = e as CustomEvent<{ theme: ThemeId }>
      if (custom.detail?.theme) setCurrentThemeState(custom.detail.theme)
    }
    window.addEventListener('hy-theme-change', onThemeChange)
    return () => window.removeEventListener('hy-theme-change', onThemeChange)
  }, [])

  const currentThemeIndex = Math.max(0, THEMES.findIndex((t) => t.id === currentTheme))
  const currentThemeMeta = THEMES[currentThemeIndex] ?? THEMES[0]!
  const nextThemeMeta = THEMES[(currentThemeIndex + 1) % THEMES.length] ?? THEMES[0]!
  const shortThemeLabel = (id: ThemeId) =>
    id === 'dark-obsidian'
      ? 'تیره'
      : id === 'minimal-paper'
        ? 'مینیمال کاغذی'
        : id === 'glass'
          ? 'شیشه‌ای'
          : 'زمرد سلطنتی'

  const toggleTheme = () => {
    applyTheme(nextThemeMeta.id)
    setCurrentThemeState(nextThemeMeta.id)
  }

  return (
    <>
      {/* 1. نوار ناوبری کنار در دسکتاپ */}
      <aside
        className={`desktop-sidebar${isCollapsed ? ' is-collapsed' : ''}`}
        aria-label="منوی ناوبری دسکتاپ حسابیار"
      >
        <div className="desk-nav-header">
          <button
            type="button"
            className="desk-hamburger-btn"
            onClick={() => setIsCollapsed(!isCollapsed)}
            title={isCollapsed ? 'گسترش منوی ناوبری' : 'جمع کردن منو'}
            aria-label="تغییر وضعیت منو"
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
              <line x1="4" x2="20" y1="7" y2="7" />
              <line x1="4" x2="20" y1="12" y2="12" />
              <line x1="4" x2="20" y1="17" y2="17" />
            </svg>
          </button>

          {!isCollapsed && (
            <div className="desk-brand-info">
              <span className="desk-brand-logo hy-brand-mark" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
                  <path d="M16 14h2" />
                </svg>
              </span>
              <div className="desk-brand-text">
                <span className="desk-brand-title">حساب‌یار</span>
                <span className="desk-brand-sub">مدیریت مالی شخصی</span>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className="desk-action-btn"
          onClick={() => setIsActionMenuOpen(true)}
          title="ثبت سریع و منوی افزودن"
        >
          <span className="desk-action-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </span>
          {!isCollapsed && <span className="desk-action-label">ثبت جدید</span>}
        </button>

        <button
          type="button"
          className="desk-action-btn desk-action-secondary"
          onClick={() => {
            if (onQuickCards) {
              onQuickCards()
            } else {
              window.dispatchEvent(new CustomEvent('hy:open-quick-cards'))
            }
          }}
          title="کیف کارت سریع (Alt+C)"
        >
          <span className="desk-action-icon" aria-hidden="true">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="5" width="20" height="14" rx="2.5" />
              <path d="M2 10h20" />
            </svg>
          </span>
          {!isCollapsed && <span className="desk-action-label">کیف کارت سریع</span>}
        </button>

        <nav className="desk-nav-links">
          <NavLink
            to="/profile"
            className={() => `desk-nav-item${profileActive ? ' active' : ''}`}
            title="پروفایل و شناسه اختصاصی"
          >
            <span className="desk-nav-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="8" r="4" />
                <path d="M4 20c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" />
              </svg>
            </span>
            {!isCollapsed && <span className="desk-nav-label">پروفایل و شناسه</span>}
          </NavLink>

          <NavLink
            to="/"
            end
            className={({ isActive }) => `desk-nav-item${isActive ? ' active' : ''}`}
            title="داشبورد و گزارش خانه"
          >
            <span className="desk-nav-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V10Z" />
                <path d="M9 22V12h6v10" />
              </svg>
            </span>
            {!isCollapsed && <span className="desk-nav-label">خانه و داشبورد</span>}
          </NavLink>

          <NavLink
            to="/accounts"
            className={() => `desk-nav-item${accountsActive ? ' active' : ''}`}
            title="حساب‌های بانکی و کارت‌ها"
          >
            <span className="desk-nav-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3" />
              </svg>
            </span>
            {!isCollapsed && <span className="desk-nav-label">حساب‌ها و کارت‌ها</span>}
          </NavLink>

          <NavLink
            to="/installments"
            className={() => `desk-nav-item${installmentsActive ? ' active' : ''}`}
            title="مدیریت اقساط، چک‌ها و بدهی‌ها"
          >
            <span className="desk-nav-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="3" />
                <path d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4" />
              </svg>
            </span>
            {!isCollapsed && <span className="desk-nav-label">تعهدات</span>}
          </NavLink>

          <NavLink
            to="/dong"
            className={() => `desk-nav-item${dongActive ? ' active' : ''}`}
            title="محاسبه دونگ و هزینه‌های گروهی"
          >
            <span className="desk-nav-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="9" cy="8" r="3.5" />
                <path d="M2.5 20c0-3.2 2.9-5.5 6.5-5.5s6.5 2.3 6.5 5.5" />
                <circle cx="17.5" cy="9" r="2.5" />
                <path d="M16 14.5c2.5.4 4.5 2 5 5" />
              </svg>
            </span>
            {!isCollapsed && <span className="desk-nav-label">محاسبه دونگ</span>}
          </NavLink>

          <NavLink
            to="/reports"
            className={() => `desk-nav-item${reportsActive ? ' active' : ''}`}
            title="بودجه‌بندی ماهانه و اهداف پس‌انداز"
          >
            <span className="desk-nav-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20V10M18 20V4M6 20v-4" />
              </svg>
            </span>
            {!isCollapsed && <span className="desk-nav-label">بودجه و اهداف</span>}
          </NavLink>

          <NavLink
            to="/settings"
            className={() => `desk-nav-item${settingsActive ? ' active' : ''}`}
            title="تنظیمات، پشتیبان‌گیری و تم"
          >
            <span className="desk-nav-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
              </svg>
            </span>
            {!isCollapsed && <span className="desk-nav-label">تنظیمات و پشتیبان</span>}
          </NavLink>
        </nav>

        <div className="desk-nav-footer">
          <button
            type="button"
            className="desk-theme-toggle"
            onClick={toggleTheme}
            title={`تغییر به تم ${shortThemeLabel(nextThemeMeta.id)}`}
          >
            <span className="desk-nav-icon" aria-hidden="true">
              <AppIcon name={currentThemeMeta.iconName} size={18} />
            </span>
            {!isCollapsed && (
              <span className="desk-nav-label">
                {`تم: ${shortThemeLabel(currentThemeMeta.id)}`}
              </span>
            )}
          </button>
        </div>
      </aside>

      {/* 2. نوار ناوبری پایین موبایل — ثابت، گرافیکی، قابل درگ با انیمیشن جابه‌جایی هایلایت */}
      <nav
        ref={mobileNavRef}
        className={`tab-bar mobile-tab-bar${dragHoverTab ? ' is-dragging-tabs' : ''}`}
        aria-label="ناوبری اصلی"
        onPointerDown={handleNavPointerDown}
        onPointerMove={handleNavPointerMove}
        onPointerUp={(e) => finishNavDrag(e, false)}
        onPointerCancel={(e) => finishNavDrag(e, true)}
      >
        {pillRect.visible && visualMobileTab ? (
          <span
            className={`tab-sliding-pill tone-${visualMobileTab}`}
            aria-hidden="true"
            style={{
              width: `${Math.round(pillRect.width)}px`,
              transform: `translate3d(${Math.round(pillRect.left)}px, 0, 0)`,
            }}
          />
        ) : null}

        <NavLink
          ref={(el) => { tabRefs.current.home = el }}
          to="/"
          end
          onClick={handleTabClick}
          className={({ isActive }) =>
            `tab tab-home${isActive ? ' active' : ''}${dragHoverTab === 'home' ? ' is-drag-target' : ''}${dragHoverTab && dragHoverTab !== 'home' ? ' is-drag-dim' : ''}`
          }
        >
          <span className="tab-ico-pill" aria-hidden="true">
            <svg width="23" height="23" viewBox="0 0 24 24" fill="none">
              <path d="M4 10.6 12 4l8 6.6V19a2.2 2.2 0 0 1-2.2 2.2H6.2A2.2 2.2 0 0 1 4 19v-8.4Z" fill="#fde68a" />
              <path d="M2.5 11.2 12 3.3l9.5 7.9" stroke="#ea580c" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M9.6 21.2v-5.3a1.4 1.4 0 0 1 1.4-1.4h2a1.4 1.4 0 0 1 1.4 1.4v5.3" fill="#0d9488" />
              <path d="M5 10.6V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8.4" stroke="#f59e0b" strokeWidth="1.3" />
            </svg>
          </span>
          <span className="lbl">خانه</span>
        </NavLink>

        <NavLink
          ref={(el) => { tabRefs.current.accounts = el }}
          to="/accounts"
          onClick={handleTabClick}
          className={() =>
            `tab tab-accounts${accountsActive ? ' active' : ''}${dragHoverTab === 'accounts' ? ' is-drag-target' : ''}${dragHoverTab && dragHoverTab !== 'accounts' ? ' is-drag-dim' : ''}`
          }
        >
          <span className="tab-ico-pill" aria-hidden="true">
            <svg width="23" height="23" viewBox="0 0 24 24" fill="none">
              <rect x="2.5" y="5.2" width="19" height="13.6" rx="3.2" fill="#ccfbf1" stroke="#0d9488" strokeWidth="1.6" />
              <path d="M2.5 9.2h19v2.2h-19V9.2Z" fill="#0d9488" />
              <rect x="5.4" y="13.4" width="4.4" height="2.8" rx="0.8" fill="#f59e0b" />
              <circle cx="16.2" cy="14.8" r="1.6" fill="#2563eb" fillOpacity="0.85" />
              <circle cx="18.1" cy="14.8" r="1.6" fill="#0ea5e9" fillOpacity="0.8" />
            </svg>
          </span>
          <span className="lbl">حساب‌ها</span>
        </NavLink>

        <button
          className="tab tab-center-action"
          type="button"
          onClick={() => setIsActionMenuOpen(true)}
          title="منوی افزودن"
          aria-label="افزودن"
        >
          <span className="center-action-circle" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
              <path d="M12 5v14" />
              <path d="M5 12h14" />
            </svg>
          </span>
        </button>

        <NavLink
          ref={(el) => { tabRefs.current.installments = el }}
          to="/installments"
          onClick={handleTabClick}
          className={() =>
            `tab tab-installments${installmentsActive ? ' active' : ''}${dragHoverTab === 'installments' ? ' is-drag-target' : ''}${dragHoverTab && dragHoverTab !== 'installments' ? ' is-drag-dim' : ''}`
          }
        >
          <span className="tab-ico-pill" aria-hidden="true">
            <svg width="23" height="23" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="4.8" width="18" height="16.2" rx="3.2" fill="#e0f2fe" stroke="#0284c7" strokeWidth="1.6" />
              <path d="M3 8a3.2 3.2 0 0 1 3.2-3.2h11.6A3.2 3.2 0 0 1 21 8v2.2H3V8Z" fill="#ef4444" />
              <path d="M8 3v3.3M16 3v3.3" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
              <path d="m8.8 15.2 2.2 2.2 4.2-4.4" stroke="#059669" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="lbl">تعهدات</span>
        </NavLink>

        <NavLink
          ref={(el) => { tabRefs.current.dong = el }}
          to="/dong"
          onClick={handleTabClick}
          className={() =>
            `tab tab-dong${dongActive ? ' active' : ''}${dragHoverTab === 'dong' ? ' is-drag-target' : ''}${dragHoverTab && dragHoverTab !== 'dong' ? ' is-drag-dim' : ''}`
          }
        >
          <span className="tab-ico-pill" aria-hidden="true">
            <svg width="23" height="23" viewBox="0 0 24 24" fill="none">
              <circle cx="16.8" cy="9.2" r="2.8" fill="#c4b5fd" stroke="#7c3aed" strokeWidth="1.2" />
              <path d="M14.2 19.6c0-2.5 1.8-4.4 4.2-4.4 1.6 0 2.9.9 3.6 2.3.4.8-.1 2.1-1 2.1h-6.8Z" fill="#a78bfa" />
              <circle cx="9.2" cy="8.2" r="3.6" fill="#7c3aed" />
              <path d="M2.6 19.6c0-3.3 2.9-5.6 6.6-5.6s6.6 2.3 6.6 5.6c0 .7-.5 1.2-1.2 1.2H3.8c-.7 0-1.2-.5-1.2-1.2Z" fill="#6366f1" />
            </svg>
          </span>
          <span className="lbl">دونگ</span>
        </NavLink>
      </nav>

      <ActionMenuModal
        isOpen={isActionMenuOpen}
        onClose={() => setIsActionMenuOpen(false)}
        items={actionMenuItems}
      />
    </>
  )
}
