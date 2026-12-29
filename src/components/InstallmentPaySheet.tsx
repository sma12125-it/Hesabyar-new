import { useState } from 'react'
import { INSTALLMENT_CATEGORY_ID, categoriesFor, getCategory } from '../lib/categories'
import { formatPersianDateFull } from '../lib/dates'
import { defaultPayNote } from '../lib/installments'
import { toFaDigits } from '../lib/money'
import { notifyUser } from '../lib/sync'
import { useExtras } from '../store/Extras'
import { useStore } from '../store/Store'
import { PickerSheet } from './PickerSheet'
import { WindowPopup } from './WindowPopup'
import type { InstallmentItem, InstallmentPlan } from '../types'

export function InstallmentPaySheet({
  plan,
  item,
  remaining,
  onClose,
  onMinimize,
}: {
  plan: InstallmentPlan
  item: InstallmentItem
  remaining: number
  onClose: () => void
  onMinimize?: () => void
}) {
  const { activeAccounts, customCategories, payInstallment } = useStore()
  const { formatMoney, unitLabel } = useExtras()
  const [accountId, setAccountId] = useState(plan.defaultAccountId ?? '')
  const [categoryId, setCategoryId] = useState<string>(plan.categoryId ?? INSTALLMENT_CATEGORY_ID)
  const [note, setNote] = useState(defaultPayNote(plan.name, item.index, plan.totalCount))
  const [picker, setPicker] = useState<'account' | 'category' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const account = accountId ? activeAccounts.find((a) => a.id === accountId) : undefined
  const category = getCategory(categoryId, customCategories) || getCategory(INSTALLMENT_CATEGORY_ID)
  const insufficient = Boolean(account && item.amount > account.balance)
  const disabled = saving || insufficient

  async function submit() {
    setError(null)
    setSaving(true)
    try {
      await payInstallment(item.id, account ? account.id : undefined, note, categoryId)
      notifyUser(
        account
          ? `قسط ${toFaDigits(item.index)} پرداخت و از «${account.name}» کسر شد`
          : `پرداخت قسط ${toFaDigits(item.index)} ثبت شد`,
      )
      onClose()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'پرداخت نشد'
      setError(message)
      notifyUser(message)
    } finally {
      setSaving(false)
    }
  }

  if (picker === 'account') {
    return (
      <PickerSheet title="حساب پرداخت (اختیاری)" onClose={() => setPicker(null)}>
        <button
          type="button"
          className={`option-item lg-light${!accountId ? ' active' : ''}`}
          onClick={() => {
            setAccountId('')
            setPicker(null)
          }}
        >
          <span className="oico">✕</span>
          <div>
            <div className="otitle">بدون حساب پرداخت (کسر نشود)</div>
            <div className="osub">قسط به‌عنوان پرداخت‌شده ثبت می‌شود بدون کسر از موجودی حساب</div>
          </div>
        </button>
        {activeAccounts.map((a) => (
          <button
            key={a.id}
            type="button"
            className={`option-item lg-light${a.id === accountId ? ' active' : ''}`}
            onClick={() => {
              setAccountId(a.id)
              setPicker(null)
            }}
          >
            <span className="oico">🏦</span>
            <div>
              <div className="otitle">{a.name}</div>
              <div className="osub">موجودی قابل پرداخت: {formatMoney(a.balance)}</div>
            </div>
          </button>
        ))}
      </PickerSheet>
    )
  }

  if (picker === 'category') {
    const expenseCats = categoriesFor('expense', customCategories)
    return (
      <PickerSheet title="انتخاب دسته‌بندی پرداخت" onClose={() => setPicker(null)}>
        {expenseCats.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className={`option-item lg-row${cat.id === categoryId ? ' active' : ''}`}
            onClick={() => {
              setCategoryId(cat.id)
              setPicker(null)
            }}
          >
            <span className="oico">{cat.icon}</span>
            <div>
              <div className="otitle">{cat.name}</div>
              {cat.id === 'installments' ? <div className="osub">پیش‌فرض اقساط</div> : null}
            </div>
          </button>
        ))}
      </PickerSheet>
    )
  }

  const paidProgress = plan.totalCount > 0 ? Math.min(100, Math.round((item.index / plan.totalCount) * 100)) : 0

  return (
    <WindowPopup
      title={`پرداخت قسط ${toFaDigits(item.index)} از ${toFaDigits(plan.totalCount)}`}
      subtitle={`${plan.name} · سررسید: ${formatPersianDateFull(item.dueDate)}`}
      icon="calendar"
      iconNode={
        <span className="qe-head-badge is-expense" aria-hidden="true">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#fff"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect width="18" height="18" x="3" y="4" rx="2" />
            <path d="M16 2v4" />
            <path d="M8 2v4" />
            <path d="M3 10h18" />
            <path d="m9 16 2 2 4-4" />
          </svg>
        </span>
      }
      isOpen={true}
      onClose={onClose}
      onMinimize={onMinimize}
      defaultWidth={490}
      defaultHeight={590}
      footer={
        <button
          className={`qe-submit-btn is-expense${disabled ? ' is-disabled' : ''}`}
          type="button"
          disabled={disabled}
          onClick={() => void submit()}
        >
          {saving
            ? 'در حال پرداخت…'
            : account
              ? `پرداخت و کسر از حساب (${formatMoney(item.amount)})`
              : 'ثبت پرداخت قسط (بدون کسر از حساب)'}
        </button>
      }
    >
      <div className="sheet-body-scroll qe-body">
        {(error || insufficient) && (
          <div className="banner error qe-error-banner">
            <span className="bico">⚠️</span>
            <span>{error || 'موجودی حساب برای پرداخت این قسط کافی نیست'}</span>
          </div>
        )}

        {/* Mode-Tinted Amount Hero Card */}
        <div className={`qe-amount-card is-expense${insufficient ? ' is-over' : ''}`}>
          <div className="amount-block">
            <div className="hint">مبلغ قابل پرداخت قسط {toFaDigits(item.index)}</div>
            <div className="big">
              {formatMoney(item.amount, false)}
              <span className="cur">{unitLabel}</span>
            </div>
          </div>

          <div className="ipay-meta-row">
            <span className="ipay-meta-pill">
              مانده کل برنامه: <strong>{formatMoney(remaining)}</strong>
            </span>
            <span className="ipay-meta-pill">
              قسط <strong>{toFaDigits(item.index)}</strong> از <strong>{toFaDigits(plan.totalCount)}</strong> ({toFaDigits(paidProgress)}٪)
            </span>
          </div>
        </div>

        {/* Grouped Dashboard-Style Ledger Card */}
        <div className="qe-group-card">
          <button
            className={`qe-row${insufficient ? ' is-invalid' : ''}`}
            type="button"
            onClick={() => setPicker('account')}
          >
            <span className="qe-row-ico tone-blue" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" x2="21" y1="22" y2="22" />
                <line x1="6" x2="6" y1="18" y2="11" />
                <line x1="10" x2="10" y1="18" y2="11" />
                <line x1="14" x2="14" y1="18" y2="11" />
                <line x1="18" x2="18" y1="18" y2="11" />
                <polygon points="12 2 20 7 4 7" />
              </svg>
            </span>
            <div className="qe-row-body">
              <span className="qe-row-label">حساب پرداخت (اختیاری)</span>
              <span className="qe-row-value">
                {account?.name ?? 'بدون حساب پرداخت (کسر نشود)'}
              </span>
              <span className={`ipay-row-sub${insufficient ? ' is-danger' : ''}`}>
                {account
                  ? `موجودی قابل پرداخت: ${formatMoney(account.balance)}`
                  : 'بدون کسر از موجودی حساب ثبت می‌شود'}
              </span>
            </div>
            <svg className="qe-row-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>

          <button
            className="qe-row"
            type="button"
            onClick={() => setPicker('category')}
          >
            <span className="qe-row-ico tone-amber" aria-hidden="true">
              <span className="qe-row-emoji">{category?.icon ?? '🗓️'}</span>
            </span>
            <div className="qe-row-body">
              <span className="qe-row-label">دسته‌بندی (قابل تغییر)</span>
              <span className="qe-row-value">{category?.name ?? 'اقساط'}</span>
            </div>
            <svg className="qe-row-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>

          <div className="qe-row is-input">
            <span className="qe-row-ico tone-slate" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <path d="M14 2v6h6" />
                <path d="M16 13H8" />
                <path d="M16 17H8" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="ipay-note-input">
                توضیحات تراکنش
              </label>
              <input
                id="ipay-note-input"
                className="qe-row-input"
                value={note}
                placeholder="یادداشت پرداخت قسط…"
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>
        </div>
      </div>
    </WindowPopup>
  )
}
