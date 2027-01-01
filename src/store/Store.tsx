import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as db from '../db/db'
import { sortTransactions } from '../db/db'
import { demoDataset } from '../db/seed'
import { DEMO_ACCOUNT_ID, getActiveAccountId } from '../lib/accountRegistry'
import { computePocketLedger, hydrateAccounts } from '../lib/balance'
import * as hesabyarBusiness from '../lib/business'
import { stampChanged } from '../lib/syncMerge'
import {
  deleteAccountCascade,
  deleteInstallmentItemCascade,
  deletePlanCascade,
  deletePocketCascade,
  nextPlanStatus,
  resolvePocketDebtSyncState,
  syncPocketLinkedDebts,
  unpayInstallmentItem,
  patchToWrites,
  type AppData,
} from '../lib/cascade'
import {
  CATEGORIES,
  INSTALLMENT_CATEGORY_ID,
  canDeleteCategory,
  canRenameCategory,
  isProtectedCategory,
  transactionsAfterCategoryDelete,
  validateCategoryName,
} from '../lib/categories'
import { createId } from '../lib/ids'
import {
  defaultPayNote,
  generateInstallmentItems,
  itemEffectiveStatus,
  paidCount,
  planHasPayment,
  scheduleForPlanInput,
  validatePlanInput,
  validatePlanUpdate,
} from '../lib/installments'
import { isValidIsoDate, todayIso } from '../lib/iso'
import { actorStamp } from '../lib/actor'
import { validateAccountName, validateAmount } from '../lib/money'
import { applyShareToData, type SharePayload } from '../lib/share'
import {
  getStableUserId,
  isIncomingSharedAsset,
  serializeInstallmentShareDetails,
  syncSharedAssetState,
} from '../lib/userShare'
import type {
  Account,
  AccountClassification,
  Category,
  CreateAccountInput,
  CreateInstallmentPlanInput,
  DebtLoan,
  InstallmentItem,
  InstallmentPlan,
  Pocket,
  PocketDebtRole,
  PocketTransfer,
  QuickEntryInput,
  Transaction,
  TransferInput,
  UpdateInstallmentItemInput,
  UpdateInstallmentPlanInput,
  UpdateTransactionInput,
} from '../types'

interface StoreValue {
  ready: boolean
  error: string | null
  accounts: Account[]
  transactions: Transaction[]
  plans: InstallmentPlan[]
  items: InstallmentItem[]
  pockets: Pocket[]
  pocketTransfers: PocketTransfer[]
  customCategories: Category[]
  activeAccounts: Account[]
  totalBalance: number
  refresh: () => Promise<void>
  createAccount: (input: CreateAccountInput) => Promise<Account>
  updateAccount: (id: string, patch: { name?: string; type?: Account['type']; classification?: AccountClassification; accountNumber?: string; smsSenders?: string[]; cardId?: string | null }) => Promise<void>
  archiveAccount: (id: string) => Promise<void>
  restoreAccount: (id: string) => Promise<void>
  deleteAccount: (id: string) => Promise<void>
  createPocket: (input: { accountId: string; name: string; isOwn?: boolean; openingBalance?: number; priorityOrder?: number }) => Promise<Pocket>
  updatePocket: (id: string, patch: { name?: string; isOwn?: boolean; openingBalance?: number; priorityOrder?: number; linkedDebtId?: string | null; linkedDebtRole?: PocketDebtRole; autoSyncDebt?: boolean }) => Promise<void>
  deletePocket: (id: string, targetPocketId?: string) => Promise<void>
  convertPocketToDebt: (input: { pocketId: string; party?: string; role: PocketDebtRole; note?: string; dueDate?: string }) => Promise<DebtLoan>
  linkPocketToDebt: (input: { pocketId: string; debtId: string; role: PocketDebtRole }) => Promise<void>
  unlinkPocketDebt: (pocketId: string) => Promise<void>
  addPocketTransfer: (input: { accountId: string; fromPocketId: string; toPocketId: string; amount: number; note?: string; date?: string }) => Promise<PocketTransfer>
  deletePocketTransfer: (id: string) => Promise<void>
  addQuickEntry: (input: QuickEntryInput) => Promise<Transaction>
  addTransfer: (input: TransferInput) => Promise<void>
  updateTransaction: (id: string, patch: UpdateTransactionInput) => Promise<void>
  deleteTransaction: (id: string) => Promise<void>
  createInstallmentPlan: (input: CreateInstallmentPlanInput) => Promise<InstallmentPlan>
  updateInstallmentPlan: (id: string, patch: UpdateInstallmentPlanInput) => Promise<void>
  updateInstallmentItem: (id: string, patch: UpdateInstallmentItemInput) => Promise<void>
  archiveInstallmentPlan: (id: string) => Promise<void>
  restoreInstallmentPlan: (id: string) => Promise<void>
  deleteInstallmentPlan: (id: string) => Promise<void>
  deleteInstallmentItem: (id: string) => Promise<void>
  payInstallment: (itemId: string, accountId?: string, note?: string, categoryId?: string) => Promise<void>
  unpayInstallment: (itemId: string) => Promise<void>
  resetDemo: () => Promise<void>
  wipeAll: () => Promise<void>
  createCategory: (kind: 'expense' | 'income', name: string) => Promise<Category>
  renameCategory: (id: string, name: string) => Promise<void>
  deleteCategory: (id: string) => Promise<void>
  attachShare: (accountId: string, shareId: string) => Promise<void>
  addSharedAccount: (input: {
    id: string
    name: string
    type?: Account['type']
    classification?: AccountClassification
    balance: number
    accountNumber?: string
    shareId: string
    ownerDisplayName?: string
    ownerUserId?: string
    recipientUserId?: string
    sourceAssetId?: string
  }) => Promise<void>
  removeSharedAccount: (shareIdOrAccountId: string) => Promise<void>
  upsertSharedInstallmentPlan: (input: { plan: InstallmentPlan; items: InstallmentItem[] }) => Promise<void>
  removeSharedInstallmentPlan: (shareIdOrPlanId: string) => Promise<void>
  applyShared: (ledgerId: string, payload: SharePayload) => Promise<void>
  importCloud: (data: {
    accounts: Account[]
    transactions: Transaction[]
    plans: InstallmentPlan[]
    items: InstallmentItem[]
    pockets?: Pocket[]
    pocketTransfers?: PocketTransfer[]
    customCategories?: Category[]
  }) => Promise<void>
}

const StoreContext = createContext<StoreValue | null>(null)

let readLiveImpl: () => AppData = () => ({
  accounts: [],
  transactions: [],
  plans: [],
  items: [],
  pockets: [],
  pocketTransfers: [],
})

export function readLiveStore() {
  return readLiveImpl()
}

