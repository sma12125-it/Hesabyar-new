import { deriveOpeningBalance, hydrateAccounts } from '../lib/balance'
import { getActiveDbName } from '../lib/accountRegistry'
import { isoFromTimestamp } from '../lib/iso'
import { createId } from '../lib/ids'
import { mergeTombstones, stampChanged, type ScalarTimes, type Tombstones } from '../lib/syncMerge'
import type { Account, InstallmentItem, InstallmentPlan, Pocket, PocketTransfer, Transaction, TxKind } from '../types'

// v3 recreates any store missing from databases opened at v2.
const DB_VERSION = 3
const OPEN_TIMEOUT_MS = 8000

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

let dbPromise: Promise<IDBDatabase> | null = null
let currentDbName: string | null = null
let currentDbInstance: IDBDatabase | null = null

export function resetDbConnection(): void {
  try {
    currentDbInstance?.close()
  } catch {
    // ignore close errors
  }
  currentDbInstance = null
  currentDbName = null
  dbPromise = null
}

export async function deleteDatabaseByName(dbName: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  if (currentDbName === dbName) resetDbConnection()
  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(dbName)
      req.onsuccess = () => resolve()
      req.onerror = () => resolve()
      req.onblocked = () => resolve()
    } catch {
      resolve()
    }
  })
}

export function openDb(): Promise<IDBDatabase> {
  const targetDbName = getActiveDbName()
  if (dbPromise && currentDbName === targetDbName) return dbPromise
  if (currentDbName && currentDbName !== targetDbName) {
    resetDbConnection()
  }
  currentDbName = targetDbName
  dbPromise = new Promise((resolve, reject) => {
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn()
    }
    const fail = (err: unknown) => {
      if (currentDbName === targetDbName) {
        dbPromise = null
        currentDbName = null
      }
      const message = err instanceof Error ? err.message : 'باز کردن ذخیره‌سازی محلی ناموفق بود'
      finish(() => reject(err instanceof Error ? err : new Error(message)))
    }
    const timer = setTimeout(() => fail(new Error('باز کردن ذخیره‌سازی محلی طول کشید')), OPEN_TIMEOUT_MS)

    if (typeof indexedDB === 'undefined') {
      fail(new Error('ذخیره‌سازی محلی در این مرورگر در دسترس نیست'))
      return
    }

    let req: IDBOpenDBRequest
    try {
      req = indexedDB.open(targetDbName, DB_VERSION)
    } catch (err) {
      fail(err)
      return
    }

    req.onblocked = () => {
      fail(new Error('یک تب دیگر حساب‌یار را باز نگه داشته است. آن را ببندید و صفحه را تازه کنید.'))
    }
    req.onupgradeneeded = () => {
      const db = req.result
      const tx = req.transaction
      if (!tx) return
      if (!db.objectStoreNames.contains('accounts')) {
        db.createObjectStore('accounts', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('transactions')) {
        const store = db.createObjectStore('transactions', { keyPath: 'id' })
        store.createIndex('by_created', 'createdAt')
        store.createIndex('by_account', 'accountId')
      }
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv', { keyPath: 'key' })
      }
      if (!db.objectStoreNames.contains('installmentPlans')) {
        db.createObjectStore('installmentPlans', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('installmentItems')) {
        const store = db.createObjectStore('installmentItems', { keyPath: 'id' })
        store.createIndex('by_plan', 'planId')
      }

      const accStore = tx.objectStore('accounts')
      const txStore = tx.objectStore('transactions')
      const accountsReq = accStore.getAll()
      const txsReq = txStore.getAll()
      let accounts: Array<Record<string, unknown>> | null = null
      let rawTxs: Array<Record<string, unknown>> | null = null
      const maybeMigrate = () => {
        if (!accounts || !rawTxs) return
        try {
          migrateSprint1(accStore, txStore, accounts, rawTxs)
        } catch {
          // A legacy row must not abort the upgrade. The stores still have to open.
        }
      }
      accountsReq.onerror = (event) => {
        event.preventDefault()
        accounts = []
        maybeMigrate()
      }
      txsReq.onerror = (event) => {
        event.preventDefault()
        rawTxs = []
        maybeMigrate()
      }
      accountsReq.onsuccess = () => {
        accounts = accountsReq.result
        maybeMigrate()
      }
      txsReq.onsuccess = () => {
        rawTxs = txsReq.result
        maybeMigrate()
      }
    }
    req.onsuccess = () => {
      const db = req.result
      if (settled) {
        db.close()
        return
      }
      currentDbInstance = db
      db.onversionchange = () => {
        db.close()
        if (currentDbInstance === db) {
          currentDbInstance = null
          currentDbName = null
          dbPromise = null
        }
      }
      finish(() => resolve(db))
    }
    req.onerror = () => fail(req.error ?? new Error('باز کردن ذخیره‌سازی محلی ناموفق بود'))
  })
  return dbPromise
}

