import { computePocketLedger, hydrateAccounts } from './balance'
import { debtRepaidTotal } from './debts'
import { createId } from './ids'
import { itemEffectiveStatus } from './installments'
import { todayIso } from './iso'
import type {
  Account,
  BankCard,
  Budget,
  Cheque,
  ChequeBook,
  CurrencyUnit,
  DebtLoan,
  DongEvent,
  InstallmentItem,
  InstallmentPlan,
  InvestmentAsset,
  Pocket,
  PocketTransfer,
  ReminderSettings,
  SavingsGoal,
  Transaction,
} from '../types'

export interface AppData {
  accounts: Account[]
  transactions: Transaction[]
  plans: InstallmentPlan[]
  items: InstallmentItem[]
  pockets?: Pocket[]
  pocketTransfers?: PocketTransfer[]
  cheques?: Cheque[]
  chequeBooks?: ChequeBook[]
  debts?: DebtLoan[]
  cards?: BankCard[]
  budgets?: Budget[]
  goals?: SavingsGoal[]
  investments?: InvestmentAsset[]
  dongEvents?: DongEvent[]
  reminders?: ReminderSettings
  unit?: CurrencyUnit
}

function rebalance(data: AppData): AppData {
  return {
    ...data,
    accounts: hydrateAccounts(data.accounts, data.transactions),
  }
}

function transferIdsToRemove(tx: Transaction, transactions: Transaction[]): Set<string> {
  const ids = new Set<string>([tx.id])
  if (!tx.transferId) return ids
  for (const row of transactions) {
    if (row.transferId === tx.transferId) ids.add(row.id)
  }
  return ids
}

function unpayItemsForRemovedTxs(
  items: InstallmentItem[],
  plans: InstallmentPlan[],
  removedTxIds: Set<string>,
  today: string,
): { items: InstallmentItem[]; plans: InstallmentPlan[] } {
  const nextItems = items.map((item) => {
    if (item.transactionId && removedTxIds.has(item.transactionId)) {
      return { ...item, status: 'pending' as const, paidAt: undefined, transactionId: undefined }
    }
    return item
  })
  const nextPlans = plans.map((plan) => {
    const planItems = nextItems.filter((item) => item.planId === plan.id)
    return { ...plan, status: nextPlanStatus(plan, planItems, today), updatedAt: Date.now() }
  })
  return { items: nextItems, plans: nextPlans }
}

export function nextPlanStatus(
  plan: InstallmentPlan,
  items: InstallmentItem[],
  today: string,
): InstallmentPlan['status'] {
  if (plan.status === 'archived') return 'archived'
  if (items.length > 0 && items.every((item) => itemEffectiveStatus(item, today) === 'paid')) {
    return 'completed'
  }
  return 'active'
}

function reindexItems(items: InstallmentItem[]): InstallmentItem[] {
  return items
    .slice()
    .sort((a, b) => a.index - b.index)
    .map((item, idx) => (item.index === idx + 1 ? item : { ...item, index: idx + 1 }))
}

/** Return one paid installment to unpaid. The linked expense is removed and the account balance comes back. */
export function unpayInstallmentItem(itemId: string, data: AppData, today = todayIso()): AppData {
  const item = data.items.find((row) => row.id === itemId)
  if (!item) throw new Error('قسط پیدا نشد')
  if (itemEffectiveStatus(item, today) !== 'paid') throw new Error('این قسط پرداخت نشده')
  if (item.transactionId && data.transactions.some((row) => row.id === item.transactionId)) {
    return deleteTransactionCascade(item.transactionId, data, today)
  }
  const nextItems = data.items.map((row) =>
    row.id === item.id ? { ...row, status: 'pending' as const, paidAt: undefined, transactionId: undefined } : row,
  )
  const plans = data.plans.map((plan) => {
    if (plan.id !== item.planId) return plan
    const planItems = nextItems.filter((row) => row.planId === plan.id)
    return { ...plan, status: nextPlanStatus(plan, planItems, today), updatedAt: Date.now() }
  })
  return { ...data, items: nextItems, plans }
}

