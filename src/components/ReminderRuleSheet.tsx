import { useState } from 'react'
import { DateField } from './DateField'
import { AmountField } from './AmountField'
import { todayIso } from '../lib/iso'
import { formatPersianDateFull } from '../lib/dates'
import { toFaDigits } from '../lib/money'
import {
  clampLeadDays,
  normalizeTimeHHmm,
  type NotificationRule,
  type ReminderCategory,
  type ReminderScheduleMode,
} from '../lib/notificationCenter'

export interface ReminderRuleEditorTarget {
  mode: 'create-custom' | 'edit-custom' | 'edit-override'
  id: string
  category: ReminderCategory
  title: string
  dueDate?: string
  initialRule: {
    enabled: boolean
    scheduleMode: ReminderScheduleMode
    leadDays: number
    customDate: string
    time: string
    title: string
    note: string
    amount: number
  }
  hasExistingOverride?: boolean
}

const LEAD_PRESETS = [0, 1, 2, 3, 5, 7]

export function ReminderRuleSheet({
  target,
  onSave,
  onResetOverride,
  onDeleteCustom,
  onClose,
}: {
  target: ReminderRuleEditorTarget
  onSave: (rule: NotificationRule) => void
  onResetOverride?: () => void
  onDeleteCustom?: () => void
  onClose: () => void
}) {
  const isCustom = target.mode === 'create-custom' || target.mode === 'edit-custom'
  const [title, setTitle] = useState(target.initialRule.title)
  const [category, setCategory] = useState<ReminderCategory>(target.category)
  const [enabled, setEnabled] = useState(target.initialRule.enabled)
  const [scheduleMode, setScheduleMode] = useState<ReminderScheduleMode>(
    isCustom ? 'exact-date' : target.initialRule.scheduleMode,
  )
  const [leadDays, setLeadDays] = useState<number>(target.initialRule.leadDays)
  const [customDate, setCustomDate] = useState<string>(
    target.initialRule.customDate || target.dueDate || todayIso(),
  )
  const [time, setTime] = useState<string>(target.initialRule.time || '09:00')
  const [amount, setAmount] = useState<number>(target.initialRule.amount || 0)
  const [note, setNote] = useState<string>(target.initialRule.note || '')
  const [error, setError] = useState<string>('')

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (isCustom && !title.trim()) {
      setError('عنوان یادآوری را وارد کنید.')
      return
    }
    if (scheduleMode === 'exact-date' && !customDate) {
      setError('تاریخ نمایش اعلان را انتخاب کنید.')
      return
    }
    setError('')
    onSave({
      id: target.id,
      category: isCustom ? category : target.category,
      enabled,
      mode: isCustom ? 'exact-date' : scheduleMode,
      leadDays: clampLeadDays(leadDays, 2),
      customDate: scheduleMode === 'exact-date' || isCustom ? customDate : undefined,
      time: normalizeTimeHHmm(time, '09:00'),
      title: isCustom ? title.trim() : undefined,
      note: note.trim() || undefined,
      amount: isCustom && amount > 0 ? amount : undefined,
      targetUrl: isCustom ? '/notifications' : undefined,
      updatedAt: Date.now(),
    })
  }

  return (
    <>
      <div className="sheet-scrim" onClick={onClose} />
      <div className="glass-sheet hy-reminder-sheet" role="dialog" aria-modal="true" aria-label="تنظیم زمان یادآوری">
        <div className="sheet-handle" />
        <div className="sheet-header">
          <h1>{isCustom ? (target.mode === 'create-custom' ? 'یادآوری جدید' : 'ویرایش یادآوری') : 'زمان‌بندی یادآوری'}</h1>
          <button className="sheet-close" type="button" onClick={onClose} aria-label="بستن">
            ✕
          </button>
        </div>

        {!isCustom ? (
          <div className="hy-rem-target-box">
            <strong>{target.title}</strong>
            {target.dueDate ? <span>سررسید: {formatPersianDateFull(target.dueDate)}</span> : null}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="hy-rem-form">
          {error ? <div className="hy-rem-error">{error}</div> : null}

          {isCustom ? (
            <>
              <label className="hy-rem-field">
                <span>عنوان یادآوری</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثلاً: پرداخت قسط خودرو یا پیگیری طلب"
                  autoFocus
                />
              </label>

              <div className="hy-rem-field">
                <span>نوع یادآوری</span>
                <div className="hy-rem-chips">
                  {(['installment', 'borrowed', 'lent', 'custom'] as ReminderCategory[]).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={category === cat ? 'active' : undefined}
                      onClick={() => setCategory(cat)}
                    >
                      {cat === 'installment' ? 'قسط' : cat === 'borrowed' ? 'بدهی' : cat === 'lent' ? 'طلب' : 'سفارشی'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="hy-rem-field">
                <span>مبلغ (ریال — اختیاری)</span>
                <AmountField ariaLabel="مبلغ به ریال (اختیاری)" value={amount} onChange={setAmount} />
              </div>
            </>
          ) : (
            <label className="hy-rem-toggle-row">
              <span>فعال بودن یادآوری برای این مورد</span>
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
            </label>
          )}

          {!isCustom ? (
            <div className="hy-rem-field">
              <span>زمان نمایش اعلان</span>
              <div className="hy-rem-mode-seg" role="group" aria-label="حالت زمان‌بندی یادآوری">
                <button
                  type="button"
                  className={scheduleMode === 'before-due' ? 'active' : undefined}
                  onClick={() => setScheduleMode('before-due')}
                  disabled={!target.dueDate}
                >
                  چند روز قبل از سررسید
                </button>
                <button
                  type="button"
                  className={scheduleMode === 'exact-date' ? 'active' : undefined}
                  onClick={() => setScheduleMode('exact-date')}
                >
                  تاریخ و ساعت دلخواه
                </button>
              </div>
            </div>
          ) : null}

          {!isCustom && scheduleMode === 'before-due' ? (
            <div className="hy-rem-field">
              <span>چند روز قبل از تاریخ سررسید یادآوری شود؟</span>
              <div className="hy-rem-chips">
                {LEAD_PRESETS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={leadDays === d ? 'active' : undefined}
                    onClick={() => setLeadDays(d)}
                  >
                    {d === 0 ? 'روز سررسید' : `${toFaDigits(d)} روز قبل`}
                  </button>
                ))}
              </div>
              <div className="hy-rem-inline-num">
                <span>مقدار دلخواه (۰ تا ۶۰ روز):</span>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={leadDays}
                  onChange={(e) => setLeadDays(clampLeadDays(e.target.value, 0))}
                />
              </div>
            </div>
          ) : (
            <div className="hy-rem-field">
              <DateField
                label="تاریخ نمایش اعلان"
                value={customDate}
                onChange={setCustomDate}
              />
            </div>
          )}

          <label className="hy-rem-field">
            <span>ساعت نمایش اعلان</span>
            <input
              type="time"
              className="hy-rem-time-input"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </label>

          <label className="hy-rem-field">
            <span>یادداشت (اختیاری)</span>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="توضیح کوتاه همراه اعلان…"
            />
          </label>

          <div className="hy-rem-actions">
            <button type="submit" className="cta-confirm">
              ذخیره یادآوری
            </button>
            {target.mode === 'edit-override' && target.hasExistingOverride && onResetOverride ? (
              <button type="button" className="hy-notif-btn-ghost" onClick={onResetOverride}>
                بازگشت به قانون پیش‌فرض
              </button>
            ) : null}
            {target.mode === 'edit-custom' && onDeleteCustom ? (
              <button type="button" className="btn-ghost-danger" onClick={onDeleteCustom}>
                حذف یادآوری
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </>
  )
}
