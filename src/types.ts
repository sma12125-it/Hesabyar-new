export type AccountType = 'cash' | 'bank'
export type AccountClassification = 'cash' | 'credit' | 'investment'
export type TxKind = 'expense' | 'income' | 'transferOut' | 'transferIn'
/** @deprecated Sprint 1 single-leg transfer; migrated to transferOut + transferIn */
export type LegacyTxKind = TxKind | 'transfer'

export type InstallmentPlanStatus = 'active' | 'completed' | 'archived'
export type InstallmentItemStatus = 'pending' | 'paid' | 'overdue'
export type PlanBadge = 'overdue' | 'due-soon' | 'ok'
export type ShareAssetKind = 'card' | 'account' | 'installment' | 'debt' | 'cheque'

export interface Account {
  id: string
  name: string
  type: AccountType
  classification?: AccountClassification
  archived: boolean
  /** Immutable after create. Balance is computed from this + transactions. */
  openingBalance: number
  /** Computed: openingBalance + income − expense − transferOut + transferIn */
  balance: number
  createdAt: number
  updatedAt: number
  /** Optional bank account number (distinct from PAN and SHEBA) */
  accountNumber?: string
  /** Phone numbers or SMS sender IDs sending bank SMS for this account */
  smsSenders?: string[]
  /** Vault card this bank account was opened from. */
  cardId?: string
  /** Cloud ledger shared with another signed-in user. */
  shareId?: string
  isShared?: boolean
  ownerDisplayName?: string
  ownerUserId?: string
  recipientUserId?: string
  sourceAssetId?: string
}

/** Absent on older rows, which stay manual entries. */
export type TxSource = 'sms' | 'manual'

export interface Transaction {
  id: string
  kind: TxKind
  amount: number
  accountId: string
  counterpartyAccountId?: string
  transferId?: string
  installmentItemId?: string
  categoryId: string
  note: string
  /** ISO Gregorian calendar date (YYYY-MM-DD). */
  date: string
  createdAt: number
  updatedAt?: number
  /** Email of the signed-in user who recorded this row. */
  actorEmail?: string
  /** Set when a reviewed bank SMS is confirmed. Older rows omit this and stay manual. */
  source?: TxSource
  /** Optional base64 compressed receipt or invoice image */
  receiptPhoto?: string
  /** Optional hashtags or labels e.g. ['سفر', 'تعمیرات'] */
  tags?: string[]
  /** Optional pocket/sub-balance within the account. Empty means main pocket. */
  pocketId?: string
  /** Optional beneficiary pocket when an expense is paid from pocketId on behalf of another pocket/person. */
  forPocketId?: string
}

export type PocketDebtRole = 'auto' | 'borrowed' | 'lent'

export interface Pocket {
  id: string
  accountId: string
  name: string
  /** Exactly one main pocket per account, cannot be deleted */
  isMain: boolean
  /** false = someone else's money; spending from it offers "count as loan" */
  isOwn: boolean
  /** This pocket's share of the account opening balance */
  openingBalance: number
  /** Deterministic order for sequential shortfall coverage (lower = used first). */
  priorityOrder?: number
  /** Optional link to a DebtLoan record in Commitments → Debts for live syncing. */
  linkedDebtId?: string
  /** Perspective role when synced to DebtLoan: borrowed (بدهی من), lent (طلب من), or auto. */
  linkedDebtRole?: PocketDebtRole
  /** Whether changes in this pocket automatically update the linked DebtLoan. */
  autoSyncDebt?: boolean
  archived: boolean
  createdAt: number
  updatedAt: number
}

export interface PocketTransfer {
  id: string
  accountId: string
  fromPocketId: string
  toPocketId: string
  amount: number
  note: string
  date: string
  createdAt: number
  updatedAt: number
}

export interface Category {
  id: string
  name: string
  icon: string
  kind: 'expense' | 'income' | 'transfer'
  /** Soft-hides a built-in default category via an override stored in customCategories. */
  hidden?: boolean
}

export type InstallmentPlanKind = 'fixed' | 'loan'

export interface InstallmentPlan {
  id: string
  name: string
  installmentAmount: number
  totalCount: number
  startDate: string
  defaultAccountId?: string
  categoryId: 'installments'
  status: InstallmentPlanStatus
  /** Default `fixed` for Sprint 2 plans. `loan` uses declining-balance amortization. */
  kind?: InstallmentPlanKind
  principal?: number
  annualRatePercent?: number
  createdAt: number
  updatedAt: number
  shareId?: string
  isShared?: boolean
  ownerDisplayName?: string
  ownerUserId?: string
  recipientUserId?: string
  sourceAssetId?: string
}

export interface InstallmentItem {
  id: string
  planId: string
  index: number
  dueDate: string
  amount: number
  status: InstallmentItemStatus
  paidAt?: string
  transactionId?: string
}

