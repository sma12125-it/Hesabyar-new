import { useState } from 'react'
import { useStore } from '../store/Store'
import { useExtras } from '../store/Extras'
import { applyTheme, getCurrentTheme, THEMES, type ThemeId } from '../lib/theme'
import { notifyUser } from '../lib/sync'
import { formatRial, toFaDigits } from '../lib/money'
import { AmountField } from './AmountField'
import { AppIcon } from './AppIcon'
import { SegmentedControl } from './SegmentedControl'
import type { AccountType } from '../types'

const ONBOARDING_DONE_KEY = 'hy-onboarding-completed'

export function markOnboardingDone() {
  try {
    localStorage.setItem(ONBOARDING_DONE_KEY, '1')
  } catch {}
}

export function OnboardingWizard({
  onComplete,
}: {
  onComplete: (mode: 'account' | 'demo') => void
}) {
  const { createAccount, resetDemo } = useStore()
  const { currencyUnit, setCurrencyUnit } = useExtras()

  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [theme, setTheme] = useState<ThemeId>(() => getCurrentTheme())
  const [accName, setAccName] = useState('بانک ملت — جاری')
  const [accType, setAccType] = useState<AccountType>('bank')
  const [accBalance, setAccBalance] = useState(150_000_000) // 15M Toman sample default
  const [busy, setBusy] = useState(false)

  const isToman = currencyUnit === 'IRT'
  const unitLabel = isToman ? 'تومان' : 'ریال'
  const previewVal = (rials: number) =>
    formatRial(isToman ? Math.round(rials / 10) : rials)

  function pickTheme(next: ThemeId) {
    setTheme(next)
    applyTheme(next)
  }

  async function finishWithAccount() {
    setBusy(true)
    try {
      const cleanName = accName.trim() || 'حساب اصلی'
      await createAccount({
        name: cleanName,
        type: accType,
        classification: 'cash',
        initialBalance: Math.max(0, accBalance),
      })
      markOnboardingDone()
      notifyUser('حساب شما آماده است')
      onComplete('account')
    } catch {
      notifyUser('خطا در ساخت حساب؛ می‌توانید بعداً از بخش حساب‌ها اضافه کنید.')
    } finally {
      setBusy(false)
    }
  }

  async function finishWithDemo() {
    setBusy(true)
    try {
      await resetDemo()
      markOnboardingDone()
      notifyUser('حالت دمو با داده‌های نمونه بارگذاری شد')
      onComplete('demo')
    } catch {
      notifyUser('بارگذاری داده نمونه انجام نشد')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="hy-onboard-backdrop" role="dialog" aria-modal="true" aria-label="راه‌اندازی سریع حساب‌یار">
      <div className="hy-onboard-card">
        <div className="hy-onboard-head">
          <div className="hy-onboard-brand">
            <span className="hy-header-svg-badge" aria-hidden="true">
              <AppIcon name="wallet" size={18} />
            </span>
            <div>
              <h1 className="hy-onboard-title">خوش آمدید به حساب‌یار</h1>
              <p className="hy-onboard-sub">راه‌اندازی سریع در ۳ قدم ({toFaDigits(step)} از ۳)</p>
            </div>
          </div>
          <button
            type="button"
            className="hy-onboard-skip"
            onClick={() => void finishWithDemo()}
            disabled={busy}
          >
            رد شدن (دمو)
          </button>
        </div>

        {/* Stepper Progress */}
        <div className="hy-onboard-steps" aria-hidden="true">
          {[1, 2, 3].map((idx) => (
            <span
              key={idx}
              className={`hy-onboard-step-bar${step >= idx ? ' is-active' : ''}`}
            />
          ))}
        </div>

        {/* STEP 1: Currency Unit & Theme */}
        {step === 1 ? (
          <div className="hy-onboard-body">
            <div className="hy-onboard-section">
              <label className="hy-onboard-label">۱. واحد پول نمایشی را انتخاب کنید</label>
              <SegmentedControl
                ariaLabel="انتخاب واحد پول"
                fullWidth
                value={currencyUnit}
                onChange={(u) => void setCurrencyUnit(u)}
                options={[
                  { value: 'IRT', label: 'تومان (رایج و سریع)' },
                  { value: 'IRR', label: 'ریال (رسمی بانکی)' },
                ]}
              />
              <p className="hy-onboard-hint">
                هر زمان در تنظیمات یا داخل خود کادر مبلغ می‌توانید واحد را عوض کنید.
              </p>
            </div>

            <div className="hy-onboard-section">
              <label className="hy-onboard-label">۲. ظاهر موردعلاقه شما</label>
              <div className="hy-onboard-themes">
                {THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`hy-onboard-theme-btn${theme === t.id ? ' is-active' : ''}`}
                    onClick={() => pickTheme(t.id)}
                  >
                    <AppIcon name={t.iconName} size={18} />
                    <span>
                      {t.id === 'dark-obsidian'
                        ? 'تیره'
                        : t.id === 'minimal-paper'
                          ? 'مینیمال کاغذی'
                          : t.id === 'glass'
                            ? 'شیشه‌ای و آئورا'
                            : 'زمرد سلطنتی و طلا'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {/* STEP 2: Create First Account */}
        {step === 2 ? (
          <div className="hy-onboard-body">
            <div className="hy-onboard-section">
              <label className="hy-onboard-label" htmlFor="onb-acc-name">
                نام اولین حساب یا کیف پول
              </label>
              <input
                id="onb-acc-name"
                type="text"
                className="field-input"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="مثال: بانک ملت، بلو، کیف نقدی"
              />
            </div>

            <div className="hy-onboard-section">
              <label className="hy-onboard-label">نوع حساب</label>
              <SegmentedControl
                ariaLabel="نوع حساب"
                fullWidth
                value={accType}
                onChange={(next) => setAccType(next)}
                options={[
                  { value: 'bank', label: 'حساب بانکی', icon: 'bank' },
                  { value: 'cash', label: 'کیف نقدی', icon: 'wallet' },
                ]}
              />
            </div>

            <div className="hy-onboard-section">
              <label className="hy-onboard-label">موجودی اولیه</label>
              <AmountField
                variant="field"
                value={accBalance}
                onChange={setAccBalance}
                showQuickTools
              />
            </div>
          </div>
        ) : null}

        {/* STEP 3: Sample Dashboard Preview */}
        {step === 3 ? (
          <div className="hy-onboard-body">
            <p className="hy-onboard-hint" style={{ marginTop: 0 }}>
              نمایی از داشبورد مالی شما با واحد <strong>{unitLabel}</strong>:
            </p>
            <div className="hy-onboard-preview-dash">
              <div className="hy-onboard-preview-top">
                <div>
                  <span className="hy-onboard-prev-label">موجودی کل</span>
                  <div className="hy-onboard-prev-total tabular-nums">
                    {previewVal(accBalance > 0 ? accBalance : 150_000_000)}{' '}
                    <small>{unitLabel}</small>
                  </div>
                </div>
                <span className="hy-onboard-prev-badge">
                  <AppIcon name="trendingUp" size={14} />
                  <span>مازاد ماه</span>
                </span>
              </div>

              <div className="hy-onboard-prev-grid">
                <div className="hy-onboard-prev-kpi is-in">
                  <span>درآمد ماه</span>
                  <strong className="tabular-nums">+{previewVal(185_000_000)}</strong>
                </div>
                <div className="hy-onboard-prev-kpi is-out">
                  <span>هزینه ماه</span>
                  <strong className="tabular-nums">−{previewVal(74_500_000)}</strong>
                </div>
              </div>

              <div className="hy-onboard-prev-row">
                <span className="hy-onboard-prev-row-lead">
                  <AppIcon name="calendar" size={14} />
                  <span>قسط پیش‌رو: وام خودرو</span>
                </span>
                <strong className="tabular-nums">{previewVal(8_500_000)} {unitLabel}</strong>
              </div>
              <div className="hy-onboard-prev-row">
                <span className="hy-onboard-prev-row-lead">
                  <AppIcon name="bank" size={14} />
                  <span>{accName.trim() || 'حساب اصلی'}</span>
                </span>
                <strong className="tabular-nums">{previewVal(accBalance)} {unitLabel}</strong>
              </div>
            </div>
          </div>
        ) : null}

        {/* Footer Actions */}
        <div className="hy-onboard-footer">
          {step > 1 ? (
            <button
              type="button"
              className="hy-btn-neutral"
              disabled={busy}
              onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
            >
              <AppIcon name="chevronRight" size={16} />
              <span>قبلی</span>
            </button>
          ) : (
            <div />
          )}

          {step < 3 ? (
            <button
              type="button"
              className="hy-btn-primary"
              disabled={busy}
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
            >
              <span>ادامه</span>
              <AppIcon name="chevronLeft" size={16} />
            </button>
          ) : (
            <div className="hy-onboard-final-actions">
              <button
                type="button"
                className="hy-btn-neutral"
                disabled={busy}
                onClick={() => void finishWithDemo()}
              >
                <AppIcon name="play" size={15} />
                <span>داشبورد دمو</span>
              </button>
              <button
                type="button"
                className="hy-btn-primary"
                disabled={busy}
                onClick={() => void finishWithAccount()}
              >
                <AppIcon name="check" size={16} />
                <span>{busy ? 'در حال آماده‌سازی…' : 'شروع با حساب من'}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
