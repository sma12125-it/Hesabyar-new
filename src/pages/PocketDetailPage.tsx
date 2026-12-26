import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AppPageHeader } from '../components/AppPageHeader'
import { useStore } from '../store/Store'
import { useExtras } from '../store/Extras'
import { TxRow } from '../components/TxRow'
import { PocketFormSheet } from '../components/PocketFormSheet'
import { PocketTransferSheet } from '../components/PocketTransferSheet'
import { ConfirmSheet } from '../components/ConfirmSheet'
import { WindowPopup } from '../components/WindowPopup'
import { computePocketLedger } from '../lib/balance'
import { pocketHasOpenLoan, resolvePocketDebtSyncState } from '../lib/cascade'
import { toFaDigits } from '../lib/money'
import { formatRelativeFromIso } from '../lib/dates'
import { notifyUser } from '../lib/sync'
import type { PocketDebtRole } from '../types'

export function PocketDetailPage({
  onScroll,
}: {
  onScroll?: (compact: boolean) => void
}) {
  const { accountId, pocketId } = useParams()
  const navigate = useNavigate()
  const {
    accounts,
    transactions,
    pockets,
    pocketTransfers,
    deletePocket,
    deletePocketTransfer,
    updatePocket,
    convertPocketToDebt,
    linkPocketToDebt,
    unlinkPocketDebt,
  } = useStore()
  const { debts, formatMoney, unitLabel } = useExtras()

  const [formOpen, setFormOpen] = useState(false)
  const [transferOpen, setTransferOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  // Convert / Link debt modals
  const [convertOpen, setConvertOpen] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [debtRole, setDebtRole] = useState<PocketDebtRole>('auto')
  const [convertParty, setConvertParty] = useState('')
  const [convertNote, setConvertNote] = useState('')
  const [selectedExistingDebtId, setSelectedExistingDebtId] = useState<string>('')
  const [savingLink, setSavingLink] = useState(false)

  const account = accounts.find((a) => a.id === accountId)
  const pocket = pockets.find((p) => p.id === pocketId && p.accountId === accountId && !p.archived)

  const ledger = useMemo(() => {
    if (!account) return null
    return computePocketLedger(account, transactions, pockets, pocketTransfers)
  }, [account, transactions, pockets, pocketTransfers])

  const entry = pocket && ledger ? ledger.entries[pocket.id] : undefined
  const pocketBalance = entry?.displayBalance ?? 0

  // Include transactions paid from this pocket OR attributed to this pocket via forPocketId
  const pocketTxs = useMemo(() => {
    if (!account || !pocket) return []
    return transactions.filter((tx) => {
      if (tx.accountId !== account.id) return false
      if (tx.forPocketId === pocket.id) return true
      if (tx.pocketId === pocket.id) return true
      if (pocket.isMain && !tx.pocketId && !tx.forPocketId) return true
      return false
    })
  }, [account, pocket, transactions])

  // Internal transfers involving this pocket
  const relatedTransfers = useMemo(() => {
    if (!pocket) return []
    return (pocketTransfers ?? []).filter(
      (tr) => tr.accountId === accountId && (tr.fromPocketId === pocket.id || tr.toPocketId === pocket.id),
    )
  }, [pocketTransfers, accountId, pocket])

  // Linked debt record if connected
  const linkedDebt = useMemo(() => {
    if (!pocket?.linkedDebtId) return undefined
    return (debts ?? []).find((d) => d.id === pocket.linkedDebtId)
  }, [debts, pocket?.linkedDebtId])

  // Available existing debts to link (exclude already linked to another pocket)
  const linkableDebts = useMemo(() => {
    const taken = new Set(
      (pockets ?? [])
        .filter((p) => !p.archived && p.linkedDebtId && p.id !== pocket?.id)
        .map((p) => p.linkedDebtId!),
    )
    return (debts ?? []).filter((d) => !taken.has(d.id))
  }, [debts, pockets, pocket?.id])

  // Legacy open loans created with countAsLoan
  const activeLoans = useMemo(() => {
    if (!pocket) return []
    return (debts ?? []).filter(
      (d) =>
        d.pocketId === pocket.id &&
        d.status === 'active' &&
        !d.autoSyncedFromPocket &&
        d.direction === 'borrowed',
    )
  }, [debts, pocket])

  const totalOpenLoan = useMemo(() => {
    return activeLoans.reduce((sum, d) => sum + Math.max(0, d.amount - (d.repaidAmount || 0)), 0)
  }, [activeLoans])

  if (!account || !pocket || !entry) {
    return (
      <div className="app-scroll">
        <div className="empty-state lg">
          <h2>جیب پیدا نشد</h2>
          <button
            className="cta-confirm"
            type="button"
            onClick={() => navigate(accountId ? `/accounts/${accountId}` : '/accounts')}
          >
            بازگشت به حساب
          </button>
        </div>
      </div>
    )
  }

  const hasOpenLoan = pocketHasOpenLoan(pocket.id, debts)
  const previewSync = resolvePocketDebtSyncState(
    { ...pocket, linkedDebtRole: debtRole, autoSyncDebt: true },
    entry.netDebtPosition,
    debtRole === 'lent' ? 'lent' : 'borrowed',
  )

  const openConvertModal = () => {
    const firstCounterparty = entry.owesTo[0]?.name || entry.owedBy[0]?.name || pocket.name
    setConvertParty(firstCounterparty)
    setConvertNote('')
    setDebtRole('auto')
    setConvertOpen(true)
  }

  const openLinkModal = () => {
    setDebtRole(pocket.linkedDebtRole || 'auto')
    setSelectedExistingDebtId(pocket.linkedDebtId || linkableDebts[0]?.id || '')
    setLinkOpen(true)
  }

  const handleConvertSubmit = async () => {
    setSavingLink(true)
    try {
      await convertPocketToDebt({
        pocketId: pocket.id,
        party: convertParty.trim() || pocket.name,
        role: debtRole,
        note: convertNote.trim() || undefined,
      })
      notifyUser('این جیب به بدهی/طلب متصل و با همگام‌سازی زنده ثبت شد')
      setConvertOpen(false)
    } catch (err) {
      notifyUser(err instanceof Error ? err.message : 'ثبت انجام نشد')
    } finally {
      setSavingLink(false)
    }
  }

  const handleLinkSubmit = async () => {
    if (!selectedExistingDebtId) {
      notifyUser('یک مورد بدهی یا طلب را انتخاب کنید')
      return
    }
    setSavingLink(true)
    try {
      await linkPocketToDebt({
        pocketId: pocket.id,
        debtId: selectedExistingDebtId,
        role: debtRole,
      })
      notifyUser('اتصال زنده به بدهی/طلب برقرار و مبلغ همگام شد')
      setLinkOpen(false)
    } catch (err) {
      notifyUser(err instanceof Error ? err.message : 'اتصال انجام نشد')
    } finally {
      setSavingLink(false)
    }
  }

  const roleLabel = (role: PocketDebtRole) =>
    role === 'borrowed' ? 'بدهی من' : role === 'lent' ? 'طلب من' : 'خودکار'

  return (
    <div className="app-scroll" onScroll={(e) => onScroll?.(e.currentTarget.scrollTop > 28)}>
      {/* Unified Hesabyar Page Header */}
      <AppPageHeader
        title={pocket.name}
        subtitle={account.name}
        onBack={() => navigate(`/accounts/${account.id}`)}
        actions={
          <button
            className="hy-app-icon-btn"
            type="button"
            onClick={() => setFormOpen(true)}
            aria-label="ویرایش جیب"
            title="ویرایش جیب"
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
            </svg>
          </button>
        }
      />

      {/* Modern Tonal Hero Balance Card */}
      <section className={`pkd-hero-card${pocket.isMain ? ' is-main' : ' is-sub'}`} aria-label="موجودی جیب">
        <div className="pkd-hero-top">
          <span className="pkd-hero-ico" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
              <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
            </svg>
          </span>
          <div className="pkd-hero-meta-top">
            <span className="pkd-hero-label">موجودی قابل خرج</span>
            <span className="pkd-hero-sub">
              {pocket.isMain ? 'جیب اصلی' : 'جیب فرعی'}
              {pocket.openingBalance > 0 ? ` · اولیه: ${formatMoney(pocket.openingBalance, true)}` : ''}
            </span>
          </div>
          <span
            className={`pkd-hero-state${
              entry.owesTo.length === 0 && entry.owedBy.length === 0 && entry.uncoveredShortfall === 0
                ? ' is-clear'
                : entry.netDebtPosition < 0
                  ? ' is-debt'
                  : ' is-credit'
            }`}
          >
            {entry.owesTo.length === 0 && entry.owedBy.length === 0 && entry.uncoveredShortfall === 0
              ? 'تسویه'
              : entry.netDebtPosition < 0
                ? 'بدهکار'
                : 'طلبکار'}
          </span>
        </div>

        <div className="pkd-hero-amount">
          <strong className="tabular-nums">{formatMoney(pocketBalance, false)}</strong>
          <span>{unitLabel}</span>
        </div>
      </section>

      {/* Activity Breakdown */}
      <div className="pkd-metrics-grid">
        <div className="pkd-metric-card is-expense">
          <div className="pkd-metric-head">
            <span className="pkd-metric-ico" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 5v14" />
                <path d="m19 12-7 7-7-7" />
              </svg>
            </span>
            <span>جمع هزینه‌ها</span>
          </div>
          <strong className="tabular-nums">{formatMoney(entry.totalExpense, true)}</strong>
        </div>
        <div className="pkd-metric-card is-income">
          <div className="pkd-metric-head">
            <span className="pkd-metric-ico" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 19V5" />
                <path d="m5 12 7-7 7 7" />
              </svg>
            </span>
            <span>جمع واریزها</span>
          </div>
          <strong className="tabular-nums">{formatMoney(entry.totalIncome, true)}</strong>
        </div>
      </div>

      {/* Unified Quick Actions Row */}
      <div className="pkd-actions-grid">
        <button className="pkd-action-btn is-primary" type="button" onClick={() => setTransferOpen(true)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m17 3 4 4-4 4" />
            <path d="M21 7H3" />
            <path d="m7 21-4-4 4-4" />
            <path d="M3 17h18" />
          </svg>
          <span>انتقال بین جیب‌ها</span>
        </button>
        <button className="pkd-action-btn" type="button" onClick={() => setFormOpen(true)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
          </svg>
          <span>ویرایش</span>
        </button>
        {!pocket.isMain ? (
          <button
            className="pkd-action-btn is-danger"
            type="button"
            onClick={() => setConfirmDelete(true)}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 6h18" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
              <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            </svg>
            <span>حذف</span>
          </button>
        ) : null}
      </div>

      {/* Shared Pocket Debt / Credit Status Card */}
      <section className="pkd-status-card" aria-label="وضعیت بدهکاری و طلبکاری">
        <div className="pkd-status-head">
          <h2>وضعیت بدهکاری و طلبکاری</h2>
          {entry.owesTo.length === 0 && entry.owedBy.length === 0 && entry.uncoveredShortfall === 0 ? (
            <span className="pkd-status-tag is-clear">بدون مانده</span>
          ) : entry.netDebtPosition < 0 ? (
            <span className="pkd-status-tag is-debt">بدهکار</span>
          ) : (
            <span className="pkd-status-tag is-credit">طلبکار</span>
          )}
        </div>

        {entry.owesTo.length === 0 && entry.owedBy.length === 0 && entry.uncoveredShortfall === 0 ? (
          <p className="pkd-status-empty">
            در حال حاضر بدهی یا طلب داخلی بین این جیب و سایر جیب‌های حساب وجود ندارد.
          </p>
        ) : (
          <div className="pkd-rel-list">
            {entry.owesTo.map((item) => (
              <div key={`owe-${item.pocketId}`} className="pkd-rel-row is-debt">
                <span>بدهکار به «{item.name}»</span>
                <strong className="tabular-nums">{formatMoney(item.amount, true)}</strong>
              </div>
            ))}
            {entry.uncoveredShortfall > 0 ? (
              <div className="pkd-rel-row is-debt">
                <span>کسری بدون پوشش (موجودی کل حساب کافی نیست)</span>
                <strong className="tabular-nums">{formatMoney(entry.uncoveredShortfall, true)}</strong>
              </div>
            ) : null}
            {entry.owedBy.map((item) => (
              <div key={`cred-${item.pocketId}`} className="pkd-rel-row is-credit">
                <span>طلبکار از «{item.name}»</span>
                <strong className="tabular-nums">{formatMoney(item.amount, true)}</strong>
              </div>
            ))}
            {entry.owesTo.length > 0 ? (
              <p className="pkd-status-hint">
                هر واریز جدید به این جیب ابتدا بدهی بالا را تسویه می‌کند و مازاد آن به موجودی قابل خرج اضافه می‌شود.
              </p>
            ) : null}
          </div>
        )}

        {/* Linked Debt/Credit Sync Controls */}
        <div className="pkd-sync-box">
          {linkedDebt ? (
            <>
              <div className="pkd-sync-head">
                <div>
                  <strong>متصل به: {linkedDebt.party}</strong>
                  <small>
                    {linkedDebt.status === 'settled'
                      ? 'تسویه‌شده'
                      : linkedDebt.direction === 'borrowed'
                        ? 'بدهی من'
                        : 'طلب من'}
                    {' · '}
                    <span className="tabular-nums">
                      {linkedDebt.status === 'settled'
                        ? formatMoney(0, true)
                        : formatMoney(Math.max(0, linkedDebt.amount - (linkedDebt.repaidAmount || 0)), true)}
                    </span>
                    {' · '}
                    همگام‌سازی زنده فعال
                  </small>
                </div>
              </div>

              <div className="pkd-role-row" role="group" aria-label="نقش جیب در بدهی متصل">
                {(['auto', 'borrowed', 'lent'] as PocketDebtRole[]).map((role) => (
                  <button
                    key={role}
                    type="button"
                    className={`pkd-role-btn${(pocket.linkedDebtRole || 'auto') === role ? ' active' : ''}`}
                    onClick={() => {
                      void updatePocket(pocket.id, { linkedDebtRole: role, autoSyncDebt: true }).then(() => {
                        notifyUser(`حالت همگام‌سازی روی «${roleLabel(role)}» تنظیم شد`)
                      })
                    }}
                  >
                    {roleLabel(role)}
                  </button>
                ))}
              </div>

              <div className="pkd-sync-actions">
                <button
                  type="button"
                  className="pkd-btn-secondary"
                  onClick={() => navigate('/installments?tab=debts')}
                >
                  مشاهده در تعهدات
                </button>
                <button
                  type="button"
                  className="pkd-btn-danger"
                  onClick={() => {
                    void unlinkPocketDebt(pocket.id).then(() => {
                      notifyUser('اتصال جیب به بدهی/طلب قطع شد')
                    })
                  }}
                >
                  قطع اتصال
                </button>
              </div>
            </>
          ) : (
            <div className="pkd-sync-actions">
              <button type="button" className="pkd-btn-primary" onClick={openConvertModal}>
                تبدیل به بدهی / طلب
              </button>
              <button type="button" className="pkd-btn-secondary" onClick={openLinkModal}>
                اتصال به بدهی موجود
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Legacy manual loan notice if any */}
      {totalOpenLoan > 0 ? (
        <div className="pkd-legacy-loan">
          <div>
            <strong>قرض دستی ثبت‌شده از این جیب</strong>
            <small>با ثبت درآمد و فعال کردن گزینه بازپرداخت تسویه می‌شود.</small>
          </div>
          <span className="tabular-nums">{formatMoney(totalOpenLoan, true)}</span>
        </div>
      ) : null}

      {/* Internal Transfers */}
      {relatedTransfers.length > 0 ? (
        <div className="pkd-section">
          <div className="section-head">
            <h2>انتقال‌های بین جیب</h2>
            <span className="link">{toFaDigits(relatedTransfers.length)} مورد</span>
          </div>
          <div className="tx-list">
            {relatedTransfers.map((tr) => {
              const isOut = tr.fromPocketId === pocket.id
              const otherId = isOut ? tr.toPocketId : tr.fromPocketId
              const otherPocket = pockets.find((p) => p.id === otherId)
              const otherName = otherPocket ? otherPocket.name : 'جیب دیگر'

              return (
                <div key={tr.id} className="tx-row lg-row pkd-transfer-row">
                  <div className="pkd-transfer-main">
                    <div className="tx-title">{isOut ? `انتقال به ${otherName}` : `دریافت از ${otherName}`}</div>
                    <div className="tx-sub">
                      {formatRelativeFromIso(tr.date)}
                      {tr.note ? ` · ${tr.note}` : ''}
                    </div>
                  </div>
                  <div className="pkd-transfer-end">
                    <div className={`tx-amt ${isOut ? 'expense' : 'income'}`}>
                      <span className="tabular-nums">{formatMoney(tr.amount, false)}</span>
                      <span className="unit">{unitLabel}</span>
                    </div>
                    <button
                      type="button"
                      className="cat-mini danger"
                      onClick={() => {
                        void deletePocketTransfer(tr.id).then(() => {
                          notifyUser('انتقال حذف شد')
                        })
                      }}
                      title="حذف انتقال"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

      {/* Transactions */}
      <div className="pkd-section">
        <div className="section-head">
          <h2>تراکنش‌های این جیب</h2>
          {pocketTxs.length > 0 ? <span className="link">{toFaDigits(pocketTxs.length)} مورد</span> : null}
        </div>

        <div className="tx-list">
          {pocketTxs.length === 0 ? (
            <div className="empty-state lg">
              <h2>تراکنشی روی این جیب ثبت نشده است</h2>
              <p>هنگام ثبت سریع درآمد یا هزینه، این جیب را انتخاب کنید.</p>
            </div>
          ) : (
            pocketTxs.map((tx) => <TxRow key={tx.id} tx={tx} accounts={accounts} forAccountId={account.id} />)
          )}
        </div>
      </div>

      {/* Convert to New Debt Modal */}
      {convertOpen ? (
        <WindowPopup
          title="تبدیل جیب به بدهی / طلب"
          subtitle={`جیب «${pocket.name}» · حساب ${account.name}`}
          isOpen={true}
          onClose={() => setConvertOpen(false)}
          defaultWidth={440}
          defaultHeight={470}
          footer={
            <button
              type="button"
              className={`qe-submit-btn is-violet${savingLink ? ' is-disabled' : ''}`}
              disabled={savingLink}
              onClick={() => void handleConvertSubmit()}
            >
              {savingLink ? 'در حال ثبت…' : 'ایجاد و فعال‌سازی همگام‌سازی زنده'}
            </button>
          }
        >
          <div className="sheet-body-scroll qe-body">
            <div className="pkd-modal-preview">
              <span>وضعیت فعلی همگام‌سازی</span>
              <strong className="tabular-nums">
                {previewSync.isSettled
                  ? 'تسویه‌شده (۰)'
                  : `${previewSync.direction === 'borrowed' ? 'بدهی من' : 'طلب من'}: ${formatMoney(previewSync.amount, true)}`}
              </strong>
            </div>

            <div className="qe-group-card pk-ownership-card">
              <span className="qe-row-label pk-ownership-label">نقش این جیب در بخش بدهی و طلب</span>
              <div className="pkd-role-row is-modal" role="group" aria-label="انتخاب نقش">
                {(['auto', 'borrowed', 'lent'] as PocketDebtRole[]).map((role) => (
                  <button
                    key={role}
                    type="button"
                    className={`pkd-role-btn${debtRole === role ? ' active' : ''}`}
                    onClick={() => setDebtRole(role)}
                  >
                    {roleLabel(role)}
                  </button>
                ))}
              </div>
              <p className="pk-ownership-note">
                در حالت «خودکار»، با تغییر موجودی این جیب، جهت و مبلغ بدهی/طلب به‌صورت هوشمند به‌روزرسانی می‌شود.
              </p>
            </div>

            <div className="qe-group-card">
              <div className="qe-row is-input">
                <div className="qe-row-body">
                  <label className="qe-row-label" htmlFor="pkd-party">نام طرف حساب</label>
                  <input
                    id="pkd-party"
                    className="qe-note-input"
                    value={convertParty}
                    onChange={(e) => setConvertParty(e.target.value)}
                    placeholder="مثلاً: سارا، مادر…"
                  />
                </div>
              </div>
              <div className="qe-row is-input">
                <div className="qe-row-body">
                  <label className="qe-row-label" htmlFor="pkd-note">توضیح (اختیاری)</label>
                  <input
                    id="pkd-note"
                    className="qe-note-input"
                    value={convertNote}
                    onChange={(e) => setConvertNote(e.target.value)}
                    placeholder="مثلاً: تسویه حساب کارت مشترک…"
                  />
                </div>
              </div>
            </div>
          </div>
        </WindowPopup>
      ) : null}

      {/* Link to Existing Debt Modal */}
      {linkOpen ? (
        <WindowPopup
          title="اتصال به بدهی / طلب موجود"
          subtitle={`جیب «${pocket.name}»`}
          isOpen={true}
          onClose={() => setLinkOpen(false)}
          defaultWidth={440}
          defaultHeight={500}
          footer={
            <button
              type="button"
              className={`qe-submit-btn is-violet${savingLink || !selectedExistingDebtId ? ' is-disabled' : ''}`}
              disabled={savingLink || !selectedExistingDebtId}
              onClick={() => void handleLinkSubmit()}
            >
              {savingLink ? 'در حال اتصال…' : 'اتصال و همگام‌سازی مبلغ'}
            </button>
          }
        >
          <div className="sheet-body-scroll qe-body">
            <div className="qe-group-card pk-ownership-card">
              <span className="qe-row-label pk-ownership-label">نقش این جیب</span>
              <div className="pkd-role-row is-modal" role="group" aria-label="انتخاب نقش">
                {(['auto', 'borrowed', 'lent'] as PocketDebtRole[]).map((role) => (
                  <button
                    key={role}
                    type="button"
                    className={`pkd-role-btn${debtRole === role ? ' active' : ''}`}
                    onClick={() => setDebtRole(role)}
                  >
                    {roleLabel(role)}
                  </button>
                ))}
              </div>
            </div>

            {linkableDebts.length === 0 ? (
              <div className="pk-empty-card">
                <strong>بدهی یا طلب فعالی برای اتصال وجود ندارد</strong>
                <p>می‌توانید از گزینه «تبدیل به بدهی / طلب» یک مورد جدید بسازید.</p>
              </div>
            ) : (
              <div className="qe-group-card">
                {linkableDebts.map((d) => {
                  const selected = selectedExistingDebtId === d.id
                  const rem = d.status === 'settled' ? 0 : Math.max(0, d.amount - (d.repaidAmount || 0))
                  return (
                    <button
                      key={d.id}
                      type="button"
                      className={`qe-row pkd-debt-option${selected ? ' is-selected' : ''}`}
                      onClick={() => setSelectedExistingDebtId(d.id)}
                    >
                      <span className="qe-row-body">
                        <span className="qe-row-value">{d.party}</span>
                        <span className="qe-row-label">
                          {d.status === 'settled'
                            ? 'تسویه‌شده'
                            : d.direction === 'borrowed'
                              ? 'بدهی من'
                              : 'طلب من'}
                          {' · '}
                          فعلی: {formatMoney(rem, true)}
                        </span>
                      </span>
                      <span className="pkd-radio-mark" aria-hidden="true">
                        {selected ? '✓' : ''}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}

            {selectedExistingDebtId ? (
              <div className="pk-live-preview is-info">
                <span>
                  پس از اتصال، مبلغ این رکورد فوراً به وضعیت فعلی جیب (
                  {previewSync.isSettled
                    ? 'تسویه‌شده · ۰'
                    : `${previewSync.direction === 'borrowed' ? 'بدهی من' : 'طلب من'} ${formatMoney(previewSync.amount, true)}`}
                  ) همگام می‌شود.
                </span>
              </div>
            ) : null}
          </div>
        </WindowPopup>
      ) : null}

      {/* Edit / Transfer / Delete Sheets */}
      {formOpen ? (
        <PocketFormSheet
          accountId={account.id}
          pocket={pocket}
          onClose={() => setFormOpen(false)}
        />
      ) : null}

      {transferOpen ? (
        <PocketTransferSheet
          accountId={account.id}
          presetFromPocketId={pocket.id}
          onClose={() => setTransferOpen(false)}
        />
      ) : null}

      {confirmDelete ? (
        <ConfirmSheet
          title="حذف جیب؟"
          message={
            hasOpenLoan
              ? 'این جیب دارای بدهی یا طلب متصل است. با حذف جیب، تاریخچه بدهی/طلب حفظ می‌شود و تراکنش‌ها به جیب اصلی حساب منتقل می‌گردند.'
              : 'این جیب بایگانی شده و تمام تراکنش‌ها و مانده موجودی آن به جیب اصلی حساب منتقل می‌گردند. آیا مطمئن هستید؟'
          }
          confirmLabel="حذف و انتقال به جیب اصلی"
          onConfirm={async () => {
            await deletePocket(pocket.id)
            notifyUser('جیب حذف شد و تراکنش‌ها به جیب اصلی منتقل شدند')
            navigate(`/accounts/${account.id}`)
          }}
          onClose={() => setConfirmDelete(false)}
        />
      ) : null}
    </div>
  )
}
