import { memo } from 'react'
import { formatRelativeFromIso } from '../lib/dates'
import { getCategory } from '../lib/categories'
import { toFaDigits } from '../lib/money'
import { useStore } from '../store/Store'
import { actorLabel } from '../lib/actor'
import type { Account, Transaction } from '../types'
import { useExtras } from '../store/Extras'
import { SwipeRow } from './SwipeRow'
import { useUiActions } from './UiActions'
import { isIncomingSharedAsset } from '../lib/userShare'
import { getAccountVisual } from '../lib/accountVisual'
import { MASKED_AMOUNT, useHideAmounts } from '../lib/hideAmounts'
import { AppIcon } from './AppIcon'

export function txTitle(tx: Transaction, accounts: Account[], categories: Parameters<typeof getCategory>[1] = []): string {
  if (tx.kind === 'transferOut' || tx.kind === 'transferIn') {
    if (tx.kind === 'transferIn') {
      const from = accounts.find((a) => a.id === tx.counterpartyAccountId)
      const baseTitle = from ? `واریز از ${from.name}` : 'واریز از بانک'
      return tx.note ? `${baseTitle} | ${tx.note}` : baseTitle
    }
    const to = accounts.find((a) => a.id === tx.counterpartyAccountId)
    const baseTitle = to ? `انتقال به ${to.name}` : 'انتقال به بانک'
    return tx.note ? `${baseTitle} | ${tx.note}` : baseTitle
  }
  if (tx.note) return tx.note
  return getCategory(tx.categoryId, categories)?.name ?? 'تراکنش'
}

export function txIcon(tx: Transaction, categories: Parameters<typeof getCategory>[1] = []): string {
  if (tx.kind === 'transferIn') return '📥'
  if (tx.kind === 'transferOut') return '📤'
  return getCategory(tx.categoryId, categories)?.icon ?? '💳'
}

export function isTransferKind(kind: Transaction['kind']): boolean {
  return kind === 'transferOut' || kind === 'transferIn'
}

/** Home / all-tx hide the inbound leg so a transfer appears once. */
export function visibleLedger(transactions: Transaction[]): Transaction[] {
  return transactions.filter((tx) => tx.kind !== 'transferIn')
}

export const TxRow = memo(function TxRow({
  tx,
  accounts,
  forAccountId,
  onSelect,
}: {
  tx: Transaction
  accounts: Account[]
  forAccountId?: string
  onSelect?: (tx: Transaction) => void
}) {
  const actions = useUiActions()
  const { customCategories, pockets } = useStore()
  const { formatMoney, unitLabel } = useExtras()
  const [hideAmounts] = useHideAmounts()
  const account = accounts.find((a) => a.id === tx.accountId)
  const pocket = tx.pocketId ? (pockets ?? []).find((p) => p.id === tx.pocketId) : undefined
  const forPocket = tx.forPocketId ? (pockets ?? []).find((p) => p.id === tx.forPocketId) : undefined
  const amtClass =
    tx.kind === 'income' || tx.kind === 'transferIn'
      ? 'income'
      : tx.kind === 'expense' || tx.kind === 'transferOut'
        ? 'expense'
        : ''
  const subBits = [formatRelativeFromIso(tx.date)]
  if (!forAccountId && account) subBits.push(account.name)
  if (forAccountId && isTransferKind(tx.kind)) {
    const otherId = tx.counterpartyAccountId
    const other = accounts.find((a) => a.id === otherId)
    if (other) subBits.push(other.name)
  }
  if (pocket && forPocket && pocket.id !== forPocket.id) {
    subBits.push(`پرداخت: ${pocket.name} | برای: ${forPocket.name}`)
  } else if (pocket) {
    subBits.push(`جیب: ${pocket.name}`)
  } else if (forPocket) {
    subBits.push(`برای: ${forPocket.name}`)
  }
  const who = actorLabel(tx.actorEmail)
  if (who) subBits.push(`ثبت ${who}`)
  if (tx.source === 'sms') subBits.push('پیامک')

  return (
    <SwipeRow
      onEdit={actions ? () => actions.editTransaction(tx.id) : undefined}
      onDelete={actions ? () => actions.deleteTransaction(tx.id) : undefined}
    >
      <div
        className="tx-row lg-row"
        onClick={() => {
          if (onSelect) {
            onSelect(tx)
          } else {
            actions?.editTransaction(tx.id)
          }
        }}
        style={{ cursor: 'pointer' }}
        role="button"
        tabIndex={0}
      >
        <div className="tx-ico" aria-hidden="true">{txIcon(tx, customCategories)}</div>
        <div className="tx-meta">
          <div className="tx-title" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span>{txTitle(tx, accounts, customCategories)}</span>
            {tx.receiptPhoto ? <span style={{ fontSize: 12 }} title="دارای تصویر رسید">🧾</span> : null}
          </div>
          <div className="tx-sub">{subBits.join(' | ')}</div>
          {tx.tags && tx.tags.length > 0 ? (
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
              {tx.tags.map((t) => (
                <span
                  key={t}
                  style={{
                    fontSize: 11.5,
                    color: 'var(--hy-accent)',
                    background: 'rgba(15, 118, 110, 0.1)',
                    borderRadius: 6,
                    padding: '1px 5px',
                  }}
                >
                  #{t}
                </span>
              ))}
            </div>
          ) : null}
        </div>
        <div className={`tx-amt ${amtClass}`.trim()}>
          {hideAmounts ? (
            MASKED_AMOUNT
          ) : (
            <>
              {formatMoney(tx.amount, false)}
              <span className="unit">{unitLabel}</span>
            </>
          )}
        </div>
      </div>
    </SwipeRow>
  )
})