export interface CreateAccountInput {
  name: string
  type: AccountType
  classification?: AccountClassification
  initialBalance: number
  accountNumber?: string
  smsSenders?: string[]
  cardId?: string
  shareId?: string
  isShared?: boolean
  ownerDisplayName?: string
  ownerUserId?: string
  recipientUserId?: string
  sourceAssetId?: string
}

export interface QuickEntryInput {
  kind: 'expense' | 'income'
  amount: number
  accountId: string
  categoryId: string
  note: string
  date?: string
  source?: TxSource
  receiptPhoto?: string
  tags?: string[]
  pocketId?: string
  /** Optional beneficiary pocket when spending from pocketId for another pocket/person */
  forPocketId?: string
  /** If spending from a non-owned pocket, count as borrowed loan */
  countAsLoan?: boolean
  /** If income paying off a debt linked to this pocket */
  repayDebtId?: string
}

export interface TransferInput {
  amount: number
  fromAccountId: string
  toAccountId: string
  note: string
  date: string
  source?: TxSource
  fromPocketId?: string
  toPocketId?: string
}

export interface CreateInstallmentPlanInput {
  name: string
  installmentAmount: number
  totalCount: number
  startDate: string
  defaultAccountId?: string
  kind?: InstallmentPlanKind
  principal?: number
  annualRatePercent?: number
}

export interface UpdateInstallmentPlanInput {
  name?: string
  defaultAccountId?: string
  installmentAmount?: number
  totalCount?: number
  startDate?: string
  kind?: InstallmentPlanKind
  principal?: number
  annualRatePercent?: number
}

export interface UpdateTransactionInput {
  amount?: number
  accountId?: string
  categoryId?: string
  note?: string
  date?: string
  kind?: 'expense' | 'income'
  fromAccountId?: string
  toAccountId?: string
  receiptPhoto?: string
  tags?: string[]
  pocketId?: string
  forPocketId?: string
  fromPocketId?: string
  toPocketId?: string
}

export type { AppData } from './lib/cascade'

export interface UpdateInstallmentItemInput {
  amount?: number
  dueDate?: string
}

export type CardMarket = 'gold' | 'stock' | 'crypto' | 'fund' | 'bank' | 'cash' | (string & {})

export interface BankCard {
  id: string
  bankName: string
  /** Optional custom title shown next to the bank name in parentheses. */
  title?: string
  holder: string
  pan: string
  expiry: string
  cvv: string
  sheba: string
  note: string
  createdAt: number
  accountId?: string
  accountNumber?: string
  /** Phone numbers or SMS sender IDs sending bank SMS for this card */
  smsSenders?: string[]
  classification?: AccountClassification
  /** CSS gradient or solid color chosen from the palette. */
  color?: string
  shareId?: string
  isShared?: boolean
  ownerDisplayName?: string
  ownerUserId?: string
  recipientUserId?: string
  sourceAssetId?: string
}

export interface Budget {
  id: string
  categoryId: string
  monthlyLimit: number
  updatedAt?: number
}

export interface SavingsGoal {
  id: string
  name: string
  target: number
  saved: number
  market: CardMarket
  targetDate?: string
  icon?: string
  note?: string
  archived?: boolean
  createdAt?: number
  updatedAt?: number
}

export type InvestmentMarket = 'gold' | 'stock' | 'fund' | 'crypto' | 'bank' | 'property' | 'other' | (string & {})

export type InvestmentTxKind = 'buy' | 'sell' | 'issue' | 'redeem'
export type InvestmentTransactionType = InvestmentTxKind

export interface InvestmentTransaction {
  id: string
  assetId: string
  kind: InvestmentTxKind
  type?: InvestmentTransactionType
  date: string
  quantity: number
  unitPrice: number
  totalAmount?: number
  realizedProfit?: number
  avgCostAtSale?: number
  fee?: number
  note?: string
  createdAt: number
  updatedAt?: number
}

export interface InvestmentAsset {
  id: string
  name: string
  market: InvestmentMarket
  symbol?: string
  inscode?: string
  purchaseAmount: number
  currentValue: number
  quantity?: number
  unitPrice?: number
  currentUnitPrice?: number
  purchaseDate?: string
  realizedProfit?: number
  transactions?: InvestmentTransaction[]
  note?: string
  createdAt: number
  updatedAt?: number
}

export interface DongParticipant {
  id: string
  name: string
}

export interface DongGroup {
  id: string
  name: string
  memberIds: string[]
}

export interface DongExpenseItem {
  id: string
  title: string
  amount: number
  paidById: string
  splitAmongIds: string[]
  splitMode?: 'equal' | 'custom'
  customShares?: Record<string, number>
  date?: string
  /** Set when a shared دونگ edits this expense. Absent on older rows. */
  updatedAt?: number
  /** Member / user handle or ID who created this expense */
  createdById?: string
  /** Member / user display name who created this expense */
  createdByName?: string
  /** Optional compressed receipt image data URL (image/jpeg|png|webp base64) */
  receiptPhoto?: string
}

