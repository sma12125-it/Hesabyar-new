import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { toFaDigits } from '../lib/money'
import { useStore } from '../store/Store'
import { useExtras } from '../store/Extras'
import { CardFormSheet } from '../components/CardFormSheet'
import { AccountRow } from '../components/TxRow'
import { BankCardFace } from '../components/BankCardFace'
import { CardLegacySyncBanner } from '../components/CardLegacySyncBanner'
import {
  fetchIncomingShares,
  getStableUserId,
  isIncomingSharedAsset,
  respondIncomingShare,
  type IncomingSharedAsset,
} from '../lib/userShare'
import { SharedAssetDetailSheet } from '../components/SharedAssetDetailSheet'
import { notifyUser } from '../lib/sync'
import { usePointerReorder } from '../hooks/usePointerReorder'
import type { Account, AccountClassification, BankCard } from '../types'

type AccountSortMode = 'balance-desc' | 'balance-asc' | 'usage' | 'name' | 'manual'
type CardSortMode = 'default' | 'expiry' | 'name' | 'manual'

export function AccountsPage({
  onScroll,
}: {
  onScroll: (compact: boolean) => void
}) {
  const { accounts, activeAccounts, transactions, addSharedAccount } = useStore()
  const {
    cards,
    formatMoney,
    unlocked,
    vaultConfigured,
    hasRecoverableBackup,
    syncVaultWithAccountPassword,
    deleteCard,
    saveSharedCard,
  } = useExtras()
  const [cardId, setCardId] = useState<string | null | undefined>(undefined)
  const [selectedSharedAsset, setSelectedSharedAsset] = useState<{ kind: 'card' | 'account'; account?: Account; card?: BankCard } | null>(null)
  const [incomingShares, setIncomingShares] = useState<IncomingSharedAsset[]>([])
  const [activeTab, setActiveTab] = useState<AccountClassification>('cash')
  const [subTab, setSubTab] = useState<'accounts' | 'cards'>('accounts')
  const navigate = useNavigate()
  const myUserId = getStableUserId()

  const [revealed, setRevealed] = useState<string | null>(null)

  useEffect(() => {
    if (subTab === 'cards' && !unlocked) {
      void syncVaultWithAccountPassword()
    }
  }, [subTab, unlocked, syncVaultWithAccountPassword])

  // Sorting state for Accounts
  const [accountSort, setAccountSort] = useState<AccountSortMode>('balance-desc')
  const [accountEditingOrder, setAccountEditingOrder] = useState(false)
  const [accountManualOrder, setAccountManualOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('hy_accounts_manual_order')
      return saved ? JSON.parse(saved) : []
    } catch {
      return []
    }
  })

  // Sorting state for Cards
  const [cardSort, setCardSort] = useState<CardSortMode>('default')
  const [cardEditingOrder, setCardEditingOrder] = useState(false)
  const [cardManualOrder, setCardManualOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('hy_cards_manual_order')
      return saved ? JSON.parse(saved) : []
    } catch {
      return []
    }
  })

  useEffect(() => {
    const open = () => setCardId(null)
    window.addEventListener('hy-new-card', open)
    return () => {
      window.removeEventListener('hy-new-card', open)
    }
  }, [])

  const loadIncoming = async () => {
    try {
      const list = await fetchIncomingShares()
      setIncomingShares(list)
    } catch {}
  }

  useEffect(() => {
    void loadIncoming()
    window.addEventListener('hy-share-assets-updated', loadIncoming)
    return () => window.removeEventListener('hy-share-assets-updated', loadIncoming)
  }, [])

  const pendingShares = useMemo(() => {
    const myIdLower = myUserId.trim().toLowerCase()
    return incomingShares.filter((s) => {
      if (s.assetKind !== 'account' && s.assetKind !== 'card') return false
      if (s.status === 'rejected') return false
      const ownerIdLower = (s.ownerUserId || '').trim().toLowerCase()
      if (ownerIdLower && ownerIdLower === myIdLower) return false
      if (s.assetKind === 'account') {
        const alreadyInAccounts = accounts.some(
          (a) => a.shareId === s.id || a.sourceAssetId === s.assetId || a.id === s.assetId,
        )
        if (alreadyInAccounts) return false
      } else {
        const alreadyInCards = cards.some(
          (c) => c.shareId === s.id || c.sourceAssetId === s.assetId || c.id === s.assetId,
        )
        if (alreadyInCards) return false
      }
      return true
    })
  }, [incomingShares, accounts, cards, myUserId])

  // Segregation of accounts by classification
  const cashAccounts = useMemo(
    () => activeAccounts.filter((a) => (a.classification ?? 'cash') === 'cash'),
    [activeAccounts],
  )
  const creditAccounts = useMemo(
    () => activeAccounts.filter((a) => a.classification === 'credit'),
    [activeAccounts],
  )
  const investmentAccounts = useMemo(
    () => activeAccounts.filter((a) => a.classification === 'investment'),
    [activeAccounts],
  )

  const cashTotal = useMemo(() => cashAccounts.reduce((sum, a) => sum + a.balance, 0), [cashAccounts])
  const creditTotal = useMemo(() => creditAccounts.reduce((sum, a) => sum + a.balance, 0), [creditAccounts])
  const investmentTotal = useMemo(
    () => investmentAccounts.reduce((sum, a) => sum + a.balance, 0),
    [investmentAccounts],
  )

  const cashCardsCount = useMemo(
    () => cards.filter((c) => (c.classification ?? 'cash') === 'cash').length,
    [cards],
  )
  const creditCardsCount = useMemo(
    () => cards.filter((c) => c.classification === 'credit').length,
    [cards],
  )
  const investmentCardsCount = useMemo(
    () => cards.filter((c) => c.classification === 'investment').length,
    [cards],
  )

  // Cards segregated by classification
  const currentTabCards = useMemo(() => {
    const list = cards.filter((c) => (c.classification ?? 'cash') === activeTab)
    if (cardSort === 'expiry') {
      return list.slice().sort((a, b) => a.expiry.localeCompare(b.expiry))
    }
    if (cardSort === 'name') {
      return list.slice().sort((a, b) => (a.holder || '').localeCompare(b.holder || ''))
    }
    if (cardSort === 'manual') {
      return list.slice().sort((a, b) => {
        const idxA = cardManualOrder.indexOf(a.id)
        const idxB = cardManualOrder.indexOf(b.id)
        if (idxA === -1 && idxB === -1) return 0
        if (idxA === -1) return 1
        if (idxB === -1) return -1
        return idxA - idxB
      })
    }
    return list
  }, [cards, activeTab, cardSort, cardManualOrder])

  // Count usage per account (number of recorded transactions)
  const accountUsageCount = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const tx of transactions) {
      if (tx.accountId) counts[tx.accountId] = (counts[tx.accountId] || 0) + 1
    }
    return counts
  }, [transactions])

  // Accounts filtered and sorted for current tab
  const currentTabAccounts = useMemo(() => {
    const raw = accounts.filter((a) => {
      const cls = a.classification ?? 'cash'
      return cls === activeTab && !a.archived
    })

    if (accountSort === 'balance-desc') {
      return raw.slice().sort((a, b) => b.balance - a.balance)
    }
    if (accountSort === 'balance-asc') {
      return raw.slice().sort((a, b) => a.balance - b.balance)
    }
    if (accountSort === 'usage') {
      return raw.slice().sort((a, b) => (accountUsageCount[b.id] || 0) - (accountUsageCount[a.id] || 0))
    }
    if (accountSort === 'name') {
      return raw.slice().sort((a, b) => a.name.localeCompare(b.name))
    }
    if (accountSort === 'manual') {
      return raw.slice().sort((a, b) => {
        const idxA = accountManualOrder.indexOf(a.id)
        const idxB = accountManualOrder.indexOf(b.id)
        if (idxA === -1 && idxB === -1) return 0
        if (idxA === -1) return 1
        if (idxB === -1) return -1
        return idxA - idxB
      })
    }
    return raw
  }, [accounts, activeTab, accountSort, accountUsageCount, accountManualOrder])

  const currentTabArchived = useMemo(() => {
    return accounts.filter((a) => {
      const cls = a.classification ?? 'cash'
      return cls === activeTab && a.archived
    })
  }, [accounts, activeTab])

  // Merge manual order across classifications so reordering one tab never clobbers another
  const applyAccountOrder = (nextTabIds: string[]) => {
    setAccountManualOrder((prev) => {
      const tabSet = new Set(nextTabIds)
      const others = prev.filter((id) => !tabSet.has(id))
      const merged = [...nextTabIds, ...others]
      try {
        localStorage.setItem('hy_accounts_manual_order', JSON.stringify(merged))
      } catch {
        /* ignore */
      }
      return merged
    })
  }

  const applyCardOrder = (nextTabIds: string[]) => {
    setCardManualOrder((prev) => {
      const tabSet = new Set(nextTabIds)
      const others = prev.filter((id) => !tabSet.has(id))
      const merged = [...nextTabIds, ...others]
      try {
        localStorage.setItem('hy_cards_manual_order', JSON.stringify(merged))
      } catch {
        /* ignore */
      }
      return merged
    })
  }

  const accountIds = useMemo(() => currentTabAccounts.map((a) => a.id), [currentTabAccounts])
  const cardIds = useMemo(() => currentTabCards.map((c) => c.id), [currentTabCards])

  const enterAccountEditMode = () => {
    if (accountManualOrder.length === 0) {
      applyAccountOrder(currentTabAccounts.map((a) => a.id))
    }
    setAccountSort('manual')
    setAccountEditingOrder(true)
  }

  const enterCardEditMode = () => {
    if (cardManualOrder.length === 0) {
      applyCardOrder(currentTabCards.map((c) => c.id))
    }
    setCardSort('manual')
    setCardEditingOrder(true)
  }

  const accountDrag = usePointerReorder({
    items: accountIds,
    enabled: subTab === 'accounts' && accountEditingOrder && currentTabAccounts.length > 1,
    allowLongPress: subTab === 'accounts' && currentTabAccounts.length > 1,
    onEnterEditMode: enterAccountEditMode,
    onReorder: applyAccountOrder,
  })

  const cardDrag = usePointerReorder({
    items: cardIds,
    enabled: subTab === 'cards' && cardEditingOrder && currentTabCards.length > 1,
    allowLongPress: subTab === 'cards' && currentTabCards.length > 1,
    refreshMetricsOnDragStart: true,
    onEnterEditMode: enterCardEditMode,
    onReorder: applyCardOrder,
  })

  const handleAccountSortChange = (mode: AccountSortMode) => {
    if (mode === 'manual') {
      enterAccountEditMode()
      return
    }
    setAccountEditingOrder(false)
    setAccountSort(mode)
  }

  const handleCardSortChange = (mode: CardSortMode) => {
    if (mode === 'manual') {
      enterCardEditMode()
      return
    }
    setCardEditingOrder(false)
    setCardSort(mode)
  }

  const isCardDraggingAny = cardDrag.dragState !== null

  const classifications: Array<{
    key: AccountClassification
    shortLabel: string
    fullLabel: string
    total: number
    accountCount: number
    cardCount: number
    tone: 'cash' | 'credit' | 'investment'
    emptyIcon: string
  }> = [
    {
      key: 'cash',
      shortLabel: 'نقدی',
      fullLabel: 'نقدی و جاری',
      total: cashTotal,
      accountCount: cashAccounts.length,
      cardCount: cashCardsCount,
      tone: 'cash',
      emptyIcon: '💵',
    },
    {
      key: 'credit',
      shortLabel: 'اعتباری',
      fullLabel: 'اعتباری و خرید',
      total: creditTotal,
      accountCount: creditAccounts.length,
      cardCount: creditCardsCount,
      tone: 'credit',
      emptyIcon: '💳',
    },
    {
      key: 'investment',
      shortLabel: 'سرمایه',
      fullLabel: 'پس‌انداز و سرمایه',
      total: investmentTotal,
      accountCount: investmentAccounts.length,
      cardCount: investmentCardsCount,
      tone: 'investment',
      emptyIcon: '📈',
    },
  ]

  const activeClassMeta = classifications.find((c) => c.key === activeTab) ?? classifications[0]

  const handleCreatePrimary = () => {
    if (subTab === 'accounts') {
      window.dispatchEvent(new CustomEvent('hy-new-account'))
    } else {
      setCardId(null)
    }
  }

  const totalPositiveSum =
    Math.max(0, cashTotal) + Math.max(0, creditTotal) + Math.max(0, investmentTotal)
  const cashPct = totalPositiveSum > 0 ? Math.max(0, (Math.max(0, cashTotal) / totalPositiveSum) * 100) : 0
  const creditPct = totalPositiveSum > 0 ? Math.max(0, (Math.max(0, creditTotal) / totalPositiveSum) * 100) : 0
  const investPct = totalPositiveSum > 0 ? Math.max(0, (Math.max(0, investmentTotal) / totalPositiveSum) * 100) : 0

  return (
    <div
      className={`app-scroll page-accounts acc-tone-${activeTab}`}
      onScroll={(e) => onScroll(e.currentTarget.scrollTop > 28)}
    >
      {/* Single-line Compact Header */}
      <header className="acc-header">
        <div className="acc-header-title">
          <button
            type="button"
            className="icon-btn mobile-only-icon acc-menu-btn"
            onClick={() => window.dispatchEvent(new CustomEvent('hy:open-drawer'))}
            title="منوی ناوبری"
            aria-label="منوی ناوبری"
          >
            ☰
          </button>
          <h1>حساب‌ها</h1>
        </div>

        <button
          type="button"
          className="acc-primary-btn"
          onClick={handleCreatePrimary}
        >
          {subTab === 'accounts' ? '＋ حساب جدید' : '＋ کارت جدید'}
        </button>
      </header>

      {/* Pending Share Invitations */}
      {pendingShares.length > 0 ? (
        <section className="acc-share-banner" aria-label="دعوتنامه‌های اشتراک">
          <div className="acc-share-banner-head">
            <span className="acc-share-banner-title">دعوتنامه اشتراک جدید</span>
            <span className="acc-share-banner-count">{toFaDigits(pendingShares.length)} مورد</span>
          </div>

          <div className="acc-share-list">
            {pendingShares.map((share) => (
              <div key={share.id} className="acc-share-item">
                <div className="acc-share-item-info">
                  <div className="acc-share-item-name">
                    {share.assetKind === 'card' ? 'کارت مشترک: ' : 'حساب مشترک: '}
                    {share.assetName}
                  </div>
                  <div className="acc-share-item-owner">
                    از طرف {share.ownerDisplayName || `کاربر ${share.ownerUserId}`}
                  </div>
                </div>

                <div className="acc-share-item-actions">
                  <button
                    type="button"
                    className="acc-share-accept"
                    onClick={async () => {
                      await respondIncomingShare(share.id, 'accept')
                      const resolvedOwner = share.ownerDisplayName || `کاربر ${share.ownerUserId}`
                      if (share.assetKind === 'account') {
                        await addSharedAccount({
                          id: `shared_${share.id}`,
                          name: `${share.assetName} (مشترک)`,
                          balance: share.assetDetails?.balance ?? 0,
                          accountNumber: share.assetDetails?.accountNumber,
                          shareId: share.id,
                          sourceAssetId: share.assetId,
                          ownerDisplayName: resolvedOwner,
                          ownerUserId: share.ownerUserId,
                          recipientUserId: myUserId,
                        })
                      } else {
                        await saveSharedCard({
                          id: `shared_card_${share.id}`,
                          bankName: `${share.assetName || share.assetDetails?.bankName || 'کارت'} (مشترک)`,
                          holder: share.assetDetails?.holder || resolvedOwner,
                          pan: share.assetDetails?.pan || '',
                          sheba: share.assetDetails?.sheba || '',
                          expiry: share.assetDetails?.expiry || '1406/12',
                          cvv: '***',
                          note: `کارت مشترک از طرف ${resolvedOwner}`,
                          createdAt: Date.now(),
                          classification: 'cash',
                          color: 'linear-gradient(135deg, #059669 0%, #0f172a 100%)',
                          shareId: share.id,
                          sourceAssetId: share.assetId,
                          isShared: true,
                          ownerDisplayName: resolvedOwner,
                          ownerUserId: share.ownerUserId,
                          recipientUserId: myUserId,
                        })
                      }
                      notifyUser(`«${share.assetName}» به لیست شما افزوده شد ✨`)
                      void loadIncoming()
                    }}
                  >
                    تأیید
                  </button>

                  <button
                    type="button"
                    className="acc-share-reject"
                    onClick={async () => {
                      await respondIncomingShare(share.id, 'reject')
                      notifyUser('دعوتنامه رد شد')
                      void loadIncoming()
                    }}
                  >
                    رد
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Unified 3-Column Vibrant Classification Strip */}
      <div className="acc-class-wrap">
        <div className="acc-class-strip" role="tablist" aria-label="طبقه‌بندی حساب‌ها">
          {classifications.map((cls) => {
            const isActive = activeTab === cls.key
            const count = subTab === 'accounts' ? cls.accountCount : cls.cardCount
            return (
              <button
                key={cls.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`acc-class-card tone-${cls.tone}${isActive ? ' active' : ''}`}
                onClick={() => setActiveTab(cls.key)}
              >
                <span className="acc-class-top">
                  <span className="acc-class-label">
                    <span>{cls.shortLabel}</span>
                    <span className="acc-class-count">({toFaDigits(count)})</span>
                  </span>
                  <span className="acc-class-badge" aria-hidden="true">
                    {cls.tone === 'cash' ? (
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="2" y="6" width="20" height="12" rx="2" />
                        <circle cx="12" cy="12" r="2.5" />
                      </svg>
                    ) : cls.tone === 'credit' ? (
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="2" y="5" width="20" height="14" rx="2" />
                        <path d="M2 10h20" />
                      </svg>
                    ) : (
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                        <path d="m22 7-8.5 8.5-5-5L2 17" />
                        <path d="M16 7h6v6" />
                      </svg>
                    )}
                  </span>
                </span>
                <span className="acc-class-total">{formatMoney(cls.total, false)}</span>
                <span className="acc-class-meta">
                  {toFaDigits(cls.accountCount)} حساب · {toFaDigits(cls.cardCount)} کارت
                </span>
              </button>
            )
          })}
        </div>

        {/* Live Color Proportion Bar */}
        {totalPositiveSum > 0 ? (
          <div className="acc-ratio-bar" aria-hidden="true">
            {cashPct > 0 ? <span className="seg-cash" style={{ width: `${cashPct}%` }} /> : null}
            {creditPct > 0 ? <span className="seg-credit" style={{ width: `${creditPct}%` }} /> : null}
            {investPct > 0 ? <span className="seg-investment" style={{ width: `${investPct}%` }} /> : null}
          </div>
        ) : null}
      </div>

      {/* Single Unified Toolbar: Accounts/Cards Switch + Clean Sort Dropdown */}
      <div className="acc-toolbar">
        <div className="acc-subtabs" role="tablist" aria-label="نمایش حساب یا کارت">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'accounts'}
            className={`acc-subtab${subTab === 'accounts' ? ' active' : ''}`}
            onClick={() => setSubTab('accounts')}
          >
            حساب‌ها ({toFaDigits(currentTabAccounts.length)})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'cards'}
            className={`acc-subtab${subTab === 'cards' ? ' active' : ''}`}
            onClick={() => setSubTab('cards')}
          >
            کارت‌ها ({toFaDigits(currentTabCards.length)})
          </button>
        </div>

        <div className="acc-sort-group">
          {subTab === 'accounts' && accountSort === 'manual' && !accountEditingOrder && currentTabAccounts.length > 1 ? (
            <button
              type="button"
              className="acc-reedit-btn"
              onClick={enterAccountEditMode}
              title="ویرایش ترتیب حساب‌ها"
              aria-label="ویرایش ترتیب حساب‌ها"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
              </svg>
            </button>
          ) : null}
          {subTab === 'cards' && cardSort === 'manual' && !cardEditingOrder && currentTabCards.length > 1 ? (
            <button
              type="button"
              className="acc-reedit-btn"
              onClick={enterCardEditMode}
              title="ویرایش ترتیب کارت‌ها"
              aria-label="ویرایش ترتیب کارت‌ها"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
              </svg>
            </button>
          ) : null}

          <label className="acc-sort-control">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 6h18" />
              <path d="M7 12h10" />
              <path d="M10 18h4" />
            </svg>
            {subTab === 'accounts' ? (
              <select
                className="acc-sort-select"
                value={accountSort}
                onChange={(e) => handleAccountSortChange(e.target.value as AccountSortMode)}
                aria-label="مرتب‌سازی حساب‌ها"
              >
                <option value="balance-desc">بیشترین موجودی</option>
                <option value="balance-asc">کمترین موجودی</option>
                <option value="usage">پرکاربردترین</option>
                <option value="name">حروف الفبا</option>
                <option value="manual">جابه‌جایی دستی</option>
              </select>
            ) : (
              <select
                className="acc-sort-select"
                value={cardSort}
                onChange={(e) => handleCardSortChange(e.target.value as CardSortMode)}
                aria-label="مرتب‌سازی کارت‌ها"
              >
                <option value="default">پیش‌فرض</option>
                <option value="expiry">تاریخ انقضا</option>
                <option value="name">نام بانک و دارنده</option>
                <option value="manual">جابه‌جایی دستی</option>
              </select>
            )}
          </label>
        </div>
      </div>

      {/* Sub-tab 1: ACCOUNTS VIEW */}
      {subTab === 'accounts' ? (
        <section aria-label={`حساب‌های ${activeClassMeta.fullLabel}`}>
          {currentTabAccounts.length === 0 ? (
            <div className="empty-state acc-empty">
              <div className="acc-empty-icon" aria-hidden="true">{activeClassMeta.emptyIcon}</div>
              <h3>حسابی در بخش {activeClassMeta.fullLabel} ثبت نشده</h3>
              <p>برای مدیریت دقیق‌تر، حساب جدیدی به این بخش اضافه کنید.</p>
              <button
                type="button"
                className="cta-confirm acc-empty-cta"
                onClick={() => window.dispatchEvent(new CustomEvent('hy-new-account'))}
              >
                ＋ ایجاد حساب جدید
              </button>
            </div>
          ) : (
            <>
              {accountEditingOrder ? (
                <div className="acc-reorder-bar">
                  <span className="acc-reorder-bar-text">
                    حساب‌ها را بکشید و مرتب کنید
                  </span>
                  <button
                    type="button"
                    className="acc-confirm-order-btn"
                    onClick={() => {
                      setAccountEditingOrder(false)
                      notifyUser('ترتیب حساب‌ها ذخیره و قفل شد')
                    }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                    <span>تأیید</span>
                  </button>
                </div>
              ) : null}
              <div
                ref={accountDrag.containerRef}
                className={`acct-list acc-list-compact acc-ledger-card${accountEditingOrder ? ' is-reorder-mode' : ''}`}
              >
                {currentTabAccounts.map((account, idx) => {
                  const isDragging = accountDrag.dragState?.id === account.id
                  const jigglePhase = accountEditingOrder && !isDragging ? ` jiggle-phase-${idx % 3} is-jiggling` : ''
                  const showDropBefore =
                    accountDrag.dragState !== null &&
                    accountDrag.dragState.id !== account.id &&
                    accountDrag.dragState.insertIndex === idx
                  const showDropAfter =
                    accountDrag.dragState !== null &&
                    idx === currentTabAccounts.length - 1 &&
                    accountDrag.dragState.insertIndex === currentTabAccounts.length &&
                    accountDrag.dragState.id !== account.id
                  return (
                    <div key={account.id} className="acc-drag-slot-group">
                      {showDropBefore ? (
                        <div className="acc-drop-slot" aria-hidden="true">رها کنید تا اینجا قرار گیرد</div>
                      ) : null}
                      <div
                        ref={accountDrag.registerItemRef(account.id)}
                        className={`acc-item-wrap${isDragging ? ' is-dragging' : ''}${accountEditingOrder ? ' is-movable' : ''}${jigglePhase}`}
                        onPointerDown={(e) => accountDrag.startLongPressDrag(e, account.id)}
                      >
                        {accountEditingOrder ? (
                          <button
                            type="button"
                            className="hy-drag-handle acc-drag-handle"
                            onPointerDown={(e) => accountDrag.startHandleDrag(e, account.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'ArrowUp') {
                                e.preventDefault()
                                accountDrag.moveByStep(account.id, -1)
                              } else if (e.key === 'ArrowDown') {
                                e.preventDefault()
                                accountDrag.moveByStep(account.id, 1)
                              }
                            }}
                            title="بکشید تا جابه‌جا شود"
                            aria-label={`جابه‌جایی ${account.name}`}
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                              <circle cx="9" cy="6" r="1.8" />
                              <circle cx="15" cy="6" r="1.8" />
                              <circle cx="9" cy="12" r="1.8" />
                              <circle cx="15" cy="12" r="1.8" />
                              <circle cx="9" cy="18" r="1.8" />
                              <circle cx="15" cy="18" r="1.8" />
                            </svg>
                          </button>
                        ) : null}

                        <div className="acc-item-body">
                          <AccountRow
                            account={account}
                            onClick={() => {
                              if (accountDrag.dragState || accountEditingOrder) return
                              navigate(`/accounts/${account.id}`)
                            }}
                          />
                        </div>

                        {isIncomingSharedAsset(account, myUserId) && !accountEditingOrder ? (
                          <button
                            type="button"
                            className="acc-shared-info-btn"
                            onClick={(e) => {
                              e.stopPropagation()
                              setSelectedSharedAsset({ kind: 'account', account })
                            }}
                            title="مشخصات اشتراک"
                            aria-label="مشخصات اشتراک"
                          >
                            اشتراک
                          </button>
                        ) : null}
                      </div>
                      {showDropAfter ? (
                        <div className="acc-drop-slot" aria-hidden="true">رها کنید تا اینجا قرار گیرد</div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </>
          )}

          {currentTabArchived.length > 0 ? (
            <div className="acc-archived-section">
              <div className="section-head">
                <h2>آرشیو ({toFaDigits(currentTabArchived.length)})</h2>
              </div>
              <div className="acct-list acc-list-compact acc-ledger-card">
                {currentTabArchived.map((account) => (
                  <AccountRow
                    key={account.id}
                    account={account}
                    onClick={() => navigate(`/accounts/${account.id}`)}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : (
        /* Sub-tab 2: CARDS VIEW */
        <section aria-label={`کارت‌های ${activeClassMeta.fullLabel}`}>
          {(vaultConfigured && !unlocked) || hasRecoverableBackup ? (
            <CardLegacySyncBanner />
          ) : null}

          {currentTabCards.length === 0 && !((vaultConfigured && !unlocked) || hasRecoverableBackup) ? (
            <div className="empty-state acc-empty">
              <div className="acc-empty-icon" aria-hidden="true">💳</div>
              <h3>کارتی در بخش {activeClassMeta.fullLabel} ذخیره نشده</h3>
              {cards.length > 0 ? (
                <p>شما {toFaDigits(cards.length)} کارت ثبت‌شده در دسته‌های دیگر دارید.</p>
              ) : (
                <p>می‌توانید کارت بانکی شتابی یا اعتباری جدید اضافه کنید.</p>
              )}
              <div className="acc-empty-actions">
                {cards.length > 0 ? (
                  <button
                    type="button"
                    className="acc-secondary-btn"
                    onClick={() => {
                      const firstOther = cards[0]?.classification ?? 'cash'
                      setActiveTab(firstOther)
                    }}
                  >
                    مشاهده کارت‌ها ({toFaDigits(cards.length)})
                  </button>
                ) : null}
                <button
                  type="button"
                  className="cta-confirm acc-empty-cta"
                  onClick={() => setCardId(null)}
                >
                  ＋ ایجاد کارت جدید
                </button>
              </div>
            </div>
          ) : currentTabCards.length > 0 ? (
            <>
              {cardEditingOrder ? (
                <div className="acc-reorder-bar">
                  <span className="acc-reorder-bar-text">
                    {isCardDraggingAny ? 'کارت را در جای دلخواه رها کنید' : 'کارت‌ها را بکشید و مرتب کنید'}
                  </span>
                  <button
                    type="button"
                    className="acc-confirm-order-btn"
                    onClick={() => {
                      setCardEditingOrder(false)
                      notifyUser('ترتیب کارت‌ها ذخیره و قفل شد')
                    }}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                    <span>تأیید</span>
                  </button>
                </div>
              ) : null}
              <div
                ref={cardDrag.containerRef}
                className={`card-gallery${cardEditingOrder ? ' is-reorder-mode' : ''}${isCardDraggingAny ? ' is-cards-compact' : ''}`}
              >
                {currentTabCards.map((card, idx) => {
                  const isDragging = cardDrag.dragState?.id === card.id
                  const jigglePhase = cardEditingOrder && !isDragging && !isCardDraggingAny ? ` jiggle-phase-${idx % 3} is-jiggling` : ''
                  const showDropBefore =
                    cardDrag.dragState !== null &&
                    cardDrag.dragState.id !== card.id &&
                    cardDrag.dragState.insertIndex === idx
                  const showDropAfter =
                    cardDrag.dragState !== null &&
                    idx === currentTabCards.length - 1 &&
                    cardDrag.dragState.insertIndex === currentTabCards.length &&
                    cardDrag.dragState.id !== card.id
                  const last4 = (card.pan || '').replace(/\D/g, '').slice(-4)
                  return (
                    <div key={card.id} className="acc-card-drag-wrap">
                      {showDropBefore ? (
                        <div className="acc-drop-slot is-card" aria-hidden="true">رها کنید تا اینجا قرار گیرد</div>
                      ) : null}
                      <div
                        ref={cardDrag.registerItemRef(card.id)}
                        className={`acc-card-slot${isDragging ? ' is-dragging' : ''}${cardEditingOrder ? ' is-movable' : ''}${jigglePhase}`}
                        onPointerDown={(e) => cardDrag.startLongPressDrag(e, card.id)}
                      >
                        {isCardDraggingAny ? (
                          <div
                            className="acc-slim-card"
                            style={{ background: card.color || 'linear-gradient(135deg, #0d9488 0%, #0f172a 100%)' }}
                          >
                            <span className="acc-slim-card-handle" aria-hidden="true">⋮⋮</span>
                            <span className="acc-slim-card-name">{card.bankName || 'کارت بانکی'}</span>
                            <span className="acc-slim-card-meta">
                              {last4 ? `•••• ${last4}` : card.holder || ''}
                            </span>
                          </div>
                        ) : (
                          <>
                            {cardEditingOrder ? (
                              <button
                                type="button"
                                className="hy-drag-handle widget-drag-handle acc-card-drag-handle"
                                onPointerDown={(e) => cardDrag.startHandleDrag(e, card.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'ArrowUp') {
                                    e.preventDefault()
                                    cardDrag.moveByStep(card.id, -1)
                                  } else if (e.key === 'ArrowDown') {
                                    e.preventDefault()
                                    cardDrag.moveByStep(card.id, 1)
                                  }
                                }}
                                title="بکشید تا جابه‌جا شود"
                                aria-label={`جابه‌جایی کارت ${card.bankName || ''}`}
                              >
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                  <circle cx="9" cy="6" r="1.8" />
                                  <circle cx="15" cy="6" r="1.8" />
                                  <circle cx="9" cy="12" r="1.8" />
                                  <circle cx="15" cy="12" r="1.8" />
                                  <circle cx="9" cy="18" r="1.8" />
                                  <circle cx="15" cy="18" r="1.8" />
                                </svg>
                              </button>
                            ) : null}

                            <BankCardFace card={card} revealed={revealed === card.id} />

                            {card.accountId ? (
                              <div className="plan-meta" style={{ textAlign: 'center' }}>
                                متصل به حساب: {accounts.find((a) => a.id === card.accountId)?.name || 'نامشخص'}
                              </div>
                            ) : null}

                            {!cardEditingOrder ? (
                              <div className="cat-actions" style={{ justifyContent: 'center' }}>
                                <button
                                  className="cat-mini"
                                  type="button"
                                  onClick={() => setRevealed(revealed === card.id ? null : card.id)}
                                >
                                  {revealed === card.id ? 'پوشاندن' : 'نمایش اطلاعات'}
                                </button>
                                {isIncomingSharedAsset(card, myUserId) ? (
                                  <button
                                    className="cat-mini acc-shared-info-btn"
                                    type="button"
                                    onClick={() => setSelectedSharedAsset({ kind: 'card', card })}
                                  >
                                    مشخصات اشتراک
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      className="cat-mini"
                                      type="button"
                                      onClick={() =>
                                        window.dispatchEvent(
                                          new CustomEvent('hy-open-share', {
                                            detail: {
                                              kind: 'card',
                                              item: {
                                                id: card.id,
                                                name: card.bankName || 'کارت بانکی',
                                                bankName: card.bankName,
                                                pan: card.pan,
                                                accountNumber: card.accountNumber,
                                              },
                                            },
                                          }),
                                        )
                                      }
                                    >
                                      اشتراک
                                    </button>
                                    <button className="cat-mini" type="button" onClick={() => setCardId(card.id)}>
                                      ویرایش
                                    </button>
                                    <button
                                      className="cat-mini danger"
                                      type="button"
                                      onClick={() => {
                                        if (confirm('آیا از حذف این کارت اطمینان دارید؟')) {
                                          void deleteCard(card.id)
                                        }
                                      }}
                                    >
                                      حذف
                                    </button>
                                  </>
                                )}
                              </div>
                            ) : null}
                          </>
                        )}
                      </div>
                      {showDropAfter ? (
                        <div className="acc-drop-slot is-card" aria-hidden="true">رها کنید تا اینجا قرار گیرد</div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </>
          ) : null}
        </section>
      )}

      {/* Floating Drag Ghost Preview (matches Dashboard widget drag feel) */}
      {accountDrag.dragState && typeof document !== 'undefined'
        ? (() => {
            const dragged = currentTabAccounts.find((a) => a.id === accountDrag.dragState?.id)
            if (!dragged) return null
            return createPortal(
              <div
                className="acc-drag-ghost"
                style={{
                  width: Math.min(accountDrag.dragState.itemWidth, window.innerWidth - 24),
                  transform: `translate3d(${Math.round(accountDrag.dragState.x - Math.min(accountDrag.dragState.itemWidth, window.innerWidth - 24) / 2)}px, ${Math.round(accountDrag.dragState.y - 32)}px, 0) scale(1.02)`,
                }}
              >
                <span className="acc-drag-ghost-name">{dragged.name}</span>
                <span className="acc-drag-ghost-bal">{formatMoney(dragged.balance, false)}</span>
              </div>,
              document.body,
            )
          })()
        : null}

      {cardDrag.dragState && typeof document !== 'undefined'
        ? (() => {
            const dragged = currentTabCards.find((c) => c.id === cardDrag.dragState?.id)
            if (!dragged) return null
            return createPortal(
              <div
                className="acc-drag-ghost is-card"
                style={{
                  width: Math.min(cardDrag.dragState.itemWidth, 300),
                  transform: `translate3d(${Math.round(cardDrag.dragState.x - Math.min(cardDrag.dragState.itemWidth, 300) / 2)}px, ${Math.round(cardDrag.dragState.y - 34)}px, 0) scale(1.03)`,
                  background: dragged.color || 'linear-gradient(135deg, #0d9488 0%, #0f172a 100%)',
                }}
              >
                <span className="acc-drag-ghost-name">{dragged.bankName || 'کارت بانکی'}</span>
                <span className="acc-drag-ghost-bal">{dragged.holder || ''}</span>
              </div>,
              document.body,
            )
          })()
        : null}

      {cardId !== undefined ? (
        <CardFormSheet
          card={cards.find((card) => card.id === cardId)}
          onClose={() => setCardId(undefined)}
        />
      ) : null}

      {selectedSharedAsset ? (
        <SharedAssetDetailSheet
          kind={selectedSharedAsset.kind}
          account={selectedSharedAsset.account}
          card={selectedSharedAsset.card}
          onClose={() => setSelectedSharedAsset(null)}
        />
      ) : null}
    </div>
  )
}