export const AccountRow = memo(function AccountRow({
  account,
  onClick,
}: {
  account: Account
  onClick: () => void
}) {
  const actions = useUiActions()
  const { pockets } = useStore()
  const { formatMoney, unitLabel } = useExtras()
  const [hideAmounts] = useHideAmounts()
  const canSwipe = !account.archived && Boolean(actions)
  const accountPockets = (pockets ?? []).filter((p) => p.accountId === account.id && !p.archived)
  const visual = getAccountVisual(account)
  const balState = account.balance < 0 ? 'is-neg' : account.balance === 0 ? 'is-zero' : 'is-pos'

  return (
    <SwipeRow
      onEdit={canSwipe ? () => actions!.editAccount(account.id) : undefined}
      onDelete={canSwipe ? () => actions!.deleteAccount(account.id) : undefined}
    >
      <button className={`acct-row lg-row ${balState}`} type="button" onClick={onClick}>
        <div
          className={`acct-ico acct-ico-branded${visual.logoSrc ? ' is-bank-logo' : ''}`}
          aria-hidden="true"
          style={{
            background: visual.logoSrc ? '#ffffff' : visual.bg,
            boxShadow: `0 6px 14px -4px ${visual.shadow}`,
          }}
        >
          {visual.kind === 'wallet' ? (
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
              <path d="M16 14h2" />
            </svg>
          ) : visual.logoSrc ? (
            <img src={visual.logoSrc} alt="" className="bank-logo-img" loading="lazy" />
          ) : (
            <span className={visual.label.length > 3 ? 'is-compact' : undefined}>{visual.label}</span>
          )}
        </div>
        <div className="acct-meta">
          <div className="acct-name">{account.name}</div>
          <div className="acct-sub">
            <span>{account.type === 'cash' ? 'نقد' : 'بانک'}</span>
            {isIncomingSharedAsset(account) ? (
              <>
                <span aria-hidden="true">|</span>
                <span className="acct-sub-shared">مشترک</span>
              </>
            ) : null}
            {accountPockets.length > 1 ? (
              <>
                <span aria-hidden="true">|</span>
                <span className="acct-sub-pockets">{toFaDigits(accountPockets.length)} جیب</span>
              </>
            ) : null}
          </div>
        </div>
        <div className={`acct-bal ${balState}`}>
          {hideAmounts ? (
            <span className="acct-bal-num">{MASKED_AMOUNT}</span>
          ) : (
            <>
              <span className="acct-bal-num">{formatMoney(account.balance, false)}</span>
              <span className="unit">{unitLabel}</span>
            </>
          )}
          <span className="acct-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
        </div>
      </button>
    </SwipeRow>
  )
})
