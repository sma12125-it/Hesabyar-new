import { useMemo, useState, type CSSProperties } from 'react'
import { showConfirm } from '../components/ConfirmModal'
import { useNavigate, useParams } from 'react-router-dom'
import { AppPageHeader } from '../components/AppPageHeader'
import { useStore } from '../store/Store'
import { TxRow } from '../components/TxRow'
import { useUiActions } from '../components/UiActions'
import { useExtras } from '../store/Extras'
import { notifyUser } from '../lib/sync'
import { toWesternDigits, toFaDigits } from '../lib/money'
import { getCategory } from '../lib/categories'
import { computePocketLedger } from '../lib/balance'
import { getAccountVisual } from '../lib/accountVisual'
import { isoToJalali, toJalaali } from '../lib/jalaali'
import { PocketFormSheet } from '../components/PocketFormSheet'
import { PocketTransferSheet } from '../components/PocketTransferSheet'
import { SwipeRow } from '../components/SwipeRow'
import { WindowPopup } from '../components/WindowPopup'
import { AppIcon } from '../components/AppIcon'
import { isIncomingSharedAsset } from '../lib/userShare'
import { formatCardBankLabel } from '../components/BankCardFace'
import type { Pocket } from '../types'

const OWN_POCKET_COLORS = ['#7c3aed', '#0284c7', '#059669', '#6366f1', '#0891b2']
const TRUST_POCKET_COLORS = ['#ea580c', '#d97706', '#e11d48']

