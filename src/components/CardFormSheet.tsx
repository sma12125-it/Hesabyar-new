import { useState } from 'react'
import { toJalaali } from '../lib/jalaali'
import { validateCard } from '../lib/vault'
import { digitsOnly, toFaDigits } from '../lib/money'
import { notifyUser } from '../lib/sync'
import { useExtras } from '../store/Extras'
import { detectBankFromPan } from '../lib/bankDetector'
import { BankCardFace, formatCardBankLabel } from './BankCardFace'
import { WindowPopup } from './WindowPopup'
import type { AccountClassification, BankCard } from '../types'

const COLOR_PALETTES = [
  {
    name: 'کلاسیک و لوکس',
    colors: [
      'linear-gradient(135deg, #0f766e 0%, #115e59 48%, #1e1b4b 100%)',
      'linear-gradient(135deg, #1d4ed8 0%, #1e3a8a 50%, #0f172a 100%)',
      'linear-gradient(135deg, #b45309 0%, #9a3412 50%, #7c2d12 100%)',
      'linear-gradient(135deg, #be123c 0%, #9f1239 48%, #4c0519 100%)',
      'linear-gradient(135deg, #6d28d9 0%, #4c1d95 50%, #1e1b4b 100%)',
      'linear-gradient(135deg, #0f172a 0%, #334155 100%)',
    ],
  },
  {
    name: 'مدرن و نئونی',
    colors: [
      'linear-gradient(135deg, #06b6d4 0%, #3b82f6 50%, #6366f1 100%)',
      'linear-gradient(135deg, #ec4899 0%, #8b5cf6 50%, #3b82f6 100%)',
      'linear-gradient(135deg, #10b981 0%, #059669 50%, #047857 100%)',
      'linear-gradient(135deg, #f59e0b 0%, #d97706 50%, #b45309 100%)',
      'linear-gradient(135deg, #f43f5e 0%, #e11d48 50%, #be123c 100%)',
      'linear-gradient(135deg, #8b5cf6 0%, #6d28d9 50%, #4c1d95 100%)',
    ],
  },
  {
    name: 'مات و مینی‌مال',
    colors: [
      'linear-gradient(135deg, #18181b 0%, #27272a 100%)',
      'linear-gradient(135deg, #334155 0%, #1e293b 100%)',
      'linear-gradient(135deg, #1e3a5f 0%, #0f172a 100%)',
      'linear-gradient(135deg, #14532d 0%, #052e16 100%)',
      'linear-gradient(135deg, #701a75 0%, #4a044e 100%)',
      'linear-gradient(135deg, #78350f 0%, #451a03 100%)',
    ],
  },
]

const ALL_PRESET_COLORS = COLOR_PALETTES.flatMap((p) => p.colors)

const CLASSIFICATIONS: Array<{ id: AccountClassification; label: string; dot: string }> = [
  { id: 'cash', label: 'نقدی و جاری', dot: '#0d9488' },
  { id: 'credit', label: 'اعتباری / خرید', dot: '#2563eb' },
  { id: 'investment', label: 'پس‌انداز / سرمایه', dot: '#7c3aed' },
]

export const IRAN_BANKS = [
  'بانک ملی ایران',
  'بانک سپه',
  'بانک ملت',
  'بانک تجارت',
  'بانک صادرات',
  'بانک کشاورزی',
  'بانک مسکن',
  'بانک رفاه کارگران',
  'پست بانک',
  'بانک پاسارگاد',
  'بانک پارسیان',
  'بانک اقتصاد نوین',
  'بانک سامان',
  'بانک سرمایه',
  'بانک سینا',
  'بانک کارآفرین',
  'بانک شهر',
  'بانک دی',
  'بانک آینده',
  'بانک گردشگری',
  'بانک ایران زمین',
  'بانک خاورمیانه',
  'بانک قرض‌الحسنه مهر ایران',
  'بانک قرض‌الحسنه رسالت',
]

function groupPan(raw: string): string {
  const digits = digitsOnly(raw).slice(0, 16)
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim()
}

const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'))
const today = new Date()
const jalaliYear = toJalaali(today.getFullYear(), today.getMonth() + 1, today.getDate()).jy
const years = Array.from({ length: 12 }, (_, i) => ({
  value: String((jalaliYear + i) % 100).padStart(2, '0'),
  label: String(jalaliYear + i),
}))

