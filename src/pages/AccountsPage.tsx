import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { toFaDigits } from '../lib/money'
import { useStore } from '../store/Store'
import { useExtras } from '../store/Extras'
import { CardFormSheet } from '../components/CardFormSheet'
import { AccountRow } from '../components/TxRow'
import { BankCardFace, formatCardBankLabel } from '../components/BankCardFace'
import { CardLegacySyncBanner } from '../components/CardLegacySyncBanner'
import {
  fetchIncomingShares,
  getOutgoingShareCounts,
  getStableUserId,
  isIncomingSharedAsset,
  respondIncomingShare,
  type IncomingSharedAsset,
} from '../lib/userShare'
import { SharedAssetDetailSheet } from '../components/SharedAssetDetailSheet'
import { notifyUser } from '../lib/sync'
import { usePointerReorder } from '../hooks/usePointerReorder'
import { AppPageHeader } from '../components/AppPageHeader'
import { SortMenuButton } from '../components/SortMenuButton'
import { useUiActions } from '../components/UiActions'
import { persistSavedFilter } from '../lib/savedFilters'
import { MASKED_AMOUNT, useHideAmounts } from '../lib/hideAmounts'
import type { Account, AccountClassification, BankCard } from '../types'

type AccountSortMode = 'balance-desc' | 'balance-asc' | 'usage' | 'name' | 'manual'
type CardSortMode = 'default' | 'expiry' | 'name' | 'manual'
type AccountFilterAttr = 'non-zero' | 'used' | 'shared'
type CardFilterAttr = 'shared' | 'has-expiry'

interface SavedListFilter<T extends string> {
  attrs: T[]
  ids: string[]
}

function loadSavedFilter<T extends string>(key: string): SavedListFilter<T> {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return { attrs: [], ids: [] }
    const parsed = JSON.parse(raw)
    return {
      attrs: Array.isArray(parsed?.attrs) ? parsed.attrs : [],
      ids: Array.isArray(parsed?.ids) ? parsed.ids : [],
    }
  } catch {
    return { attrs: [], ids: [] }
  }
}

