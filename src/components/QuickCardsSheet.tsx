import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BankCardFace, formatCardBankLabel, formatPan, formatSheba } from './BankCardFace'
import { CardLegacySyncBanner } from './CardLegacySyncBanner'
import { WindowPopup } from './WindowPopup'
import { useExtras } from '../store/Extras'
import { useStore } from '../store/Store'
import { resolveBankLogoUrl } from '../lib/accountVisual'
import { toFaDigits, toWesternDigits } from '../lib/money'
import { notifyUser } from '../lib/sync'
import { getOutgoingShareCounts, isIncomingSharedAsset } from '../lib/userShare'
import type { BankCard } from '../types'

interface QuickCardsSheetProps {
  initialTab?: 'cards' | 'accounts'
  onClose: () => void
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{
        transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
        transition: 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
        flexShrink: 0,
      }}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}

function CopyIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  )
}

function ShareIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" x2="15.42" y1="13.51" y2="17.49" />
      <line x1="15.41" x2="8.59" y1="6.51" y2="10.49" />
    </svg>
  )
}

function EyeIcon({ open }: { open: boolean }) {
  if (open) {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
        <line x1="1" x2="23" y1="1" y2="23" />
      </svg>
    )
  }
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

function copyToClipboard(text: string, label: string) {
  if (!text) return
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    void navigator.clipboard.writeText(text).then(
      () => notifyUser(`${label} کپی شد`),
      () => notifyUser('امکان کپی در حافظه موقت وجود ندارد'),
    )
  }
}

async function shareCardText(title: string, text: string, fallbackLabel: string) {
  if (!text) return
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text })
      return
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return
    }
  }
  copyToClipboard(text, `${fallbackLabel} برای ارسال`)
}

function buildPanShareText(card: BankCard): string {
  const lines: string[] = []
  lines.push(`بانک ${formatCardBankLabel(card.bankName, card.title)}`)
  if (card.pan) lines.push(`شماره کارت: ${formatPan(card.pan, true)}`)
  if (card.holder) lines.push(`به نام: ${card.holder}`)
  return lines.join('\n')
}

function buildAccountShebaShareText(card: BankCard): string {
  const lines: string[] = []
  lines.push(`بانک ${formatCardBankLabel(card.bankName, card.title)}`)
  if (card.sheba) lines.push(`شبا: ${formatSheba(card.sheba)}`)
  if (card.accountNumber) lines.push(`شماره حساب: ${card.accountNumber}`)
  if (card.holder) lines.push(`به نام: ${card.holder}`)
  return lines.join('\n')
}

function buildFullCardCopyText(card: BankCard): string {
  const lines: string[] = []
  lines.push(`بانک ${formatCardBankLabel(card.bankName, card.title)}`)
  if (card.pan) lines.push(`شماره کارت: ${formatPan(card.pan, true)}`)
  if (card.sheba) lines.push(`شبا: ${formatSheba(card.sheba)}`)
  if (card.accountNumber) lines.push(`شماره حساب: ${card.accountNumber}`)
  if (card.holder) lines.push(`به نام: ${card.holder}`)
  return lines.join('\n')
}

interface CopyOption {
  id: string
  label: string
  preview: string
  value: string
  toastLabel: string
}

