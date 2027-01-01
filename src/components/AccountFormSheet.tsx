import { useEffect, useRef, useState } from 'react'
import { validateAccountName } from '../lib/money'
import { notifyUser } from '../lib/sync'
import { useExtras } from '../store/Extras'
import { useStore } from '../store/Store'
import { AmountField } from './AmountField'
import { BankCardFace, formatCardBankLabel } from './BankCardFace'
import { WindowPopup } from './WindowPopup'
import { AppIcon } from './AppIcon'
import type { Account, AccountClassification, AccountType, BankCard } from '../types'

const CLASSIFICATIONS: Array<{ id: AccountClassification; label: string; dot: string }> = [
  { id: 'cash', label: 'نقدی و جاری', dot: '#0d9488' },
  { id: 'credit', label: 'اعتبار خرید', dot: '#2563eb' },
  { id: 'investment', label: 'پس‌انداز و سرمایه', dot: '#7c3aed' },
]

export function AccountFormSheet({
  account,
  totalBalance,
  onClose,
  onMinimize,
}: {
  account?: Account
  totalBalance: number
  onClose: () => void
  onMinimize?: () => void
}) {
  const { createAccount, updateAccount } = useStore()
  const { unlocked, cards, syncVaultWithAccountPassword, linkCard, formatMoney } = useExtras()
  const [source, setSource] = useState<'pick' | 'fresh'>(account ? 'fresh' : 'pick')

  useEffect(() => {
    if (!unlocked) {
      void syncVaultWithAccountPassword()
    }
  }, [unlocked, syncVaultWithAccountPassword])

  const [picked, setPicked] = useState<BankCard | null>(null)
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? 'cash')
  const [classification, setClassification] = useState<AccountClassification>(
    account?.classification ?? 'cash',
  )
  const [accountNumber, setAccountNumber] = useState(account?.accountNumber ?? '')
  const [smsSendersInput, setSmsSendersInput] = useState(
    account?.smsSenders?.join('، ') ?? '',
  )
  const [initialBalance, setInitialBalance] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const isEdit = Boolean(account)
  const nameError = validateAccountName(name)
  const canSave = !nameError && !saving
  const ownedCards = cards.filter((card) => !card.isShared)
  const freeCards = ownedCards.filter((card) => !card.accountId)
  const currentlyLinkedCards = account
    ? ownedCards.filter(
        (card) => card.accountId === account.id || (account.cardId && card.id === account.cardId),
      )
    : []
  const [linkedCardId, setLinkedCardId] = useState<string>(
    () => currentlyLinkedCards[0]?.id ?? account?.cardId ?? '',
  )
  const linkedCardInitializedRef = useRef(Boolean(currentlyLinkedCards[0]?.id || account?.cardId))

  useEffect(() => {
    if (!account || linkedCardInitializedRef.current || cards.length === 0) return
    const match = cards.find(
      (card) => !card.isShared && (card.accountId === account.id || (account.cardId && card.id === account.cardId)),
    )
    if (match) {
      setLinkedCardId(match.id)
    }
    linkedCardInitializedRef.current = true
  }, [account, cards])

  const selectableCardsForEdit = account
    ? ownedCards.filter(
        (card) =>
          !card.accountId ||
          card.accountId === account.id ||
          (account.cardId && card.id === account.cardId),
      )
    : []
  const selectedEditCard = selectableCardsForEdit.find((c) => c.id === linkedCardId) ?? null

  async function save() {
    setError(null)
    if (nameError) {
      setError(nameError)
      return
    }
    setSaving(true)
    const smsSenders = smsSendersInput
      .split(/[,،\s]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
    try {
      if (isEdit && account) {
        const nextCardId = linkedCardId || undefined
        await updateAccount(account.id, {
          name,
          type,
          classification,
          accountNumber,
          smsSenders,
          cardId: nextCardId ?? null,
        })
        const previousIds = new Set(currentlyLinkedCards.map((c) => c.id))
        if (account.cardId) previousIds.add(account.cardId)
        for (const oldId of previousIds) {
          if (oldId !== nextCardId) {
            await linkCard(oldId, undefined)
          }
        }
        if (nextCardId) {
          await linkCard(nextCardId, account.id)
        }
      } else {
        const created = await createAccount({
          name: picked ? `${formatCardBankLabel(picked.bankName, picked.title)} ${picked.pan.slice(-4)}` : name,
          type: picked ? 'bank' : type,
          classification: picked?.classification ?? classification,
          accountNumber: picked?.accountNumber ?? accountNumber,
          smsSenders: picked?.smsSenders ?? smsSenders,
          initialBalance,
          cardId: picked?.id,
        })
        if (picked) await linkCard(picked.id, created.id)
      }
      onClose()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ذخیره نشد'
      setError(message)
      notifyUser(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <WindowPopup
      title={isEdit ? 'ویرایش حساب' : 'حساب جدید'}
      subtitle={`موجودی کل فعلی: ${formatMoney(totalBalance)}`}
      icon="bank"
      iconNode={
        <span className="qe-head-badge is-income" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3" />
          </svg>
        </span>
      }
      isOpen={true}
      onClose={onClose}
      onMinimize={onMinimize}
      defaultWidth={500}
      defaultHeight={640}
      footer={
        isEdit || source === 'fresh' ? (
          <div className="pk-footer-row">
            {!isEdit ? (
              <button
                type="button"
                className="pk-secondary-btn"
                onClick={() => {
                  setError(null)
                  setSource('pick')
                }}
              >
                بازگشت
              </button>
            ) : null}
            <button
              className={`qe-submit-btn is-income${canSave ? '' : ' is-disabled'}`}
              type="button"
              disabled={!canSave}
              onClick={() => void save()}
            >
              {saving ? 'در حال ذخیره…' : isEdit ? 'ذخیره تغییرات' : 'ایجاد حساب'}
            </button>
          </div>
        ) : (
          <button
            className="qe-submit-btn is-income"
            type="button"
            onClick={() => {
              setPicked(null)
              setSource('fresh')
            }}
          >
            + ساخت حساب تازه با عنوان جدید
          </button>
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

        {!isEdit && source === 'pick' ? (
          <div className="af-pick-section">
            <div className="af-pick-head">
              <h2>اتصال به کارت آزاد</h2>
              {freeCards.length > 0 ? (
                <span className="acd-section-count">{freeCards.length.toLocaleString('fa-IR')} کارت</span>
              ) : null}
            </div>
            <p className="af-intro">
              برای ساخت حساب جدید می‌توانید یکی از کارت‌های آزاد زیر را انتخاب کنید یا با دکمه پایین یک حساب تازه بسازید.
            </p>
            {freeCards.length === 0 ? (
              <div className="pk-empty-card">
                <span className="qe-row-ico tone-teal" aria-hidden="true">
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="5" width="20" height="14" rx="2.5" />
                    <path d="M2 10h20" />
                  </svg>
                </span>
                <strong>کارت آزادی برای اتصال نیست</strong>
                <p>با دکمه پایین می‌توانید یک حساب بانکی یا نقدی جدید ایجاد کنید.</p>
              </div>
            ) : (
              <div className="af-card-picks">
                {freeCards.map((card) => (
                  <button
                    key={card.id}
                    className="af-card-pick-item"
                    type="button"
                    onClick={() => {
                      setPicked(card)
                      setSource('fresh')
                      setType('bank')
                      setClassification(card.classification ?? 'cash')
                      setAccountNumber(card.accountNumber ?? '')
                      setSmsSendersInput(card.smsSenders?.join('، ') ?? '')
                      setName(`${formatCardBankLabel(card.bankName, card.title)} ${card.pan.slice(-4)}`)
                    }}
                  >
                    <div className="af-card-pick-face">
                      <BankCardFace card={card} />
                    </div>
                    <div className="af-card-pick-foot">
                      <span>ساخت حساب از این کارت</span>
                      <span className="af-card-pick-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {isEdit || source === 'fresh' ? (
          <>
            {!isEdit ? (
              <div className="qe-amount-card is-income">
                <AmountField
                  variant="hero"
                  value={initialBalance}
                  onChange={setInitialBalance}
                  caret="income"
                  hint="موجودی اولیه حساب (به ریال)"
                  ariaLabel="موجودی اولیه به ریال"
                />
              </div>
            ) : null}

            {/* Primary Account Details Ledger Card */}
            <div className="qe-group-card">
              <div className={`qe-row is-input${error && nameError ? ' is-invalid' : ''}`}>
                <span className="qe-row-ico tone-amber" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                  </svg>
                </span>
                <div className="qe-row-body">
                  <label className="qe-row-label" htmlFor="af-name-input">نام حساب</label>
                  <input
                    id="af-name-input"
                    className="qe-note-input"
                    placeholder="نام حساب را وارد کنید…"
                    value={name}
                    autoFocus
                    onChange={(e) => {
                      setName(e.target.value)
                      setError(null)
                    }}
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
                  <label className="qe-row-label" htmlFor="af-accno-input">شماره حساب بانکی (اختیاری)</label>
                  <input
                    id="af-accno-input"
                    className="qe-note-input"
                    placeholder="مثال: 1029384756"
                    dir="ltr"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                  />
                </div>
              </div>

              <div className="qe-row is-input">
                <span className="qe-row-ico tone-violet" aria-hidden="true">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="5" y="2" width="14" height="20" rx="2.5" />
                    <path d="M12 18h.01" />
                  </svg>
                </span>
                <div className="qe-row-body">
                  <label className="qe-row-label" htmlFor="af-sms-input">شماره‌های ارسال پیامک بانکی</label>
                  <input
                    id="af-sms-input"
                    className="qe-note-input"
                    placeholder="20004000, 9820004000"
                    dir="ltr"
                    value={smsSendersInput}
                    onChange={(e) => setSmsSendersInput(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {error && nameError ? <div className="field-error">{nameError}</div> : null}

            {/* Account Type & Balance Classification Card */}
            <div className="qe-group-card af-options-card">
              <div className="af-option-group">
                <span className="qe-row-label">نوع حساب</span>
                <div className="qe-seg" role="tablist" aria-label="نوع حساب">
                  <div className={`qe-seg-thumb is-teal${type === 'bank' ? ' is-left' : ''}`} aria-hidden="true" />
                  <button
                    className={`qe-seg-btn${type === 'cash' ? ' active' : ''}`}
                    type="button"
                    role="tab"
                    aria-selected={type === 'cash'}
                    onClick={() => setType('cash')}
                  >
                    نقد
                  </button>
                  <button
                    className={`qe-seg-btn${type === 'bank' ? ' active' : ''}`}
                    type="button"
                    role="tab"
                    aria-selected={type === 'bank'}
                    onClick={() => setType('bank')}
                  >
                    بانک
                  </button>
                </div>
              </div>

              <div className="af-option-group">
                <span className="qe-row-label">دسته‌بندی موجودی</span>
                <div className="af-class-grid" role="tablist" aria-label="دسته‌بندی موجودی">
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

            {isEdit ? (
              <div className="qe-group-card af-options-card">
                <div className="af-option-group">
                  <div className="af-link-head">
                    <span className="qe-row-label">کارت بانکی متصل</span>
                    {selectedEditCard ? (
                      <button
                        type="button"
                        className="chq-filter-reset"
                        onClick={() => setLinkedCardId('')}
                      >
                        قطع اتصال
                      </button>
                    ) : null}
                  </div>

                  {selectableCardsForEdit.length === 0 ? (
                    <p className="af-link-empty">کارت آزادی برای اتصال به این حساب وجود ندارد.</p>
                  ) : (
                    <>
                      <div className="qe-row is-input af-link-select-row">
                        <span className="qe-row-ico tone-blue" aria-hidden="true">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                            <rect x="2" y="5" width="20" height="14" rx="2.5" />
                            <path d="M2 10h20" />
                          </svg>
                        </span>
                        <div className="qe-row-body">
                          <select
                            className="qe-note-input af-link-select"
                            value={linkedCardId}
                            onChange={(e) => {
                              const nextId = e.target.value
                              setLinkedCardId(nextId)
                              const chosen = selectableCardsForEdit.find((c) => c.id === nextId)
                              if (chosen) {
                                if (!accountNumber.trim() && chosen.accountNumber) {
                                  setAccountNumber(chosen.accountNumber)
                                }
                                if (!smsSendersInput.trim() && chosen.smsSenders?.length) {
                                  setSmsSendersInput(chosen.smsSenders.join('، '))
                                }
                                if (type !== 'bank') setType('bank')
                              }
                            }}
                            aria-label="انتخاب کارت بانکی متصل"
                          >
                            <option value="">بدون کارت متصل</option>
                            {selectableCardsForEdit.map((card) => {
                              const last4 = card.pan ? card.pan.replace(/\D/g, '').slice(-4) : ''
                              const label = formatCardBankLabel(card.bankName, card.title) || card.holder || 'کارت بانکی'
                              return (
                                <option key={card.id} value={card.id}>
                                  {label}
                                  {last4 ? ` (${last4})` : ''}
                                  {card.holder && card.bankName ? ` | ${card.holder}` : ''}
                                </option>
                              )
                            })}
                          </select>
                        </div>
                      </div>

                      {selectedEditCard ? (
                        <div className="af-link-preview">
                          <BankCardFace card={selectedEditCard} />
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </WindowPopup>
  )
}