/** Delete one transaction. Transfer legs are always removed together. Linked installment items are unpaid. Linked debt origin loans are removed; linked settlement/installment debt payments are reverted. */
export function deleteTransactionCascade(txId: string, data: AppData, today = todayIso()): AppData {
  const tx = data.transactions.find((row) => row.id === txId)
  if (!tx) throw new Error('تراکنش پیدا نشد')
  const removedTxIds = transferIdsToRemove(tx, data.transactions)
  const transactions = data.transactions.filter((row) => !removedTxIds.has(row.id))
  const { items, plans } = unpayItemsForRemovedTxs(data.items, data.plans, removedTxIds, today)
  const debts = data.debts
    ? data.debts
        .filter((d) => !d.transactionId || !removedTxIds.has(d.transactionId))
        .map((d) => {
          const settlementRemoved = Boolean(d.settlementTransactionId && removedTxIds.has(d.settlementTransactionId))
          const instChanged = Boolean(d.installments?.some((it) => it.transactionId && removedTxIds.has(it.transactionId)))
          if (!settlementRemoved && !instChanged) return d
          if (instChanged && d.installments?.length) {
            const nextInstallments = d.installments.map((it) =>
              it.transactionId && removedTxIds.has(it.transactionId)
                ? { ...it, status: 'pending' as const, paidAt: undefined, transactionId: undefined }
                : it,
            )
            const allPaid = nextInstallments.every((it) => it.status === 'paid')
            const draft: DebtLoan = {
              ...d,
              installments: nextInstallments,
              status: allPaid ? 'settled' : 'active',
              settledAt: allPaid ? d.settledAt : undefined,
              settlementTransactionId: settlementRemoved ? undefined : d.settlementTransactionId,
              updatedAt: Date.now(),
            }
            draft.repaidAmount = debtRepaidTotal(draft)
            return draft
          }
          return {
            ...d,
            status: 'active' as const,
            settledAt: undefined,
            repaidAmount: undefined,
            settlementTransactionId: undefined,
            updatedAt: Date.now(),
          }
        })
    : data.debts
  return rebalance({ ...data, transactions, items, plans, debts })
}

/** Check if a pocket has an active/open loan */
export function pocketHasOpenLoan(pocketId: string, debts: DebtLoan[] = []): boolean {
  return debts.some((d) => d.pocketId === pocketId && d.status === 'active')
}

/**
 * Delete a pocket:
 * - The main pocket cannot be deleted.
 * - Deleting another pocket archives it and moves its transactions and opening balance
 *   to the main pocket (or a chosen target pocket).
 * - Relinks debt loans if any.
 */
export function deletePocketCascade(
  pocketId: string,
  targetPocketId: string | undefined,
  data: AppData,
): AppData {
  const pockets = data.pockets ?? []
  const pocket = pockets.find((p) => p.id === pocketId)
  if (!pocket) throw new Error('جیب پیدا نشد')
  if (pocket.isMain) throw new Error('جیب اصلی قابل حذف نیست')

  // Find target pocket (either specified or main pocket of the same account)
  const accountPockets = pockets.filter((p) => p.accountId === pocket.accountId && !p.archived && p.id !== pocketId)
  const target = targetPocketId
    ? accountPockets.find((p) => p.id === targetPocketId)
    : accountPockets.find((p) => p.isMain)

  if (!target) {
    throw new Error('جیب مقصد پیدا نشد')
  }

  const now = Date.now()

  // Move transactions from this pocket to target pocket and clear matching forPocketId
  const nextTransactions = data.transactions.map((tx) => {
    const movePocket = tx.pocketId === pocketId
    const moveFor = tx.forPocketId === pocketId
    if (!movePocket && !moveFor) return tx
    const nextPocketId = movePocket ? target.id : tx.pocketId
    const nextForPocketId = moveFor ? undefined : tx.forPocketId
    return {
      ...tx,
      pocketId: nextPocketId,
      forPocketId: nextForPocketId === nextPocketId ? undefined : nextForPocketId,
      updatedAt: now,
    }
  })

  // Move pocket transfers or retarget them
  const nextPocketTransfers = (data.pocketTransfers ?? []).map((tr) => {
    if (tr.fromPocketId === pocketId || tr.toPocketId === pocketId) {
      return {
        ...tr,
        fromPocketId: tr.fromPocketId === pocketId ? target.id : tr.fromPocketId,
        toPocketId: tr.toPocketId === pocketId ? target.id : tr.toPocketId,
        updatedAt: now,
      }
    }
    return tr
  })

  // Transfer opening balance share to target pocket, archive deleted pocket, and detach linkedDebtId
  const nextPockets = pockets.map((p) => {
    if (p.id === pocketId) {
      return {
        ...p,
        archived: true,
        linkedDebtId: undefined,
        autoSyncDebt: false,
        updatedAt: now,
      }
    }
    if (p.id === target.id) {
      return {
        ...p,
        openingBalance: (p.openingBalance || 0) + (pocket.openingBalance || 0),
        updatedAt: now,
      }
    }
    return p
  })

  // Detach auto-sync flag for debts linked to the deleted pocket so history stays intact
  const nextDebts = data.debts?.map((d) =>
    d.pocketId === pocketId
      ? d.autoSyncedFromPocket
        ? { ...d, autoSyncedFromPocket: false, pocketId: undefined, updatedAt: now }
        : { ...d, pocketId: target.id, updatedAt: now }
      : d,
  )

  return rebalance({
    ...data,
    transactions: nextTransactions,
    pockets: nextPockets,
    pocketTransfers: nextPocketTransfers,
    debts: nextDebts,
  })
}