function getCardCopyOptions(card: BankCard): CopyOption[] {
  const options: CopyOption[] = []
  const panDigits = (card.pan || '').replace(/\D/g, '')
  if (panDigits) {
    options.push({
      id: 'pan',
      label: 'شماره کارت',
      preview: formatPan(panDigits, false),
      value: panDigits,
      toastLabel: 'شماره کارت',
    })
  }
  if (card.sheba) {
    const cleanSheba = card.sheba.replace(/\s/g, '')
    options.push({
      id: 'sheba',
      label: 'شماره شبا',
      preview: `${cleanSheba.slice(0, 6)}…${cleanSheba.slice(-4)}`,
      value: cleanSheba,
      toastLabel: 'شماره شبا',
    })
  }
  if (card.accountNumber) {
    options.push({
      id: 'accountNumber',
      label: 'شماره حساب',
      preview: toFaDigits(card.accountNumber),
      value: card.accountNumber,
      toastLabel: 'شماره حساب',
    })
  }
  if (card.expiry || card.cvv) {
    const parts: string[] = []
    if (card.expiry) parts.push(`انقضا: ${card.expiry}`)
    if (card.cvv) parts.push(`CVV2: ${card.cvv}`)
    options.push({
      id: 'security',
      label: 'تاریخ انقضا و CVV2',
      preview: card.expiry ? toFaDigits(card.expiry) : '•••',
      value: parts.join(' | '),
      toastLabel: 'تاریخ انقضا و CVV2',
    })
  }
  if (card.holder) {
    options.push({
      id: 'holder',
      label: 'نام صاحب کارت',
      preview: card.holder,
      value: card.holder,
      toastLabel: 'نام صاحب کارت',
    })
  }
  options.push({
    id: 'all',
    label: 'همه مشخصات کارت (متن کامل)',
    preview: 'بانک، کارت، شبا و نام',
    value: buildFullCardCopyText(card),
    toastLabel: 'مشخصات کامل کارت',
  })
  return options
}

