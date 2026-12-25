import type { Account, Pocket, PocketTransfer, Transaction, TxKind } from '../types'

const INFLOW: ReadonlySet<string> = new Set(['income', 'transferIn'])
const OUTFLOW: ReadonlySet<string> = new Set(['expense', 'transferOut', 'transfer'])

/** Effect of one transaction on an account. Legacy Sprint 1 `transfer` legs are supported. */
export function transactionDelta(tx: Transaction, accountId: string): number {
  const kind = tx.kind as TxKind | 'transfer'
  if (tx.accountId === accountId) {
    if (INFLOW.has(kind)) return tx.amount
    if (OUTFLOW.has(kind)) return -tx.amount
    return 0
  }
  if (kind === 'transfer' && tx.counterpartyAccountId === accountId) {
    return tx.amount
  }
  return 0
}

export function netTransactionDelta(transactions: Transaction[], accountId: string): number {
  let net = 0
  for (const tx of transactions) net += transactionDelta(tx, accountId)
  return net
}

/** openingBalance + income − expense − transferOut + transferIn */
export function computeBalance(openingBalance: number, transactions: Transaction[], accountId: string): number {
  return openingBalance + netTransactionDelta(transactions, accountId)
}

export function withComputedBalance(
  account: Omit<Account, 'balance'> & { balance?: number },
  transactions: Transaction[],
): Account {
  const openingBalance = account.openingBalance
  return {
    ...account,
    openingBalance,
    balance: computeBalance(openingBalance, transactions, account.id),
  }
}

export function deriveOpeningBalance(
  storedBalance: number,
  transactions: Transaction[],
  accountId: string,
): number {
  return storedBalance - netTransactionDelta(transactions, accountId)
}

export function incomeExpenseTotals(transactions: Transaction[]): { income: number; expense: number } {
  let income = 0
  let expense = 0
  for (const tx of transactions) {
    if (tx.kind === 'income') income += tx.amount
    else if (tx.kind === 'expense') expense += tx.amount
  }
  return { income, expense }
}

export function hydrateAccounts(
  accounts: Array<Omit<Account, 'balance'> & { balance?: number; openingBalance?: number }>,
  transactions: Transaction[],
): Account[] {
  return accounts.map((raw) => {
    const opening =
      typeof raw.openingBalance === 'number'
        ? raw.openingBalance
        : deriveOpeningBalance(raw.balance ?? 0, transactions, raw.id)
    return withComputedBalance({ ...raw, openingBalance: opening }, transactions)
  })
}

export interface PocketCounterpartyAmount {
  pocketId: string
  name: string
  amount: number
}

export interface PocketObligation {
  fromPocketId: string
  fromPocketName: string
  toPocketId: string
  toPocketName: string
  amount: number
}

export interface PocketLedgerEntry {
  pocketId: string
  name: string
  isMain: boolean
  isOwn: boolean
  openingBalance: number
  /** Raw ledger position before sequential overdraft coverage (may be negative). */
  rawBalance: number
  /** Spendable balance shown to user (>= 0 whenever accountBalance >= 0; sums to accountBalance). */
  displayBalance: number
  /** Amount this pocket owes other pockets due to overdraft coverage. */
  totalOwed: number
  /** Amount other pockets owe this pocket for covering their overdraft. */
  totalReceivable: number
  /** Signed net obligation: > 0 means others owe this pocket (طلبکار), < 0 means this pocket owes others (بدهکار). */
  netDebtPosition: number
  /** Uncovered deficit when the entire bank account lacks funds. */
  uncoveredShortfall: number
  owesTo: PocketCounterpartyAmount[]
  owedBy: PocketCounterpartyAmount[]
  totalExpense: number
  totalIncome: number
  priorityOrder: number
}

export interface PocketLedgerResult {
  accountId: string
  accountBalance: number
  orderedPockets: Pocket[]
  entries: Record<string, PocketLedgerEntry>
  obligations: PocketObligation[]
  totalUncoveredShortfall: number
}

