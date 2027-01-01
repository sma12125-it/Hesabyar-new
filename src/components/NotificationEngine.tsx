import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/Store'
import { useExtras } from '../store/Extras'
import {
  NOTIFICATION_CHANGE_EVENT,
  NOTIFICATION_TEST_EVENT,
  buildScheduledReminders,
  categoryLabel,
  collectDueAlerts,
  formatReminderBody,
  loadNotificationCenter,
  saveNotificationCenter,
  showDeviceNotification,
  type NotificationLogEntry,
  type ReminderCategory,
} from '../lib/notificationCenter'
import { formatPersianDateFull } from '../lib/dates'
import { toFaDigits } from '../lib/money'
import { MASKED_AMOUNT, useHideAmounts } from '../lib/hideAmounts'

interface PopupItem {
  logId: string
  ruleKey: string
  category: ReminderCategory
  title: string
  body: string
  amount?: number
  dueDate?: string
  targetUrl?: string
  isTest?: boolean
}

export function NotificationEngine() {
  const { plans, items } = useStore()
  const { debts, formatMoney } = useExtras()
  const [hideAmounts] = useHideAmounts()
  const navigate = useNavigate()
  const [queue, setQueue] = useState<PopupItem[]>([])

  const plansRef = useRef(plans)
  const itemsRef = useRef(items)
  const debtsRef = useRef(debts)
  const formatMoneyRef = useRef(formatMoney)
  const hideAmountsRef = useRef(hideAmounts)
  plansRef.current = plans
  itemsRef.current = items
  debtsRef.current = debts
  formatMoneyRef.current = formatMoney
  hideAmountsRef.current = hideAmounts

  const runCheck = useCallback(() => {
    const state = loadNotificationCenter()
    if (!state.defaults.enabled) return
    const nowMs = Date.now()
    const scheduled = buildScheduledReminders(
      plansRef.current,
      itemsRef.current,
      debtsRef.current,
      state,
      nowMs,
    )
    const due = collectDueAlerts(scheduled, nowMs)
    if (due.length === 0) return

    const nextFired = { ...state.firedKeys }
    const nextSnoozed = { ...state.snoozed }
    const newEntries: NotificationLogEntry[] = []
    const newPopups: PopupItem[] = []

    for (const alert of due) {
      if (nextFired[alert.ruleKey]) continue
      nextFired[alert.ruleKey] = nowMs
      delete nextSnoozed[alert.ruleKey]
      const body = formatReminderBody(alert, (amt) =>
        hideAmountsRef.current ? MASKED_AMOUNT : formatMoneyRef.current(amt),
      )
      const logId = `log_${nowMs}_${Math.random().toString(36).slice(2, 7)}`
      const entry: NotificationLogEntry = {
        id: logId,
        ruleKey: alert.ruleKey,
        category: alert.category,
        title: alert.title,
        body,
        amount: alert.amount,
        dueDate: alert.dueDate,
        fireAt: alert.fireAt,
        shownAt: nowMs,
        read: false,
        targetUrl: alert.targetUrl,
      }
      newEntries.push(entry)

      if (state.defaults.popupEnabled) {
        newPopups.push({
          logId,
          ruleKey: alert.ruleKey,
          category: alert.category,
          title: alert.title,
          body,
          amount: alert.amount,
          dueDate: alert.dueDate,
          targetUrl: alert.targetUrl,
        })
      }

      if (state.defaults.deviceEnabled) {
        void showDeviceNotification(alert.title, body, {
          tag: alert.ruleKey,
          url: alert.targetUrl,
        })
      }
    }

    if (newEntries.length === 0) return

    saveNotificationCenter({
      ...state,
      firedKeys: nextFired,
      snoozed: nextSnoozed,
      history: [...newEntries, ...state.history],
    })

    if (newPopups.length > 0) {
      setQueue((prev) => {
        const existingKeys = new Set(prev.map((p) => p.ruleKey))
        const filtered = newPopups.filter((p) => !existingKeys.has(p.ruleKey))
        return filtered.length > 0 ? [...prev, ...filtered] : prev
      })
    }
  }, [])

  // Poll every 15s + react immediately to focus, visibility, data updates, and settings changes
  useEffect(() => {
    runCheck()
    const timer = window.setInterval(runCheck, 15_000)
    const onFocus = () => runCheck()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') runCheck()
    }
    const onChanged = () => runCheck()

    const onTest = (e: Event) => {
      const detail = (e as CustomEvent<{ title?: string; body?: string }>).detail
      const title = detail?.title || 'اعلان آزمایشی حساب‌یار'
      const body = detail?.body || 'یادآوری‌های اقساط، بدهی و طلب شما آماده نمایش است.'
      const nowMs = Date.now()
      const logId = `test_${nowMs}`
      const state = loadNotificationCenter()
      saveNotificationCenter({
        ...state,
        history: [
          {
            id: logId,
            ruleKey: logId,
            category: 'custom',
            title,
            body,
            fireAt: nowMs,
            shownAt: nowMs,
            read: false,
            targetUrl: '/notifications',
          },
          ...state.history,
        ],
      })
      setQueue((prev) => [
        {
          logId,
          ruleKey: logId,
          category: 'custom',
          title,
          body,
          targetUrl: '/notifications',
          isTest: true,
        },
        ...prev,
      ])
      void showDeviceNotification(title, body, { tag: 'hy-test', url: '/notifications' })
    }

    const onOpenUrlEvent = (e: Event) => {
      const url = (e as CustomEvent<{ url?: string }>).detail?.url
      if (url && typeof url === 'string') {
        navigate(url)
      }
    }

    const onSwMessage = (e: MessageEvent) => {
      if (e.data && e.data.type === 'HY_OPEN_URL' && typeof e.data.url === 'string') {
        navigate(e.data.url)
      }
    }

    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener(NOTIFICATION_CHANGE_EVENT, onChanged)
    window.addEventListener(NOTIFICATION_TEST_EVENT, onTest)
    window.addEventListener('hy-open-url', onOpenUrlEvent)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage)
    }

    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener(NOTIFICATION_CHANGE_EVENT, onChanged)
      window.removeEventListener(NOTIFICATION_TEST_EVENT, onTest)
      window.removeEventListener('hy-open-url', onOpenUrlEvent)
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage)
      }
    }
  }, [navigate, runCheck])

  // Also re-check shortly after plans/items/debts mutate
  useEffect(() => {
    const id = window.setTimeout(runCheck, 400)
    return () => window.clearTimeout(id)
  }, [plans, items, debts, runCheck])

  const current = queue[0] ?? null

  const markReadAndPop = (logId: string) => {
    const state = loadNotificationCenter()
    saveNotificationCenter({
      ...state,
      history: state.history.map((h) => (h.id === logId ? { ...h, read: true } : h)),
    })
    setQueue((prev) => prev.slice(1))
  }

  const snoozeCurrent = (minutes: number) => {
    if (!current) return
    const state = loadNotificationCenter()
    const nextFired = { ...state.firedKeys }
    delete nextFired[current.ruleKey]
    saveNotificationCenter({
      ...state,
      firedKeys: nextFired,
      snoozed: {
        ...state.snoozed,
        [current.ruleKey]: Date.now() + minutes * 60_000,
      },
      history: state.history.map((h) => (h.id === current.logId ? { ...h, read: true } : h)),
    })
    setQueue((prev) => prev.slice(1))
    window.dispatchEvent(
      new CustomEvent('hy-notice', {
        detail: { message: `یادآوری ${toFaDigits(minutes)} دقیقه دیگر دوباره نمایش داده می‌شود.` },
      }),
    )
  }

  const openTarget = () => {
    if (!current) return
    const url = current.targetUrl || '/notifications'
    markReadAndPop(current.logId)
    navigate(url)
  }

  if (!current || typeof document === 'undefined') return null

  return createPortal(
    <div className="hy-notif-popup-backdrop" role="dialog" aria-modal="true" aria-label="یادآوری حساب‌یار">
      <div className={`hy-notif-popup-card cat-${current.category}`}>
        <div className="hy-notif-popup-top">
          <div className="hy-notif-popup-meta">
            <span className={`hy-notif-cat-dot cat-${current.category}`} aria-hidden="true" />
            <span className="hy-notif-popup-label">
              {current.isTest ? 'اعلان آزمایشی' : `یادآوری ${categoryLabel(current.category)}`}
            </span>
            {queue.length > 1 ? (
              <span className="hy-notif-popup-count">۱ از {toFaDigits(queue.length)}</span>
            ) : null}
          </div>
          <button
            type="button"
            className="hy-notif-popup-close"
            onClick={() => markReadAndPop(current.logId)}
            aria-label="بستن اعلان"
          >
            ✕
          </button>
        </div>

        <h3 className="hy-notif-popup-title">{current.title}</h3>
        <p className="hy-notif-popup-body">
          {hideAmounts && typeof current.amount === 'number' && current.amount > 0
            ? current.body.replace(formatMoney(current.amount), MASKED_AMOUNT)
            : current.body}
        </p>

        {typeof current.amount === 'number' && current.amount > 0 ? (
          <div className="hy-notif-popup-facts">
            <div>
              <span>مبلغ</span>
              <strong>{hideAmounts ? MASKED_AMOUNT : formatMoney(current.amount)}</strong>
            </div>
            {current.dueDate ? (
              <div>
                <span>سررسید</span>
                <strong>{formatPersianDateFull(current.dueDate)}</strong>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="hy-notif-popup-actions">
          <button type="button" className="cta-confirm hy-notif-btn-primary" onClick={openTarget}>
            مشاهده
          </button>
          <button type="button" className="hy-notif-btn-ghost" onClick={() => markReadAndPop(current.logId)}>
            تأیید و بستن
          </button>
        </div>

        {!current.isTest ? (
          <div className="hy-notif-snooze-row">
            <span>یادآوری مجدد:</span>
            <button type="button" onClick={() => snoozeCurrent(15)}>۱۵ دقیقه بعد</button>
            <button type="button" onClick={() => snoozeCurrent(60)}>۱ ساعت بعد</button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  )
}
