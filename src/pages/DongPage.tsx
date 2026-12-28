import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { AppPageHeader } from '../components/AppPageHeader'
import { WindowPopup } from '../components/WindowPopup'
import { DongMemberShare } from '../components/DongMemberShare'
import { DongAvatar, DongMoney, dongAvatarBg } from '../components/DongVisuals'
import { MadreKharjSetup, MadreKharjOverview, MemberPotFigures } from '../components/MadreKharjSetup'
import {
  computeDongSettlement,
  defaultDongPayerId,
  dongPayerLabel,
  emptyDongSummary,
  isMadreKharjEnabled,
  memberHasPotRole,
  MADRE_KHARJ_PAYER_ID,
} from '../lib/dong'
import { isDongGuest } from '../lib/profile'
import { toFaDigits, digitsOnly, formatSeparatedNumber } from '../lib/money'
import { notifyUser } from '../lib/sync'
import { isSafeReceiptImageUrl, processReceiptImageFile } from '../lib/receipts'
import { createId } from '../lib/ids'
import { todayIso } from '../lib/iso'
import { useExtras } from '../store/Extras'
import type { DongEvent, DongExpenseItem, DongPendingApproval } from '../types'

const INITIAL_VISIBLE_EXPENSES = 6

export function DongPage({ onScroll }: { onScroll?: (compact: boolean) => void }) {
  const { id: urlDongId } = useParams()
  const {
    dongEvents,
    saveDongEvent,
    deleteDongEvent,
    userProfile,
    currencyUnit,
    unitLabel,
    formatMoney,
  } = useExtras()

  const parseAmountToRials = (val: string): number => {
    const raw = Number(digitsOnly(val))
    if (isNaN(raw) || raw <= 0) return 0
    return currencyUnit === 'IRT' ? raw * 10 : raw
  }

  const [dongFilter, setDongFilter] = useState<'active' | 'settled'>('active')
  const [selectedDongId, setSelectedDongId] = useState<string | null>(null)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const [isScrolled, setIsScrolled] = useState(false)

  const [isCreateDongOpen, setIsCreateDongOpen] = useState(false)
  const [expenseSearchQuery, setExpenseSearchQuery] = useState('')
  const [expensePayerFilter, setExpensePayerFilter] = useState<string>('all')
  const [showAllExpenses, setShowAllExpenses] = useState(false)
  const [expandedExpenseIds, setExpandedExpenseIds] = useState<Set<string>>(new Set())

  const [dongTitle, setDongTitle] = useState('')
  const [dongMemberInput, setDongMemberInput] = useState('')
  const [dongMembers, setDongMembers] = useState<string[]>(['من'])
  const [editingMemberIdx, setEditingMemberIdx] = useState<number | null>(null)
  const [editingMemberName, setEditingMemberName] = useState('')

  useEffect(() => {
    const handleOpen = () => {
      setSelectedDongId(null)
      setDongTitle('')
      setDongMembers(['من'])
      setIsCreateDongOpen(true)
    }
    window.addEventListener('hy:open-create-dong', handleOpen)

    try {
      const searchParams = new URLSearchParams(window.location.search)
      if (searchParams.get('action') === 'new') {
        handleOpen()
      }
    } catch {}

    return () => window.removeEventListener('hy:open-create-dong', handleOpen)
  }, [])

  // Close overflow action menu on outside click / Escape
  useEffect(() => {
    if (!openMenuId) return
    const close = () => setOpenMenuId(null)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null)
    }
    document.addEventListener('click', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [openMenuId])

  // Sync URL param with selectedDongId
  useEffect(() => {
    if (urlDongId && selectedDongId !== urlDongId) {
      if (dongEvents.some((d) => d.id === urlDongId)) {
        setSelectedDongId(urlDongId)
      }
    }
  }, [urlDongId, selectedDongId, dongEvents])

  // Reset detail view filters when switching event
  useEffect(() => {
    setExpenseSearchQuery('')
    setExpensePayerFilter('all')
    setShowAllExpenses(false)
    setExpandedExpenseIds(new Set())
    setExpandedGroupIds(new Set())
    setOpenMenuId(null)
    setIsScrolled(false)
  }, [selectedDongId])

  const selectedDongEvent = useMemo(
    () => (selectedDongId ? dongEvents.find((d) => d.id === selectedDongId) : null),
    [dongEvents, selectedDongId]
  )
  const dongSummary = useMemo(() => {
    if (!selectedDongEvent) return emptyDongSummary()
    return computeDongSettlement(selectedDongEvent)
  }, [selectedDongEvent])

  const [settlementViewMode, setSettlementViewMode] = useState<'group' | 'individual'>('group')
  const activeDongTransfers = useMemo(() => {
    if (settlementViewMode === 'group' && (selectedDongEvent?.groups?.length || 0) > 0) {
      return dongSummary.groupTransfers
    }
    return dongSummary.transfers
  }, [dongSummary, settlementViewMode, selectedDongEvent])

  // Modals & Grouping UI State
  const [isDongExpenseModalOpen, setIsDongExpenseModalOpen] = useState(false)
  const [isDongMembersAndGroupsModalOpen, setIsDongMembersAndGroupsModalOpen] = useState(false)
  const [membersModalTab, setMembersModalTab] = useState<'members' | 'groups' | 'madre'>('members')
  const [expandedGroupIds, setExpandedGroupIds] = useState<Set<string>>(new Set())
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null)
  const [groupNameInput, setGroupNameInput] = useState('')
  const [groupSelectedMemberIds, setGroupSelectedMemberIds] = useState<string[]>([])

  const [editingParticipantId, setEditingParticipantId] = useState<string | null>(null)
  const [editingParticipantName, setEditingParticipantName] = useState('')
  const [eventNewMemberInput, setEventNewMemberInput] = useState('')

  // Expense form states
  const [editingExpId, setEditingExpId] = useState<string | null>(null)
  const [newExpTitle, setNewExpTitle] = useState('')
  const [newExpAmount, setNewExpAmount] = useState('')
  const [newExpPayer, setNewExpPayer] = useState('')
  const [newExpSplits, setNewExpSplits] = useState<string[]>([])
  const [newExpSplitMode, setNewExpSplitMode] = useState<'equal' | 'custom'>('equal')
  const [newExpCustomAmounts, setNewExpCustomAmounts] = useState<Record<string, string>>({})
  const [manualEditedIds, setManualEditedIds] = useState<Set<string>>(new Set())
  const [newExpReceipt, setNewExpReceipt] = useState<string | undefined>(undefined)
  const [newExpReceiptBusy, setNewExpReceiptBusy] = useState(false)
  const [newExpReceiptError, setNewExpReceiptError] = useState<string | null>(null)
  const [previewReceipt, setPreviewReceipt] = useState<{ title: string; url: string } | null>(null)

  const handleDongReceiptChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setNewExpReceiptError(null)
    setNewExpReceiptBusy(true)
    try {
      const compressed = await processReceiptImageFile(file)
      setNewExpReceipt(compressed)
      notifyUser('تصویر فیش با موفقیت پیوست شد')
    } catch (err) {
      setNewExpReceiptError(err instanceof Error ? err.message : 'خطا در بارگذاری فیش')
    } finally {
      setNewExpReceiptBusy(false)
    }
  }

  const recalculateManualDistribution = (
    totalUnits: number,
    splits: string[],
    manuallyEdited: Set<string>,
    currentAmounts: Record<string, string>
  ) => {
    if (splits.length === 0) return currentAmounts
    const nextAmounts: Record<string, string> = { ...currentAmounts }

    let sumManualUnits = 0
    const autoIds: string[] = []

    for (const id of splits) {
      if (manuallyEdited.has(id)) {
        const valUnits = Number(digitsOnly(nextAmounts[id] ?? '0')) || 0
        sumManualUnits += valUnits
      } else {
        autoIds.push(id)
      }
    }

    if (autoIds.length > 0) {
      const remainingUnits = Math.max(0, totalUnits - sumManualUnits)
      const basePerUserUnits = Math.floor(remainingUnits / autoIds.length)
      const remainderUnits = remainingUnits % autoIds.length

      autoIds.forEach((id, idx) => {
        const userUnits = basePerUserUnits + (idx < remainderUnits ? 1 : 0)
        nextAmounts[id] = formatSeparatedNumber(userUnits)
      })
    }

    return nextAmounts
  }

  const canUserEditExpense = (exp: DongExpenseItem): boolean => {
    if (!selectedDongEvent) return false
    if (selectedDongEvent.shareRole !== 'member') return true

    const currentUserId = userProfile?.handle ? `@${userProfile.handle}` : 'me'
    const currentUserName = userProfile?.displayName || (userProfile?.handle ? `@${userProfile.handle}` : 'من')

    if (exp.createdById && (exp.createdById === currentUserId || exp.createdById === userProfile?.handle)) {
      return true
    }
    if (exp.createdByName && exp.createdByName === currentUserName) {
      return true
    }
    if (!exp.createdById && exp.paidById === currentUserId) {
      return true
    }
    return false
  }

  const handleExpenseAmountChange = (rawText: string) => {
    const formatted = formatSeparatedNumber(rawText)
    setNewExpAmount(formatted)
    if (newExpSplitMode === 'custom' && selectedDongEvent) {
      const splits = newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((p) => p.id)
      const totalUnits = Number(digitsOnly(formatted)) || 0
      const updated = recalculateManualDistribution(totalUnits, splits, manualEditedIds, newExpCustomAmounts)
      setNewExpCustomAmounts(updated)
    }
  }

  const resetCustomAmountsToEqual = () => {
    if (!selectedDongEvent) return
    const splits = newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((p) => p.id)
    const totalUnits = Number(digitsOnly(newExpAmount)) || 0
    setManualEditedIds(new Set())
    const balanced = recalculateManualDistribution(totalUnits, splits, new Set(), {})
    setNewExpCustomAmounts(balanced)
  }

  const handleUserCustomAmountChange = (participantId: string, val: string) => {
    const formatted = formatSeparatedNumber(val)
    const splits = selectedDongEvent
      ? (newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((p) => p.id))
      : []

    const nextEdited = new Set(manualEditedIds)
    if (digitsOnly(val) === '') {
      nextEdited.delete(participantId)
    } else {
      nextEdited.add(participantId)
      if (nextEdited.size >= splits.length && splits.length > 1) {
        nextEdited.clear()
        nextEdited.add(participantId)
      }
    }
    setManualEditedIds(nextEdited)

    const updatedAmounts = { ...newExpCustomAmounts, [participantId]: formatted }
    if (selectedDongEvent) {
      const totalUnits = Number(digitsOnly(newExpAmount)) || 0
      const balanced = recalculateManualDistribution(totalUnits, splits, nextEdited, updatedAmounts)
      setNewExpCustomAmounts(balanced)
    } else {
      setNewExpCustomAmounts(updatedAmounts)
    }
  }

  const activeCount = dongEvents.filter((d) => !d.settled).length
  const settledCount = dongEvents.filter((d) => d.settled).length
  const filteredDongEvents = dongEvents.filter((d) => (dongFilter === 'active' ? !d.settled : d.settled))

  const openCreateModal = () => {
    setDongTitle('')
    setDongMembers(['من'])
    setDongMemberInput('')
    setEditingMemberIdx(null)
    setIsCreateDongOpen(true)
  }

  const openNewExpenseModal = () => {
    if (!selectedDongEvent) return
    setEditingExpId(null)
    setNewExpTitle('')
    setNewExpAmount('')
    setNewExpPayer(defaultDongPayerId(selectedDongEvent))
    setNewExpSplits(selectedDongEvent.participants.map((p) => p.id))
    setNewExpSplitMode('equal')
    setNewExpCustomAmounts({})
    setManualEditedIds(new Set())
    setNewExpReceipt(undefined)
    setNewExpReceiptError(null)
    setIsDongExpenseModalOpen(true)
  }

  const openEditExpenseModal = (exp: DongExpenseItem) => {
    setEditingExpId(exp.id)
    setNewExpTitle(exp.title)
    const unitMultiplier = currencyUnit === 'IRT' ? 10 : 1
    setNewExpAmount(formatSeparatedNumber(Math.round(exp.amount / unitMultiplier)))
    setNewExpPayer(exp.paidById)
    setNewExpSplits(exp.splitAmongIds)
    setNewExpSplitMode(exp.splitMode || 'equal')
    if (exp.customShares) {
      const formattedMap: Record<string, string> = {}
      for (const [uid, amt] of Object.entries(exp.customShares)) {
        formattedMap[uid] = formatSeparatedNumber(Math.round(amt / unitMultiplier))
      }
      setNewExpCustomAmounts(formattedMap)
      setManualEditedIds(new Set())
    } else {
      setNewExpCustomAmounts({})
      setManualEditedIds(new Set())
    }
    setNewExpReceipt(isSafeReceiptImageUrl(exp.receiptPhoto) ? exp.receiptPhoto : undefined)
    setNewExpReceiptError(null)
    setIsDongExpenseModalOpen(true)
  }

  const closeExpenseModal = () => {
    setIsDongExpenseModalOpen(false)
    setEditingExpId(null)
    setNewExpTitle('')
    setNewExpAmount('')
    setNewExpSplits([])
    setNewExpCustomAmounts({})
    setManualEditedIds(new Set())
    setNewExpSplitMode('equal')
    setNewExpReceipt(undefined)
    setNewExpReceiptError(null)
  }

  // Derived expense filtering for inline feed
  const payerOptions = useMemo(() => {
    if (!selectedDongEvent) return []
    const ids = Array.from(new Set(selectedDongEvent.expenses.map((e) => e.paidById)))
    return ids.map((id) => ({ id, label: dongPayerLabel(selectedDongEvent, id) }))
  }, [selectedDongEvent])

  const filteredExpenses = useMemo(() => {
    if (!selectedDongEvent) return []
    const q = expenseSearchQuery.trim()
    return selectedDongEvent.expenses.filter((exp) => {
      if (expensePayerFilter !== 'all' && exp.paidById !== expensePayerFilter) return false
      if (q && !exp.title.includes(q)) return false
      return true
    })
  }, [selectedDongEvent, expenseSearchQuery, expensePayerFilter])

  const isFilteringExpenses = expenseSearchQuery.trim().length > 0 || expensePayerFilter !== 'all'
  const visibleExpenses = isFilteringExpenses || showAllExpenses
    ? filteredExpenses
    : filteredExpenses.slice(0, INITIAL_VISIBLE_EXPENSES)

  const settledTransfersCount = activeDongTransfers.filter((t) => t.settled).length
  const totalTransfersCount = activeDongTransfers.length
  const remainingAmount = activeDongTransfers
    .filter((t) => !t.settled)
    .reduce((sum, t) => sum + t.amount, 0)
  const settleProgressRatio = totalTransfersCount > 0 ? settledTransfersCount / totalTransfersCount : 1

  const maxAbsBalance = useMemo(() => {
    const vals = [
      ...dongSummary.groupBalances.map((g) => Math.abs(g.net)),
      ...dongSummary.ungroupedBalances.map((u) => Math.abs(u.net)),
      ...dongSummary.balances.map((b) => Math.abs(b.net)),
    ]
    return Math.max(1, ...vals)
  }, [dongSummary])

  const toggleGroupExpand = (id: string) => {
    setExpandedGroupIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleExpenseExpand = (id: string) => {
    setExpandedExpenseIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const avgPerPerson = selectedDongEvent && selectedDongEvent.participants.length > 0
    ? Math.round(dongSummary.totalCost / selectedDongEvent.participants.length)
    : 0

  const detailSubtitle = selectedDongEvent
    ? [
        `${toFaDigits(selectedDongEvent.participants.length)} نفر`,
        (selectedDongEvent.groups?.length ?? 0) > 0 ? `${toFaDigits(selectedDongEvent.groups!.length)} گروه` : null,
        `${toFaDigits(selectedDongEvent.expenses.length)} خرج`,
        isMadreKharjEnabled(selectedDongEvent) ? 'مادرخرج' : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : ''

  return (
    <div className="app-scroll page-dong">
      {/* ═══════════════ CURVED DEEP-TEAL HERO (MATCHES HOME PAGE) ═══════════════ */}
      <div className={`dng-sticky-hero${isScrolled ? ' is-scrolled' : ''}`}>
        <div className="dng-sticky-hero-inner">
          {!selectedDongEvent ? (
            <>
              <AppPageHeader
                title="محاسبه دونگ و سفر"
                subtitle="مدیریت هزینه‌های گروهی و تسویه"
                bordered={false}
                className="is-home-hero"
                actions={
                  <button
                    type="button"
                    className="dng-hero-new-btn"
                    onClick={openCreateModal}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                    <span>رویداد جدید</span>
                  </button>
                }
              />

              <div className="dng-hero-seg" role="tablist" aria-label="فیلتر رویدادهای دونگ">
                <button
                  className={`dng-hero-seg-btn${dongFilter === 'active' ? ' is-active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={dongFilter === 'active'}
                  onClick={() => setDongFilter('active')}
                >
                  <span>رویدادهای فعال</span>
                  <span className="dng-hero-seg-count">{toFaDigits(activeCount)}</span>
                </button>
                <button
                  className={`dng-hero-seg-btn${dongFilter === 'settled' ? ' is-active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={dongFilter === 'settled'}
                  onClick={() => setDongFilter('settled')}
                >
                  <span>تسویه‌شده</span>
                  <span className="dng-hero-seg-count">{toFaDigits(settledCount)}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <AppPageHeader
                title={selectedDongEvent.title}
                subtitle={detailSubtitle}
                bordered={false}
                className="is-home-hero"
                onBack={() => setSelectedDongId(null)}
                backLabel="بازگشت به لیست رویدادها"
                actions={
                  <div className="dng-menu-wrap" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="hy-app-icon-btn is-hero-glass"
                      aria-label="تنظیمات رویداد"
                      aria-expanded={openMenuId === 'detail'}
                      onClick={() => setOpenMenuId((prev) => (prev === 'detail' ? null : 'detail'))}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <circle cx="12" cy="5" r="1.9" />
                        <circle cx="12" cy="12" r="1.9" />
                        <circle cx="12" cy="19" r="1.9" />
                      </svg>
                    </button>

                    {openMenuId === 'detail' && (
                      <div className="dng-menu-dropdown" role="menu">
                        <button
                          type="button"
                          className="dng-menu-item"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null)
                            setMembersModalTab('members')
                            setIsDongMembersAndGroupsModalOpen(true)
                          }}
                        >
                          مدیریت اعضا
                        </button>
                        <button
                          type="button"
                          className="dng-menu-item"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null)
                            setMembersModalTab('groups')
                            setIsDongMembersAndGroupsModalOpen(true)
                          }}
                        >
                          مدیریت گروه‌ها
                        </button>
                        <button
                          type="button"
                          className="dng-menu-item"
                          role="menuitem"
                          onClick={() => {
                            setOpenMenuId(null)
                            setMembersModalTab('madre')
                            setIsDongMembersAndGroupsModalOpen(true)
                          }}
                        >
                          تنظیم صندوق مادرخرج
                        </button>
                        {!isDongGuest(selectedDongEvent) && (
                          <>
                            <button
                              type="button"
                              className="dng-menu-item"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null)
                                void saveDongEvent({
                                  ...selectedDongEvent,
                                  settled: !selectedDongEvent.settled,
                                  settledUpdatedAt: Date.now(),
                                })
                                notifyUser(
                                  selectedDongEvent.settled
                                    ? 'رویداد به حالت فعال بازگردانده شد'
                                    : 'رویداد تسویه اعلام شد'
                                )
                              }}
                            >
                              {selectedDongEvent.settled ? 'بازگردانی به فعال' : 'پایان و تسویه رویداد'}
                            </button>
                            <button
                              type="button"
                              className="dng-menu-item is-danger"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null)
                                if (confirm(`آیا از حذف رویداد «${selectedDongEvent.title}» اطمینان دارید؟`)) {
                                  void deleteDongEvent(selectedDongEvent.id)
                                  setSelectedDongId(null)
                                  notifyUser('رویداد حذف شد')
                                }
                              }}
                            >
                              حذف رویداد
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                }
              />

              <div className="dng-hero-total-row">
                <div className="dng-hero-total-stack">
                  <span className="dng-hero-total-label">مجموع مخارج رویداد</span>
                  <div className="dng-hero-total-value">
                    <DongMoney amount={dongSummary.totalCost} formatMoney={formatMoney} unitLabel={unitLabel} />
                  </div>
                </div>
                <span className={`dng-hero-status-chip${selectedDongEvent.settled ? ' is-settled' : ''}`}>
                  {selectedDongEvent.settled ? '✓ تسویه‌شده' : 'در جریان'}
                </span>
              </div>

              {/* Home-style quick action pill strip */}
              <div className="dng-hero-pills" role="toolbar" aria-label="اقدامات سریع رویداد">
                <button
                  type="button"
                  className="dng-hero-pill is-primary"
                  onClick={openNewExpenseModal}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  <span>ثبت خرج</span>
                </button>
                <button
                  type="button"
                  className="dng-hero-pill"
                  onClick={() => {
                    setMembersModalTab('members')
                    setIsDongMembersAndGroupsModalOpen(true)
                  }}
                >
                  <span>اعضا</span>
                </button>
                <button
                  type="button"
                  className="dng-hero-pill"
                  onClick={() => {
                    setMembersModalTab('groups')
                    setIsDongMembersAndGroupsModalOpen(true)
                  }}
                >
                  <span>گروه‌ها</span>
                </button>
                <button
                  type="button"
                  className={`dng-hero-pill${isMadreKharjEnabled(selectedDongEvent) ? ' is-warn' : ''}`}
                  onClick={() => {
                    setMembersModalTab('madre')
                    setIsDongMembersAndGroupsModalOpen(true)
                  }}
                >
                  <span>مادرخرج</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* ═══════════════ SCROLLABLE HOME-STYLE BOARD ═══════════════ */}
      <div
        className="dng-scroll-body"
        onScroll={(e) => {
          const scrolled = e.currentTarget.scrollTop > 16
          setIsScrolled(scrolled)
          onScroll?.(scrolled)
          if (openMenuId) setOpenMenuId(null)
        }}
      >
        <div className="dng-board">
          {!selectedDongEvent ? (
            /* ────────────── VIEW 1: EVENTS CARDS GRID ────────────── */
            filteredDongEvents.length === 0 ? (
              <div className="dng-empty lg">
                <div className="dng-empty-icon" aria-hidden="true">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <p className="dng-empty-title">
                  {dongFilter === 'active'
                    ? 'هنوز رویداد فعالی ندارید'
                    : 'رویداد تسویه‌شده‌ای نیست'}
                </p>
                <p className="dng-empty-sub">
                  {dongFilter === 'active'
                    ? 'برای تقسیم هزینه‌های سفر، مهمانی یا خرید مشترک یک رویداد تازه بسازید.'
                    : 'رویدادهایی که همه حساب‌هایشان تسویه و بایگانی شود اینجا نمایش داده می‌شوند.'}
                </p>
                {dongFilter === 'active' ? (
                  <button className="dng-primary-btn" type="button" style={{ marginTop: 6 }} onClick={openCreateModal}>
                    ایجاد اولین رویداد
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="dng-events-grid">
                {filteredDongEvents.map((evt) => {
                  const summary = computeDongSettlement(evt)
                  const activeTransfers = (evt.groups?.length ?? 0) > 0 ? summary.groupTransfers : summary.transfers
                  const doneCount = activeTransfers.filter((t) => t.settled).length
                  const totalCount = activeTransfers.length
                  const ratio = totalCount > 0 ? doneCount / totalCount : 1
                  const groupCount = evt.groups?.length ?? 0
                  const pendingCount = evt.pendingApprovals?.length ?? 0
                  const isOwner = evt.shareRole !== 'member'
                  const metaParts = [
                    `${toFaDigits(evt.participants.length)} نفر`,
                    groupCount > 0 ? `${toFaDigits(groupCount)} گروه` : null,
                    evt.expenses.length > 0 ? `${toFaDigits(evt.expenses.length)} خرج` : 'بدون خرج',
                    isMadreKharjEnabled(evt) ? 'مادرخرج' : null,
                    !isOwner ? 'اشتراکی' : null,
                  ].filter(Boolean)

                  return (
                    <article
                      key={evt.id}
                      className={`dng-event-card lg${evt.settled ? ' is-settled' : ''}`}
                      onClick={() => setSelectedDongId(evt.id)}
                    >
                      <div className="dng-event-card-top">
                        <div className="dng-event-card-id">
                          <span
                            className={`dng-squircle${evt.settled ? ' is-settled' : ''}`}
                            style={evt.settled ? undefined : { background: dongAvatarBg(evt.id + evt.title) }}
                            aria-hidden="true"
                          >
                            {evt.settled ? (
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M20 6 9 17l-5-5" />
                              </svg>
                            ) : (
                              evt.title.trim().slice(0, 1) || 'د'
                            )}
                          </span>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div className="dng-event-card-title">{evt.title}</div>
                            <div className="dng-event-card-meta">{metaParts.join(' · ')}</div>
                          </div>
                        </div>

                        <div className="dng-menu-wrap" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="dng-icon-btn"
                            aria-label="گزینه‌های رویداد"
                            aria-expanded={openMenuId === evt.id}
                            onClick={() => setOpenMenuId((prev) => (prev === evt.id ? null : evt.id))}
                          >
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                              <circle cx="12" cy="5" r="1.9" />
                              <circle cx="12" cy="12" r="1.9" />
                              <circle cx="12" cy="19" r="1.9" />
                            </svg>
                          </button>

                          {openMenuId === evt.id && (
                            <div className="dng-menu-dropdown" role="menu">
                              <button
                                type="button"
                                className="dng-menu-item"
                                role="menuitem"
                                onClick={() => {
                                  setOpenMenuId(null)
                                  setSelectedDongId(evt.id)
                                }}
                              >
                                مشاهده و تسویه
                              </button>
                              {isOwner && (
                                <button
                                  type="button"
                                  className="dng-menu-item"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null)
                                    void saveDongEvent({ ...evt, settled: !evt.settled, settledUpdatedAt: Date.now() })
                                    notifyUser(evt.settled ? 'رویداد به حالت فعال برگشت' : 'رویداد پایان یافت و تسویه شد')
                                  }}
                                >
                                  {evt.settled ? 'فعال‌سازی مجدد' : 'پایان و تسویه'}
                                </button>
                              )}
                              {isOwner && (
                                <button
                                  type="button"
                                  className="dng-menu-item is-danger"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null)
                                    if (confirm(`آیا از حذف رویداد «${evt.title}» اطمینان دارید؟`)) {
                                      void deleteDongEvent(evt.id)
                                      notifyUser('رویداد حذف شد')
                                    }
                                  }}
                                >
                                  حذف رویداد
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {pendingCount > 0 ? (
                        <div className="dng-event-warn">
                          {toFaDigits(pendingCount)} درخواست در انتظار تأیید مدیر
                        </div>
                      ) : null}

                      <div className="dng-event-card-bottom">
                        <div>
                          <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--hy-text-tertiary)', marginBottom: 3 }}>
                            مجموع مخارج
                          </div>
                          <div className="dng-event-card-cost">
                            <DongMoney amount={summary.totalCost} formatMoney={formatMoney} unitLabel={unitLabel} />
                          </div>
                        </div>

                        <div className="dng-event-card-prog">
                          <span className={totalCount > 0 && doneCount === totalCount ? 'is-done' : ''}>
                            {totalCount === 0
                              ? 'بی‌حساب'
                              : doneCount === totalCount
                              ? 'همه تسویه شد ✓'
                              : `${toFaDigits(doneCount)} از ${toFaDigits(totalCount)} پرداخت`}
                          </span>
                          <div className="dng-track">
                            <div
                              className={`dng-track-fill${ratio >= 1 ? ' is-done' : ''}`}
                              style={{ transform: `scaleX(${ratio})` }}
                            />
                          </div>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )
          ) : (
            /* ────────────── VIEW 2: UNIFIED HOME-STYLE EVENT BOARD (NO 3-TAB STRIP) ────────────── */
            <>
              {/* 2-Column Home KPI Strip */}
              <div className="home-kpis">
                <div className="dng-kpi-card lg">
                  <span className="dng-kpi-label">وضعیت تسویه</span>
                  <strong className={`dng-kpi-value${totalTransfersCount > 0 && settledTransfersCount === totalTransfersCount ? ' is-income' : ''}`}>
                    {totalTransfersCount === 0 ? (
                      'بی‌حساب'
                    ) : remainingAmount > 0 ? (
                      <DongMoney amount={remainingAmount} formatMoney={formatMoney} unitLabel={unitLabel} />
                    ) : (
                      'کامل شد ✓'
                    )}
                  </strong>
                  <div className="dng-track">
                    <div
                      className={`dng-track-fill${settleProgressRatio >= 1 ? ' is-done' : ''}`}
                      style={{ transform: `scaleX(${settleProgressRatio})` }}
                    />
                  </div>
                  <span className="dng-kpi-sub">
                    {totalTransfersCount === 0
                      ? 'پرداختی باقی نمانده'
                      : `${toFaDigits(settledTransfersCount)} از ${toFaDigits(totalTransfersCount)} پرداخت انجام شد`}
                  </span>
                </div>

                {dongSummary.potActive ? (
                  <div
                    className="dng-kpi-card lg is-clickable"
                    onClick={() => {
                      setMembersModalTab('madre')
                      setIsDongMembersAndGroupsModalOpen(true)
                    }}
                  >
                    <span className="dng-kpi-label">صندوق مادرخرج</span>
                    <strong className={`dng-kpi-value${dongSummary.potBalance < 0 ? ' is-expense' : dongSummary.potBalance > 0 ? ' is-income' : ''}`}>
                      <DongMoney amount={dongSummary.potBalance} formatMoney={formatMoney} unitLabel={unitLabel} signed />
                    </strong>
                    <span className="dng-kpi-sub">
                      واریز {formatMoney(dongSummary.totalDeposits, false)} · خرج {formatMoney(dongSummary.potSpent, false)}
                    </span>
                  </div>
                ) : (
                  <div className="dng-kpi-card lg">
                    <span className="dng-kpi-label">میانگین سهم هر نفر</span>
                    <strong className="dng-kpi-value">
                      <DongMoney amount={avgPerPerson} formatMoney={formatMoney} unitLabel={unitLabel} />
                    </strong>
                    <span className="dng-kpi-sub">
                      بین {toFaDigits(selectedDongEvent.participants.length)} نفر · {toFaDigits(selectedDongEvent.expenses.length)} خرج
                    </span>
                  </div>
                )}
              </div>

              {/* Pending Approvals Card (only when present) */}
              {selectedDongEvent.pendingApprovals && selectedDongEvent.pendingApprovals.length > 0 && (
                <section className="dng-pending-card">
                  <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--dng-warn-text)' }}>
                    {toFaDigits(selectedDongEvent.pendingApprovals.length)} درخواست در انتظار تأیید مدیر
                  </div>
                  {selectedDongEvent.pendingApprovals.map((req) => (
                    <div key={req.id} className="dng-pending-row">
                      <div style={{ minWidth: 0, flex: '1 1 180px' }}>
                        <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--hy-text)' }}>
                          {req.action === 'add-expense' ? 'ثبت: ' : 'حذف: '}
                          {req.expense.title} · <span className="tabular-nums">{formatMoney(req.expense.amount)}</span>
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                          {req.proposedByName} · پرداخت {dongPayerLabel(selectedDongEvent, req.expense.paidById)}
                        </div>
                        {isSafeReceiptImageUrl(req.expense.receiptPhoto) && (
                          <button
                            type="button"
                            className="dng-link-btn"
                            style={{ marginTop: 4 }}
                            onClick={() => setPreviewReceipt({ title: req.expense.title, url: req.expense.receiptPhoto! })}
                          >
                            مشاهده فیش
                          </button>
                        )}
                      </div>
                      {selectedDongEvent.shareRole === 'member' ? (
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--dng-warn-text)' }}>در صف بررسی</span>
                      ) : (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="dng-primary-btn is-sm"
                            onClick={() => {
                              let nextExpenses = [...selectedDongEvent.expenses]
                              if (req.action === 'add-expense') {
                                const existsIdx = nextExpenses.findIndex((e) => e.id === req.expense.id)
                                if (existsIdx >= 0) nextExpenses[existsIdx] = req.expense
                                else nextExpenses.push(req.expense)
                              } else if (req.action === 'delete-expense') {
                                nextExpenses = nextExpenses.filter((e) => e.id !== req.expense.id)
                              }
                              const nextPending = selectedDongEvent.pendingApprovals?.filter((p) => p.id !== req.id) || []
                              const nextHandled = Array.from(new Set([...(selectedDongEvent.handledApprovalIds ?? []), req.id]))
                              void saveDongEvent({
                                ...selectedDongEvent,
                                expenses: nextExpenses,
                                pendingApprovals: nextPending,
                                handledApprovalIds: nextHandled,
                                approvalsUpdatedAt: Date.now(),
                              })
                              notifyUser('درخواست تأیید و اعمال شد')
                            }}
                          >
                            تأیید
                          </button>
                          <button
                            type="button"
                            className="dng-link-btn is-danger"
                            onClick={() => {
                              const nextPending = selectedDongEvent.pendingApprovals?.filter((p) => p.id !== req.id) || []
                              const nextHandled = Array.from(new Set([...(selectedDongEvent.handledApprovalIds ?? []), req.id]))
                              void saveDongEvent({
                                ...selectedDongEvent,
                                pendingApprovals: nextPending,
                                handledApprovalIds: nextHandled,
                                approvalsUpdatedAt: Date.now(),
                              })
                              notifyUser('درخواست رد شد')
                            }}
                          >
                            رد
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </section>
              )}

              {/* Card 1: Settlement Plan */}
              <section className="dng-card lg">
                <div className="dng-card-head">
                  <div className="dng-card-title-wrap">
                    <h2 className="dng-card-title">
                      تسویه حساب
                      {totalTransfersCount > 0 && (
                        <span className="dng-count-pill">
                          {toFaDigits(settledTransfersCount)}/{toFaDigits(totalTransfersCount)}
                        </span>
                      )}
                    </h2>
                    <p className="dng-card-sub">
                      {totalTransfersCount === 0
                        ? 'همه اعضا بی‌حساب هستند'
                        : settledTransfersCount === totalTransfersCount
                        ? 'تمام پرداخت‌های نهایی انجام شد'
                        : `${toFaDigits(totalTransfersCount - settledTransfersCount)} پرداخت برای تسویه کامل باقی مانده`}
                    </p>
                  </div>

                  {selectedDongEvent.groups && selectedDongEvent.groups.length > 0 && (
                    <div className="dng-seg-inline" role="tablist" aria-label="حالت تسویه">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={settlementViewMode === 'group'}
                        className={`dng-seg-inline-btn${settlementViewMode === 'group' ? ' is-active' : ''}`}
                        onClick={() => setSettlementViewMode('group')}
                      >
                        گروهی ({toFaDigits(dongSummary.groupTransfers.length)})
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={settlementViewMode === 'individual'}
                        className={`dng-seg-inline-btn${settlementViewMode === 'individual' ? ' is-active' : ''}`}
                        onClick={() => setSettlementViewMode('individual')}
                      >
                        فردی ({toFaDigits(dongSummary.transfers.length)})
                      </button>
                    </div>
                  )}
                </div>

                {totalTransfersCount === 0 ? (
                  <div className="dng-empty" style={{ padding: '20px 12px' }}>
                    <div className="dng-empty-icon is-ok" style={{ width: 44, height: 44, borderRadius: 15 }}>
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    </div>
                    <p className="dng-empty-title">همه حساب‌ها تراز است</p>
                  </div>
                ) : (
                  <div className="dng-transfer-list">
                    {activeDongTransfers.map((tr) => (
                      <div key={tr.id} className={`dng-transfer-item${tr.settled ? ' is-settled' : ''}`}>
                        <div className="dng-transfer-left">
                          <div className="dng-avatar-stack">
                            <DongAvatar name={tr.fromName} seed={tr.fromId} size="sm" round />
                            <DongAvatar name={tr.toName} seed={tr.toId} size="sm" round />
                          </div>
                          <div className="dng-transfer-info">
                            <div className="dng-transfer-route">
                              <span>{tr.fromName}</span>
                              <span className="dng-transfer-arrow" aria-hidden="true">←</span>
                              <span>{tr.toName}</span>
                            </div>
                            <div className="dng-transfer-amount">
                              <DongMoney amount={tr.amount} formatMoney={formatMoney} unitLabel={unitLabel} />
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          className={`dng-settle-btn${tr.settled ? ' is-done' : ''}`}
                          onClick={() => {
                            const nextSettled = new Set(selectedDongEvent.settledTransfers || [])
                            const wasSettled = nextSettled.has(tr.id)
                            if (wasSettled) {
                              nextSettled.delete(tr.id)
                              notifyUser(`پرداخت ${tr.fromName} به حالت تسویه‌نشده برگشت`)
                            } else {
                              nextSettled.add(tr.id)
                              notifyUser(`پرداخت ${tr.fromName} به ${tr.toName} ثبت شد`)
                            }
                            const now = Date.now()
                            void saveDongEvent({
                              ...selectedDongEvent,
                              settledTransfers: Array.from(nextSettled),
                              settledTransferTimestamps: {
                                ...(selectedDongEvent.settledTransferTimestamps ?? {}),
                                [tr.id]: { settled: !wasSettled, updatedAt: now },
                              },
                            })
                          }}
                        >
                          {tr.settled ? (
                            <>
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M20 6 9 17l-5-5" />
                              </svg>
                              <span>پرداخت شد</span>
                            </>
                          ) : (
                            <span>ثبت پرداخت</span>
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {(!selectedDongEvent.groups || selectedDongEvent.groups.length === 0) && selectedDongEvent.participants.length >= 3 && (
                  <button
                    type="button"
                    className="dng-expand-more-btn"
                    onClick={() => {
                      setMembersModalTab('groups')
                      setIsDongMembersAndGroupsModalOpen(true)
                    }}
                  >
                    + گروه‌بندی اعضا برای ساده‌تر شدن تسویه
                  </button>
                )}
              </section>

              {/* Card 2: Balances Overview (with proportional visual bars) */}
              <section className="dng-card lg">
                <div className="dng-card-head">
                  <div className="dng-card-title-wrap">
                    <h2 className="dng-card-title">تراز اعضا و گروه‌ها</h2>
                    <p className="dng-card-sub">
                      {selectedDongEvent.groups && selectedDongEvent.groups.length > 0
                        ? 'برای دیدن سهم هر عضو روی گروه ضربه بزنید'
                        : 'وضعیت بستانکاری و بدهکاری هر عضو'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="dng-chip-btn"
                    onClick={() => {
                      setMembersModalTab('members')
                      setIsDongMembersAndGroupsModalOpen(true)
                    }}
                  >
                    مدیریت
                  </button>
                </div>

                <div className="dng-bal-list">
                  {/* Grouped Balances */}
                  {selectedDongEvent.groups && selectedDongEvent.groups.length > 0 &&
                    dongSummary.groupBalances.map((gb) => {
                      const isCreditor = gb.net > 5
                      const isDebtor = gb.net < -5
                      const isExpanded = expandedGroupIds.has(gb.id)
                      const barRatio = Math.min(1, Math.abs(gb.net) / maxAbsBalance)
                      return (
                        <div
                          key={gb.id}
                          className="dng-bal-item is-clickable"
                          onClick={() => toggleGroupExpand(gb.id)}
                        >
                          <div className="dng-bal-row">
                            <div className="dng-bal-id">
                              <div className="dng-avatar-stack">
                                {gb.memberBalances.slice(0, 3).map((mb) => (
                                  <DongAvatar key={mb.id} name={mb.name} seed={mb.id} size="sm" round />
                                ))}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div className="dng-bal-name">
                                  <span>{gb.name}</span>
                                  <span className="dng-count-pill" style={{ height: 18, minWidth: 18, fontSize: 10 }}>
                                    {toFaDigits(gb.memberIds.length)}
                                  </span>
                                </div>
                                <div className="dng-bal-meta">
                                  پرداخت {formatMoney(gb.paid, false)} · سهم {formatMoney(gb.share, false)}
                                </div>
                              </div>
                            </div>

                            <div className="dng-bal-right">
                              <div className={`dng-bal-net${isCreditor ? ' is-creditor' : isDebtor ? ' is-debtor' : ' is-zero'}`}>
                                <DongMoney amount={gb.net} formatMoney={formatMoney} unitLabel={unitLabel} signed showPlus />
                              </div>
                              <span className={`dng-bal-state${isCreditor ? ' is-creditor' : isDebtor ? ' is-debtor' : ' is-zero'}`}>
                                {isCreditor ? 'طلبکار' : isDebtor ? 'بدهکار' : 'بی‌حساب'}
                              </span>
                            </div>
                          </div>

                          <div className="dng-track" style={{ height: 5 }}>
                            <div
                              className={`dng-track-fill${isCreditor ? ' is-done' : isDebtor ? ' is-expense' : ''}`}
                              style={{ transform: `scaleX(${Math.max(isCreditor || isDebtor ? 0.06 : 0, barRatio)})` }}
                            />
                          </div>

                          <MemberPotFigures deposits={gb.deposits} deficitCovered={gb.deficitCovered} formatMoney={formatMoney} />

                          {isExpanded && (
                            <div className="dng-bal-submembers" onClick={(e) => e.stopPropagation()}>
                              {gb.memberBalances.map((mb) => {
                                const mCred = mb.net > 5
                                const mDebt = mb.net < -5
                                return (
                                  <div key={mb.id} className="dng-submember-row">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                      <DongAvatar name={mb.name} seed={mb.id} size="sm" style={{ width: 24, height: 24, minWidth: 24, fontSize: 10, borderRadius: 8 }} />
                                      <div>
                                        <div style={{ fontWeight: 800, color: 'var(--hy-text)' }}>{mb.name}</div>
                                        <div style={{ fontSize: 10.5, color: 'var(--hy-text-secondary)' }}>
                                          پرداخت {formatMoney(mb.paid, false)} · سهم {formatMoney(mb.share, false)}
                                        </div>
                                      </div>
                                    </div>
                                    <span className={`dng-bal-net${mCred ? ' is-creditor' : mDebt ? ' is-debtor' : ' is-zero'}`} style={{ fontSize: 12.5 }}>
                                      <DongMoney amount={mb.net} formatMoney={formatMoney} unitLabel={unitLabel} signed showPlus />
                                    </span>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )
                    })}

                  {/* Independent Members (or All when no groups) */}
                  {(selectedDongEvent.groups && selectedDongEvent.groups.length > 0
                    ? dongSummary.ungroupedBalances
                    : dongSummary.balances
                  ).map((b) => {
                    const isCreditor = b.net > 5
                    const isDebtor = b.net < -5
                    const barRatio = Math.min(1, Math.abs(b.net) / maxAbsBalance)
                    return (
                      <div key={b.id} className="dng-bal-item">
                        <div className="dng-bal-row">
                          <div className="dng-bal-id">
                            <DongAvatar name={b.name} seed={b.id} />
                            <div style={{ minWidth: 0 }}>
                              <div className="dng-bal-name">{b.name}</div>
                              <div className="dng-bal-meta">
                                پرداخت {formatMoney(b.paid, false)} · سهم {formatMoney(b.share, false)}
                              </div>
                            </div>
                          </div>

                          <div className="dng-bal-right">
                            <div className={`dng-bal-net${isCreditor ? ' is-creditor' : isDebtor ? ' is-debtor' : ' is-zero'}`}>
                              <DongMoney amount={b.net} formatMoney={formatMoney} unitLabel={unitLabel} signed showPlus />
                            </div>
                            <span className={`dng-bal-state${isCreditor ? ' is-creditor' : isDebtor ? ' is-debtor' : ' is-zero'}`}>
                              {isCreditor ? 'طلبکار' : isDebtor ? 'بدهکار' : 'بی‌حساب'}
                            </span>
                          </div>
                        </div>

                        <div className="dng-track" style={{ height: 5 }}>
                          <div
                            className={`dng-track-fill${isCreditor ? ' is-done' : isDebtor ? ' is-expense' : ''}`}
                            style={{ transform: `scaleX(${Math.max(isCreditor || isDebtor ? 0.06 : 0, barRatio)})` }}
                          />
                        </div>

                        <MemberPotFigures deposits={b.deposits} deficitCovered={b.deficitCovered} formatMoney={formatMoney} />
                      </div>
                    )
                  })}
                </div>
              </section>

              {/* Card 3: Expenses Feed */}
              <section className="dng-card lg">
                <div className="dng-card-head">
                  <div className="dng-card-title-wrap">
                    <h2 className="dng-card-title">
                      مخارج رویداد
                      <span className="dng-count-pill">{toFaDigits(selectedDongEvent.expenses.length)}</span>
                    </h2>
                    <p className="dng-card-sub">برای ویرایش یا مشاهده جزئیات روی هر خرج ضربه بزنید</p>
                  </div>
                  <button type="button" className="dng-chip-btn" onClick={openNewExpenseModal}>
                    + ثبت خرج
                  </button>
                </div>

                {selectedDongEvent.expenses.length > 0 && (
                  <div className="dng-filter-row">
                    <div className="dng-search-wrap">
                      <span className="dng-search-icon" aria-hidden="true">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="11" cy="11" r="8" />
                          <path d="m21 21-4.3-4.3" />
                        </svg>
                      </span>
                      <input
                        className="dng-search-input"
                        placeholder="جستجو در عنوان خرج..."
                        value={expenseSearchQuery}
                        onChange={(e) => setExpenseSearchQuery(e.target.value)}
                      />
                    </div>
                    {payerOptions.length >= 2 && (
                      <select
                        className="dng-select"
                        aria-label="فیلتر بر اساس پرداخت‌کننده"
                        value={expensePayerFilter}
                        onChange={(e) => setExpensePayerFilter(e.target.value)}
                        style={{ width: 'auto', maxWidth: 144, minHeight: 40, height: 40, fontSize: 12.5 }}
                      >
                        <option value="all">همه اعضا</option>
                        {payerOptions.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                {filteredExpenses.length === 0 ? (
                  <div className="dng-empty" style={{ padding: '24px 12px' }}>
                    <p className="dng-empty-title">
                      {selectedDongEvent.expenses.length === 0
                        ? 'هنوز خرجی ثبت نشده است'
                        : 'خرج منطبقی پیدا نشد'}
                    </p>
                    <p className="dng-empty-sub">
                      {selectedDongEvent.expenses.length === 0
                        ? 'اولین هزینه این رویداد را ثبت کنید تا سهم همه به‌طور خودکار محاسبه شود.'
                        : 'عبارت جستجو یا فیلتر پرداخت‌کننده را تغییر دهید.'}
                    </p>
                    {selectedDongEvent.expenses.length === 0 && (
                      <button type="button" className="dng-primary-btn is-sm" style={{ marginTop: 4 }} onClick={openNewExpenseModal}>
                        ثبت اولین خرج
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="dng-exp-list">
                      {visibleExpenses.map((exp) => {
                        const payerName = dongPayerLabel(selectedDongEvent, exp.paidById)
                        const isExpanded = expandedExpenseIds.has(exp.id)
                        const hasReceipt = isSafeReceiptImageUrl(exp.receiptPhoto)
                        return (
                          <div key={exp.id} className="dng-exp-item">
                            <div className="dng-exp-head" onClick={() => toggleExpenseExpand(exp.id)}>
                              <div className="dng-exp-left">
                                <DongAvatar name={payerName} seed={exp.paidById} />
                                <div style={{ minWidth: 0 }}>
                                  <div className="dng-exp-title">
                                    <span>{exp.title}</span>
                                    {hasReceipt && (
                                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--dng-accent)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-label="دارای فیش">
                                        <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
                                        <path d="M8 7h8M8 11h8" />
                                      </svg>
                                    )}
                                  </div>
                                  <div className="dng-exp-meta">
                                    پرداخت {payerName} · {toFaDigits(exp.splitAmongIds.length)} نفر · {exp.splitMode === 'custom' ? 'دستی' : 'مساوی'}
                                  </div>
                                </div>
                              </div>

                              <div className="dng-exp-right">
                                <span className="dng-exp-amount">
                                  <DongMoney amount={exp.amount} formatMoney={formatMoney} unitLabel={unitLabel} />
                                </span>
                                <svg
                                  width="15"
                                  height="15"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="var(--hy-text-tertiary)"
                                  strokeWidth="2.2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  style={{ transform: isExpanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.16s ease' }}
                                  aria-hidden="true"
                                >
                                  <path d="m6 9 6 6 6-6" />
                                </svg>
                              </div>
                            </div>

                            {isExpanded && (
                              <div className="dng-exp-details">
                                <div className="dng-exp-shares">
                                  <b>سهم اعضا: </b>
                                  {exp.splitAmongIds
                                    .map((id) => {
                                      const part = selectedDongEvent.participants.find((p) => p.id === id)
                                      if (exp.splitMode === 'custom' && exp.customShares && exp.customShares[id] !== undefined) {
                                        return `${part?.name ?? id} (${formatMoney(exp.customShares[id]!)})`
                                      }
                                      return part?.name ?? id
                                    })
                                    .join('، ')}
                                  {exp.createdByName ? ` · ثبت توسط ${exp.createdByName}` : ''}
                                </div>

                                <div className="dng-exp-actions">
                                  {hasReceipt && (
                                    <button
                                      type="button"
                                      className="dng-link-btn"
                                      onClick={() => setPreviewReceipt({ title: exp.title, url: exp.receiptPhoto! })}
                                    >
                                      مشاهده فیش
                                    </button>
                                  )}
                                  {canUserEditExpense(exp) ? (
                                    <>
                                      <button
                                        type="button"
                                        className="dng-link-btn is-muted"
                                        onClick={() => openEditExpenseModal(exp)}
                                      >
                                        ویرایش
                                      </button>
                                      <button
                                        type="button"
                                        className="dng-link-btn is-danger"
                                        onClick={() => {
                                          if (selectedDongEvent.shareRole === 'member') {
                                            if (confirm(`آیا می‌خواهید درخواست حذف خرج «${exp.title}» برای مدیر ارسال شود؟`)) {
                                              const pending: DongPendingApproval = {
                                                id: createId('papp'),
                                                action: 'delete-expense',
                                                expense: exp,
                                                proposedByName: userProfile?.displayName || (userProfile?.handle ? `@${userProfile.handle}` : 'عضو گروه'),
                                                proposedAt: Date.now(),
                                              }
                                              void saveDongEvent({
                                                ...selectedDongEvent,
                                                pendingApprovals: [...(selectedDongEvent.pendingApprovals || []), pending],
                                              })
                                              notifyUser('درخواست حذف برای مدیر ارسال شد')
                                            }
                                            return
                                          }
                                          if (confirm(`آیا از حذف خرج «${exp.title}» اطمینان دارید؟`)) {
                                            void saveDongEvent({
                                              ...selectedDongEvent,
                                              expenses: selectedDongEvent.expenses.filter((e) => e.id !== exp.id),
                                            })
                                            notifyUser('خرج حذف شد')
                                          }
                                        }}
                                      >
                                        حذف
                                      </button>
                                    </>
                                  ) : (
                                    <span className="dng-helper" style={{ fontSize: 11.5 }}>
                                      قابل ویرایش توسط {exp.createdByName || payerName}
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>

                    {!isFilteringExpenses && filteredExpenses.length > INITIAL_VISIBLE_EXPENSES && (
                      <button
                        type="button"
                        className="dng-expand-more-btn"
                        onClick={() => setShowAllExpenses((prev) => !prev)}
                      >
                        {showAllExpenses
                          ? 'نمایش کمتر'
                          : `مشاهده همه مخارج (${toFaDigits(filteredExpenses.length)})`}
                      </button>
                    )}
                  </>
                )}
              </section>

              {/* Card 4: MadreKharj Overview (only when enabled) */}
              <MadreKharjOverview
                event={selectedDongEvent}
                summary={dongSummary}
                formatMoney={formatMoney}
                unitLabel={unitLabel}
                onEdit={() => {
                  setMembersModalTab('madre')
                  setIsDongMembersAndGroupsModalOpen(true)
                }}
              />
            </>
          )}
        </div>
      </div>

      {/* ═══════════════════════ MODAL 1: CREATE EVENT ═══════════════════════ */}
      {isCreateDongOpen && (
        <WindowPopup
          title="رویداد دونگ جدید"
          subtitle="سفر، مهمانی یا خرید مشترک"
          icon="👥"
          isOpen={true}
          onClose={() => setIsCreateDongOpen(false)}
          defaultWidth={470}
          defaultHeight={500}
        >
          <div className="dng-modal-body">
            {/* Live teal banner preview */}
            <div className="dng-preview-banner">
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="dng-preview-banner-title">{dongTitle.trim() || 'نام رویداد جدید'}</div>
                <div className="dng-preview-banner-sub">{toFaDigits(dongMembers.length)} نفر آماده محاسبه دونگ</div>
              </div>
              <div className="dng-avatar-stack">
                {dongMembers.slice(0, 4).map((m, idx) => (
                  <DongAvatar key={`${m}_${idx}`} name={m} seed={`${m}_${idx}`} size="sm" round />
                ))}
              </div>
            </div>

            <div className="dng-modal-card">
              <label className="dng-label">عنوان رویداد</label>
              <input
                className="dng-input"
                placeholder="مثلاً: سفر شمال، شام تولد، کافه جمعه"
                value={dongTitle}
                autoFocus
                onChange={(e) => setDongTitle(e.target.value)}
              />
            </div>

            <div className="dng-modal-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="dng-label">افراد حاضر</span>
                <span className="dng-count-pill">{toFaDigits(dongMembers.length)} نفر</span>
              </div>

              <div className="dng-chip-group">
                {dongMembers.map((m, idx) => (
                  <span key={idx} className="dng-member-tag">
                    {editingMemberIdx === idx ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <input
                          className="dng-input"
                          style={{ minHeight: 28, height: 28, fontSize: 12, padding: '2px 8px', width: 92 }}
                          value={editingMemberName}
                          autoFocus
                          onChange={(e) => setEditingMemberName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && editingMemberName.trim()) {
                              e.preventDefault()
                              const updated = [...dongMembers]
                              updated[idx] = editingMemberName.trim()
                              setDongMembers(updated)
                              setEditingMemberIdx(null)
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="dng-link-btn"
                          style={{ minHeight: 24, padding: '0 6px' }}
                          onClick={() => {
                            if (editingMemberName.trim()) {
                              const updated = [...dongMembers]
                              updated[idx] = editingMemberName.trim()
                              setDongMembers(updated)
                            }
                            setEditingMemberIdx(null)
                          }}
                        >
                          ثبت
                        </button>
                      </span>
                    ) : (
                      <>
                        <DongAvatar name={m} seed={`${m}_${idx}`} size="sm" round style={{ width: 24, height: 24, minWidth: 24, fontSize: 10 }} />
                        <span>{m}</span>
                        <button
                          type="button"
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--hy-text-secondary)', padding: '0 2px', display: 'inline-flex' }}
                          title="ویرایش نام"
                          onClick={() => {
                            setEditingMemberIdx(idx)
                            setEditingMemberName(m)
                          }}
                        >
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                          </svg>
                        </button>
                        {dongMembers.length > 1 ? (
                          <button
                            type="button"
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--dng-expense-text)', padding: '0 2px', fontSize: 14, lineHeight: 1 }}
                            title="حذف فرد"
                            onClick={() => setDongMembers(dongMembers.filter((_, i) => i !== idx))}
                          >
                            ×
                          </button>
                        ) : null}
                      </>
                    )}
                  </span>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="dng-input"
                  style={{ flex: 1 }}
                  placeholder="نام نفر جدید..."
                  value={dongMemberInput}
                  onChange={(e) => setDongMemberInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && dongMemberInput.trim()) {
                      e.preventDefault()
                      if (!dongMembers.includes(dongMemberInput.trim())) {
                        setDongMembers([...dongMembers, dongMemberInput.trim()])
                      }
                      setDongMemberInput('')
                    }
                  }}
                />
                <button
                  className="dng-secondary-btn"
                  type="button"
                  onClick={() => {
                    if (dongMemberInput.trim() && !dongMembers.includes(dongMemberInput.trim())) {
                      setDongMembers([...dongMembers, dongMemberInput.trim()])
                      setDongMemberInput('')
                    }
                  }}
                >
                  افزودن
                </button>
              </div>
            </div>

            <button
              className="dng-primary-btn is-block"
              type="button"
              onClick={() => {
                if (!dongTitle.trim() || dongMembers.length === 0) {
                  notifyUser('عنوان رویداد و حداقل یک عضو الزامی است')
                  return
                }
                const newEvent: Omit<DongEvent, 'id' | 'createdAt'> = {
                  title: dongTitle.trim(),
                  date: todayIso(),
                  participants: dongMembers.map((name, i) => ({ id: `p_${Date.now()}_${i + 1}`, name })),
                  expenses: [],
                  settled: false,
                }
                void saveDongEvent(newEvent).then((saved) => {
                  setSelectedDongId(saved.id)
                  setIsCreateDongOpen(false)
                  setMembersModalTab('groups')
                  setIsDongMembersAndGroupsModalOpen(true)
                  notifyUser('رویداد ساخته شد. در صورت نیاز گروه‌ها یا مادرخرج را تنظیم کنید.')
                })
              }}
            >
              ایجاد رویداد دونگ
            </button>
          </div>
        </WindowPopup>
      )}

      {/* ═══════════════════════ MODAL 2: ADD / EDIT EXPENSE ═══════════════════════ */}
      {selectedDongEvent && isDongExpenseModalOpen && (
        <WindowPopup
          title={editingExpId ? 'ویرایش خرج' : 'ثبت خرج جدید'}
          subtitle={selectedDongEvent.title}
          icon="💸"
          isOpen={true}
          onClose={closeExpenseModal}
          defaultWidth={520}
          defaultHeight={650}
        >
          <div className="dng-modal-body">
            {/* Hero Numeric Amount Card */}
            <div className="dng-hero-amount-box">
              <span className="dng-hero-amount-kicker">مبلغ خرج</span>
              <div className="dng-hero-amount-row">
                <input
                  className="dng-hero-amount-input"
                  inputMode="numeric"
                  placeholder="۰"
                  autoFocus
                  value={newExpAmount}
                  onChange={(e) => handleExpenseAmountChange(e.target.value)}
                />
                <span className="dng-hero-amount-unit">{unitLabel}</span>
              </div>
            </div>

            {/* Title & Payer card */}
            <div className="dng-modal-card">
              <div className="dng-field">
                <label className="dng-label">عنوان هزینه</label>
                <input
                  className="dng-input"
                  placeholder="مثلاً: بنزین، شام رستوران، خرید سوپرمارکت"
                  value={newExpTitle}
                  onChange={(e) => setNewExpTitle(e.target.value)}
                />
              </div>

              <div className="dng-field">
                <label className="dng-label">پرداخت‌کننده</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  {(() => {
                    const activePayerId = newExpPayer || defaultDongPayerId(selectedDongEvent)
                    const label = activePayerId === MADRE_KHARJ_PAYER_ID
                      ? 'صندوق'
                      : dongPayerLabel(selectedDongEvent, activePayerId)
                    return <DongAvatar name={label} seed={activePayerId} />
                  })()}
                  <select
                    className="dng-select"
                    style={{ flex: 1 }}
                    value={newExpPayer || defaultDongPayerId(selectedDongEvent)}
                    onChange={(e) => setNewExpPayer(e.target.value)}
                    aria-label="پرداخت‌کننده"
                  >
                    {(isMadreKharjEnabled(selectedDongEvent) || newExpPayer === MADRE_KHARJ_PAYER_ID) && (
                      <option value={MADRE_KHARJ_PAYER_ID}>از صندوق مادرخرج</option>
                    )}
                    {selectedDongEvent.participants.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Visual Avatar Split Card */}
            <div className="dng-modal-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span className="dng-label">
                  تقسیم بین چه کسانی؟
                </span>
                <button
                  type="button"
                  className="dng-chip-btn"
                  onClick={() => {
                    const allIds = selectedDongEvent.participants.map((p) => p.id)
                    const current = newExpSplits.length > 0 ? newExpSplits : allIds
                    setNewExpSplits(current.length === allIds.length ? [] : allIds)
                  }}
                >
                  {newExpSplits.length === 0 || newExpSplits.length === selectedDongEvent.participants.length
                    ? 'لغو همه'
                    : 'انتخاب همه'}
                </button>
              </div>

              {selectedDongEvent.groups && selectedDongEvent.groups.length > 0 && (
                <div className="dng-chip-group">
                  {selectedDongEvent.groups.map((g) => {
                    const effective =
                      newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((x) => x.id)
                    const allIn = g.memberIds.every((mid) => effective.includes(mid))
                    return (
                      <button
                        key={g.id}
                        type="button"
                        className={`dng-quick-group-btn${allIn ? ' is-active' : ''}`}
                        onClick={() => {
                          if (allIn) {
                            setNewExpSplits(effective.filter((id) => !g.memberIds.includes(id)))
                          } else {
                            setNewExpSplits(Array.from(new Set([...effective, ...g.memberIds])))
                          }
                        }}
                      >
                        {allIn ? `✓ ${g.name}` : `+ ${g.name}`}
                      </button>
                    )
                  })}
                </div>
              )}

              <div className="dng-avatar-grid">
                {selectedDongEvent.participants.map((p) => {
                  const effectiveSplits =
                    newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((x) => x.id)
                  const isChecked = effectiveSplits.includes(p.id)
                  return (
                    <label key={p.id} className={`dng-avatar-pick${isChecked ? ' is-active' : ''}`}>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          const allIds = selectedDongEvent.participants.map((x) => x.id)
                          const current = newExpSplits.length > 0 ? [...newExpSplits] : allIds
                          const next = e.target.checked
                            ? current.includes(p.id) ? current : [...current, p.id]
                            : current.filter((id) => id !== p.id)
                          setNewExpSplits(next)
                          if (newExpSplitMode === 'custom') {
                            const totalUnits = Number(digitsOnly(newExpAmount)) || 0
                            setNewExpCustomAmounts(
                              recalculateManualDistribution(totalUnits, next, manualEditedIds, newExpCustomAmounts)
                            )
                          }
                        }}
                      />
                      {isChecked && <span className="dng-avatar-pick-check" aria-hidden="true">✓</span>}
                      <DongAvatar name={p.name} seed={p.id} round />
                      <span className="dng-avatar-pick-name">{p.name}</span>
                    </label>
                  )
                })}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 4 }}>
                <span className="dng-label">نحوه تقسیم</span>
                <div className="dng-seg-inline">
                  <button
                    type="button"
                    className={`dng-seg-inline-btn${newExpSplitMode === 'equal' ? ' is-active' : ''}`}
                    style={{ minHeight: 32, padding: '0 14px' }}
                    onClick={() => setNewExpSplitMode('equal')}
                  >
                    مساوی
                  </button>
                  <button
                    type="button"
                    className={`dng-seg-inline-btn${newExpSplitMode === 'custom' ? ' is-active' : ''}`}
                    style={{ minHeight: 32, padding: '0 14px' }}
                    onClick={() => {
                      setNewExpSplitMode('custom')
                      const splits =
                        newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((p) => p.id)
                      const totalUnits = Number(digitsOnly(newExpAmount)) || 0
                      setNewExpCustomAmounts(
                        recalculateManualDistribution(totalUnits, splits, manualEditedIds, newExpCustomAmounts)
                      )
                    }}
                  >
                    دستی
                  </button>
                </div>
              </div>

              {newExpSplitMode === 'equal' ? (
                <div className="dng-summary-banner">
                  {(() => {
                    const effectiveSplits =
                      newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((p) => p.id)
                    const totalRials = parseAmountToRials(newExpAmount)
                    if (effectiveSplits.length === 0) return <span>هیچ فردی انتخاب نشده است</span>
                    if (totalRials <= 0) return <span>تقسیم مساوی بین {toFaDigits(effectiveSplits.length)} نفر</span>
                    return (
                      <>
                        <span>سهم هر نفر ({toFaDigits(effectiveSplits.length)} نفر)</span>
                        <DongMoney amount={Math.round(totalRials / effectiveSplits.length)} formatMoney={formatMoney} unitLabel={unitLabel} />
                      </>
                    )
                  })()}
                </div>
              ) : (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span className="dng-helper" style={{ fontSize: 11 }}>باقیمانده خودکار بین بقیه تقسیم می‌شود</span>
                    <button type="button" className="dng-link-btn" onClick={resetCustomAmountsToEqual}>
                      توزیع مساوی
                    </button>
                  </div>

                  {selectedDongEvent.participants.map((p) => {
                    const effectiveSplits =
                      newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((x) => x.id)
                    if (!effectiveSplits.includes(p.id)) return null
                    return (
                      <div key={p.id} className="dng-manual-row">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <DongAvatar name={p.name} seed={p.id} size="sm" />
                          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--hy-text)' }}>{p.name}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input
                            className="dng-input tabular-nums"
                            inputMode="numeric"
                            style={{ width: 130, minHeight: 36, height: 36, fontSize: 13, fontWeight: 800, textAlign: 'left', direction: 'ltr', padding: '0 10px' }}
                            placeholder="۰"
                            value={newExpCustomAmounts[p.id] ?? ''}
                            onChange={(e) => handleUserCustomAmountChange(p.id, e.target.value)}
                          />
                          <span style={{ fontSize: 11, color: 'var(--hy-text-secondary)', whiteSpace: 'nowrap' }}>{unitLabel}</span>
                        </div>
                      </div>
                    )
                  })}

                  {(() => {
                    const effectiveSplits =
                      newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((p) => p.id)
                    const sumCustomRials = effectiveSplits.reduce(
                      (acc, id) => acc + parseAmountToRials(newExpCustomAmounts[id] ?? '0'),
                      0
                    )
                    const totalRials = parseAmountToRials(newExpAmount)
                    const diff = totalRials - sumCustomRials
                    const balanced = Math.abs(diff) < 100
                    return (
                      <div className={`dng-summary-banner${balanced ? ' is-ok' : ' is-error'}`} style={{ marginTop: 8 }}>
                        <span>جمع: {formatMoney(sumCustomRials)}</span>
                        <span>
                          {diff !== 0 && totalRials > 0
                            ? diff > 0
                              ? `باقیمانده ${formatMoney(diff)}`
                              : `اضافه ${formatMoney(-diff)}`
                            : 'تراز دقیق ✓'}
                        </span>
                      </div>
                    )
                  })()}
                </div>
              )}
            </div>

            {/* Compact Receipt Card */}
            <div className="dng-modal-card">
              <div className="dng-receipt-card">
                <span className="dng-label">پیوست فیش (اختیاری)</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <label className="dng-link-btn is-muted" style={{ cursor: newExpReceiptBusy ? 'wait' : 'pointer', margin: 0 }}>
                    دوربین
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      disabled={newExpReceiptBusy}
                      onChange={(e) => void handleDongReceiptChange(e)}
                      style={{ display: 'none' }}
                    />
                  </label>
                  <label className="dng-link-btn" style={{ cursor: newExpReceiptBusy ? 'wait' : 'pointer', margin: 0 }}>
                    گالری / فایل
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={newExpReceiptBusy}
                      onChange={(e) => void handleDongReceiptChange(e)}
                      style={{ display: 'none' }}
                    />
                  </label>
                </div>
              </div>

              {newExpReceiptBusy && <div className="dng-helper">در حال پردازش تصویر…</div>}
              {newExpReceiptError && (
                <div style={{ fontSize: 12, color: 'var(--dng-expense-text)', fontWeight: 700 }}>{newExpReceiptError}</div>
              )}

              {isSafeReceiptImageUrl(newExpReceipt) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => setPreviewReceipt({ title: newExpTitle || 'فیش هزینه', url: newExpReceipt })}
                    style={{ padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', lineHeight: 0 }}
                  >
                    <img src={newExpReceipt} alt="پیش‌نمایش فیش" className="dng-receipt-thumb" />
                  </button>
                  <span className="dng-helper" style={{ flex: 1, color: 'var(--dng-income-text)', fontWeight: 700 }}>فیش پیوست شد</span>
                  <button
                    type="button"
                    className="dng-link-btn is-danger"
                    onClick={() => {
                      setNewExpReceipt(undefined)
                      setNewExpReceiptError(null)
                    }}
                  >
                    حذف
                  </button>
                </div>
              )}
            </div>

            {/* Footer CTAs */}
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                className="dng-primary-btn"
                type="button"
                style={{ flex: 1, minHeight: 48 }}
                onClick={() => {
                  const amount = parseAmountToRials(newExpAmount)
                  if (!newExpTitle.trim() || !amount) {
                    notifyUser('عنوان و مبلغ خرج الزامی است')
                    return
                  }
                  const payerId = newExpPayer || defaultDongPayerId(selectedDongEvent)
                  const targetSplits =
                    newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((p) => p.id)

                  if (targetSplits.length === 0) {
                    notifyUser('حداقل یک نفر را برای تقسیم انتخاب کنید')
                    return
                  }

                  let customShares: Record<string, number> | undefined
                  if (newExpSplitMode === 'custom') {
                    customShares = {}
                    let sumCustom = 0
                    for (const id of targetSplits) {
                      const val = parseAmountToRials(newExpCustomAmounts[id] ?? '0')
                      customShares[id] = val
                      sumCustom += val
                    }
                    if (sumCustom > 0 && sumCustom !== amount) {
                      const diff = amount - sumCustom
                      const firstId = targetSplits[0]
                      if (firstId) {
                        customShares[firstId] = Math.max(0, (customShares[firstId] || 0) + diff)
                      }
                    }
                  }

                  const currentUserId = userProfile?.handle ? `@${userProfile.handle}` : 'me'
                  const currentUserName = userProfile?.displayName || (userProfile?.handle ? `@${userProfile.handle}` : 'من')

                  if (selectedDongEvent.shareRole === 'member') {
                    if (editingExpId) {
                      const existingExp = selectedDongEvent.expenses.find((e) => e.id === editingExpId)
                      if (existingExp && !canUserEditExpense(existingExp)) {
                        notifyUser('تنها ثبت‌کننده این هزینه مجاز به ویرایش آن است')
                        return
                      }
                    }
                    const expenseItem: DongExpenseItem = {
                      id: editingExpId || createId('dexp'),
                      title: newExpTitle.trim(),
                      amount,
                      paidById: payerId,
                      splitAmongIds: targetSplits,
                      splitMode: newExpSplitMode,
                      customShares,
                      date: todayIso(),
                      createdById: currentUserId,
                      createdByName: currentUserName,
                      receiptPhoto: isSafeReceiptImageUrl(newExpReceipt) ? newExpReceipt : undefined,
                    }
                    const pending: DongPendingApproval = {
                      id: createId('papp'),
                      action: 'add-expense',
                      expense: expenseItem,
                      proposedByName: currentUserName,
                      proposedAt: Date.now(),
                    }
                    void saveDongEvent({
                      ...selectedDongEvent,
                      pendingApprovals: [...(selectedDongEvent.pendingApprovals || []), pending],
                    })
                    notifyUser('خرج جدید برای تأیید مدیر رویداد ارسال شد')
                    closeExpenseModal()
                    return
                  }

                  const updatedExpenses = [...selectedDongEvent.expenses]
                  if (editingExpId) {
                    const idx = updatedExpenses.findIndex((e) => e.id === editingExpId)
                    if (idx >= 0) {
                      const existing = updatedExpenses[idx]!
                      if (!canUserEditExpense(existing)) {
                        notifyUser('تنها ثبت‌کننده این هزینه مجاز به ویرایش آن است')
                        return
                      }
                      updatedExpenses[idx] = {
                        ...existing,
                        title: newExpTitle.trim(),
                        amount,
                        paidById: payerId,
                        splitAmongIds: targetSplits,
                        splitMode: newExpSplitMode,
                        customShares,
                        receiptPhoto: isSafeReceiptImageUrl(newExpReceipt) ? newExpReceipt : undefined,
                      }
                    }
                    notifyUser('خرج ویرایش شد')
                  } else {
                    updatedExpenses.push({
                      id: createId('dexp'),
                      title: newExpTitle.trim(),
                      amount,
                      paidById: payerId,
                      splitAmongIds: targetSplits,
                      splitMode: newExpSplitMode,
                      customShares,
                      date: todayIso(),
                      createdById: currentUserId,
                      createdByName: currentUserName,
                      receiptPhoto: isSafeReceiptImageUrl(newExpReceipt) ? newExpReceipt : undefined,
                    })
                    notifyUser('خرج ثبت شد')
                  }

                  void saveDongEvent({ ...selectedDongEvent, expenses: updatedExpenses })
                  closeExpenseModal()
                }}
              >
                {editingExpId ? 'ذخیره تغییرات' : 'ثبت خرج'}
              </button>
              <button
                type="button"
                className="dng-secondary-btn"
                style={{ minHeight: 48 }}
                onClick={closeExpenseModal}
              >
                انصراف
              </button>
            </div>
          </div>
        </WindowPopup>
      )}

      {/* ═══════════════════════ MODAL 3: MANAGE MEMBERS / GROUPS / MADREKHARJ ═══════════════════════ */}
      {selectedDongEvent && isDongMembersAndGroupsModalOpen && (
        <WindowPopup
          title="مدیریت رویداد"
          subtitle={selectedDongEvent.title}
          icon="👥"
          isOpen={true}
          onClose={() => {
            setIsDongMembersAndGroupsModalOpen(false)
            setEditingGroupId(null)
            setGroupNameInput('')
            setGroupSelectedMemberIds([])
            setEditingParticipantId(null)
            setEventNewMemberInput('')
          }}
          defaultWidth={560}
          defaultHeight={660}
        >
          <div className="dng-modal-body">
            {/* Home-teal pill selector */}
            <div className="dng-modal-seg" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={membersModalTab === 'members'}
                className={`dng-modal-seg-btn${membersModalTab === 'members' ? ' is-active' : ''}`}
                onClick={() => setMembersModalTab('members')}
              >
                اعضا ({toFaDigits(selectedDongEvent.participants.length)})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={membersModalTab === 'groups'}
                className={`dng-modal-seg-btn${membersModalTab === 'groups' ? ' is-active' : ''}`}
                onClick={() => setMembersModalTab('groups')}
              >
                گروه‌ها ({toFaDigits(selectedDongEvent.groups?.length ?? 0)})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={membersModalTab === 'madre'}
                className={`dng-modal-seg-btn${membersModalTab === 'madre' ? ' is-active' : ''}`}
                onClick={() => setMembersModalTab('madre')}
              >
                مادرخرج{isMadreKharjEnabled(selectedDongEvent) ? ' ✓' : ''}
              </button>
            </div>

            {/* ── MEMBERS ── */}
            {membersModalTab === 'members' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {/* Event Manager Card */}
                {(() => {
                  const mgrId = selectedDongEvent.managerParticipantId || selectedDongEvent.participants[0]?.id || ''
                  const mgr = selectedDongEvent.participants.find((p) => p.id === mgrId)
                  return (
                    <div className="dng-modal-card is-accent">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {mgr ? <DongAvatar name={mgr.name} seed={mgr.id} /> : null}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="dng-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>مدیر رویداد</span>
                            <span className="dng-role-badge is-crown">تأییدکننده</span>
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 1 }}>
                            درخواست‌های اعضای اشتراکی را تأیید می‌کند
                          </div>
                        </div>
                      </div>
                      <select
                        className="dng-select"
                        aria-label="مدیر و تصمیم‌گیرنده رویداد"
                        value={mgrId}
                        disabled={selectedDongEvent.shareRole === 'member'}
                        onChange={(e) => {
                          const newMgrId = e.target.value
                          void saveDongEvent({ ...selectedDongEvent, managerParticipantId: newMgrId })
                          const name = selectedDongEvent.participants.find((p) => p.id === newMgrId)?.name
                          notifyUser(`مدیریت رویداد به «${name}» واگذار شد`)
                        }}
                      >
                        {selectedDongEvent.participants.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )
                })()}

                {/* Quick Add Member */}
                {!isDongGuest(selectedDongEvent) && (
                  <div className="dng-modal-card">
                    <label className="dng-label">افزودن عضو جدید</label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        className="dng-input"
                        style={{ flex: 1 }}
                        placeholder="نام فرد جدید..."
                        value={eventNewMemberInput}
                        onChange={(e) => setEventNewMemberInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && eventNewMemberInput.trim()) {
                            e.preventDefault()
                            const newName = eventNewMemberInput.trim()
                            void saveDongEvent({
                              ...selectedDongEvent,
                              participants: [...selectedDongEvent.participants, { id: `p_${Date.now()}`, name: newName }],
                            })
                            setEventNewMemberInput('')
                            notifyUser(`${newName} اضافه شد`)
                          }
                        }}
                      />
                      <button
                        className="dng-primary-btn"
                        type="button"
                        onClick={() => {
                          if (eventNewMemberInput.trim()) {
                            const newName = eventNewMemberInput.trim()
                            void saveDongEvent({
                              ...selectedDongEvent,
                              participants: [...selectedDongEvent.participants, { id: `p_${Date.now()}`, name: newName }],
                            })
                            setEventNewMemberInput('')
                            notifyUser(`${newName} اضافه شد`)
                          }
                        }}
                      >
                        افزودن
                      </button>
                    </div>
                  </div>
                )}

                {/* Member Cards */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {selectedDongEvent.participants.map((p) => {
                    const userGroups = (selectedDongEvent.groups || []).filter((g) => g.memberIds.includes(p.id))
                    const lockedByPot = memberHasPotRole(selectedDongEvent, p.id)
                    const isMgr = (selectedDongEvent.managerParticipantId || selectedDongEvent.participants[0]?.id) === p.id
                    const isReferenced =
                      lockedByPot ||
                      selectedDongEvent.expenses.some((e) => e.paidById === p.id || e.splitAmongIds.includes(p.id))

                    return (
                      <div key={p.id} className="dng-entity-card">
                        {editingParticipantId === p.id ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <input
                              className="dng-input"
                              style={{ flex: 1, minHeight: 38, height: 38 }}
                              value={editingParticipantName}
                              autoFocus
                              onChange={(e) => setEditingParticipantName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && editingParticipantName.trim()) {
                                  e.preventDefault()
                                  void saveDongEvent({
                                    ...selectedDongEvent,
                                    participants: selectedDongEvent.participants.map((item) =>
                                      item.id === p.id ? { ...item, name: editingParticipantName.trim() } : item
                                    ),
                                  })
                                  setEditingParticipantId(null)
                                  notifyUser('نام عضو ویرایش شد')
                                } else if (e.key === 'Escape') {
                                  setEditingParticipantId(null)
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="dng-primary-btn is-sm"
                              onClick={() => {
                                if (editingParticipantName.trim()) {
                                  void saveDongEvent({
                                    ...selectedDongEvent,
                                    participants: selectedDongEvent.participants.map((item) =>
                                      item.id === p.id ? { ...item, name: editingParticipantName.trim() } : item
                                    ),
                                  })
                                  notifyUser('نام عضو ویرایش شد')
                                }
                                setEditingParticipantId(null)
                              }}
                            >
                              ذخیره
                            </button>
                            <button type="button" className="dng-link-btn is-muted" onClick={() => setEditingParticipantId(null)}>
                              لغو
                            </button>
                          </div>
                        ) : (
                          <div className="dng-entity-card-head">
                            <div className="dng-entity-id">
                              <DongAvatar name={p.name} seed={p.id} />
                              <div style={{ minWidth: 0 }}>
                                <div className="dng-entity-name">
                                  <span>{p.name}</span>
                                  {isMgr && <span className="dng-role-badge is-crown">مدیر</span>}
                                  {lockedByPot && <span className="dng-role-badge">مادرخرج</span>}
                                </div>
                                {userGroups.length > 0 && (
                                  <div className="dng-entity-sub">
                                    گروه: {userGroups.map((g) => g.name).join('، ')}
                                  </div>
                                )}
                              </div>
                            </div>

                            {!isDongGuest(selectedDongEvent) && (
                              <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                                <button
                                  type="button"
                                  className="dng-icon-btn"
                                  title="ویرایش نام"
                                  onClick={() => {
                                    setEditingParticipantId(p.id)
                                    setEditingParticipantName(p.name)
                                  }}
                                >
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M12 20h9" />
                                    <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                                  </svg>
                                </button>
                                {selectedDongEvent.participants.length > 1 && !isReferenced && (
                                  <button
                                    type="button"
                                    className="dng-icon-btn is-danger"
                                    title="حذف عضو"
                                    onClick={() => {
                                      if (confirm(`آیا از حذف «${p.name}» اطمینان دارید؟`)) {
                                        const updatedParticipants = selectedDongEvent.participants.filter((x) => x.id !== p.id)
                                        const updatedGroups = (selectedDongEvent.groups || []).map((g) => ({
                                          ...g,
                                          memberIds: g.memberIds.filter((mid) => mid !== p.id),
                                        }))
                                        const mk = selectedDongEvent.madreKharj
                                        const contributions = { ...(mk?.contributions ?? {}) }
                                        delete contributions[p.id]
                                        const removingResponsible = mk?.responsibleId === p.id
                                        void saveDongEvent({
                                          ...selectedDongEvent,
                                          participants: updatedParticipants,
                                          groups: updatedGroups,
                                          madreKharj: mk
                                            ? {
                                                ...mk,
                                                responsibleId: removingResponsible ? undefined : mk.responsibleId,
                                                enabled: removingResponsible ? false : mk.enabled,
                                                contributions,
                                                deposits: (mk.deposits ?? []).filter((d) => d.memberId !== p.id),
                                              }
                                            : undefined,
                                        })
                                        notifyUser(`${p.name} حذف شد`)
                                      }
                                    }}
                                  >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                                    </svg>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                        <DongMemberShare event={selectedDongEvent} participant={p} />
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* ── GROUPS ── */}
            {membersModalTab === 'groups' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="dng-modal-card is-accent">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="dng-label">{editingGroupId ? 'ویرایش گروه' : 'ساخت گروه جدید'}</span>
                    {editingGroupId && (
                      <button
                        type="button"
                        className="dng-link-btn is-muted"
                        onClick={() => {
                          setEditingGroupId(null)
                          setGroupNameInput('')
                          setGroupSelectedMemberIds([])
                        }}
                      >
                        انصراف
                      </button>
                    )}
                  </div>

                  <p className="dng-helper" style={{ fontSize: 11.5 }}>
                    اعضای یک خانواده یا هم‌اتاقی‌ها را در یک گروه بگذارید تا تسویه یکجا محاسبه شود.
                  </p>

                  <input
                    className="dng-input"
                    placeholder="مثلاً: خانواده احمدی، اتاق ۱۰۲"
                    value={groupNameInput}
                    onChange={(e) => setGroupNameInput(e.target.value)}
                  />

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="dng-label">
                      اعضای گروه ({toFaDigits(groupSelectedMemberIds.length)} انتخاب‌شده)
                    </span>
                    <button
                      type="button"
                      className="dng-chip-btn"
                      onClick={() => {
                        if (groupSelectedMemberIds.length === selectedDongEvent.participants.length) {
                          setGroupSelectedMemberIds([])
                        } else {
                          setGroupSelectedMemberIds(selectedDongEvent.participants.map((p) => p.id))
                        }
                      }}
                    >
                      {groupSelectedMemberIds.length === selectedDongEvent.participants.length ? 'لغو همه' : 'انتخاب همه'}
                    </button>
                  </div>

                  <div className="dng-avatar-grid">
                    {selectedDongEvent.participants.map((p) => {
                      const isSelected = groupSelectedMemberIds.includes(p.id)
                      return (
                        <label key={p.id} className={`dng-avatar-pick${isSelected ? ' is-active' : ''}`}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(e) => {
                              if (e.target.checked) setGroupSelectedMemberIds([...groupSelectedMemberIds, p.id])
                              else setGroupSelectedMemberIds(groupSelectedMemberIds.filter((id) => id !== p.id))
                            }}
                          />
                          {isSelected && <span className="dng-avatar-pick-check" aria-hidden="true">✓</span>}
                          <DongAvatar name={p.name} seed={p.id} round />
                          <span className="dng-avatar-pick-name">{p.name}</span>
                        </label>
                      )
                    })}
                  </div>

                  <button
                    type="button"
                    className="dng-primary-btn is-block"
                    onClick={() => {
                      if (!groupNameInput.trim()) {
                        notifyUser('لطفاً نام گروه را وارد کنید')
                        return
                      }
                      if (groupSelectedMemberIds.length === 0) {
                        notifyUser('حداقل یک عضو برای گروه انتخاب کنید')
                        return
                      }

                      const existingGroups = [...(selectedDongEvent.groups || [])]
                      if (editingGroupId) {
                        const idx = existingGroups.findIndex((g) => g.id === editingGroupId)
                        if (idx >= 0) {
                          existingGroups[idx] = {
                            ...existingGroups[idx],
                            name: groupNameInput.trim(),
                            memberIds: groupSelectedMemberIds,
                          }
                        }
                        notifyUser(`گروه «${groupNameInput.trim()}» ویرایش شد`)
                      } else {
                        existingGroups.push({
                          id: createId('dgrp'),
                          name: groupNameInput.trim(),
                          memberIds: groupSelectedMemberIds,
                        })
                        notifyUser(`گروه «${groupNameInput.trim()}» ایجاد شد`)
                      }

                      void saveDongEvent({ ...selectedDongEvent, groups: existingGroups })
                      setEditingGroupId(null)
                      setGroupNameInput('')
                      setGroupSelectedMemberIds([])
                    }}
                  >
                    {editingGroupId ? 'ذخیره تغییرات گروه' : 'ایجاد گروه'}
                  </button>
                </div>

                {/* Existing Groups List */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <span className="dng-label">گروه‌های تعریف‌شده ({toFaDigits(selectedDongEvent.groups?.length ?? 0)})</span>
                  {!selectedDongEvent.groups || selectedDongEvent.groups.length === 0 ? (
                    <div className="dng-modal-card" style={{ alignItems: 'center', padding: '18px 12px' }}>
                      <p className="dng-helper">هنوز گروهی تعریف نشده است.</p>
                    </div>
                  ) : (
                    selectedDongEvent.groups.map((g) => {
                      const groupParticipants = g.memberIds
                        .map((mid) => selectedDongEvent.participants.find((p) => p.id === mid))
                        .filter((x): x is NonNullable<typeof x> => Boolean(x))
                      return (
                        <div key={g.id} className="dng-entity-card">
                          <div className="dng-entity-card-head">
                            <div className="dng-entity-id">
                              <div className="dng-avatar-stack">
                                {groupParticipants.slice(0, 3).map((m) => (
                                  <DongAvatar key={m.id} name={m.name} seed={m.id} size="sm" round />
                                ))}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div className="dng-entity-name">
                                  <span>{g.name}</span>
                                  <span className="dng-count-pill" style={{ height: 18, minWidth: 18, fontSize: 10 }}>
                                    {toFaDigits(groupParticipants.length)}
                                  </span>
                                </div>
                                <div className="dng-entity-sub">
                                  {groupParticipants.map((m) => m.name).join('، ') || 'بدون عضو'}
                                </div>
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                              <button
                                type="button"
                                className="dng-icon-btn"
                                title="ویرایش گروه"
                                onClick={() => {
                                  setEditingGroupId(g.id)
                                  setGroupNameInput(g.name)
                                  setGroupSelectedMemberIds(g.memberIds)
                                }}
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                                </svg>
                              </button>
                              <button
                                type="button"
                                className="dng-icon-btn is-danger"
                                title="حذف گروه"
                                onClick={() => {
                                  if (confirm(`آیا از حذف گروه «${g.name}» اطمینان دارید؟`)) {
                                    void saveDongEvent({
                                      ...selectedDongEvent,
                                      groups: (selectedDongEvent.groups || []).filter((item) => item.id !== g.id),
                                    })
                                    if (editingGroupId === g.id) {
                                      setEditingGroupId(null)
                                      setGroupNameInput('')
                                      setGroupSelectedMemberIds([])
                                    }
                                    notifyUser(`گروه «${g.name}» حذف شد`)
                                  }
                                }}
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                                </svg>
                              </button>
                            </div>
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>

                <button className="dng-secondary-btn" type="button" style={{ width: '100%' }} onClick={() => setMembersModalTab('madre')}>
                  مرحله بعد: تنظیم صندوق مادرخرج (اختیاری)
                </button>
              </div>
            )}

            {/* ── MADRE KHARJ ── */}
            {membersModalTab === 'madre' && (
              <MadreKharjSetup
                event={selectedDongEvent}
                currencyUnit={currencyUnit}
                unitLabel={unitLabel}
                formatMoney={formatMoney}
                summary={dongSummary}
                onSave={(next) => {
                  void saveDongEvent(next)
                }}
                onNotify={notifyUser}
                onBack={() => setMembersModalTab('groups')}
                onSkip={() => {
                  setIsDongMembersAndGroupsModalOpen(false)
                  notifyUser('مادرخرج رد شد. حساب‌ها بین خود اعضا محاسبه می‌شود.')
                }}
              />
            )}
          </div>
        </WindowPopup>
      )}

      {/* Receipt Image Lightbox Preview */}
      {previewReceipt && isSafeReceiptImageUrl(previewReceipt.url) ? (
        <WindowPopup
          title={`فیش: ${previewReceipt.title}`}
          subtitle="پیش‌نمایش تصویر رسید"
          icon="🧾"
          isOpen={true}
          onClose={() => setPreviewReceipt(null)}
          defaultWidth={520}
          defaultHeight={560}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center', padding: '8px 0' }}>
            <img
              src={previewReceipt.url}
              alt={`فیش ${previewReceipt.title}`}
              style={{
                maxWidth: '100%',
                maxHeight: '65vh',
                objectFit: 'contain',
                borderRadius: 14,
                border: '1px solid var(--hy-border-color)',
              }}
            />
            <button type="button" className="dng-secondary-btn" onClick={() => setPreviewReceipt(null)}>
              بستن
            </button>
          </div>
        </WindowPopup>
      ) : null}
    </div>
  )
}