function sortPocketsForCoverage(pockets: Pocket[]): Pocket[] {
  return [...pockets].sort((a, b) => {
    const ap = typeof a.priorityOrder === 'number' ? a.priorityOrder : (a.isMain ? -1 : Number.MAX_SAFE_INTEGER)
    const bp = typeof b.priorityOrder === 'number' ? b.priorityOrder : (b.isMain ? -1 : Number.MAX_SAFE_INTEGER)
    if (ap !== bp) return ap - bp
    if (a.isMain !== b.isMain) return a.isMain ? -1 : 1
    return (a.createdAt || 0) - (b.createdAt || 0)
  })
}

/**
 * Full shared-pocket ledger calculation for one account.
 *
 * Rules:
 * 1. The real bank balance (accountBalance) is never altered by pocket bookkeeping.
 * 2. Expenses with `forPocketId` charge the beneficiary pocket (`forPocketId`) while remembering
 *    `pocketId` as the preferred creditor if the beneficiary goes into overdraft.
 * 3. Old transactions without `pocketId` belong to the main pocket.
 * 4. If any pocket's raw balance is negative, its displayed spendable balance becomes `0` and
 *    its shortfall is covered sequentially from positive pockets (preferred payer first, then
 *    priorityOrder: main pocket first by default, then creation order).
 * 5. Any later deposit into the debtor pocket automatically reduces/clears the raw deficit first,
 *    settling debts before increasing spendable balance.
 */