function migrateSprint1(
  accStore: IDBObjectStore,
  txStore: IDBObjectStore,
  accounts: Array<Record<string, unknown>>,
  rawTxs: Array<Record<string, unknown>>,
) {
  const asTx = (row: Record<string, unknown>): Transaction => {
    const kind = row.kind as TxKind | 'transfer'
    const createdAt = typeof row.createdAt === 'number' ? row.createdAt : Date.now()
    return {
      id: String(row.id),
      kind: kind === 'transfer' ? 'transferOut' : (kind as TxKind),
      amount: Number(row.amount) || 0,
      accountId: String(row.accountId),
      counterpartyAccountId: row.counterpartyAccountId ? String(row.counterpartyAccountId) : undefined,
      transferId: row.transferId ? String(row.transferId) : undefined,
      installmentItemId: row.installmentItemId ? String(row.installmentItemId) : undefined,
      categoryId: String(row.categoryId ?? 'other-exp'),
      note: String(row.note ?? ''),
      date: typeof row.date === 'string' ? row.date : isoFromTimestamp(createdAt),
      createdAt,
    }
  }

  const migratedTxs: Transaction[] = []
  for (const row of rawTxs) {
    if (row.kind === 'transfer') {
      const createdAt = typeof row.createdAt === 'number' ? row.createdAt : Date.now()
      const transferId = String(row.transferId ?? createId('tr'))
      const fromId = String(row.accountId)
      const toId = row.counterpartyAccountId ? String(row.counterpartyAccountId) : ''
      const amount = Number(row.amount) || 0
      const date = typeof row.date === 'string' ? row.date : isoFromTimestamp(createdAt)
      const note = String(row.note ?? '')
      const outTx: Transaction = {
        id: String(row.id),
        kind: 'transferOut',
        amount,
        accountId: fromId,
        counterpartyAccountId: toId || undefined,
        transferId,
        categoryId: 'transfer',
        note,
        date,
        createdAt,
      }
      migratedTxs.push(outTx)
      txStore.put(outTx)
      if (toId) {
        const inTx: Transaction = {
          id: createId('tx'),
          kind: 'transferIn',
          amount,
          accountId: toId,
          counterpartyAccountId: fromId,
          transferId,
          categoryId: 'transfer',
          note,
          date,
          createdAt: createdAt + 1,
        }
        migratedTxs.push(inTx)
        txStore.put(inTx)
      }
    } else {
      const next = asTx(row)
      migratedTxs.push(next)
      txStore.put(next)
    }
  }

  for (const row of accounts) {
    const id = String(row.id)
    const storedBalance = typeof row.balance === 'number' ? row.balance : 0
    const openingBalance =
      typeof row.openingBalance === 'number'
        ? row.openingBalance
        : deriveOpeningBalance(storedBalance, migratedTxs, id)
    accStore.put({
      id,
      name: String(row.name ?? ''),
      type: row.type === 'cash' ? 'cash' : 'bank',
      archived: Boolean(row.archived),
      openingBalance,
      createdAt: typeof row.createdAt === 'number' ? row.createdAt : Date.now(),
      updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : Date.now(),
    })
  }
}

