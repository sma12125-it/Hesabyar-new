import { maskPan } from '../lib/vault'
import { toFaDigits } from '../lib/money'
import { resolveBankLogoUrl } from '../lib/accountVisual'
import type { BankCard } from '../types'

export function formatExpiry(expiry: string): string {
  const [month, year] = expiry.split('/')
  if (!month || !year) return expiry
  return `${year.trim()} / ${month.trim()}`
}

export function formatSheba(sheba: string): string {
  const raw = sheba.replace(/\s/g, '').toUpperCase()
  const body = raw.startsWith('IR') ? raw.slice(2) : raw
  const groups = body.replace(/(\d{4})(?=\d)/g, '$1 ').trim()
  return groups ? `IR ${groups}` : raw
}

export function formatPan(pan: string, revealed: boolean): string {
  const digits = pan.replace(/\D/g, '')
  const shown = revealed ? digits : maskPan(digits).replace('•••• ', '')
  if (!revealed) return `•••• •••• •••• ${shown}`
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim()
}

export function formatCardBankLabel(bankName: string, title?: string): string {
  const cleanBank = (bankName || '').trim()
  const cleanTitle = (title || '').trim()
  if (!cleanTitle) return cleanBank
  return cleanBank ? `${cleanBank} (${cleanTitle})` : `(${cleanTitle})`
}

export function BankCardFace({ card, revealed = false }: { card: BankCard; revealed?: boolean }) {
  const classLabel =
    card.classification === 'credit'
      ? 'اعتباری'
      : card.classification === 'investment'
        ? 'سرمایه'
        : 'نقدی'
  const logoSrc = resolveBankLogoUrl(card.bankName)
  const bankLabel = formatCardBankLabel(card.bankName, card.title)

  return (
    <article
      className="plastic-card"
      style={card.color ? { background: card.color } : undefined}
      aria-label={`کارت ${bankLabel}`}
    >
      <div className="plastic-top">
        <div className="plastic-bank-id">
          {logoSrc ? (
            <span className="plastic-bank-logo" aria-hidden="true">
              <img src={logoSrc} alt="" className="bank-logo-img" />
            </span>
          ) : null}
          <span className="plastic-bank-name">{bankLabel}</span>
          <span className="plastic-class-pill">{classLabel}</span>
        </div>
        <span className="plastic-brand">حساب‌یار</span>
      </div>

      <div className="plastic-chip-row" aria-hidden="true">
        <span className="plastic-chip">
          <svg viewBox="0 0 44 32" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M14.5 0V32M29.5 0V32M0 11H14.5M0 21H14.5M29.5 11H44M29.5 21H44M14.5 16H29.5" stroke="rgba(105,64,8,0.45)" strokeWidth="1.1" />
            <rect x="16.5" y="9" width="11" height="14" rx="2.5" stroke="rgba(105,64,8,0.45)" strokeWidth="1.1" fill="rgba(255,244,196,0.22)" />
          </svg>
        </span>
      </div>

      <div className="plastic-mid" dir="ltr">
        <div className="plastic-pan">{formatPan(card.pan, revealed)}</div>
        {card.sheba ? (
          <div className="plastic-sheba">{formatSheba(card.sheba)}</div>
        ) : null}
        {card.accountNumber ? (
          <div className="plastic-acct-num">
            {toFaDigits(card.accountNumber)}
          </div>
        ) : null}
      </div>

      <div className="plastic-bottom">
        <div className="plastic-meta is-holder">
          <small>صاحب کارت</small>
          <strong>{card.holder || '—'}</strong>
        </div>
        <div className="plastic-meta is-expiry">
          <small>انقضا:</small>
          <strong dir="ltr">{formatExpiry(card.expiry)}</strong>
        </div>
        <div className="plastic-meta is-cvv">
          <small>CVV2</small>
          <strong dir="ltr">{revealed ? card.cvv : '•••'}</strong>
        </div>
      </div>
    </article>
  )
}