export function AccountsPage({
  onScroll,
}: {
  onScroll: (compact: boolean) => void
}) {
  const { accounts, activeAccounts, transactions, addSharedAccount } = useStore()
  const {
    cards,
    formatMoney,
    unitLabel,
    unlocked,
    vaultConfigured,
    hasRecoverableBackup,
    syncVaultWithAccountPassword,
    deleteCard,
    saveSharedCard,
  } = useExtras()
  const [hideAmounts] = useHideAmounts()
  const [cardId, setCardId] = useState<string | null | undefined>(undefined)
  const [selectedSharedAsset, setSelectedSharedAsset] = useState<{ kind: 'card' | 'account'; account?: Account; card?: BankCard } | null>(null)
  const [incomingShares, setIncomingShares] = useState<IncomingSharedAsset[]>([])
  const [cardShareCounts, setCardShareCounts] = useState<Record<string, number>>({})
  const [accountShareCounts, setAccountShareCounts] = useState<Record<string, number>>({})
  const [activeTab, setActiveTab] = useState<AccountClassification>('cash')
  const [subTab, setSubTab] = useState<'accounts' | 'cards'>('accounts')
  const navigate = useNavigate()
  const ui = useUiActions()
  const myUserId = getStableUserId()

  const [revealed, setRevealed] = useState<string | null>(null)
  const [activeCardMenuId, setActiveCardMenuId] = useState<string | null>(null)
  const [activeAccountMenuId, setActiveAccountMenuId] = useState<string | null>(null)

  useEffect(() => {
    if (!activeCardMenuId && !activeAccountMenuId) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveCardMenuId(null)
        setActiveAccountMenuId(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeCardMenuId, activeAccountMenuId])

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

  // Custom persistent filters for Accounts & Cards
  const [accountFilterMenuOpen, setAccountFilterMenuOpen] = useState(false)
  const [cardFilterMenuOpen, setCardFilterMenuOpen] = useState(false)
  const [accountFilter, setAccountFilter] = useState<SavedListFilter<AccountFilterAttr>>(() =>
    loadSavedFilter<AccountFilterAttr>('hy_filter_accounts_v1'),
  )
  const [cardFilter, setCardFilter] = useState<SavedListFilter<CardFilterAttr>>(() =>
    loadSavedFilter<CardFilterAttr>('hy_filter_cards_v1'),
  )

  useEffect(() => {
    persistSavedFilter('hy_filter_accounts_v1', accountFilter)
  }, [accountFilter])

  useEffect(() => {
    persistSavedFilter('hy_filter_cards_v1', cardFilter)
  }, [cardFilter])

  useEffect(() => {
    const onFiltersUpdated = () => {
      setAccountFilter(loadSavedFilter<AccountFilterAttr>('hy_filter_accounts_v1'))
      setCardFilter(loadSavedFilter<CardFilterAttr>('hy_filter_cards_v1'))
    }
    window.addEventListener('hy-filters-updated', onFiltersUpdated)
    return () => window.removeEventListener('hy-filters-updated', onFiltersUpdated)
  }, [])

  useEffect(() => {
    if (!accountFilterMenuOpen && !cardFilterMenuOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAccountFilterMenuOpen(false)
        setCardFilterMenuOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [accountFilterMenuOpen, cardFilterMenuOpen])

  const toggleAccountAttr = (attr: AccountFilterAttr) => {
    setAccountFilter((prev) => ({
      ...prev,
      attrs: prev.attrs.includes(attr) ? prev.attrs.filter((a) => a !== attr) : [...prev.attrs, attr],
    }))
  }

  const toggleAccountId = (id: string) => {
    setAccountFilter((prev) => ({
      ...prev,
      ids: prev.ids.includes(id) ? prev.ids.filter((x) => x !== id) : [...prev.ids, id],
    }))
  }

  const toggleCardAttr = (attr: CardFilterAttr) => {
    setCardFilter((prev) => ({
      ...prev,
      attrs: prev.attrs.includes(attr) ? prev.attrs.filter((a) => a !== attr) : [...prev.attrs, attr],
    }))
  }

  const toggleCardId = (id: string) => {
    setCardFilter((prev) => ({
      ...prev,
      ids: prev.ids.includes(id) ? prev.ids.filter((x) => x !== id) : [...prev.ids, id],
    }))
  }

  useEffect(() => {
    if (cardEditingOrder || subTab !== 'cards') {
      setActiveCardMenuId(null)
    }
    setAccountFilterMenuOpen(false)
    setCardFilterMenuOpen(false)
  }, [cardEditingOrder, subTab])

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

  const cardIdsKey = useMemo(() => cards.map((c) => c.id).join(','), [cards])
  const accountIdsKey = useMemo(() => accounts.map((a) => a.id).join(','), [accounts])

  const loadShareCounts = async () => {
    try {
      const [cCounts, aCounts] = await Promise.all([
        getOutgoingShareCounts('card', cards.map((c) => c.id)),
        getOutgoingShareCounts('account', accounts.map((a) => a.id)),
      ])
      setCardShareCounts(cCounts)
      setAccountShareCounts(aCounts)
    } catch {}
  }

  useEffect(() => {
    void loadIncoming()
    void loadShareCounts()
    const onShareUpdate = () => {
      void loadIncoming()
      void loadShareCounts()
    }
    window.addEventListener('hy-share-assets-updated', onShareUpdate)
    return () => window.removeEventListener('hy-share-assets-updated', onShareUpdate)
  }, [cardIdsKey, accountIdsKey])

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

  // All cards in current classification (for individual checkboxes)
  const tabCardsAll = useMemo(
    () => cards.filter((c) => (c.classification ?? 'cash') === activeTab),
    [cards, activeTab],
  )

  const activeCardFilterIdsInTab = useMemo(
    () => cardFilter.ids.filter((id) => tabCardsAll.some((c) => c.id === id)),
    [cardFilter.ids, tabCardsAll],
  )

  const activeCardFilterCount = cardFilter.attrs.length + activeCardFilterIdsInTab.length

  // Cards segregated, filtered, and sorted by classification
  const currentTabCards = useMemo(() => {
    const list = tabCardsAll.filter((c) => {
      if (cardFilter.attrs.includes('shared') && !isIncomingSharedAsset(c, myUserId) && !c.isShared) return false
      if (cardFilter.attrs.includes('has-expiry') && !c.expiry?.trim()) return false
      if (activeCardFilterIdsInTab.length > 0 && !activeCardFilterIdsInTab.includes(c.id)) return false
      return true
    })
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
  }, [tabCardsAll, cardFilter.attrs, activeCardFilterIdsInTab, cardSort, cardManualOrder, myUserId])

  // Count usage per account (number of recorded transactions)
  const accountUsageCount = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const tx of transactions) {
      if (tx.accountId) counts[tx.accountId] = (counts[tx.accountId] || 0) + 1
    }
    return counts
  }, [transactions])

  // All active accounts in current classification (for individual checkboxes)
  const tabAccountsAll = useMemo(
    () =>
      accounts.filter((a) => {
        const cls = a.classification ?? 'cash'
        return cls === activeTab && !a.archived
      }),
    [accounts, activeTab],
  )

  const activeAccountFilterIdsInTab = useMemo(
    () => accountFilter.ids.filter((id) => tabAccountsAll.some((a) => a.id === id)),
    [accountFilter.ids, tabAccountsAll],
  )

  const activeAccountFilterCount = accountFilter.attrs.length + activeAccountFilterIdsInTab.length

  // Accounts filtered and sorted for current tab
  const currentTabAccounts = useMemo(() => {
    const raw = tabAccountsAll.filter((a) => {
      if (accountFilter.attrs.includes('non-zero') && a.balance === 0) return false
      if (accountFilter.attrs.includes('used') && (accountUsageCount[a.id] || 0) === 0) return false
      if (accountFilter.attrs.includes('shared') && !isIncomingSharedAsset(a, myUserId) && !a.shareId) return false
      if (activeAccountFilterIdsInTab.length > 0 && !activeAccountFilterIdsInTab.includes(a.id)) return false
      return true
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
  }, [tabAccountsAll, accountFilter.attrs, activeAccountFilterIdsInTab, accountSort, accountUsageCount, accountManualOrder, myUserId])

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

  const nonEmptyClassifications = classifications.filter((c) => c.accountCount > 0 || c.cardCount > 0)
  const visibleClassifications = nonEmptyClassifications.length > 0 ? nonEmptyClassifications : classifications

  useEffect(() => {
    if (!visibleClassifications.some((c) => c.key === activeTab)) {
      setActiveTab(visibleClassifications[0].key)
    }
  }, [activeTab, visibleClassifications])

  const activeClassMeta = visibleClassifications.find((c) => c.key === activeTab) ?? visibleClassifications[0]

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
      {/* Unified Hesabyar Page Header */}
      <AppPageHeader title="حساب‌ها" subtitle="مدیریت حساب‌ها و کارت‌ها" />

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
                      await respondIncomingShare(share.id, 'accept', {
                        assetKind: share.assetKind,
                        assetId: share.assetId,
                        ownerUserId: share.ownerUserId,
                      })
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
                      await respondIncomingShare(share.id, 'reject', {
                        assetKind: share.assetKind,
                        assetId: share.assetId,
                        ownerUserId: share.ownerUserId,
                      })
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

      {/* Unified Dynamic Classification Strip (hides empty classifications) */}
      <div className="acc-class-wrap">
        <div
          className="acc-class-strip"
          role="tablist"
          aria-label="طبقه‌بندی حساب‌ها"
          style={{ gridTemplateColumns: `repeat(${Math.max(1, visibleClassifications.length)}, minmax(0, 1fr))` }}
        >
          {visibleClassifications.map((cls) => {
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
                <span className="acc-class-total">
                  {hideAmounts ? (
                    MASKED_AMOUNT
                  ) : (
                    <>
                      <span>{formatMoney(cls.total, false)}</span>
                      <span className="acc-class-unit">{unitLabel}</span>
                    </>
                  )}
                </span>
                <span className="acc-class-meta">
                  {toFaDigits(cls.accountCount)} حساب <span className="hy-sep" aria-hidden="true">|</span> {toFaDigits(cls.cardCount)} کارت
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

        <div className="hy-card-fab-row">
          <span className="acc-class-card-hint">{activeClassMeta.fullLabel}</span>
          <button
            type="button"
            className="hy-card-fab-btn"
            onClick={handleCreatePrimary}
          >
            {subTab === 'accounts' ? '＋ حساب جدید' : '＋ کارت جدید'}
          </button>
        </div>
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

          {subTab === 'accounts' ? (
            <div className="home-controls-anchor">
              <button
                type="button"
                className={`chq-filter-btn is-icon-only${activeAccountFilterCount > 0 || accountFilterMenuOpen ? ' is-active' : ''}`}
                aria-haspopup="menu"
                aria-expanded={accountFilterMenuOpen}
                aria-label="فیلتر حساب‌ها"
                title="فیلتر حساب‌ها"
                onClick={() => setAccountFilterMenuOpen((v) => !v)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                </svg>
                {activeAccountFilterCount > 0 ? (
                  <span className="chq-filter-badge tabular-nums">{toFaDigits(activeAccountFilterCount)}</span>
                ) : null}
              </button>

              {accountFilterMenuOpen ? (
                <>
                  <div className="home-controls-scrim" onClick={() => setAccountFilterMenuOpen(false)} aria-hidden="true" />
                  <div className="home-controls-popover chq-filter-popover is-left" role="menu" aria-label="فیلتر سفارشی حساب‌ها">
                    <div className="chq-filter-head">
                      <span>فیلتر حساب‌ها</span>
                      {activeAccountFilterCount > 0 ? (
                        <button
                          type="button"
                          className="chq-filter-reset"
                          onClick={() => setAccountFilter({ attrs: [], ids: [] })}
                        >
                          پاک کردن
                        </button>
                      ) : null}
                    </div>

                    <div className="chq-filter-group-label">وضعیت و ویژگی</div>
                    {(
                      [
                        { key: 'non-zero', label: 'موجودی غیرصفر', count: tabAccountsAll.filter((a) => a.balance !== 0).length, tone: '#0d9488' },
                        { key: 'used', label: 'دارای تراکنش', count: tabAccountsAll.filter((a) => (accountUsageCount[a.id] || 0) > 0).length, tone: '#2563eb' },
                        { key: 'shared', label: 'حساب‌های مشترک', count: tabAccountsAll.filter((a) => isIncomingSharedAsset(a, myUserId) || Boolean(a.shareId)).length, tone: '#7c3aed' },
                      ] as const
                    ).map((opt) => {
                      const checked = accountFilter.attrs.includes(opt.key)
                      return (
                        <label key={opt.key} className={`chq-check-item${checked ? ' is-checked' : ''}`}>
                          <input type="checkbox" checked={checked} onChange={() => toggleAccountAttr(opt.key)} />
                          <span className="chq-check-dot" style={{ background: opt.tone }} aria-hidden="true" />
                          <span className="chq-check-label">{opt.label}</span>
                          <span className="chq-check-count tabular-nums">{toFaDigits(opt.count)}</span>
                        </label>
                      )
                    })}

                    {tabAccountsAll.length > 0 ? (
                      <>
                        <div className="home-controls-divider" />
                        <div className="chq-filter-group-label">انتخاب حساب‌های نمایشی</div>
                        <div className="chq-filter-scroll">
                          {tabAccountsAll.map((acc) => {
                            const checked = accountFilter.ids.includes(acc.id)
                            return (
                              <label key={acc.id} className={`chq-check-item${checked ? ' is-checked' : ''}`}>
                                <input type="checkbox" checked={checked} onChange={() => toggleAccountId(acc.id)} />
                                <span className="chq-check-label">{acc.name}</span>
                              </label>
                            )
                          })}
                        </div>
                      </>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>
          ) : (
            <div className="home-controls-anchor">
              <button
                type="button"
                className={`chq-filter-btn is-icon-only${activeCardFilterCount > 0 || cardFilterMenuOpen ? ' is-active' : ''}`}
                aria-haspopup="menu"
                aria-expanded={cardFilterMenuOpen}
                aria-label="فیلتر کارت‌ها"
                title="فیلتر کارت‌ها"
                onClick={() => setCardFilterMenuOpen((v) => !v)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                </svg>
                {activeCardFilterCount > 0 ? (
                  <span className="chq-filter-badge tabular-nums">{toFaDigits(activeCardFilterCount)}</span>
                ) : null}
              </button>

              {cardFilterMenuOpen ? (
                <>
                  <div className="home-controls-scrim" onClick={() => setCardFilterMenuOpen(false)} aria-hidden="true" />
                  <div className="home-controls-popover chq-filter-popover is-left" role="menu" aria-label="فیلتر سفارشی کارت‌ها">
                    <div className="chq-filter-head">
                      <span>فیلتر کارت‌ها</span>
                      {activeCardFilterCount > 0 ? (
                        <button
                          type="button"
                          className="chq-filter-reset"
                          onClick={() => setCardFilter({ attrs: [], ids: [] })}
                        >
                          پاک کردن
                        </button>
                      ) : null}
                    </div>

                    <div className="chq-filter-group-label">ویژگی کارت</div>
                    {(
                      [
                        { key: 'shared', label: 'کارت‌های مشترک', count: tabCardsAll.filter((c) => isIncomingSharedAsset(c, myUserId) || Boolean(c.isShared)).length, tone: '#7c3aed' },
                        { key: 'has-expiry', label: 'دارای تاریخ انقضا', count: tabCardsAll.filter((c) => Boolean(c.expiry?.trim())).length, tone: '#0d9488' },
                      ] as const
                    ).map((opt) => {
                      const checked = cardFilter.attrs.includes(opt.key)
                      return (
                        <label key={opt.key} className={`chq-check-item${checked ? ' is-checked' : ''}`}>
                          <input type="checkbox" checked={checked} onChange={() => toggleCardAttr(opt.key)} />
                          <span className="chq-check-dot" style={{ background: opt.tone }} aria-hidden="true" />
                          <span className="chq-check-label">{opt.label}</span>
                          <span className="chq-check-count tabular-nums">{toFaDigits(opt.count)}</span>
                        </label>
                      )
                    })}

                    {tabCardsAll.length > 0 ? (
                      <>
                        <div className="home-controls-divider" />
                        <div className="chq-filter-group-label">انتخاب کارت‌های نمایشی</div>
                        <div className="chq-filter-scroll">
                          {tabCardsAll.map((card) => {
                            const checked = cardFilter.ids.includes(card.id)
                            const label = formatCardBankLabel(card.bankName, card.title) || card.holder || 'کارت بانکی'
                            const last4 = card.pan ? card.pan.replace(/\D/g, '').slice(-4) : ''
                            return (
                              <label key={card.id} className={`chq-check-item${checked ? ' is-checked' : ''}`}>
                                <input type="checkbox" checked={checked} onChange={() => toggleCardId(card.id)} />
                                <span className="chq-check-label">
                                  {label}
                                  {last4 ? ` (${toFaDigits(last4)})` : ''}
                                </span>
                              </label>
                            )
                          })}
                        </div>
                      </>
                    ) : null}
                  </div>
                </>
              ) : null}
            </div>
          )}

          {subTab === 'accounts' ? (
            <SortMenuButton<AccountSortMode>
              value={accountSort}
              defaultValue="balance-desc"
              label="مرتب‌سازی حساب‌ها"
              onChange={handleAccountSortChange}
              options={[
                { value: 'balance-desc', label: 'بیشترین موجودی', tone: '#0d9488' },
                { value: 'balance-asc', label: 'کمترین موجودی', tone: '#2563eb' },
                { value: 'usage', label: 'پرکاربردترین', tone: '#7c3aed' },
                { value: 'name', label: 'حروف الفبا', tone: '#d97706' },
                { value: 'manual', label: 'جابه‌جایی دستی', tone: '#64748b' },
              ]}
            />
          ) : (
            <SortMenuButton<CardSortMode>
              value={cardSort}
              defaultValue="default"
              label="مرتب‌سازی کارت‌ها"
              onChange={handleCardSortChange}
              options={[
                { value: 'default', label: 'پیش‌فرض', tone: '#0d9488' },
                { value: 'expiry', label: 'تاریخ انقضا', tone: '#d97706' },
                { value: 'name', label: 'نام بانک و دارنده', tone: '#2563eb' },
                { value: 'manual', label: 'جابه‌جایی دستی', tone: '#64748b' },
              ]}
            />
          )}
        </div>
      </div>

      {/* Sub-tab 1: ACCOUNTS VIEW */}
      {subTab === 'accounts' ? (
        <section aria-label={`حساب‌های ${activeClassMeta.fullLabel}`}>
          {currentTabAccounts.length === 0 ? (
            <div className="empty-state acc-empty">
              {tabAccountsAll.length > 0 && activeAccountFilterCount > 0 ? (
                <>
                  <p className="sheet-sub">حسابی مطابق فیلتر انتخابی یافت نشد.</p>
                  <button
                    type="button"
                    className="ins-secondary-btn"
                    onClick={() => setAccountFilter({ attrs: [], ids: [] })}
                  >
                    پاک کردن فیلتر حساب‌ها
                  </button>
                </>
              ) : (
                <>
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
                </>
              )}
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
                              setActiveAccountMenuId(account.id)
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
              {tabCardsAll.length > 0 && activeCardFilterCount > 0 ? (
                <>
                  <p className="sheet-sub">کارتی مطابق فیلتر انتخابی یافت نشد.</p>
                  <button
                    type="button"
                    className="ins-secondary-btn"
                    onClick={() => setCardFilter({ attrs: [], ids: [] })}
                  >
                    پاک کردن فیلتر کارت‌ها
                  </button>
                </>
              ) : (
                <>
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
                </>
              )}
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
                  const isMenuOpen = !cardEditingOrder && !isCardDraggingAny && activeCardMenuId === card.id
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
                  const incoming = isIncomingSharedAsset(card, myUserId)
                  const outgoingSharedCount = incoming ? 0 : cardShareCounts[card.id] ?? 0

                  return (
                    <div key={card.id} className={`acc-card-drag-wrap${isMenuOpen ? ' is-menu-open' : ''}`}>
                      {showDropBefore ? (
                        <div className="acc-drop-slot is-card" aria-hidden="true">رها کنید تا اینجا قرار گیرد</div>
                      ) : null}
                      <div
                        ref={cardDrag.registerItemRef(card.id)}
                        className={`acc-card-slot${isDragging ? ' is-dragging' : ''}${cardEditingOrder ? ' is-movable' : ''}${isMenuOpen ? ' is-menu-open' : ''}${jigglePhase}`}
                        onPointerDown={(e) => {
                          if ((e.target as HTMLElement | null)?.closest('.acc-card-pop-menu')) return
                          cardDrag.startLongPressDrag(e, card.id)
                        }}
                      >
                        {isCardDraggingAny ? (
                          <div
                            className="acc-slim-card"
                            style={{ background: card.color || 'linear-gradient(135deg, #0d9488 0%, #0f172a 100%)' }}
                          >
                            <span className="acc-slim-card-handle" aria-hidden="true">⋮⋮</span>
                            <span className="acc-slim-card-name">{formatCardBankLabel(card.bankName, card.title) || 'کارت بانکی'}</span>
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
                                aria-label={`جابه‌جایی کارت ${formatCardBankLabel(card.bankName, card.title)}`}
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

                            <div
                              className={`acc-card-interactive${isMenuOpen ? ' is-pressed' : ''}`}
                              role={cardEditingOrder ? undefined : 'button'}
                              tabIndex={cardEditingOrder ? undefined : 0}
                              aria-expanded={cardEditingOrder ? undefined : isMenuOpen}
                              aria-label={cardEditingOrder ? undefined : `منوی کارت ${formatCardBankLabel(card.bankName, card.title)}`}
                              onClick={() => {
                                if (cardEditingOrder || cardDrag.dragState) return
                                setActiveCardMenuId((prev) => (prev === card.id ? null : card.id))
                              }}
                              onKeyDown={(e) => {
                                if (cardEditingOrder) return
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault()
                                  setActiveCardMenuId((prev) => (prev === card.id ? null : card.id))
                                }
                              }}
                            >
                              <BankCardFace
                                card={card}
                                revealed={revealed === card.id}
                                sharedBadge={
                                  !isCardDraggingAny && (incoming || outgoingSharedCount > 0)
                                    ? {
                                        label: incoming
                                          ? 'مشترک'
                                          : `اشتراک گذاشته (${toFaDigits(outgoingSharedCount)})`,
                                        incoming,
                                        ariaLabel: incoming
                                          ? `کارت مشترک از طرف ${card.ownerDisplayName || 'کاربر'}`
                                          : `اشتراک گذاشته با ${toFaDigits(outgoingSharedCount)} نفر`,
                                      }
                                    : undefined
                                }
                              />
                            </div>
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
                <span className="acc-drag-ghost-bal">{hideAmounts ? MASKED_AMOUNT : formatMoney(dragged.balance, false)}</span>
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
                <span className="acc-drag-ghost-name">{formatCardBankLabel(dragged.bankName, dragged.title) || 'کارت بانکی'}</span>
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

      {activeCardMenuId && !cardEditingOrder && !isCardDraggingAny && typeof document !== 'undefined'
        ? (() => {
            const card = cards.find((c) => c.id === activeCardMenuId)
            if (!card) return null
            const linkedAccount = card.accountId ? accounts.find((a) => a.id === card.accountId) : undefined
            const incoming = isIncomingSharedAsset(card, myUserId)
            const outgoingSharedCount = incoming ? 0 : cardShareCounts[card.id] ?? 0
            const last4 = (card.pan || '').replace(/\D/g, '').slice(-4)
            const bankLabel = formatCardBankLabel(card.bankName, card.title) || 'کارت بانکی'
            const classLabel =
              card.classification === 'credit'
                ? 'اعتباری'
                : card.classification === 'investment'
                  ? 'سرمایه'
                  : 'نقدی'
            const accentColor =
              card.classification === 'credit'
                ? '#2563eb'
                : card.classification === 'investment'
                  ? '#7c3aed'
                  : '#0d9488'

            return createPortal(
              <div
                className="chb-ctx-overlay"
                role="presentation"
                onClick={() => setActiveCardMenuId(null)}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div
                  className="chb-ctx-card"
                  role="menu"
                  aria-label={`منوی کارت ${bankLabel}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="chb-ctx-head" style={{ borderRightColor: accentColor }}>
                    <div className="chb-ctx-head-top">
                      <span className="chb-ctx-leaf-tag">{classLabel}</span>
                      {incoming ? (
                        <span
                          className="chb-ctx-status-pill"
                          style={{
                            color: '#0f766e',
                            background: 'rgba(13, 148, 136, 0.12)',
                            borderColor: 'rgba(13, 148, 136, 0.28)',
                          }}
                        >
                          مشترک
                        </span>
                      ) : outgoingSharedCount > 0 ? (
                        <span
                          className="chb-ctx-status-pill"
                          style={{
                            color: '#059669',
                            background: 'rgba(16, 185, 129, 0.12)',
                            borderColor: 'rgba(16, 185, 129, 0.28)',
                          }}
                        >
                          اشتراک گذاشته ({toFaDigits(outgoingSharedCount)})
                        </span>
                      ) : null}
                    </div>
                    <div className="chb-ctx-head-main">
                      <strong className="chb-ctx-party">{bankLabel}</strong>
                      {last4 ? (
                        <span className="chb-ctx-amount" dir="ltr">
                          •••• {toFaDigits(last4)}
                        </span>
                      ) : null}
                    </div>
                    <div style={{ fontSize: 11, opacity: 0.72, marginTop: 2 }}>
                      {linkedAccount
                        ? `متصل به حساب: ${linkedAccount.name}`
                        : card.accountId
                          ? 'متصل به حساب: نامشخص'
                          : 'متصل به حسابی نیست'}
                    </div>
                  </div>

                  <div className="chb-ctx-list">
                    {linkedAccount ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="chb-ctx-item is-primary"
                        style={{ animationDelay: '20ms' }}
                        onClick={() => {
                          setActiveCardMenuId(null)
                          navigate(`/accounts/${linkedAccount.id}`)
                        }}
                      >
                        <span className="chb-ctx-ico" aria-hidden="true">
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        </span>
                        <span className="chb-ctx-text">
                          <span className="chb-ctx-label">مشاهده حساب متصل</span>
                          <span className="chb-ctx-sub">{linkedAccount.name}</span>
                        </span>
                        <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m15 18-6-6 6-6" />
                        </svg>
                      </button>
                    ) : null}

                    <button
                      type="button"
                      role="menuitem"
                      className={`chb-ctx-item${!linkedAccount ? ' is-primary' : ''}`}
                      style={{ animationDelay: '55ms' }}
                      onClick={() => {
                        setRevealed((prev) => (prev === card.id ? null : card.id))
                        setActiveCardMenuId(null)
                      }}
                    >
                      <span className="chb-ctx-ico" aria-hidden="true">
                        {revealed === card.id ? (
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.8 21.8 0 0 1 5.06-5.94" />
                            <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19" />
                            <path d="m1 1 22 22" />
                          </svg>
                        ) : (
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        )}
                      </span>
                      <span className="chb-ctx-text">
                        <span className="chb-ctx-label">
                          {revealed === card.id ? 'پوشاندن اطلاعات کارت' : 'نمایش اطلاعات کارت'}
                        </span>
                        <span className="chb-ctx-sub">شماره کامل و CVV2</span>
                      </span>
                      <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m15 18-6-6 6-6" />
                      </svg>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      className="chb-ctx-item"
                      style={{ animationDelay: '90ms' }}
                      onClick={() => {
                        setActiveCardMenuId(null)
                        if (incoming) {
                          setSelectedSharedAsset({ kind: 'card', card })
                        } else {
                          window.dispatchEvent(
                            new CustomEvent('hy-open-share', {
                              detail: {
                                kind: 'card',
                                item: {
                                  id: card.id,
                                  name: bankLabel,
                                  bankName: card.bankName,
                                  pan: card.pan,
                                  accountNumber: card.accountNumber,
                                },
                              },
                            }),
                          )
                        }
                      }}
                    >
                      <span className="chb-ctx-ico" aria-hidden="true">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                          <circle cx="9" cy="7" r="4" />
                          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                        </svg>
                      </span>
                      <span className="chb-ctx-text">
                        <span className="chb-ctx-label">
                          {incoming
                            ? 'مشخصات اشتراک'
                            : outgoingSharedCount > 0
                              ? `اشتراک (${toFaDigits(outgoingSharedCount)} نفر)`
                              : 'اشتراک'}
                        </span>
                        <span className="chb-ctx-sub">
                          {incoming
                            ? `از طرف ${card.ownerDisplayName || 'کاربر دیگر'}`
                            : 'اشتراک‌گذاری امن با کاربران حساب‌یار'}
                        </span>
                      </span>
                      <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m15 18-6-6 6-6" />
                      </svg>
                    </button>

                    <div className="chb-ctx-divider" role="separator" />

                    {!incoming ? (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          className="chb-ctx-item is-edit"
                          style={{ animationDelay: '125ms' }}
                          onClick={() => {
                            setActiveCardMenuId(null)
                            setCardId(card.id)
                          }}
                        >
                          <span className="chb-ctx-ico" aria-hidden="true">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M12 20h9" />
                              <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                            </svg>
                          </span>
                          <span className="chb-ctx-text">
                            <span className="chb-ctx-label">ویرایش کارت</span>
                            <span className="chb-ctx-sub">تغییر نام، رنگ، عنوان یا اطلاعات کارت</span>
                          </span>
                          <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="m15 18-6-6 6-6" />
                          </svg>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          className="chb-ctx-item is-danger"
                          style={{ animationDelay: '160ms' }}
                          onClick={() => {
                            setActiveCardMenuId(null)
                            if (confirm('آیا از حذف این کارت اطمینان دارید؟')) {
                              void deleteCard(card.id)
                            }
                          }}
                        >
                          <span className="chb-ctx-ico" aria-hidden="true">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 6h18" />
                              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                            </svg>
                          </span>
                          <span className="chb-ctx-text">
                            <span className="chb-ctx-label">حذف کارت</span>
                          </span>
                          <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="m15 18-6-6 6-6" />
                          </svg>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        className="chb-ctx-item is-danger"
                        style={{ animationDelay: '125ms' }}
                        onClick={() => {
                          setActiveCardMenuId(null)
                          if (confirm('آیا از حذف این کارت مشترک و خروج از اشتراک اطمینان دارید؟')) {
                            void deleteCard(card.id)
                          }
                        }}
                      >
                        <span className="chb-ctx-ico" aria-hidden="true">
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 6h18" />
                            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                          </svg>
                        </span>
                        <span className="chb-ctx-text">
                          <span className="chb-ctx-label">حذف کارت مشترک</span>
                          <span className="chb-ctx-sub">خروج از اشتراک این کارت</span>
                        </span>
                        <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m15 18-6-6 6-6" />
                        </svg>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    className="chb-ctx-close-btn"
                    onClick={() => setActiveCardMenuId(null)}
                  >
                    بستن
                  </button>
                </div>
              </div>,
              document.body,
            )
          })()
        : null}

      {activeAccountMenuId && !accountEditingOrder && typeof document !== 'undefined'
        ? (() => {
            const account = accounts.find((a) => a.id === activeAccountMenuId)
            if (!account) return null
            const incoming = isIncomingSharedAsset(account, myUserId)
            const outgoingSharedCount = incoming ? 0 : accountShareCounts[account.id] ?? 0
            const cls = account.classification ?? 'cash'
            const classLabel =
              cls === 'credit'
                ? 'اعتباری'
                : cls === 'investment'
                  ? 'سرمایه'
                  : 'نقدی'
            const accentColor =
              cls === 'credit'
                ? '#2563eb'
                : cls === 'investment'
                  ? '#7c3aed'
                  : '#0d9488'

            return createPortal(
              <div
                className="chb-ctx-overlay"
                role="presentation"
                onClick={() => setActiveAccountMenuId(null)}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div
                  className="chb-ctx-card"
                  role="menu"
                  aria-label={`منوی حساب ${account.name}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="chb-ctx-head" style={{ borderRightColor: accentColor }}>
                    <div className="chb-ctx-head-top">
                      <span className="chb-ctx-leaf-tag">{classLabel}</span>
                      {incoming ? (
                        <span
                          className="chb-ctx-status-pill"
                          style={{
                            color: '#0f766e',
                            background: 'rgba(13, 148, 136, 0.12)',
                            borderColor: 'rgba(13, 148, 136, 0.28)',
                          }}
                        >
                          مشترک
                        </span>
                      ) : outgoingSharedCount > 0 ? (
                        <span
                          className="chb-ctx-status-pill"
                          style={{
                            color: '#059669',
                            background: 'rgba(16, 185, 129, 0.12)',
                            borderColor: 'rgba(16, 185, 129, 0.28)',
                          }}
                        >
                          اشتراک گذاشته ({toFaDigits(outgoingSharedCount)})
                        </span>
                      ) : null}
                    </div>
                    <div className="chb-ctx-head-main">
                      <strong className="chb-ctx-party">{account.name}</strong>
                      <span className="chb-ctx-amount tabular-nums">
                        {hideAmounts ? MASKED_AMOUNT : formatMoney(account.balance)}
                      </span>
                    </div>
                    <div style={{ fontSize: 11, opacity: 0.72, marginTop: 2 }}>
                      {account.type === 'cash' ? 'حساب نقدی' : 'حساب بانکی'}
                      {account.accountNumber ? ` | ${toFaDigits(account.accountNumber)}` : ''}
                    </div>
                  </div>

                  <div className="chb-ctx-list">
                    <button
                      type="button"
                      role="menuitem"
                      className="chb-ctx-item is-primary"
                      style={{ animationDelay: '20ms' }}
                      onClick={() => {
                        setActiveAccountMenuId(null)
                        navigate(`/accounts/${account.id}`)
                      }}
                    >
                      <span className="chb-ctx-ico" aria-hidden="true">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      </span>
                      <span className="chb-ctx-text">
                        <span className="chb-ctx-label">مشاهده</span>
                        <span className="chb-ctx-sub">تراکنش‌ها و جزئیات حساب</span>
                      </span>
                      <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m15 18-6-6 6-6" />
                      </svg>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      className="chb-ctx-item"
                      style={{ animationDelay: '55ms' }}
                      onClick={() => {
                        setActiveAccountMenuId(null)
                        if (incoming) {
                          setSelectedSharedAsset({ kind: 'account', account })
                        } else {
                          window.dispatchEvent(
                            new CustomEvent('hy-share-account', { detail: account.id }),
                          )
                        }
                      }}
                    >
                      <span className="chb-ctx-ico" aria-hidden="true">
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                          <circle cx="9" cy="7" r="4" />
                          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                        </svg>
                      </span>
                      <span className="chb-ctx-text">
                        <span className="chb-ctx-label">
                          {incoming
                            ? 'مشخصات اشتراک'
                            : outgoingSharedCount > 0
                              ? `اشتراک (${toFaDigits(outgoingSharedCount)} نفر)`
                              : 'اشتراک'}
                        </span>
                        <span className="chb-ctx-sub">
                          {incoming
                            ? `از طرف ${account.ownerDisplayName || 'کاربر دیگر'}`
                            : 'اشتراک‌گذاری امن با کاربران حساب‌یار'}
                        </span>
                      </span>
                      <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m15 18-6-6 6-6" />
                      </svg>
                    </button>

                    <div className="chb-ctx-divider" role="separator" />

                    {!incoming ? (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          className="chb-ctx-item is-edit"
                          style={{ animationDelay: '90ms' }}
                          onClick={() => {
                            setActiveAccountMenuId(null)
                            ui?.editAccount(account.id)
                          }}
                        >
                          <span className="chb-ctx-ico" aria-hidden="true">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M12 20h9" />
                              <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                            </svg>
                          </span>
                          <span className="chb-ctx-text">
                            <span className="chb-ctx-label">ویرایش</span>
                            <span className="chb-ctx-sub">تغییر نام، موجودی اولیه و نوع حساب</span>
                          </span>
                          <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="m15 18-6-6 6-6" />
                          </svg>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          className="chb-ctx-item is-danger"
                          style={{ animationDelay: '125ms' }}
                          onClick={() => {
                            setActiveAccountMenuId(null)
                            ui?.deleteAccount(account.id)
                          }}
                        >
                          <span className="chb-ctx-ico" aria-hidden="true">
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 6h18" />
                              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                            </svg>
                          </span>
                          <span className="chb-ctx-text">
                            <span className="chb-ctx-label">حذف حساب</span>
                          </span>
                          <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="m15 18-6-6 6-6" />
                          </svg>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        className="chb-ctx-item is-danger"
                        style={{ animationDelay: '90ms' }}
                        onClick={() => {
                          setActiveAccountMenuId(null)
                          setSelectedSharedAsset({ kind: 'account', account })
                        }}
                      >
                        <span className="chb-ctx-ico" aria-hidden="true">
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 6h18" />
                            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                          </svg>
                        </span>
                        <span className="chb-ctx-text">
                          <span className="chb-ctx-label">حذف حساب مشترک</span>
                          <span className="chb-ctx-sub">خروج از اشتراک این حساب</span>
                        </span>
                        <svg className="chb-ctx-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m15 18-6-6 6-6" />
                        </svg>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    className="chb-ctx-close-btn"
                    onClick={() => setActiveAccountMenuId(null)}
                  >
                    بستن
                  </button>
                </div>
              </div>,
              document.body,
            )
          })()
        : null}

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