function hydrateSnapshot(data: AppData): AppData {
  return {
    ...data,
    accounts: hydrateAccounts(data.accounts, data.transactions).sort((a, b) => a.createdAt - b.createdAt),
    transactions: sortTransactions(data.transactions),
    plans: data.plans.slice().sort((a, b) => a.createdAt - b.createdAt),
    items: data.items.slice().sort((a, b) => a.index - b.index),
    pockets: (data.pockets ?? []).slice().sort((a, b) => a.createdAt - b.createdAt),
    pocketTransfers: (data.pocketTransfers ?? []).slice().sort((a, b) => b.createdAt - a.createdAt),
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [plans, setPlans] = useState<InstallmentPlan[]>([])
  const [items, setItems] = useState<InstallmentItem[]>([])
  const [pockets, setPockets] = useState<Pocket[]>([])
  const [pocketTransfers, setPocketTransfers] = useState<PocketTransfer[]>([])
  const [customCategories, setCustomCategories] = useState<Category[]>([])
  const dataRef = useRef<AppData>({ accounts, transactions, plans, items, pockets, pocketTransfers })
  dataRef.current = { accounts, transactions, plans, items, pockets, pocketTransfers }
  readLiveImpl = () => dataRef.current

  const applySnapshot = useCallback((data: AppData) => {
    const next = hydrateSnapshot(data)
    dataRef.current = next
    setAccounts(next.accounts)
    setTransactions(next.transactions)
    setPlans(next.plans)
    setItems(next.items)
    setPockets(next.pockets ?? [])
    setPocketTransfers(next.pocketTransfers ?? [])
  }, [])

  const persistSnapshot = useCallback(
    async (prev: AppData, rawNext: AppData) => {
      // Every changed row gets a fresh updatedAt so the per-row cloud merge can order edits.
      const now = Date.now()
      const next: AppData = {
        ...rawNext,
        accounts: stampChanged(prev.accounts, rawNext.accounts, now, ['balance']),
        transactions: stampChanged(prev.transactions, rawNext.transactions, now),
        plans: stampChanged(prev.plans, rawNext.plans, now),
        items: stampChanged(prev.items, rawNext.items, now),
        pockets: rawNext.pockets ? stampChanged(prev.pockets, rawNext.pockets, now) : rawNext.pockets,
        pocketTransfers: rawNext.pocketTransfers
          ? stampChanged(prev.pocketTransfers, rawNext.pocketTransfers, now)
          : rawNext.pocketTransfers,
      }
      const hydrated = hydrateSnapshot(next)
      applySnapshot(hydrated)
      try {
        await db.applyDataPatch(patchToWrites(prev, hydrated))
        if (hydrated.pockets) await db.putPockets(hydrated.pockets)
        if (hydrated.pocketTransfers) await db.putPocketTransfers(hydrated.pocketTransfers)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
      } catch (err) {
        applySnapshot(prev)
        throw err
      }
    },
    [applySnapshot],
  )

  const refresh = useCallback(async () => {
    const [raw, txs, nextPlans, nextItems, nextPockets, nextPocketTransfers] = await Promise.all([
      db.listRawAccounts(),
      db.listTransactions(),
      db.listInstallmentPlans(),
      db.listInstallmentItems(),
      db.listPockets(),
      db.listPocketTransfers(),
    ])
    let resolvedPockets = nextPockets
    if (resolvedPockets.length === 0 && raw.length > 0 && getActiveAccountId() === DEMO_ACCOUNT_ID) {
      const demo = demoDataset()
      const known = new Set(raw.map((a) => a.id))
      resolvedPockets = demo.pockets.filter((p) => known.has(p.accountId))
      if (resolvedPockets.length) await db.putPockets(resolvedPockets)
    }
    const hydratedAccounts = hydrateAccounts(raw, txs)
    const existingDebts = (await db.getKv<DebtLoan[]>('debts')) ?? []
    const syncedRes = syncPocketLinkedDebts(
      { accounts: hydratedAccounts, transactions: txs, pockets: resolvedPockets, pocketTransfers: nextPocketTransfers },
      existingDebts,
    )
    if (syncedRes.pocketsChanged) {
      resolvedPockets = syncedRes.pockets
      await db.putPockets(resolvedPockets)
    }
    if (syncedRes.changed) {
      await db.setKv('debts', syncedRes.debts)
      window.dispatchEvent(new Event('hy-debts-updated'))
    }
    applySnapshot({
      accounts: hydratedAccounts,
      transactions: txs,
      plans: nextPlans,
      items: nextItems,
      pockets: resolvedPockets,
      pocketTransfers: nextPocketTransfers,
    })
  }, [applySnapshot])

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setError((current) => current ?? 'باز کردن ذخیره‌سازی محلی طول کشید. صفحه را یک‌بار تازه کنید.')
      setReady(true)
    }, 8000)
    ;(async () => {
      try {
        await refresh()
        const customsRaw = await db.getKv<Category[]>('customCategories')
        const customs = Array.isArray(customsRaw) ? customsRaw : []
        if (cancelled) return
        setCustomCategories(customs.filter((c) => c && c.id !== 'transfer' && c.kind !== 'transfer'))
        setError(null)
        setReady(true)
      } catch (err) {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'خطای ذخیره‌سازی')
        setReady(true)
      } finally {
        window.clearTimeout(timer)
      }
    })()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [refresh])

  const activeAccounts = useMemo(() => accounts.filter((a) => !a.archived), [accounts])
  const totalBalance = useMemo(
    () => activeAccounts.reduce((sum, a) => sum + a.balance, 0),
    [activeAccounts],
  )

  const createAccount = useCallback(async (input: CreateAccountInput) => {
    const nameError = validateAccountName(input.name)
    if (nameError) throw new Error(nameError)
    if (input.initialBalance < 0 || !Number.isInteger(input.initialBalance)) {
      throw new Error('موجودی اولیه نامعتبر است')
    }
    const now = Date.now()
    const account: Account = {
      id: createId('acc'),
      name: input.name.trim(),
      type: input.type,
      classification: input.classification ?? 'cash',
      accountNumber: input.accountNumber?.trim() || undefined,
      smsSenders: input.smsSenders && input.smsSenders.length > 0 ? input.smsSenders : undefined,
      archived: false,
      openingBalance: input.initialBalance,
      balance: input.initialBalance,
      createdAt: now,
      updatedAt: now,
      cardId: input.cardId,
      isShared: false,
      ownerUserId: input.ownerUserId ?? getStableUserId(),
    }
    const prev = dataRef.current
    await persistSnapshot(prev, { ...prev, accounts: [...prev.accounts, account] })
    return account
  }, [persistSnapshot])

  const addSharedAccount = useCallback(async (input: {
    id: string
    name: string
    type?: Account['type']
    classification?: AccountClassification
    balance: number
    accountNumber?: string
    shareId: string
    ownerDisplayName?: string
    ownerUserId?: string
    recipientUserId?: string
    sourceAssetId?: string
  }) => {
    const prev = dataRef.current
    if (
      prev.accounts.some(
        (a) =>
          a.shareId === input.shareId ||
          a.id === input.id ||
          (input.sourceAssetId && a.sourceAssetId === input.sourceAssetId),
      )
    ) {
      return
    }
    const now = Date.now()
    const acc: Account = {
      id: input.id,
      name: input.name,
      type: input.type || 'bank',
      classification: input.classification || 'cash',
      archived: false,
      openingBalance: input.balance,
      balance: input.balance,
      accountNumber: input.accountNumber,
      createdAt: now,
      updatedAt: now,
      shareId: input.shareId,
      isShared: true,
      ownerDisplayName: input.ownerDisplayName,
      ownerUserId: input.ownerUserId,
      recipientUserId: input.recipientUserId ?? getStableUserId(),
      sourceAssetId: input.sourceAssetId,
    }
    await persistSnapshot(prev, { ...prev, accounts: [...prev.accounts, acc] })
  }, [persistSnapshot])

  const removeSharedAccount = useCallback(async (shareIdOrAccountId: string) => {
    const prev = dataRef.current
    const nextAccounts = prev.accounts.filter(
      (a) => a.id !== shareIdOrAccountId && a.shareId !== shareIdOrAccountId,
    )
    await persistSnapshot(prev, { ...prev, accounts: nextAccounts })
  }, [persistSnapshot])

  const upsertSharedInstallmentPlan = useCallback(async (input: { plan: InstallmentPlan; items: InstallmentItem[] }) => {
    const prev = dataRef.current
    const myId = getStableUserId()
    const incomingPlan: InstallmentPlan = {
      ...input.plan,
      isShared: true,
      recipientUserId: input.plan.recipientUserId ?? myId,
    }
    const existing = prev.plans.find(
      (p) =>
        p.id === incomingPlan.id ||
        (incomingPlan.shareId && p.shareId === incomingPlan.shareId) ||
        (incomingPlan.sourceAssetId && p.sourceAssetId === incomingPlan.sourceAssetId),
    )
    const targetPlanId = existing?.id ?? incomingPlan.id
    const nextPlan: InstallmentPlan = existing
      ? {
          ...existing,
          ...incomingPlan,
          id: targetPlanId,
          createdAt: existing.createdAt,
        }
      : incomingPlan

    const nextPlanItems: InstallmentItem[] = input.items.map((item) => ({
      ...item,
      id: item.id || `${targetPlanId}_i_${item.index}`,
      planId: targetPlanId,
      transactionId: undefined,
    }))

    const existingItems = prev.items.filter((i) => i.planId === targetPlanId)
    if (
      existing &&
      JSON.stringify(existing) === JSON.stringify(nextPlan) &&
      JSON.stringify(existingItems) === JSON.stringify(nextPlanItems)
    ) {
      return
    }

    const nextPlans = existing
      ? prev.plans.map((p) => (p.id === targetPlanId ? nextPlan : p))
      : [...prev.plans, nextPlan]
    const nextItems = [
      ...prev.items.filter((i) => i.planId !== targetPlanId),
      ...nextPlanItems,
    ]

    const { withoutSync } = await import('../lib/sync')
    await withoutSync(() => persistSnapshot(prev, { ...prev, plans: nextPlans, items: nextItems }))
  }, [persistSnapshot])

  const removeSharedInstallmentPlan = useCallback(async (shareIdOrPlanId: string) => {
    const prev = dataRef.current
    const target = prev.plans.find(
      (p) => p.id === shareIdOrPlanId || p.shareId === shareIdOrPlanId || p.sourceAssetId === shareIdOrPlanId,
    )
    if (!target) return
    const nextPlans = prev.plans.filter((p) => p.id !== target.id)
    const nextItems = prev.items.filter((i) => i.planId !== target.id)
    const { withoutSync } = await import('../lib/sync')
    await withoutSync(() => persistSnapshot(prev, { ...prev, plans: nextPlans, items: nextItems }))
  }, [persistSnapshot])

  const syncOwnedPlanShare = useCallback((planId: string) => {
    const current = dataRef.current
    const plan = current.plans.find((p) => p.id === planId)
    if (!plan || isIncomingSharedAsset(plan, getStableUserId())) return
    const planItems = current.items.filter((i) => i.planId === planId)
    void syncSharedAssetState('installment', plan.id, plan.name, serializeInstallmentShareDetails(plan, planItems))
  }, [])

  const updateAccount = useCallback(async (
    id: string,
    patch: {
      name?: string
      type?: Account['type']
      classification?: AccountClassification
      accountNumber?: string
      smsSenders?: string[]
      cardId?: string | null
    }
  ) => {
    const prev = dataRef.current
    const account = prev.accounts.find((a) => a.id === id)
    if (!account) throw new Error('حساب پیدا نشد')
    const nextName = patch.name ?? account.name
    const nameError = validateAccountName(nextName)
    if (nameError) throw new Error(nameError)
    const next: Account = {
      ...account,
      name: nextName.trim(),
      type: patch.type ?? account.type,
      classification: patch.classification ?? account.classification ?? 'cash',
      accountNumber: patch.accountNumber !== undefined ? (patch.accountNumber.trim() || undefined) : account.accountNumber,
      smsSenders: patch.smsSenders !== undefined ? (patch.smsSenders.length > 0 ? patch.smsSenders : undefined) : account.smsSenders,
      cardId: patch.cardId !== undefined ? (patch.cardId || undefined) : account.cardId,
      updatedAt: Date.now(),
    }
    await persistSnapshot(prev, {
      ...prev,
      accounts: prev.accounts.map((row) => (row.id === id ? next : row)),
    })
  }, [persistSnapshot])

  const archiveAccount = useCallback(async (id: string) => {
    const prev = dataRef.current
    const account = prev.accounts.find((a) => a.id === id)
    if (!account) throw new Error('حساب پیدا نشد')
    await persistSnapshot(prev, {
      ...prev,
      accounts: prev.accounts.map((row) => (row.id === id ? { ...row, archived: true, updatedAt: Date.now() } : row)),
    })
  }, [persistSnapshot])

  const restoreAccount = useCallback(async (id: string) => {
    const prev = dataRef.current
    const account = prev.accounts.find((a) => a.id === id)
    if (!account) throw new Error('حساب پیدا نشد')
    await persistSnapshot(prev, {
      ...prev,
      accounts: prev.accounts.map((row) => (row.id === id ? { ...row, archived: false, updatedAt: Date.now() } : row)),
    })
  }, [persistSnapshot])

  const deleteAccount = useCallback(async (id: string) => {
    const prev = dataRef.current
    await persistSnapshot(prev, deleteAccountCascade(id, prev))
  }, [persistSnapshot])

  const syncLinkedDebtsForData = useCallback(async (nextData: AppData, onlyAccountId?: string, preloadedDebts?: DebtLoan[]) => {
    const existingDebts = preloadedDebts ?? ((await db.getKv<DebtLoan[]>('debts')) ?? [])
    const { debts: synced, pockets: nextPockets, changed, pocketsChanged } = syncPocketLinkedDebts(nextData, existingDebts, onlyAccountId)
    if (pocketsChanged) {
      await db.putPockets(nextPockets)
      applySnapshot({ ...nextData, pockets: nextPockets })
    }
    if (changed) {
      await db.setKv('debts', synced)
      window.dispatchEvent(new Event('hy-debts-updated'))
      return synced
    }
    return existingDebts
  }, [applySnapshot])

  const createPocket = useCallback(async (input: { accountId: string; name: string; isOwn?: boolean; openingBalance?: number; priorityOrder?: number }) => {
    const prev = dataRef.current
    const account = prev.accounts.find((a) => a.id === input.accountId)
    if (!account) throw new Error('حساب پیدا نشد')
    const name = input.name.trim()
    if (!name) throw new Error('نام جیب را وارد کنید')

    const now = Date.now()
    const { pockets: currentPockets, mainPocket } = db.ensureMainPocketForAccount(account, prev.pockets ?? [])
    const accountPocketCount = currentPockets.filter((p) => p.accountId === input.accountId && !p.archived).length

    const newPocket: Pocket = {
      id: createId('pkt'),
      accountId: input.accountId,
      name,
      isMain: false,
      isOwn: input.isOwn ?? true,
      openingBalance: input.openingBalance ?? 0,
      priorityOrder: typeof input.priorityOrder === 'number' ? input.priorityOrder : accountPocketCount,
      archived: false,
      createdAt: now,
      updatedAt: now,
    }

    // Pockets are ledgers: the opening amount is not taken from the main pocket.
    void mainPocket
    const nextData: AppData = {
      ...prev,
      pockets: [...currentPockets, newPocket],
    }

    await persistSnapshot(prev, nextData)
    await syncLinkedDebtsForData(nextData, input.accountId)

    return newPocket
  }, [persistSnapshot, syncLinkedDebtsForData])

  const updatePocket = useCallback(async (id: string, patch: { name?: string; isOwn?: boolean; openingBalance?: number; priorityOrder?: number; linkedDebtId?: string | null; linkedDebtRole?: PocketDebtRole; autoSyncDebt?: boolean }) => {
    const prev = dataRef.current
    const pocket = (prev.pockets ?? []).find((p) => p.id === id)
    if (!pocket) throw new Error('جیب پیدا نشد')
    const now = Date.now()
    const nextPocket: Pocket = {
      ...pocket,
      name: patch.name !== undefined ? patch.name.trim() : pocket.name,
      isOwn: patch.isOwn !== undefined ? patch.isOwn : pocket.isOwn,
      openingBalance: patch.openingBalance !== undefined ? patch.openingBalance : pocket.openingBalance,
      priorityOrder: patch.priorityOrder !== undefined ? patch.priorityOrder : pocket.priorityOrder,
      linkedDebtId: patch.linkedDebtId === null ? undefined : (patch.linkedDebtId !== undefined ? patch.linkedDebtId : pocket.linkedDebtId),
      linkedDebtRole: patch.linkedDebtRole !== undefined ? patch.linkedDebtRole : pocket.linkedDebtRole,
      autoSyncDebt: patch.autoSyncDebt !== undefined ? patch.autoSyncDebt : pocket.autoSyncDebt,
      updatedAt: now,
    }
    const nextData: AppData = {
      ...prev,
      pockets: (prev.pockets ?? []).map((p) => (p.id === id ? nextPocket : p)),
    }
    await persistSnapshot(prev, nextData)
    await syncLinkedDebtsForData(nextData, pocket.accountId)
  }, [persistSnapshot, syncLinkedDebtsForData])

  const deletePocket = useCallback(async (id: string, targetPocketId?: string) => {
    const prev = dataRef.current
    const existingDebts = (await db.getKv<DebtLoan[]>('debts')) ?? []
    const pocket = (prev.pockets ?? []).find((p) => p.id === id)
    const next = deletePocketCascade(id, targetPocketId, { ...prev, debts: existingDebts })
    const nextDebts = next.debts ?? existingDebts
    await db.setKv('debts', nextDebts)
    window.dispatchEvent(new Event('hy-debts-updated'))
    await persistSnapshot(prev, next)
    if (pocket) {
      await syncLinkedDebtsForData(next, pocket.accountId, nextDebts)
    }
  }, [persistSnapshot, syncLinkedDebtsForData])

  const convertPocketToDebt = useCallback(async (input: {
    pocketId: string
    party?: string
    role: PocketDebtRole
    note?: string
    dueDate?: string
  }): Promise<DebtLoan> => {
    const prev = dataRef.current
    const pocket = (prev.pockets ?? []).find((p) => p.id === input.pocketId && !p.archived)
    if (!pocket) throw new Error('جیب پیدا نشد')
    const account = prev.accounts.find((a) => a.id === pocket.accountId)
    if (!account) throw new Error('حساب پیدا نشد')

    const ledger = computePocketLedger(account, prev.transactions, prev.pockets ?? [], prev.pocketTransfers ?? [])
    const entry = ledger.entries[pocket.id]
    const netPos = entry?.netDebtPosition ?? 0
    const tempPocket: Pocket = { ...pocket, linkedDebtRole: input.role, autoSyncDebt: true }
    const resolved = resolvePocketDebtSyncState(tempPocket, netPos, input.role === 'lent' ? 'lent' : 'borrowed')

    const now = Date.now()
    const newDebt: DebtLoan = {
      id: createId('debt'),
      direction: resolved.direction,
      party: (input.party?.trim() || pocket.name),
      amount: resolved.amount,
      repaidAmount: resolved.isSettled ? resolved.amount : 0,
      status: resolved.isSettled ? 'settled' : 'active',
      settledAt: resolved.isSettled ? todayIso() : undefined,
      dueDate: input.dueDate || undefined,
      accountId: account.id,
      pocketId: pocket.id,
      autoSyncedFromPocket: true,
      note: input.note?.trim() || `همگام‌سازی زنده با جیب «${pocket.name}» در حساب ${account.name}`,
      createdAt: now,
      updatedAt: now,
    }

    const existingDebts = (await db.getKv<DebtLoan[]>('debts')) ?? []
    const nextDebts = [newDebt, ...existingDebts]
    await db.setKv('debts', nextDebts)
    window.dispatchEvent(new Event('hy-debts-updated'))

    const updatedPocket: Pocket = {
      ...pocket,
      linkedDebtId: newDebt.id,
      linkedDebtRole: input.role,
      autoSyncDebt: true,
      updatedAt: now,
    }
    const nextData: AppData = {
      ...prev,
      pockets: (prev.pockets ?? []).map((p) => (p.id === pocket.id ? updatedPocket : p)),
      debts: nextDebts,
    }
    await persistSnapshot(prev, nextData)
    return newDebt
  }, [persistSnapshot])

  const linkPocketToDebt = useCallback(async (input: {
    pocketId: string
    debtId: string
    role: PocketDebtRole
  }) => {
    const prev = dataRef.current
    const pocket = (prev.pockets ?? []).find((p) => p.id === input.pocketId && !p.archived)
    if (!pocket) throw new Error('جیب پیدا نشد')
    const existingDebts = (await db.getKv<DebtLoan[]>('debts')) ?? []
    const targetDebt = existingDebts.find((d) => d.id === input.debtId)
    if (!targetDebt) throw new Error('رکورد بدهی یا طلب پیدا نشد')

    const now = Date.now()
    const nextPockets = (prev.pockets ?? []).map((p) => {
      if (p.id === pocket.id) {
        return {
          ...p,
          linkedDebtId: targetDebt.id,
          linkedDebtRole: input.role,
          autoSyncDebt: true,
          updatedAt: now,
        }
      }
      // Ensure one debt isn't simultaneously controlled by two pockets
      if (p.linkedDebtId === targetDebt.id) {
        return { ...p, linkedDebtId: undefined, autoSyncDebt: false, updatedAt: now }
      }
      return p
    })

    const nextData: AppData = { ...prev, pockets: nextPockets }
    await persistSnapshot(prev, nextData)
    await syncLinkedDebtsForData(nextData, pocket.accountId, existingDebts)
  }, [persistSnapshot, syncLinkedDebtsForData])

  const unlinkPocketDebt = useCallback(async (pocketId: string) => {
    const prev = dataRef.current
    const pocket = (prev.pockets ?? []).find((p) => p.id === pocketId)
    if (!pocket) return
    const linkedId = pocket.linkedDebtId
    const now = Date.now()
    const nextPockets = (prev.pockets ?? []).map((p) =>
      p.id === pocketId
        ? { ...p, linkedDebtId: undefined, autoSyncDebt: false, updatedAt: now }
        : p,
    )
    if (linkedId) {
      const existingDebts = (await db.getKv<DebtLoan[]>('debts')) ?? []
      const nextDebts = existingDebts.map((d) =>
        d.id === linkedId ? { ...d, autoSyncedFromPocket: false, updatedAt: now } : d,
      )
      await db.setKv('debts', nextDebts)
      window.dispatchEvent(new Event('hy-debts-updated'))
    }
    await persistSnapshot(prev, { ...prev, pockets: nextPockets })
  }, [persistSnapshot])

  const addPocketTransfer = useCallback(async (input: {
    accountId: string
    fromPocketId: string
    toPocketId: string
    amount: number
    note?: string
    date?: string
  }) => {
    if (input.fromPocketId === input.toPocketId) {
      throw new Error('جیب مبدأ و مقصد نمی‌تواند یکسان باشد')
    }
    if (input.amount <= 0) {
      throw new Error('مبلغ انتقال باید بیشتر از صفر باشد')
    }
    const prev = dataRef.current
    const now = Date.now()
    const tr: PocketTransfer = {
      id: createId('ptr'),
      accountId: input.accountId,
      fromPocketId: input.fromPocketId,
      toPocketId: input.toPocketId,
      amount: input.amount,
      note: input.note?.trim() || '',
      date: input.date || todayIso(),
      createdAt: now,
      updatedAt: now,
    }
    const nextData: AppData = {
      ...prev,
      pocketTransfers: [tr, ...(prev.pocketTransfers ?? [])],
    }
    await persistSnapshot(prev, nextData)
    await syncLinkedDebtsForData(nextData, input.accountId)
    return tr
  }, [persistSnapshot, syncLinkedDebtsForData])

  const deletePocketTransfer = useCallback(async (id: string) => {
    const prev = dataRef.current
    const removed = (prev.pocketTransfers ?? []).find((tr) => tr.id === id)
    const nextData: AppData = {
      ...prev,
      pocketTransfers: (prev.pocketTransfers ?? []).filter((tr) => tr.id !== id),
    }
    await persistSnapshot(prev, nextData)
    if (removed) {
      await syncLinkedDebtsForData(nextData, removed.accountId)
    }
  }, [persistSnapshot, syncLinkedDebtsForData])

  const addQuickEntry = useCallback(async (input: QuickEntryInput) => {
    const prev = dataRef.current
    const result = hesabyarBusiness.createTransaction(
      prev,
      {
        account: input.accountId,
        amount: input.amount,
        currency: 'IRR',
        type: input.kind,
        category: input.categoryId,
        description: input.note,
        date: input.date,
        source: input.source,
        receiptPhoto: input.receiptPhoto,
        tags: input.tags,
        pocketId: input.pocketId,
        forPocketId: input.forPocketId,
      },
      { customCategories },
    )
    let nextData = result.nextData
    let currentDebts: DebtLoan[] | undefined
    if (input.countAsLoan && input.kind === 'expense' && input.pocketId) {
      const pocket = (prev.pockets ?? []).find((p) => p.id === input.pocketId)
      const now = Date.now()
      const newDebt: DebtLoan = {
        id: createId('debt'),
        direction: 'borrowed',
        party: pocket ? pocket.name : 'جیب',
        amount: input.amount,
        repaidAmount: 0,
        status: 'active',
        pocketId: input.pocketId,
        transactionId: result.transaction.id,
        note: `قرض از جیب ${pocket ? pocket.name : ''}`.trim(),
        createdAt: now,
        updatedAt: now,
      }
      const existingDebts = (await db.getKv<DebtLoan[]>('debts')) ?? []
      const nextDebts = [newDebt, ...existingDebts]
      await db.setKv('debts', nextDebts)
      window.dispatchEvent(new Event('hy-debts-updated'))
      currentDebts = nextDebts
      nextData = { ...nextData, debts: nextDebts }
    } else if (input.repayDebtId && input.kind === 'income') {
      const existingDebts = (await db.getKv<DebtLoan[]>('debts')) ?? []
      const targetDebt = existingDebts.find((d) => d.id === input.repayDebtId)
      if (targetDebt) {
        const updatedRepaid = (targetDebt.repaidAmount || 0) + input.amount
        const isSettled = updatedRepaid >= targetDebt.amount
        const updatedDebt: DebtLoan = {
          ...targetDebt,
          repaidAmount: updatedRepaid,
          status: isSettled ? 'settled' : 'active',
          settledAt: isSettled ? (input.date || todayIso()) : targetDebt.settledAt,
          updatedAt: Date.now(),
        }
        const nextDebts = existingDebts.map((d) => (d.id === targetDebt.id ? updatedDebt : d))
        await db.setKv('debts', nextDebts)
        window.dispatchEvent(new Event('hy-debts-updated'))
        currentDebts = nextDebts
        nextData = { ...nextData, debts: nextDebts }
      }
    }
    await persistSnapshot(prev, nextData)
    await syncLinkedDebtsForData(nextData, input.accountId, currentDebts)
    return result.transaction
  }, [persistSnapshot, customCategories, syncLinkedDebtsForData])

  const addTransfer = useCallback(async (input: TransferInput) => {
    const prev = dataRef.current
    const result = hesabyarBusiness.createTransfer(
      prev,
      {
        fromAccount: input.fromAccountId,
        toAccount: input.toAccountId,
        amount: input.amount,
        currency: 'IRR',
        date: input.date,
        description: input.note,
        source: input.source,
        fromPocketId: input.fromPocketId,
        toPocketId: input.toPocketId,
      },
      { customCategories },
    )
    await persistSnapshot(prev, result.nextData)
    await syncLinkedDebtsForData(result.nextData, input.fromAccountId)
    if (input.toAccountId !== input.fromAccountId) {
      await syncLinkedDebtsForData(result.nextData, input.toAccountId)
    }
  }, [persistSnapshot, customCategories, syncLinkedDebtsForData])

  const updateTransaction = useCallback(async (id: string, patch: UpdateTransactionInput) => {
    const prev = dataRef.current
    const existingDebts = (await db.getKv<DebtLoan[]>('debts')) ?? []
    const result = hesabyarBusiness.updateTransaction(
      { ...prev, debts: existingDebts },
      id,
      {
        amount: patch.amount,
        account: patch.accountId,
        category: patch.categoryId,
        description: patch.note,
        date: patch.date,
        type: patch.kind,
        fromAccount: patch.fromAccountId,
        toAccount: patch.toAccountId,
        receiptPhoto: patch.receiptPhoto,
        tags: patch.tags,
        pocketId: patch.pocketId,
        forPocketId: patch.forPocketId,
        fromPocketId: patch.fromPocketId,
        toPocketId: patch.toPocketId,
      },
      { customCategories },
    )
    const nextDebts = result.nextData.debts ?? existingDebts
    if (result.nextData.debts) {
      await db.setKv('debts', result.nextData.debts)
      window.dispatchEvent(new Event('hy-debts-updated'))
    }
    await persistSnapshot(prev, result.nextData)
    await syncLinkedDebtsForData(result.nextData, undefined, nextDebts)
  }, [persistSnapshot, customCategories, syncLinkedDebtsForData])

  const deleteTransaction = useCallback(async (id: string) => {
    const prev = dataRef.current
    const existingDebts = (await db.getKv<DebtLoan[]>('debts')) ?? []
    const result = hesabyarBusiness.deleteTransaction({ ...prev, debts: existingDebts }, id, { customCategories })
    const nextDebts = result.nextData.debts ?? existingDebts
    if (result.nextData.debts) {
      await db.setKv('debts', result.nextData.debts)
      window.dispatchEvent(new Event('hy-debts-updated'))
    }
    await persistSnapshot(prev, result.nextData)
    await syncLinkedDebtsForData(result.nextData, undefined, nextDebts)
  }, [persistSnapshot, customCategories, syncLinkedDebtsForData])

  const createInstallmentPlan = useCallback(async (input: CreateInstallmentPlanInput) => {
    const prev = dataRef.current
    const errorMessage = validatePlanInput(input, prev.accounts)
    if (errorMessage) throw new Error(errorMessage)
    const built = scheduleForPlanInput(input)
    const now = Date.now()
    const plan: InstallmentPlan = {
      id: createId('plan'),
      name: input.name.trim(),
      installmentAmount: built.installmentAmount,
      totalCount: input.totalCount,
      startDate: input.startDate,
      defaultAccountId: input.defaultAccountId?.trim() || undefined,
      categoryId: INSTALLMENT_CATEGORY_ID,
      status: 'active',
      kind: built.kind,
      principal: built.principal,
      annualRatePercent: built.annualRatePercent,
      createdAt: now,
      updatedAt: now,
      ownerUserId: getStableUserId(),
    }
    const generated = generateInstallmentItems(plan.id, built.amounts, plan.totalCount, plan.startDate)
    await persistSnapshot(prev, {
      ...prev,
      plans: [...prev.plans, plan],
      items: [...prev.items, ...generated],
    })
    return plan
  }, [persistSnapshot])

  const updateInstallmentPlan = useCallback(async (id: string, patch: UpdateInstallmentPlanInput) => {
    const prev = dataRef.current
    const plan = prev.plans.find((p) => p.id === id)
    if (!plan) throw new Error('برنامه پیدا نشد')
    const planItems = prev.items.filter((i) => i.planId === id)
    const errorMessage = validatePlanUpdate(patch, planItems, prev.accounts)
    if (errorMessage) throw new Error(errorMessage)
    const locked = planHasPayment(planItems)
    const next: InstallmentPlan = {
      ...plan,
      name: patch.name?.trim() ?? plan.name,
      defaultAccountId:
        'defaultAccountId' in patch
          ? patch.defaultAccountId?.trim() || undefined
          : plan.defaultAccountId,
      updatedAt: Date.now(),
    }
    const scheduleChanged =
      !locked &&
      (patch.installmentAmount != null ||
        patch.totalCount != null ||
        patch.startDate != null ||
        patch.kind != null ||
        patch.principal != null ||
        patch.annualRatePercent != null)
    if (scheduleChanged) {
      const kind = patch.kind ?? plan.kind ?? 'fixed'
      const built = scheduleForPlanInput({
        kind,
        installmentAmount: patch.installmentAmount ?? plan.installmentAmount,
        totalCount: patch.totalCount ?? plan.totalCount,
        principal: patch.principal ?? plan.principal,
        annualRatePercent: patch.annualRatePercent ?? plan.annualRatePercent,
      })
      next.kind = built.kind
      next.principal = built.kind === 'loan' ? built.principal : undefined
      next.annualRatePercent = built.kind === 'loan' ? built.annualRatePercent : undefined
      next.installmentAmount = built.installmentAmount
      next.totalCount = patch.totalCount ?? plan.totalCount
      next.startDate = patch.startDate ?? plan.startDate
      const sameSchedule =
        next.kind === (plan.kind ?? 'fixed') &&
        next.installmentAmount === plan.installmentAmount &&
        next.totalCount === plan.totalCount &&
        next.startDate === plan.startDate &&
        next.principal === plan.principal &&
        next.annualRatePercent === plan.annualRatePercent
      if (!sameSchedule) {
        const generated = generateInstallmentItems(next.id, built.amounts, next.totalCount, next.startDate)
        await persistSnapshot(prev, {
          ...prev,
          plans: prev.plans.map((row) => (row.id === id ? next : row)),
          items: [...prev.items.filter((item) => item.planId !== id), ...generated],
        })
        syncOwnedPlanShare(id)
        return
      }
    }
    await persistSnapshot(prev, {
      ...prev,
      plans: prev.plans.map((row) => (row.id === id ? next : row)),
    })
    syncOwnedPlanShare(id)
  }, [persistSnapshot, syncOwnedPlanShare])

  const updateInstallmentItem = useCallback(async (id: string, patch: UpdateInstallmentItemInput) => {
    const prev = dataRef.current
    const item = prev.items.find((row) => row.id === id)
    if (!item) throw new Error('قسط پیدا نشد')
    if (itemEffectiveStatus(item, todayIso()) === 'paid') {
      throw new Error('قسط پرداخت‌شده را از تراکنش ویرایش کنید')
    }
    const amount = patch.amount ?? item.amount
    const amountError = validateAmount(amount)
    if (amountError) throw new Error(amountError)
    const dueDate = patch.dueDate ?? item.dueDate
    if (!isValidIsoDate(dueDate)) throw new Error('تاریخ نامعتبر است')
    const nextItem: InstallmentItem = { ...item, amount, dueDate }
    await persistSnapshot(prev, {
      ...prev,
      items: prev.items.map((row) => (row.id === id ? nextItem : row)),
    })
    syncOwnedPlanShare(item.planId)
  }, [persistSnapshot, syncOwnedPlanShare])

  const archiveInstallmentPlan = useCallback(async (id: string) => {
    const prev = dataRef.current
    const plan = prev.plans.find((p) => p.id === id)
    if (!plan) throw new Error('برنامه پیدا نشد')
    await persistSnapshot(prev, {
      ...prev,
      plans: prev.plans.map((row) => (row.id === id ? { ...row, status: 'archived', updatedAt: Date.now() } : row)),
    })
    syncOwnedPlanShare(id)
  }, [persistSnapshot, syncOwnedPlanShare])

  const restoreInstallmentPlan = useCallback(async (id: string) => {
    const prev = dataRef.current
    const plan = prev.plans.find((p) => p.id === id)
    if (!plan) throw new Error('برنامه پیدا نشد')
    const planItems = prev.items.filter((i) => i.planId === id)
    const today = todayIso()
    const status = paidCount(planItems, today) === planItems.length && planItems.length > 0 ? 'completed' : 'active'
    await persistSnapshot(prev, {
      ...prev,
      plans: prev.plans.map((row) => (row.id === id ? { ...row, status, updatedAt: Date.now() } : row)),
    })
    syncOwnedPlanShare(id)
  }, [persistSnapshot, syncOwnedPlanShare])

  const deleteInstallmentPlan = useCallback(async (id: string) => {
    const prev = dataRef.current
    await persistSnapshot(prev, deletePlanCascade(id, prev))
  }, [persistSnapshot])

  const deleteInstallmentItem = useCallback(async (id: string) => {
    const prev = dataRef.current
    await persistSnapshot(prev, deleteInstallmentItemCascade(id, prev))
  }, [persistSnapshot])

  const payInstallment = useCallback(async (itemId: string, accountId?: string, note?: string, categoryId?: string) => {
    const prev = dataRef.current
    const item = prev.items.find((i) => i.id === itemId)
    if (!item) throw new Error('قسط پیدا نشد')
    const plan = prev.plans.find((p) => p.id === item.planId)
    if (!plan) throw new Error('برنامه پیدا نشد')
    if (plan.status !== 'active') throw new Error('این برنامه قابل پرداخت نیست')
    const today = todayIso()
    if (itemEffectiveStatus(item, today) === 'paid') throw new Error('این قسط قبلاً پرداخت شده')
    const targetAccountId = accountId?.trim() || ''
    const now = Date.now()

    if (targetAccountId) {
      const account = prev.accounts.find((a) => a.id === targetAccountId)
      if (!account || account.archived) throw new Error('حساب پرداخت معتبر نیست')
      if (item.amount > account.balance) throw new Error('موجودی حساب برای پرداخت این قسط کافی نیست')
      const expense: Transaction = {
        id: createId('tx'),
        kind: 'expense',
        amount: item.amount,
        accountId: account.id,
        categoryId: categoryId || plan.categoryId || INSTALLMENT_CATEGORY_ID,
        installmentItemId: item.id,
        note: (note ?? defaultPayNote(plan.name, item.index, plan.totalCount)).trim(),
        date: today,
        createdAt: now,
        ...actorStamp(now),
      }
      const paidItem: InstallmentItem = {
        ...item,
        status: 'paid',
        paidAt: today,
        transactionId: expense.id,
      }
      const allItems = prev.items.map((row) => (row.id === paidItem.id ? paidItem : row))
      const planItems = allItems.filter((row) => row.planId === plan.id)
      const nextPlan: InstallmentPlan = {
        ...plan,
        status: nextPlanStatus({ ...plan, status: 'active' }, planItems, today),
        updatedAt: now,
      }
      await persistSnapshot(prev, {
        ...prev,
        transactions: [expense, ...prev.transactions],
        items: allItems,
        plans: prev.plans.map((row) => (row.id === plan.id ? nextPlan : row)),
      })
      syncOwnedPlanShare(plan.id)
      return
    }

    const paidItem: InstallmentItem = {
      ...item,
      status: 'paid',
      paidAt: today,
      transactionId: undefined,
    }
    const allItems = prev.items.map((row) => (row.id === paidItem.id ? paidItem : row))
    const planItems = allItems.filter((row) => row.planId === plan.id)
    const nextPlan: InstallmentPlan = {
      ...plan,
      status: nextPlanStatus({ ...plan, status: 'active' }, planItems, today),
      updatedAt: now,
    }
    await persistSnapshot(prev, {
      ...prev,
      items: allItems,
      plans: prev.plans.map((row) => (row.id === plan.id ? nextPlan : row)),
    })
    syncOwnedPlanShare(plan.id)
  }, [persistSnapshot, syncOwnedPlanShare])

  const unpayInstallment = useCallback(async (itemId: string) => {
    const prev = dataRef.current
    const item = prev.items.find((i) => i.id === itemId)
    await persistSnapshot(prev, unpayInstallmentItem(itemId, prev))
    if (item) syncOwnedPlanShare(item.planId)
  }, [persistSnapshot, syncOwnedPlanShare])

  const resetDemo = useCallback(async () => {
    const demo = demoDataset()
    await db.replaceAllData(demo.accounts, demo.transactions, demo.plans, demo.items)
    await db.putPockets(demo.pockets)
    await db.putPocketTransfers([])
    await db.setKv('seeded', true)
    await refresh()
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
  }, [refresh])

  const wipeAll = useCallback(async () => {
    await db.replaceAllData([], [], [], [])
    await db.putPockets([])
    await db.putPocketTransfers([])
    await db.setKv('seeded', true)
    await db.setKv('customCategories', [])
    await db.setKv('cheques', [])
    await db.setKv('chequeBooks', [])
    await db.setKv('debts', [])
    await db.setKv('investments', [])
    await db.setKv('dongEvents', [])
    await db.setKv('budgets', [])
    await db.setKv('goals', [])
    const { clearSmsDrafts } = await import('../lib/sms/drafts')
    await clearSmsDrafts()
    setCustomCategories([])
    window.dispatchEvent(new Event('hy-debts-updated'))
    window.dispatchEvent(new Event('hy-cheques-updated'))
    await refresh()
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
  }, [refresh])

  const persistCategories = useCallback(async (next: Category[]) => {
    const clean = next.filter((c) => c && c.kind !== 'transfer' && c.id !== 'transfer')
    setCustomCategories(clean)
    await db.setKv('customCategories', clean)
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
  }, [])

  const createCategory = useCallback(async (kind: 'expense' | 'income', name: string) => {
    const nameError = validateCategoryName(name)
    if (nameError) throw new Error(nameError)
    const category: Category = {
      id: createId('cat'),
      name: name.trim(),
      icon: kind === 'expense' ? '🏷️' : '✨',
      kind,
    }
    await persistCategories([...customCategories, category])
    return category
  }, [customCategories, persistCategories])

  const renameCategory = useCallback(async (id: string, name: string) => {
    if (!canRenameCategory(id)) throw new Error('این دسته قابل تغییر نیست')
    const nameError = validateCategoryName(name)
    if (nameError) throw new Error(nameError)
    const trimmed = name.trim()
    const existing = customCategories.find((c) => c.id === id)
    if (existing) {
      await persistCategories(
        customCategories.map((c) => (c.id === id ? { ...c, name: trimmed, hidden: false } : c)),
      )
      return
    }
    const builtIn = CATEGORIES.find((c) => c.id === id && c.kind !== 'transfer')
    if (!builtIn) throw new Error('دسته پیدا نشد')
    await persistCategories([...customCategories, { ...builtIn, name: trimmed }])
  }, [customCategories, persistCategories])

  const deleteCategory = useCallback(async (id: string) => {
    if (!canDeleteCategory(id)) throw new Error('این دسته قابل حذف نیست')
    const existing = customCategories.find((c) => c.id === id)
    const builtIn = CATEGORIES.find((c) => c.id === id && c.kind !== 'transfer')
    const target = existing ?? builtIn
    if (!target || target.kind === 'transfer') throw new Error('دسته پیدا نشد')
    const prev = dataRef.current
    const nextTransactions = transactionsAfterCategoryDelete(prev.transactions, id, target.kind)
    await persistSnapshot(prev, { ...prev, transactions: nextTransactions })
    if (isProtectedCategory(id)) {
      const hiddenOverride: Category = { ...target, hidden: true }
      const nextList = existing
        ? customCategories.map((c) => (c.id === id ? hiddenOverride : c))
        : [...customCategories, hiddenOverride]
      await persistCategories(nextList)
    } else {
      await persistCategories(customCategories.filter((c) => c.id !== id))
    }
  }, [customCategories, persistCategories, persistSnapshot])

  const attachShare = useCallback(async (accountId: string, shareId: string) => {
    const prev = dataRef.current
    const account = prev.accounts.find((row) => row.id === accountId)
    if (!account) throw new Error('حساب پیدا نشد')
    await persistSnapshot(prev, {
      ...prev,
      accounts: prev.accounts.map((row) =>
        row.id === accountId ? { ...row, shareId, updatedAt: Date.now() } : row,
      ),
    })
  }, [persistSnapshot])

  const applyShared = useCallback(async (ledgerId: string, payload: SharePayload) => {
    const prev = dataRef.current
    const next = applyShareToData(prev, ledgerId, payload)
    const signature = (data: AppData) =>
      data.accounts
        .map((account) => `${account.id}:${account.shareId ?? ''}:${account.name}:${account.openingBalance}:${account.archived}:${account.updatedAt}`)
        .sort()
        .join('|') +
      '#' +
      data.transactions
        .map((tx) => `${tx.id}:${tx.updatedAt ?? tx.createdAt}:${tx.amount}:${tx.accountId}`)
        .sort()
        .join('|')
    if (signature(prev) === signature(next)) return
    const { withoutSync } = await import('../lib/sync')
    await withoutSync(() => persistSnapshot(prev, next))
  }, [persistSnapshot])

  const importCloud = useCallback(async (data: {
    accounts: Account[]
    transactions: Transaction[]
    plans: InstallmentPlan[]
    items: InstallmentItem[]
    pockets?: Pocket[]
    pocketTransfers?: PocketTransfer[]
    customCategories?: Category[]
  }) => {
    const { withoutSync } = await import('../lib/sync')
    await withoutSync(() => db.withoutSyncBookkeeping(async () => {
      await db.replaceAllData(data.accounts, data.transactions, data.plans, data.items)
      if (data.pockets) await db.putPockets(data.pockets)
      if (data.pocketTransfers) await db.putPocketTransfers(data.pocketTransfers)
      const customs = data.customCategories ?? []
      await db.setKv('customCategories', customs)
      setCustomCategories(customs)
      applySnapshot(data)
    }))
  }, [applySnapshot])

  const value = useMemo<StoreValue>(
    () => ({
      ready,
      error,
      accounts,
      transactions,
      plans,
      items,
      pockets,
      pocketTransfers,
      customCategories,
      activeAccounts,
      totalBalance,
      refresh,
      createAccount,
      updateAccount,
      archiveAccount,
      restoreAccount,
      deleteAccount,
      createPocket,
      updatePocket,
      deletePocket,
      convertPocketToDebt,
      linkPocketToDebt,
      unlinkPocketDebt,
      addPocketTransfer,
      deletePocketTransfer,
      addQuickEntry,
      addTransfer,
      updateTransaction,
      deleteTransaction,
      createInstallmentPlan,
      updateInstallmentPlan,
      updateInstallmentItem,
      archiveInstallmentPlan,
      restoreInstallmentPlan,
      deleteInstallmentPlan,
      deleteInstallmentItem,
      payInstallment,
      unpayInstallment,
      resetDemo,
      wipeAll,
      createCategory,
      renameCategory,
      deleteCategory,
      attachShare,
      addSharedAccount,
      removeSharedAccount,
      upsertSharedInstallmentPlan,
      removeSharedInstallmentPlan,
      applyShared,
      importCloud,
    }),
    [
      ready,
      error,
      accounts,
      transactions,
      plans,
      items,
      pockets,
      pocketTransfers,
      customCategories,
      activeAccounts,
      totalBalance,
      refresh,
      createAccount,
      updateAccount,
      archiveAccount,
      restoreAccount,
      deleteAccount,
      createPocket,
      updatePocket,
      deletePocket,
      convertPocketToDebt,
      linkPocketToDebt,
      unlinkPocketDebt,
      addPocketTransfer,
      deletePocketTransfer,
      addQuickEntry,
      addTransfer,
      updateTransaction,
      deleteTransaction,
      createInstallmentPlan,
      updateInstallmentPlan,
      updateInstallmentItem,
      archiveInstallmentPlan,
      restoreInstallmentPlan,
      deleteInstallmentPlan,
      deleteInstallmentItem,
      payInstallment,
      unpayInstallment,
      resetDemo,
      wipeAll,
      createCategory,
      renameCategory,
      deleteCategory,
      attachShare,
      addSharedAccount,
      removeSharedAccount,
      upsertSharedInstallmentPlan,
      removeSharedInstallmentPlan,
      applyShared,
      importCloud,
    ],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext)
  if (!ctx) throw new Error('useStore must be used within StoreProvider')
  return ctx
}
