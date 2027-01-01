import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as db from '../db/db'
import { checkPasswordVerifier, generateRecoveryCode, rememberAccountPassword, rememberedAccountPassword } from '../lib/account'
import { DEMO_ACCOUNT_ID, getActiveAccountId } from '../lib/accountRegistry'
import { loadSession, signIn } from '../lib/sync'
import { openCards, sealCards, unwrapText, validateCard, wrapText } from '../lib/vault'
import { authenticateWithBiometrics } from '../lib/applock'
import {
  clearVaultBiometric,
  ensureTemporaryVaultDeviceKey,
  getVaultDeviceKeyInfo,
  hasVaultBiometric,
  saveVaultBiometricPhrase,
  unwrapVaultBiometricPhrase,
} from '../lib/vaultBiometric'
import { createId } from '../lib/ids'
import {
  collectDeletedExpenseIds,
  isDongGuest,
  isSharedDong,
  mergeSharedDong,
  stampDongExpenses,
  type UserProfile,
} from '../lib/profile'
import {
  migrateInvestmentAsset,
  prepareInvestments,
  recomputeAsset,
  removeTransaction,
  upsertTransaction,
} from '../lib/investments'
import { digitsOnly, toFaDigits } from '../lib/money'
import { addDaysIso, todayIso } from '../lib/iso'
import {
  getStableUserId,
  isIncomingSharedAsset,
  serializeChequeShareDetails,
  serializeDebtShareDetails,
  syncSharedAssetState,
} from '../lib/userShare'
import { debtRepaidTotal } from '../lib/debts'
import { generateSerialSequence } from '../lib/cheques'
import { useStore } from './Store'
import type { BankCard, Budget, Cheque, ChequeBook, ChequeStatus, CurrencyUnit, DebtLoan, DongEvent, InvestmentAsset, InvestmentTransaction, ReminderSettings, SavingsGoal } from '../types'

interface VaultBlob {
  salt: string
  payload: string
  accountWrap?: string
  recoveryWrap?: string
}

interface ExtrasValue {
  unlocked: boolean
  activePlanId: 'free' | 'bronze' | 'vip'
  setActivePlanId: (plan: 'free' | 'bronze' | 'vip') => Promise<void>
  userProfile: UserProfile | null
  cards: BankCard[]
  budgets: Budget[]
  goals: SavingsGoal[]
  investments: InvestmentAsset[]
  dongEvents: DongEvent[]
  cheques: Cheque[]
  chequeBooks: ChequeBook[]
  debts: DebtLoan[]
  reminders: ReminderSettings
  currencyUnit: CurrencyUnit
  unitLabel: string
  setCurrencyUnit: (unit: CurrencyUnit) => Promise<void>
  formatMoney: (amountInRials: number, withUnit?: boolean) => string
  formatCompactMoney: (amountInRials: number) => string
  vaultConfigured: boolean
  vaultBiometricEnabled: boolean
  hasRecoverableBackup: boolean
  unlockVault: (passphrase: string) => Promise<void>
  unlockVaultWithBiometric: () => Promise<void>
  syncVaultWithAccountPassword: (accountPassword?: string) => Promise<{
    unlocked: boolean
    migrated: boolean
    needsLegacyPassword?: boolean
  }>
  enableVaultBiometric: (explicitPassphrase?: string) => Promise<void>
  disableVaultBiometric: () => Promise<void>
  lockVault: () => void
  setVaultPassword: (passphrase: string, accountPassword?: string) => Promise<string>
  changeVaultPassword: (current: string, next: string, accountPassword?: string) => Promise<string>
  recoverVaultPassword: (secret: string, mode: 'account' | 'code', next: string) => Promise<string>
  resetVault: (passphrase: string, accountPassword?: string) => Promise<string>
  clearLocal: () => Promise<void>
  saveCard: (input: Omit<BankCard, 'id' | 'createdAt'> & { id?: string }, passphrase?: string) => Promise<BankCard>
  saveSharedCard: (card: BankCard) => Promise<void>
  deleteSharedCard: (idOrShareId: string) => Promise<void>
  linkCard: (id: string, accountId: string | undefined) => Promise<void>
  deleteCard: (id: string, passphrase?: string) => Promise<void>
  saveBudget: (budget: Budget) => Promise<void>
  deleteBudget: (id: string) => Promise<void>
  saveGoal: (goal: Omit<SavingsGoal, 'id'> & { id?: string }) => Promise<void>
  deleteGoal: (id: string) => Promise<void>
  saveInvestment: (asset: Omit<InvestmentAsset, 'id' | 'createdAt'> & { id?: string }) => Promise<InvestmentAsset>
  deleteInvestment: (id: string) => Promise<void>
  saveInvestmentTransaction: (
    assetId: string,
    tx: Omit<InvestmentTransaction, 'id' | 'assetId' | 'createdAt'> & { id?: string; createdAt?: number },
  ) => Promise<InvestmentAsset>
  deleteInvestmentTransaction: (assetId: string, txId: string) => Promise<InvestmentAsset>
  saveDongEvent: (event: Omit<DongEvent, 'id' | 'createdAt'> & { id?: string }) => Promise<DongEvent>
  deleteDongEvent: (id: string) => Promise<void>
  absorbSharedDong: (incoming: DongEvent[], options?: { pruneMembers?: boolean }) => Promise<void>
  saveCheque: (cheque: Omit<Cheque, 'id' | 'createdAt'> & { id?: string }) => Promise<Cheque>
  deleteCheque: (id: string) => Promise<void>
  resetChequeIssue: (id: string) => Promise<void>
  updateChequeStatus: (id: string, status: ChequeStatus, clearedDate?: string) => Promise<void>
  createChequeBook: (input: {
    title: string
    bankName: string
    startSerial: string
    leafCount: number
    accountId?: string
    sayadSeries?: string
    note?: string
  }) => Promise<{ book: ChequeBook; leaves: Cheque[] }>
  updateChequeBook: (
    id: string,
    patch: { title?: string; bankName?: string; accountId?: string; note?: string },
  ) => Promise<void>
  deleteChequeBook: (id: string, mode?: 'keep-issued' | 'remove-all') => Promise<void>
  upsertSharedCheque: (cheque: Cheque) => Promise<void>
  removeSharedCheque: (shareIdOrId: string) => Promise<void>
  saveDebt: (debt: Omit<DebtLoan, 'id' | 'createdAt'> & { id?: string }) => Promise<DebtLoan>
  deleteDebt: (id: string) => Promise<void>
  settleDebt: (id: string, accountId?: string) => Promise<void>
  unsettleDebt: (id: string) => Promise<void>
  toggleDebtInstallment: (debtId: string, installmentId: string, paid: boolean, accountId?: string) => Promise<DebtLoan | undefined>
  upsertSharedDebt: (debt: DebtLoan) => Promise<void>
  removeSharedDebt: (shareIdOrId: string) => Promise<void>
  setReminders: (next: ReminderSettings) => Promise<void>
  exportLocal: () => Promise<Record<string, unknown>>
  importLocal: (data: Record<string, unknown>) => Promise<void>
}

const ExtrasContext = createContext<ExtrasValue | null>(null)
const emptyReminder: ReminderSettings = { enabled: false, leadDays: 2 }

function structureSig(event: Partial<DongEvent>): string {
  return JSON.stringify({
    title: event.title ?? '',
    date: event.date ?? '',
    participants: event.participants ?? [],
    groups: event.groups ?? [],
    madreKharj: event.madreKharj ?? null,
    settled: Boolean(event.settled),
    note: event.note ?? '',
  })
}

function compactDigits(value: number): string {
  const rounded = Math.round(value * 10) / 10
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
  return toFaDigits(text).replace('.', '\u066b')
}