export function CardFormSheet({
  card,
  onClose,
  onMinimize,
}: {
  card?: BankCard
  onClose: () => void
  onMinimize?: () => void
}) {
  const { saveCard } = useExtras()
  const known = card ? IRAN_BANKS.includes(card.bankName) : true
  const [bankChoice, setBankChoice] = useState(card ? (known ? card.bankName : 'سایر') : IRAN_BANKS[0]!)
  const [customBank, setCustomBank] = useState(card && !known ? card.bankName : '')
  const [title, setTitle] = useState(card?.title ?? '')
  const [holder, setHolder] = useState(card?.holder ?? '')
  const [pan, setPan] = useState(card ? groupPan(card.pan) : '')
  const [accountNumber, setAccountNumber] = useState(card?.accountNumber ?? '')
  const [smsSendersInput, setSmsSendersInput] = useState(card?.smsSenders?.join('، ') ?? '')
  const [classification, setClassification] = useState<AccountClassification>(card?.classification ?? 'cash')
  const [month, setMonth] = useState(card?.expiry.slice(0, 2) || months[0]!)
  const [year, setYear] = useState(card?.expiry.slice(3, 5) || years[0]!.value)
  const [cvv, setCvv] = useState(card?.cvv ?? '')
  const [shebaDigits, setShebaDigits] = useState(card?.sheba.replace(/^IR/i, '') ?? '')
  const [color, setColor] = useState(card?.color || ALL_PRESET_COLORS[0]!)
  const [activePaletteIndex, setActivePaletteIndex] = useState(0)
  const [showCustomBuilder, setShowCustomBuilder] = useState(false)
  const [customStart, setCustomStart] = useState('#0f766e')
  const [customEnd, setCustomEnd] = useState('#1e1b4b')
  const [customAngle, setCustomAngle] = useState(135)
  const [error, setError] = useState<string | null>(null)
  const bankName = bankChoice === 'سایر' ? customBank : bankChoice

  function onPanChange(rawVal: string) {
    const formatted = groupPan(rawVal)
    setPan(formatted)
    const detected = detectBankFromPan(formatted)
    if (detected) {
      if (IRAN_BANKS.includes(detected.name)) {
        setBankChoice(detected.name)
      } else {
        setBankChoice('سایر')
        setCustomBank(detected.name)
      }
      setColor(detected.color)
    }
  }

  async function save() {
    const expiry = `${month}/${year}`
    const sheba = shebaDigits ? `IR${shebaDigits}` : ''
    const problem = validateCard({ bankName, holder, pan, expiry, cvv })
    if (problem) {
      setError(problem)
      return
    }
    if (sheba && !/^IR\d{24}$/.test(sheba)) {
      setError('شبا بعد از IR باید ۲۴ رقم باشد')
      return
    }
    try {
      const smsSenders = smsSendersInput
        .split(/[,،\s]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
      await saveCard({
        id: card?.id,
        bankName,
        title: title.trim() || undefined,
        holder,
        pan: digitsOnly(pan),
        expiry,
        cvv,
        sheba,
        note: card?.note ?? '',
        color,
        accountNumber: accountNumber.trim() || undefined,
        smsSenders: smsSenders.length > 0 ? smsSenders : undefined,
        classification,
      })
      onClose()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'کارت ذخیره نشد'
      setError(message)
      notifyUser(message)
    }
  }

  const previewCard: BankCard = {
    id: card?.id ?? 'preview',
    bankName: bankName.trim() || 'نام بانک',
    title: title.trim() || undefined,
    holder: holder.trim() || 'نام صاحب کارت',
    pan: digitsOnly(pan).padEnd(16, '•'),
    expiry: `${month}/${year}`,
    cvv: cvv || '•••',
    sheba: shebaDigits ? `IR${shebaDigits}` : '',
    note: '',
    color,
    classification,
    accountNumber: accountNumber.trim() || undefined,
    createdAt: card?.createdAt ?? 0,
  }

  const popupSubtitleBase = bankChoice !== 'سایر' ? bankChoice : bankName.trim()
  const popupSubtitle = popupSubtitleBase ? formatCardBankLabel(popupSubtitleBase, title) : title.trim() || undefined

  return (
    <WindowPopup
      title={card ? 'ویرایش کارت بانکی' : 'کارت بانکی جدید'}
      subtitle={popupSubtitle}
      icon="card"
      iconNode={
        <span className="qe-head-badge is-income" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="5" width="20" height="14" rx="2.5" />
            <path d="M2 10h20" />
          </svg>
        </span>
      }
      isOpen={true}
      onClose={onClose}
      onMinimize={onMinimize}
      defaultWidth={520}
      defaultHeight={680}
      footer={
        <button
          className="qe-submit-btn is-income"
          type="button"
          onClick={() => void save()}
        >
          {card ? 'ذخیره تغییرات' : 'ثبت کارت'}
        </button>
      }
    >
      <div className="sheet-body-scroll qe-body">
        {/* Live Card Preview */}
        <div className="cf-preview-wrap">
          <BankCardFace card={previewCard} revealed={digitsOnly(pan).length > 0} />
        </div>

        {error ? (
          <div className="banner error qe-error-banner">
            <span className="bico">⚠️</span>
            <span>{error}</span>
          </div>
        ) : null}

        {/* Classification selector matching AccountFormSheet */}
        <div className="qe-group-card af-options-card">
          <div className="af-option-group">
            <span className="qe-row-label">دسته‌بندی کارت و حساب</span>
            <div className="af-class-grid" role="tablist" aria-label="دسته‌بندی کارت و حساب">
              {CLASSIFICATIONS.map((c) => {
                const active = classification === c.id
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`af-class-btn${active ? ' active' : ''}`}
                    onClick={() => setClassification(c.id)}
                  >
                    <span className="af-class-dot" style={{ background: c.dot }} aria-hidden="true" />
                    <span>{c.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Grouped Bank & Card Identity Card */}
        <div className="qe-group-card">
          <div className="qe-row is-input">
            <span className="qe-row-ico tone-teal" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="cf-bank-select">بانک</label>
              <select
                id="cf-bank-select"
                className="cf-select"
                value={bankChoice}
                onChange={(e) => setBankChoice(e.target.value)}
              >
                {IRAN_BANKS.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
                <option value="سایر">سایر</option>
              </select>
            </div>
          </div>

          {bankChoice === 'سایر' ? (
            <div className="qe-row is-input">
              <span className="qe-row-ico tone-amber" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                </svg>
              </span>
              <div className="qe-row-body">
                <label className="qe-row-label" htmlFor="cf-custom-bank">نام بانک</label>
                <input
                  id="cf-custom-bank"
                  className="qe-note-input"
                  placeholder="نام بانک را بنویسید…"
                  value={customBank}
                  onChange={(e) => setCustomBank(e.target.value)}
                />
              </div>
            </div>
          ) : null}

          <div className="qe-row is-input">
            <span className="qe-row-ico tone-emerald" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="cf-title">عنوان (اختیاری)</label>
              <input
                id="cf-title"
                className="qe-note-input"
                placeholder="مثال: حقوق، پس‌انداز، منزل…"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
          </div>

          <div className="qe-row is-input">
            <span className="qe-row-ico tone-slate" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="8" r="4" />
                <path d="M4 21v-1a6 6 0 0 1 12 0v1" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="cf-holder">صاحب کارت</label>
              <input
                id="cf-holder"
                className="qe-note-input"
                placeholder="نام و نام خانوادگی روی کارت…"
                value={holder}
                onChange={(e) => setHolder(e.target.value)}
              />
            </div>
          </div>

          <div className="qe-row is-input">
            <span className="qe-row-ico tone-blue" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="5" width="20" height="14" rx="2.5" />
                <path d="M2 10h20" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="cf-pan">شماره کارت ۱۶ رقمی</label>
              <input
                id="cf-pan"
                className="qe-note-input tabular-nums"
                inputMode="numeric"
                placeholder="1234 5678 9012 3456"
                dir="ltr"
                value={pan}
                onChange={(e) => onPanChange(e.target.value)}
              />
            </div>
          </div>

          <div className="qe-row is-input">
            <span className="qe-row-ico tone-violet" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="cf-accno">شماره حساب بانکی (اختیاری)</label>
              <input
                id="cf-accno"
                className="qe-note-input tabular-nums"
                inputMode="numeric"
                placeholder="مثال: 1029384756"
                dir="ltr"
                value={accountNumber}
                onChange={(e) => setAccountNumber(digitsOnly(e.target.value))}
              />
            </div>
          </div>

          <div className="qe-row is-input">
            <span className="qe-row-ico tone-amber" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <rect x="5" y="2" width="14" height="20" rx="2.5" />
                <path d="M12 18h.01" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="cf-sms">شماره‌های پیامک بانکی (اختیاری)</label>
              <input
                id="cf-sms"
                className="qe-note-input"
                placeholder="20004000, 9820004000"
                dir="ltr"
                value={smsSendersInput}
                onChange={(e) => setSmsSendersInput(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Grouped Expiry, CVV & Sheba Card */}
        <div className="qe-group-card cf-security-card">
          <div className="cf-sec-grid">
            <div className="cf-mini-field">
              <label className="qe-row-label" htmlFor="cf-month">ماه انقضا</label>
              <select
                id="cf-month"
                className="cf-box-input tabular-nums"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              >
                {months.map((item) => (
                  <option key={item} value={item}>{toFaDigits(item)}</option>
                ))}
              </select>
            </div>

            <div className="cf-mini-field">
              <label className="qe-row-label" htmlFor="cf-year">سال شمسی</label>
              <select
                id="cf-year"
                className="cf-box-input tabular-nums"
                value={year}
                onChange={(e) => setYear(e.target.value)}
              >
                {years.map((item) => (
                  <option key={item.label} value={item.value}>{toFaDigits(item.label)}</option>
                ))}
              </select>
            </div>

            <div className="cf-mini-field">
              <label className="qe-row-label" htmlFor="cf-cvv">CVV</label>
              <input
                id="cf-cvv"
                className="cf-box-input tabular-nums"
                inputMode="numeric"
                dir="ltr"
                placeholder="•••"
                value={cvv}
                onChange={(e) => setCvv(digitsOnly(e.target.value).slice(0, 4))}
              />
            </div>
          </div>

          <div className="cf-sheba-wrap">
            <div className="cf-sheba-head">
              <label className="qe-row-label" htmlFor="cf-sheba">شماره شبا (اختیاری)</label>
              <span className="cf-sheba-count">{toFaDigits(shebaDigits.length)} / ۲۴</span>
            </div>
            <div className="cf-sheba-box" dir="ltr">
              <span className="cf-sheba-prefix">IR</span>
              <input
                id="cf-sheba"
                className="cf-sheba-input tabular-nums"
                inputMode="numeric"
                placeholder="24 digit IBAN number"
                dir="ltr"
                value={shebaDigits}
                onChange={(e) => setShebaDigits(digitsOnly(e.target.value).slice(0, 24))}
              />
            </div>
          </div>
        </div>

        {/* Palette & Custom Gradient Card */}
        <div className="qe-group-card cf-palette-card">
          <div className="cf-pal-head">
            <span className="cf-pal-title">رنگ و ظاهر کارت</span>
            <button
              type="button"
              className={`qe-inline-btn is-sm${showCustomBuilder ? ' is-active' : ''}`}
              onClick={() => setShowCustomBuilder((v) => !v)}
            >
              {showCustomBuilder ? 'بستن رنگ دلخواه' : 'رنگ دلخواه'}
            </button>
          </div>

          <div className="cf-pal-tabs" role="tablist" aria-label="پالت رنگ کارت">
            {COLOR_PALETTES.map((pal, idx) => (
              <button
                key={pal.name}
                type="button"
                role="tab"
                aria-selected={activePaletteIndex === idx}
                className={`cf-pal-tab${activePaletteIndex === idx ? ' active' : ''}`}
                onClick={() => setActivePaletteIndex(idx)}
              >
                {pal.name}
              </button>
            ))}
          </div>

          <div className="cf-swatch-row" aria-label="رنگ کارت">
            {COLOR_PALETTES[activePaletteIndex]!.colors.map((item) => (
              <button
                key={item}
                type="button"
                className={`cf-swatch${color === item ? ' on' : ''}`}
                style={{ background: item }}
                onClick={() => setColor(item)}
                title="انتخاب رنگ"
                aria-label="انتخاب رنگ کارت"
              />
            ))}
          </div>

          {showCustomBuilder ? (
            <div className="cf-custom-box">
              <div className="cf-custom-colors">
                <label className="cf-color-pick">
                  <span>رنگ شروع</span>
                  <div className="cf-color-chip">
                    <input
                      type="color"
                      value={customStart}
                      onChange={(e) => {
                        const val = e.target.value
                        setCustomStart(val)
                        setColor(`linear-gradient(${customAngle}deg, ${val} 0%, ${customEnd} 100%)`)
                      }}
                    />
                    <span dir="ltr">{customStart}</span>
                  </div>
                </label>

                <label className="cf-color-pick">
                  <span>رنگ پایان</span>
                  <div className="cf-color-chip">
                    <input
                      type="color"
                      value={customEnd}
                      onChange={(e) => {
                        const val = e.target.value
                        setCustomEnd(val)
                        setColor(`linear-gradient(${customAngle}deg, ${customStart} 0%, ${val} 100%)`)
                      }}
                    />
                    <span dir="ltr">{customEnd}</span>
                  </div>
                </label>
              </div>

              <div className="cf-angle-row">
                <span>زاویه تابش</span>
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={15}
                  value={customAngle}
                  onChange={(e) => {
                    const angle = Number(e.target.value)
                    setCustomAngle(angle)
                    setColor(`linear-gradient(${angle}deg, ${customStart} 0%, ${customEnd} 100%)`)
                  }}
                />
                <span dir="ltr" className="tabular-nums">{customAngle}°</span>
              </div>

              <div className="cf-custom-actions">
                <button
                  type="button"
                  className="pk-secondary-btn is-compact"
                  onClick={() => setColor(customStart)}
                >
                  تک‌رنگ ساده
                </button>
                <button
                  type="button"
                  className="qe-submit-btn is-income is-compact"
                  onClick={() => setColor(`linear-gradient(${customAngle}deg, ${customStart} 0%, ${customEnd} 100%)`)}
                >
                  اعمال گرادیانت
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </WindowPopup>
  )
}
