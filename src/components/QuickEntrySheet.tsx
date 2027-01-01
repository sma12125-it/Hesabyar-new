import { useMemo, useState } from 'react'
import { canDeleteCategory, canRenameCategory, categoriesFor, getCategory } from '../lib/categories'
import { todayIso } from '../lib/iso'
import { useScrollFocusedIntoView } from '../lib/keyboardInset'
import { notifyUser } from '../lib/sync'
import { computePocketLedger } from '../lib/balance'
import { useStore } from '../store/Store'
import { useExtras } from '../store/Extras'
import { getAccountVisual } from '../lib/accountVisual'
import { AmountField } from './AmountField'
import { DateField } from './DateField'
import { PickerSheet } from './PickerSheet'
import { WindowPopup } from './WindowPopup'
import { AppIcon } from './AppIcon'
import type { Account, Category, Transaction } from '../types'

const LAST_ACCOUNT_KEY = 'hy_last_account_id'
const LAST_POCKET_MAP_KEY = 'hy_last_pocket_by_account'

function readLastPocketForAccount(accId: string): string | undefined {
  if (!accId) return undefined
  try {
    const raw = localStorage.getItem(LAST_POCKET_MAP_KEY)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as Record<string, string>
    return typeof parsed?.[accId] === 'string' ? parsed[accId] : undefined
  } catch {
    return undefined
  }
}

function writeLastPocketForAccount(accId: string, pId: string | undefined) {
  if (!accId) return
  try {
    const raw = localStorage.getItem(LAST_POCKET_MAP_KEY)
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {}
    if (pId) map[accId] = pId
    else delete map[accId]
    localStorage.setItem(LAST_POCKET_MAP_KEY, JSON.stringify(map))
  } catch {}
}