export function ExtrasProvider({ children }: { children: ReactNode }) {
  const { activeAccounts, transactions, addQuickEntry, deleteTransaction } = useStore()
  const activeAccountsRef = useRef(activeAccounts)
  activeAccountsRef.current = activeAccounts
  const transactionsRef = useRef(transactions)
  transactionsRef.current = transactions
  const [blob, setBlob] = useState<VaultBlob | null>(null)
  const blobRef = useRef<VaultBlob | null>(null)
  blobRef.current = blob
  const [recoverableBackupBlob, setRecoverableBackupBlob] = useState<VaultBlob | null>(null)
  const recoverableBackupRef = useRef<VaultBlob | null>(null)
  recoverableBackupRef.current = recoverableBackupBlob
  const [vaultBiometricEnabled, setVaultBiometricEnabled] = useState(false)
  const vaultBiometricRef = useRef(false)
  vaultBiometricRef.current = vaultBiometricEnabled
  const [passphrase, setPassphrase] = useState<string | null>(null)
  const passphraseRef = useRef<string | null>(null)
  passphraseRef.current = passphrase
  const cardsRef = useRef<BankCard[]>([])
  const [cards, setCards] = useState<BankCard[]>([])
  cardsRef.current = cards
  const [sharedCards, setSharedCards] = useState<BankCard[]>([])

  const allCards = useMemo(() => {
    const currentUserId = getStableUserId()
    const map = new Map<string, BankCard>()
    for (const c of cards) {
      map.set(c.id, {
        ...c,
        isShared: false,
        shareId: undefined,
        ownerUserId: c.ownerUserId || currentUserId,
      })
    }
    for (const sc of sharedCards) {
      if (isIncomingSharedAsset(sc, currentUserId) && !map.has(sc.id)) {
        map.set(sc.id, sc)
      }
    }
    return Array.from(map.values())
  }, [cards, sharedCards])

  const budgetsRef = useRef<Budget[]>([])
  const [budgets, setBudgets] = useState<Budget[]>([])
  budgetsRef.current = budgets
  const goalsRef = useRef<SavingsGoal[]>([])
  const [goals, setGoals] = useState<SavingsGoal[]>([])
  goalsRef.current = goals
  const investmentsRef = useRef<InvestmentAsset[]>([])
  const [investments, setInvestments] = useState<InvestmentAsset[]>([])
  investmentsRef.current = investments
  const dongEventsRef = useRef<DongEvent[]>([])
  const [dongEvents, setDongEvents] = useState<DongEvent[]>([])
  dongEventsRef.current = dongEvents
  const chequesRef = useRef<Cheque[]>([])
  const [cheques, setCheques] = useState<Cheque[]>([])
  chequesRef.current = cheques
  const chequeBooksRef = useRef<ChequeBook[]>([])
  const [chequeBooks, setChequeBooks] = useState<ChequeBook[]>([])
  chequeBooksRef.current = chequeBooks
  const debtsRef = useRef<DebtLoan[]>([])
  const [debts, setDebts] = useState<DebtLoan[]>([])
  debtsRef.current = debts
  const [activePlanId, setActivePlanIdState] = useState<'free' | 'bronze' | 'vip'>('free')
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null)

  const setActivePlanId = useCallback(async (plan: 'free' | 'bronze' | 'vip') => {
    setActivePlanIdState(plan)
    await db.setKv('activePlanId', plan)
  }, [])

  const remindersRef = useRef<ReminderSettings>(emptyReminder)
  const [reminders, setReminderState] = useState<ReminderSettings>(emptyReminder)
  remindersRef.current = reminders
  const currencyUnitRef = useRef<CurrencyUnit>('IRT')
  const [currencyUnit, setCurrencyUnitState] = useState<CurrencyUnit>('IRT')
  currencyUnitRef.current = currencyUnit

  const isNonEmptyVaultBlob = (candidate: unknown): candidate is VaultBlob => {
    if (!candidate || typeof candidate !== 'object') return false
    const v = candidate as Partial<VaultBlob>
    // An AES-GCM sealed empty array "[]" is ~40 base64 chars; any real card list is > 60 chars
    return typeof v.salt === 'string' && typeof v.payload === 'string' && v.payload.length > 60
  }

  const collectBackupVaultBlobs = useCallback(async (currentBlob: VaultBlob | null): Promise<VaultBlob[]> => {
    const out: VaultBlob[] = []
    const seen = new Set<string>()
    if (currentBlob?.payload) seen.add(currentBlob.payload)

    const consider = (candidate: unknown) => {
      if (!isNonEmptyVaultBlob(candidate)) return
      if (seen.has(candidate.payload)) return
      seen.add(candidate.payload)
      out.push(candidate)
    }

    if (recoverableBackupRef.current) consider(recoverableBackupRef.current)
    try {
      const prev = await db.getKv<VaultBlob>('cardVaultPrevBackup')
      consider(prev)
    } catch {
      /* ignore */
    }
    try {
      const backups = await db.listBackups()
      for (const b of backups) {
        consider(b.payload?.cardVault)
      }
    } catch {
      /* ignore */
    }
    return out
  }, [])

  const sealAndMigrateToAccountPassword = useCallback(
    async (openedCards: BankCard[], accountPass: string, activeSalt?: string) => {
      const trimmed = accountPass.trim()
      const existing = blobRef.current ?? (await db.getKv<VaultBlob>('cardVault')) ?? null
      // Safety guard: never overwrite a non-empty encrypted vault with an empty array during migration
      if (openedCards.length === 0 && isNonEmptyVaultBlob(existing)) {
        return existing
      }
      if (isNonEmptyVaultBlob(existing)) {
        try {
          await db.setKv('cardVaultPrevBackup', existing)
        } catch {
          /* non-fatal */
        }
      }
      const saltBytes = activeSalt
        ? Uint8Array.from(atob(activeSalt), (c) => c.charCodeAt(0))
        : undefined
      const packed = await sealCards(trimmed, openedCards, saltBytes)
      const code = generateRecoveryCode()
      const stored: VaultBlob = {
        salt: packed.salt,
        payload: packed.payload,
        accountWrap: await wrapText(trimmed, trimmed),
        recoveryWrap: await wrapText(trimmed, code),
      }
      await db.setKv('cardVault', stored)
      blobRef.current = stored
      setBlob(stored)
      cardsRef.current = openedCards
      setCards(openedCards)
      passphraseRef.current = trimmed
      setPassphrase(trimmed)
      if (openedCards.length > 0) {
        recoverableBackupRef.current = null
        setRecoverableBackupBlob(null)
      }
      await saveVaultBiometricPhrase(trimmed, { isTemporaryDeviceKey: false })
      vaultBiometricRef.current = true
      setVaultBiometricEnabled(true)
      const { notifyLocalChange } = await import('../lib/sync')
      notifyLocalChange()
      return stored
    },
    [],
  )

  const tryRecoverCardsFromBackups = useCallback(
    async (
      currentBlob: VaultBlob | null,
      keys: { acctPass?: string; devicePhrase?: string },
    ): Promise<{ recovered: BankCard[]; keyUsed: string } | null> => {
      const candidates = await collectBackupVaultBlobs(currentBlob)
      if (candidates.length === 0) return null

      const acctPass = (keys.acctPass || '').trim()
      const devicePhrase = (keys.devicePhrase || '').trim()

      for (const candidate of candidates) {
        if (acctPass) {
          try {
            const opened = await openCards(acctPass, candidate.salt, candidate.payload)
            if (opened.length > 0) {
              await sealAndMigrateToAccountPassword(opened, acctPass, candidate.salt)
              return { recovered: opened, keyUsed: acctPass }
            }
          } catch {
            /* try accountWrap */
          }
          if (candidate.accountWrap) {
            try {
              const legacy = await unwrapText(candidate.accountWrap, acctPass)
              const opened = await openCards(legacy, candidate.salt, candidate.payload)
              if (opened.length > 0) {
                await sealAndMigrateToAccountPassword(opened, acctPass, candidate.salt)
                return { recovered: opened, keyUsed: acctPass }
              }
            } catch {
              /* try device key */
            }
          }
        }
        if (devicePhrase) {
          try {
            const opened = await openCards(devicePhrase, candidate.salt, candidate.payload)
            if (opened.length > 0) {
              const targetKey = acctPass || devicePhrase
              await sealAndMigrateToAccountPassword(opened, targetKey, candidate.salt)
              return { recovered: opened, keyUsed: targetKey }
            }
          } catch {
            /* try next candidate */
          }
        }
      }

      // A non-empty backup exists but needs the user's legacy password to decrypt
      recoverableBackupRef.current = candidates[0]!
      setRecoverableBackupBlob(candidates[0]!)
      return null
    },
    [collectBackupVaultBlobs, sealAndMigrateToAccountPassword],
  )

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
      const [
        vault,
        nextBudgets,
        nextGoals,
        nextReminders,
        nextCheques,
        nextChequeBooks,
        nextDebts,
        savedUnit,
        nextInvestments,
        nextDongEvents,
        savedSharedCards,
      ] = await Promise.all([
        db.getKv<VaultBlob>('cardVault'),
        db.getKv<Budget[]>('budgets'),
        db.getKv<SavingsGoal[]>('goals'),
        db.getKv<ReminderSettings>('reminders'),
        db.getKv<Cheque[]>('cheques'),
        db.getKv<ChequeBook[]>('chequeBooks'),
        db.getKv<DebtLoan[]>('debts'),
        db.getKv<CurrencyUnit>('currencyUnit'),
        db.getKv<InvestmentAsset[]>('investments'),
        db.getKv<DongEvent[]>('dongEvents'),
        db.getKv<BankCard[]>('sharedCards'),
      ])
      if (cancelled) return
      const effectiveVault = blobRef.current ?? vault ?? null
      if (!blobRef.current && vault) {
        setBlob(vault)
        blobRef.current = vault
      }
      const deviceInfo = await getVaultDeviceKeyInfo()
      const acctPass = rememberedAccountPassword().trim()
      if (!cancelled) {
        const bioActive = Boolean(effectiveVault && deviceInfo)
        setVaultBiometricEnabled(bioActive)
        vaultBiometricRef.current = bioActive
      }
      // Seamlessly auto-unlock cards on load without clobbering an already-unlocked session
      if (!cancelled && !passphraseRef.current) {
        if (!effectiveVault) {
          const restored = await tryRecoverCardsFromBackups(null, {
            acctPass,
            devicePhrase: deviceInfo?.phrase,
          })
          if (!cancelled && !restored) {
            const candidateKey = acctPass || deviceInfo?.phrase || ''
            if (candidateKey) {
              passphraseRef.current = candidateKey
              setPassphrase(candidateKey)
              if (cardsRef.current.length === 0) {
                setCards([])
              }
            }
          }
        } else {
          let openedCards: BankCard[] | null = null
          let usedKey = ''
          let needsMigrationToAcct = false

          // 1) Try account password directly
          if (acctPass) {
            try {
              openedCards = await openCards(acctPass, effectiveVault.salt, effectiveVault.payload)
              usedKey = acctPass
            } catch {
              /* try accountWrap next */
            }
          }

          // 2) Try unwrapping legacy vault password via accountWrap
          if (!openedCards && acctPass && effectiveVault.accountWrap) {
            try {
              const legacy = await unwrapText(effectiveVault.accountWrap, acctPass)
              openedCards = await openCards(legacy, effectiveVault.salt, effectiveVault.payload)
              usedKey = legacy
              needsMigrationToAcct = true
            } catch {
              /* try device key next */
            }
          }

          // 3) Try stored device-local wrapped key
          if (!openedCards && deviceInfo?.phrase) {
            try {
              openedCards = await openCards(deviceInfo.phrase, effectiveVault.salt, effectiveVault.payload)
              usedKey = deviceInfo.phrase
              if (acctPass && acctPass !== deviceInfo.phrase) {
                needsMigrationToAcct = true
              }
            } catch {
              /* will sync on login or one-time recovery */
            }
          }

          if (!cancelled && openedCards) {
            if (openedCards.length === 0) {
              const restored = await tryRecoverCardsFromBackups(effectiveVault, {
                acctPass,
                devicePhrase: deviceInfo?.phrase,
              })
              if (restored) {
                openedCards = restored.recovered
                usedKey = restored.keyUsed
                needsMigrationToAcct = false
              }
            }
            if (!cancelled && needsMigrationToAcct && acctPass) {
              const saltBytes = effectiveVault.salt
                ? Uint8Array.from(atob(effectiveVault.salt), (c) => c.charCodeAt(0))
                : undefined
              const packed = await sealCards(acctPass, openedCards, saltBytes)
              const code = generateRecoveryCode()
              const migrated: VaultBlob = {
                salt: packed.salt,
                payload: packed.payload,
                accountWrap: await wrapText(acctPass, acctPass),
                recoveryWrap: await wrapText(acctPass, code),
              }
              await db.setKv('cardVault', migrated)
              if (!cancelled) {
                blobRef.current = migrated
                setBlob(migrated)
                cardsRef.current = openedCards
                setCards(openedCards)
                passphraseRef.current = acctPass
                setPassphrase(acctPass)
                await saveVaultBiometricPhrase(acctPass, { isTemporaryDeviceKey: false })
                vaultBiometricRef.current = true
                setVaultBiometricEnabled(true)
              }
            } else if (!cancelled) {
              cardsRef.current = openedCards
              setCards(openedCards)
              passphraseRef.current = usedKey
              setPassphrase(usedKey)
              if (!deviceInfo || deviceInfo.phrase !== usedKey) {
                await saveVaultBiometricPhrase(usedKey, { isTemporaryDeviceKey: !acctPass })
                vaultBiometricRef.current = true
                setVaultBiometricEnabled(true)
              }
            }
          }
        }
      }
      setSharedCards(savedSharedCards ?? [])
      setBudgets(nextBudgets ?? [])
      budgetsRef.current = nextBudgets ?? []
      setGoals(nextGoals ?? [])
      goalsRef.current = nextGoals ?? []
      setReminderState(nextReminders ?? emptyReminder)
      remindersRef.current = nextReminders ?? emptyReminder

      const isDemoAccount = getActiveAccountId() === DEMO_ACCOUNT_ID
      const now = Date.now()
      const today = todayIso(new Date(now))

      let initialCheques = nextCheques
      if (!initialCheques) {
        if (isDemoAccount) {
          initialCheques = [
            {
              id: 'chq_passargad',
              direction: 'payable',
              sayadId: '2104928374829104',
              bankName: 'پاسارگاد',
              amount: 15_000_000,
              dueDate: addDaysIso(today, 5),
              party: 'تجهیزات مدرن',
              status: 'pending',
              note: 'بابت تسویه فاکتور صندلی ارگونومیک',
              createdAt: 1700000000000,
              updatedAt: 1700000000000,
            },
            {
              id: 'chq_mellat',
              direction: 'receivable',
              sayadId: '7829104839201948',
              bankName: 'ملت',
              amount: 28_000_000,
              dueDate: addDaysIso(today, 12),
              party: 'مهندس رضایی',
              status: 'pending',
              note: 'قسط دوم قرارداد طراحی',
              createdAt: 1700000000000,
              updatedAt: 1700000000000,
            },
          ]
          void db.setKv('cheques', initialCheques)
        } else {
          initialCheques = []
        }
      }

      let initialDebts = nextDebts
      if (!initialDebts) {
        if (isDemoAccount) {
          initialDebts = [
            {
              id: 'debt_borrowed_1',
              direction: 'borrowed',
              party: 'حاج احمد',
              amount: 20_000_000,
              dueDate: addDaysIso(today, 8),
              note: 'قرض‌الحسنه جهت رهن انبار',
              status: 'active',
              createdAt: 1700000000000,
              updatedAt: 1700000000000,
            },
            {
              id: 'debt_lent_1',
              direction: 'lent',
              party: 'دوست (علی)',
              amount: 8_000_000,
              dueDate: addDaysIso(today, 22),
              note: 'مساعدت شخصی',
              status: 'active',
              createdAt: 1700000000000,
              updatedAt: 1700000000000,
            },
          ]
          void db.setKv('debts', initialDebts)
        } else {
          initialDebts = []
        }
      }

      let initialInvestments = nextInvestments
      if (!initialInvestments) {
        if (isDemoAccount) {
          initialInvestments = [
            {
              id: 'inv_gold_1',
              name: 'طلای آب‌شده / ۱۸ عیار',
              market: 'gold',
              purchaseAmount: 85_000_000,
              currentValue: 98_500_000,
              quantity: 21.5,
              purchaseDate: addDaysIso(today, -60),
              note: 'پوشش تورم و پس‌انداز بلندمدت',
              createdAt: 1700000000000,
              updatedAt: 1700000000000,
            },
            {
              id: 'inv_fund_1',
              name: 'صندوق سهامی اهرمی',
              market: 'fund',
              purchaseAmount: 50_000_000,
              currentValue: 56_200_000,
              purchaseDate: addDaysIso(today, -30),
              note: 'سرمایه‌گذاری در بورس',
              createdAt: 1700000000000,
              updatedAt: 1700000000000,
            },
          ]
        } else {
          initialInvestments = []
        }
      }
      const preparedInvestments = prepareInvestments(initialInvestments)
      initialInvestments = preparedInvestments.assets
      if ((isDemoAccount && !nextInvestments) || (nextInvestments && preparedInvestments.changed)) {
        void db.setKv('investments', initialInvestments)
      }

      let initialDong = nextDongEvents
      if (!initialDong) {
        if (isDemoAccount) {
          initialDong = [
            {
              id: 'dong_trip_1',
              title: 'سفر تفریحی شمال',
              date: today,
              participants: [
                { id: 'p1', name: 'من (مدیر)' },
                { id: 'p2', name: 'علی' },
                { id: 'p3', name: 'رضا' },
              ],
              expenses: [
                {
                  id: 'exp1',
                  title: 'اقامتگاه و ویلا',
                  amount: 18_000_000,
                  paidById: 'p1',
                  splitAmongIds: ['p1', 'p2', 'p3'],
                },
                {
                  id: 'exp2',
                  title: 'خرید رستوران و شام',
                  amount: 6_000_000,
                  paidById: 'p2',
                  splitAmongIds: ['p1', 'p2', 'p3'],
                },
              ],
              note: 'دونگ‌های تفریح آخر هفته',
              settled: false,
              createdAt: now - 2 * 86400000,
            },
          ]
          void db.setKv('dongEvents', initialDong)
        } else {
          initialDong = []
        }
      }

      setCheques(initialCheques)
      chequesRef.current = initialCheques
      const initialChequeBooks = Array.isArray(nextChequeBooks) ? nextChequeBooks : []
      setChequeBooks(initialChequeBooks)
      chequeBooksRef.current = initialChequeBooks
      setDebts(initialDebts)
      debtsRef.current = initialDebts
      setInvestments(initialInvestments)
      investmentsRef.current = initialInvestments
      setDongEvents(initialDong)
      dongEventsRef.current = initialDong
      if (savedUnit === 'IRT' || savedUnit === 'IRR') {
        setCurrencyUnitState(savedUnit)
        currencyUnitRef.current = savedUnit
      }
      } catch {
        // The account store reports storage failures on the login screen.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const onDebtsUpdated = async () => {
      const nextDebts = (await db.getKv<DebtLoan[]>('debts')) ?? []
      debtsRef.current = nextDebts
      setDebts(nextDebts)
    }
    const onChequesUpdated = async () => {
      const [nextCheques, nextBooks] = await Promise.all([
        db.getKv<Cheque[]>('cheques'),
        db.getKv<ChequeBook[]>('chequeBooks'),
      ])
      if (Array.isArray(nextCheques)) {
        chequesRef.current = nextCheques
        setCheques(nextCheques)
      }
      if (Array.isArray(nextBooks)) {
        chequeBooksRef.current = nextBooks
        setChequeBooks(nextBooks)
      }
    }
    window.addEventListener('hy-debts-updated', onDebtsUpdated)
    window.addEventListener('hy-cheques-updated', onChequesUpdated)
    return () => {
      window.removeEventListener('hy-debts-updated', onDebtsUpdated)
      window.removeEventListener('hy-cheques-updated', onChequesUpdated)
    }
  }, [])

  useEffect(() => {
    const onSharesUpdated = async () => {
      try {
        const nextShared = await db.getKv<BankCard[]>('sharedCards')
        if (Array.isArray(nextShared)) setSharedCards(nextShared)
      } catch {}
    }
    window.addEventListener('hy-share-assets-updated', onSharesUpdated)
    return () => window.removeEventListener('hy-share-assets-updated', onSharesUpdated)
  }, [])

  useEffect(() => {
    void db.getKv<'free' | 'bronze' | 'vip'>('activePlanId').then((saved) => {
      if (saved) setActivePlanIdState(saved)
    })
    const loadProfile = () => {
      void db.getKv<UserProfile>('userProfile').then((p) => {
        if (p) setUserProfile(p)
      })
    }
    loadProfile()
    window.addEventListener('hy-profile-updated', loadProfile)
    return () => window.removeEventListener('hy-profile-updated', loadProfile)
  }, [])

  const setCurrencyUnit = useCallback(async (unit: CurrencyUnit) => {
    setCurrencyUnitState(unit)
    await db.setKv('currencyUnit', unit)
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
  }, [])

  const unitLabel = currencyUnit === 'IRT' ? 'تومان' : 'ریال'


  const formatMoney = useCallback(
    (amountInRials: number, withUnit = true): string => {
      const isToman = currencyUnit === 'IRT'
      const displayAmount = isToman ? Math.trunc(amountInRials / 10) : Math.trunc(amountInRials)
      const formatted = Math.abs(displayAmount).toLocaleString('fa-IR')
      const numPart = displayAmount < 0 ? `\u2066−${formatted}\u2069` : formatted
      if (!withUnit) return numPart
      return `${numPart} ${isToman ? 'تومان' : 'ریال'}`
    },
    [currencyUnit],
  )

  const formatCompactMoney = useCallback(
    (amountInRials: number): string => {
      const isToman = currencyUnit === 'IRT'
      const value = isToman ? amountInRials / 10 : amountInRials
      const abs = Math.abs(value)
      const isNeg = value < 0
      const unit = isToman ? 'تومان' : 'ریال'
      const body =
        abs >= 1_000_000_000
          ? `${compactDigits(abs / 1_000_000_000)} میلیارد`
          : abs >= 1_000_000
            ? `${compactDigits(abs / 1_000_000)} میلیون`
            : abs >= 1_000
              ? `${compactDigits(abs / 1_000)} هزار`
              : Math.trunc(abs).toLocaleString('fa-IR')
      if (abs >= 1_000) {
        const numOnly = body.split(' ')[0]
        const scale = body.slice(numOnly.length)
        return `${isNeg ? `\u2066−${numOnly}\u2069` : numOnly}${scale} ${unit}`
      }
      return `${isNeg ? `\u2066−${body}\u2069` : body} ${unit}`
    },
    [currencyUnit],
  )

  const persistCards = useCallback(
    async (next: BankCard[], phrase: string, wraps?: { accountWrap?: string; recoveryWrap?: string }) => {
      const current = blobRef.current
      const saltBytes = current?.salt
        ? Uint8Array.from(atob(current.salt), (c) => c.charCodeAt(0))
        : undefined
      const packed = await sealCards(phrase, next, saltBytes)
      const stored: VaultBlob = {
        salt: packed.salt,
        payload: packed.payload,
        accountWrap: wraps ? wraps.accountWrap : current?.accountWrap,
        recoveryWrap: wraps ? wraps.recoveryWrap : current?.recoveryWrap,
      }
      await db.setKv('cardVault', stored)
      blobRef.current = stored
      setBlob(stored)
      cardsRef.current = next
      setCards(next)
      passphraseRef.current = phrase
      setPassphrase(phrase)
      try {
        await saveVaultBiometricPhrase(phrase, { isTemporaryDeviceKey: !rememberedAccountPassword().trim() })
        vaultBiometricRef.current = true
        setVaultBiometricEnabled(true)
      } catch {
        /* non-fatal */
      }
      const { notifyLocalChange } = await import('../lib/sync')
      notifyLocalChange()
    },
    [],
  )

  const confirmAccountPassword = useCallback(async (accountPassword?: string) => {
    const phrase = (accountPassword ?? rememberedAccountPassword()).trim()
    if (!phrase) throw new Error('رمز حساب را وارد کنید تا بازیابی گاوصندوق ممکن بماند')
    if (await checkPasswordVerifier(phrase)) return phrase
    const session = loadSession()
    if (!session) throw new Error('اول وارد حساب شوید')
    await signIn(session.email, phrase)
    return phrase
  }, [])

  const wrapsFor = useCallback(
    async (phrase: string, accountPassword?: string) => {
      const account = await confirmAccountPassword(accountPassword)
      const code = generateRecoveryCode()
      return {
        code,
        accountWrap: await wrapText(phrase, account),
        recoveryWrap: await wrapText(phrase, code),
      }
    },
    [confirmAccountPassword],
  )

  const syncVaultWithAccountPassword = useCallback(
    async (accountPassword?: string) => {
      const activeBlob = blobRef.current ?? (await db.getKv<VaultBlob>('cardVault')) ?? null
      if (activeBlob && !blobRef.current) {
        blobRef.current = activeBlob
        setBlob(activeBlob)
      }
      const acctPass = (accountPassword ?? rememberedAccountPassword()).trim()
      const deviceInfo = await getVaultDeviceKeyInfo()

      if (acctPass) {
        if (!activeBlob) {
          const restored = await tryRecoverCardsFromBackups(null, { acctPass, devicePhrase: deviceInfo?.phrase })
          if (restored) {
            return { unlocked: true, migrated: true }
          }
          passphraseRef.current = acctPass
          setPassphrase(acctPass)
          cardsRef.current = []
          setCards([])
          await saveVaultBiometricPhrase(acctPass, { isTemporaryDeviceKey: false })
          vaultBiometricRef.current = true
          setVaultBiometricEnabled(true)
          return { unlocked: true, migrated: false }
        }

        // 1) Try opening directly with the account login password
        try {
          const opened = await openCards(acctPass, activeBlob.salt, activeBlob.payload)
          if (opened.length === 0) {
            const restored = await tryRecoverCardsFromBackups(activeBlob, { acctPass, devicePhrase: deviceInfo?.phrase })
            if (restored) return { unlocked: true, migrated: true }
          }
          cardsRef.current = opened
          setCards(opened)
          passphraseRef.current = acctPass
          setPassphrase(acctPass)
          await saveVaultBiometricPhrase(acctPass, { isTemporaryDeviceKey: false })
          vaultBiometricRef.current = true
          setVaultBiometricEnabled(true)
          return { unlocked: true, migrated: false }
        } catch {
          /* legacy password or changed account password — try migration paths */
        }

        // 2) Try unwrapping legacy vault password via accountWrap and migrating to account password
        if (activeBlob.accountWrap) {
          try {
            const legacyPhrase = await unwrapText(activeBlob.accountWrap, acctPass)
            const opened = await openCards(legacyPhrase, activeBlob.salt, activeBlob.payload)
            if (opened.length === 0) {
              const restored = await tryRecoverCardsFromBackups(activeBlob, { acctPass, devicePhrase: deviceInfo?.phrase })
              if (restored) return { unlocked: true, migrated: true }
            }
            await sealAndMigrateToAccountPassword(opened, acctPass, activeBlob.salt)
            return { unlocked: true, migrated: true }
          } catch {
            /* try next fallback */
          }
        }

        // 3) Try previously stored device-local key (covers password change or temp device key)
        if (deviceInfo?.phrase) {
          try {
            const opened = await openCards(deviceInfo.phrase, activeBlob.salt, activeBlob.payload)
            if (opened.length === 0) {
              const restored = await tryRecoverCardsFromBackups(activeBlob, { acctPass, devicePhrase: deviceInfo.phrase })
              if (restored) return { unlocked: true, migrated: true }
            }
            await sealAndMigrateToAccountPassword(opened, acctPass, activeBlob.salt)
            return { unlocked: true, migrated: true }
          } catch {
            /* try next fallback */
          }
        }

        // 4) ONLY if vault is already open with passphraseRef.current AND it ACTUALLY decrypts activeBlob
        // (e.g. account password changed in Settings), re-seal the decrypted cards with the new password.
        // NEVER overwrite activeBlob in a catch block!
        if (passphraseRef.current) {
          try {
            const opened = await openCards(passphraseRef.current, activeBlob.salt, activeBlob.payload)
            await sealAndMigrateToAccountPassword(opened, acctPass, activeBlob.salt)
            return { unlocked: true, migrated: true }
          } catch {
            /* passphraseRef does not match activeBlob — leave activeBlob untouched! */
          }
        }

        return { unlocked: false, migrated: false, needsLegacyPassword: true }
      }

      // No plaintext account password in this session (e.g., biometric / pattern login)
      if (!activeBlob) {
        const restored = await tryRecoverCardsFromBackups(null, { devicePhrase: deviceInfo?.phrase })
        if (restored) {
          return { unlocked: true, migrated: true }
        }
        const key = deviceInfo?.phrase || (await ensureTemporaryVaultDeviceKey())
        passphraseRef.current = key
        setPassphrase(key)
        cardsRef.current = []
        setCards([])
        vaultBiometricRef.current = true
        setVaultBiometricEnabled(true)
        return { unlocked: true, migrated: false }
      }

      if (deviceInfo?.phrase) {
        try {
          const opened = await openCards(deviceInfo.phrase, activeBlob.salt, activeBlob.payload)
          if (opened.length === 0) {
            const restored = await tryRecoverCardsFromBackups(activeBlob, { devicePhrase: deviceInfo.phrase })
            if (restored) return { unlocked: true, migrated: true }
          }
          cardsRef.current = opened
          setCards(opened)
          passphraseRef.current = deviceInfo.phrase
          setPassphrase(deviceInfo.phrase)
          vaultBiometricRef.current = true
          setVaultBiometricEnabled(true)
          return { unlocked: true, migrated: false }
        } catch {
          /* stored device key no longer matches */
        }
      }

      return { unlocked: false, migrated: false, needsLegacyPassword: true }
    },
    [sealAndMigrateToAccountPassword, tryRecoverCardsFromBackups],
  )

  const unlockVault = useCallback(
    async (phrase: string) => {
      const trimmed = phrase.trim()
      if (!trimmed) throw new Error('لطفاً رمز ورود به حساب‌یار را وارد کنید')
      const activeBlob = blobRef.current ?? (await db.getKv<VaultBlob>('cardVault')) ?? null
      if (activeBlob && !blobRef.current) {
        blobRef.current = activeBlob
        setBlob(activeBlob)
      }
      if (!rememberedAccountPassword().trim()) {
        try {
          if (await checkPasswordVerifier(trimmed)) {
            rememberAccountPassword(trimmed)
          }
        } catch {
          /* ignore */
        }
      }
      const acctPass = rememberedAccountPassword().trim()

      // Try activeBlob + any non-empty backup blobs (e.g. cardVaultPrevBackup / syncBackups)
      const candidates: VaultBlob[] = []
      if (activeBlob) candidates.push(activeBlob)
      const backups = await collectBackupVaultBlobs(activeBlob)
      for (const b of backups) candidates.push(b)

      if (candidates.length === 0) {
        const effective = acctPass || trimmed
        passphraseRef.current = effective
        setPassphrase(effective)
        cardsRef.current = []
        setCards([])
        await saveVaultBiometricPhrase(effective, { isTemporaryDeviceKey: false })
        vaultBiometricRef.current = true
        setVaultBiometricEnabled(true)
        return
      }

      let fallbackEmptyUnlock: { blob: VaultBlob; key: string } | null = null

      for (const targetBlob of candidates) {
        // 1) Direct open with entered phrase
        try {
          const opened = await openCards(trimmed, targetBlob.salt, targetBlob.payload)
          if (opened.length > 0) {
            await sealAndMigrateToAccountPassword(opened, acctPass || trimmed, targetBlob.salt)
            return
          }
          if (!fallbackEmptyUnlock) fallbackEmptyUnlock = { blob: targetBlob, key: acctPass || trimmed }
        } catch {
          /* try accountWrap */
        }

        // 2) Unwrap legacy password via accountWrap
        if (targetBlob.accountWrap) {
          try {
            const legacyPhrase = await unwrapText(targetBlob.accountWrap, trimmed)
            const opened = await openCards(legacyPhrase, targetBlob.salt, targetBlob.payload)
            if (opened.length > 0) {
              await sealAndMigrateToAccountPassword(opened, acctPass || trimmed, targetBlob.salt)
              return
            }
            if (!fallbackEmptyUnlock) fallbackEmptyUnlock = { blob: targetBlob, key: acctPass || trimmed }
          } catch {
            /* try recoveryWrap */
          }
        }

        // 3) Accept recovery code directly
        if (targetBlob.recoveryWrap) {
          try {
            const legacyPhrase = await unwrapText(targetBlob.recoveryWrap, trimmed)
            const opened = await openCards(legacyPhrase, targetBlob.salt, targetBlob.payload)
            if (opened.length > 0) {
              await sealAndMigrateToAccountPassword(opened, acctPass || legacyPhrase, targetBlob.salt)
              return
            }
            if (!fallbackEmptyUnlock) fallbackEmptyUnlock = { blob: targetBlob, key: acctPass || legacyPhrase }
          } catch {
            /* invalid for this candidate */
          }
        }
      }

      if (fallbackEmptyUnlock) {
        await sealAndMigrateToAccountPassword([], fallbackEmptyUnlock.key, fallbackEmptyUnlock.blob.salt)
        return
      }

      throw new Error('رمز نادرست است')
    },
    [collectBackupVaultBlobs, sealAndMigrateToAccountPassword],
  )

  const enableVaultBiometric = useCallback(
    async (explicitPassphrase?: string) => {
      const phrase = (explicitPassphrase ?? passphraseRef.current ?? rememberedAccountPassword()).trim()
      if (!phrase) {
        throw new Error('ابتدا رمز ورود حساب را وارد کنید تا بازگشایی بیومتریک فعال شود')
      }
      const activeBlob = blobRef.current
      if (activeBlob) {
        await unlockVault(phrase)
      }
      const bio = await authenticateWithBiometrics({ allowRegistration: true })
      if (!bio.ok) {
        throw new Error(bio.error || 'احراز هویت بیومتریک تأیید نشد')
      }
      const finalPhrase = passphraseRef.current || phrase
      await saveVaultBiometricPhrase(finalPhrase, { isTemporaryDeviceKey: false })
      vaultBiometricRef.current = true
      setVaultBiometricEnabled(true)
    },
    [unlockVault],
  )

  const disableVaultBiometric = useCallback(async () => {
    await clearVaultBiometric()
    vaultBiometricRef.current = false
    setVaultBiometricEnabled(false)
  }, [])

  const unlockVaultWithBiometric = useCallback(async () => {
    const activeBlob = blobRef.current ?? (await db.getKv<VaultBlob>('cardVault')) ?? null
    const configured = await hasVaultBiometric()
    if (!configured) {
      vaultBiometricRef.current = false
      setVaultBiometricEnabled(false)
      throw new Error('بازگشایی بیومتریک روی این دستگاه هنوز فعال نشده است')
    }
    const bio = await authenticateWithBiometrics({ allowRegistration: false })
    if (!bio.ok) {
      throw new Error(bio.error || 'احراز هویت بیومتریک لغو یا ناموفق شد')
    }
    let phrase = ''
    try {
      phrase = await unwrapVaultBiometricPhrase()
    } catch {
      await clearVaultBiometric()
      vaultBiometricRef.current = false
      setVaultBiometricEnabled(false)
      throw new Error('اطلاعات بیومتریک نیاز به ثبت مجدد دارد؛ لطفاً یک‌بار با رمز ورود باز کنید')
    }
    if (!activeBlob) {
      passphraseRef.current = phrase
      setPassphrase(phrase)
      cardsRef.current = []
      setCards([])
      return
    }
    try {
      const next = await openCards(phrase, activeBlob.salt, activeBlob.payload)
      cardsRef.current = next
      setCards(next)
      passphraseRef.current = phrase
      setPassphrase(phrase)
    } catch {
      await clearVaultBiometric()
      vaultBiometricRef.current = false
      setVaultBiometricEnabled(false)
      throw new Error('رمز تغییر کرده است؛ لطفاً یک‌بار با رمز ورود جدید باز کنید')
    }
  }, [])

  const saveCheque = useCallback(async (input: Omit<Cheque, 'id' | 'createdAt'> & { id?: string }): Promise<Cheque> => {
    const current = chequesRef.current
    const existing = input.id ? current.find((c) => c.id === input.id) : undefined
    const now = Date.now()
    const myId = getStableUserId()
    const cheque: Cheque = {
      ...existing,
      ...input,
      id: existing?.id ?? createId('chq'),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      ownerUserId: existing?.ownerUserId ?? input.ownerUserId ?? myId,
    }
    const next = existing ? current.map((c) => (c.id === cheque.id ? cheque : c)) : [cheque, ...current]
    chequesRef.current = next
    setCheques(next)
    await db.setKv('cheques', next)
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
    if (!isIncomingSharedAsset(cheque, myId)) {
      void syncSharedAssetState(
        'cheque',
        cheque.id,
        `چک ${cheque.party || cheque.bankName}`.trim(),
        serializeChequeShareDetails(cheque),
      )
    }
    return cheque
  }, [])

  const deleteCheque = useCallback(async (id: string) => {
    const current = chequesRef.current
    const next = current.filter((c) => c.id !== id)
    chequesRef.current = next
    setCheques(next)
    await db.setKv('cheques', next)
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
  }, [])

  const updateChequeStatus = useCallback(async (id: string, status: ChequeStatus, clearedDate?: string) => {
    const current = chequesRef.current
    const now = Date.now()
    const myId = getStableUserId()
    let updatedItem: Cheque | undefined
    const next = current.map((c) => {
      if (c.id !== id) return c
      const nextPrevStatus = c.status !== status ? c.status : c.prevStatus
      updatedItem = {
        ...c,
        status,
        prevStatus: nextPrevStatus,
        clearedAt: status === 'cleared' ? clearedDate ?? new Date(now).toISOString().slice(0, 10) : undefined,
        updatedAt: now,
      }
      return updatedItem
    })
    chequesRef.current = next
    setCheques(next)
    await db.setKv('cheques', next)
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
    if (updatedItem && !isIncomingSharedAsset(updatedItem, myId)) {
      void syncSharedAssetState(
        'cheque',
        updatedItem.id,
        `چک ${updatedItem.party || updatedItem.bankName}`.trim(),
        serializeChequeShareDetails(updatedItem),
      )
    }
  }, [])

  const createChequeBook = useCallback(
    async (input: {
      title: string
      bankName: string
      startSerial: string
      leafCount: number
      accountId?: string
      sayadSeries?: string
      note?: string
    }): Promise<{ book: ChequeBook; leaves: Cheque[] }> => {
      const now = Date.now()
      const myId = getStableUserId()
      const count = Math.max(1, Math.min(200, Math.floor(input.leafCount) || 10))
      const serials = generateSerialSequence(input.startSerial, count)
      const bookId = createId('chb')
      const book: ChequeBook = {
        id: bookId,
        title: input.title.trim() || `دسته چک ${input.bankName.trim()}`,
        bankName: input.bankName.trim(),
        startSerial: serials[0] ?? input.startSerial.trim(),
        leafCount: count,
        accountId: input.accountId || undefined,
        sayadSeries: input.sayadSeries?.trim() || undefined,
        note: input.note?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
      }
      const leaves: Cheque[] = serials.map((serial, idx) => ({
        id: createId('chq'),
        direction: 'payable',
        sayadId: '',
        bankName: book.bankName,
        amount: 0,
        dueDate: '',
        party: '',
        status: 'unissued',
        accountId: book.accountId,
        note: '',
        createdAt: now + idx,
        updatedAt: now,
        ownerUserId: myId,
        chequeBookId: bookId,
        serialNumber: serial,
        leafIndex: idx + 1,
      }))

      const nextBooks = [book, ...chequeBooksRef.current]
      const nextCheques = [...chequesRef.current, ...leaves]
      chequeBooksRef.current = nextBooks
      chequesRef.current = nextCheques
      setChequeBooks(nextBooks)
      setCheques(nextCheques)
      await Promise.all([db.setKv('chequeBooks', nextBooks), db.setKv('cheques', nextCheques)])
      const { notifyLocalChange } = await import('../lib/sync')
      notifyLocalChange()
      return { book, leaves }
    },
    [],
  )

  const resetChequeIssue = useCallback(async (id: string) => {
    const current = chequesRef.current
    const now = Date.now()
    const myId = getStableUserId()
    let updatedItem: Cheque | undefined
    const next = current.map((c) => {
      if (c.id !== id) return c
      const parentBook = c.chequeBookId ? chequeBooksRef.current.find((b) => b.id === c.chequeBookId) : undefined
      updatedItem = {
        ...c,
        direction: 'payable',
        amount: 0,
        party: '',
        dueDate: '',
        sayadId: '',
        note: '',
        status: 'unissued',
        prevStatus: undefined,
        clearedAt: undefined,
        transactionId: undefined,
        bankName: parentBook?.bankName ?? c.bankName,
        accountId: parentBook ? parentBook.accountId : c.accountId,
        updatedAt: now,
      }
      return updatedItem
    })
    chequesRef.current = next
    setCheques(next)
    await db.setKv('cheques', next)
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
    if (updatedItem && !isIncomingSharedAsset(updatedItem, myId)) {
      void syncSharedAssetState(
        'cheque',
        updatedItem.id,
        `چک ${updatedItem.bankName}`.trim(),
        serializeChequeShareDetails(updatedItem),
      )
    }
  }, [])

  const updateChequeBook = useCallback(
    async (
      id: string,
      patch: { title?: string; bankName?: string; accountId?: string; note?: string },
    ) => {
      const now = Date.now()
      let updatedBook: ChequeBook | undefined
      const nextBooks = chequeBooksRef.current.map((b) => {
        if (b.id !== id) return b
        const nextBank = patch.bankName !== undefined ? patch.bankName.trim() || b.bankName : b.bankName
        updatedBook = {
          ...b,
          title: patch.title !== undefined ? patch.title.trim() || `دسته چک ${nextBank}` : b.title,
          bankName: nextBank,
          accountId: patch.accountId !== undefined ? patch.accountId || undefined : b.accountId,
          note: patch.note !== undefined ? patch.note.trim() || undefined : b.note,
          updatedAt: now,
        }
        return updatedBook
      })
      if (!updatedBook) return
      const finalBook = updatedBook
      // Keep unissued leaves synced with book bank/account without overwriting already issued leaves
      const nextCheques = chequesRef.current.map((c) => {
        if (c.chequeBookId === id && c.status === 'unissued') {
          return {
            ...c,
            bankName: finalBook.bankName,
            accountId: finalBook.accountId,
            updatedAt: now,
          }
        }
        return c
      })
      chequeBooksRef.current = nextBooks
      chequesRef.current = nextCheques
      setChequeBooks(nextBooks)
      setCheques(nextCheques)
      await Promise.all([db.setKv('chequeBooks', nextBooks), db.setKv('cheques', nextCheques)])
      const { notifyLocalChange } = await import('../lib/sync')
      notifyLocalChange()
    },
    [],
  )

  const deleteChequeBook = useCallback(async (id: string, mode: 'keep-issued' | 'remove-all' = 'keep-issued') => {
    const nextBooks = chequeBooksRef.current.filter((b) => b.id !== id)
    const nextCheques =
      mode === 'remove-all'
        ? chequesRef.current.filter((c) => c.chequeBookId !== id)
        : chequesRef.current
            .filter((c) => !(c.chequeBookId === id && c.status === 'unissued'))
            .map((c) => (c.chequeBookId === id ? { ...c, chequeBookId: undefined } : c))
    chequeBooksRef.current = nextBooks
    chequesRef.current = nextCheques
    setChequeBooks(nextBooks)
    setCheques(nextCheques)
    await Promise.all([db.setKv('chequeBooks', nextBooks), db.setKv('cheques', nextCheques)])
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
  }, [])

  const upsertSharedCheque = useCallback(async (cheque: Cheque) => {
    const { withoutSync } = await import('../lib/sync')
    await withoutSync(async () => {
      const myId = getStableUserId()
      const normalized: Cheque = {
        ...cheque,
        isShared: true,
        recipientUserId: cheque.recipientUserId ?? myId,
      }
      const current = chequesRef.current
      const existing = current.find(
        (c) =>
          c.id === normalized.id ||
          (normalized.shareId && c.shareId === normalized.shareId) ||
          (normalized.sourceAssetId && c.sourceAssetId === normalized.sourceAssetId),
      )
      const merged: Cheque = existing
        ? {
            ...existing,
            ...normalized,
            id: existing.id,
            createdAt: existing.createdAt,
          }
        : normalized
      const next = existing
        ? current.map((c) => (c.id === existing.id ? merged : c))
        : [merged, ...current]
      chequesRef.current = next
      setCheques(next)
      await db.setKv('cheques', next)
    })
  }, [])

  const removeSharedCheque = useCallback(async (shareIdOrId: string) => {
    const { withoutSync } = await import('../lib/sync')
    await withoutSync(async () => {
      const current = chequesRef.current
      const next = current.filter(
        (c) => c.id !== shareIdOrId && c.shareId !== shareIdOrId && c.sourceAssetId !== shareIdOrId,
      )
      if (next.length === current.length) return
      chequesRef.current = next
      setCheques(next)
      await db.setKv('cheques', next)
    })
  }, [])

  const saveDebt = useCallback(async (input: Omit<DebtLoan, 'id' | 'createdAt'> & { id?: string }): Promise<DebtLoan> => {
    const current = debtsRef.current
    const existing = input.id ? current.find((d) => d.id === input.id) : undefined
    const now = Date.now()
    const myId = getStableUserId()
    const debt: DebtLoan = {
      ...existing,
      ...input,
      id: existing?.id ?? createId('debt'),
      createdAt: existing?.createdAt ?? now,
      status: input.status ?? existing?.status ?? 'active',
      updatedAt: now,
      ownerUserId: existing?.ownerUserId ?? input.ownerUserId ?? myId,
    }
    const next = existing ? current.map((d) => (d.id === debt.id ? debt : d)) : [debt, ...current]
    debtsRef.current = next
    setDebts(next)
    await db.setKv('debts', next)
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
    if (!isIncomingSharedAsset(debt, myId)) {
      void syncSharedAssetState(
        'debt',
        debt.id,
        `${debt.direction === 'borrowed' ? 'بدهی به' : 'طلب از'} ${debt.party}`.trim(),
        serializeDebtShareDetails(debt),
      )
    }
    return debt
  }, [])

  const createDebtAccountTx = useCallback(async (
    debt: Pick<DebtLoan, 'direction' | 'party'>,
    amount: number,
    note: string,
    accountId: string | undefined,
    date: string,
  ): Promise<string | undefined> => {
    if (!accountId || amount <= 0) return undefined
    const account = activeAccountsRef.current.find((a) => a.id === accountId)
    if (!account) return undefined
    const isExpense = debt.direction === 'borrowed'
    const tx = await addQuickEntry({
      kind: isExpense ? 'expense' : 'income',
      amount,
      accountId: account.id,
      categoryId: isExpense ? 'other-exp' : 'other-inc',
      note,
      date,
      source: 'manual',
    })
    return tx.id
  }, [addQuickEntry])

  const reverseDebtAccountTxs = useCallback(async (txIds: Array<string | undefined>) => {
    const existingIds = new Set(transactionsRef.current.map((t) => t.id))
    const unique = Array.from(new Set(txIds.filter((id): id is string => typeof id === 'string' && existingIds.has(id))))
    for (const txId of unique) {
      try {
        await deleteTransaction(txId)
      } catch {
        // Ignore if transaction was already removed concurrently
      }
    }
  }, [deleteTransaction])

  const deleteDebt = useCallback(async (id: string) => {
    const current = debtsRef.current
    const target = current.find((d) => d.id === id)
    const txIdsToReverse: Array<string | undefined> = target
      ? [
          target.settlementTransactionId,
          ...(target.installments ?? []).map((it) => it.transactionId),
        ]
      : []
    const next = current.filter((d) => d.id !== id)
    debtsRef.current = next
    setDebts(next)
    await db.setKv('debts', next)
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
    if (txIdsToReverse.length > 0 && target && !isIncomingSharedAsset(target, getStableUserId())) {
      await reverseDebtAccountTxs(txIdsToReverse)
    }
  }, [reverseDebtAccountTxs])

  const settleDebt = useCallback(async (id: string, accountId?: string) => {
    const current = debtsRef.current
    const target = current.find((d) => d.id === id)
    if (!target) return
    const now = Date.now()
    const today = todayIso()
    const myId = getStableUserId()
    const isIncoming = isIncomingSharedAsset(target, myId)
    const targetAccountId = accountId || target.accountId
    const targetAccount = !isIncoming && targetAccountId
      ? activeAccountsRef.current.find((a) => a.id === targetAccountId)
      : undefined

    let updatedItem: DebtLoan | undefined

    if (target.installments?.length) {
      const pendingItems = target.installments.filter((it) => it.status !== 'paid')
      const remaining = pendingItems.reduce((sum, it) => sum + Math.max(0, Number(it.amount) || 0), 0)
      if (targetAccount && target.direction === 'borrowed' && remaining > targetAccount.balance) {
        throw new Error(`موجودی حساب «${targetAccount.name}» برای تسویه این بدهی کافی نیست`)
      }
      const nextInstallments = [...target.installments]
      for (let idx = 0; idx < nextInstallments.length; idx++) {
        const it = nextInstallments[idx]!
        if (it.status === 'paid') continue
        let txId = it.transactionId
        if (targetAccount && !txId && it.amount > 0) {
          const note = `${target.direction === 'borrowed' ? 'پرداخت قسط' : 'دریافت قسط'} ${toFaDigits(it.index)} از ${toFaDigits(target.installments.length)} — ${target.party}`.trim()
          txId = await createDebtAccountTx(target, it.amount, note, targetAccount.id, today)
        }
        nextInstallments[idx] = {
          ...it,
          status: 'paid' as const,
          paidAt: it.paidAt ?? today,
          transactionId: txId,
        }
      }
      updatedItem = {
        ...target,
        status: 'settled' as const,
        settledAt: today,
        repaidAmount: target.amount,
        installments: nextInstallments,
        accountId: targetAccountId,
        updatedAt: now,
      }
    } else {
      const alreadySettledTx = Boolean(target.status === 'settled' && target.settlementTransactionId)
      const remaining = Math.max(0, target.amount - (target.repaidAmount ?? 0))
      let settlementTxId = target.settlementTransactionId
      if (targetAccount && !alreadySettledTx && remaining > 0) {
        if (target.direction === 'borrowed' && remaining > targetAccount.balance) {
          throw new Error(`موجودی حساب «${targetAccount.name}» برای پرداخت این بدهی کافی نیست`)
        }
        const note = `${target.direction === 'borrowed' ? 'تسویه بدهی به' : 'دریافت طلب از'} ${target.party}`.trim()
        settlementTxId = await createDebtAccountTx(target, remaining, note, targetAccount.id, today)
      }
      updatedItem = {
        ...target,
        status: 'settled' as const,
        settledAt: today,
        repaidAmount: target.amount,
        settlementTransactionId: settlementTxId,
        accountId: targetAccountId,
        updatedAt: now,
      }
    }

    const next = current.map((d) => (d.id === id ? updatedItem! : d))
    debtsRef.current = next
    setDebts(next)
    await db.setKv('debts', next)
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
    if (updatedItem && !isIncoming) {
      void syncSharedAssetState(
        'debt',
        updatedItem.id,
        `${updatedItem.direction === 'borrowed' ? 'بدهی به' : 'طلب از'} ${updatedItem.party}`.trim(),
        serializeDebtShareDetails(updatedItem),
      )
    }
  }, [createDebtAccountTx])

  const unsettleDebt = useCallback(async (id: string) => {
    const current = debtsRef.current
    const target = current.find((d) => d.id === id)
    if (!target) return
    const now = Date.now()
    const myId = getStableUserId()
    const isIncoming = isIncomingSharedAsset(target, myId)
    const txIdsToReverse: Array<string | undefined> = [
      target.settlementTransactionId,
      ...(target.installments ?? []).map((it) => it.transactionId),
    ]
    const nextInstallments = target.installments?.length
      ? target.installments.map((it) => ({
          ...it,
          status: 'pending' as const,
          paidAt: undefined,
          transactionId: undefined,
        }))
      : undefined
    const updatedItem: DebtLoan = {
      ...target,
      status: 'active' as const,
      settledAt: undefined,
      settlementTransactionId: undefined,
      repaidAmount: nextInstallments ? 0 : undefined,
      installments: nextInstallments,
      updatedAt: now,
    }
    const next = current.map((d) => (d.id === id ? updatedItem : d))
    debtsRef.current = next
    setDebts(next)
    await db.setKv('debts', next)
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
    if (!isIncoming) {
      await reverseDebtAccountTxs(txIdsToReverse)
      void syncSharedAssetState(
        'debt',
        updatedItem.id,
        `${updatedItem.direction === 'borrowed' ? 'بدهی به' : 'طلب از'} ${updatedItem.party}`.trim(),
        serializeDebtShareDetails(updatedItem),
      )
    }
  }, [reverseDebtAccountTxs])

  const toggleDebtInstallment = useCallback(async (
    debtId: string,
    installmentId: string,
    paid: boolean,
    accountIdOverride?: string,
  ): Promise<DebtLoan | undefined> => {
    const current = debtsRef.current
    const target = current.find((d) => d.id === debtId)
    if (!target || !target.installments?.length) return undefined
    const item = target.installments.find((it) => it.id === installmentId)
    if (!item) return undefined

    const now = Date.now()
    const today = todayIso()
    const myId = getStableUserId()
    const isIncoming = isIncomingSharedAsset(target, myId)
    const resolvedAccountId = accountIdOverride !== undefined ? (accountIdOverride || undefined) : target.accountId
    const targetAccount = !isIncoming && resolvedAccountId
      ? activeAccountsRef.current.find((a) => a.id === resolvedAccountId)
      : undefined

    let nextTxId: string | undefined = item.transactionId
    let txIdToReverse: string | undefined

    if (paid && !item.transactionId && targetAccount && item.amount > 0) {
      if (target.direction === 'borrowed' && item.amount > targetAccount.balance) {
        throw new Error(`موجودی حساب «${targetAccount.name}» برای پرداخت این قسط کافی نیست`)
      }
      const note = `${target.direction === 'borrowed' ? 'پرداخت قسط' : 'دریافت قسط'} ${toFaDigits(item.index)} از ${toFaDigits(target.installments.length)} — ${target.party}`.trim()
      nextTxId = await createDebtAccountTx(target, item.amount, note, targetAccount.id, today)
    } else if (!paid) {
      txIdToReverse = item.transactionId
      nextTxId = undefined
    }

    const nextInstallments = target.installments.map((it) =>
      it.id === installmentId
        ? {
            ...it,
            status: paid ? ('paid' as const) : ('pending' as const),
            paidAt: paid ? today : undefined,
            transactionId: paid ? nextTxId : undefined,
          }
        : it,
    )
    const allPaid = nextInstallments.every((it) => it.status === 'paid')
    const updatedItem: DebtLoan = {
      ...target,
      accountId: resolvedAccountId,
      installments: nextInstallments,
      status: allPaid ? 'settled' : 'active',
      settledAt: allPaid ? target.settledAt ?? today : undefined,
      updatedAt: now,
    }
    updatedItem.repaidAmount = debtRepaidTotal(updatedItem)

    const next = current.map((d) => (d.id === debtId ? updatedItem : d))
    debtsRef.current = next
    setDebts(next)
    await db.setKv('debts', next)
    const { notifyLocalChange } = await import('../lib/sync')
    notifyLocalChange()
    if (!isIncoming) {
      if (txIdToReverse) {
        await reverseDebtAccountTxs([txIdToReverse])
      }
      void syncSharedAssetState(
        'debt',
        updatedItem.id,
        `${updatedItem.direction === 'borrowed' ? 'بدهی به' : 'طلب از'} ${updatedItem.party}`.trim(),
        serializeDebtShareDetails(updatedItem),
      )
    }
    return updatedItem
  }, [createDebtAccountTx, reverseDebtAccountTxs])

  const upsertSharedDebt = useCallback(async (debt: DebtLoan) => {
    const { withoutSync } = await import('../lib/sync')
    await withoutSync(async () => {
      const myId = getStableUserId()
      const normalized: DebtLoan = {
        ...debt,
        isShared: true,
        recipientUserId: debt.recipientUserId ?? myId,
      }
      const current = debtsRef.current
      const existing = current.find(
        (d) =>
          d.id === normalized.id ||
          (normalized.shareId && d.shareId === normalized.shareId) ||
          (normalized.sourceAssetId && d.sourceAssetId === normalized.sourceAssetId),
      )
      const merged: DebtLoan = existing
        ? {
            ...existing,
            ...normalized,
            id: existing.id,
            createdAt: existing.createdAt,
          }
        : normalized
      const next = existing
        ? current.map((d) => (d.id === existing.id ? merged : d))
        : [merged, ...current]
      debtsRef.current = next
      setDebts(next)
      await db.setKv('debts', next)
    })
  }, [])

  const removeSharedDebt = useCallback(async (shareIdOrId: string) => {
    const { withoutSync } = await import('../lib/sync')
    await withoutSync(async () => {
      const current = debtsRef.current
      const next = current.filter(
        (d) => d.id !== shareIdOrId && d.shareId !== shareIdOrId && d.sourceAssetId !== shareIdOrId,
      )
      if (next.length === current.length) return
      debtsRef.current = next
      setDebts(next)
      await db.setKv('debts', next)
    })
  }, [])

  const value = useMemo<ExtrasValue>(
    () => ({
      unlocked: passphrase != null,
      vaultConfigured: blob != null,
      vaultBiometricEnabled,
      hasRecoverableBackup: recoverableBackupBlob != null,
      activePlanId,
      setActivePlanId,
      userProfile,
      cards: allCards,
      budgets,
      goals,
      investments,
      dongEvents,
      cheques,
      chequeBooks,
      debts,
      reminders,
      currencyUnit,
      unitLabel,
      setCurrencyUnit,
      formatMoney,
      formatCompactMoney,
      unlockVault,
      unlockVaultWithBiometric,
      syncVaultWithAccountPassword,
      enableVaultBiometric,
      disableVaultBiometric,
      lockVault: () => {
        passphraseRef.current = null
        setPassphrase(null)
        setCards([])
      },
      setVaultPassword: async (phrase, accountPassword) => {
        if (blob) throw new Error('رمز گاوصندوق قبلاً تعیین شده است')
        const trimmed = phrase.trim()
        if (trimmed.length < 4) throw new Error('رمز گاوصندوق حداقل ۴ حرف است')
        const wraps = await wrapsFor(trimmed, accountPassword)
        await persistCards([], trimmed, wraps)
        if (vaultBiometricRef.current) {
          await saveVaultBiometricPhrase(trimmed)
        }
        return wraps.code
      },
      changeVaultPassword: async (current, next, accountPassword) => {
        if (!blob) throw new Error('اول رمز گاوصندوق را تعیین کنید')
        const trimmed = next.trim()
        if (trimmed.length < 4) throw new Error('رمز تازه حداقل ۴ حرف است')
        const opened = await openCards(current, blob.salt, blob.payload)
        const wraps = await wrapsFor(trimmed, accountPassword)
        await persistCards(opened, trimmed, wraps)
        if (vaultBiometricRef.current) {
          await saveVaultBiometricPhrase(trimmed)
        }
        return wraps.code
      },
      recoverVaultPassword: async (secret, mode, next) => {
        const activeBlob = blobRef.current ?? (await db.getKv<VaultBlob>('cardVault')) ?? null
        if (!activeBlob) throw new Error('کارت رمزنگاری‌شده‌ای برای بازیابی وجود ندارد')
        const trimmed = next.trim()
        if (trimmed.length < 4) throw new Error('رمز تازه حداقل ۴ حرف است')
        const wrapped = mode === 'account' ? activeBlob.accountWrap : activeBlob.recoveryWrap
        if (!wrapped) throw new Error(mode === 'account' ? 'بازیابی با رمز حساب برای این کارت‌ها ثبت نشده است' : 'کد بازیابی برای این کارت‌ها ثبت نشده است')
        let phrase = ''
        try {
          phrase = await unwrapText(wrapped, secret.trim())
        } catch {
          throw new Error(mode === 'account' ? 'رمز حساب نادرست است' : 'کد بازیابی نادرست است')
        }
        const opened = await openCards(phrase, activeBlob.salt, activeBlob.payload)
        const accountPassword = mode === 'account' ? secret.trim() : rememberedAccountPassword()
        if (!accountPassword) {
          const code = generateRecoveryCode()
          await persistCards(opened, trimmed, { recoveryWrap: await wrapText(trimmed, code) })
          return code
        }
        const wraps = await wrapsFor(trimmed, accountPassword)
        await persistCards(opened, trimmed, wraps)
        return wraps.code
      },
      resetVault: async (phrase, accountPassword) => {
        const trimmed = phrase.trim()
        if (trimmed.length < 4) throw new Error('رمز تازه حداقل ۴ حرف است')
        const wraps = await wrapsFor(trimmed, accountPassword)
        const packed = await sealCards(trimmed, [])
        const stored: VaultBlob = { salt: packed.salt, payload: packed.payload, accountWrap: wraps.accountWrap, recoveryWrap: wraps.recoveryWrap }
        await db.setKv('cardVault', stored)
        blobRef.current = stored
        setBlob(stored)
        cardsRef.current = []
        setCards([])
        passphraseRef.current = trimmed
        setPassphrase(trimmed)
        await saveVaultBiometricPhrase(trimmed, { isTemporaryDeviceKey: false })
        vaultBiometricRef.current = true
        setVaultBiometricEnabled(true)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
        return wraps.code
      },
      clearLocal: async () => {
        blobRef.current = null
        setBlob(null)
        passphraseRef.current = null
        setPassphrase(null)
        vaultBiometricRef.current = false
        setVaultBiometricEnabled(false)
        cardsRef.current = []
        setCards([])
        setSharedCards([])
        setBudgets([])
        setGoals([])
        setInvestments([])
        setDongEvents([])
        setCheques([])
        setDebts([])
        setReminderState(emptyReminder)
        await clearVaultBiometric()
        await db.setKv('sharedCards', [])
        await db.setKv('budgets', [])
        await db.setKv('goals', [])
        await db.setKv('investments', [])
        await db.setKv('dongEvents', [])
        await db.setKv('cheques', [])
        await db.setKv('chequeBooks', [])
        await db.setKv('debts', [])
        await db.setKv('reminders', emptyReminder)
        await db.setKv('cardVault', null)
      },
      saveCard: async (input, phrase) => {
        const error = validateCard(input)
        if (error) throw new Error(error)
        let active = passphraseRef.current ?? phrase
        if (!active) {
          const synced = await syncVaultWithAccountPassword()
          if (synced.unlocked && passphraseRef.current) {
            active = passphraseRef.current
          }
        }
        const activeBlob = blobRef.current ?? (await db.getKv<VaultBlob>('cardVault')) ?? null
        if (activeBlob && !blobRef.current) {
          blobRef.current = activeBlob
          setBlob(activeBlob)
        }
        // CRITICAL: Never overwrite an existing encrypted cardVault if it could not be decrypted yet!
        if (!active && activeBlob) {
          throw new Error('کارت‌های ثبت‌شده قبلی شما هنوز بازیابی نشده‌اند. برای جلوگیری از حذف کارت‌های قبلی، ابتدا با یک‌بار وارد کردن رمز قبلی در صفحه کارت‌ها، کارت‌هایتان را بازیابی کنید.')
        }
        if (!active) {
          active = rememberedAccountPassword().trim() || (await ensureTemporaryVaultDeviceKey())
          passphraseRef.current = active
          setPassphrase(active)
        }
        let current = cardsRef.current
        if (activeBlob && !passphraseRef.current) {
          current = await openCards(active, activeBlob.salt, activeBlob.payload)
        }
        const existing = input.id ? current.find((card) => card.id === input.id) : undefined
        const card: BankCard = {
          ...input,
          id: existing?.id ?? createId('card'),
          createdAt: existing?.createdAt ?? Date.now(),
          pan: digitsOnly(input.pan),
          accountId: existing?.accountId,
          isShared: false,
          shareId: undefined,
          ownerUserId: existing?.ownerUserId ?? getStableUserId(),
        }
        const next = existing ? current.map((row) => (row.id === card.id ? card : row)) : [...current, card]
        const wraps =
          !activeBlob || !activeBlob.accountWrap
            ? {
                accountWrap: await wrapText(active, rememberedAccountPassword().trim() || active),
                recoveryWrap: await wrapText(active, generateRecoveryCode()),
              }
            : undefined
        await persistCards(next, active, wraps)
        return card
      },
      saveSharedCard: async (card: BankCard) => {
        const normalized: BankCard = {
          ...card,
          isShared: true,
          recipientUserId: card.recipientUserId ?? getStableUserId(),
        }
        const current = (await db.getKv<BankCard[]>('sharedCards')) || []
        const filtered = current.filter(
          (c) =>
            c.id !== normalized.id &&
            c.shareId !== normalized.shareId &&
            !(normalized.sourceAssetId && c.sourceAssetId === normalized.sourceAssetId),
        )
        const next = [normalized, ...filtered]
        setSharedCards(next)
        await db.setKv('sharedCards', next)
        window.dispatchEvent(new CustomEvent('hy-share-assets-updated'))
      },
      deleteSharedCard: async (idOrShareId: string) => {
        const current = (await db.getKv<BankCard[]>('sharedCards')) || []
        const next = current.filter((c) => c.id !== idOrShareId && c.shareId !== idOrShareId)
        setSharedCards(next)
        await db.setKv('sharedCards', next)
        window.dispatchEvent(new CustomEvent('hy-share-assets-updated'))
      },
      linkCard: async (id, accountId) => {
        let active = passphraseRef.current
        if (!active) {
          await syncVaultWithAccountPassword()
          active = passphraseRef.current
        }
        if (!active || !blobRef.current) return
        const cleanAccountId = accountId && accountId.trim() ? accountId.trim() : undefined
        const next = cardsRef.current.map((card) =>
          card.id === id ? { ...card, accountId: cleanAccountId } : card,
        )
        await persistCards(next, active)
      },
      deleteCard: async (id, phrase) => {
        const sharedMatch = (await db.getKv<BankCard[]>('sharedCards'))?.find((c) => c.id === id || c.shareId === id)
        if (sharedMatch) {
          const currentShared = (await db.getKv<BankCard[]>('sharedCards')) || []
          const nextShared = currentShared.filter((c) => c.id !== id && c.shareId !== id)
          setSharedCards(nextShared)
          await db.setKv('sharedCards', nextShared)
          const { removeSharedUser, getStableUserId } = await import('../lib/userShare')
          void removeSharedUser('card', sharedMatch.sourceAssetId || sharedMatch.id, getStableUserId(), sharedMatch.shareId).catch(() => {})
          window.dispatchEvent(new CustomEvent('hy-share-assets-updated'))
          return
        }
        let active = passphraseRef.current ?? phrase
        if (!active) {
          const synced = await syncVaultWithAccountPassword()
          if (synced.unlocked && passphraseRef.current) {
            active = passphraseRef.current
          }
        }
        if (!active) throw new Error('حذف کارت ممکن نشد')
        const activeBlob = blobRef.current
        const current = !passphraseRef.current && activeBlob ? await openCards(active, activeBlob.salt, activeBlob.payload) : cardsRef.current
        await persistCards(current.filter((card) => card.id !== id), active)
        const { revokeAllAssetShares } = await import('../lib/userShare')
        void revokeAllAssetShares('card', id).catch(() => {})
      },
      saveBudget: async (budget) => {
        const now = Date.now()
        const row: Budget = { ...budget, updatedAt: now }
        const next = budgets.some((item) => item.id === row.id)
          ? budgets.map((item) => (item.id === row.id ? row : item))
          : [...budgets, row]
        setBudgets(next)
        await db.setKv('budgets', next)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
      },
      deleteBudget: async (id) => {
        const next = budgets.filter((row) => row.id !== id)
        setBudgets(next)
        await db.setKv('budgets', next)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
      },
      saveGoal: async (goal) => {
        const now = Date.now()
        const row: SavingsGoal = { ...goal, id: goal.id ?? createId('goal'), updatedAt: now }
        const next = goals.some((item) => item.id === row.id)
          ? goals.map((item) => (item.id === row.id ? row : item))
          : [...goals, row]
        setGoals(next)
        await db.setKv('goals', next)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
      },
      deleteGoal: async (id) => {
        const next = goals.filter((item) => item.id !== id)
        setGoals(next)
        await db.setKv('goals', next)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
      },
      saveInvestment: async (asset) => {
        const existing = asset.id ? investmentsRef.current.find((item) => item.id === asset.id) : undefined
        const now = Date.now()
        const id = existing?.id ?? asset.id ?? createId('inv')
        const draft: InvestmentAsset = {
          ...existing,
          ...asset,
          id,
          transactions: asset.transactions ?? existing?.transactions,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        }
        const row =
          draft.transactions && draft.transactions.length > 0
            ? recomputeAsset(draft)
            : migrateInvestmentAsset(draft).asset
        const next = investmentsRef.current.some((item) => item.id === row.id)
          ? investmentsRef.current.map((item) => (item.id === row.id ? row : item))
          : [...investmentsRef.current, row]
        investmentsRef.current = next
        setInvestments(next)
        await db.setKv('investments', next)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
        return row
      },
      saveInvestmentTransaction: async (assetId, tx) => {
        const existing = investmentsRef.current.find((item) => item.id === assetId)
        if (!existing) throw new Error('دارایی سرمایه‌گذاری پیدا نشد')
        const row = upsertTransaction(existing, tx)
        const next = investmentsRef.current.map((item) => (item.id === row.id ? row : item))
        investmentsRef.current = next
        setInvestments(next)
        await db.setKv('investments', next)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
        return row
      },
      deleteInvestmentTransaction: async (assetId, txId) => {
        const existing = investmentsRef.current.find((item) => item.id === assetId)
        if (!existing) throw new Error('دارایی سرمایه‌گذاری پیدا نشد')
        const row = removeTransaction(existing, txId)
        const next = investmentsRef.current.map((item) => (item.id === row.id ? row : item))
        investmentsRef.current = next
        setInvestments(next)
        await db.setKv('investments', next)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
        return row
      },
      deleteInvestment: async (id) => {
        const next = investmentsRef.current.filter((item) => item.id !== id)
        investmentsRef.current = next
        setInvestments(next)
        await db.setKv('investments', next)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
      },
      saveDongEvent: async (event) => {
        const existing = event.id ? dongEventsRef.current.find((item) => item.id === event.id) : undefined
        const now = Date.now()
        const shared = isSharedDong(existing) || isSharedDong(event)
        const expenses = shared ? stampDongExpenses(existing?.expenses, event.expenses ?? [], now) : (event.expenses ?? [])
        let row: DongEvent
        if (existing && isDongGuest(existing)) {
          row = {
            ...existing,
            expenses,
            deletedExpenseIds: collectDeletedExpenseIds(existing, expenses),
            note: event.note ?? existing.note,
            settled: event.settled !== undefined ? event.settled : existing.settled,
            settledUpdatedAt: event.settledUpdatedAt ?? existing.settledUpdatedAt,
            settledTransfers: event.settledTransfers !== undefined ? event.settledTransfers : existing.settledTransfers,
            settledTransferTimestamps:
              event.settledTransferTimestamps !== undefined
                ? event.settledTransferTimestamps
                : existing.settledTransferTimestamps,
            pendingApprovals: event.pendingApprovals !== undefined ? event.pendingApprovals : existing.pendingApprovals,
            handledApprovalIds:
              event.handledApprovalIds !== undefined ? event.handledApprovalIds : existing.handledApprovalIds,
            approvalsUpdatedAt: event.approvalsUpdatedAt ?? existing.approvalsUpdatedAt,
            updatedAt: now,
          }
        } else if (!shared) {
          row = {
            ...event,
            id: existing?.id ?? createId('dong'),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          }
        } else {
          const structureChanged = !existing || structureSig(existing) !== structureSig(event)
          row = {
            ...event,
            expenses,
            deletedExpenseIds: collectDeletedExpenseIds({ ...(existing ?? event), remoteId: event.remoteId ?? existing?.remoteId, shareRole: event.shareRole ?? existing?.shareRole, memberLinks: event.memberLinks ?? existing?.memberLinks } as DongEvent, expenses),
            id: existing?.id ?? createId('dong'),
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
            remoteId: event.remoteId ?? existing?.remoteId,
            shareRole: event.shareRole ?? existing?.shareRole,
            memberLinks: event.memberLinks !== undefined ? event.memberLinks : existing?.memberLinks,
            linksUpdatedAt: event.linksUpdatedAt ?? existing?.linksUpdatedAt,
            structureUpdatedAt: structureChanged ? now : existing?.structureUpdatedAt ?? existing?.updatedAt ?? now,
            settledUpdatedAt: event.settledUpdatedAt ?? existing?.settledUpdatedAt,
            settledTransferTimestamps: event.settledTransferTimestamps ?? existing?.settledTransferTimestamps,
            handledApprovalIds: event.handledApprovalIds ?? existing?.handledApprovalIds,
            approvalsUpdatedAt: event.approvalsUpdatedAt ?? existing?.approvalsUpdatedAt,
          }
        }
        const next = dongEventsRef.current.some((item) => item.id === row.id)
          ? dongEventsRef.current.map((item) => (item.id === row.id ? row : item))
          : [...dongEventsRef.current, row]
        dongEventsRef.current = next
        setDongEvents(next)
        await db.setKv('dongEvents', next)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
        return row
      },
      deleteDongEvent: async (id) => {
        const existing = dongEventsRef.current.find((item) => item.id === id)
        if (existing && isDongGuest(existing)) {
          throw new Error('حذف این سفر فقط برای صاحب آن ممکن است')
        }
        const next = dongEventsRef.current.filter((item) => item.id !== id)
        dongEventsRef.current = next
        setDongEvents(next)
        await db.setKv('dongEvents', next)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
        if (existing?.remoteId) {
          void import('../lib/profileApi').then(({ deleteRemoteDong }) => deleteRemoteDong(existing.remoteId as string)).catch(() => {
            // The local copy is already gone. The next share refresh can retry.
          })
        }
      },
      absorbSharedDong: async (incoming, options) => {
        const pruneMembers = options?.pruneMembers !== false
        const { withoutSync } = await import('../lib/sync')
        await withoutSync(async () => {
          const local = dongEventsRef.current
          const memberRemoteIds = new Set(
            incoming.filter((item) => item.shareRole === 'member' && item.remoteId).map((item) => item.remoteId),
          )
          let next = pruneMembers
            ? local.filter((item) => item.shareRole !== 'member' || (item.remoteId && memberRemoteIds.has(item.remoteId)))
            : local.slice()
          let changed = next.length !== local.length
          for (const remote of incoming) {
            const idx = next.findIndex(
              (item) =>
                (remote.remoteId && item.remoteId === remote.remoteId) ||
                (remote.shareRole !== 'member' && item.id === remote.id),
            )
            if (idx < 0) {
              if (remote.shareRole === 'member') {
                next = [...next, remote]
                changed = true
              }
              continue
            }
            const merged = mergeSharedDong(next[idx], remote)
            if (JSON.stringify(merged) !== JSON.stringify(next[idx])) {
              next = next.map((item, index) => (index === idx ? merged : item))
              changed = true
            }
          }
          if (!changed) return
          dongEventsRef.current = next
          setDongEvents(next)
          await db.setKv('dongEvents', next)
        })
      },
      saveCheque,
      deleteCheque,
      resetChequeIssue,
      updateChequeStatus,
      createChequeBook,
      updateChequeBook,
      deleteChequeBook,
      upsertSharedCheque,
      removeSharedCheque,
      saveDebt,
      deleteDebt,
      settleDebt,
      unsettleDebt,
      toggleDebtInstallment,
      upsertSharedDebt,
      removeSharedDebt,
      setReminders: async (next) => {
        setReminderState(next)
        await db.setKv('reminders', next)
        const { notifyLocalChange } = await import('../lib/sync')
        notifyLocalChange()
      },
      exportLocal: async () => {
        const [
          storedCheques,
          storedChequeBooks,
          storedDebts,
          storedBudgets,
          storedGoals,
          storedReminders,
          storedUnit,
          storedVault,
          storedInvestments,
          storedDong,
          storedProfile,
          storedPlan,
          storedFilters,
        ] = await Promise.all([
          db.getKv<Cheque[]>('cheques'),
          db.getKv<ChequeBook[]>('chequeBooks'),
          db.getKv<DebtLoan[]>('debts'),
          db.getKv<Budget[]>('budgets'),
          db.getKv<SavingsGoal[]>('goals'),
          db.getKv<ReminderSettings>('reminders'),
          db.getKv<CurrencyUnit>('currencyUnit'),
          db.getKv<VaultBlob>('cardVault'),
          db.getKv<InvestmentAsset[]>('investments'),
          db.getKv<DongEvent[]>('dongEvents'),
          db.getKv<UserProfile>('userProfile'),
          db.getKv<'free' | 'bronze' | 'vip'>('activePlanId'),
          db.getKv<Record<string, unknown>>('savedFilters'),
        ])
        const { readAllLocalSavedFilters } = await import('../lib/savedFilters')
        const localFilters = readAllLocalSavedFilters()
        return {
          budgets: storedBudgets ?? budgetsRef.current,
          goals: storedGoals ?? goalsRef.current,
          investments: storedInvestments ?? investmentsRef.current,
          dongEvents: storedDong ?? dongEventsRef.current,
          cheques: storedCheques ?? chequesRef.current,
          chequeBooks: storedChequeBooks ?? chequeBooksRef.current,
          debts: storedDebts ?? debtsRef.current,
          reminders: storedReminders ?? remindersRef.current,
          currencyUnit: storedUnit ?? currencyUnitRef.current,
          cardVault: storedVault ?? blobRef.current,
          userProfile: storedProfile ?? userProfile,
          activePlanId: storedPlan ?? activePlanId,
          savedFilters: storedFilters ?? localFilters,
        }
      },
      importLocal: async (data) => {
        if (Array.isArray(data.budgets)) {
          budgetsRef.current = data.budgets as Budget[]
          setBudgets(data.budgets as Budget[])
          await db.setKv('budgets', data.budgets)
        }
        if (Array.isArray(data.goals)) {
          goalsRef.current = data.goals as SavingsGoal[]
          setGoals(data.goals as SavingsGoal[])
          await db.setKv('goals', data.goals)
        }
        if (Array.isArray(data.investments)) {
          const prepared = prepareInvestments(data.investments as InvestmentAsset[])
          investmentsRef.current = prepared.assets
          setInvestments(prepared.assets)
          await db.setKv('investments', prepared.assets)
        }
        if (Array.isArray(data.dongEvents)) {
          dongEventsRef.current = data.dongEvents as DongEvent[]
          setDongEvents(data.dongEvents as DongEvent[])
          await db.setKv('dongEvents', data.dongEvents)
        }
        if (Array.isArray(data.cheques)) {
          chequesRef.current = data.cheques as Cheque[]
          setCheques(data.cheques as Cheque[])
          await db.setKv('cheques', data.cheques)
        }
        if (Array.isArray(data.chequeBooks)) {
          chequeBooksRef.current = data.chequeBooks as ChequeBook[]
          setChequeBooks(data.chequeBooks as ChequeBook[])
          await db.setKv('chequeBooks', data.chequeBooks)
        }
        if (Array.isArray(data.debts)) {
          debtsRef.current = data.debts as DebtLoan[]
          setDebts(data.debts as DebtLoan[])
          await db.setKv('debts', data.debts)
        }
        if (data.currencyUnit === 'IRT' || data.currencyUnit === 'IRR') {
          currencyUnitRef.current = data.currencyUnit
          setCurrencyUnitState(data.currencyUnit)
          await db.setKv('currencyUnit', data.currencyUnit)
        }
        if (data.reminders && typeof data.reminders === 'object') {
          remindersRef.current = data.reminders as ReminderSettings
          setReminderState(data.reminders as ReminderSettings)
          await db.setKv('reminders', data.reminders)
        }
        if (data.userProfile && typeof data.userProfile === 'object') {
          setUserProfile(data.userProfile as UserProfile)
          await db.setKv('userProfile', data.userProfile)
          window.dispatchEvent(new Event('hy-profile-updated'))
        }
        if (data.activePlanId === 'free' || data.activePlanId === 'bronze' || data.activePlanId === 'vip') {
          setActivePlanIdState(data.activePlanId)
          await db.setKv('activePlanId', data.activePlanId)
        }
        if (data.savedFilters && typeof data.savedFilters === 'object' && !Array.isArray(data.savedFilters)) {
          await db.setKv('savedFilters', data.savedFilters)
          const { applyRemoteSavedFilters } = await import('../lib/savedFilters')
          applyRemoteSavedFilters(data.savedFilters)
        }
        if (data.cardVault && typeof data.cardVault === 'object') {
          const nextBlob = data.cardVault as VaultBlob
          const prevBlob = blobRef.current
          // Guard: never let an incoming empty cloud cardVault wipe a non-empty local cardVault!
          if (isNonEmptyVaultBlob(prevBlob) && !isNonEmptyVaultBlob(nextBlob)) {
            try {
              await db.setKv('cardVaultPrevBackup', prevBlob)
            } catch {
              /* non-fatal */
            }
            return
          }
          const unchangedAndUnlocked =
            Boolean(passphraseRef.current) &&
            prevBlob?.salt === nextBlob.salt &&
            prevBlob?.payload === nextBlob.payload
          if (isNonEmptyVaultBlob(prevBlob) && prevBlob.payload !== nextBlob.payload) {
            try {
              await db.setKv('cardVaultPrevBackup', prevBlob)
            } catch {
              /* non-fatal */
            }
          }
          blobRef.current = nextBlob
          setBlob(nextBlob)
          await db.setKv('cardVault', nextBlob)
          if (!unchangedAndUnlocked) {
            // IMPORTANT: pass ONLY rememberedAccountPassword() (never passphraseRef.current!)
            // so a temporary device key cannot trigger re-sealing an unreadable cloud vault with [].
            const synced = await syncVaultWithAccountPassword(rememberedAccountPassword() || undefined)
            if (!synced.unlocked) {
              passphraseRef.current = null
              setPassphrase(null)
              cardsRef.current = []
              setCards([])
            }
          }
        }
      },
    }),
    [
      blob,
      recoverableBackupBlob,
      budgets,
      allCards,
      cheques,
      chequeBooks,
      debts,
      createChequeBook,
      currencyUnit,
      deleteCheque,
      resetChequeIssue,
      deleteChequeBook,
      updateChequeBook,
      deleteDebt,
      formatCompactMoney,
      formatMoney,
      goals,
      investments,
      dongEvents,
      passphrase,
      persistCards,
      reminders,
      saveCheque,
      saveDebt,
      setCurrencyUnit,
      settleDebt,
      unsettleDebt,
      toggleDebtInstallment,
      upsertSharedCheque,
      removeSharedCheque,
      upsertSharedDebt,
      removeSharedDebt,
      unitLabel,
      unlockVault,
      unlockVaultWithBiometric,
      syncVaultWithAccountPassword,
      enableVaultBiometric,
      disableVaultBiometric,
      vaultBiometricEnabled,
      updateChequeStatus,
      wrapsFor,
      activePlanId,
      setActivePlanId,
      userProfile,
    ],
  )

  return <ExtrasContext.Provider value={value}>{children}</ExtrasContext.Provider>
}

export function useExtras(): ExtrasValue {
  const ctx = useContext(ExtrasContext)
  if (!ctx) throw new Error('useExtras must be used within ExtrasProvider')
  return ctx
}