export async function getKv<T>(key: string): Promise<T | undefined> {
  const db = await openDb()
  const row = await requestToPromise<{ key: string; value: T } | undefined>(
    db.transaction('kv').objectStore('kv').get(key),
  )
  return row?.value
}

async function rawSetKv<T>(key: string, value: T): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('kv', 'readwrite')
  tx.objectStore('kv').put({ key, value })
  await txDone(tx)
}

// ---------------------------------------------------------------------------
// Sync bookkeeping: tombstones, updatedAt stamps, scalar times, backups.
// ---------------------------------------------------------------------------

export const TOMBSTONES_KEY = 'syncTombstones'
export const SCALAR_TIMES_KEY = 'syncScalarTimes'
export const BACKUPS_KEY = 'syncBackups'

/** kv keys that hold synced row lists, mapped to their snapshot collection name. */
const TRACKED_ROW_KEYS: Record<string, string> = {
  pockets: 'pockets',
  pocketTransfers: 'pocketTransfers',
  customCategories: 'customCategories',
  budgets: 'budgets',
  goals: 'goals',
  investments: 'investments',
  dongEvents: 'dongEvents',
  cheques: 'cheques',
  chequeBooks: 'chequeBooks',
  debts: 'debts',
}
const TRACKED_SCALAR_KEYS = new Set(['reminders', 'currencyUnit', 'cardVault', 'savedFilters'])

let bookkeepingMute = 0

/**
 * Run writes that come from the cloud (merge/import/restore): they must not create
 * tombstones or bump updatedAt, because they are not user edits.
 */
export async function withoutSyncBookkeeping<T>(run: () => Promise<T>): Promise<T> {
  bookkeepingMute += 1
  try {
    return await run()
  } finally {
    bookkeepingMute -= 1
  }
}

export async function getTombstones(): Promise<Tombstones> {
  return ((await getKv<Tombstones>(TOMBSTONES_KEY)) ?? {}) as Tombstones
}

export async function setTombstones(value: Tombstones): Promise<void> {
  await rawSetKv(TOMBSTONES_KEY, mergeTombstones(value, {}))
}

export async function recordTombstones(collection: string, ids: string[], at = Date.now()): Promise<void> {
  if (bookkeepingMute > 0 || ids.length === 0) return
  const current = await getTombstones()
  const add: Tombstones = { [collection]: Object.fromEntries(ids.map((id) => [id, at])) }
  await rawSetKv(TOMBSTONES_KEY, mergeTombstones(current, add))
}

export async function getScalarTimes(): Promise<ScalarTimes> {
  return ((await getKv<ScalarTimes>(SCALAR_TIMES_KEY)) ?? {}) as ScalarTimes
}

export async function setScalarTimes(value: ScalarTimes): Promise<void> {
  await rawSetKv(SCALAR_TIMES_KEY, value)
}

export async function setKv<T>(key: string, value: T): Promise<void> {
  if (bookkeepingMute === 0) {
    const collection = TRACKED_ROW_KEYS[key]
    if (collection && Array.isArray(value)) {
      const prior = await getKv<Array<{ id: string }>>(key)
      const priorRows = Array.isArray(prior) ? prior.filter((r) => r && typeof r.id === 'string') : []
      const rows = (value as unknown[]).filter((r): r is { id: string } => !!r && typeof (r as { id?: unknown }).id === 'string')
      const keep = new Set(rows.map((r) => r.id))
      await recordTombstones(collection, priorRows.filter((r) => !keep.has(r.id)).map((r) => r.id))
      const stamped = stampChanged(priorRows, rows)
      await rawSetKv(key, stamped as unknown as T)
      return
    }
    if (TRACKED_SCALAR_KEYS.has(key)) {
      const prior = await getKv<unknown>(key)
      if (JSON.stringify(prior) !== JSON.stringify(value)) {
        const times = await getScalarTimes()
        await rawSetKv(SCALAR_TIMES_KEY, { ...times, [key]: Date.now() })
      }
    }
  }
  await rawSetKv(key, value)
}

