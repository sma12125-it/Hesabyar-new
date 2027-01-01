import { useMemo, useState } from 'react'
import { todayIso } from '../lib/iso'
import { useScrollFocusedIntoView } from '../lib/keyboardInset'
import { notifyUser } from '../lib/sync'
import { getAccountVisual } from '../lib/accountVisual'
import { computePocketLedger } from '../lib/balance'
import { useStore } from '../store/Store'
import { useExtras } from '../store/Extras'
import { AmountField } from './AmountField'
import { DateField } from './DateField'
import { PickerSheet } from './PickerSheet'
import { WindowPopup } from './WindowPopup'
import { AppIcon } from './AppIcon'
import type { Account } from '../types'

export function TransferSheet({
  presetFromId,
  totalBalance: _totalBalance,
  transferId,
  onClose,
  onMinimize,
}: {
  presetFromId?: string
  totalBalance: number
  transferId?: string
  onClose: () => void
  onMinimize?: () => void
}) {
  const { activeAccounts, pockets, pocketTransfers, addTransfer, updateTransaction, transactions } = useStore()
  const { formatMoney } = useExtras()
  const existingOut = transferId
    ? transactions.find((t) => t.transferId === transferId && t.kind === 'transferOut')
    : undefined
  const existingIn = transferId
    ? transactions.find((t) => t.transferId === transferId && t.kind === 'transferIn')
    : undefined
  const [fromId, setFromId] = useState(existingOut?.accountId ?? presetFromId ?? activeAccounts[0]?.id ?? '')
  const [toId, setToId] = useState(
    () =>
      existingIn?.accountId ??
      activeAccounts.find((a) => a.id !== (existingOut?.accountId ?? presetFromId ?? activeAccounts[0]?.id))?.id ??
      '',
  )

  const fromPockets = useMemo(
    () => (pockets ?? []).filter((p) => p.accountId === fromId && !p.archived),
    [pockets, fromId],
  )
  const toPockets = useMemo(
    () => (pockets ?? []).filter((p) => p.accountId === toId && !p.archived),
    [pockets, toId],
  )

  const [fromPocketId, setFromPocketId] = useState<string | undefined>(existingOut?.pocketId)
  const [toPocketId, setToPocketId] = useState<string | undefined>(existingIn?.pocketId)

  const fromMainPocket = fromPockets.find((p) => p.isMain)
  const toMainPocket = toPockets.find((p) => p.isMain)
  const fromPocket = fromPockets.find((p) => p.id === fromPocketId) ?? fromMainPocket
  const toPocket = toPockets.find((p) => p.id === toPocketId) ?? toMainPocket

  const [amount, setAmount] = useState(existingOut?.amount ?? 0)
  const [fee, setFee] = useState<number>(0)
  const [hasFee, setHasFee] = useState(false)
  const [note, setNote] = useState(existingOut?.note ?? '')
  const [date, setDate] = useState(() => existingOut?.date ?? todayIso())
  const [picker, setPicker] = useState<'from' | 'to' | 'fromPocket' | 'toPocket' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useScrollFocusedIntoView()
  const coarsePointer = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

  const from = activeAccounts.find((a) => a.id === fromId)
  const to = activeAccounts.find((a) => a.id === toId)
  const fromVisual = from ? getAccountVisual(from) : null
  const toVisual = to ? getAccountVisual(to) : null

  const available = from
    ? from.balance + (existingOut && existingOut.accountId === from.id ? existingOut.amount : 0)
    : 0
  const totalDeduction = amount + (hasFee ? fee : 0)
  const over = Boolean(from && totalDeduction > available)
  const empty = !from || !to || amount <= 0
  const same = Boolean(from && to && from.id === to.id)
  const disabled = saving || empty || over || same

  const fromLedger = useMemo(() => {
    if (!from || fromPockets.length <= 1) return null
    const baseTxs = existingOut
      ? transactions.filter((t) => t.id !== existingOut.id && t.id !== existingIn?.id)
      : transactions
    const baseBal = from.balance + (existingOut && existingOut.accountId === from.id ? existingOut.amount : 0)
    return computePocketLedger({ ...from, balance: baseBal }, baseTxs, pockets, pocketTransfers)
  }, [from, fromPockets.length, existingOut, existingIn, transactions, pockets, pocketTransfers])

  const toLedger = useMemo(() => {
    if (!to || toPockets.length <= 1) return null
    const baseTxs = existingIn
      ? transactions.filter((t) => t.id !== existingOut?.id && t.id !== existingIn.id)
      : transactions
    const baseBal = to.balance - (existingIn && existingIn.accountId === to.id ? existingIn.amount : 0)
    return computePocketLedger({ ...to, balance: baseBal }, baseTxs, pockets, pocketTransfers)
  }, [to, toPockets.length, existingOut, existingIn, transactions, pockets, pocketTransfers])

  const fromPocketPreview = useMemo(() => {
    if (!fromLedger || !fromPocket || amount <= 0 || over) return null
    const entry = fromLedger.entries[fromPocket.id]
    if (!entry) return null
    const avail = entry.displayBalance
    if (amount <= avail) return null

    let deficit = amount - avail
    const covers: Array<{ name: string; amount: number }> = []
    for (const c of fromLedger.orderedPockets) {
      if (deficit <= 0) break
      if (c.id === fromPocket.id) continue
      const cAvail = fromLedger.entries[c.id]?.displayBalance ?? 0
      const take = Math.min(deficit, cAvail)
      if (take > 0) {
        covers.push({ name: c.name, amount: take })
        deficit -= take
      }
    }
    if (covers.length === 0) return null
    const summary = covers.map((c) => `${formatMoney(c.amount, true)} از ${c.name}`).join(' و ')
    return avail === 0
      ? `موجودی «${fromPocket.name}» صفر است؛ انتقال انجام می‌شود و کل مبلغ (${summary}) به‌عنوان بدهی «${fromPocket.name}» ثبت خواهد شد.`
      : `موجودی «${fromPocket.name}» صفر می‌شود؛ کسری (${summary}) به‌عنوان بدهی «${fromPocket.name}» ثبت خواهد شد.`
  }, [fromLedger, fromPocket, amount, over, formatMoney])

  const toPocketPreview = useMemo(() => {
    if (!toLedger || !toPocket || amount <= 0) return null
    const entry = toLedger.entries[toPocket.id]
    if (!entry || entry.totalOwed <= 0) return null
    const settleAmt = Math.min(amount, entry.totalOwed)
    const leftover = amount - settleAmt
    const creditors = entry.owesTo.map((o) => o.name).join('، ')
    return leftover > 0
      ? `ابتدا ${formatMoney(settleAmt, true)} بدهی «${toPocket.name}» به ${creditors} تسویه می‌شود و ${formatMoney(leftover, true)} به موجودی اضافه می‌گردد.`
      : `${formatMoney(settleAmt, true)} از بدهی «${toPocket.name}» به ${creditors} تسویه می‌شود.`
  }, [toLedger, toPocket, amount, formatMoney])

  function swapAccounts() {
    if (!fromId && !toId) return
    const nextFrom = toId
    const nextTo = fromId
    const nextFromPocket = toPocketId
    const nextToPocket = fromPocketId
    setFromId(nextFrom)
    setToId(nextTo)
    setFromPocketId(nextFromPocket)
    setToPocketId(nextToPocket)
    setError(null)
  }

  async function submit() {
    setError(null)
    setSaving(true)
    try {
      if (existingOut) {
        await updateTransaction(existingOut.id, {
          amount,
          fromAccountId: fromId,
          toAccountId: toId,
          note,
          date,
          fromPocketId: fromPocket?.id,
          toPocketId: toPocket?.id,
        })
      } else {
        const transferNote = hasFee && fee > 0 ? `${note ? note + ' | ' : ''}کارمزد: ${formatMoney(fee)}` : note
        await addTransfer({
          amount,
          fromAccountId: fromId,
          toAccountId: toId,
          note: transferNote,
          date,
          fromPocketId: fromPocket?.id,
          toPocketId: toPocket?.id,
        })
      }
      onClose()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'انتقال نشد'
      setError(message)
      notifyUser(message)
    } finally {
      setSaving(false)
    }
  }

  if (picker === 'from' || picker === 'to') {
    const excluding = picker === 'from' ? toId : fromId
    const list = activeAccounts.filter((a) => a.id !== excluding)
    return (
      <PickerSheet title={picker === 'from' ? 'حساب مبدأ' : 'حساب مقصد'} onClose={() => setPicker(null)}>
        {list.length === 0 ? (
          <p className="sheet-sub">حساب فعال دیگری نیست</p>
        ) : (
          list.map((a) => (
            <TransferAccountPickRow
              key={a.id}
              account={a}
              balanceText={formatMoney(a.balance, false)}
              onPick={() => {
                if (picker === 'from') {
                  setFromId(a.id)
                  setFromPocketId(undefined)
                } else {
                  setToId(a.id)
                  setToPocketId(undefined)
                }
                setPicker(null)
              }}
            />
          ))
        )}
      </PickerSheet>
    )
  }

  if (picker === 'fromPocket') {
    return (
      <PickerSheet title="انتخاب جیب مبدأ" onClose={() => setPicker(null)}>
        {fromPockets.map((p) => {
          const entry = fromLedger?.entries[p.id]
          const sub =
            entry && entry.totalOwed > 0
              ? `موجودی: ${formatMoney(entry.displayBalance, true)} | بدهکار ${formatMoney(entry.totalOwed, true)}`
              : entry && entry.displayBalance === 0 && !p.isMain
                ? 'موجودی: ۰ | امکان انتقال با ثبت بدهی به جیب اصلی'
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
                setFromPocketId(p.id)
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

  if (picker === 'toPocket') {
    return (
      <PickerSheet title="انتخاب جیب مقصد" onClose={() => setPicker(null)}>
        {toPockets.map((p) => {
          const entry = toLedger?.entries[p.id]
          const sub =
            entry && entry.totalOwed > 0
              ? `موجودی: ${formatMoney(entry.displayBalance, true)} | بدهکار ${formatMoney(entry.totalOwed, true)}`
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
                setToPocketId(p.id)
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

  return (
    <WindowPopup
      title={existingOut ? 'ویرایش انتقال' : 'انتقال بین حساب‌ها'}
      subtitle="انتقال وجه بین حساب‌های فعال شما"
      icon="transfer"
      iconNode={
        <span className="qe-head-badge is-transfer" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 3l4 4-4 4" />
            <path d="M3 7h18" />
            <path d="M7 21l-4-4 4-4" />
            <path d="M21 17H3" />
          </svg>
        </span>
      }
      isOpen={true}
      onClose={onClose}
      onMinimize={onMinimize}
      defaultWidth={520}
      defaultHeight={620}
      footer={
        <button
          className={`qe-submit-btn is-transfer${disabled ? ' is-disabled' : ''}`}
          type="button"
          disabled={disabled}
          onClick={() => void submit()}
        >
          {saving ? 'در حال انتقال…' : existingOut ? 'ذخیره انتقال' : 'تأیید و انتقال'}
        </button>
      }
    >
      <div className="sheet-body-scroll qe-body">
        {/* Transfer-Tinted Amount Hero Card */}
        <div className={`qe-amount-card is-transfer${over ? ' is-over' : ''}`}>
          <AmountField
            variant="hero"
            value={amount}
            onChange={setAmount}
            autoFocus={!coarsePointer}
            caret="transfer"
            over={over}
            hint="مبلغ انتقال به ریال"
            ariaLabel="مبلغ انتقال به ریال"
          />
        </div>

        {(error || over) && (
          <div className="banner error qe-error-banner">
            <span className="bico">⚠️</span>
            <span>{error || 'مبلغ از موجودی قابل انتقال بیشتر است'}</span>
          </div>
        )}

        {/* Grouped Source <-> Destination Ledger Card */}
        <div className="qe-group-card tr-route-card">
          <button className="qe-row" type="button" onClick={() => setPicker('from')}>
            {fromVisual ? (
              <span
                className="qe-row-ico qe-row-brand"
                aria-hidden="true"
                style={{ background: fromVisual.bg, boxShadow: `0 4px 10px -4px ${fromVisual.shadow}` }}
              >
                {fromVisual.kind === 'wallet' ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
                  </svg>
                ) : (
                  fromVisual.label
                )}
              </span>
            ) : (
              <span className="qe-row-ico tone-blue" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 19V5" />
                  <path d="M5 12l7-7 7 7" />
                </svg>
              </span>
            )}
            <span className="qe-row-body">
              <span className="qe-row-label">از حساب مبدأ</span>
              <span className={`qe-row-value${from ? '' : ' is-placeholder'}`}>
                {from?.name ?? 'انتخاب حساب مبدأ…'}
              </span>
            </span>
            {from ? (
              <span className="qe-row-meta tr-avail-meta">{formatMoney(available, false)}</span>
            ) : null}
            <span className="qe-row-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
          </button>

          {fromPockets.length > 1 ? (
            <button className="qe-row tr-pocket-subrow" type="button" onClick={() => setPicker('fromPocket')}>
              <span className="qe-row-ico tone-violet is-sm" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
                  <path d="M16 14h2" />
                </svg>
              </span>
              <span className="qe-row-body">
                <span className="qe-row-label">از جیب مبدأ</span>
                <span className="qe-row-value qe-row-value-inline">
                  <span>{fromPocket?.name ?? 'جیب اصلی'}</span>
                  {fromPocket?.isMain ? <span className="qe-mini-badge is-main">اصلی</span> : null}
                  {fromPocket && !fromPocket.isOwn ? <span className="qe-mini-badge is-trust">امانی</span> : null}
                </span>
              </span>
              {fromPocket && fromLedger?.entries[fromPocket.id] ? (
                <span className="qe-row-meta tabular-nums">
                  {formatMoney(fromLedger.entries[fromPocket.id].displayBalance, false)}
                </span>
              ) : null}
              <span className="qe-row-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
            </button>
          ) : null}

          <div className="tr-divider-wrap">
            <span className="tr-divider-line" aria-hidden="true" />
            <button
              type="button"
              className="tr-swap-btn"
              onClick={swapAccounts}
              disabled={!from && !to}
              aria-label="جابجایی حساب مبدأ و مقصد"
              title="جابجایی مبدأ و مقصد"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7 4v16" />
                <path d="M3 8l4-4 4 4" />
                <path d="M17 20V4" />
                <path d="M13 16l4 4 4-4" />
              </svg>
            </button>
          </div>

          <button className="qe-row" type="button" onClick={() => setPicker('to')}>
            {toVisual ? (
              <span
                className="qe-row-ico qe-row-brand"
                aria-hidden="true"
                style={{ background: toVisual.bg, boxShadow: `0 4px 10px -4px ${toVisual.shadow}` }}
              >
                {toVisual.kind === 'wallet' ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
                  </svg>
                ) : (
                  toVisual.label
                )}
              </span>
            ) : (
              <span className="qe-row-ico tone-teal" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 5v14" />
                  <path d="M19 12l-7 7-7-7" />
                </svg>
              </span>
            )}
            <span className="qe-row-body">
              <span className="qe-row-label">به حساب مقصد</span>
              <span className={`qe-row-value${to ? '' : ' is-placeholder'}`}>
                {to?.name ?? 'انتخاب حساب مقصد…'}
              </span>
            </span>
            {to ? (
              <span className="qe-row-meta">{formatMoney(to.balance, false)}</span>
            ) : null}
            <span className="qe-row-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
          </button>

          {toPockets.length > 1 ? (
            <button className="qe-row tr-pocket-subrow" type="button" onClick={() => setPicker('toPocket')}>
              <span className="qe-row-ico tone-violet is-sm" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
                  <path d="M16 14h2" />
                </svg>
              </span>
              <span className="qe-row-body">
                <span className="qe-row-label">به جیب مقصد</span>
                <span className="qe-row-value qe-row-value-inline">
                  <span>{toPocket?.name ?? 'جیب اصلی'}</span>
                  {toPocket?.isMain ? <span className="qe-mini-badge is-main">اصلی</span> : null}
                  {toPocket && !toPocket.isOwn ? <span className="qe-mini-badge is-trust">امانی</span> : null}
                </span>
              </span>
              {toPocket && toLedger?.entries[toPocket.id] ? (
                <span className="qe-row-meta tabular-nums">
                  {formatMoney(toLedger.entries[toPocket.id].displayBalance, false)}
                </span>
              ) : null}
              <span className="qe-row-chev" aria-hidden="true"><AppIcon name="chevronLeft" size={16} strokeWidth={2.2} /></span>
            </button>
          ) : null}
        </div>

        {fromPocketPreview ? (
          <div className="pk-live-preview is-warn">
            <span>{fromPocketPreview}</span>
          </div>
        ) : null}
        {toPocketPreview ? (
          <div className="pk-live-preview is-settle">
            <span>{toPocketPreview}</span>
          </div>
        ) : null}

        {/* Grouped Details Ledger Card */}
        <div className="qe-group-card">
          <DateField label="تاریخ انتقال" value={date} onChange={setDate} variant="ledger" />

          <div className="qe-row is-input">
            <span className="qe-row-ico tone-slate" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <path d="M14 2v6h6M8 13h8M8 17h5" />
              </svg>
            </span>
            <div className="qe-row-body">
              <label className="qe-row-label" htmlFor="tr-note-input">توضیحات و یادداشت</label>
              <input
                id="tr-note-input"
                className="qe-note-input"
                placeholder="توضیح اختیاری (مثلاً: شارژ کارت)…"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
              />
            </div>
          </div>

          <div className={`qe-row tr-fee-row${hasFee ? ' is-open' : ''}`}>
            <span className="qe-row-ico tone-amber" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3" />
              </svg>
            </span>
            <div className="qe-row-body">
              <span className="qe-row-value tr-fee-title">کارمزد انتقال بانکی</span>
              <span className="qe-row-label">
                {hasFee && fee > 0 ? `ثبت کارمزد: ${formatMoney(fee)}` : 'در صورت کسر کارمزد فعال کنید'}
              </span>
            </div>
            <button
              type="button"
              className={`qe-toggle-pill is-transfer${hasFee ? ' active' : ''}`}
              onClick={() => {
                setHasFee((v) => !v)
                if (!hasFee && fee === 0) setFee(12000)
              }}
            >
              {hasFee ? 'فعال' : 'ندارد'}
            </button>
          </div>

          {hasFee ? (
            <div className="tr-fee-input-wrap">
              <AmountField
                value={fee}
                onChange={setFee}
                placeholder="مبلغ کارمزد به ریال (مثلاً ۱۲٬۰۰۰)"
                ariaLabel="مبلغ کارمزد به ریال"
                className="tr-fee-field"
              />
            </div>
          ) : null}
        </div>

        {hasFee && fee > 0 && amount > 0 ? (
          <div className="tr-total-strip">
            <span>مجموع کسر از مبدأ</span>
            <strong className="tabular-nums">{formatMoney(totalDeduction, true)}</strong>
          </div>
        ) : null}
      </div>
    </WindowPopup>
  )
}

function TransferAccountPickRow({
  account,
  balanceText,
  onPick,
}: {
  account: Account
  balanceText: string
  onPick: () => void
}) {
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
        <div className="osub">موجودی: {balanceText}</div>
      </div>
    </button>
  )
}