export function QuickCardsSheet({ initialTab = 'cards', onClose }: QuickCardsSheetProps) {
  const navigate = useNavigate()
  const { activeAccounts } = useStore()
  const {
    cards,
    unlocked,
    vaultConfigured,
    hasRecoverableBackup,
    syncVaultWithAccountPassword,
    formatMoney,
    unitLabel,
  } = useExtras()

  const [tab, setTab] = useState<'cards' | 'accounts'>(initialTab)
  const [search, setSearch] = useState('')
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null)
  const [openMenu, setOpenMenu] = useState<{ cardId: string; kind: 'copy' | 'share' } | null>(null)
  const [revealedId, setRevealedId] = useState<string | null>(null)
  const [shareCounts, setShareCounts] = useState<Record<string, number>>({})

  const triedAutoSyncRef = useRef(false)
  const cardIdsKey = useMemo(() => cards.map((c) => c.id).sort().join('|'), [cards])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (!unlocked && !triedAutoSyncRef.current) {
      triedAutoSyncRef.current = true
      void syncVaultWithAccountPassword()
    }
  }, [unlocked, syncVaultWithAccountPassword])

  useEffect(() => {
    let active = true
    const ownedIds = cards.filter((c) => !isIncomingSharedAsset(c)).map((c) => c.id)
    const refreshCounts = async () => {
      if (ownedIds.length === 0) {
        if (active) setShareCounts({})
        return
      }
      const next = await getOutgoingShareCounts('card', ownedIds)
      if (active) setShareCounts(next)
    }
    void refreshCounts()
    const onShareUpdated = () => void refreshCounts()
    window.addEventListener('hy-share-assets-updated', onShareUpdated)
    return () => {
      active = false
      window.removeEventListener('hy-share-assets-updated', onShareUpdated)
    }
  }, [cardIdsKey, cards])

  const filteredCards = useMemo(() => {
    const q = toWesternDigits(search.trim().toLowerCase())
    if (!q) return cards
    return cards.filter((c) => {
      const panDigits = (c.pan || '').replace(/\D/g, '')
      return (
        (c.bankName || '').toLowerCase().includes(q) ||
        (c.title || '').toLowerCase().includes(q) ||
        (c.holder || '').toLowerCase().includes(q) ||
        panDigits.includes(q.replace(/\D/g, '') || '__no_match__') ||
        (c.accountNumber || '').toLowerCase().includes(q)
      )
    })
  }, [cards, search])

  const filteredAccounts = useMemo(() => {
    const q = toWesternDigits(search.trim().toLowerCase())
    if (!q) return activeAccounts
    return activeAccounts.filter(
      (a) =>
        (a.name || '').toLowerCase().includes(q) ||
        (a.accountNumber || '').toLowerCase().includes(q),
    )
  }, [activeAccounts, search])

  const showSearch = tab === 'cards' ? cards.length > 2 : activeAccounts.length > 3

  return (
    <WindowPopup
      title="کیف کارت و حساب سریع"
      subtitle={
        tab === 'cards'
          ? 'روی هر کارت بزنید تا تصویر، کپی و اشتراک‌گذاری باز شود'
          : 'مشاهده سریع موجودی و کپی شماره حساب یا کارت'
      }
      icon="credit-card"
      iconNode={
        <span className="qe-head-badge is-income" aria-hidden="true">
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
            <rect width="20" height="14" x="2" y="5" rx="2" />
            <line x1="2" x2="22" y1="10" y2="10" />
          </svg>
        </span>
      }
      isOpen={true}
      onClose={onClose}
      defaultWidth={520}
      defaultHeight={650}
      footer={
        <div className="qc-footer">
          <button
            type="button"
            className="qe-submit-btn is-income qc-footer-primary"
            onClick={() => {
              onClose()
              navigate('/accounts')
            }}
          >
            مدیریت کامل حساب‌ها و کارت‌ها
          </button>
          <button type="button" className="qc-footer-close" onClick={onClose}>
            بستن
          </button>
        </div>
      }
    >
      <div className="sheet-body-scroll qc-body">
        {/* Segmented Switcher matching HesabYar design */}
        <div className="qe-seg" role="tablist" aria-label="انتخاب نمایش کارت‌ها یا حساب‌ها">
          <div
            className={`qe-seg-thumb is-teal${tab === 'accounts' ? ' is-left' : ''}`}
            aria-hidden="true"
          />
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'cards'}
            className={`qe-seg-btn qc-seg-btn${tab === 'cards' ? ' active is-teal' : ''}`}
            onClick={() => {
              setTab('cards')
              setSearch('')
            }}
          >
            <span>کارت‌های بانکی</span>
            <span className="qc-seg-count">{toFaDigits(cards.length)}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'accounts'}
            className={`qe-seg-btn qc-seg-btn${tab === 'accounts' ? ' active is-teal' : ''}`}
            onClick={() => {
              setTab('accounts')
              setSearch('')
            }}
          >
            <span>حساب‌ها</span>
            <span className="qc-seg-count">{toFaDigits(activeAccounts.length)}</span>
          </button>
        </div>

        {/* Clean Search Bar */}
        {showSearch ? (
          <div className="qc-search-wrap">
            <span className="qc-search-ico" aria-hidden="true">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
            </span>
            <input
              className="qc-search-input"
              placeholder={
                tab === 'cards'
                  ? 'جستجوی بانک، عنوان، صاحب کارت یا ۴ رقم آخر…'
                  : 'جستجوی نام یا شماره حساب…'
              }
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search ? (
              <button
                type="button"
                className="qc-search-clear"
                aria-label="پاک کردن جستجو"
                onClick={() => setSearch('')}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Tab Content */}
        {tab === 'cards' ? (
          (vaultConfigured && !unlocked) || (cards.length === 0 && hasRecoverableBackup) ? (
            <CardLegacySyncBanner compact />
          ) : cards.length === 0 ? (
            <div className="qc-empty">
              <span className="qe-head-badge is-income" aria-hidden="true" style={{ width: 46, height: 46, borderRadius: 15 }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <rect width="20" height="14" x="2" y="5" rx="2" />
                  <line x1="2" x2="22" y1="10" y2="10" />
                </svg>
              </span>
              <h3>هنوز کارتی ثبت نشده است</h3>
              <p>کارت‌های بانکی خود را ثبت کنید تا همیشه با یک لمس در دسترس باشند.</p>
              <button
                type="button"
                className="qe-submit-btn is-income"
                style={{ width: 'auto', minHeight: 42, padding: '0 20px', fontSize: 13 }}
                onClick={() => {
                  onClose()
                  navigate('/accounts')
                  window.setTimeout(() => window.dispatchEvent(new CustomEvent('hy-new-card')), 120)
                }}
              >
                افزودن اولین کارت بانکی
              </button>
            </div>
          ) : filteredCards.length === 0 ? (
            <div className="qc-empty">
              <p style={{ margin: 0 }}>کارتی مطابق جستجو یافت نشد.</p>
            </div>
          ) : (
            <div className="qc-list">
              {filteredCards.map((card) => {
                const isOpen = expandedCardId === card.id
                const isRevealed = revealedId === card.id
                const last4 = (card.pan || '').replace(/\D/g, '').slice(-4)
                const linkedAccount = card.accountId
                  ? activeAccounts.find((a) => a.id === card.accountId) ?? null
                  : null
                const incomingShared = isIncomingSharedAsset(card)
                const outgoingCount = !incomingShared ? shareCounts[card.id] || 0 : 0
                const isCopyOpen = openMenu?.cardId === card.id && openMenu.kind === 'copy'
                const isShareOpen = openMenu?.cardId === card.id && openMenu.kind === 'share'
                const copyOptions = isOpen ? getCardCopyOptions(card) : []
                const bankLabel = formatCardBankLabel(card.bankName, card.title)
                const logoSrc = resolveBankLogoUrl(card.bankName)

                return (
                  <div key={card.id} className={`qc-card${isOpen ? ' is-open' : ''}`}>
                    {/* Accordion Header */}
                    <button
                      type="button"
                      className="qc-card-head"
                      aria-expanded={isOpen}
                      onClick={() => {
                        setExpandedCardId(isOpen ? null : card.id)
                        setOpenMenu(null)
                        if (isOpen) setRevealedId(null)
                      }}
                    >
                      <div className="qc-card-lead">
                        <div
                          className="qc-swatch"
                          aria-hidden="true"
                          style={{
                            background:
                              card.color || 'linear-gradient(135deg, #0f766e 0%, #1e1b4b 100%)',
                          }}
                        >
                          <span className="qc-swatch-chip" />
                          {logoSrc ? (
                            <span className="qc-swatch-logo">
                              <img src={logoSrc} alt="" />
                            </span>
                          ) : null}
                        </div>

                        <div className="qc-card-meta">
                          <div className="qc-card-title-row">
                            <span className="qc-card-title">{bankLabel}</span>
                            {incomingShared ? (
                              <span className="qc-share-tag is-incoming">مشترک</span>
                            ) : outgoingCount > 0 ? (
                              <span className="qc-share-tag">
                                اشتراک گذاشته ({toFaDigits(outgoingCount)})
                              </span>
                            ) : null}
                          </div>

                          <div className="qc-card-sub">
                            {last4 ? (
                              <span dir="ltr" className="qc-pan-tail">
                                •••• {toFaDigits(last4)}
                              </span>
                            ) : null}
                            {last4 && card.holder ? <span aria-hidden="true">·</span> : null}
                            {card.holder ? <span className="qc-holder-txt">{card.holder}</span> : null}
                          </div>
                        </div>
                      </div>

                      <div className="qc-card-tail">
                        {linkedAccount ? (
                          <div className="qc-balance">
                            <strong>{formatMoney(linkedAccount.balance, false)}</strong>
                            <span>{unitLabel}</span>
                          </div>
                        ) : null}
                        <span className="qc-chevron">
                          <ChevronIcon open={isOpen} />
                        </span>
                      </div>
                    </button>

                    {/* Expanded Card Details */}
                    {isOpen ? (
                      <div className="qc-card-body">
                        <div className="qc-card-preview">
                          <BankCardFace card={card} revealed={isRevealed} />
                        </div>

                        <div className="qc-info-strip">
                          <div className="qc-info-text">
                            {linkedAccount ? (
                              <>
                                <span>حساب متصل: {linkedAccount.name}</span>
                                <span aria-hidden="true">·</span>
                                <strong>
                                  {formatMoney(linkedAccount.balance, false)} {unitLabel}
                                </strong>
                              </>
                            ) : incomingShared ? (
                              <span>کارت مشترک از طرف {card.ownerDisplayName || 'کاربر'}</span>
                            ) : (
                              <span>صاحب کارت: {card.holder || '—'}</span>
                            )}
                          </div>

                          <button
                            type="button"
                            className="qc-reveal-btn"
                            onClick={() => setRevealedId(isRevealed ? null : card.id)}
                          >
                            <EyeIcon open={isRevealed} />
                            <span>{isRevealed ? 'مخفی کردن' : 'نمایش شماره و CVV'}</span>
                          </button>
                        </div>

                        <div className="qc-action-grid">
                          <button
                            type="button"
                            className={`qc-action-btn${isCopyOpen ? ' is-active' : ''}`}
                            aria-expanded={isCopyOpen}
                            onClick={() =>
                              setOpenMenu(isCopyOpen ? null : { cardId: card.id, kind: 'copy' })
                            }
                          >
                            <CopyIcon />
                            <span>کپی اطلاعات</span>
                            <ChevronIcon open={isCopyOpen} />
                          </button>

                          <button
                            type="button"
                            className={`qc-action-btn${isShareOpen ? ' is-active' : ''}`}
                            aria-expanded={isShareOpen}
                            onClick={() =>
                              setOpenMenu(isShareOpen ? null : { cardId: card.id, kind: 'share' })
                            }
                          >
                            <ShareIcon />
                            <span>اشتراک‌گذاری</span>
                            <ChevronIcon open={isShareOpen} />
                          </button>
                        </div>

                        {isCopyOpen ? (
                          <div
                            className="qc-submenu"
                            role="menu"
                            aria-label="انتخاب بخش مورد نظر برای کپی"
                          >
                            <div className="qc-submenu-head">
                              کدام بخش از اطلاعات کارت کپی شود؟
                            </div>
                            {copyOptions.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                role="menuitem"
                                className="qc-submenu-item"
                                onClick={() => {
                                  copyToClipboard(opt.value, opt.toastLabel)
                                  setOpenMenu(null)
                                }}
                              >
                                <span className="qc-submenu-label">{opt.label}</span>
                                <span dir="ltr" className="qc-submenu-hint">
                                  {opt.preview}
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : null}

                        {isShareOpen ? (
                          <div
                            className="qc-submenu"
                            role="menu"
                            aria-label="گزینه‌های اشتراک‌گذاری اطلاعات کارت"
                          >
                            <div className="qc-submenu-head">
                              انتخاب روش اشتراک‌گذاری اطلاعات کارت
                            </div>

                            <button
                              type="button"
                              role="menuitem"
                              className="qc-submenu-item"
                              onClick={() => {
                                void shareCardText(
                                  `شماره کارت ${bankLabel}`,
                                  buildPanShareText(card),
                                  'شماره کارت و نام',
                                )
                                setOpenMenu(null)
                              }}
                            >
                              <span className="qc-submenu-label">
                                ارسال شماره کارت و نام صاحب کارت
                              </span>
                              <span className="qc-submenu-hint">متن کوتاه</span>
                            </button>

                            {card.sheba || card.accountNumber ? (
                              <button
                                type="button"
                                role="menuitem"
                                className="qc-submenu-item"
                                onClick={() => {
                                  void shareCardText(
                                    `شماره شبا و حساب ${bankLabel}`,
                                    buildAccountShebaShareText(card),
                                    'شماره شبا و حساب',
                                  )
                                  setOpenMenu(null)
                                }}
                              >
                                <span className="qc-submenu-label">
                                  ارسال شماره شبا و شماره حساب
                                </span>
                                <span className="qc-submenu-hint">شبا / حساب</span>
                              </button>
                            ) : null}

                            <button
                              type="button"
                              role="menuitem"
                              className="qc-submenu-item"
                              onClick={() => {
                                void shareCardText(
                                  `مشخصات کارت ${bankLabel}`,
                                  buildFullCardCopyText(card),
                                  'مشخصات کامل کارت',
                                )
                                setOpenMenu(null)
                              }}
                            >
                              <span className="qc-submenu-label">
                                ارسال مشخصات کامل کارت (بدون CVV)
                              </span>
                              <span className="qc-submenu-hint">کامل و امن</span>
                            </button>

                            {!incomingShared ? (
                              <button
                                type="button"
                                role="menuitem"
                                className="qc-submenu-item is-highlight"
                                onClick={() => {
                                  setOpenMenu(null)
                                  onClose()
                                  window.dispatchEvent(
                                    new CustomEvent('hy-open-share', {
                                      detail: {
                                        kind: 'card',
                                        item: {
                                          id: card.id,
                                          name: bankLabel || 'کارت بانکی',
                                          bankName: card.bankName,
                                          pan: card.pan,
                                          accountNumber: card.accountNumber,
                                        },
                                      },
                                    }),
                                  )
                                }}
                              >
                                <span className="qc-submenu-label">
                                  اشتراک کارت با کاربر حساب‌یار
                                </span>
                                <span className="qc-submenu-hint">
                                  {outgoingCount > 0
                                    ? `${toFaDigits(outgoingCount)} کاربر`
                                    : 'تا ۱۰ کاربر'}
                                </span>
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          )
        ) : filteredAccounts.length === 0 ? (
          <div className="qc-empty">
            <p style={{ margin: 0 }}>حسابی برای نمایش وجود ندارد.</p>
          </div>
        ) : (
          <div className="qc-acc-list">
            {filteredAccounts.map((acc) => {
              const cardForAcc = acc.cardId ? cards.find((c) => c.id === acc.cardId) : undefined
              const last4 = cardForAcc?.pan ? cardForAcc.pan.replace(/\D/g, '').slice(-4) : ''
              const panDigits = cardForAcc?.pan ? cardForAcc.pan.replace(/\D/g, '') : ''
              const copyTarget = acc.accountNumber || panDigits
              const copyLabel = acc.accountNumber ? 'شماره حساب' : 'شماره کارت'
              const logoSrc = resolveBankLogoUrl(cardForAcc?.bankName || acc.name)

              return (
                <div key={acc.id} className="qc-acc-row">
                  <button
                    type="button"
                    className="qc-acc-main"
                    onClick={() => {
                      onClose()
                      navigate(`/accounts/${acc.id}`)
                    }}
                  >
                    <span
                      className={`qc-acc-ico${acc.type === 'cash' ? ' is-cash' : ''}`}
                      aria-hidden="true"
                    >
                      {acc.type === 'cash' ? (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 12V7H5a2 2 0 0 1 0-4h14v4" />
                          <path d="M3 5v14a2 2 0 0 0 2 2h16v-5" />
                          <path d="M18 12a2 2 0 0 0 0 4h4v-4Z" />
                        </svg>
                      ) : logoSrc ? (
                        <img src={logoSrc} alt="" />
                      ) : (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                          <line x1="3" x2="21" y1="22" y2="22" />
                          <line x1="6" x2="6" y1="18" y2="11" />
                          <line x1="10" x2="10" y1="18" y2="11" />
                          <line x1="14" x2="14" y1="18" y2="11" />
                          <line x1="18" x2="18" y1="18" y2="11" />
                          <polygon points="12 2 20 7 4 7" />
                        </svg>
                      )}
                    </span>

                    <div className="qc-acc-text">
                      <div className="qc-acc-name">{acc.name}</div>
                      <div className="qc-acc-sub">
                        <span>{acc.type === 'cash' ? 'نقدی' : 'بانکی'}</span>
                        {acc.accountNumber ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span dir="ltr" className="qc-pan-tail">
                              {acc.accountNumber}
                            </span>
                          </>
                        ) : null}
                        {last4 ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span dir="ltr" className="qc-pan-tail">
                              کارت {toFaDigits(last4)}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </div>

                    <div className="qc-balance">
                      <strong>{formatMoney(acc.balance, false)}</strong>
                      <span>{unitLabel}</span>
                    </div>
                  </button>

                  {copyTarget ? (
                    <button
                      type="button"
                      className="qc-acc-copy"
                      title={`کپی ${copyLabel}`}
                      aria-label={`کپی ${copyLabel} ${acc.name}`}
                      onClick={() => copyToClipboard(copyTarget, copyLabel)}
                    >
                      <CopyIcon size={15} />
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </WindowPopup>
  )
}