export interface SyncBackup {
  id: string
  at: number
  reason: string
  /** Full snapshot payload as it was on this device. */
  payload: Record<string, unknown>
  counts: { accounts: number; transactions: number }
}

export const MAX_BACKUPS = 5

export async function listBackups(): Promise<SyncBackup[]> {
  const list = await getKv<SyncBackup[]>(BACKUPS_KEY)
  return Array.isArray(list) ? list.slice().sort((a, b) => b.at - a.at) : []
}

export async function saveBackup(reason: string, payload: Record<string, unknown>): Promise<SyncBackup> {
  const count = (k: string) => (Array.isArray(payload[k]) ? (payload[k] as unknown[]).length : 0)
  const backup: SyncBackup = {
    id: createId('bak'),
    at: Date.now(),
    reason,
    payload: JSON.parse(JSON.stringify(payload)) as Record<string, unknown>,
    counts: { accounts: count('accounts'), transactions: count('transactions') },
  }
  const next = [backup, ...(await listBackups())].slice(0, MAX_BACKUPS)
  await rawSetKv(BACKUPS_KEY, next)
  return backup
}

function persistableAccount(account: Account): Omit<Account, 'balance'> {
  const { balance: _balance, ...rest } = account
  return rest
}

export async function listRawAccounts(): Promise<Array<Omit<Account, 'balance'> & { balance?: number }>> {
  const db = await openDb()
  return requestToPromise(db.transaction('accounts').objectStore('accounts').getAll())
}

export async function listAccounts(existingTxs?: Transaction[]): Promise<Account[]> {
  const [raw, txs] = await Promise.all([
    listRawAccounts(),
    existingTxs ? Promise.resolve(existingTxs) : listTransactions(),
  ])
  return hydrateAccounts(raw, txs).sort((a, b) => a.createdAt - b.createdAt)
}

export async function getAccount(id: string): Promise<Account | undefined> {
  const accounts = await listAccounts()
  return accounts.find((a) => a.id === id)
}

export async function putAccount(account: Account): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('accounts', 'readwrite')
  tx.objectStore('accounts').put(persistableAccount(account))
  await txDone(tx)
}

export function sortTransactions(rows: Transaction[]): Transaction[] {
  const list = Array.isArray(rows) ? rows : []
  return list.slice().sort((a, b) => {
    const aDate = typeof a?.date === 'string' ? a.date : ''
    const bDate = typeof b?.date === 'string' ? b.date : ''
    const byDate = bDate.localeCompare(aDate)
    if (byDate !== 0) return byDate
    return (Number(b?.createdAt) || 0) - (Number(a?.createdAt) || 0)
  })
}

export async function listTransactions(): Promise<Transaction[]> {
  const db = await openDb()
  const rows = await requestToPromise<Transaction[]>(
    db.transaction('transactions').objectStore('transactions').getAll(),
  )
  return sortTransactions(rows)
}

export async function applyDataPatch(patch: {
  putAccounts?: Account[]
  deleteAccountIds?: string[]
  putTransactions?: Transaction[]
  deleteTransactionIds?: string[]
  putPlans?: InstallmentPlan[]
  deletePlanIds?: string[]
  putItems?: InstallmentItem[]
  deleteItemIds?: string[]
}): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(
    ['accounts', 'transactions', 'installmentPlans', 'installmentItems'],
    'readwrite',
  )
  const accStore = tx.objectStore('accounts')
  const txStore = tx.objectStore('transactions')
  const planStore = tx.objectStore('installmentPlans')
  const itemStore = tx.objectStore('installmentItems')
  for (const id of patch.deleteAccountIds ?? []) accStore.delete(id)
  for (const account of patch.putAccounts ?? []) accStore.put(persistableAccount(account))
  for (const id of patch.deleteTransactionIds ?? []) txStore.delete(id)
  for (const row of patch.putTransactions ?? []) txStore.put(row)
  for (const id of patch.deletePlanIds ?? []) planStore.delete(id)
  for (const plan of patch.putPlans ?? []) planStore.put(plan)
  for (const id of patch.deleteItemIds ?? []) itemStore.delete(id)
  for (const item of patch.putItems ?? []) itemStore.put(item)
  await txDone(tx)
  await recordTombstones('accounts', patch.deleteAccountIds ?? [])
  await recordTombstones('transactions', patch.deleteTransactionIds ?? [])
  await recordTombstones('plans', patch.deletePlanIds ?? [])
  await recordTombstones('items', patch.deleteItemIds ?? [])
}