export function computePocketLedger(
  account: { id: string; balance?: number; openingBalance?: number },
  transactions: Transaction[],
  pockets: Pocket[],
  transfers: PocketTransfer[] = [],
): PocketLedgerResult {
  const accountPockets = pockets.filter((p) => p.accountId === account.id && !p.archived)
  const accountBalance =
    typeof account.balance === 'number'
      ? account.balance
      : computeBalance(account.openingBalance ?? 0, transactions, account.id)

  const orderedPockets = sortPocketsForCoverage(accountPockets)
  const entries: Record<string, PocketLedgerEntry> = {}
  const obligations: PocketObligation[] = []

  if (orderedPockets.length === 0) {
    return {
      accountId: account.id,
      accountBalance,
      orderedPockets,
      entries,
      obligations,
      totalUncoveredShortfall: 0,
    }
  }

  const byId = new Map<string, Pocket>(orderedPockets.map((p) => [p.id, p]))
  const mainPocket = orderedPockets.find((p) => p.isMain)

  // Raw balances & activity counters
  const raw: Record<string, number> = {}
  const totalExp: Record<string, number> = {}
  const totalInc: Record<string, number> = {}
  // Preferred creditor amounts: debtorId -> payerId -> weight (for cross-pocket expenses)
  const preferredPayerWeights = new Map<string, Map<string, number>>()

  for (const p of orderedPockets) {
    raw[p.id] = p.isMain ? 0 : (p.openingBalance || 0)
    totalExp[p.id] = 0
    totalInc[p.id] = 0
  }

  let nonMainSum = 0
  for (const tx of transactions) {
    if (tx.accountId !== account.id) continue
    const effectiveBeneficiary =
      tx.kind === 'expense' && tx.forPocketId && byId.has(tx.forPocketId)
        ? tx.forPocketId
        : tx.pocketId

    const targetId =
      effectiveBeneficiary && byId.has(effectiveBeneficiary)
        ? effectiveBeneficiary
        : mainPocket?.id

    if (!targetId) continue
    const delta = transactionDelta(tx, account.id)

    if (tx.kind === 'expense') totalExp[targetId] += tx.amount
    else if (tx.kind === 'income') totalInc[targetId] += tx.amount

    // Track preferred payer when an expense is paid from pocket A for pocket B
    if (
      tx.kind === 'expense' &&
      tx.forPocketId &&
      tx.pocketId &&
      tx.forPocketId !== tx.pocketId &&
      byId.has(tx.forPocketId) &&
      byId.has(tx.pocketId)
    ) {
      let inner = preferredPayerWeights.get(tx.forPocketId)
      if (!inner) {
        inner = new Map<string, number>()
        preferredPayerWeights.set(tx.forPocketId, inner)
      }
      inner.set(tx.pocketId, (inner.get(tx.pocketId) || 0) + tx.amount)
    }

    if (mainPocket && targetId === mainPocket.id) continue
    raw[targetId] += delta
  }

  for (const tr of transfers) {
    if (tr.accountId !== account.id) continue
    if (tr.toPocketId && byId.has(tr.toPocketId) && !(mainPocket && tr.toPocketId === mainPocket.id)) {
      raw[tr.toPocketId] += tr.amount
    }
    if (tr.fromPocketId && byId.has(tr.fromPocketId) && !(mainPocket && tr.fromPocketId === mainPocket.id)) {
      raw[tr.fromPocketId] -= tr.amount
    }
  }

  for (const p of orderedPockets) {
    if (mainPocket && p.id === mainPocket.id) continue
    nonMainSum += raw[p.id]
  }
  if (mainPocket) {
    raw[mainPocket.id] = accountBalance - nonMainSum
  }

  // Sequential overdraft coverage
  const display: Record<string, number> = {}
  const uncovered: Record<string, number> = {}
  const owesMap = new Map<string, Map<string, number>>()
  const owedByMap = new Map<string, Map<string, number>>()

  for (const p of orderedPockets) {
    display[p.id] = raw[p.id] > 0 ? raw[p.id] : 0
    uncovered[p.id] = 0
  }

  const debtors = orderedPockets.filter((p) => raw[p.id] < 0)

  for (const debtor of debtors) {
    let deficit = -raw[debtor.id]
    const pref = preferredPayerWeights.get(debtor.id)

    // Preferred payers cover first, then remaining positive pockets in priorityOrder
    const candidateOrder = [...orderedPockets]
      .filter((p) => p.id !== debtor.id && display[p.id] > 0)
      .sort((a, b) => {
        const wa = pref?.get(a.id) ?? 0
        const wb = pref?.get(b.id) ?? 0
        if (wa > 0 || wb > 0) {
          if (wa === 0) return 1
          if (wb === 0) return -1
          return wb - wa
        }
        return 0
      })

    for (const creditor of candidateOrder) {
      if (deficit <= 0) break
      const available = display[creditor.id]
      if (available <= 0) continue
      const cover = Math.min(deficit, available)
      display[creditor.id] -= cover
      deficit -= cover

      let dOwes = owesMap.get(debtor.id)
      if (!dOwes) {
        dOwes = new Map<string, number>()
        owesMap.set(debtor.id, dOwes)
      }
      dOwes.set(creditor.id, (dOwes.get(creditor.id) || 0) + cover)

      let cOwed = owedByMap.get(creditor.id)
      if (!cOwed) {
        cOwed = new Map<string, number>()
        owedByMap.set(creditor.id, cOwed)
      }
      cOwed.set(debtor.id, (cOwed.get(debtor.id) || 0) + cover)

      obligations.push({
        fromPocketId: debtor.id,
        fromPocketName: debtor.name,
        toPocketId: creditor.id,
        toPocketName: creditor.name,
        amount: cover,
      })
    }

    if (deficit > 0) {
      uncovered[debtor.id] = deficit
    }
  }

  let totalUncoveredShortfall = 0
  for (let i = 0; i < orderedPockets.length; i++) {
    const p = orderedPockets[i]
    const owesTo: PocketCounterpartyAmount[] = []
    const owedBy: PocketCounterpartyAmount[] = []
    let totalOwed = 0
    let totalReceivable = 0

    const dOwes = owesMap.get(p.id)
    if (dOwes) {
      for (const [cid, amt] of dOwes.entries()) {
        if (amt <= 0) continue
        totalOwed += amt
        owesTo.push({ pocketId: cid, name: byId.get(cid)?.name ?? 'جیب دیگر', amount: amt })
      }
    }
    const cOwed = owedByMap.get(p.id)
    if (cOwed) {
      for (const [did, amt] of cOwed.entries()) {
        if (amt <= 0) continue
        totalReceivable += amt
        owedBy.push({ pocketId: did, name: byId.get(did)?.name ?? 'جیب دیگر', amount: amt })
      }
    }

    const uncov = uncovered[p.id] || 0
    totalUncoveredShortfall += uncov
    const totalDebtInclUncovered = totalOwed + uncov

    entries[p.id] = {
      pocketId: p.id,
      name: p.name,
      isMain: Boolean(p.isMain),
      isOwn: Boolean(p.isOwn),
      openingBalance: p.openingBalance || 0,
      rawBalance: raw[p.id],
      displayBalance: display[p.id],
      totalOwed,
      totalReceivable,
      netDebtPosition: totalReceivable - totalDebtInclUncovered,
      uncoveredShortfall: uncov,
      owesTo,
      owedBy,
      totalExpense: totalExp[p.id] || 0,
      totalIncome: totalInc[p.id] || 0,
      priorityOrder: typeof p.priorityOrder === 'number' ? p.priorityOrder : i,
    }
  }

  return {
    accountId: account.id,
    accountBalance,
    orderedPockets,
    entries,
    obligations,
    totalUncoveredShortfall,
  }
}