/** Update linked DebtLoan when a transaction's amount or pocket changes */
export function syncTransactionDebtLoan(
  tx: Transaction,
  debts: DebtLoan[] = [],
  pocketName?: string,
): DebtLoan[] {
  return debts.map((d) => {
    if (d.transactionId === tx.id && !d.autoSyncedFromPocket) {
      return {
        ...d,
        amount: tx.amount,
        pocketId: tx.pocketId,
        party: pocketName || d.party,
        updatedAt: Date.now(),
      }
    }
    return d
  })
}

/**
 * Determine the DebtLoan direction and live amount for a pocket's net obligation.
 * - `borrowed` role: always sync as user's debt (`borrowed`).
 * - `lent` role: always sync as user's receivable (`lent`).
 * - `auto` role:
 *    - For a non-main pocket (e.g. سهم مادر): if pocket owes others (net < 0) -> user is owed (`lent`);
 *      if others owe pocket (net > 0) -> user owes (`borrowed`).
 *    - For the main pocket (e.g. من): if main owes others (net < 0) -> user owes (`borrowed`);
 *      if others owe main (net > 0) -> user is owed (`lent`).
 */
export function resolvePocketDebtSyncState(
  pocket: Pocket,
  netDebtPosition: number,
  fallbackDirection: 'borrowed' | 'lent' = 'borrowed',
): { amount: number; direction: 'borrowed' | 'lent'; isSettled: boolean } {
  const role = pocket.linkedDebtRole || 'auto'
  const absAmount = Math.max(0, Math.abs(Math.round(netDebtPosition)))

  let direction: 'borrowed' | 'lent' = fallbackDirection
  if (role === 'borrowed' || role === 'lent') {
    direction = role
  } else if (netDebtPosition !== 0) {
    if (pocket.isMain) {
      direction = netDebtPosition < 0 ? 'borrowed' : 'lent'
    } else {
      direction = netDebtPosition < 0 ? 'lent' : 'borrowed'
    }
  }

  return {
    amount: absAmount,
    direction,
    isSettled: absAmount === 0,
  }
}

/**
 * Synchronize all DebtLoan records that are linked to active pockets with `autoSyncDebt !== false`.
 * Also automatically creates & links a live DebtLoan (both `lent` / طلب من and `borrowed` / بدهی من)
 * for non-own shared pockets (`!isOwn`, `autoSyncDebt !== false`) whenever they develop a non-zero
 * inter-pocket obligation and don't already have a manual DebtLoan linked.
 */
