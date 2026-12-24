import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { Link } from 'react-router-dom'
import { CloudLamp } from '../components/CloudLamp'
import { HomeDashboard } from '../components/HomeDashboard'
import { SettingsButton } from '../components/SettingsButton'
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

  return (
    <div className="app-scroll page-home" onScroll={(e) => onScroll(e.currentTarget.scrollTop > 28)}>
      <div className="home-head">
        <div className="home-top-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <SettingsButton />
            <div className="home-title">
              <h1 className="top-title">حساب‌یار</h1>
              <p>{dateStr}</p>
            </div>
          </div>
          <div className="home-head-icons" style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <CloudLamp />
            <Link
              to="/transactions/pending"
              className="icon-btn"
              title="تراکنش‌های در انتظار تأیید پیامک بانکی"
              aria-label="تراکنش‌های در انتظار تأیید"
              style={{
                position: 'relative',
                width: 40,
                height: 40,
                borderRadius: '50%',
                background: 'var(--hy-input-bg, rgba(255, 255, 255, 0.08))',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                textDecoration: 'none',
                color: 'var(--hy-text)',
              }}
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2" y="4" width="20" height="16" rx="2" />
                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
              </svg>
              {pending.length > 0 ? (
                <span
                  style={{
                    position: 'absolute',
                    top: -2,
                    right: -2,
                    minWidth: 18,
                    height: 18,
                    padding: '0 4px',
                    borderRadius: 99,
                    background: 'var(--hy-expense)',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 800,
                    display: 'grid',
                    placeItems: 'center',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {toFaDigits(pending.length)}
                </span>
              ) : null}
            </Link>
            <Link
              to="/notifications"
              className="icon-btn"
              title="مرکز اعلان‌ها و یادآوری سررسید"
              aria-label={unreadNotifs > 0 ? `مرکز اعلان‌ها (${toFaDigits(unreadNotifs)} خوانده‌نشده)` : 'مرکز اعلان‌ها'}
              style={{
                position: 'relative',
                width: 40,
                height: 40,
                borderRadius: '50%',
                background: 'var(--hy-input-bg, rgba(255, 255, 255, 0.08))',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                textDecoration: 'none',
                color: 'var(--hy-text)',
              }}
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              {unreadNotifs > 0 ? (
                <span
                  style={{
                    position: 'absolute',
                    top: -2,
                    right: -2,
                    minWidth: 18,
                    height: 18,
                    padding: '0 4px',
                    borderRadius: 99,
                    background: 'var(--hy-expense)',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 800,
                    display: 'grid',
                    placeItems: 'center',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {toFaDigits(unreadNotifs > 99 ? 99 : unreadNotifs)}
                </span>
              ) : null}
            </Link>
          </div>
        </div>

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
      <HomeDashboard onAll={() => onAll('')} />
    </div>
  )
}
