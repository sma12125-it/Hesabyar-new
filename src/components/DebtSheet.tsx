import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatPersianDateFull } from '../lib/dates'
import {
  buildDebtInstallments,
  clampInstallmentCount,
  debtPaidCount,
  debtRemainingAmount,
  debtRepaidTotal,
  isDebtInstallmentMode,
} from '../lib/debts'
import { todayIso } from '../lib/iso'
import { toFaDigits } from '../lib/money'
import { notifyUser } from '../lib/sync'
import { getStableUserId, isIncomingSharedAsset, serializeDebtShareDetails } from '../lib/userShare'
import { useExtras } from '../store/Extras'
import { useStore } from '../store/Store'
import { WindowPopup } from './WindowPopup'
import { AmountField } from './AmountField'
import { DateField } from './DateField'
import { JalaliCalendarSheet } from './JalaliCalendarSheet'
import type { DebtInstallmentItem, DebtLoan, DebtLoanDirection } from '../types'

interface DebtSheetProps {
  debt?: DebtLoan
  onClose: () => void
  onMinimize?: () => void
}

function defaultStartDate(): string {
  const nextMonth = new Date()
  nextMonth.setMonth(nextMonth.getMonth() + 1)
  return nextMonth.toISOString().slice(0, 10)
}

export function DebtSheet({ debt: initialDebt, onClose, onMinimize }: DebtSheetProps) {
  const { saveDebt, deleteDebt, settleDebt, unsettleDebt, toggleDebtInstallment, debts, formatMoney } = useExtras()
  const { activeAccounts } = useStore()

  const liveDebt = useMemo(() => {
    if (!initialDebt?.id) return initialDebt
    return debts.find((d) => d.id === initialDebt.id) ?? initialDebt
  }, [debts, initialDebt])

  const debt = liveDebt
  const isEdit = Boolean(debt?.id)
  const isIncomingShared = isIncomingSharedAsset(debt, getStableUserId())
  const today = todayIso()

  const [direction, setDirection] = useState<DebtLoanDirection>(debt?.direction ?? 'borrowed')
  const [party, setParty] = useState(debt?.party ?? '')
  const [amount, setAmount] = useState(debt?.amount ?? 0)
  const [isInstallment, setIsInstallment] = useState<boolean>(() =>
    Boolean(debt && isDebtInstallmentMode(debt)),
  )
  const [installmentCount, setInstallmentCount] = useState<number>(() =>
    debt?.installments?.length || debt?.installmentCount || 3,
  )
  const [installmentStartDate, setInstallmentStartDate] = useState<string>(
    () => debt?.installmentStartDate || debt?.installments?.[0]?.dueDate || debt?.dueDate || defaultStartDate(),
  )
  const [customInstallmentDates, setCustomInstallmentDates] = useState<Record<number, string>>(() => {
    const map: Record<number, string> = {}
    if (debt?.installments?.length) {
      for (const item of debt.installments) {
        map[item.index] = item.dueDate
      }
    }
    return map
  })
  const [editingDateIndex, setEditingDateIndex] = useState<number | null>(null)
  const [dueDate, setDueDate] = useState(debt?.dueDate ?? '')
  const [hasDueDate, setHasDueDate] = useState(Boolean(debt?.dueDate))
  const [accountId, setAccountId] = useState(debt?.accountId ?? activeAccounts[0]?.id ?? '')
  const [note, setNote] = useState(debt?.note ?? '')
  const [saving, setSaving] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const isSettled = debt?.status === 'settled'
  const isLocked = isSettled || isIncomingShared

  const effectiveSchedule: DebtInstallmentItem[] = useMemo(() => {
    if (!isInstallment) return []
    const base = buildDebtInstallments(
      Math.max(0, amount),
      clampInstallmentCount(installmentCount),
      installmentStartDate || defaultStartDate(),
      debt?.installments ?? [],
      debt?.id ? `${debt.id}_di` : 'di',
    )
    return base.map((item) => ({
      ...item,
      dueDate: customInstallmentDates[item.index] || item.dueDate,
    }))
  }, [isInstallment, amount, installmentCount, installmentStartDate, customInstallmentDates, debt?.installments, debt?.id])

  const liveInstallmentByIndex = useMemo(() => {
    const map = new Map<number, DebtInstallmentItem>()
    for (const item of debt?.installments ?? []) {
      map.set(item.index, item)
    }
    return map
  }, [debt?.installments])

  const showInteractiveChecklist = isEdit && isInstallment && Boolean(debt?.installments?.length)

  async function handleSave() {
    setError(null)
    if (!party.trim()) {
      setError('نام شخص یا طرف‌حساب الزامی است')
      return
    }
    if (amount <= 0) {
      setError('مبلغ باید بیشتر از صفر باشد')
      return
    }

    setSaving(true)
    try {
      if (isInstallment) {
        const safeCount = clampInstallmentCount(installmentCount)
        const startIso = installmentStartDate || defaultStartDate()
        const rawSchedule = buildDebtInstallments(
          amount,
          safeCount,
          startIso,
          debt?.installments ?? [],
          debt?.id ? `${debt.id}_di` : `di_${Date.now()}`,
        )
        const schedule = rawSchedule.map((item) => ({
          ...item,
          dueDate: customInstallmentDates[item.index] || item.dueDate,
        }))
        const allPaid = schedule.length > 0 && schedule.every((it) => it.status === 'paid')
        const nextPending = schedule
          .filter((it) => it.status !== 'paid')
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0]
        const firstDue = schedule[0]?.dueDate || startIso
        const draft: Omit<DebtLoan, 'id' | 'createdAt'> & { id?: string } = {
          id: debt?.id,
          direction,
          party: party.trim(),
          amount,
          dueDate: nextPending?.dueDate ?? schedule[schedule.length - 1]?.dueDate,
          accountId: accountId || undefined,
          note: note.trim(),
          status: allPaid ? 'settled' : 'active',
          settledAt: allPaid ? debt?.settledAt ?? today : undefined,
          transactionId: debt?.transactionId,
          repaymentMode: 'installment',
          installmentCount: safeCount,
          installmentStartDate: firstDue,
          installments: schedule,
          repaidAmount: schedule.reduce((sum, it) => sum + (it.status === 'paid' ? it.amount : 0), 0),
        }
        await saveDebt(draft)
      } else {
        await saveDebt({
          id: debt?.id,
          direction,
          party: party.trim(),
          amount,
          dueDate: hasDueDate && dueDate ? dueDate : undefined,
          accountId: accountId || undefined,
          note: note.trim(),
          status: debt?.status ?? 'active',
          settledAt: debt?.settledAt,
          transactionId: debt?.transactionId,
          repaymentMode: 'lump-sum',
          installmentCount: undefined,
          installmentStartDate: undefined,
          installments: undefined,
          repaidAmount: debt?.status === 'settled' ? amount : undefined,
        })
      }
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره‌سازی')
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleInstallment(item: DebtInstallmentItem) {
    if (!debt || isIncomingShared) return
    setTogglingId(item.id)
    setError(null)
    try {
      const nextPaid = item.status !== 'paid'
      const updated = await toggleDebtInstallment(debt.id, item.id, nextPaid, accountId || undefined)
      if (updated) {
        if (updated.status === 'settled') {
          notifyUser('تمام اقساط پرداخت شد و بدهی / طلب تسویه گردید')
        } else {
          notifyUser(nextPaid ? `قسط ${toFaDigits(item.index)} پرداخت شده ثبت شد` : `قسط ${toFaDigits(item.index)} به حالت پرداخت‌نشده بازگشت`)
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در به‌روزرسانی قسط')
    } finally {
      setTogglingId(null)
    }
  }

  async function handleSettle() {
    if (!debt) return
    if (!confirm('آیا از تسویه کامل این بدهی / طلب اطمینان دارید؟')) return
    setSaving(true)
    try {
      await settleDebt(debt.id, accountId || undefined)
      notifyUser('بدهی / طلب به وضعیت تسویه شده تغییر یافت')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت تسویه')
    } finally {
      setSaving(false)
    }
  }

  async function handleUnsettle() {
    if (!debt) return
    if (!confirm('آیا می‌خواهید این بدهی / طلب را به وضعیت پرداخت‌نشده (جاری) بازگردانید؟')) return
    setSaving(true)
    try {
      await unsettleDebt(debt.id)
      notifyUser('بدهی / طلب به وضعیت پرداخت‌نشده (جاری) بازگردانده شد')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بازگردانی وضعیت')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!debt) return
    if (!confirm('آیا از حذف این ردیف اطمینان دارید؟')) return
    setSaving(true)
    try {
      await deleteDebt(debt.id)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف')
    } finally {
      setSaving(false)
    }
  }

  const paidItemsCount = debt ? debtPaidCount(debt) : 0
  const repaidTotal = debt ? debtRepaidTotal(debt) : 0
  const remainingTotal = debt ? debtRemainingAmount(debt) : 0
  const progressPct =
    debt && debt.amount > 0 ? Math.min(100, Math.round((repaidTotal / debt.amount) * 100)) : 0
  const activeEditingItem = editingDateIndex !== null
    ? effectiveSchedule.find((it) => it.index === editingDateIndex) ?? null
    : null

  return (
    <WindowPopup
      title={isEdit ? (direction === 'borrowed' ? 'ویرایش بدهی' : 'ویرایش طلب') : 'ثبت بدهی یا طلب'}
      subtitle="مدیریت بازپرداخت یکجا یا اقساطی"
      icon="🤝"
      isOpen={true}
      onClose={onClose}
      onMinimize={onMinimize}
      defaultWidth={540}
      defaultHeight={700}
      footer={
        isIncomingShared ? (
          <button className="home-pill ghost" type="button" onClick={onClose} style={{ width: '100%', justifyContent: 'center' }}>
            بستن
          </button>
        ) : (
          <div className="ins-sheet-footer">
            {isEdit && !isIncomingShared ? (
              <button
                className="ins-footer-danger"
                type="button"
                disabled={saving}
                onClick={() => void handleDelete()}
              >
                حذف
              </button>
            ) : null}
            {isEdit && debt && !isIncomingShared ? (
              <button
                className="ins-footer-share"
                type="button"
                disabled={saving}
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent('hy-open-share', {
                      detail: {
                        kind: 'debt',
                        item: {
                          id: debt.id,
                          name: `${debt.direction === 'borrowed' ? 'بدهی به' : 'طلب از'} ${debt.party}`,
                          party: debt.party,
                          direction: debt.direction,
                          amount: debt.amount,
                          dueDate: debt.dueDate,
                          status: debt.status,
                          note: debt.note,
                          settledAt: debt.settledAt,
                          repaidAmount: debt.repaidAmount,
                          repaymentMode: debt.repaymentMode,
                          installmentCount: debt.installmentCount,
                          installmentStartDate: debt.installmentStartDate,
                          installments: debt.installments,
                          details: serializeDebtShareDetails(debt),
                        },
                      },
                    }),
                  )
                  onClose()
                }}
              >
                اشتراک
              </button>
            ) : null}
            {!isLocked ? (
              <button
                className={`dbt-submit-btn ins-footer-primary${direction === 'borrowed' ? ' is-rose' : ' is-emerald'}`}
                type="button"
                onClick={() => void handleSave()}
                disabled={saving}
              >
                <span>{saving ? 'در حال ذخیره…' : isEdit ? 'ذخیره تغییرات' : direction === 'borrowed' ? 'ثبت بدهی' : 'ثبت طلب'}</span>
                {!saving ? (
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                ) : null}
              </button>
            ) : isSettled ? (
              <button
                className="dbt-submit-btn ins-footer-primary is-blue"
                type="button"
                onClick={() => void handleUnsettle()}
                disabled={saving}
              >
                بازگردانی به جاری
              </button>
            ) : null}
          </div>
        )
      }
    >
      <div className="sheet-body-scroll qe-body">
        {error ? (
          <div className="banner error qe-error-banner">
            <span className="bico">⚠️</span>
            <span>{error}</span>
          </div>
        ) : null}

        {isIncomingShared && debt ? (
          <div className="banner archive">
            <span className="bico">🤝</span>
            <span>
              این {debt.direction === 'borrowed' ? 'بدهی' : 'طلب'} توسط {debt.ownerDisplayName || 'کاربر دیگر'} با شما به اشتراک گذاشته شده است (فقط‌خواندنی).
            </span>
          </div>
        ) : null}

        {isSettled && debt ? (
          <div className="banner ok">
            <span className="bico">✓</span>
            <span>این مورد در تاریخ {formatPersianDateFull(debt.settledAt || '')} تسویه شده است.</span>
          </div>
        ) : null}

        {/* Direction Segmented Toggle (create mode only) */}
        {!isLocked && !isEdit ? (
          <div className="qe-seg" role="tablist" aria-label="نوع بدهی یا طلب">
            <div
              className={`qe-seg-thumb${direction === 'lent' ? ' is-income' : ' is-expense'}`}
              aria-hidden="true"
            />
            <button
              className={`qe-seg-btn${direction === 'borrowed' ? ' active is-expense' : ''}`}
              type="button"
              onClick={() => setDirection('borrowed')}
            >
              بدهی من (قرض گرفتم)
            </button>
            <button
              className={`qe-seg-btn${direction === 'lent' ? ' active is-income' : ''}`}
              type="button"
              onClick={() => setDirection('lent')}
            >
              طلب من (قرض دادم)
            </button>
          </div>
        ) : null}

        {/* Hero Amount Card */}
        <div className={`qe-amount-card ${direction === 'borrowed' ? 'is-expense' : 'is-income'}`}>
          <AmountField
            variant="hero"
            value={amount}
            onChange={setAmount}
            caret={direction === 'borrowed' ? 'expense' : 'income'}
            hint={direction === 'borrowed' ? 'مبلغ کل بدهی (به ریال)' : 'مبلغ کل طلب (به ریال)'}
            ariaLabel="مبلغ به ریال"
          />
        </div>

        {/* Party & Account & Note Ledger Card */}
        <div className="qe-group-card">
          <div className="qe-row is-input">
            <span className="qe-row-ico tone-violet" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="dbt-party-input">
                {direction === 'borrowed' ? 'طلبکار (از چه کسی قرض گرفتید؟)' : 'بدهکار (به چه کسی قرض دادید؟)'}
              </label>
              <input
                id="dbt-party-input"
                className="qe-note-input"
                placeholder="مثلاً علی رضایی، دایی، دوست…"
                value={party}
                onChange={(e) => setParty(e.target.value)}
                autoFocus={!isEdit}
                disabled={isLocked}
              />
            </div>
          </div>

          {activeAccounts.length > 0 && !isIncomingShared ? (
            <div className="qe-row is-input">
              <span className="qe-row-ico tone-blue" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="5" width="20" height="14" rx="2.5" />
                  <path d="M2 10h20" />
                </svg>
              </span>
              <div className="qe-row-body">
                <label className="qe-row-label" htmlFor="dbt-account-select">حساب بانکی / نقدی مرتبط</label>
                <select
                  id="dbt-account-select"
                  className="ins-ledger-select"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  disabled={isLocked}
                >
                  <option value="">بدون انتخاب حساب</option>
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatMoney(a.balance)})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}

          <div className="qe-row is-input">
            <span className="qe-row-ico tone-amber" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="dbt-note-input">توضیحات تکمیلی</label>
              <input
                id="dbt-note-input"
                className="qe-note-input"
                placeholder="توضیح دلخواه، بابت چی…"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                disabled={isLocked}
              />
            </div>
          </div>
        </div>

        {/* Unified Schedule Card with Single Installment Toggle Switch */}
        <div className="qe-group-card dbt-schedule-card">
          <div className="dbt-toggle-row">
            <div className="dbt-toggle-meta">
              <span className="qe-row-ico tone-violet" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="3" />
                  <path d="M16 2v4M8 2v4M3 10h18" />
                </svg>
              </span>
              <div>
                <div className="dbt-toggle-title">پرداخت اقساطی</div>
                <div className="dbt-toggle-sub">
                  {isInstallment
                    ? 'تعداد اقساط و تاریخ سررسید هر قسط را تنظیم کنید'
                    : 'غیرفعال: پرداخت یکجا با موعد اختیاری'}
                </div>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={isInstallment}
              aria-label="پرداخت اقساطی"
              disabled={isLocked}
              className={`hy-switch${isInstallment ? ' is-on' : ''}`}
              onClick={() => {
                setIsInstallment((prev) => {
                  const next = !prev
                  if (next && !installmentStartDate) {
                    setInstallmentStartDate(defaultStartDate())
                  }
                  return next
                })
              }}
            >
              <span className="hy-switch-thumb" />
            </button>
          </div>

          {!isInstallment ? (
            <div className="dbt-lump-wrap">
              <div className="dbt-subtoggle-row">
                <span className="dbt-subtoggle-label">تعیین تاریخ موعد بازپرداخت</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hasDueDate}
                  aria-label="تعیین تاریخ موعد بازپرداخت"
                  disabled={isLocked}
                  className={`hy-switch is-compact${hasDueDate ? ' is-on is-teal' : ''}`}
                  onClick={() => {
                    const next = !hasDueDate
                    setHasDueDate(next)
                    if (next && !dueDate) setDueDate(defaultStartDate())
                  }}
                >
                  <span className="hy-switch-thumb" />
                </button>
              </div>
              {hasDueDate ? (
                <div className="dbt-date-full-wrap">
                  <DateField
                    label="تاریخ سررسید بازپرداخت"
                    value={dueDate || defaultStartDate()}
                    onChange={setDueDate}
                    readOnly={isLocked}
                    variant="ledger"
                  />
                </div>
              ) : null}
            </div>
          ) : (
            <div className="dbt-inst-body">
              {/* Full-width Stepper Row for Count */}
              <div className="dbt-stepper-row">
                <div className="dbt-stepper-label">
                  <span>تعداد اقساط</span>
                  <small>بین ۲ تا ۱۲۰ قسط</small>
                </div>
                <div className="dbt-stepper">
                  <button
                    type="button"
                    className="dbt-stepper-btn"
                    disabled={isLocked || installmentCount <= 2}
                    aria-label="کاهش تعداد اقساط"
                    onClick={() => setInstallmentCount((v) => clampInstallmentCount(v - 1))}
                  >
                    −
                  </button>
                  <input
                    id="dbt-count-input"
                    className="dbt-stepper-input tabular-nums"
                    type="number"
                    min={2}
                    max={120}
                    dir="ltr"
                    value={installmentCount}
                    onChange={(e) => setInstallmentCount(Number(e.target.value))}
                    onBlur={() => setInstallmentCount((v) => clampInstallmentCount(v))}
                    disabled={isLocked}
                  />
                  <button
                    type="button"
                    className="dbt-stepper-btn"
                    disabled={isLocked || installmentCount >= 120}
                    aria-label="افزایش تعداد اقساط"
                    onClick={() => setInstallmentCount((v) => clampInstallmentCount(v + 1))}
                  >
                    ＋
                  </button>
                </div>
              </div>

              {/* Full-width First Due Date Picker (no truncation) */}
              <div className="dbt-date-full-wrap">
                <DateField
                  label="تاریخ شروع (اولین قسط)"
                  value={installmentStartDate}
                  onChange={(iso) => {
                    setInstallmentStartDate(iso)
                    setCustomInstallmentDates({})
                  }}
                  readOnly={isLocked}
                  variant="ledger"
                />
              </div>

              {/* Summary Strip */}
              {amount > 0 && effectiveSchedule.length > 0 ? (
                <div className="dbt-inst-summary">
                  <span>
                    مبلغ هر قسط:{' '}
                    <strong className="tabular-nums">{formatMoney(effectiveSchedule[0]!.amount)}</strong>
                  </span>
                  <span className="tabular-nums">{toFaDigits(effectiveSchedule.length)} قسط</span>
                </div>
              ) : (
                <div className="dbt-inst-hint">
                  با وارد کردن مبلغ کل، سهم هر قسط محاسبه می‌شود. تاریخ هر قسط را می‌توانید جداگانه تغییر دهید.
                </div>
              )}

              {/* Interactive Progress Header (on edit) */}
              {showInteractiveChecklist && debt ? (
                <div className="dbt-progress-box">
                  <div className="ins-checklist-head">
                    <span>{toFaDigits(paidItemsCount)} از {toFaDigits(debt.installments?.length ?? 0)} پرداخت‌شده</span>
                    <span className="tabular-nums">مانده: {formatMoney(remainingTotal)}</span>
                  </div>
                  <div className="ins-progress">
                    <span className="is-emerald" style={{ width: `${progressPct}%` }} />
                  </div>
                </div>
              ) : null}

              {/* Per-Installment Editable Dates List */}
              <div className="dbt-inst-list">
                {effectiveSchedule.map((item) => {
                  const liveItem = liveInstallmentByIndex.get(item.index)
                  const isPaid = liveItem?.status === 'paid'
                  const isOverdue = !isPaid && item.dueDate < today
                  return (
                    <div
                      key={item.index}
                      className={`dbt-inst-item${isPaid ? ' is-paid' : isOverdue ? ' is-overdue' : ''}`}
                    >
                      <div className="dbt-inst-item-main">
                        <span className="dbt-inst-num tabular-nums">{toFaDigits(item.index)}</span>
                        <div className="dbt-inst-info">
                          <strong>قسط {toFaDigits(item.index)}</strong>
                          {amount > 0 ? (
                            <span className="tabular-nums">{formatMoney(item.amount)}</span>
                          ) : null}
                        </div>
                      </div>

                      <div className="dbt-inst-item-actions">
                        <button
                          type="button"
                          className="dbt-date-chip"
                          disabled={isLocked}
                          onClick={() => setEditingDateIndex(item.index)}
                          aria-label={`تغییر تاریخ قسط ${toFaDigits(item.index)}`}
                        >
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="3" y="4" width="18" height="18" rx="3" />
                            <path d="M16 2v4M8 2v4M3 10h18" />
                          </svg>
                          <span>{formatPersianDateFull(item.dueDate)}</span>
                        </button>

                        {showInteractiveChecklist && liveItem && !isIncomingShared ? (
                          <button
                            type="button"
                            className={`dbt-paid-btn${isPaid ? ' is-paid' : ''}`}
                            disabled={togglingId === liveItem.id}
                            onClick={() => void handleToggleInstallment(liveItem)}
                          >
                            {togglingId === liveItem.id ? '…' : isPaid ? '✓' : 'پرداخت'}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* Quick Settle Button when editing an active debt */}
        {isEdit && !isLocked ? (
          <button
            className="ins-settle-btn"
            type="button"
            onClick={() => void handleSettle()}
            disabled={saving}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 6 9 17l-5-5" />
            </svg>
            <span>تسویه کامل و مختومه کردن</span>
          </button>
        ) : null}
      </div>

      {activeEditingItem && typeof document !== 'undefined'
        ? createPortal(
            <JalaliCalendarSheet
              value={activeEditingItem.dueDate}
              onSelect={(iso) => {
                setCustomInstallmentDates((prev) => ({ ...prev, [activeEditingItem.index]: iso }))
                if (activeEditingItem.index === 1) {
                  setInstallmentStartDate(iso)
                }
                setEditingDateIndex(null)
              }}
              onClose={() => setEditingDateIndex(null)}
            />,
            document.body,
          )
        : null}
    </WindowPopup>
  )
}