export function syncPocketLinkedDebts(
  data: Pick<AppData, 'accounts' | 'transactions' | 'pockets' | 'pocketTransfers'>,
  debts: DebtLoan[] = [],
  onlyAccountId?: string,
  today = todayIso(),
): { debts: DebtLoan[]; pockets: Pocket[]; changed: boolean; pocketsChanged: boolean } {
  const allPockets = data.pockets ?? []
  const candidatePockets = allPockets.filter(
    (p) =>
      !p.archived &&
      p.autoSyncDebt !== false &&
      (!onlyAccountId || p.accountId === onlyAccountId) &&
      (Boolean(p.linkedDebtId) || (!p.isMain && !p.isOwn)),
  )

  if (candidatePockets.length === 0) {
    return { debts, pockets: allPockets, changed: false, pocketsChanged: false }
  }

  const accountIds = new Set(candidatePockets.map((p) => p.accountId))
  const ledgerByAccount = new Map<string, ReturnType<typeof computePocketLedger>>()

  for (const accId of accountIds) {
    const account = data.accounts.find((a) => a.id === accId)
    if (!account) continue
    ledgerByAccount.set(
      accId,
      computePocketLedger(account, data.transactions, allPockets, data.pocketTransfers ?? []),
    )
  }

  const now = Date.now()
  let changed = false
  let pocketsChanged = false

  const activeLinked = candidatePockets.filter((p) => Boolean(p.linkedDebtId))
  const linkByDebtId = new Map<string, Pocket>(
    activeLinked.map((p) => [p.linkedDebtId!, p]),
  )

  let nextDebts = debts.map((d) => {
    const pocket = linkByDebtId.get(d.id)
    if (!pocket) return d
    const ledger = ledgerByAccount.get(pocket.accountId)
    const entry = ledger?.entries[pocket.id]
    if (!entry) return d

    const resolved = resolvePocketDebtSyncState(pocket, entry.netDebtPosition, d.direction)
    const nextStatus = resolved.isSettled ? 'settled' : 'active'
    const nextAmount = resolved.isSettled ? d.amount : resolved.amount
    const nextRepaid = resolved.isSettled ? nextAmount : 0
    const nextSettledAt = resolved.isSettled ? (d.settledAt || today) : undefined
    const nextDirection = resolved.direction

    if (
      d.status === nextStatus &&
      d.amount === nextAmount &&
      (d.repaidAmount ?? 0) === nextRepaid &&
      d.direction === nextDirection &&
      d.pocketId === pocket.id &&
      d.autoSyncedFromPocket === true &&
      d.settledAt === nextSettledAt
    ) {
      return d
    }

    changed = true
    return {
      ...d,
      direction: nextDirection,
      amount: nextAmount,
      repaidAmount: nextRepaid,
      status: nextStatus as DebtLoan['status'],
      settledAt: nextSettledAt,
      pocketId: pocket.id,
      autoSyncedFromPocket: true,
      updatedAt: now,
    }
  })

  // Auto-create DebtLoan records (both طلب من and بدهی من) for unlinked non-own shared pockets
  const unlinkedNonOwn = candidatePockets.filter((p) => !p.linkedDebtId && !p.isMain && !p.isOwn)
  const newLinks = new Map<string, string>()
  const createdDebts: DebtLoan[] = []

  for (const pocket of unlinkedNonOwn) {
    const ledger = ledgerByAccount.get(pocket.accountId)
    const entry = ledger?.entries[pocket.id]
    if (!entry || entry.netDebtPosition === 0) continue

    // Don't duplicate if user already has an active manual debt for this pocket
    const hasManualActive = nextDebts.some(
      (d) => d.pocketId === pocket.id && d.status === 'active' && !d.autoSyncedFromPocket,
    )
    if (hasManualActive) continue

    const account = data.accounts.find((a) => a.id === pocket.accountId)
    const resolved = resolvePocketDebtSyncState(
      { ...pocket, linkedDebtRole: 'auto', autoSyncDebt: true },
      entry.netDebtPosition,
      entry.netDebtPosition < 0 ? 'lent' : 'borrowed',
    )
    if (resolved.isSettled) continue

    const newDebtId = createId('debt')
    const newDebt: DebtLoan = {
      id: newDebtId,
      direction: resolved.direction,
      party: pocket.name,
      amount: resolved.amount,
      repaidAmount: 0,
      status: 'active',
      accountId: pocket.accountId,
      pocketId: pocket.id,
      autoSyncedFromPocket: true,
      note: `همگام‌سازی خودکار با جیب «${pocket.name}»${account ? ` در حساب ${account.name}` : ''}`,
      createdAt: now,
      updatedAt: now,
    }

    createdDebts.push(newDebt)
    newLinks.set(pocket.id, newDebtId)
    changed = true
  }

  if (createdDebts.length > 0) {
    nextDebts = [...createdDebts, ...nextDebts]
  }

  const nextPockets =
    newLinks.size > 0
      ? allPockets.map((p) => {
          const linkId = newLinks.get(p.id)
          if (!linkId) return p
          pocketsChanged = true
          return {
            ...p,
            linkedDebtId: linkId,
            linkedDebtRole: 'auto' as const,
            autoSyncDebt: true,
            updatedAt: now,
          }
        })
      : allPockets

  return {
    debts: changed ? nextDebts : debts,
    pockets: pocketsChanged ? nextPockets : allPockets,
    changed,
    pocketsChanged,
  }
}

