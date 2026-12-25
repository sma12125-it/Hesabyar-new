import { describe, expect, it } from 'vitest'
import { computePocketBalances, computeBalance } from '../lib/balance'
import { deletePocketCascade, deleteTransactionCascade } from '../lib/cascade'
import type { Account, AppData, DebtLoan, Pocket, PocketTransfer, Transaction } from '../types'

describe('Pockets (جیب) data model and calculations', () => {
  const account: Account = {
    id: 'acc_1',
    name: 'حساب ملت',
    type: 'bank',
    openingBalance: 10_000_000,
    balance: 10_000_000,
    archived: false,
    createdAt: 1000,
    updatedAt: 1000,
  }

  const mainPocket: Pocket = {
    id: 'pkt_main',
    accountId: 'acc_1',
    name: 'جیب اصلی',
    isMain: true,
    isOwn: true,
    openingBalance: 6_000_000,
    archived: false,
    createdAt: 1000,
    updatedAt: 1000,
  }

  const motherPocket: Pocket = {
    id: 'pkt_mother',
    accountId: 'acc_1',
    name: 'سهم مادر',
    isMain: false,
    isOwn: false,
    openingBalance: 4_000_000,
    archived: false,
    createdAt: 1000,
    updatedAt: 1000,
  }

  it('a pocket transaction moves the account balance normally and shows in the pocket total', () => {
    const pockets = [mainPocket, motherPocket]
    const txs: Transaction[] = [
      // 1. Mother's pocket expense
      {
        id: 'tx_1',
        kind: 'expense',
        amount: 1_000_000,
        accountId: 'acc_1',
        pocketId: 'pkt_mother',
        categoryId: 'food',
        note: 'خرید برای مادر',
        date: '2026-03-01',
        createdAt: 2000,
      },
      // 2. Main pocket income
      {
        id: 'tx_2',
        kind: 'income',
        amount: 2_000_000,
        accountId: 'acc_1',
        pocketId: 'pkt_main',
        categoryId: 'salary',
        note: 'حقوق',
        date: '2026-03-02',
        createdAt: 3000,
      },
    ]

    const transfers: PocketTransfer[] = [
      {
        id: 'pt_1',
        accountId: 'acc_1',
        fromPocketId: 'pkt_main',
        toPocketId: 'pkt_mother',
        amount: 500_000,
        note: 'شارژ سهم مادر',
        date: '2026-03-03',
        createdAt: 4000,
        updatedAt: 4000,
      },
    ]

    const accBalance = computeBalance(account.openingBalance, txs, account.id)
    expect(accBalance).toBe(10_000_000 - 1_000_000 + 2_000_000) // 11,000,000

    const balances = computePocketBalances({ ...account, balance: accBalance }, txs, pockets, transfers)

    // Mother's pocket: 4,000,000 - 1,000,000 (expense) + 500,000 (transfer) = 3,500,000
    expect(balances['pkt_mother']).toBe(3_500_000)

    // Main pocket holds remaining account balance so total pockets sum to total card balance
    expect(balances['pkt_main']).toBe(accBalance - 3_500_000)
    expect(balances['pkt_main'] + balances['pkt_mother']).toBe(accBalance)

    // The account balance itself is unchanged by pocket choice
    expect(computeBalance(account.openingBalance, txs.map((t) => ({ ...t, pocketId: undefined })), account.id)).toBe(accBalance)
  })

  it('old transactions count toward the main pocket', () => {
    const pockets = [mainPocket, motherPocket]
    const txs: Transaction[] = [
      // Old transaction without pocketId
      {
        id: 'tx_old_1',
        kind: 'expense',
        amount: 1_500_000,
        accountId: 'acc_1',
        categoryId: 'shopping',
        note: 'خرید قدیمی',
        date: '2025-01-01',
        createdAt: 500,
      },
      // Old transaction with empty pocketId
      {
        id: 'tx_old_2',
        kind: 'income',
        amount: 3_000_000,
        accountId: 'acc_1',
        pocketId: undefined,
        categoryId: 'salary',
        note: 'درآمد قدیمی',
        date: '2025-01-02',
        createdAt: 600,
      },
    ]

    const accBalance = computeBalance(account.openingBalance, txs, account.id)
    expect(accBalance).toBe(10_000_000 - 1_500_000 + 3_000_000) // 11,500,000

    const balances = computePocketBalances({ ...account, balance: accBalance }, txs, pockets, [])

    // Mother pocket has no txs, so balance = openingBalance = 4,000,000
    expect(balances['pkt_mother']).toBe(4_000_000)

    // Main pocket equals the account balance minus other pockets (sum of pockets equals accBalance)
    expect(balances['pkt_main']).toBe(accBalance - 4_000_000)
    expect(balances['pkt_main'] + balances['pkt_mother']).toBe(accBalance)
  })

  it('loan creation and repayment linked to non-owned pocket', () => {
    // 1. User spends money from mother's pocket for self (countAsLoan = true)
    const tx: Transaction = {
      id: 'tx_loan_1',
      kind: 'expense',
      amount: 1_200_000,
      accountId: 'acc_1',
      pocketId: 'pkt_mother',
      categoryId: 'food',
      note: 'خرید شخصی از پول مادر',
      date: '2026-03-04',
      createdAt: 5000,
    }

    const linkedLoan: DebtLoan = {
      id: 'loan_1',
      direction: 'borrowed',
      party: motherPocket.name,
      amount: 1_200_000,
      repaidAmount: 0,
      status: 'active',
      pocketId: 'pkt_mother',
      transactionId: tx.id,
      note: 'قرض از جیب سهم مادر',
      createdAt: 5000,
      updatedAt: 5000,
    }

    expect(linkedLoan.status).toBe('active')
    expect(linkedLoan.repaidAmount).toBe(0)

    // 2. Partial repayment
    const repayment1 = 700_000
    const updatedRepaid = (linkedLoan.repaidAmount || 0) + repayment1
    const nextStatus = updatedRepaid >= linkedLoan.amount ? 'settled' : 'active'
    const step1Loan: DebtLoan = {
      ...linkedLoan,
      repaidAmount: updatedRepaid,
      status: nextStatus,
    }

    expect(step1Loan.status).toBe('active')
    expect(step1Loan.repaidAmount).toBe(700_000)

    // 3. Full repayment
    const repayment2 = 500_000
    const finalRepaid = step1Loan.repaidAmount! + repayment2
    const finalStatus = finalRepaid >= step1Loan.amount ? 'settled' : 'active'
    const step2Loan: DebtLoan = {
      ...step1Loan,
      repaidAmount: finalRepaid,
      status: finalStatus,
      settledAt: finalStatus === 'settled' ? '2026-03-05' : undefined,
    }

    expect(step2Loan.status).toBe('settled')
    expect(step2Loan.repaidAmount).toBe(1_200_000)

    // 4. Deleting the original transaction cascades and deletes the linked loan
    const initialData: AppData = {
      accounts: [account],
      transactions: [tx],
      plans: [],
      items: [],
      pockets: [mainPocket, motherPocket],
      debts: [linkedLoan],
    }

    const dataAfterTxDelete = deleteTransactionCascade(tx.id, initialData)
    expect(dataAfterTxDelete.transactions.length).toBe(0)
    expect(dataAfterTxDelete.debts?.length).toBe(0)
  })

  it('deleting a pocket moves transactions and opening balance to main pocket and archives pocket', () => {
    const txMother: Transaction = {
      id: 'tx_m_1',
      kind: 'expense',
      amount: 800_000,
      accountId: 'acc_1',
      pocketId: 'pkt_mother',
      categoryId: 'health',
      note: 'دارو',
      date: '2026-03-01',
      createdAt: 1000,
    }

    const appData: AppData = {
      accounts: [account],
      transactions: [txMother],
      plans: [],
      items: [],
      pockets: [mainPocket, motherPocket],
      pocketTransfers: [],
    }

    // Attempting to delete main pocket throws error
    expect(() => deletePocketCascade('pkt_main', undefined, appData)).toThrow(
      'جیب اصلی قابل حذف نیست',
    )

    // Deleting mother pocket
    const nextData = deletePocketCascade('pkt_mother', undefined, appData)

    // Mother pocket is archived
    const deletedMother = nextData.pockets?.find((p) => p.id === 'pkt_mother')
    expect(deletedMother?.archived).toBe(true)

    // Main pocket absorbed mother pocket's opening balance
    const updatedMain = nextData.pockets?.find((p) => p.id === 'pkt_main')
    expect(updatedMain?.openingBalance).toBe(6_000_000 + 4_000_000) // 10,000,000

    // Transactions were re-targeted to main pocket
    const movedTx = nextData.transactions.find((t) => t.id === 'tx_m_1')
    expect(movedTx?.pocketId).toBe('pkt_main')
  })

  it('overdraft displays 0 on debtor, covers shortfall from other pocket, and deposit settles debt first', async () => {
    const { computePocketLedger } = await import('../lib/balance')
    const pockets = [mainPocket, motherPocket]
    // mother opening: 4M, main opening: 6M (bank: 10M)
    const txOverdraft: Transaction = {
      id: 'tx_od_1',
      kind: 'expense',
      amount: 5_200_000,
      accountId: 'acc_1',
      pocketId: 'pkt_mother',
      categoryId: 'shopping',
      note: 'خرید بیش از سهم مادر',
      date: '2026-03-10',
      createdAt: 10_000,
    }

    const balAfterExpense = computeBalance(account.openingBalance, [txOverdraft], account.id)
    expect(balAfterExpense).toBe(4_800_000)

    const ledger1 = computePocketLedger({ ...account, balance: balAfterExpense }, [txOverdraft], pockets, [])
    expect(ledger1.entries['pkt_mother'].rawBalance).toBe(-1_200_000)
    expect(ledger1.entries['pkt_mother'].displayBalance).toBe(0)
    expect(ledger1.entries['pkt_mother'].totalOwed).toBe(1_200_000)
    expect(ledger1.entries['pkt_mother'].owesTo).toEqual([
      { pocketId: 'pkt_main', name: 'جیب اصلی', amount: 1_200_000 },
    ])
    expect(ledger1.entries['pkt_main'].displayBalance).toBe(4_800_000)
    expect(ledger1.entries['pkt_main'].totalReceivable).toBe(1_200_000)
    expect(
      ledger1.entries['pkt_main'].displayBalance + ledger1.entries['pkt_mother'].displayBalance,
    ).toBe(balAfterExpense)

    // Deposit 2M into mother's pocket -> 1.2M settles debt first, 800k remains in balance
    const txDeposit: Transaction = {
      id: 'tx_dep_1',
      kind: 'income',
      amount: 2_000_000,
      accountId: 'acc_1',
      pocketId: 'pkt_mother',
      categoryId: 'salary',
      note: 'واریز مادر',
      date: '2026-03-11',
      createdAt: 11_000,
    }
    const balAfterDeposit = computeBalance(account.openingBalance, [txOverdraft, txDeposit], account.id)
    const ledger2 = computePocketLedger(
      { ...account, balance: balAfterDeposit },
      [txOverdraft, txDeposit],
      pockets,
      [],
    )
    expect(ledger2.entries['pkt_mother'].displayBalance).toBe(800_000)
    expect(ledger2.entries['pkt_mother'].totalOwed).toBe(0)
    expect(ledger2.entries['pkt_main'].displayBalance).toBe(6_000_000)
    expect(ledger2.entries['pkt_main'].totalReceivable).toBe(0)
    expect(ledger2.obligations).toEqual([])
  })

  it('splits shortfall sequentially across multiple positive pockets by priorityOrder', async () => {
    const { computePocketLedger } = await import('../lib/balance')
    const p1: Pocket = { ...mainPocket, openingBalance: 1_000_000, priorityOrder: 0 }
    const p2: Pocket = {
      id: 'pkt_b',
      accountId: 'acc_1',
      name: 'جیب دوم',
      isMain: false,
      isOwn: true,
      openingBalance: 2_000_000,
      priorityOrder: 1,
      archived: false,
      createdAt: 2000,
      updatedAt: 2000,
    }
    const p3: Pocket = {
      id: 'pkt_c',
      accountId: 'acc_1',
      name: 'جیب سوم',
      isMain: false,
      isOwn: false,
      openingBalance: 500_000,
      priorityOrder: 2,
      archived: false,
      createdAt: 3000,
      updatedAt: 3000,
    }
    const acc3: Account = { ...account, openingBalance: 3_500_000, balance: 3_500_000 }
    const txBig: Transaction = {
      id: 'tx_seq',
      kind: 'expense',
      amount: 2_000_000,
      accountId: 'acc_1',
      pocketId: 'pkt_c',
      categoryId: 'shopping',
      note: 'خرج سنگین',
      date: '2026-03-12',
      createdAt: 12_000,
    }
    const bal = computeBalance(acc3.openingBalance, [txBig], acc3.id) // 1,500,000
    const ledger = computePocketLedger({ ...acc3, balance: bal }, [txBig], [p1, p2, p3], [])

    // pkt_c deficit is 1,500,000 -> 1,000,000 from main (p1) + 500,000 from p2
    expect(ledger.entries['pkt_c'].displayBalance).toBe(0)
    expect(ledger.entries['pkt_c'].owesTo).toEqual([
      { pocketId: 'pkt_main', name: 'جیب اصلی', amount: 1_000_000 },
      { pocketId: 'pkt_b', name: 'جیب دوم', amount: 500_000 },
    ])
    expect(ledger.entries['pkt_main'].displayBalance).toBe(0)
    expect(ledger.entries['pkt_b'].displayBalance).toBe(1_500_000)
    expect(
      ledger.entries['pkt_main'].displayBalance +
        ledger.entries['pkt_b'].displayBalance +
        ledger.entries['pkt_c'].displayBalance,
    ).toBe(bal)
  })

  it('syncs linked DebtLoan live when pocket balance changes and auto-settles on zero', async () => {
    const { syncPocketLinkedDebts } = await import('../lib/cascade')
    const linkedMother: Pocket = {
      ...motherPocket,
      linkedDebtId: 'debt_live_1',
      linkedDebtRole: 'auto',
      autoSyncDebt: true,
    }
    const linkedDebt: DebtLoan = {
      id: 'debt_live_1',
      direction: 'lent',
      party: 'سهم مادر',
      amount: 100_000,
      repaidAmount: 0,
      status: 'active',
      pocketId: 'pkt_mother',
      autoSyncedFromPocket: true,
      note: 'اتصال زنده',
      createdAt: 1000,
      updatedAt: 1000,
    }

    // Mother spends 5M (opening 4M) -> owes main 1M -> user is lent 1M
    const txSpend: Transaction = {
      id: 'tx_sync_1',
      kind: 'expense',
      amount: 5_000_000,
      accountId: 'acc_1',
      pocketId: 'pkt_mother',
      categoryId: 'bills',
      note: 'قبض',
      date: '2026-03-14',
      createdAt: 14_000,
    }
    const step1 = syncPocketLinkedDebts(
      { accounts: [account], transactions: [txSpend], pockets: [mainPocket, linkedMother], pocketTransfers: [] },
      [linkedDebt],
      'acc_1',
      '2026-03-14',
    )
    expect(step1.changed).toBe(true)
    expect(step1.debts[0].amount).toBe(1_000_000)
    expect(step1.debts[0].direction).toBe('lent')
    expect(step1.debts[0].status).toBe('active')

    // Mother deposits 1M -> debt settles automatically
    const txSettle: Transaction = {
      id: 'tx_sync_2',
      kind: 'income',
      amount: 1_000_000,
      accountId: 'acc_1',
      pocketId: 'pkt_mother',
      categoryId: 'salary',
      note: 'تسویه',
      date: '2026-03-15',
      createdAt: 15_000,
    }
    const step2 = syncPocketLinkedDebts(
      {
        accounts: [account],
        transactions: [txSpend, txSettle],
        pockets: [mainPocket, linkedMother],
        pocketTransfers: [],
      },
      step1.debts,
      'acc_1',
      '2026-03-15',
    )
    expect(step2.changed).toBe(true)
    expect(step2.debts[0].status).toBe('settled')
    expect(step2.debts[0].repaidAmount).toBe(step2.debts[0].amount)
  })

  it('auto-creates a lent receivable when a zero-balance non-own pocket transfers out to another account', async () => {
    const { computePocketLedger } = await import('../lib/balance')
    const { syncPocketLinkedDebts } = await import('../lib/cascade')

    const zeroMother: Pocket = {
      ...motherPocket,
      openingBalance: 0,
      linkedDebtId: undefined,
      autoSyncDebt: undefined,
    }
    const accMain: Account = { ...account, openingBalance: 5_000_000, balance: 5_000_000 }
    const txTransferOut: Transaction = {
      id: 'tx_tr_out_zero',
      kind: 'transferOut',
      amount: 1_500_000,
      accountId: 'acc_1',
      counterpartyAccountId: 'acc_2',
      pocketId: 'pkt_mother',
      transferId: 'tr_1',
      categoryId: 'transfer',
      note: 'انتقال از جیب صفر',
      date: '2026-03-16',
      createdAt: 16_000,
    }

    const balAfter = computeBalance(accMain.openingBalance, [txTransferOut], accMain.id) // 3,500,000
    const ledger = computePocketLedger({ ...accMain, balance: balAfter }, [txTransferOut], [mainPocket, zeroMother], [])

    expect(ledger.entries['pkt_mother'].displayBalance).toBe(0)
    expect(ledger.entries['pkt_mother'].owesTo).toEqual([
      { pocketId: 'pkt_main', name: 'جیب اصلی', amount: 1_500_000 },
    ])
    expect(ledger.entries['pkt_main'].displayBalance).toBe(3_500_000)

    const syncRes = syncPocketLinkedDebts(
      {
        accounts: [{ ...accMain, balance: balAfter }],
        transactions: [txTransferOut],
        pockets: [mainPocket, zeroMother],
        pocketTransfers: [],
      },
      [],
      'acc_1',
      '2026-03-16',
    )

    expect(syncRes.changed).toBe(true)
    expect(syncRes.pocketsChanged).toBe(true)
    expect(syncRes.debts.length).toBe(1)
    expect(syncRes.debts[0].direction).toBe('lent')
    expect(syncRes.debts[0].amount).toBe(1_500_000)
    expect(syncRes.debts[0].status).toBe('active')
    expect(syncRes.debts[0].party).toBe('سهم مادر')
    const updatedMother = syncRes.pockets.find((p) => p.id === 'pkt_mother')
    expect(updatedMother?.linkedDebtId).toBe(syncRes.debts[0].id)
  })
})


