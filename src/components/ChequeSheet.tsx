import { useState } from 'react'
import { DateField } from './DateField'
import { AmountField } from './AmountField'
import { WindowPopup } from './WindowPopup'
import { COMMON_CHEQUE_BANKS, getEffectiveChequeDisplay } from '../lib/cheques'
import { todayIso } from '../lib/iso'
import { digitsOnly, toFaDigits } from '../lib/money'
import { notifyUser } from '../lib/sync'
import { getStableUserId, isIncomingSharedAsset, serializeChequeShareDetails } from '../lib/userShare'
import { useExtras } from '../store/Extras'
import { useStore } from '../store/Store'
import type { Cheque, ChequeDirection, ChequeStatus } from '../types'

export function ChequeSheet({
  cheque,
  initialChequeBookId,
  onClose,
  onMinimize,
}: {
  cheque?: Cheque
  initialChequeBookId?: string
  onClose: () => void
  onMinimize?: () => void
}) {
  const { saveCheque, deleteCheque, chequeBooks } = useExtras()
  const { activeAccounts } = useStore()

  const initialBookId = cheque?.chequeBookId ?? initialChequeBookId ?? ''
  const initialBook = chequeBooks.find((b) => b.id === initialBookId)

  const [direction, setDirection] = useState<ChequeDirection>(cheque?.direction ?? 'payable')
  const [amount, setAmount] = useState(cheque?.amount ?? 0)
  const [sayadId, setSayadId] = useState(cheque?.sayadId ?? '')
  const [bankName, setBankName] = useState(cheque?.bankName ?? initialBook?.bankName ?? COMMON_CHEQUE_BANKS[0])
  const [isGuarantee, setIsGuarantee] = useState<boolean>(cheque?.status === 'guarantee')
  const [dueDate, setDueDate] = useState(
    cheque?.dueDate ?? (cheque?.status === 'guarantee' || cheque?.status === 'unissued' ? '' : todayIso()),
  )
  const [party, setParty] = useState(cheque?.party ?? '')
  const [accountId, setAccountId] = useState(cheque?.accountId ?? initialBook?.accountId ?? activeAccounts[0]?.id ?? '')
  const [serialNumber, setSerialNumber] = useState(cheque?.serialNumber ?? '')
  const [chequeBookId, setChequeBookId] = useState(initialBookId)
  const [note, setNote] = useState(cheque?.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const isEdit = Boolean(cheque)
  const isIncomingShared = isIncomingSharedAsset(cheque, getStableUserId())
  const today = todayIso()
  const currentDisplay = cheque ? getEffectiveChequeDisplay(cheque, today) : null

  const canSubmit = isGuarantee ? true : amount > 0 && Boolean(party.trim()) && Boolean(dueDate)

  function handleToggleGuarantee(checked: boolean) {
    setIsGuarantee(checked)
    setError(null)
    if (!checked && !dueDate) {
      setDueDate(todayIso())
    }
  }

  function resolveNextStatus(): ChequeStatus {
    if (isGuarantee) return 'guarantee'
    // Preserve terminal statuses when editing details; otherwise issuing a non-guarantee cheque sets it to pending
    if (
      cheque &&
      (cheque.status === 'cleared' || cheque.status === 'bounced' || cheque.status === 'cancelled')
    ) {
      return cheque.status
    }
    return 'pending'
  }

  async function handleSave() {
    setError(null)
    if (!isGuarantee) {
      if (amount <= 0) {
        setError('لطفاً مبلغ معتبری وارد کنید.')
        return
      }
      if (!party.trim()) {
        setError(direction === 'payable' ? 'نام گیرنده را وارد کنید.' : 'نام صادرکننده را وارد کنید.')
        return
      }
      if (!dueDate) {
        setError('لطفاً تاریخ سررسید چک را انتخاب کنید.')
        return
      }
    }

    setSaving(true)
    try {
      const nextStatus = resolveNextStatus()
      const normalizedParty = party.trim() || (isGuarantee ? 'چک ضمانت' : '')

      await saveCheque({
        id: cheque?.id,
        direction,
        amount: Math.max(0, amount),
        sayadId: digitsOnly(sayadId),
        bankName,
        dueDate: isGuarantee && !dueDate ? '' : dueDate,
        party: normalizedParty,
        status: nextStatus,
        accountId: accountId || undefined,
        note: note.trim(),
        transactionId: cheque?.transactionId,
        clearedAt: nextStatus === 'cleared' ? (cheque?.clearedAt ?? todayIso()) : undefined,
        chequeBookId: chequeBookId || undefined,
        serialNumber: serialNumber.trim() || undefined,
        leafIndex: cheque?.leafIndex,
      })

      notifyUser(
        cheque?.status === 'unissued'
          ? isGuarantee
            ? 'چک به عنوان ضمانت ثبت شد'
            : 'چک صادر شد و در وضعیت در جریان قرار گرفت'
          : isEdit
            ? 'اطلاعات چک به‌روزرسانی شد'
            : isGuarantee
              ? 'چک ضمانت جدید ثبت شد'
              : 'چک جدید ثبت شد',
      )
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ثبت چک')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!cheque) return
    if (!confirm('آیا از حذف کامل این چک مطمئن هستید؟')) return
    setSaving(true)
    try {
      await deleteCheque(cheque.id)
      notifyUser('چک حذف شد')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در حذف')
    } finally {
      setSaving(false)
    }
  }

  const popupSubtitle = cheque?.serialNumber
    ? `سریال ${toFaDigits(cheque.serialNumber)}${cheque.leafIndex ? ` · برگ ${toFaDigits(cheque.leafIndex)}` : ''}`
    : direction === 'payable'
      ? 'چک پرداختی (صادره)'
      : 'چک دریافتی'

  return (
    <WindowPopup
      title={
        cheque?.status === 'unissued'
          ? 'صدور برگ چک'
          : isEdit
            ? 'ویرایش اطلاعات چک'
            : 'ثبت چک جدید'
      }
      subtitle={popupSubtitle}
      icon="🧾"
      isOpen={true}
      onClose={onClose}
      onMinimize={onMinimize}
      defaultWidth={540}
      defaultHeight={720}
      footer={
        isIncomingShared ? (
          <button className="home-pill ghost" type="button" onClick={onClose} style={{ width: '100%', justifyContent: 'center' }}>
            بستن
          </button>
        ) : (
          <div style={{ display: 'flex', gap: 8, width: '100%' }}>
            {isEdit && !cheque?.chequeBookId ? (
              <button
                className="cat-mini danger"
                type="button"
                disabled={saving}
                style={{ minWidth: 64 }}
                onClick={() => void handleDelete()}
              >
                حذف
              </button>
            ) : null}
            {isEdit && cheque && cheque.status !== 'unissued' ? (
              <button
                className="cat-mini"
                type="button"
                disabled={saving}
                style={{ background: 'rgba(14, 165, 233, 0.15)', color: 'var(--hy-teal)', fontWeight: 700 }}
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent('hy-open-share', {
                      detail: {
                        kind: 'cheque',
                        item: {
                          id: cheque.id,
                          name: `چک ${cheque.party || cheque.bankName}`,
                          party: cheque.party,
                          bankName: cheque.bankName,
                          direction: cheque.direction,
                          amount: cheque.amount,
                          dueDate: cheque.dueDate,
                          status: cheque.status,
                          sayadId: cheque.sayadId,
                          note: cheque.note,
                          clearedAt: cheque.clearedAt,
                          details: serializeChequeShareDetails(cheque),
                        },
                      },
                    }),
                  )
                  onClose()
                }}
              >
                🤝 اشتراک
              </button>
            ) : null}
            <button
              className="cta-confirm"
              type="button"
              disabled={saving || !canSubmit}
              onClick={() => void handleSave()}
              style={{ flex: 1 }}
            >
              {saving
                ? 'در حال ثبت…'
                : cheque?.status === 'unissued'
                  ? 'صدور و ثبت چک'
                  : isEdit
                    ? 'ذخیره تغییرات'
                    : 'ثبت چک'}
            </button>
          </div>
        )
      }
    >
      <div className="sheet-body-scroll chb-sheet-body">
        {error ? (
          <div className="banner error" style={{ marginBottom: 10 }}>
            <span>{error}</span>
          </div>
        ) : null}

        {isIncomingShared && cheque ? (
          <div className="banner archive" style={{ marginBottom: 12 }}>
            <span className="bico">🤝</span>
            <span>این چک توسط {cheque.ownerDisplayName || 'کاربر دیگر'} با شما به اشتراک گذاشته شده است (فقط‌خواندنی).</span>
          </div>
        ) : null}

        {/* Current read-only status strip when editing an issued cheque */}
        {isEdit && currentDisplay && cheque && cheque.status !== 'unissued' ? (
          <div
            className="chb-current-status-bar"
            style={{
              background: currentDisplay.cardBg,
              borderColor: currentDisplay.border,
              color: currentDisplay.color,
            }}
          >
            <span className="chb-current-status-pill">
              <span>{currentDisplay.icon}</span>
              <span>وضعیت فعلی: {currentDisplay.label}</span>
            </span>
            <span className="chb-current-status-hint">تغییر وضعیت با نگه‌داشتن روی چک</span>
          </div>
        ) : null}

        {/* Guarantee toggle is ONLY editable during issuance */}
        {!cheque || cheque.status === 'unissued' ? (
          <label
            className={`chb-guarantee-toggle${isGuarantee ? ' is-on' : ''}`}
            aria-label="ثبت به عنوان چک ضمانت"
          >
            <div className="chb-guarantee-copy">
              <span className="chb-guarantee-title">🛡️ ثبت به عنوان چک ضمانت</span>
              <small>
                {isGuarantee
                  ? 'در حالت ضمانت، مبلغ، طرف حساب و تاریخ سررسید اختیاری هستند.'
                  : 'اگر این گزینه فعال نباشد، چک صادر شده به صورت خودکار «در جریان» محاسبه می‌شود.'}
              </small>
            </div>
            <input
              type="checkbox"
              checked={isGuarantee}
              disabled={isIncomingShared}
              onChange={(e) => handleToggleGuarantee(e.target.checked)}
            />
            <span className="chb-switch" aria-hidden="true" />
          </label>
        ) : cheque.status === 'guarantee' ? (
          <div className="chb-current-status-bar is-guarantee-note">
            <span className="chb-current-status-pill">
              <span>🛡️</span>
              <span>این چک به عنوان «چک ضمانت» صادر شده است</span>
            </span>
            <span className="chb-current-status-hint">مبلغ و سررسید اختیاری</span>
          </div>
        ) : null}

        {/* Direction toggle */}
        <div className="seg" role="tablist">
          <button
            className={`seg-btn${direction === 'payable' ? ' active' : ''}`}
            type="button"
            disabled={isIncomingShared}
            onClick={() => setDirection('payable')}
          >
            چک پرداختی (صادره)
          </button>
          <button
            className={`seg-btn${direction === 'receivable' ? ' active' : ''}`}
            type="button"
            disabled={isIncomingShared}
            onClick={() => setDirection('receivable')}
          >
            چک دریافتی
          </button>
        </div>

        {/* Amount */}
        <AmountField
          variant="hero"
          value={amount}
          onChange={setAmount}
          hint={
            isGuarantee
              ? 'مبلغ چک ضمانت (اختیاری)'
              : direction === 'payable'
                ? 'مبلغ چک پرداختی'
                : 'مبلغ چک دریافتی'
          }
          caret={direction === 'payable' ? 'expense' : 'income'}
        />

        <div className="chb-form-card">
          <div className="chb-field-row">
            <span className="chb-field-label">
              طرف حساب ({direction === 'payable' ? 'در وجه / گیرنده' : 'صادرکننده'})
              {isGuarantee ? ' (اختیاری)' : ' *'}
            </span>
            <input
              className="chb-field-input"
              placeholder={
                isGuarantee
                  ? 'اختیاری (مثلاً: شرکت، موجر)'
                  : direction === 'payable'
                    ? 'مثلاً: شرکت الف، آقای محمدی'
                    : 'مثلاً: علی رضایی'
              }
              value={party}
              disabled={isIncomingShared}
              onChange={(e) => setParty(e.target.value)}
            />
          </div>

          <div className="chb-field-row">
            <div className="chb-label-with-action">
              <span className="chb-field-label">
                تاریخ سررسید چک {isGuarantee ? '(اختیاری)' : '*'}
              </span>
              {isGuarantee && dueDate && !isIncomingShared ? (
                <button
                  type="button"
                  className="chb-clear-date-btn"
                  onClick={() => setDueDate('')}
                >
                  حذف تاریخ
                </button>
              ) : null}
            </div>
            {isGuarantee && !dueDate ? (
              <button
                type="button"
                className="chb-add-date-btn"
                disabled={isIncomingShared}
                onClick={() => setDueDate(todayIso())}
              >
                📅 بدون تاریخ سررسید (برای افزودن تاریخ کلیک کنید)
              </button>
            ) : (
              <DateField
                label="تاریخ سررسید"
                value={dueDate || todayIso()}
                onChange={setDueDate}
                variant="ledger"
              />
            )}
          </div>

          <div className="chb-field-row">
            <span className="chb-field-label">بانک صادرکننده</span>
            <select
              className="chb-field-input"
              value={bankName}
              disabled={isIncomingShared}
              onChange={(e) => setBankName(e.target.value)}
            >
              {COMMON_CHEQUE_BANKS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div className="chb-field-row">
            <span className="chb-field-label">توضیحات کوتاه / بابت</span>
            <input
              className="chb-field-input"
              placeholder={
                isGuarantee
                  ? 'مثلاً: ضمانت قرارداد اجاره / حسن انجام کار'
                  : 'مثلاً: قسط قرارداد، رهن خانه، خرید تجهیزات'
              }
              value={note}
              disabled={isIncomingShared}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div className="chb-two-col">
            <div className="chb-field-row">
              <span className="chb-field-label">شماره سریال (اختیاری)</span>
              <input
                className="chb-field-input"
                dir="ltr"
                placeholder="مثلاً: 123401"
                value={serialNumber}
                disabled={isIncomingShared}
                onChange={(e) => setSerialNumber(e.target.value)}
              />
            </div>

            <div className="chb-field-row">
              <span className="chb-field-label">شناسه صیاد (اختیاری)</span>
              <input
                className="chb-field-input"
                dir="ltr"
                inputMode="numeric"
                maxLength={16}
                placeholder="۱۶ رقم صیاد"
                value={sayadId}
                disabled={isIncomingShared}
                onChange={(e) => setSayadId(e.target.value)}
              />
            </div>
          </div>

          {chequeBooks.length > 0 && !isIncomingShared ? (
            <div className="chb-field-row">
              <span className="chb-field-label">متصل به دسته چک (اختیاری)</span>
              <select
                className="chb-field-input"
                value={chequeBookId}
                onChange={(e) => setChequeBookId(e.target.value)}
              >
                <option value="">-- چک تکی (خارج از دسته چک) --</option>
                {chequeBooks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.bankName})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {activeAccounts.length > 0 && !isIncomingShared ? (
            <div className="chb-field-row">
              <span className="chb-field-label">حساب بانکی متصل</span>
              <select
                className="chb-field-input"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                <option value="">-- بدون اتصال به حساب --</option>
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.type === 'bank' ? 'بانکی' : 'نقد'})
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
      </div>
    </WindowPopup>
  )
}