export async function putTransaction(txRow: Transaction): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('transactions', 'readwrite')
  tx.objectStore('transactions').put(txRow)
  await txDone(tx)
}

export async function putTransactions(rows: Transaction[]): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('transactions', 'readwrite')
  for (const row of rows) tx.objectStore('transactions').put(row)
  await txDone(tx)
}

export async function listInstallmentPlans(): Promise<InstallmentPlan[]> {
  const db = await openDb()
  const rows = await requestToPromise<InstallmentPlan[]>(
    db.transaction('installmentPlans').objectStore('installmentPlans').getAll(),
  )
  return rows.sort((a, b) => a.createdAt - b.createdAt)
}

export async function listInstallmentItems(): Promise<InstallmentItem[]> {
  const db = await openDb()
  const rows = await requestToPromise<InstallmentItem[]>(
    db.transaction('installmentItems').objectStore('installmentItems').getAll(),
  )
  return rows.sort((a, b) => a.index - b.index)
}

export async function putInstallmentPlan(plan: InstallmentPlan): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('installmentPlans', 'readwrite')
  tx.objectStore('installmentPlans').put(plan)
  await txDone(tx)
}

export async function putInstallmentItems(items: InstallmentItem[]): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('installmentItems', 'readwrite')
  for (const item of items) tx.objectStore('installmentItems').put(item)
  await txDone(tx)
}

export async function deleteInstallmentItems(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const db = await openDb()
  const tx = db.transaction('installmentItems', 'readwrite')
  for (const id of ids) tx.objectStore('installmentItems').delete(id)
  await txDone(tx)
  await recordTombstones('items', ids)
}

export async function createInstallmentPlanAtomic(plan: InstallmentPlan, items: InstallmentItem[]): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(['installmentPlans', 'installmentItems'], 'readwrite')
  tx.objectStore('installmentPlans').put(plan)
  const itemStore = tx.objectStore('installmentItems')
  for (const item of items) itemStore.put(item)
  await txDone(tx)
}

export async function replaceInstallmentItemsAtomic(
  plan: InstallmentPlan,
  nextItems: InstallmentItem[],
  removeIds: string[],
): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(['installmentPlans', 'installmentItems'], 'readwrite')
  tx.objectStore('installmentPlans').put(plan)
  const itemStore = tx.objectStore('installmentItems')
  for (const id of removeIds) itemStore.delete(id)
  for (const item of nextItems) itemStore.put(item)
  await txDone(tx)
  await recordTombstones('items', removeIds)
}

export async function payInstallmentAtomic(
  expense: Transaction | null,
  item: InstallmentItem,
  plan: InstallmentPlan,
): Promise<void> {
  const db = await openDb()
  const stores = expense ? ['transactions', 'installmentItems', 'installmentPlans'] : ['installmentItems', 'installmentPlans']
  const tx = db.transaction(stores, 'readwrite')
  if (expense) tx.objectStore('transactions').put(expense)
  tx.objectStore('installmentItems').put(item)
  tx.objectStore('installmentPlans').put(plan)
  await txDone(tx)
}

export async function writeTransferLegs(outTx: Transaction, inTx: Transaction): Promise<void> {
  const db = await openDb()
  const tx = db.transaction('transactions', 'readwrite')
  tx.objectStore('transactions').put(outTx)
  tx.objectStore('transactions').put(inTx)
  await txDone(tx)
}

