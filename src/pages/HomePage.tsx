import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { Link } from 'react-router-dom'
import { AppPageHeader } from '../components/AppPageHeader'
import { CloudLamp } from '../components/CloudLamp'
import { HomeDashboard } from '../components/HomeDashboard'
import { useExtras } from '../store/Extras'
import { useSmsDrafts } from '../lib/sms/useSmsDrafts'
import { isoToJalali, JALALI_MONTHS } from '../lib/jalaali'
import { todayIso } from '../lib/iso'
import { toFaDigits } from '../lib/money'
import { NOTIFICATION_CHANGE_EVENT, loadNotificationCenter, unreadHistoryCount } from '../lib/notificationCenter'

interface HomePageProps {
  onScroll: (compact: boolean) => void
  setToast: Dispatch<SetStateAction<string | null>>
  onQuickEntry: (kind: 'expense' | 'income') => void
  onTransfer: () => void
  onQuickCards: () => void
  onAll: (initialSearch?: string) => void
  onSettings: () => void
}

const PERSIAN_WEEKDAYS = ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنج‌شنبه', 'جمعه', 'شنبه']

export function HomePage({ onScroll, onQuickEntry, onTransfer, onQuickCards, onAll }: HomePageProps) {
  const { pending } = useSmsDrafts()
  const { currencyUnit, setCurrencyUnit } = useExtras()
  const [unreadNotifs, setUnreadNotifs] = useState(() => unreadHistoryCount(loadNotificationCenter()))
  const [controlsOpen, setControlsOpen] = useState(false)
  const [hideAmounts, setHideAmounts] = useState(true)
  const [editMode, setEditMode] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)

  useEffect(() => {
    const sync = () => setUnreadNotifs(unreadHistoryCount(loadNotificationCenter()))
    window.addEventListener(NOTIFICATION_CHANGE_EVENT, sync)
    return () => window.removeEventListener(NOTIFICATION_CHANGE_EVENT, sync)
  }, [])

  useEffect(() => {
    if (!controlsOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setControlsOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [controlsOpen])

  const today = todayIso()
  const jalali = isoToJalali(today)
  const weekdayName = PERSIAN_WEEKDAYS[new Date().getDay()]
  const dateStr = jalali
    ? `${weekdayName}، ${toFaDigits(jalali.jd)} ${JALALI_MONTHS[jalali.jm - 1]} ${toFaDigits(jalali.jy)}`
    : weekdayName

  return (
    <div className="app-scroll page-home" onScroll={(e) => onScroll(e.currentTarget.scrollTop > 28)}>
      {/* Unified Hesabyar Page Header */}
      <AppPageHeader
        title="حساب‌یار"
        subtitle={dateStr}
        actions={
          <>
            <CloudLamp />
            <Link
              to="/transactions/pending"
              className="hy-app-icon-btn"
              title="تراکنش‌های در انتظار تأیید پیامک بانکی"
              aria-label="تراکنش‌های در انتظار تأیید"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2" y="4" width="20" height="16" rx="2" />
                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
              </svg>
              {pending.length > 0 ? (
                <span className="hy-app-icon-badge">{toFaDigits(pending.length)}</span>
              ) : null}
            </Link>

            <Link
              to="/notifications"
              className="hy-app-icon-btn"
              title="مرکز اعلان‌ها و یادآوری سررسید"
              aria-label={unreadNotifs > 0 ? `مرکز اعلان‌ها (${toFaDigits(unreadNotifs)} خوانده‌نشده)` : 'مرکز اعلان‌ها'}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              {unreadNotifs > 0 ? (
                <span className="hy-app-icon-badge">{toFaDigits(unreadNotifs > 99 ? 99 : unreadNotifs)}</span>
              ) : null}
            </Link>

            {/* Collapsible Controls Popover (Eye / Toman-Rial / Edit Widgets) */}
            <div className="home-controls-anchor">
              <button
                type="button"
                className={`hy-app-icon-btn${controlsOpen || editMode ? ' is-active' : ''}`}
                aria-haspopup="menu"
                aria-expanded={controlsOpen}
                aria-label="تنظیمات نمایش خانه"
                title="تنظیمات نمایش خانه"
                onClick={() => setControlsOpen((v) => !v)}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <line x1="4" x2="20" y1="6" y2="6" />
                  <circle cx="9" cy="6" r="2" fill="currentColor" stroke="none" />
                  <line x1="4" x2="20" y1="12" y2="12" />
                  <circle cx="15" cy="12" r="2" fill="currentColor" stroke="none" />
                  <line x1="4" x2="20" y1="18" y2="18" />
                  <circle cx="10" cy="18" r="2" fill="currentColor" stroke="none" />
                </svg>
                {editMode ? <span className="hy-app-icon-dot" aria-hidden="true" /> : null}
              </button>

              {controlsOpen ? (
                <>
                  <div className="home-controls-scrim" onClick={() => setControlsOpen(false)} aria-hidden="true" />
                  <div className="home-controls-popover" role="menu" aria-label="گزینه‌های نمایش داشبورد">
                    <div className="home-controls-head">نمایش و شخصی‌سازی</div>

                    <button
                      type="button"
                      role="menuitem"
                      className={`home-controls-item${!hideAmounts ? ' is-active' : ''}`}
                      onClick={() => setHideAmounts((v) => !v)}
                    >
                      <span className="home-controls-item-label">
                        {hideAmounts ? (
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                            <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                            <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                            <line x1="2" x2="22" y1="2" y2="22" />
                          </svg>
                        ) : (
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        )}
                        <span>مبالغ</span>
                      </span>
                      <span className="home-controls-item-state">{hideAmounts ? 'مخفی' : 'نمایان'}</span>
                    </button>

                    <div className="home-controls-unit-row">
                      <span className="home-controls-item-label">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M9.5 9.5a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 3.5" />
                          <line x1="12" x2="12" y1="16" y2="16.5" />
                        </svg>
                        <span>واحد پول</span>
                      </span>
                      <div className="home-unit-seg" role="group" aria-label="واحد پول">
                        <button
                          type="button"
                          className={currencyUnit === 'IRT' ? 'active' : undefined}
                          onClick={() => void setCurrencyUnit('IRT')}
                        >
                          تومان
                        </button>
                        <button
                          type="button"
                          className={currencyUnit === 'IRR' ? 'active' : undefined}
                          onClick={() => void setCurrencyUnit('IRR')}
                        >
                          ریال
                        </button>
                      </div>
                    </div>

                    <div className="home-controls-divider" />

                    <button
                      type="button"
                      role="menuitem"
                      className={`home-controls-item${editMode ? ' is-active' : ''}`}
                      onClick={() => {
                        setControlsOpen(false)
                        setEditMode((v) => {
                          if (v) setGalleryOpen(false)
                          return !v
                        })
                      }}
                    >
                      <span className="home-controls-item-label">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                        <span>{editMode ? 'اتمام ویرایش ویجت‌ها' : 'چیدمان و ویجت‌ها'}</span>
                      </span>
                      <span className="home-controls-item-state">{editMode ? 'فعال' : 'تنظیم'}</span>
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </>
        }
      />

      {/* Quick Actions Strip */}
      <div className="home-quick-actions-row">
        <div className="home-head-actions" role="toolbar" aria-label="اقدامات سریع داشبورد">
          <button
            className="home-action-icon income"
            type="button"
            onClick={() => onQuickEntry('income')}
            title="ثبت درآمد"
            aria-label="ثبت درآمد"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 5v14" />
              <path d="M5 12h14" />
            </svg>
          </button>
          <button
            className="home-action-icon expense"
            type="button"
            onClick={() => onQuickEntry('expense')}
            title="ثبت هزینه"
            aria-label="ثبت هزینه"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h14" />
            </svg>
          </button>
          <button
            className="home-action-icon ghost"
            type="button"
            onClick={onTransfer}
            title="انتقال وجه"
            aria-label="انتقال وجه"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m17 3 4 4-4 4" />
              <path d="M21 7H3" />
              <path d="m7 21-4-4 4-4" />
              <path d="M3 17h18" />
            </svg>
          </button>
          <button
            className="home-action-icon ghost"
            type="button"
            onClick={onQuickCards}
            title="کیف کارت‌ها (Alt+C)"
            aria-label="کارت‌ها"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="5" width="20" height="14" rx="2" />
              <path d="M2 10h20" />
            </svg>
          </button>
          <button
            className="home-action-icon ghost"
            type="button"
            onClick={() => onAll('')}
            title="دفتر کل تراکنش‌ها"
            aria-label="دفتر کل"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <path d="M14 2v6h6" />
              <path d="M8 13h8" />
              <path d="M8 17h5" />
            </svg>
          </button>
        </div>
      </div>

      <HomeDashboard
        onAll={() => onAll('')}
        hideAmounts={hideAmounts}
        editMode={editMode}
        setEditMode={setEditMode}
        galleryOpen={galleryOpen}
        setGalleryOpen={setGalleryOpen}
      />
    </div>
  )
}
