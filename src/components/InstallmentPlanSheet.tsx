import { useMemo, useState } from 'react'
import { INSTALLMENT_CATEGORY_ID, categoriesFor, getCategory } from '../lib/categories'
import { formatPersianDateFull } from '../lib/dates'
import { DateField } from './DateField'
import { WindowPopup } from './WindowPopup'
import { todayIso } from '../lib/iso'
import { tryLoanSchedule } from '../lib/loan'
import { parseDecimalInput, parseRialInput, toFaDigits } from '../lib/money'
import { planHasPayment, validatePlanInput, validatePlanUpdate } from '../lib/installments'
import { useScrollFocusedIntoView } from '../lib/keyboardInset'
import { notifyUser } from '../lib/sync'
import { useExtras } from '../store/Extras'
import { useStore } from '../store/Store'
import { AmountField } from './AmountField'
import { PickerSheet } from './PickerSheet'
import { AppIcon } from './AppIcon'
import type { InstallmentPlan, InstallmentPlanKind } from '../types'

export function InstallmentPlanSheet({
  plan,
  onClose,
  onMinimize,
}: {
  plan?: InstallmentPlan
  onClose: () => void
  onMinimize?: () => void
}) {
  const { activeAccounts, items, plans, customCategories, createInstallmentPlan, updateInstallmentPlan, deleteInstallmentPlan } = useStore()
  const { formatMoney, unitLabel } = useExtras()
  const planItems = items.filter((i) => i.planId === plan?.id)
  const locked = Boolean(plan && planHasPayment(planItems))
  const [kind, setKind] = useState<InstallmentPlanKind>(plan?.kind ?? 'fixed')
  const [name, setName] = useState(plan?.name ?? '')
  const [amount, setAmount] = useState(plan && plan.kind !== 'loan' ? plan.installmentAmount : 0)
  const [principal, setPrincipal] = useState(plan?.principal ?? 0)
  const [rateRaw, setRateRaw] = useState(plan?.annualRatePercent != null ? String(plan.annualRatePercent) : '')
  const [countRaw, setCountRaw] = useState(plan ? String(plan.totalCount) : '')
  const [startDate, setStartDate] = useState(plan?.startDate ?? todayIso())
  const [accountId, setAccountId] = useState(plan?.defaultAccountId ?? '')
  const [categoryId, setCategoryId] = useState<string>(plan?.categoryId ?? INSTALLMENT_CATEGORY_ID)
  const [picker, setPicker] = useState<'account' | 'category' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useScrollFocusedIntoView()

  const account = activeAccounts.find((a) => a.id === accountId)
  const rate = parseDecimalInput(rateRaw)
  const count = parseRialInput(countRaw)
  const currentCategory = getCategory(categoryId, customCategories) || getCategory(INSTALLMENT_CATEGORY_ID)
  const activeCount = plans.filter((p) => p.status === 'active').length

  const schedule = useMemo(
    () => (kind === 'loan' && principal > 0 && count > 0 ? tryLoanSchedule(principal, rate, count) : null),
    [kind, principal, rate, count],
  )

  async function save() {
    setError(null)
    setSaving(true)
    try {
      if (plan) {
        await updateInstallmentPlan(plan.id, {
          name,
          defaultAccountId: accountId || undefined,
          ...(locked
            ? {}
            : kind === 'loan'
              ? {
                  kind: 'loan',
                  principal,
                  annualRatePercent: rate,
                  totalCount: count,
                  startDate,
                  installmentAmount: schedule?.monthlyPayment ?? 1,
                }
              : { kind: 'fixed', installmentAmount: amount, totalCount: count, startDate, principal: undefined, annualRatePercent: undefined }),
        })
      } else if (kind === 'loan') {
        await createInstallmentPlan({
          name,
          kind: 'loan',
          principal,
          annualRatePercent: rate,
          installmentAmount: schedule?.monthlyPayment ?? 1,
          totalCount: count,
          startDate,
          defaultAccountId: accountId || undefined,
        })
      } else {
        await createInstallmentPlan({
          name,
          kind: 'fixed',
          installmentAmount: amount,
          totalCount: count,
          startDate,
          defaultAccountId: accountId || undefined,
        })
      }
      notifyUser(plan ? 'برنامه اقساط به‌روزرسانی شد' : 'برنامه جدید اقساط ساخته شد')
      onClose()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ذخیره نشد'
      setError(message)
      notifyUser(message)
    } finally {
      setSaving(false)
    }
  }

  async function convertToDebt() {
    setPicker(null)
    if (plan) {
      await deleteInstallmentPlan(plan.id)
    }
    notifyUser('برنامه از اقساط حذف و به بخش بدهی‌ها منتقل شد')
    onClose()
    window.dispatchEvent(
      new CustomEvent('hy-open-debt-sheet', {
        detail: {
          amount: kind === 'loan' ? principal : (amount * (count || 1) || amount),
          party: name,
        },
      }),
    )
  }

  if (picker === 'account') {
    return (
      <PickerSheet title="حساب پرداخت (اختیاری)" onClose={() => setPicker(null)}>
        <button
          type="button"
          className={`option-item lg-row${!accountId ? ' active' : ''}`}
          onClick={() => {
            setAccountId('')
            setPicker(null)
          }}
        >
          <span className="oico">✕</span>
          <div>
            <div className="otitle">بدون حساب پرداخت (کسر نشود)</div>
            <div className="osub">در صورت عدم انتخاب حساب، هنگام پرداخت قسط از موجودی حسابی کسر نمی‌شود</div>
          </div>
        </button>
        {activeAccounts.map((a) => (
          <button
            key={a.id}
            type="button"
            className={`option-item lg-row${a.id === accountId ? ' active' : ''}`}
            onClick={() => {
              setAccountId(a.id)
              setPicker(null)
            }}
          >
            <span className="oico">🏦</span>
            <div>
              <div className="otitle">{a.name}</div>
              <div className="osub">{formatMoney(a.balance)}</div>
            </div>
          </button>
        ))}
      </PickerSheet>
    )
  }

  if (picker === 'category') {
    const expenseCats = categoriesFor('expense', customCategories)
    return (
      <PickerSheet title="انتخاب دسته‌بندی" onClose={() => setPicker(null)}>
        <button
          type="button"
          className="option-item lg-row"
          style={{ background: 'rgba(59, 130, 246, 0.12)', border: '1px solid rgba(59, 130, 246, 0.3)' }}
          onClick={() => void convertToDebt()}
        >
          <span className="oico">🤝</span>
          <div>
            <div className="otitle" style={{ color: '#2563eb', fontWeight: 700 }}>
              ثبت در بخش بدهی و قرض (غیر اقساطی)
            </div>
            <div className="osub">انتقال این مبلغ به بخش مجزای بدهی و مطالبات و حذف از اقساط</div>
          </div>
        </button>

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
              {cat.id === 'installments' ? <div className="osub">پیش‌فرض اقساط و وام</div> : null}
            </div>
          </button>
        ))}
      </PickerSheet>
    )
  }

  const lastDiffers = Boolean(schedule && schedule.amounts[0] !== schedule.amounts[schedule.amounts.length - 1])
  const invalid = locked
    ? validatePlanUpdate({ name, defaultAccountId: accountId || undefined }, planItems, activeAccounts)
    : validatePlanInput(
        {
          name,
          installmentAmount: kind === 'loan' ? (schedule?.monthlyPayment ?? 0) : amount,
          totalCount: count,
          startDate,
          defaultAccountId: accountId || undefined,
          kind,
          principal: kind === 'loan' ? principal : undefined,
          annualRatePercent: kind === 'loan' ? rate : undefined,
        },
        activeAccounts,
      )
  const ctaDisabled = saving || Boolean(invalid)

  return (
    <WindowPopup
      title={plan ? 'ویرایش برنامه اقساط' : 'برنامه جدید اقساط و وام'}
      subtitle={plan ? plan.name : `${toFaDigits(activeCount)} برنامه فعال در حال حاضر`}
      icon="🗓️"
      isOpen={true}
      onClose={onClose}
      onMinimize={onMinimize}
      defaultWidth={520}
      defaultHeight={680}
      footer={
        <button
          className="cta-confirm"
          type="button"
          disabled={ctaDisabled}
          onClick={() => void save()}
          style={{ width: '100%' }}
        >
          {saving ? 'در حال ذخیره…' : plan ? 'ذخیره تغییرات' : 'ذخیره برنامه اقساط'}
        </button>
      }
    >
      <div className="sheet-body-scroll qe-body">
        {error ? (
          <div className="banner error qe-error-banner">
            <span className="bico">⚠️</span>
            <span>{error}</span>
          </div>
        ) : null}

        {/* Quick switch to lump-sum debt */}
        {!plan ? (
          <div className="ins-callout-row">
            <span>قرض یا بدهی یکجاست؟</span>
            <button
              type="button"
              className="ins-callout-btn"
              onClick={() => void convertToDebt()}
            >
              ثبت در بدهی و طلب ←
            </button>
          </div>
        ) : null}

        {locked ? (
          <div className="ins-lock-note">
            پس از اولین پرداخت، فقط نام و حساب پرداخت قابل ویرایش است.
          </div>
        ) : null}

        {/* Plan Kind Segmented Toggle */}
        {!locked ? (
          <div className="qe-seg" role="tablist" aria-label="نوع برنامه">
            <div className={`qe-seg-thumb is-teal${kind === 'loan' ? ' is-left' : ''}`} aria-hidden="true" />
            <button
              className={`qe-seg-btn${kind === 'fixed' ? ' active is-teal' : ''}`}
              type="button"
              onClick={() => setKind('fixed')}
            >
              قسط ثابت
            </button>
            <button
              className={`qe-seg-btn${kind === 'loan' ? ' active is-teal' : ''}`}
              type="button"
              onClick={() => setKind('loan')}
            >
              وام بانکی
            </button>
          </div>
        ) : null}

        {/* Hero Amount Card */}
        {!locked ? (
          <div className={`qe-amount-card ${kind === 'loan' ? 'is-transfer' : 'is-income'}`}>
            <AmountField
              variant="hero"
              value={kind === 'loan' ? principal : amount}
              onChange={kind === 'loan' ? setPrincipal : setAmount}
              caret={kind === 'loan' ? 'transfer' : 'income'}
              hint={kind === 'loan' ? 'مبلغ اصل وام (به ریال)' : 'مبلغ هر قسط (به ریال)'}
              ariaLabel={kind === 'loan' ? 'مبلغ اصل وام به ریال' : 'مبلغ هر قسط به ریال'}
            />
          </div>
        ) : (
          <div className="ins-locked-hero">
            <span>{kind === 'loan' ? 'قسط ماهانه' : 'مبلغ هر قسط'}</span>
            <strong>{formatMoney(plan?.installmentAmount ?? amount, false)} <small>{unitLabel}</small></strong>
          </div>
        )}

        {/* Primary Plan Details Ledger Card */}
        <div className="qe-group-card">
          <div className="qe-row is-input">
            <span className="qe-row-ico tone-amber" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="ip-name-input">نام برنامه</label>
              <input
                id="ip-name-input"
                className="qe-note-input"
                placeholder="مثلاً قسط لپ‌تاپ، وام مسکن…"
                value={name}
                autoFocus
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          </div>

          <div className={kind === 'loan' && !locked ? 'ins-split-row' : 'qe-row is-input'}>
            {kind === 'loan' && !locked ? (
              <>
                <div className="ins-split-cell">
                  <label className="qe-row-label" htmlFor="ip-rate-input">نرخ سود سالانه (٪)</label>
                  <input
                    id="ip-rate-input"
                    className="qe-note-input"
                    inputMode="decimal"
                    dir="ltr"
                    placeholder="18"
                    value={rateRaw}
                    onChange={(e) => setRateRaw(e.target.value)}
                  />
                </div>
                <div className="ins-split-cell">
                  <label className="qe-row-label" htmlFor="ip-count-input">مدت بازپرداخت (ماه)</label>
                  <input
                    id="ip-count-input"
                    className="qe-note-input"
                    inputMode="numeric"
                    dir="ltr"
                    placeholder="12"
                    value={countRaw}
                    onChange={(e) => setCountRaw(e.target.value)}
                  />
                </div>
              </>
            ) : (
              <>
                <span className="qe-row-ico tone-violet" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18" />
                  </svg>
                </span>
                <div className="qe-row-body">
                  <label className="qe-row-label" htmlFor="ip-count-fixed">
                    {kind === 'loan' ? 'مدت (ماه)' : 'تعداد اقساط'}
                  </label>
                  {locked ? (
                    <div className="ins-readonly-val">{toFaDigits(count)} قسط</div>
                  ) : (
                    <input
                      id="ip-count-fixed"
                      className="qe-note-input"
                      inputMode="numeric"
                      dir="ltr"
                      placeholder="12"
                      value={countRaw}
                      onChange={(e) => setCountRaw(e.target.value)}
                    />
                  )}
                </div>
                {locked ? <span className="readonly-tag">قفل</span> : null}
              </>
            )}
          </div>

          <div className="qe-row is-date">
            <span className="qe-row-ico tone-blue" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="3" />
                <path d="M16 2v4M8 2v4M3 10h18" />
              </svg>
            </span>
            <div className="qe-row-body">
              <span className="qe-row-label">تاریخ شروع</span>
              {locked ? (
                <div className="ins-readonly-val">{formatPersianDateFull(startDate)}</div>
              ) : (
                <DateField label="تاریخ شروع" value={startDate} onChange={setStartDate} variant="ledger" />
              )}
            </div>
            {locked ? <span className="readonly-tag">قفل</span> : null}
          </div>
        </div>

        {/* Account & Category Ledger Card */}
        <div className="qe-group-card">
          <button className="qe-row" type="button" onClick={() => setPicker('account')}>
            <span className="qe-row-ico tone-teal" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 21h18" />
                <path d="M5 21V7l7-4 7 4v14" />
                <path d="M9 9h1M14 9h1M9 13h1M14 13h1" />
              </svg>
            </span>
            <div className="qe-row-body">
              <span className="qe-row-label">حساب پرداخت (اختیاری)</span>
              <strong className={account ? 'qe-row-val' : 'qe-row-val is-muted'}>
                {account?.name ?? 'بدون کسر خودکار از حساب'}
              </strong>
            </div>
            <span className="qe-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
          </button>

          <button className="qe-row" type="button" onClick={() => setPicker('category')}>
            <span className="qe-row-ico tone-emerald" aria-hidden="true">
              <span style={{ fontSize: 15, lineHeight: 1 }}>{currentCategory?.icon ?? '🗓️'}</span>
            </span>
            <div className="qe-row-body">
              <span className="qe-row-label">دسته‌بندی</span>
              <strong className="qe-row-val">{currentCategory?.name ?? 'اقساط'}</strong>
            </div>
            <span className="qe-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
          </button>
        </div>

        {/* Loan calculation preview */}
        {schedule ? (
          <div className="ins-loan-preview">
            <div className="ins-loan-stat">
              <strong>{formatMoney(schedule.monthlyPayment)}</strong>
              <span>قسط ماهانه</span>
            </div>
            <div className="ins-loan-stat">
              <strong>{formatMoney(schedule.totalInterest)}</strong>
              <span>مجموع سود</span>
            </div>
            <div className="ins-loan-stat">
              <strong>{formatMoney(schedule.totalRepayment)}</strong>
              <span>کل بازپرداخت</span>
            </div>
          </div>
        ) : null}

        {lastDiffers ? (
          <p className="ins-hint-line" style={{ textAlign: 'center', margin: 0 }}>
            قسط آخر برای گرد کردن ریال ممکن است کمی متفاوت باشد | {toFaDigits(schedule!.months)} قسط
          </p>
        ) : null}
      </div>
    </WindowPopup>
  )
}