/**
 * Computes the displayed spendable balance of each pocket in an account.
 * Pockets with deficits display `0`, and covering pockets are reduced by the covered amount
 * so the total of displayed balances equals the real account balance whenever >= 0.
 */
export function computePocketBalances(
  account: { id: string; balance?: number; openingBalance?: number },
  transactions: Transaction[],
  pockets: Pocket[],
  transfers: PocketTransfer[] = [],
): Record<string, number> {
  const ledger = computePocketLedger(account, transactions, pockets, transfers)
  const result: Record<string, number> = {}
  for (const [id, entry] of Object.entries(ledger.entries)) {
    result[id] = entry.displayBalance
  }
  return result
}

export interface PocketSummary {
  pocketId: string
  name: string
  isMain: boolean
  isOwn: boolean
  allocatedBalance: number
  totalExpense: number
  totalIncome: number
  netDelta: number
  balance: number
  rawBalance: number
  totalOwed: number
  totalReceivable: number
  netDebtPosition: number
}

export function computePocketBreakdowns(
  account: { id: string; balance?: number; openingBalance?: number },
  transactions: Transaction[],
  pockets: Pocket[],
  transfers: PocketTransfer[] = [],
): Record<string, PocketSummary> {
  const ledger = computePocketLedger(account, transactions, pockets, transfers)
  const result: Record<string, PocketSummary> = {}

  for (const p of ledger.orderedPockets) {
    const entry = ledger.entries[p.id]
    let allocated = p.openingBalance || 0

    for (const tr of transfers) {
      if (tr.accountId !== account.id) continue
      if (tr.toPocketId === p.id) allocated += tr.amount
      if (tr.fromPocketId === p.id) allocated -= tr.amount
    }

    result[p.id] = {
      pocketId: p.id,
      name: p.name,
      isMain: entry.isMain,
      isOwn: entry.isOwn,
      allocatedBalance: allocated,
      totalExpense: entry.totalExpense,
      totalIncome: entry.totalIncome,
      netDelta: entry.totalIncome - entry.totalExpense,
      balance: entry.displayBalance,
      rawBalance: entry.rawBalance,
      totalOwed: entry.totalOwed,
      totalReceivable: entry.totalReceivable,
      netDebtPosition: entry.netDebtPosition,
    }
  }

  return result
}

