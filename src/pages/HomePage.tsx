import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { Link } from 'react-router-dom'
import { AppPageHeader } from '../components/AppPageHeader'
import { CloudLamp } from '../components/CloudLamp'
import { HomeDashboard } from '../components/HomeDashboard'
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
  const [unreadNotifs, setUnreadNotifs] = useState(() => unreadHistoryCount(loadNotificationCenter()))
  const [hideAmounts, setHideAmounts] = useState<boolean>(() => {
    try {
      const saved = sessionStorage.getItem('hy_session_hide_amounts')
      return saved === null ? true : saved === '1'
    } catch {
      return true
    }
  })

  useEffect(() => {
    try {
      sessionStorage.setItem('hy_session_hide_amounts', hideAmounts ? '1' : '0')
    } catch {
      // ignore sessionStorage restrictions
    }
  }, [hideAmounts])
  const [editMode, setEditMode] = useState(false)
  const [galleryOpen, setGalleryOpen] = useState(false)

  useEffect(() => {
    const sync = () => setUnreadNotifs(unreadHistoryCount(loadNotificationCenter()))
    window.addEventListener(NOTIFICATION_CHANGE_EVENT, sync)
    return () => window.removeEventListener(NOTIFICATION_CHANGE_EVENT, sync)
  }, [])

  const today = todayIso()
  const jalali = isoToJalali(today)
  const weekdayName = PERSIAN_WEEKDAYS[new Date().getDay()]
  const dateStr = jalali
    ? `${weekdayName}، ${toFaDigits(jalali.jd)} ${JALALI_MONTHS[jalali.jm - 1]} ${toFaDigits(jalali.jy)}`
    : weekdayName

  const [isScrolled, setIsScrolled] = useState(false)

  return (
    <div className="app-scroll page-home">
      <div className={`home-sticky-header is-teal-hero${isScrolled ? ' is-scrolled' : ''}`}>
        {/* Unified Hesabyar Page Header (transparent inside teal hero) */}
        <AppPageHeader
          title="حساب‌یار"
          subtitle={dateStr}
          bordered={false}
          className="is-home-hero"
          actions={
            <>
              <CloudLamp />
              <Link
                to="/transactions/pending"
                className="hy-app-icon-btn is-hero-glass"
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
                className="hy-app-icon-btn is-hero-glass"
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

              <button
                type="button"
                className={`hy-app-icon-btn is-hero-glass home-eye-toggle${!hideAmounts ? ' is-active' : ''}`}
                aria-pressed={!hideAmounts}
                aria-label={hideAmounts ? 'نمایش مبالغ' : 'مخفی‌سازی مبالغ'}
                title={hideAmounts ? 'نمایش مبالغ' : 'مخفی‌سازی مبالغ'}
                onClick={() => setHideAmounts((v) => !v)}
              >
                {hideAmounts ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                    <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                    <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                    <line x1="2" x2="22" y1="2" y2="22" />
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </>
          }
        />

        {/* Quick Actions Icon-Only Strip */}
        <div className="home-hero-pills is-icon-only" role="toolbar" aria-label="اقدامات سریع داشبورد">
          <button
            className="home-hero-pill is-income"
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
            className="home-hero-pill is-expense"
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
            className="home-hero-pill is-glass"
            type="button"
            onClick={onTransfer}
            title="انتقال وجه"
            aria-label="انتقال وجه"
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m17 3 4 4-4 4" />
              <path d="M21 7H3" />
              <path d="m7 21-4-4 4-4" />
              <path d="M3 17h18" />
            </svg>
          </button>

          <button
            className="home-hero-pill is-glass"
            type="button"
            onClick={onQuickCards}
            title="کیف کارت‌ها (Alt+C)"
            aria-label="کارت‌ها"
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="5" width="20" height="14" rx="2" />
              <path d="M2 10h20" />
            </svg>
          </button>

          <button
            className="home-hero-pill is-glass"
            type="button"
            onClick={() => onAll('')}
            title="دفتر کل تراکنش‌ها و گزارش‌ها"
            aria-label="گزارش‌ها"
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <path d="M14 2v6h6" />
              <path d="M8 13h8" />
              <path d="M8 17h5" />
            </svg>
          </button>
        </div>
      </div>

      <div
        className="home-scroll-body"
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop
          setIsScrolled(top > 6)
          onScroll(top > 28)
        }}
      >
        <HomeDashboard
          onAll={() => onAll('')}
          hideAmounts={hideAmounts}
          editMode={editMode}
          setEditMode={setEditMode}
          galleryOpen={galleryOpen}
          setGalleryOpen={setGalleryOpen}
        />
      </div>
    </div>
  )
}