export function AccountDetailPage({
  onScroll,
  onQuickEntry,
  onTransfer,
  onEdit,
  onShare,
}: {
  onScroll: (compact: boolean) => void
  onQuickEntry: () => void
  onTransfer: () => void
  onEdit: () => void
  onShare: () => void
}) {
  const { id } = useParams()
  const navigate = useNavigate()
  const {
    accounts,
    transactions,
    pockets,
    pocketTransfers,
    archiveAccount,
    restoreAccount,
    deletePocket,
    customCategories,
  } = useStore()
  const { cards, formatMoney, unitLabel } = useExtras()
  const actions = useUiActions()
  const [menu, setMenu] = useState(false)
  const [showCard, setShowCard] = useState(false)
  const [search, setSearch] = useState('')
  const [pocketFormOpen, setPocketFormOpen] = useState(false)
  const [editingPocket, setEditingPocket] = useState<Pocket | undefined>(undefined)
  const [pocketTransferOpen, setPocketTransferOpen] = useState(false)
  const [pocketsDashboardOpen, setPocketsDashboardOpen] = useState(false)
  const account = accounts.find((a) => a.id === id)

  const accountPockets = useMemo(() => {
    if (!account) return []
    return (pockets ?? []).filter((p) => p.accountId === account.id && !p.archived)
  }, [account, pockets])

  const pocketLedger = useMemo(() => {
    if (!account) return null
    return computePocketLedger(account, transactions, pockets, pocketTransfers)
  }, [account, transactions, pockets, pocketTransfers])

  const pocketSummary = useMemo(() => {
    const ordered = pocketLedger?.orderedPockets ?? accountPockets
    let ownTotal = 0
    let trustTotal = 0
    let posTotal = 0
    let ownIdx = 0
    let trustIdx = 0
    const rawSegments: { id: string; name: string; amount: number; color: string }[] = []

    for (const p of ordered) {
      const bal = pocketLedger?.entries[p.id]?.displayBalance ?? 0
      if (p.isOwn) ownTotal += bal
      else trustTotal += bal
      const color = p.isMain
        ? '#0d9488'
        : p.isOwn
          ? OWN_POCKET_COLORS[ownIdx++ % OWN_POCKET_COLORS.length]
          : TRUST_POCKET_COLORS[trustIdx++ % TRUST_POCKET_COLORS.length]
      if (bal > 0) {
        posTotal += bal
        rawSegments.push({ id: p.id, name: p.name, amount: bal, color })
      }
    }

    const segments = rawSegments.map((s) => ({
      ...s,
      pct: posTotal > 0 ? Math.round((s.amount / posTotal) * 100) : 0,
    }))

    return { ordered, ownTotal, trustTotal, posTotal, segments }
  }, [accountPockets, pocketLedger])

  const accountTxs = useMemo(() => {
    return transactions.filter((t) => t.accountId === id)
  }, [transactions, id])

  const monthStats = useMemo(() => {
    const today = new Date()
    const now = toJalaali(today.getFullYear(), today.getMonth() + 1, today.getDate())
    let income = 0
    let expense = 0
    let count = 0
    for (const tx of accountTxs) {
      const p = isoToJalali(tx.date)
      if (!p || p.jy !== now.jy || p.jm !== now.jm) continue
      count += 1
      if (tx.kind === 'income' || tx.kind === 'transferIn') income += tx.amount
      else if (tx.kind === 'expense' || tx.kind === 'transferOut') expense += tx.amount
    }
    return { income, expense, net: income - expense, count }
  }, [accountTxs])

  const txs = useMemo(() => {
    const q = toWesternDigits(search.trim().toLowerCase())
    if (!q) return accountTxs
    const cleanQ = q.replace(/[,،\s]/g, '')
    return accountTxs.filter((tx) => {
      const noteMatch = (tx.note || '').toLowerCase().includes(q)
      const amountRialStr = String(tx.amount)
      const amountTomanStr = String(Math.floor(tx.amount / 10))
      const amountMatch =
        cleanQ.length > 0 &&
        !isNaN(Number(cleanQ)) &&
        (amountRialStr.includes(cleanQ) || amountTomanStr.includes(cleanQ))
      const cat = getCategory(tx.categoryId, customCategories)
      const categoryMatch = cat ? cat.name.toLowerCase().includes(q) : false
      const tagsMatch = tx.tags ? tx.tags.some((t) => t.toLowerCase().includes(q)) : false
      return noteMatch || amountMatch || categoryMatch || tagsMatch
    })
  }, [accountTxs, search, customCategories])

  const linkedCard = account?.cardId ? cards.find((c) => c.id === account.cardId) : undefined

  const copyText = (txt: string, label: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(txt)
      notifyUser(`${label} کپی شد`)
    }
  }

  if (!account) {
    return (
      <div className="app-scroll">
        <div className="empty-state lg">
          <h2>حساب پیدا نشد</h2>
          <button className="cta-confirm" type="button" onClick={() => navigate('/accounts')}>
            بازگشت
          </button>
        </div>
      </div>
    )
  }

  const disabled = account.archived
  const visual = getAccountVisual(account)
  const clsLabel =
    account.classification === 'credit'
      ? 'اعتباری'
      : account.classification === 'investment'
        ? 'سرمایه'
        : 'نقدی'
  const statusLine = [
    account.type === 'cash' ? 'نقد' : 'بانک',
    clsLabel,
    isIncomingSharedAsset(account) ? 'مشترک' : null,
    account.archived ? 'آرشیو' : 'فعال',
  ]
    .filter(Boolean)
    .join(' | ')

  const headerThemeStyle = {
    '--hy-header-bg': visual.bg,
    '--hy-header-shadow': `0 12px 28px -14px ${visual.shadow}`,
  } as CSSProperties

  return (
    <div
      className="app-scroll acd-page"
      style={headerThemeStyle}
      onScroll={(e) => onScroll(e.currentTarget.scrollTop > 28)}
    >
      {/* Unified Hesabyar Page Header */}
      <AppPageHeader
        title={account.name}
        onBack={() => navigate('/accounts')}
        leadingVisual={
          <span
            className={`acd-title-avatar${visual.logoSrc ? ' is-bank-logo' : ''}`}
            aria-hidden="true"
            style={{
              background: visual.logoSrc ? '#ffffff' : visual.bg,
              boxShadow: `0 4px 10px -3px ${visual.shadow}`,
            }}
          >
            {visual.kind === 'wallet' ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
              </svg>
            ) : visual.logoSrc ? (
              <img src={visual.logoSrc} alt="" className="bank-logo-img" />
            ) : (
              visual.label
            )}
          </span>
        }
        actions={
          <button
            className="hy-app-icon-btn"
            type="button"
            onClick={() => setMenu((v) => !v)}
            aria-label="گزینه‌ها"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="12" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="19" cy="12" r="2" />
            </svg>
          </button>
        }
      />

      {menu ? (
        <>
          <div className="acd-menu-scrim" onClick={() => setMenu(false)} aria-hidden="true" />
          <div className="menu-card lg acd-menu" role="menu">
            {!disabled ? (
              <button
                type="button"
                className="acd-menu-item"
                role="menuitem"
                onClick={() => {
                  setMenu(false)
                  setEditingPocket(undefined)
                  setPocketFormOpen(true)
                }}
              >
                <span className="acd-menu-ico tone-violet" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
                    <path d="M16 14h2" />
                  </svg>
                </span>
                <span>جیب‌ها</span>
              </button>
            ) : null}
            <button
              type="button"
              className="acd-menu-item"
              role="menuitem"
              onClick={() => {
                setMenu(false)
                onShare()
              }}
            >
              <span className="acd-menu-ico tone-emerald" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </span>
              <span>اشتراک</span>
            </button>
            <button
              type="button"
              className="acd-menu-item"
              role="menuitem"
              onClick={() => {
                setMenu(false)
                onEdit()
              }}
            >
              <span className="acd-menu-ico tone-amber" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                </svg>
              </span>
              <span>ویرایش حساب</span>
            </button>

            <div className="acd-menu-sep" aria-hidden="true" />

            {account.archived ? (
              <button
                type="button"
                className="acd-menu-item"
                role="menuitem"
                onClick={() => {
                  setMenu(false)
                  void restoreAccount(account.id)
                }}
              >
                <span className="acd-menu-ico tone-teal" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                    <path d="M3 3v5h5" />
                  </svg>
                </span>
                <span>بازگردانی از آرشیو</span>
              </button>
            ) : (
              <button
                type="button"
                className="acd-menu-item"
                role="menuitem"
                onClick={() => {
                  setMenu(false)
                  void archiveAccount(account.id)
                }}
              >
                <span className="acd-menu-ico tone-slate" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <rect width="20" height="5" x="2" y="3" rx="1" />
                    <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" />
                    <path d="M10 12h4" />
                  </svg>
                </span>
                <span>آرشیو حساب</span>
              </button>
            )}
            <button
              type="button"
              className="acd-menu-item is-danger"
              role="menuitem"
              onClick={() => {
                setMenu(false)
                actions?.deleteAccount(account.id)
              }}
            >
              <span className="acd-menu-ico tone-red" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 6h18" />
                  <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                  <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                </svg>
              </span>
              <span>حذف حساب</span>
            </button>
          </div>
        </>
      ) : null}

      {account.archived ? (
        <div className="banner archive">
          <span className="bico">📦</span>
          <span>این حساب آرشیو شده است — فقط مشاهده</span>
        </div>
      ) : null}

      {/* Vibrant Branded Balance Hero Card */}
      <section
        className="acd-hero"
        style={{ background: visual.bg, boxShadow: `0 16px 32px -14px ${visual.shadow}` }}
      >
        <div className="acd-hero-top">
          <span className="acd-hero-label">موجودی حساب</span>
          <span className="acd-hero-status">{statusLine}</span>
        </div>

        <div className="acd-hero-amount">
          <span>{formatMoney(account.balance, false)}</span>
          <small>{unitLabel}</small>
        </div>

        {/* Monthly Flow Strip inside Hero — green/red highlights without +/- signs */}
        <div className="acd-hero-stats">
          <div className="acd-hero-stat">
            <span>ورودی این ماه</span>
            <strong className="acd-stat-pill is-income">{formatMoney(monthStats.income, false)}</strong>
          </div>
          <div className="acd-hero-stat-sep" aria-hidden="true" />
          <div className="acd-hero-stat">
            <span>خروجی این ماه</span>
            <strong className="acd-stat-pill is-expense">{formatMoney(monthStats.expense, false)}</strong>
          </div>
          <div className="acd-hero-stat-sep" aria-hidden="true" />
          <div className="acd-hero-stat is-count">
            <span>تراکنش‌های ماه</span>
            <strong>{toFaDigits(monthStats.count)}</strong>
          </div>
        </div>
      </section>

      {/* Crisp Primary Quick Actions — Register & Transfer only */}
      <div className="acd-actions is-two">
        <button
          className={`acd-action tone-teal${disabled ? ' disabled' : ''}`}
          type="button"
          disabled={disabled}
          onClick={onQuickEntry}
        >
          <span className="acd-action-ico" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </span>
          <span>ثبت تراکنش</span>
        </button>

        <button
          className={`acd-action tone-blue${disabled ? ' disabled' : ''}`}
          type="button"
          disabled={disabled}
          onClick={onTransfer}
        >
          <span className="acd-action-ico" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 3 21 7 17 11" />
              <path d="M3 7h18" />
              <path d="M7 21 3 17 7 13" />
              <path d="M21 17H3" />
            </svg>
          </span>
          <span>انتقال وجه</span>
        </button>
      </div>

      {/* Collapsible Linked Bank Card — keeps transactions visible above the fold on mobile */}
      {linkedCard ? (
        <div className="acd-card-accordion">
          <button
            type="button"
            className={`acd-card-toggle${showCard ? ' is-open' : ''}`}
            onClick={() => setShowCard((v) => !v)}
            aria-expanded={showCard}
          >
            <span
              className="acd-card-toggle-chip"
              aria-hidden="true"
              style={{ background: linkedCard.color || visual.bg }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="5" width="20" height="14" rx="2.5" />
                <path d="M2 10h20" />
              </svg>
            </span>
            <span className="acd-card-toggle-text">
              <strong>{showCard ? 'بستن مشخصات کارت' : 'مشاهده مشخصات کارت'}</strong>
              {linkedCard.pan ? (
                <small dir="ltr">•••• {toFaDigits(linkedCard.pan.replace(/\s+/g, '').slice(-4))}</small>
              ) : null}
            </span>
            <svg
              className="acd-card-toggle-chev"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>

          {showCard ? (
            <section
              className="acd-linked-card is-revealed"
              style={{
                background: linkedCard.color || visual.bg,
              }}
            >
              <div className="acd-card-top">
                <span className="acd-card-bank">{formatCardBankLabel(linkedCard.bankName, linkedCard.title) || account.name}</span>
                <span className="acd-card-holder">{linkedCard.holder}</span>
              </div>
              {linkedCard.pan ? (
                <div className="acd-card-pan">
                  {linkedCard.pan.replace(/\s+/g, '').replace(/(\d{4})/g, '$1 ').trim()}
                </div>
              ) : null}
              <div className="acd-card-actions">
                {linkedCard.pan ? (
                  <button
                    type="button"
                    className="acd-card-copy-btn"
                    onClick={() => copyText(linkedCard.pan, 'شماره کارت')}
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect width="14" height="14" x="8" y="8" rx="2" />
                      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                    </svg>
                    <span>کپی شماره کارت</span>
                  </button>
                ) : null}
                {linkedCard.sheba ? (
                  <button
                    type="button"
                    className="acd-card-copy-btn"
                    onClick={() => copyText(linkedCard.sheba, 'شماره شبا')}
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect width="14" height="14" x="8" y="8" rx="2" />
                      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                    </svg>
                    <span>کپی شبا</span>
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>
      ) : null}

      {/* Pockets Section — Single compact action when <=1 pocket, dashboard trigger when >1 */}
      <section className="acd-section">
        {accountPockets.length <= 1 ? (
          <button
            type="button"
            className="acd-pocket-empty is-compact is-clickable"
            onClick={() => {
              if (!disabled) {
                setEditingPocket(undefined)
                setPocketFormOpen(true)
              }
            }}
            disabled={disabled}
          >
            <div className="acd-pocket-empty-ico" aria-hidden="true">
              <AppIcon name="wallet" size={17} strokeWidth={2.1} />
            </div>
            <div className="acd-pocket-trigger-body">
              <span className="acd-pocket-compact-label">
                {accountPockets.length === 0 ? 'جیب‌ها' : 'افزودن جیب جدید'}
              </span>
              <span className="acd-pocket-trigger-sub">
                تقسیم موجودی این حساب به چند جیب
              </span>
            </div>
            <span className="qe-row-chev" aria-hidden="true">‹</span>
          </button>
        ) : (
          <button
            type="button"
            className="acd-pocket-empty is-clickable acd-pocket-trigger"
            onClick={() => setPocketsDashboardOpen(true)}
          >
            <div className="acd-pocket-empty-ico is-dashboard" aria-hidden="true">
              <AppIcon name="pieChart" size={18} strokeWidth={2.1} />
            </div>
            <div className="acd-pocket-trigger-body">
              <div className="acd-pocket-trigger-title-row">
                <span className="acd-pocket-compact-label">مشاهده وضعیت جیب‌ها</span>
                <span className="acd-section-count">{toFaDigits(accountPockets.length)} جیب</span>
              </div>
              <span
                className={`acd-pocket-trigger-sub${
                  pocketLedger && pocketLedger.obligations.length > 0 ? ' is-warn' : ''
                }`}
              >
                {pocketLedger && pocketLedger.obligations.length > 0
                  ? `${toFaDigits(pocketLedger.obligations.length)} تعهد داخلی فعال · مشاهده داشبورد`
                  : 'داشبورد، توزیع موجودی و انتقال بین جیب‌ها'}
              </span>
            </div>
            <span className="qe-row-chev" aria-hidden="true">‹</span>
          </button>
        )}
      </section>

      {/* Transactions Section — Grouped Dashboard-Style Ledger Card */}
      <section className="acd-section">
        <div className="acd-section-head">
          <div className="acd-section-title">
            <h2>{account.archived ? 'آخرین تراکنش‌ها' : 'تراکنش‌ها'}</h2>
          </div>
          {txs.length > 0 ? (
            <span className="acd-section-count">{toFaDigits(txs.length)} مورد</span>
          ) : null}
        </div>

        <div className="acd-search-wrap">
          <svg
            className="acd-search-ico"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            className="acd-search-input"
            placeholder="جستجو در شرح، مبلغ یا دسته…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search ? (
            <button
              type="button"
              className="acd-search-clear"
              onClick={() => setSearch('')}
              aria-label="پاک کردن جستجو"
            >
              ✕
            </button>
          ) : null}
        </div>

        {txs.length === 0 ? (
          <div className="empty-state acc-empty">
            <div className="acc-empty-icon" aria-hidden="true">🧾</div>
            <h3>{search ? 'تراکنشی مطابق جستجو یافت نشد' : 'تراکنشی روی این حساب ثبت نشده'}</h3>
          </div>
        ) : (
          <div className="tx-list acd-tx-ledger">
            {txs.map((tx) => (
              <TxRow key={tx.id} tx={tx} accounts={accounts} forAccountId={account.id} />
            ))}
          </div>
        )}
      </section>

      {pocketsDashboardOpen && accountPockets.length > 1 ? (
        <WindowPopup
          isOpen
          onClose={() => setPocketsDashboardOpen(false)}
          title="داشبورد جیب‌ها"
          subtitle={`${account.name} · ${toFaDigits(accountPockets.length)} جیب`}
          iconNode={<AppIcon name="wallet" size={18} />}
          windowId={`pockets-dashboard-${account.id}`}
          defaultWidth={560}
          defaultHeight={620}
        >
          <div className="acd-pk-dash">
            <div className="acd-pk-kpis">
              <div className="acd-pk-kpi">
                <span className="acd-pk-kpi-label">موجودی کل حساب</span>
                <strong className="acd-pk-kpi-val tabular-nums">
                  {formatMoney(account.balance, false)}
                  <small> {unitLabel}</small>
                </strong>
              </div>
              <div className="acd-pk-kpi">
                <span className="acd-pk-kpi-label">جیب‌های شخصی</span>
                <strong className="acd-pk-kpi-val is-own tabular-nums">
                  {formatMoney(pocketSummary.ownTotal, false)}
                  <small> {unitLabel}</small>
                </strong>
              </div>
              <div className="acd-pk-kpi">
                <span className="acd-pk-kpi-label">جیب‌های امانی</span>
                <strong className="acd-pk-kpi-val is-trust tabular-nums">
                  {formatMoney(pocketSummary.trustTotal, false)}
                  <small> {unitLabel}</small>
                </strong>
              </div>
            </div>

            {pocketSummary.segments.length > 0 ? (
              <div className="acd-pk-dist">
                <div className="acd-pk-dist-bar" role="img" aria-label="توزیع موجودی بین جیب‌ها">
                  {pocketSummary.segments.map((seg) => (
                    <span
                      key={seg.id}
                      className="acd-pk-dist-seg"
                      style={{
                        width: `${Math.max((seg.amount / pocketSummary.posTotal) * 100, 2)}%`,
                        background: seg.color,
                      }}
                      title={`${seg.name}: ${toFaDigits(seg.pct)}٪`}
                    />
                  ))}
                </div>
                <div className="acd-pk-dist-legend">
                  {pocketSummary.segments.map((seg) => (
                    <span key={seg.id} className="acd-pk-legend-item">
                      <span className="acd-pk-legend-dot" style={{ background: seg.color }} />
                      <span className="acd-pk-legend-name">{seg.name}</span>
                      <span className="acd-pk-legend-pct tabular-nums">{toFaDigits(seg.pct)}٪</span>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {!disabled ? (
              <div className="acd-pk-actions">
                <button
                  type="button"
                  className="acd-pk-action-btn is-primary"
                  onClick={() => {
                    setPocketsDashboardOpen(false)
                    setPocketTransferOpen(true)
                  }}
                >
                  <AppIcon name="swap" size={16} />
                  <span>انتقال بین جیب‌ها</span>
                </button>
                <button
                  type="button"
                  className="acd-pk-action-btn"
                  onClick={() => {
                    setPocketsDashboardOpen(false)
                    setEditingPocket(undefined)
                    setPocketFormOpen(true)
                  }}
                >
                  <AppIcon name="plus" size={16} />
                  <span>جیب جدید</span>
                </button>
              </div>
            ) : null}

            <div className="acd-group-card">
              {pocketSummary.ordered.map((p) => {
                const entry = pocketLedger?.entries[p.id]
                const bal = entry?.displayBalance ?? 0
                const owesTo = entry?.owesTo ?? []
                const owedBy = entry?.owedBy ?? []
                const uncov = entry?.uncoveredShortfall ?? 0
                const baseSub = p.isMain
                  ? 'اصلی'
                  : p.isOwn
                    ? 'شخصی'
                    : 'امانی'
                const linkedLabel = p.linkedDebtId
                  ? p.linkedDebtRole === 'borrowed'
                    ? 'متصل به بدهی'
                    : p.linkedDebtRole === 'lent'
                      ? 'متصل به طلب'
                      : 'متصل به تعهدات'
                  : null
                const pocketRow = (
                  <button
                    type="button"
                    className="acd-pocket-row"
                    onClick={() => {
                      setPocketsDashboardOpen(false)
                      navigate(`/accounts/${account.id}/pockets/${p.id}`)
                    }}
                  >
                    <span
                      className={`acd-pocket-ico${p.isMain ? ' is-main' : !p.isOwn ? ' is-trust' : ''}`}
                      aria-hidden="true"
                    >
                      {p.isMain ? 'اص' : p.isOwn ? 'ج' : 'ام'}
                    </span>
                    <span className="acd-pocket-info">
                      <strong>{p.name}</strong>
                      <small className="acd-pocket-meta">
                        <span>{baseSub}</span>
                        {linkedLabel ? (
                          <>
                            <span aria-hidden="true"> | </span>
                            <span className="pk-inline-linked">{linkedLabel}</span>
                          </>
                        ) : null}
                      </small>
                      {owesTo.length > 0 ? (
                        <small className="acd-pocket-rel is-debt">
                          {owesTo.map((o) => `بدهکار ${formatMoney(o.amount, false)} ${unitLabel} به ${o.name}`).join(' | ')}
                        </small>
                      ) : null}
                      {uncov > 0 ? (
                        <small className="acd-pocket-rel is-debt">
                          کسری بدون پوشش: {formatMoney(uncov, true)}
                        </small>
                      ) : null}
                      {owedBy.length > 0 ? (
                        <small className="acd-pocket-rel is-credit">
                          {owedBy.map((o) => `طلبکار ${formatMoney(o.amount, false)} ${unitLabel} از ${o.name}`).join(' | ')}
                        </small>
                      ) : null}
                    </span>
                    <span className={`acd-pocket-bal${bal > 0 ? ' is-pos' : entry && entry.totalOwed > 0 ? ' is-zero-debt' : ''}`}>
                      <span className="tabular-nums">{formatMoney(bal, false)}</span>
                      <small>{unitLabel}</small>
                    </span>
                  </button>
                )

                if (p.isMain) {
                  return <div key={p.id} className="acd-group-row">{pocketRow}</div>
                }

                return (
                  <div key={p.id} className="acd-group-row">
                    <SwipeRow
                      onEdit={() => {
                        setPocketsDashboardOpen(false)
                        setEditingPocket(p)
                        setPocketFormOpen(true)
                      }}
                      onDelete={() => {
                        void showConfirm({
                          title: 'حذف جیب',
                          message: `آیا از حذف جیب «${p.name}» اطمینان دارید؟ تراکنش‌های مرتبط به جیب اصلی نسبت داده می‌شوند.`,
                          confirmLabel: 'حذف جیب',
                          tone: 'danger',
                        }).then((ok) => {
                          if (!ok) return
                          void deletePocket(p.id)
                          notifyUser(`جیب «${p.name}» با موفقیت حذف شد`)
                        })
                      }}
                    >
                      {pocketRow}
                    </SwipeRow>
                  </div>
                )
              })}
              {pocketLedger && pocketLedger.obligations.length > 0 ? (
                <div className="acd-pocket-summary-note">
                  جمع موجودی نمایشی جیب‌ها برابر موجودی واقعی حساب ({formatMoney(account.balance, true)}) است.
                </div>
              ) : null}
            </div>
          </div>
        </WindowPopup>
      ) : null}

      {pocketFormOpen ? (
        <PocketFormSheet
          accountId={account.id}
          pocket={editingPocket}
          onClose={() => {
            setPocketFormOpen(false)
            setEditingPocket(undefined)
          }}
        />
      ) : null}

      {pocketTransferOpen ? (
        <PocketTransferSheet
          accountId={account.id}
          onClose={() => setPocketTransferOpen(false)}
        />
      ) : null}
    </div>
  )
}