export async function replaceAllData(
  accounts: Account[],
  transactions: Transaction[],
  plans: InstallmentPlan[] = [],
  items: InstallmentItem[] = [],
): Promise<void> {
  const db = await openDb()
  const removed: Record<string, string[]> = {}
  if (bookkeepingMute === 0) {
    const ids = async (store: string) =>
      (await requestToPromise<IDBValidKey[]>(db.transaction(store).objectStore(store).getAllKeys())).map(String)
    const keepIds = (rows: Array<{ id: string }>) => new Set(rows.map((r) => r.id))
    const pairs: Array<[string, string, Set<string>]> = [
      ['accounts', 'accounts', keepIds(accounts)],
      ['transactions', 'transactions', keepIds(transactions)],
      ['plans', 'installmentPlans', keepIds(plans)],
      ['items', 'installmentItems', keepIds(items)],
    ]
    for (const [collection, store, keep] of pairs) {
      removed[collection] = (await ids(store)).filter((id) => !keep.has(id))
    }
  }
  const tx = db.transaction(
    ['accounts', 'transactions', 'installmentPlans', 'installmentItems'],
    'readwrite',
  )
  tx.objectStore('accounts').clear()
  tx.objectStore('transactions').clear()
  tx.objectStore('installmentPlans').clear()
  tx.objectStore('installmentItems').clear()
  for (const a of accounts) tx.objectStore('accounts').put(persistableAccount(a))
  for (const t of transactions) tx.objectStore('transactions').put(t)
  for (const p of plans) tx.objectStore('installmentPlans').put(p)
  for (const i of items) tx.objectStore('installmentItems').put(i)
  await txDone(tx)
  for (const [collection, ids] of Object.entries(removed)) await recordTombstones(collection, ids)
}

export async function clearAllData(): Promise<void> {
  const db = await openDb()
  const backups = await requestToPromise<{ key: string; value: unknown } | undefined>(
    db.transaction('kv').objectStore('kv').get(BACKUPS_KEY),
  )
  const tx = db.transaction(
    ['accounts', 'transactions', 'installmentPlans', 'installmentItems', 'kv'],
    'readwrite',
  )
  tx.objectStore('accounts').clear()
  tx.objectStore('transactions').clear()
  tx.objectStore('installmentPlans').clear()
  tx.objectStore('installmentItems').clear()
  // Keep automatic backups so a sign-out with unsent changes can still be restored.
  const kv = tx.objectStore('kv')
  kv.clear()
  if (backups) kv.put(backups)
  await txDone(tx)
}

export async function listPockets(): Promise<Pocket[]> {
  const pockets = (await getKv<Pocket[]>('pockets')) ?? []
  return pockets.sort((a, b) => a.createdAt - b.createdAt)
}

export async function putPockets(pockets: Pocket[]): Promise<void> {
  await setKv('pockets', pockets)
}

export async function listPocketTransfers(): Promise<PocketTransfer[]> {
  const transfers = (await getKv<PocketTransfer[]>('pocketTransfers')) ?? []
  return transfers.sort((a, b) => b.createdAt - a.createdAt)
}

export async function putPocketTransfers(transfers: PocketTransfer[]): Promise<void> {
  await setKv('pocketTransfers', transfers)
}

/**
 * Ensures an account with pockets has a main pocket lazily.
 */
export function ensureMainPocketForAccount(
  account: Account,
  existingPockets: Pocket[],
): { pockets: Pocket[]; mainPocket: Pocket } {
  const accountPockets = existingPockets.filter((p) => p.accountId === account.id && !p.archived)
  const existingMain = accountPockets.find((p) => p.isMain)
  if (existingMain) {
    return { pockets: existingPockets, mainPocket: existingMain }
  }

  const mainPocket: Pocket = {
    id: createId('pkt_main'),
    accountId: account.id,
    name: 'جیب اصلی',
    isMain: true,
    isOwn: true,
    openingBalance: account.openingBalance,
    archived: false,
    createdAt: account.createdAt,
    updatedAt: Date.now(),
  }

  return {
    pockets: [...existingPockets, mainPocket],
    mainPocket,
  }
}