/**
 * Hard-delete an account.
 * - All of its transactions go away.
 * - Transfer counterpart legs on other accounts go away too (double-entry stays consistent).
 * - Linked installment payments are reversed (items stay on the plan, unpaid).
 * - Plans that used this account as default are pointed at another active account when one exists.
 */
export function deleteAccountCascade(accountId: string, data: AppData, today = todayIso()): AppData {
  const account = data.accounts.find((row) => row.id === accountId)
  if (!account) throw new Error('حساب پیدا نشد')

  const removedTxIds = new Set<string>()
  for (const tx of data.transactions) {
    if (tx.accountId === accountId) {
      for (const id of transferIdsToRemove(tx, data.transactions)) removedTxIds.add(id)
    }
  }

  const transactions = data.transactions.filter((row) => !removedTxIds.has(row.id))
  const accounts = data.accounts.filter((row) => row.id !== accountId)
  const fallback = accounts.find((row) => !row.archived)
  const { items, plans: unpaidPlans } = unpayItemsForRemovedTxs(data.items, data.plans, removedTxIds, today)
  const plans = unpaidPlans.map((plan) =>
    plan.defaultAccountId === accountId
      ? { ...plan, defaultAccountId: fallback?.id, updatedAt: Date.now() }
      : plan,
  )
  return rebalance({ accounts, transactions, items, plans })
}

/**
 * Hard-delete a plan, every installment item, and every linked payment expense.
 * Account balances credit back because those expenses disappear.
 */
export function deletePlanCascade(planId: string, data: AppData): AppData {
  const plan = data.plans.find((row) => row.id === planId)
  if (!plan) throw new Error('برنامه پیدا نشد')
  const planItems = data.items.filter((item) => item.planId === planId)
  const removedTxIds = new Set<string>()
  for (const item of planItems) {
    if (item.transactionId) removedTxIds.add(item.transactionId)
  }
  return rebalance({
    ...data,
    transactions: data.transactions.filter((row) => !removedTxIds.has(row.id)),
    items: data.items.filter((item) => item.planId !== planId),
    plans: data.plans.filter((row) => row.id !== planId),
  })
}

/**
 * Hard-delete one installment item.
 * Paid item: linked expense is also deleted (payment reversed AND the slot leaves the schedule).
 * Remaining items are reindexed 1..n and plan.totalCount follows.
 * If nothing remains, the plan is deleted.
 *
 * Contrast with deleteTransactionCascade on the payment: that only unpays the item and keeps the slot.
 */
