import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/Store'
import { useExtras } from '../store/Extras'
import { requestNotificationPermission } from '../lib/permissions'
import { formatPersianDateFull, formatRelativeFa } from '../lib/dates'
import { todayIso } from '../lib/iso'
import { toFaDigits } from '../lib/money'
import {
  NOTIFICATION_CHANGE_EVENT,
  buildScheduledReminders,
  categoryLabel,
  clampLeadDays,
  formatTriggerScheduleText,
  loadNotificationCenter,
  normalizeTimeHHmm,
  saveNotificationCenter,
  triggerTestNotification,
  unreadHistoryCount,
  type NotificationCenterState,
  type NotificationRule,
  type ReminderCategory,
  type ScheduledReminder,
} from '../lib/notificationCenter'
import { ReminderRuleSheet, type ReminderRuleEditorTarget } from '../components/ReminderRuleSheet'

type CenterTab = 'inbox' | 'schedule' | 'settings'
type CategoryFilter = 'all' | ReminderCategory

const LEAD_PRESETS = [0, 1, 2, 3, 5, 7]

export function NotificationsPage({ onScroll }: { onScroll: (compact: boolean) => void }) {
  const navigate = useNavigate()
  const { plans, items } = useStore()
  const { debts, formatMoney } = useExtras()

  const [tab, setTab] = useState<CenterTab>('inbox')
  const [filter, setFilter] = useState<CategoryFilter>('all')
  const [state, setState] = useState<NotificationCenterState>(() => loadNotificationCenter())
  const [permission, setPermission] = useState<string>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
    return Notification.permission
  })
  const [editor, setEditor] = useState<ReminderRuleEditorTarget | null>(null)
  const [notice, setNotice] = useState<string>('')

  useEffect(() => {
    const sync = () => setState(loadNotificationCenter())
    window.addEventListener(NOTIFICATION_CHANGE_EVENT, sync)
    return () => window.removeEventListener(NOTIFICATION_CHANGE_EVENT, sync)
  }, [])

  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice(''), 3200)
    return () => window.clearTimeout(t)
  }, [notice])

  const commit = (next: NotificationCenterState) => {
    setState(next)
    saveNotificationCenter(next)
  }

  const scheduled = useMemo(
    () => buildScheduledReminders(plans, items, debts, state),
    [plans, items, debts, state],
  )

  const filteredSchedule = useMemo(
    () => (filter === 'all' ? scheduled : scheduled.filter((r) => r.category === filter)),
    [scheduled, filter],
  )

  const unread = unreadHistoryCount(state)
  const dueNowCount = useMemo(
    () => scheduled.filter((r) => r.status === 'due-now').length,
    [scheduled],
  )

  const updateDefaults = (patch: Partial<NotificationCenterState['defaults']>) => {
    commit({
      ...state,
      defaults: { ...state.defaults, ...patch },
    })
  }

  const handleRequestPermission = async () => {
    const res = await requestNotificationPermission()
    setPermission(res.state)
    if (res.granted) {
      updateDefaults({ deviceEnabled: true })
      setNotice('مجوز اعلان گوشی فعال شد.')
    } else if (res.state === 'denied') {
      setNotice('دسترسی اعلان توسط مرورگر مسدود شده است؛ از تنظیمات مرورگر اجازه دهید.')
    } else if (res.error) {
      setNotice(res.error)
    }
  }

  const handleSendTest = () => {
    triggerTestNotification()
    setNotice('اعلان آزمایشی ارسال شد.')
  }

  const handleMarkAllRead = () => {
    if (state.history.length === 0) return
    commit({
      ...state,
      history: state.history.map((h) => ({ ...h, read: true })),
    })
  }

  const handleClearHistory = () => {
    commit({ ...state, history: [] })
    setNotice('تاریخچه اعلان‌ها پاک شد.')
  }

  const handleToggleHistoryRead = (id: string) => {
    commit({
      ...state,
      history: state.history.map((h) => (h.id === id ? { ...h, read: !h.read } : h)),
    })
  }

  const handleDeleteHistoryItem = (id: string) => {
    commit({
      ...state,
      history: state.history.filter((h) => h.id !== id),
    })
  }

  const openCreateCustom = () => {
    setEditor({
      mode: 'create-custom',
      id: `custom:${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      category: 'custom',
      title: '',
      initialRule: {
        enabled: true,
        scheduleMode: 'exact-date',
        leadDays: 0,
        customDate: todayIso(),
        time: state.defaults.time,
        title: '',
        note: '',
        amount: 0,
      },
    })
  }

  const openEditSchedule = (row: ScheduledReminder) => {
    const isCustom = row.id.startsWith('custom:')
    if (isCustom) {
      const existing = state.customReminders.find((c) => c.id === row.id)
      setEditor({
        mode: 'edit-custom',
        id: row.id,
        category: row.category,
        title: row.title,
        dueDate: row.dueDate,
        initialRule: {
          enabled: existing?.enabled ?? row.enabled,
          scheduleMode: 'exact-date',
          leadDays: 0,
          customDate: existing?.customDate || row.triggerIso,
          time: existing?.time || row.time,
          title: existing?.title || row.title,
          note: existing?.note || row.note || '',
          amount: existing?.amount || row.amount || 0,
        },
      })
      return
    }

    const existingOverride = state.overrides[row.id]
    setEditor({
      mode: 'edit-override',
      id: row.id,
      category: row.category,
      title: row.title,
      dueDate: row.dueDate,
      hasExistingOverride: Boolean(existingOverride),
      initialRule: {
        enabled: existingOverride?.enabled ?? row.enabled,
        scheduleMode: existingOverride?.mode ?? row.mode,
        leadDays: existingOverride?.leadDays ?? row.leadDays,
        customDate: existingOverride?.customDate || row.dueDate || todayIso(),
        time: existingOverride?.time || row.time,
        title: row.title,
        note: existingOverride?.note || row.note || '',
        amount: row.amount || 0,
      },
    })
  }

  const handleSaveRule = (rule: NotificationRule) => {
    if (!editor) return
    if (editor.mode === 'create-custom') {
      commit({
        ...state,
        customReminders: [rule, ...state.customReminders],
      })
      setNotice('یادآوری جدید ثبت شد.')
    } else if (editor.mode === 'edit-custom') {
      commit({
        ...state,
        customReminders: state.customReminders.map((c) => (c.id === rule.id ? rule : c)),
      })
      setNotice('یادآوری به‌روزرسانی شد.')
    } else {
      commit({
        ...state,
        overrides: {
          ...state.overrides,
          [rule.id]: rule,
        },
      })
      setNotice('زمان یادآوری اختصاصی ذخیره شد.')
    }
    setEditor(null)
  }

  const handleResetOverride = () => {
    if (!editor || editor.mode !== 'edit-override') return
    const nextOverrides = { ...state.overrides }
    delete nextOverrides[editor.id]
    commit({ ...state, overrides: nextOverrides })
    setEditor(null)
    setNotice('قانون یادآوری به حالت پیش‌فرض برگشت.')
  }

  const handleDeleteCustom = () => {
    if (!editor || editor.mode !== 'edit-custom') return
    commit({
      ...state,
      customReminders: state.customReminders.filter((c) => c.id !== editor.id),
    })
    setEditor(null)
    setNotice('یادآوری حذف شد.')
  }

  const handleToggleItem = (row: ScheduledReminder) => {
    if (row.id.startsWith('custom:')) {
      commit({
        ...state,
        customReminders: state.customReminders.map((c) =>
          c.id === row.id ? { ...c, enabled: !c.enabled, updatedAt: Date.now() } : c,
        ),
      })
      return
    }
    const existing = state.overrides[row.id]
    const nextRule: NotificationRule = existing
      ? { ...existing, enabled: !existing.enabled, updatedAt: Date.now() }
      : {
          id: row.id,
          category: row.category,
          enabled: !row.enabled,
          mode: row.mode,
          leadDays: row.leadDays,
          customDate: row.customDate,
          time: row.time,
          updatedAt: Date.now(),
        }
    commit({
      ...state,
      overrides: {
        ...state.overrides,
        [row.id]: nextRule,
      },
    })
  }

  const statusText = (s: ScheduledReminder['status']) => {
    switch (s) {
      case 'due-now':
        return 'آماده نمایش'
      case 'snoozed':
        return 'به تعویق افتاده'
      case 'scheduled':
        return 'زمان‌بندی شده'
      case 'fired':
        return 'ارسال شده'
      case 'disabled':
        return 'خاموش'
    }
  }

  const permBadgeText =
    permission === 'granted'
      ? 'مجوز فعال است'
      : permission === 'denied'
        ? 'مسدود شده'
        : permission === 'unsupported'
          ? 'پشتیبانی نمی‌شود'
          : 'نیازمند اجازه'

  return (
    <div className="app-scroll page-notifications" onScroll={(e) => onScroll(e.currentTarget.scrollTop > 28)}>
      <div className="hy-notif-header">
        <button
          type="button"
          className="hy-notif-back"
          onClick={() => navigate(-1)}
          aria-label="بازگشت"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
        <div className="hy-notif-head-title">
          <h1>مرکز اعلان‌ها و یادآوری</h1>
          <p>
            {unread > 0
              ? `${toFaDigits(unread)} اعلان خوانده‌نشده`
              : `${toFaDigits(scheduled.filter((r) => r.enabled && r.status !== 'fired').length)} یادآوری فعال`}
          </p>
        </div>
        <button
          type="button"
          className="home-toolbar-icon"
          onClick={openCreateCustom}
          title="یادآوری جدید"
          aria-label="یادآوری جدید"
        >
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" aria-hidden="true">
            <path d="M12 5v14" />
            <path d="M5 12h14" />
          </svg>
        </button>
      </div>

      {notice ? <div className="hy-notif-inline-notice">{notice}</div> : null}

      <div className="hy-notif-tabs" role="tablist" aria-label="بخش‌های مرکز اعلان‌ها">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'inbox'}
          className={tab === 'inbox' ? 'active' : undefined}
          onClick={() => setTab('inbox')}
        >
          اعلان‌ها
          {unread > 0 ? <span className="hy-tab-count">{toFaDigits(unread)}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'schedule'}
          className={tab === 'schedule' ? 'active' : undefined}
          onClick={() => setTab('schedule')}
        >
          برنامه یادآوری
          {dueNowCount > 0 ? <span className="hy-tab-count">{toFaDigits(dueNowCount)}</span> : null}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'settings'}
          className={tab === 'settings' ? 'active' : undefined}
          onClick={() => setTab('settings')}
        >
          تنظیمات
        </button>
      </div>

      {/* TAB 1: INBOX / HISTORY */}
      {tab === 'inbox' ? (
        <div className="hy-notif-section">
          {state.history.length > 0 ? (
            <div className="hy-notif-toolbar-inline">
              <button type="button" className="cat-mini" onClick={handleMarkAllRead}>
                خوانده شدن همه
              </button>
              <button type="button" className="cat-mini" onClick={handleSendTest}>
                اعلان آزمایشی
              </button>
              <button type="button" className="cat-mini danger" onClick={handleClearHistory}>
                پاک کردن
              </button>
            </div>
          ) : null}

          {state.history.length === 0 ? (
            <section className="home-card lg hy-notif-empty">
              <div className="hy-notif-empty-ico" aria-hidden="true">🔔</div>
              <h2>هنوز اعلانی دریافت نشده</h2>
              <p>یادآوری اقساط، بدهی و طلب در زمان تعیین‌شده اینجا ثبت می‌شود و روی صفحه و نوتیفیکیشن بار گوشی نمایش داده می‌شود.</p>
              <div className="hy-notif-empty-actions">
                <button type="button" className="cta-confirm" onClick={() => setTab('schedule')}>
                  مدیریت یادآوری‌ها
                </button>
                <button type="button" className="hy-notif-btn-ghost" onClick={handleSendTest}>
                  ارسال اعلان آزمایشی
                </button>
              </div>
            </section>
          ) : (
            <div className="hy-notif-list">
              {state.history.map((entry) => (
                <article
                  key={entry.id}
                  className={`home-card hy-notif-item${entry.read ? ' read' : ' unread'} cat-${entry.category}`}
                >
                  <div className="hy-notif-item-head">
                    <div className="hy-notif-item-meta">
                      <span className={`hy-notif-cat-dot cat-${entry.category}`} aria-hidden="true" />
                      <span className="hy-notif-cat-name">{categoryLabel(entry.category)}</span>
                      <span className="hy-notif-time">{formatRelativeFa(entry.shownAt)}</span>
                    </div>
                    {!entry.read ? <span className="hy-notif-unread-dot" aria-label="خوانده نشده" /> : null}
                  </div>
                  <h3>{entry.title}</h3>
                  <p>{entry.body}</p>
                  <div className="hy-notif-item-actions">
                    {entry.targetUrl && entry.targetUrl !== '/notifications' ? (
                      <button
                        type="button"
                        className="cat-mini accent"
                        onClick={() => {
                          if (!entry.read) handleToggleHistoryRead(entry.id)
                          navigate(entry.targetUrl!)
                        }}
                      >
                        مشاهده
                      </button>
                    ) : null}
                    <button type="button" className="cat-mini" onClick={() => handleToggleHistoryRead(entry.id)}>
                      {entry.read ? 'علامت خوانده‌نشده' : 'خواندم'}
                    </button>
                    <button type="button" className="cat-mini danger" onClick={() => handleDeleteHistoryItem(entry.id)}>
                      حذف
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 2: SCHEDULED REMINDERS */}
      {tab === 'schedule' ? (
        <div className="hy-notif-section">
          <div className="hy-notif-filter-row">
            <div className="hy-rem-chips">
              {([
                ['all', 'همه'],
                ['installment', 'اقساط'],
                ['borrowed', 'بدهی'],
                ['lent', 'طلب'],
                ['custom', 'سفارشی'],
              ] as [CategoryFilter, string][]).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={filter === key ? 'active' : undefined}
                  onClick={() => setFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button type="button" className="cta-confirm hy-notif-add-btn" onClick={openCreateCustom}>
              + یادآوری جدید
            </button>
          </div>

          {filteredSchedule.length === 0 ? (
            <section className="home-card lg hy-notif-empty">
              <div className="hy-notif-empty-ico" aria-hidden="true">📅</div>
              <h2>یادآوری فعالی در این دسته نیست</h2>
              <p>اقساط و بدهی/طلب‌های دارای سررسید خودکار در اینجا نمایش داده می‌شوند. همچنین می‌توانید یادآوری با تاریخ و ساعت دلخواه اضافه کنید.</p>
              <button type="button" className="cta-confirm" onClick={openCreateCustom}>
                + افزودن یادآوری جدید
              </button>
            </section>
          ) : (
            <div className="hy-notif-list">
              {filteredSchedule.map((row) => (
                <article
                  key={row.id}
                  className={`home-card hy-sched-card status-${row.status} cat-${row.category}`}
                >
                  <div className="hy-sched-head">
                    <div className="hy-notif-item-meta">
                      <span className={`hy-notif-cat-dot cat-${row.category}`} aria-hidden="true" />
                      <span className="hy-notif-cat-name">{categoryLabel(row.category)}</span>
                      {row.hasOverride && !row.id.startsWith('custom:') ? (
                        <span className="hy-sched-flag">تنظیم اختصاصی</span>
                      ) : null}
                    </div>
                    <label className="hy-switch" aria-label={`تغییر وضعیت یادآوری ${row.title}`}>
                      <input
                        type="checkbox"
                        checked={row.id.startsWith('custom:') ? row.enabled : (state.overrides[row.id]?.enabled ?? row.enabled)}
                        onChange={() => handleToggleItem(row)}
                      />
                      <span className="hy-switch-track" />
                    </label>
                  </div>

                  <div className="hy-sched-body">
                    <h3>{row.title}</h3>
                    <div className="hy-sched-meta">
                      {typeof row.amount === 'number' && row.amount > 0 ? (
                        <strong>{formatMoney(row.amount)}</strong>
                      ) : null}
                      {row.dueDate && row.category !== 'custom' ? (
                        <span>سررسید: {formatPersianDateFull(row.dueDate)}</span>
                      ) : null}
                    </div>
                    <div className="hy-sched-trigger">
                      <span>زمان اعلان: {formatTriggerScheduleText(row)}</span>
                      <span className={`hy-sched-status status-${row.status}`}>{statusText(row.status)}</span>
                    </div>
                  </div>

                  <div className="hy-notif-item-actions">
                    <button type="button" className="cat-mini accent" onClick={() => openEditSchedule(row)}>
                      تنظیم زمان و ساعت
                    </button>
                    {row.targetUrl && row.targetUrl !== '/notifications' ? (
                      <button type="button" className="cat-mini" onClick={() => navigate(row.targetUrl)}>
                        رفتن به مورد
                      </button>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 3: SETTINGS */}
      {tab === 'settings' ? (
        <div className="hy-notif-section">
          <section className="home-card lg hy-notif-perm-card">
            <div className="hy-notif-perm-head">
              <div>
                <h2>نوتیفیکیشن بار گوشی</h2>
                <p>وضعیت فعلی: <strong>{permBadgeText}</strong></p>
              </div>
              <span className={`hy-perm-dot perm-${permission}`} aria-hidden="true" />
            </div>
            <div className="hy-notif-empty-actions">
              {permission !== 'granted' && permission !== 'unsupported' ? (
                <button type="button" className="cta-confirm" onClick={() => void handleRequestPermission()}>
                  فعال‌سازی اعلان گوشی
                </button>
              ) : null}
              <button type="button" className="hy-notif-btn-ghost" onClick={handleSendTest}>
                ارسال اعلان آزمایشی
              </button>
            </div>
          </section>

          <section className="home-card lg hy-notif-settings-card">
            <h2>روش‌های نمایش</h2>
            <label className="hy-set-row">
              <div>
                <strong>فعال بودن سیستم یادآوری</strong>
                <span>بررسی خودکار سررسید اقساط، بدهی و طلب</span>
              </div>
              <input
                type="checkbox"
                checked={state.defaults.enabled}
                onChange={(e) => updateDefaults({ enabled: e.target.checked })}
              />
            </label>
            <label className="hy-set-row">
              <div>
                <strong>پاپ‌آپ داخل برنامه</strong>
                <span>نمایش پنجره یادآوری همراه امکان به تعویق انداختن</span>
              </div>
              <input
                type="checkbox"
                checked={state.defaults.popupEnabled}
                onChange={(e) => updateDefaults({ popupEnabled: e.target.checked })}
              />
            </label>
            <label className="hy-set-row">
              <div>
                <strong>نمایش در نوتیفیکیشن بار گوشی</strong>
                <span>ارسال اعلان سیستمی مرورگر / اپلیکیشن</span>
              </div>
              <input
                type="checkbox"
                checked={state.defaults.deviceEnabled}
                onChange={(e) => updateDefaults({ deviceEnabled: e.target.checked })}
              />
            </label>
          </section>

          <section className="home-card lg hy-notif-settings-card">
            <h2>منابع یادآوری خودکار</h2>
            <label className="hy-set-row">
              <div>
                <strong>اقساط برنامه‌ریزی‌شده</strong>
                <span>اقساط فعال در بخش اقساط و وام‌ها</span>
              </div>
              <input
                type="checkbox"
                checked={state.defaults.installmentEnabled}
                onChange={(e) => updateDefaults({ installmentEnabled: e.target.checked })}
              />
            </label>
            <label className="hy-set-row">
              <div>
                <strong>بدهی‌های من</strong>
                <span>بدهی‌های یکجا و اقساطی پرداخت‌نشده</span>
              </div>
              <input
                type="checkbox"
                checked={state.defaults.borrowedEnabled}
                onChange={(e) => updateDefaults({ borrowedEnabled: e.target.checked })}
              />
            </label>
            <label className="hy-set-row">
              <div>
                <strong>طلب‌های من</strong>
                <span>طلب‌های یکجا و اقساطی دریافت‌نشده</span>
              </div>
              <input
                type="checkbox"
                checked={state.defaults.lentEnabled}
                onChange={(e) => updateDefaults({ lentEnabled: e.target.checked })}
              />
            </label>
          </section>

          <section className="home-card lg hy-notif-settings-card">
            <h2>زمان‌بندی پیش‌فرض</h2>
            <div className="hy-rem-field">
              <span>چند روز قبل از سررسید اعلان نمایش داده شود؟</span>
              <div className="hy-rem-chips">
                {LEAD_PRESETS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={state.defaults.leadDays === d ? 'active' : undefined}
                    onClick={() => updateDefaults({ leadDays: d })}
                  >
                    {d === 0 ? 'روز سررسید' : `${toFaDigits(d)} روز قبل`}
                  </button>
                ))}
              </div>
              <div className="hy-rem-inline-num">
                <span>عدد دلخواه (۰ تا ۶۰ روز):</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={state.defaults.leadDays}
                  onChange={(e) => updateDefaults({ leadDays: clampLeadDays(e.target.value, 2) })}
                />
              </div>
            </div>

            <label className="hy-rem-field">
              <span>ساعت پیش‌فرض نمایش اعلان</span>
              <input
                type="time"
                className="hy-rem-time-input"
                value={state.defaults.time}
                onChange={(e) => updateDefaults({ time: normalizeTimeHHmm(e.target.value, '09:00') })}
              />
            </label>

            <p className="hy-notif-hint">
              یادآوری‌ها بر اساس ساعت محلی دستگاه در زمان باز بودن برنامه یا پس‌زمینه مرورگر دقیقاً در ساعت انتخابی ارسال می‌شوند؛ اگر در لحظه سررسید برنامه بسته باشد، به محض باز کردن حساب‌یار اعلان آن نمایش داده می‌شود. برای هر قسط، بدهی یا طلب می‌توانید از تب «برنامه یادآوری» تاریخ و ساعت اختصاصی تعیین کنید.
            </p>
          </section>
        </div>
      ) : null}

      {editor ? (
        <ReminderRuleSheet
          target={editor}
          onSave={handleSaveRule}
          onResetOverride={handleResetOverride}
          onDeleteCustom={handleDeleteCustom}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </div>
  )
}
