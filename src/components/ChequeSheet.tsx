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
    : isGuarantee
      ? 'چک ضمانت'
      : direction === 'payable'
        ? 'چک پرداختی (صادره)'
        : 'چک دریافتی'

  const amountCardTone = isGuarantee
    ? 'is-amber'
    : direction === 'payable'
      ? 'is-expense'
      : 'is-income'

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
          <div className="ins-sheet-footer">
            {isEdit && !cheque?.chequeBookId ? (
              <button
                className="ins-footer-danger"
                type="button"
                disabled={saving}
                onClick={() => void handleDelete()}
              >
                حذف
              </button>
            ) : null}
            {isEdit && cheque && cheque.status !== 'unissued' ? (
              <button
                className="ins-footer-share"
                type="button"
                disabled={saving}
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
                اشتراک
              </button>
            ) : null}
            <button
              className={`cta-confirm ins-footer-primary${direction === 'payable' && !isGuarantee ? ' is-rose' : ''}`}
              type="button"
              disabled={saving || !canSubmit}
              onClick={() => void handleSave()}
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
      <div className="sheet-body-scroll qe-body">
        {error ? (
          <div className="banner error qe-error-banner">
            <span className="bico">⚠️</span>
            <span>{error}</span>
          </div>
        ) : null}

        {isIncomingShared && cheque ? (
          <div className="banner archive">
            <span className="bico">🤝</span>
            <span>این چک توسط {cheque.ownerDisplayName || 'کاربر دیگر'} با شما به اشتراک گذاشته شده است (فقط‌خواندنی).</span>
          </div>
        ) : null}

        {/* Read-only status strip when editing an issued cheque */}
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

        {/* Direction Segmented Control */}
        <div className="qe-seg" role="tablist" aria-label="نوع چک">
          <div
            className={`qe-seg-thumb${direction === 'receivable' ? ' is-income' : ' is-expense'}`}
            aria-hidden="true"
          />
          <button
            className={`qe-seg-btn${direction === 'payable' ? ' active is-expense' : ''}`}
            type="button"
            disabled={isIncomingShared}
            onClick={() => setDirection('payable')}
          >
            چک پرداختی
          </button>
          <button
            className={`qe-seg-btn${direction === 'receivable' ? ' active is-income' : ''}`}
            type="button"
            disabled={isIncomingShared}
            onClick={() => setDirection('receivable')}
          >
            چک دریافتی
          </button>
        </div>

        {/* Hero Amount Card */}
        <div className={`qe-amount-card ${amountCardTone}`}>
          <AmountField
            variant="hero"
            value={amount}
            onChange={setAmount}
            hint={
              isGuarantee
                ? 'مبلغ چک ضمانت (اختیاری)'
                : direction === 'payable'
                  ? 'مبلغ چک پرداختی (به ریال)'
                  : 'مبلغ چک دریافتی (به ریال)'
            }
            caret={direction === 'payable' ? 'expense' : 'income'}
          />
        </div>

        {/* Guarantee toggle (editable ONLY during issuance) */}
        {!cheque || cheque.status === 'unissued' ? (
          <label
            className={`ins-switch-card${isGuarantee ? ' is-on is-amber' : ''}`}
            aria-label="ثبت به عنوان چک ضمانت"
          >
            <span className="qe-row-ico tone-amber" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
              </svg>
            </span>
            <div className="ins-switch-copy">
              <strong>ثبت به عنوان چک ضمانت</strong>
              <small>
                {isGuarantee
                  ? 'مبلغ، طرف حساب و سررسید اختیاری هستند.'
                  : 'در صورت غیرفعال بودن، چک «در جریان» ثبت می‌شود.'}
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

        {/* Primary Cheque Info Ledger Card */}
        <div className="qe-group-card">
          <div className="qe-row is-input">
            <span className="qe-row-ico tone-violet" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="chq-party-input">
                {direction === 'payable' ? 'در وجه / گیرنده' : 'صادرکننده'}
                {isGuarantee ? ' (اختیاری)' : ' *'}
              </label>
              <input
                id="chq-party-input"
                className="qe-note-input"
                placeholder={
                  isGuarantee
                    ? 'اختیاری (مثلاً: موجر، شرکت)'
                    : direction === 'payable'
                      ? 'نام گیرنده یا شرکت…'
                      : 'نام صادرکننده…'
                }
                value={party}
                disabled={isIncomingShared}
                onChange={(e) => setParty(e.target.value)}
              />
            </div>
          </div>

          <div className="qe-row is-date">
            <span className="qe-row-ico tone-blue" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="3" />
                <path d="M16 2v4M8 2v4M3 10h18" />
              </svg>
            </span>
            <div className="qe-row-body">
              <div className="ins-row-label-bar">
                <span className="qe-row-label">تاریخ سررسید {isGuarantee ? '(اختیاری)' : '*'}</span>
                {isGuarantee && dueDate && !isIncomingShared ? (
                  <button
                    type="button"
                    className="ins-inline-link is-rose"
                    onClick={() => setDueDate('')}
                  >
                    حذف تاریخ
                  </button>
                ) : null}
              </div>
              {isGuarantee && !dueDate ? (
                <button
                  type="button"
                  className="ins-inline-date-btn"
                  disabled={isIncomingShared}
                  onClick={() => setDueDate(todayIso())}
                >
                  بدون تاریخ سررسید · برای افزودن کلیک کنید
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
          </div>

          <div className="qe-row is-input">
            <span className="qe-row-ico tone-teal" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 21h18" />
                <path d="M5 21V7l7-4 7 4v14" />
                <path d="M9 9h1M14 9h1M9 13h1M14 13h1" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="chq-bank-select">بانک صادرکننده</label>
              <select
                id="chq-bank-select"
                className="ins-ledger-select"
                value={bankName}
                disabled={isIncomingShared}
                onChange={(e) => setBankName(e.target.value)}
              >
                {COMMON_CHEQUE_BANKS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="qe-row is-input">
            <span className="qe-row-ico tone-amber" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="chq-note-input">بابت / توضیحات</label>
              <input
                id="chq-note-input"
                className="qe-note-input"
                placeholder={
                  isGuarantee
                    ? 'مثلاً: ضمانت قرارداد اجاره…'
                    : 'مثلاً: خرید تجهیزات، قسط قرارداد…'
                }
                value={note}
                disabled={isIncomingShared}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Technical Identifiers Ledger Card */}
        <div className="qe-group-card">
          <div className="ins-split-row">
            <div className="ins-split-cell">
              <label className="qe-row-label" htmlFor="chq-serial-input">شماره سریال (اختیاری)</label>
              <input
                id="chq-serial-input"
                className="qe-note-input"
                dir="ltr"
                placeholder="123401"
                value={serialNumber}
                disabled={isIncomingShared}
                onChange={(e) => setSerialNumber(e.target.value)}
              />
            </div>

            <div className="ins-split-cell">
              <label className="qe-row-label" htmlFor="chq-sayad-input">
                شناسه صیاد {sayadId ? `(${toFaDigits(digitsOnly(sayadId).length)}/۱۶)` : '(اختیاری)'}
              </label>
              <input
                id="chq-sayad-input"
                className="qe-note-input"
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
            <div className="qe-row is-input">
              <span className="qe-row-ico tone-emerald" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
                </svg>
              </span>
              <div className="qe-row-body">
                <label className="qe-row-label" htmlFor="chq-book-select">متصل به دسته‌چک (اختیاری)</label>
                <select
                  id="chq-book-select"
                  className="ins-ledger-select"
                  value={chequeBookId}
                  onChange={(e) => setChequeBookId(e.target.value)}
                >
                  <option value="">چک تکی (خارج از دسته‌چک)</option>
                  {chequeBooks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.bankName})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}

          {activeAccounts.length > 0 && !isIncomingShared ? (
            <div className="qe-row is-input">
              <span className="qe-row-ico tone-blue" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="5" width="20" height="14" rx="2.5" />
                  <path d="M2 10h20" />
                </svg>
              </span>
              <div className="qe-row-body">
                <label className="qe-row-label" htmlFor="chq-account-select">حساب بانکی متصل</label>
                <select
                  id="chq-account-select"
                  className="ins-ledger-select"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                >
                  <option value="">بدون اتصال به حساب</option>
                  {activeAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.type === 'bank' ? 'بانکی' : 'نقد'})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </WindowPopup>
  )
}