export function deleteInstallmentItemCascade(itemId: string, data: AppData, today = todayIso()): AppData {
  const item = data.items.find((row) => row.id === itemId)
  if (!item) throw new Error('قسط پیدا نشد')
  const plan = data.plans.find((row) => row.id === item.planId)
  if (!plan) throw new Error('برنامه پیدا نشد')

  const removedTxIds = new Set<string>()
  if (item.transactionId) removedTxIds.add(item.transactionId)

  const remaining = reindexItems(data.items.filter((row) => row.planId === plan.id && row.id !== itemId))
  const otherItems = data.items.filter((row) => row.planId !== plan.id)
  const transactions = data.transactions.filter((row) => !removedTxIds.has(row.id))

  if (remaining.length === 0) {
    return rebalance({
      ...data,
      transactions,
      items: otherItems,
      plans: data.plans.filter((row) => row.id !== plan.id),
    })
  }

  const nextPlan: InstallmentPlan = {
    ...plan,
    totalCount: remaining.length,
    status: nextPlanStatus(plan, remaining, today),
    updatedAt: Date.now(),
  }
  return rebalance({
    ...data,
    transactions,
    items: [...otherItems, ...remaining],
    plans: data.plans.map((row) => (row.id === plan.id ? nextPlan : row)),
  })
}

function accountRowKey(row: Account): string {
  return `${row.id}|${row.name}|${row.type}|${row.archived}|${row.openingBalance}|${row.createdAt}|${row.updatedAt}`
}

function txRowKey(row: Transaction): string {
  return `${row.id}|${row.kind}|${row.amount}|${row.accountId}|${row.counterpartyAccountId ?? ''}|${row.transferId ?? ''}|${row.installmentItemId ?? ''}|${row.categoryId}|${row.note}|${row.date}|${row.createdAt}`
}

function planRowKey(row: InstallmentPlan): string {
  return `${row.id}|${row.name}|${row.installmentAmount}|${row.totalCount}|${row.startDate}|${row.defaultAccountId}|${row.status}|${row.kind ?? ''}|${row.principal ?? ''}|${row.annualRatePercent ?? ''}|${row.updatedAt}`
}

function itemRowKey(row: InstallmentItem): string {
  return `${row.id}|${row.planId}|${row.index}|${row.dueDate}|${row.amount}|${row.status}|${row.paidAt ?? ''}|${row.transactionId ?? ''}`
}

export function patchToWrites(
  prev: AppData,
  next: AppData,
): {
  putAccounts: Account[]
  deleteAccountIds: string[]
  putTransactions: Transaction[]
  deleteTransactionIds: string[]
  putPlans: InstallmentPlan[]
  deletePlanIds: string[]
  putItems: InstallmentItem[]
  deleteItemIds: string[]
} {
  const prevAcc = new Map(prev.accounts.map((row) => [row.id, row]))
  const nextAcc = new Map(next.accounts.map((row) => [row.id, row]))
  const prevTx = new Map(prev.transactions.map((row) => [row.id, row]))
  const nextTx = new Map(next.transactions.map((row) => [row.id, row]))
  const prevPlan = new Map(prev.plans.map((row) => [row.id, row]))
  const nextPlan = new Map(next.plans.map((row) => [row.id, row]))
  const prevItem = new Map(prev.items.map((row) => [row.id, row]))
  const nextItem = new Map(next.items.map((row) => [row.id, row]))

  return {
    putAccounts: next.accounts.filter((row) => {
      const prior = prevAcc.get(row.id)
      return !prior || accountRowKey(prior) !== accountRowKey(row)
    }),
    deleteAccountIds: prev.accounts.filter((row) => !nextAcc.has(row.id)).map((row) => row.id),
    putTransactions: next.transactions.filter((row) => {
      const prior = prevTx.get(row.id)
      return !prior || txRowKey(prior) !== txRowKey(row)
    }),
    deleteTransactionIds: prev.transactions.filter((row) => !nextTx.has(row.id)).map((row) => row.id),
    putPlans: next.plans.filter((row) => {
      const prior = prevPlan.get(row.id)
      return !prior || planRowKey(prior) !== planRowKey(row)
    }),
    deletePlanIds: prev.plans.filter((row) => !nextPlan.has(row.id)).map((row) => row.id),
    putItems: next.items.filter((row) => {
      const prior = prevItem.get(row.id)
      return !prior || itemRowKey(prior) !== itemRowKey(row)
    }),
    deleteItemIds: prev.items.filter((row) => !nextItem.has(row.id)).map((row) => row.id),
  }
}