/** A دونگ participant linked to another Hesabyar user by handle. */
export interface DongMemberLink {
  participantId: string
  handle: string
  displayName: string
}

/** Extra money a member puts in the pot after the per-member amount. */
export interface DongPotDeposit {
  id: string
  memberId: string
  amount: number
  /** ISO Gregorian date. The UI shows it as Jalali. */
  date: string
  note?: string
  createdAt?: number
  updatedAt?: number
}

/**
 * Optional shared pot for one دونگ group.
 * When `enabled` is absent or false and nothing was paid from the pot,
 * settlement is identical to a group without مادرخرج.
 */
export interface DongMadreKharj {
  enabled: boolean
  /** Participant who holds the pot. Can be changed later. */
  responsibleId?: string
  /** Editable per-member amount into the pot, in rials. */
  contributions?: Record<string, number>
  deposits?: DongPotDeposit[]
}

export interface DongPendingApproval {
  id: string
  action: 'add-expense' | 'delete-expense'
  expense: DongExpenseItem
  proposedByParticipantId?: string
  proposedByName: string
  proposedAt: number
}

export interface DongEvent {
  id: string
  title: string
  date: string
  participants: DongParticipant[]
  groups?: DongGroup[]
  expenses: DongExpenseItem[]
  madreKharj?: DongMadreKharj
  note?: string
  settled?: boolean
  settledUpdatedAt?: number
  settledTransfers?: string[]
  settledTransferTimestamps?: Record<string, { settled: boolean; updatedAt: number }>
  createdAt: number
  updatedAt?: number
  /** Supabase id after the event is shared. Absent until the owner shares it. */
  remoteId?: string
  /** Missing means this device owns the event, including every event created before sharing. */
  shareRole?: 'owner' | 'member'
  memberLinks?: DongMemberLink[]
  /** Bumped only when membership, groups, or مادرخرج change. */
  structureUpdatedAt?: number
  /** Bumped when member links change, so a revoked handle does not come back. */
  linksUpdatedAt?: number
  /** Expense ids removed after the event was shared. */
  deletedExpenseIds?: string[]
  /** ID of the participant who is the designated manager of this event. */
  managerParticipantId?: string
  /** Pending changes proposed by members awaiting manager approval. */
  pendingApprovals?: DongPendingApproval[]
  approvalsUpdatedAt?: number
  handledApprovalIds?: string[]
}

export interface ReminderSettings {
  enabled: boolean
  leadDays: number
}

export type CurrencyUnit = 'IRT' | 'IRR'

export type ChequeDirection = 'payable' | 'receivable'
export type ChequeStatus = 'unissued' | 'pending' | 'cleared' | 'guarantee' | 'bounced' | 'cancelled'

export interface ChequeBook {
  id: string
  title: string
  bankName: string
  startSerial: string
  leafCount: number
  accountId?: string
  sayadSeries?: string
  note?: string
  createdAt: number
  updatedAt?: number
}

export interface Cheque {
  id: string
  direction: ChequeDirection
  sayadId: string
  bankName: string
  amount: number
  dueDate: string
  party: string
  status: ChequeStatus
  prevStatus?: ChequeStatus
  accountId?: string
  note: string
  createdAt: number
  clearedAt?: string
  transactionId?: string
  updatedAt?: number
  shareId?: string
  isShared?: boolean
  ownerDisplayName?: string
  ownerUserId?: string
  recipientUserId?: string
  sourceAssetId?: string
  chequeBookId?: string
  serialNumber?: string
  leafIndex?: number
}

export type DebtLoanDirection = 'borrowed' | 'lent'
export type DebtLoanStatus = 'active' | 'settled'
export type DebtRepaymentMode = 'lump-sum' | 'installment'

export interface DebtInstallmentItem {
  id: string
  index: number
  dueDate: string
  amount: number
  status: 'pending' | 'paid'
  paidAt?: string
  transactionId?: string
}

export interface DebtLoan {
  id: string
  direction: DebtLoanDirection
  party: string
  amount: number
  dueDate?: string
  accountId?: string
  note: string
  status: DebtLoanStatus
  createdAt: number
  settledAt?: string
  transactionId?: string
  settlementTransactionId?: string
  updatedAt?: number
  pocketId?: string
  /** When true, amount/status/direction are auto-synced from the linked pocket's live ledger */
  autoSyncedFromPocket?: boolean
  repaidAmount?: number
  repaymentMode?: DebtRepaymentMode
  installmentCount?: number
  installmentStartDate?: string
  installments?: DebtInstallmentItem[]
  shareId?: string
  isShared?: boolean
  ownerDisplayName?: string
  ownerUserId?: string
  recipientUserId?: string
  sourceAssetId?: string
}