export function QuickEntrySheet({
  initialKind = 'expense',
  presetAccountId,
  totalBalance: _totalBalance,
  transaction,
  onClose,
  onMinimize,
}: {
  initialKind?: 'expense' | 'income'
  presetAccountId?: string
  totalBalance: number
  transaction?: Transaction
  onClose: () => void
  onMinimize?: () => void
}) {
  const { activeAccounts, transactions, pockets, pocketTransfers, addQuickEntry, updateTransaction, customCategories, createCategory, renameCategory, deleteCategory } = useStore()
  const { debts, formatMoney } = useExtras()
  const isEdit = Boolean(transaction)
  const [kind, setKind] = useState<'expense' | 'income'>(
    transaction?.kind === 'income' ? 'income' : transaction?.kind === 'expense' ? 'expense' : initialKind,
  )
  const [amount, setAmount] = useState(transaction?.amount ?? 0)
  const [accountId, setAccountId] = useState(() => {
    if (transaction?.accountId) return transaction.accountId
    if (presetAccountId) return presetAccountId
    try {
      const last = localStorage.getItem(LAST_ACCOUNT_KEY)
      if (last && activeAccounts.some((a) => a.id === last)) return last
    } catch {}
    return activeAccounts[0]?.id ?? ''
  })

  const accountPockets = useMemo(
    () => (pockets ?? []).filter((p) => p.accountId === accountId && !p.archived),
    [pockets, accountId],
  )
  const mainPocket = accountPockets.find((p) => p.isMain)

  const [pocketId, setPocketId] = useState<string | undefined>(() => {
    if (transaction?.pocketId) return transaction.pocketId
    const saved = readLastPocketForAccount(accountId)
    if (saved && accountPockets.some((p) => p.id === saved)) return saved
    return mainPocket?.id ?? accountPockets[0]?.id
  })
  const [forPocketId, setForPocketId] = useState<string | undefined>(
    () => transaction?.forPocketId,
  )
  const selectedPocket = accountPockets.find((p) => p.id === pocketId) ?? mainPocket
  const beneficiaryPocket =
    kind === 'expense' && forPocketId && forPocketId !== selectedPocket?.id
      ? accountPockets.find((p) => p.id === forPocketId)
      : undefined

  const [countAsLoan, setCountAsLoan] = useState(false)
  const [repayDebtId, setRepayDebtId] = useState<string | undefined>(undefined)

  const openLoans = useMemo(() => {
    if (!selectedPocket) return []
    return (debts ?? []).filter(
      (d) => d.direction === 'borrowed' && d.status === 'active' && d.pocketId === selectedPocket.id,
    )
  }, [debts, selectedPocket])

  const [categoryId, setCategoryId] = useState(
    () => transaction?.categoryId ?? categoriesFor(initialKind)[0]?.id ?? 'food',
  )
  const [note, setNote] = useState(transaction?.note ?? '')
  const [date, setDate] = useState(transaction?.date ?? todayIso())
  const [receiptPhoto, setReceiptPhoto] = useState<string | undefined>(transaction?.receiptPhoto)
  const [tagInput, setTagInput] = useState('')
  const [tags, setTags] = useState<string[]>(transaction?.tags ?? [])
  const [picker, setPicker] = useState<'category' | 'account' | 'note' | 'pocket' | 'forPocket' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useScrollFocusedIntoView()
  const linked = Boolean(transaction?.installmentItemId)
  const coarsePointer = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

  const cats = useMemo(() => categoriesFor(kind, customCategories), [kind, customCategories])
  const topCategories = useMemo(() => {
    if (isEdit || linked) return []
    const stats = new Map<string, { count: number; lastDate: string }>()
    for (const tx of transactions) {
      if (tx.kind !== kind || !tx.categoryId) continue
      const prev = stats.get(tx.categoryId)
      const txDate = tx.date ?? ''
      if (!prev) {
        stats.set(tx.categoryId, { count: 1, lastDate: txDate })
      } else {
        prev.count += 1
        if (txDate > prev.lastDate) prev.lastDate = txDate
      }
    }
    const validIds = new Set(cats.map((c) => c.id))
    return [...stats.entries()]
      .filter(([id]) => validIds.has(id))
      .sort((a, b) => b[1].count - a[1].count || b[1].lastDate.localeCompare(a[1].lastDate))
      .slice(0, 3)
      .map(([id]) => cats.find((c) => c.id === id)!)
      .filter(Boolean)
  }, [transactions, kind, cats, isEdit, linked])
  const category = getCategory(categoryId, customCategories) ?? cats[0]
  const account = activeAccounts.find((a) => a.id === accountId)
  const available =
    account && kind === 'expense'
      ? account.balance + (transaction?.kind === 'expense' && transaction.accountId === account.id ? transaction.amount : 0)
      : Infinity
  const over = kind === 'expense' && amount > 0 && amount > available
  const disabled = saving || amount <= 0 || over || !account

  const pocketLedger = useMemo(() => {
    if (!account || accountPockets.length <= 1) return null
    const baseTxs = transaction ? transactions.filter((t) => t.id !== transaction.id) : transactions
    const baseBalance =
      account.balance +
      (transaction && transaction.accountId === account.id
        ? transaction.kind === 'expense'
          ? transaction.amount
          : transaction.kind === 'income'
            ? -transaction.amount
            : 0
        : 0)
    return computePocketLedger({ ...account, balance: baseBalance }, baseTxs, pockets, pocketTransfers)
  }, [account, accountPockets.length, transactions, transaction, pockets, pocketTransfers])

  const livePocketPreview = useMemo(() => {
    if (!pocketLedger || !selectedPocket || amount <= 0 || over) return null
    const chargedPocket = kind === 'expense' && beneficiaryPocket ? beneficiaryPocket : selectedPocket
    const chargedEntry = pocketLedger.entries[chargedPocket.id]
    if (!chargedEntry) return null

    if (kind === 'expense') {
      const avail = chargedEntry.displayBalance
      if (amount <= avail) {
        if (beneficiaryPocket) {
          return {
            tone: 'info' as const,
            text: `این هزینه از سهم «${beneficiaryPocket.name}» کسر می‌شود (پرداخت‌کننده: ${selectedPocket.name}). مانده جیب ${beneficiaryPocket.name}: ${formatMoney(avail - amount, true)}`,
          }
        }
        return null
      }
      let deficit = amount - avail
      const covers: Array<{ name: string; amount: number }> = []
      const candidates = pocketLedger.orderedPockets
        .filter((p) => p.id !== chargedPocket.id && (pocketLedger.entries[p.id]?.displayBalance ?? 0) > 0)
        .sort((a, b) => {
          if (beneficiaryPocket) {
            if (a.id === selectedPocket.id) return -1
            if (b.id === selectedPocket.id) return 1
          }
          return 0
        })
      for (const c of candidates) {
        if (deficit <= 0) break
        const cAvail = pocketLedger.entries[c.id]?.displayBalance ?? 0
        const take = Math.min(deficit, cAvail)
        if (take > 0) {
          covers.push({ name: c.name, amount: take })
          deficit -= take
        }
      }
      if (covers.length === 0) return null
      const summary = covers.map((c) => `${formatMoney(c.amount, true)} از ${c.name}`).join(' و ')
      return {
        tone: 'warn' as const,
        text: `موجودی «${chargedPocket.name}» صفر می‌شود؛ کسری (${summary}) به‌صورت بدهی به آن جیب ثبت خواهد شد.`,
      }
    }

    // income
    if (chargedEntry.totalOwed > 0) {
      const settleAmt = Math.min(amount, chargedEntry.totalOwed)
      const leftover = amount - settleAmt
      const creditorNames = chargedEntry.owesTo.map((o) => o.name).join('، ')
      return {
        tone: 'settle' as const,
        text:
          leftover > 0
            ? `ابتدا ${formatMoney(settleAmt, true)} بدهی به ${creditorNames} تسویه می‌شود و ${formatMoney(leftover, true)} به موجودی «${chargedPocket.name}» اضافه می‌گردد.`
            : `${formatMoney(settleAmt, true)} از بدهی «${chargedPocket.name}» به ${creditorNames} تسویه می‌شود.`,
      }
    }
    return null
  }, [pocketLedger, selectedPocket, beneficiaryPocket, amount, kind, over, formatMoney])

  function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (event) => {
      const base64 = event.target?.result as string
      setReceiptPhoto(base64)
      notifyUser('رسید پیوست شد')
    }
    reader.readAsDataURL(file)
  }

  function addTag() {
    const clean = tagInput.trim().replace(/^#/, '')
    if (clean && !tags.includes(clean)) {
      setTags([...tags, clean])
      setTagInput('')
    }
  }

  function removeTag(tagToRemove: string) {
    setTags(tags.filter((t) => t !== tagToRemove))
  }

  function switchKind(next: 'expense' | 'income') {
    if (linked || isEdit) return
    setKind(next)
    const nextCats = categoriesFor(next, customCategories)
    if (!nextCats.some((c) => c.id === categoryId)) {
      setCategoryId(nextCats[0]?.id ?? '')
    }
  }

  async function submit() {
    setError(null)
    if (!account) {
      setError('ابتدا یک حساب بساز')
      return
    }
    setSaving(true)
    try {
      const finalPocketId = selectedPocket?.id
      const finalForPocketId = kind === 'expense' && beneficiaryPocket ? beneficiaryPocket.id : undefined
      if (transaction) {
        await updateTransaction(transaction.id, {
          kind,
          amount,
          accountId: account.id,
          categoryId: category?.id ?? cats[0].id,
          note,
          date,
          receiptPhoto,
          tags,
          pocketId: finalPocketId,
          forPocketId: finalForPocketId,
        })
      } else {
        await addQuickEntry({
          kind,
          amount,
          accountId: account.id,
          categoryId: category?.id ?? cats[0].id,
          note,
          date,
          receiptPhoto,
          tags,
          pocketId: finalPocketId,
          forPocketId: finalForPocketId,
          countAsLoan: kind === 'expense' && selectedPocket && !selectedPocket.isOwn && !beneficiaryPocket ? countAsLoan : false,
          repayDebtId: kind === 'income' ? repayDebtId : undefined,
        })
      }
      try {
        localStorage.setItem(LAST_ACCOUNT_KEY, account.id)
      } catch {}
      writeLastPocketForAccount(account.id, finalPocketId)
      onClose()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ثبت نشد'
      setError(message)
      notifyUser(message)
    } finally {
      setSaving(false)
    }
  }

  if (picker === 'category') {
    return (
      <CategoryPicker
        kind={kind}
        cats={cats}
        onClose={() => setPicker(null)}
        onPick={(id) => {
          setCategoryId(id)
          setPicker(null)
        }}
        onCreate={async (name) => {
          const created = await createCategory(kind, name)
          setCategoryId(created.id)
          setPicker(null)
        }}
        onRename={(id, name) => renameCategory(id, name)}
        onDelete={async (id) => {
          await deleteCategory(id)
          if (categoryId === id) setCategoryId(kind === 'expense' ? 'other-exp' : 'other-inc')
        }}
      />
    )
  }

  if (picker === 'account') {
    return (
      <PickerSheet title={kind === 'income' ? 'به حساب' : 'از حساب'} onClose={() => setPicker(null)}>
        {activeAccounts.length === 0 ? (
          <p className="sheet-sub">حساب فعالی ندارید</p>
        ) : (
          activeAccounts.map((a) => (
            <AccountPickRow
              key={a.id}
              account={a}
              onPick={() => {
                setAccountId(a.id)
                try {
                  localStorage.setItem(LAST_ACCOUNT_KEY, a.id)
                } catch {}
                const nextPockets = (pockets ?? []).filter((p) => p.accountId === a.id && !p.archived)
                const savedPocket = readLastPocketForAccount(a.id)
                const nextMain = nextPockets.find((p) => p.isMain)
                setPocketId(
                  savedPocket && nextPockets.some((p) => p.id === savedPocket)
                    ? savedPocket
                    : nextMain?.id ?? nextPockets[0]?.id,
                )
                setForPocketId(undefined)
                setPicker(null)
              }}
            />
          ))
        )}
      </PickerSheet>
    )
  }

  if (picker === 'pocket') {
    return (
      <PickerSheet title={kind === 'income' ? 'به جیب' : 'برداشت از جیب'} onClose={() => setPicker(null)}>
        {accountPockets.map((p) => {
          const entry = pocketLedger?.entries[p.id]
          const sub =
            entry && entry.totalOwed > 0
              ? `موجودی: ${formatMoney(entry.displayBalance, true)} | بدهکار ${formatMoney(entry.totalOwed, true)}`
              : entry && entry.totalReceivable > 0
                ? `موجودی: ${formatMoney(entry.displayBalance, true)} | طلبکار ${formatMoney(entry.totalReceivable, true)}`
                : entry
                  ? `موجودی: ${formatMoney(entry.displayBalance, true)}`
                  : p.isMain
                    ? 'جیب اصلی حساب'
                    : p.isOwn
                      ? 'شخصی'
                      : 'امانی / دیگران'
          return (
            <button
              key={p.id}
              type="button"
              className="option-item lg-light"
              onClick={() => {
                setPocketId(p.id)
                writeLastPocketForAccount(accountId, p.id)
                if (forPocketId === p.id) setForPocketId(undefined)
                setPicker(null)
              }}
            >
              <span className="oico">{p.isMain ? 'اص' : p.isOwn ? 'ج' : 'ام'}</span>
              <div>
                <div className="otitle" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>{p.name}</span>
                  {p.isMain ? <span className="badge">اصلی</span> : null}
                  {!p.isOwn ? <span className="badge" style={{ background: '#ea580c', color: '#fff' }}>امانی</span> : null}
                </div>
                <div className="osub">{sub}</div>
              </div>
            </button>
          )
        })}
      </PickerSheet>
    )
  }

  if (picker === 'forPocket') {
    const others = accountPockets.filter((p) => p.id !== selectedPocket?.id)
    return (
      <PickerSheet title="هزینه برای شخص دیگر" onClose={() => setPicker(null)}>
        <button
          type="button"
          className="option-item lg-light"
          onClick={() => {
            setForPocketId(undefined)
            setPicker(null)
          }}
        >
          <span className="oico">✓</span>
          <div>
            <div className="otitle">برای همین جیب ({selectedPocket?.name ?? 'خودم'})</div>
            <div className="osub">بدون تخصیص به شخص یا جیب دیگر</div>
          </div>
        </button>
        {others.map((p) => {
          const entry = pocketLedger?.entries[p.id]
          return (
            <button
              key={p.id}
              type="button"
              className="option-item lg-light"
              onClick={() => {
                setForPocketId(p.id)
                setPicker(null)
              }}
            >
              <span className="oico">{p.isMain ? 'اص' : p.isOwn ? 'ج' : 'ام'}</span>
              <div>
                <div className="otitle">{p.name}</div>
                <div className="osub">
                  {entry ? `موجودی فعلی: ${formatMoney(entry.displayBalance, true)}` : 'جیب مشترک داخل همین حساب'}
                </div>
              </div>
            </button>
          )
        })}
      </PickerSheet>
    )
  }

  const accountVisual = account ? getAccountVisual(account) : null

  return (
    <WindowPopup
      title={isEdit ? 'ویرایش تراکنش' : 'ثبت سریع تراکنش'}
      subtitle={
        isEdit
          ? kind === 'expense'
            ? 'ویرایش تراکنش هزینه'
            : 'ویرایش تراکنش درآمد'
          : kind === 'expense'
            ? 'ثبت هزینه جدید'
            : 'ثبت درآمد جدید'
      }
      icon={kind === 'expense' ? 'receipt' : 'wallet'}
      iconNode={
        <span className={`qe-head-badge is-${kind}`} aria-hidden="true">
          {kind === 'expense' ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 17 17 7" />
              <path d="M8 7h9v9" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 7 7 17" />
              <path d="M16 17H7V8" />
            </svg>
          )}
        </span>
      }
      isOpen={true}
      onClose={onClose}
      onMinimize={onMinimize}
      defaultWidth={520}
      defaultHeight={630}
      footer={
        <button
          className={`qe-submit-btn is-${kind}${disabled ? ' is-disabled' : ''}`}
          type="button"
          onClick={() => void submit()}
          disabled={disabled}
        >
          {saving ? 'در حال ثبت…' : isEdit ? 'ذخیره تغییرات' : 'تأیید و ثبت'}
        </button>
      }
    >
      <div className="sheet-body-scroll qe-body">
        {/* Vibrant Segmented Mode Toggle (create mode only) */}
        {!isEdit ? (
          <div className={`qe-seg is-${kind}`} role="tablist" aria-label="نوع تراکنش">
            <div className={`qe-seg-thumb${kind === 'income' ? ' is-income' : ''}`} aria-hidden="true" />
            <button
              className={`qe-seg-btn${kind === 'expense' ? ' active is-expense' : ''}`}
              type="button"
              role="tab"
              aria-selected={kind === 'expense'}
              onClick={() => switchKind('expense')}
            >
              هزینه
            </button>
            <button
              className={`qe-seg-btn${kind === 'income' ? ' active is-income' : ''}`}
              type="button"
              role="tab"
              aria-selected={kind === 'income'}
              onClick={() => switchKind('income')}
            >
              درآمد
            </button>
          </div>
        ) : null}

        {/* Mode-Tinted Amount Hero Card */}
        <div className={`qe-amount-card is-${kind}${over ? ' is-over' : ''}`}>
          <AmountField
            variant="hero"
            value={amount}
            onChange={setAmount}
            autoFocus={!coarsePointer}
            caret={kind === 'income' ? 'income' : 'expense'}
            over={over}
          />
        </div>

        {/* One-tap Top 3 Frequent Categories */}
        {topCategories.length > 0 ? (
          <div className="qe-quick-cats" role="group" aria-label="دسته‌بندی‌های پرتکرار">
            <span className="qe-quick-cats-label">پرتکرار:</span>
            <div className="qe-quick-cats-row">
              {topCategories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`qe-quick-cat-chip is-${kind}${categoryId === c.id ? ' is-active' : ''}`}
                  onClick={() => setCategoryId(c.id)}
                >
                  <span aria-hidden="true">{c.icon}</span>
                  <span>{c.name}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {error || over ? (
          <div className="banner error qe-error-banner">
            <span className="bico">⚠️</span>
            <span>{error || 'موجودی حساب کافی نیست'}</span>
          </div>
        ) : null}

        {/* Grouped Dashboard-Style Ledger Card for Core Fields */}
        <div className="qe-group-card">
          <button
            className={`qe-row${linked ? ' is-readonly' : ''}`}
            type="button"
            onClick={() => !linked && setPicker('category')}
            disabled={linked}
          >
            <span className="qe-row-ico tone-amber" aria-hidden="true">
              <span className="qe-row-emoji">{category?.icon ?? '💳'}</span>
            </span>
            <span className="qe-row-body">
              <span className="qe-row-label">دسته‌بندی</span>
              <span className="qe-row-value">{category?.name ?? 'انتخاب کنید'}</span>
            </span>
            {linked ? <span className="readonly-tag">قفل</span> : <span className="qe-row-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>}
          </button>

          <button className="qe-row" type="button" onClick={() => setPicker('account')}>
            {accountVisual ? (
              <span
                className={`qe-row-ico qe-row-brand${accountVisual.logoSrc ? ' is-bank-logo' : ''}`}
                aria-hidden="true"
                style={{
                  background: accountVisual.logoSrc ? '#ffffff' : accountVisual.bg,
                  boxShadow: `0 4px 10px -4px ${accountVisual.shadow}`,
                }}
              >
                {accountVisual.kind === 'wallet' ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
                  </svg>
                ) : accountVisual.logoSrc ? (
                  <img src={accountVisual.logoSrc} alt="" className="bank-logo-img" loading="lazy" />
                ) : (
                  accountVisual.label
                )}
              </span>
            ) : (
              <span className="qe-row-ico tone-teal" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3" />
                </svg>
              </span>
            )}
            <span className="qe-row-body">
              <span className="qe-row-label">{kind === 'income' ? 'به حساب' : 'از حساب'}</span>
              <span className={`qe-row-value${account ? '' : ' is-placeholder'}`}>
                {account?.name ?? 'حسابی انتخاب نشده'}
              </span>
            </span>
            {account ? (
              <span className="qe-row-meta tabular-nums">{formatMoney(account.balance, true)}</span>
            ) : null}
            <span className="qe-row-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
          </button>

          {accountPockets.length > 1 ? (
            <>
              <button className="qe-row" type="button" onClick={() => setPicker('pocket')}>
                <span className="qe-row-ico tone-violet" aria-hidden="true">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
                    <path d="M16 14h2" />
                  </svg>
                </span>
                <span className="qe-row-body">
                  <span className="qe-row-label">{kind === 'income' ? 'واریز به جیب' : 'برداشت از جیب'}</span>
                  <span className="qe-row-value qe-row-value-inline">
                    <span>{selectedPocket?.name ?? 'جیب اصلی'}</span>
                    {selectedPocket?.isMain ? <span className="qe-mini-badge is-main">اصلی</span> : null}
                    {!selectedPocket?.isOwn ? <span className="qe-mini-badge is-trust">امانی</span> : null}
                  </span>
                </span>
                {selectedPocket && pocketLedger?.entries[selectedPocket.id] ? (
                  <span className="qe-row-meta tabular-nums">
                    {formatMoney(pocketLedger.entries[selectedPocket.id].displayBalance, true)}
                  </span>
                ) : null}
                <span className="qe-row-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
              </button>

              {kind === 'expense' ? (
                <button className="qe-row" type="button" onClick={() => setPicker('forPocket')}>
                  <span className="qe-row-ico tone-teal" aria-hidden="true">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="9" cy="7" r="4" />
                      <path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" />
                      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                      <path d="M21 21v-2a4 4 0 0 0-3-3.85" />
                    </svg>
                  </span>
                  <span className="qe-row-body">
                    <span className="qe-row-label">هزینه برای شخص دیگر (اختیاری)</span>
                    <span className={`qe-row-value${beneficiaryPocket ? '' : ' is-placeholder'}`}>
                      {beneficiaryPocket ? beneficiaryPocket.name : `همین جیب (${selectedPocket?.name ?? 'خودم'})`}
                    </span>
                  </span>
                  <span className="qe-row-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
                </button>
              ) : null}
            </>
          ) : null}

          <DateField label="تاریخ ثبت تراکنش" value={date} onChange={setDate} variant="ledger" />

          {/* Request 12: Note input must not be inside a button so spacebar never loses focus */}
          <div className="qe-row is-input">
            <span className="qe-row-ico tone-slate" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <path d="M14 2v6h6M8 13h8M8 17h5" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="qe-note-input">توضیحات و یادداشت</label>
              <input
                id="qe-note-input"
                className="qe-note-input"
                placeholder="توضیح اختیاری (مثلاً: خرید هفتگی)…"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
              />
            </div>
          </div>
        </div>

        {livePocketPreview ? (
          <div className={`pk-live-preview is-${livePocketPreview.tone}`}>
            <span>{livePocketPreview.text}</span>
          </div>
        ) : null}

        {/* Loan toggle: if expense and selected pocket has isOwn=false and is not already auto-synced */}
        {kind === 'expense' && selectedPocket && !selectedPocket.isOwn && !beneficiaryPocket && !selectedPocket.linkedDebtId ? (
          <div className={`qe-toggle-card is-loan${countAsLoan ? ' is-active' : ''}`}>
            <div className="qe-toggle-info">
              <strong>حساب شود قرض از این جیب</strong>
              <small>خرج از پول دیگران؛ به‌عنوان بدهی من به این جیب ثبت می‌شود.</small>
            </div>
            <button
              type="button"
              className={`qe-toggle-pill is-loan${countAsLoan ? ' active' : ''}`}
              onClick={() => setCountAsLoan((v) => !v)}
            >
              {countAsLoan ? 'فعال' : 'غیرفعال'}
            </button>
          </div>
        ) : null}

        {/* Repay toggle: if income and selected pocket has an open loan */}
        {kind === 'income' && openLoans.length > 0 ? (
          <div className={`qe-toggle-card is-repay${repayDebtId ? ' is-active' : ''}`}>
            <div className="qe-toggle-info">
              <strong>بازپرداخت بدهی به این جیب</strong>
              <small>
                مانده طلب این جیب: {formatMoney(openLoans[0].amount - (openLoans[0].repaidAmount || 0), true)}
              </small>
            </div>
            <button
              type="button"
              className={`qe-toggle-pill is-repay${repayDebtId ? ' active' : ''}`}
              onClick={() => setRepayDebtId((v) => (v ? undefined : openLoans[0].id))}
            >
              {repayDebtId ? 'فعال' : 'غیرفعال'}
            </button>
          </div>
        ) : null}

        {/* Grouped Optional Extras Card (Tags & Receipt) */}
        <div className="qe-group-card qe-extras-card">
          <div className="qe-extra-section">
            <div className="qe-extra-head">
              <span className="qe-row-ico tone-teal is-sm" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z" />
                  <path d="M7 7h.01" />
                </svg>
              </span>
              <span className="qe-extra-title">برچسب‌ها</span>
              {tags.length > 0 ? (
                <div className="qe-tag-chips">
                  {tags.map((t) => (
                    <span key={t} className="qe-tag-chip">
                      #{t}
                      <button type="button" onClick={() => removeTag(t)} aria-label={`حذف برچسب ${t}`}>
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="qe-tag-input-row">
              <input
                className="qe-tag-input"
                placeholder="افزودن برچسب (مثلاً سفر، تعمیرات)…"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addTag()
                  }
                }}
              />
              <button type="button" className="qe-inline-btn" onClick={addTag}>
                + افزودن
              </button>
            </div>
          </div>

          <div className="qe-extra-section qe-receipt-row">
            <span className="qe-row-ico tone-violet is-sm" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
                <path d="M8 7h8M8 11h8M8 15h4" />
              </svg>
            </span>
            <div className="qe-receipt-info">
              <span className="qe-extra-title">پیوست رسید یا فاکتور</span>
              {receiptPhoto ? <small>تصویر رسید پیوست شد</small> : null}
            </div>
            {receiptPhoto ? (
              <div className="qe-receipt-actions">
                <img src={receiptPhoto} alt="رسید" className="qe-receipt-thumb" />
                <button
                  type="button"
                  className="qe-inline-btn is-danger"
                  onClick={() => setReceiptPhoto(undefined)}
                >
                  حذف
                </button>
              </div>
            ) : null}
            <label className="qe-inline-btn is-file">
              {receiptPhoto ? 'تغییر' : 'انتخاب تصویر'}
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoUpload}
                style={{ display: 'none' }}
              />
            </label>
          </div>
        </div>
      </div>
    </WindowPopup>
  )
}

function CategoryPicker({
  kind,
  cats,
  onClose,
  onPick,
  onCreate,
  onRename,
  onDelete,
}: {
  kind: 'expense' | 'income'
  cats: Category[]
  onClose: () => void
  onPick: (id: string) => void
  onCreate: (name: string) => Promise<void>
  onRename: (id: string, name: string) => Promise<void>
  onDelete: (id: string) => Promise<void>
}) {
  const [draft, setDraft] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function add() {
    setError(null)
    try {
      await onCreate(draft)
      setDraft('')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'دسته ساخته نشد'
      setError(message)
      notifyUser(message)
    }
  }

  return (
    <PickerSheet title="دسته‌بندی" onClose={onClose}>
      {error ? <p className="sheet-sub">{error}</p> : null}
      {cats.map((c) => {
        const renameable = canRenameCategory(c.id)
        const deletable = canDeleteCategory(c.id)
        const isEditing = editingId === c.id
        const commitRename = () => {
          void onRename(c.id, editName)
            .then(() => {
              setEditingId(null)
              setError(null)
            })
            .catch((err) => {
              const message = err instanceof Error ? err.message : 'نام ذخیره نشد'
              setError(message)
              notifyUser(message)
            })
        }
        return (
          <div key={c.id} className="option-item lg-light cat-option">
            <button
              type="button"
              className="cat-pick"
              onClick={() => {
                if (!isEditing) onPick(c.id)
              }}
            >
              <span className="oico">{c.icon}</span>
              {isEditing ? (
                <input
                  className="field-input"
                  value={editName}
                  autoFocus
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setEditName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      commitRename()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setEditingId(null)
                      setError(null)
                    }
                  }}
                />
              ) : (
                <div className="otitle">{c.name}</div>
              )}
            </button>
            {renameable || deletable ? (
              <span className="cat-actions">
                {isEditing ? (
                  <>
                    <button
                      type="button"
                      className="cat-mini"
                      onClick={(e) => {
                        e.stopPropagation()
                        commitRename()
                      }}
                    >
                      ذخیره
                    </button>
                    <button
                      type="button"
                      className="cat-mini"
                      onClick={(e) => {
                        e.stopPropagation()
                        setEditingId(null)
                        setError(null)
                      }}
                    >
                      انصراف
                    </button>
                  </>
                ) : (
                  <>
                    {renameable ? (
                      <button
                        type="button"
                        className="cat-mini"
                        onClick={(e) => {
                          e.stopPropagation()
                          setEditingId(c.id)
                          setEditName(c.name)
                          setError(null)
                        }}
                      >
                        ویرایش
                      </button>
                    ) : null}
                    {deletable ? (
                      <button
                        type="button"
                        className="cat-mini danger"
                        onClick={(e) => {
                          e.stopPropagation()
                          void onDelete(c.id).catch((err) => {
                            const message = err instanceof Error ? err.message : 'حذف نشد'
                            setError(message)
                            notifyUser(message)
                          })
                        }}
                      >
                        حذف
                      </button>
                    ) : null}
                  </>
                )}
              </span>
            ) : null}
          </div>
        )
      })}
      <div className="cat-add">
        <input
          className="field-input"
          placeholder={kind === 'expense' ? 'دسته هزینه جدید' : 'دسته درآمد جدید'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void add()
            }
          }}
        />
        <button className="cat-mini" type="button" onClick={() => void add()}>
          افزودن
        </button>
      </div>
    </PickerSheet>
  )
}

function AccountPickRow({ account, onPick }: { account: Account; onPick: () => void }) {
  const { formatMoney } = useExtras()
  const visual = getAccountVisual(account)
  return (
    <button type="button" className="option-item lg-light" onClick={onPick}>
      <span
        className={`qe-row-ico qe-row-brand${visual.logoSrc ? ' is-bank-logo' : ''}`}
        aria-hidden="true"
        style={{
          background: visual.logoSrc ? '#ffffff' : visual.bg,
          boxShadow: `0 4px 10px -4px ${visual.shadow}`,
        }}
      >
        {visual.kind === 'wallet' ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
          </svg>
        ) : visual.logoSrc ? (
          <img src={visual.logoSrc} alt="" className="bank-logo-img" loading="lazy" />
        ) : (
          visual.label
        )}
      </span>
      <div>
        <div className="otitle">{account.name}</div>
        <div className="osub">{formatMoney(account.balance)}</div>
      </div>
    </button>
  )
}
