import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { AppPageHeader } from '../components/AppPageHeader'
import { WindowPopup } from '../components/WindowPopup'
import { DongMemberShare } from '../components/DongMemberShare'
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

type DetailTab = 'settle' | 'expenses' | 'members'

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
  const [detailTab, setDetailTab] = useState<DetailTab>('settle')
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)

  const [isCreateDongOpen, setIsCreateDongOpen] = useState(false)
  const [expenseSearchQuery, setExpenseSearchQuery] = useState('')
  const [expensePayerFilter, setExpensePayerFilter] = useState<string>('all')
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
    setDetailTab('settle')
    setExpenseSearchQuery('')
    setExpensePayerFilter('all')
    setExpandedExpenseIds(new Set())
    setExpandedGroupIds(new Set())
    setOpenMenuId(null)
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

  const renderSignedMoney = (amount: number, showPlus = false) => {
    const absText = formatMoney(Math.abs(amount), false)
    const sign = amount < -5 ? '−' : showPlus && amount > 5 ? '+' : ''
    return (
      <span className="tabular-nums">
        <bdi dir="ltr">{sign}{absText}</bdi> {unitLabel}
      </span>
    )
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

  // Derived expense filtering for inline ledger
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

  const settledTransfersCount = activeDongTransfers.filter((t) => t.settled).length
  const totalTransfersCount = activeDongTransfers.length
  const settleProgressRatio = totalTransfersCount > 0 ? settledTransfersCount / totalTransfersCount : 1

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

  return (
    <div
      className="app-scroll page-dong"
      onScroll={(e) => {
        onScroll?.(e.currentTarget.scrollTop > 28)
        if (openMenuId) setOpenMenuId(null)
      }}
    >
      <AppPageHeader
        title="محاسبه دونگ و سفر"
        subtitle="تقسیم هزینه‌های گروهی، تراز حساب‌ها و تسویه"
      />

      <div className="dng-shell">
        {/* ═══════════════ VIEW 1: CLEAN EVENTS LIST ═══════════════ */}
        {!selectedDongEvent ? (
          <>
            <div className="dng-toolbar">
              <div className="dng-seg is-inline" role="tablist" aria-label="فیلتر رویدادهای دونگ">
                <button
                  className={`dng-seg-btn${dongFilter === 'active' ? ' is-active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={dongFilter === 'active'}
                  onClick={() => setDongFilter('active')}
                >
                  <span>فعال</span>
                  <span className="dng-seg-num">{toFaDigits(activeCount)}</span>
                </button>
                <button
                  className={`dng-seg-btn${dongFilter === 'settled' ? ' is-active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={dongFilter === 'settled'}
                  onClick={() => setDongFilter('settled')}
                >
                  <span>تسویه‌شده</span>
                  <span className="dng-seg-num">{toFaDigits(settledCount)}</span>
                </button>
              </div>

              <button className="dng-primary-btn" type="button" onClick={openCreateModal}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>رویداد جدید</span>
              </button>
            </div>

            {filteredDongEvents.length === 0 ? (
              <div className="dng-empty">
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
                    ? 'هیچ رویداد فعالی ندارید'
                    : 'رویداد تسویه‌شده‌ای نیست'}
                </p>
                <p className="dng-empty-sub">
                  {dongFilter === 'active'
                    ? 'برای تقسیم هزینه‌های سفر، مهمانی یا خرید مشترک، یک رویداد جدید بسازید.'
                    : 'رویدادهایی که تسویه و بایگانی شوند در این بخش قرار می‌گیرند.'}
                </p>
                {dongFilter === 'active' ? (
                  <button className="dng-primary-btn" type="button" style={{ marginTop: 6 }} onClick={openCreateModal}>
                    ایجاد اولین رویداد
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="dng-surface-card dng-surface-list">
                {filteredDongEvents.map((evt) => {
                  const totalCost = evt.expenses.reduce((sum, e) => sum + e.amount, 0)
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
                      className={`dng-event-row${evt.settled ? ' is-settled' : ''}`}
                      onClick={() => setSelectedDongId(evt.id)}
                    >
                      <div className="dng-event-row-main">
                        <div className="dng-event-icon" aria-hidden="true">
                          {evt.settled ? (
                            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M20 6 9 17l-5-5" />
                            </svg>
                          ) : (
                            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                              <circle cx="9" cy="7" r="4" />
                              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                            </svg>
                          )}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className="dng-event-title">{evt.title}</div>
                          <div className="dng-event-meta">{metaParts.join(' · ')}</div>
                          {pendingCount > 0 ? (
                            <div className="dng-event-warn">{toFaDigits(pendingCount)} درخواست در انتظار تأیید</div>
                          ) : null}
                        </div>
                      </div>

                      <div className="dng-event-row-end">
                        <div className="dng-event-amount">{formatMoney(totalCost)}</div>

                        <div className="dng-menu-wrap" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="dng-icon-btn"
                            aria-label="گزینه‌های رویداد"
                            aria-expanded={openMenuId === evt.id}
                            onClick={() => setOpenMenuId((prev) => (prev === evt.id ? null : evt.id))}
                          >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                              <circle cx="12" cy="5" r="1.8" />
                              <circle cx="12" cy="12" r="1.8" />
                              <circle cx="12" cy="19" r="1.8" />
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
                    </article>
                  )
                })}
              </div>
            )}

            {/* Create Event Modal */}
            {isCreateDongOpen && (
              <WindowPopup
                title="رویداد دونگ جدید"
                subtitle="سفر، مهمانی یا خرید مشترک"
                icon="👥"
                isOpen={true}
                onClose={() => setIsCreateDongOpen(false)}
                defaultWidth={460}
                defaultHeight={470}
              >
                <div className="dng-modal-body">
                  <div className="dng-field">
                    <label className="dng-label">عنوان رویداد</label>
                    <input
                      className="dng-input"
                      placeholder="مثلاً: سفر شمال، شام تولد"
                      value={dongTitle}
                      autoFocus
                      onChange={(e) => setDongTitle(e.target.value)}
                    />
                  </div>

                  <div className="dng-modal-section">
                    <div className="dng-section-head" style={{ padding: 0 }}>
                      <span className="dng-label">افراد حاضر ({toFaDigits(dongMembers.length)} نفر)</span>
                    </div>

                    <div className="dng-chip-group">
                      {dongMembers.map((m, idx) => (
                        <span key={idx} className="dng-member-tag">
                          {editingMemberIdx === idx ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <input
                                className="field-input"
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
                                style={{ padding: '0 4px' }}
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
                              <span>{m}</span>
                              <button
                                type="button"
                                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--hy-text-secondary)', padding: 0, display: 'inline-flex' }}
                                title="ویرایش نام"
                                onClick={() => {
                                  setEditingMemberIdx(idx)
                                  setEditingMemberName(m)
                                }}
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                                </svg>
                              </button>
                              {dongMembers.length > 1 ? (
                                <button
                                  type="button"
                                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--dng-expense-text)', padding: '0 2px', fontSize: 13, lineHeight: 1 }}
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
                    style={{ marginTop: 4 }}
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
                    ایجاد رویداد
                  </button>
                </div>
              </WindowPopup>
            )}
          </>
        ) : (
          /* ═══════════════ VIEW 2: CALM TABBED EVENT WORKSPACE ═══════════════ */
          <>
            {/* Compact Focal Hero */}
            <section className="dng-hero">
              <div className="dng-hero-top">
                <div className="dng-hero-title-group">
                  <button
                    className="dng-icon-btn"
                    type="button"
                    onClick={() => setSelectedDongId(null)}
                    aria-label="بازگشت به لیست رویدادها"
                    title="بازگشت به لیست رویدادها"
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m9 18 6-6-6-6" />
                    </svg>
                  </button>
                  <h2 className="dng-hero-title">{selectedDongEvent.title}</h2>
                </div>

                <div className="dng-menu-wrap" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="dng-icon-btn"
                    aria-label="تنظیمات رویداد"
                    aria-expanded={openMenuId === 'detail'}
                    onClick={() => setOpenMenuId((prev) => (prev === 'detail' ? null : 'detail'))}
                  >
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <circle cx="12" cy="5" r="1.8" />
                      <circle cx="12" cy="12" r="1.8" />
                      <circle cx="12" cy="19" r="1.8" />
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
                        مدیریت اعضا و گروه‌ها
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
              </div>

              <div className="dng-hero-body">
                <div className="dng-hero-metric">
                  <span className="dng-hero-kicker">مجموع مخارج</span>
                  <strong className="dng-hero-total">{formatMoney(dongSummary.totalCost)}</strong>
                  <div className="dng-hero-meta">
                    <span className={`dng-hero-status${selectedDongEvent.settled ? ' is-settled' : ''}`}>
                      {selectedDongEvent.settled ? 'تسویه‌شده' : 'در جریان'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{toFaDigits(selectedDongEvent.participants.length)} نفر</span>
                    {(selectedDongEvent.groups?.length ?? 0) > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{toFaDigits(selectedDongEvent.groups!.length)} گروه</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{toFaDigits(selectedDongEvent.expenses.length)} خرج</span>
                    {isMadreKharjEnabled(selectedDongEvent) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>مادرخرج</span>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  className="dng-primary-btn"
                  style={{ minHeight: 44 }}
                  onClick={openNewExpenseModal}
                >
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  <span>ثبت خرج</span>
                </button>
              </div>
            </section>

            {/* Clean 3-Tab Underline Navigation */}
            <nav className="dng-tabs" role="tablist" aria-label="بخش‌های رویداد">
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === 'settle'}
                className={`dng-tab${detailTab === 'settle' ? ' is-active' : ''}`}
                onClick={() => setDetailTab('settle')}
              >
                <span>تسویه</span>
                {totalTransfersCount > 0 && (
                  <span className="dng-tab-count">
                    {toFaDigits(settledTransfersCount)}/{toFaDigits(totalTransfersCount)}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === 'expenses'}
                className={`dng-tab${detailTab === 'expenses' ? ' is-active' : ''}`}
                onClick={() => setDetailTab('expenses')}
              >
                <span>مخارج</span>
                <span className="dng-tab-count">{toFaDigits(selectedDongEvent.expenses.length)}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === 'members'}
                className={`dng-tab${detailTab === 'members' ? ' is-active' : ''}`}
                onClick={() => setDetailTab('members')}
              >
                <span>اعضا</span>
                <span className="dng-tab-count">{toFaDigits(selectedDongEvent.participants.length)}</span>
              </button>
            </nav>

            {/* ── TAB 1: SETTLEMENT (DEFAULT) ── */}
            {detailTab === 'settle' && (
              <div className="dng-tab-panel">
                {/* Pending Approvals (only when present) */}
                {selectedDongEvent.pendingApprovals && selectedDongEvent.pendingApprovals.length > 0 && (
                  <div className="dng-pending-strip">
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--dng-warn-text)' }}>
                      {toFaDigits(selectedDongEvent.pendingApprovals.length)} درخواست در انتظار تأیید مدیر
                    </div>
                    {selectedDongEvent.pendingApprovals.map((req) => (
                      <div key={req.id} className="dng-pending-row">
                        <div style={{ minWidth: 0, flex: '1 1 180px' }}>
                          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--hy-text)' }}>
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
                              style={{ padding: '2px 0', marginTop: 2 }}
                              onClick={() => setPreviewReceipt({ title: req.expense.title, url: req.expense.receiptPhoto! })}
                            >
                              مشاهده فیش
                            </button>
                          )}
                        </div>
                        {selectedDongEvent.shareRole === 'member' ? (
                          <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--dng-warn-text)' }}>در صف بررسی</span>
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
                  </div>
                )}

                {/* Mode switch row (only when groups exist) */}
                {selectedDongEvent.groups && selectedDongEvent.groups.length > 0 && (
                  <div className="dng-section-head">
                    <h3 className="dng-section-title">پرداخت‌های نهایی</h3>
                    <div className="dng-seg is-inline">
                      <button
                        type="button"
                        className={`dng-seg-btn${settlementViewMode === 'group' ? ' is-active' : ''}`}
                        style={{ minHeight: 32, fontSize: 12, padding: '0 10px' }}
                        onClick={() => setSettlementViewMode('group')}
                      >
                        <span>گروهی</span>
                        <span className="dng-seg-num">{toFaDigits(dongSummary.groupTransfers.length)}</span>
                      </button>
                      <button
                        type="button"
                        className={`dng-seg-btn${settlementViewMode === 'individual' ? ' is-active' : ''}`}
                        style={{ minHeight: 32, fontSize: 12, padding: '0 10px' }}
                        onClick={() => setSettlementViewMode('individual')}
                      >
                        <span>فردی</span>
                        <span className="dng-seg-num">{toFaDigits(dongSummary.transfers.length)}</span>
                      </button>
                    </div>
                  </div>
                )}

                {totalTransfersCount === 0 ? (
                  <div className="dng-empty" style={{ padding: '32px 16px' }}>
                    <div className="dng-empty-icon" style={{ background: 'var(--dng-income-soft)', color: 'var(--dng-income-text)' }}>
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    </div>
                    <p className="dng-empty-title">همه حساب‌ها بی‌حساب است</p>
                    <p className="dng-empty-sub">در حال حاضر هیچ پرداختی بین اعضا لازم نیست.</p>
                  </div>
                ) : (
                  <div className="dng-surface-card">
                    <div className="dng-progress-wrap">
                      <div className="dng-progress-head">
                        <span>
                          {settledTransfersCount === totalTransfersCount
                            ? 'تمام پرداخت‌ها انجام شد'
                            : `${toFaDigits(totalTransfersCount - settledTransfersCount)} پرداخت باقی‌مانده`}
                        </span>
                        <span className="tabular-nums" style={{ fontSize: 12, color: 'var(--hy-text-secondary)' }}>
                          {toFaDigits(settledTransfersCount)} از {toFaDigits(totalTransfersCount)}
                        </span>
                      </div>
                      <div className="dng-progress-track">
                        <div
                          className="dng-progress-fill"
                          style={{ transform: `scaleX(${settleProgressRatio})` }}
                        />
                      </div>
                    </div>

                    <div className="dng-surface-list">
                      {activeDongTransfers.map((tr) => (
                        <div key={tr.id} className={`dng-transfer-row${tr.settled ? ' is-settled' : ''}`}>
                          <div className="dng-transfer-main">
                            <div className="dng-transfer-names">
                              <span>{tr.fromName}</span>
                              <span className="dng-transfer-arrow">←</span>
                              <span>{tr.toName}</span>
                            </div>
                            <span className="dng-transfer-amount">{formatMoney(tr.amount)}</span>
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
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
                  </div>
                )}

                {/* Collapsible MadreKharj summary (only when active) */}
                <MadreKharjOverview
                  event={selectedDongEvent}
                  summary={dongSummary}
                  formatMoney={formatMoney}
                  onEdit={() => {
                    setMembersModalTab('madre')
                    setIsDongMembersAndGroupsModalOpen(true)
                  }}
                />

                {dongSummary.potActive && (
                  <p className="dng-helper" style={{ padding: '0 4px' }}>
                    موجودی مادرخرج {renderSignedMoney(dongSummary.potBalance)} در فهرست پرداخت‌های بالا لحاظ شده است.
                  </p>
                )}

                {(!selectedDongEvent.groups || selectedDongEvent.groups.length === 0) && selectedDongEvent.participants.length >= 3 && (
                  <button
                    type="button"
                    className="dng-link-btn"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() => {
                      setMembersModalTab('groups')
                      setIsDongMembersAndGroupsModalOpen(true)
                    }}
                  >
                    + گروه‌بندی اعضا برای تسویه ساده‌تر
                  </button>
                )}
              </div>
            )}

            {/* ── TAB 2: INLINE SEARCHABLE EXPENSES ── */}
            {detailTab === 'expenses' && (
              <div className="dng-tab-panel">
                {selectedDongEvent.expenses.length > 0 && (
                  <div className="dng-filter-bar">
                    <input
                      className="dng-input"
                      placeholder="جستجو در مخارج..."
                      value={expenseSearchQuery}
                      onChange={(e) => setExpenseSearchQuery(e.target.value)}
                      style={{ flex: 1, minWidth: 0, minHeight: 42 }}
                    />
                    {payerOptions.length >= 2 && (
                      <select
                        className="dng-select"
                        aria-label="فیلتر بر اساس پرداخت‌کننده"
                        value={expensePayerFilter}
                        onChange={(e) => setExpensePayerFilter(e.target.value)}
                        style={{ width: 'auto', maxWidth: 150, minHeight: 42 }}
                      >
                        <option value="all">همه</option>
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
                  <div className="dng-empty" style={{ padding: '32px 16px' }}>
                    <p className="dng-empty-title">
                      {selectedDongEvent.expenses.length === 0
                        ? 'هنوز خرجی ثبت نشده است'
                        : 'خرج منطبقی پیدا نشد'}
                    </p>
                    <p className="dng-empty-sub">
                      {selectedDongEvent.expenses.length === 0
                        ? 'اولین هزینه این رویداد را ثبت کنید تا سهم همه محاسبه شود.'
                        : 'عبارت جستجو یا فیلتر پرداخت‌کننده را تغییر دهید.'}
                    </p>
                    {selectedDongEvent.expenses.length === 0 && (
                      <button type="button" className="dng-primary-btn" style={{ marginTop: 4 }} onClick={openNewExpenseModal}>
                        ثبت اولین خرج
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="dng-surface-card dng-surface-list">
                    {filteredExpenses.map((exp) => {
                      const payerName = dongPayerLabel(selectedDongEvent, exp.paidById)
                      const isExpanded = expandedExpenseIds.has(exp.id)
                      const hasReceipt = isSafeReceiptImageUrl(exp.receiptPhoto)
                      return (
                        <div key={exp.id} className="dng-exp-row">
                          <div className="dng-exp-head" onClick={() => toggleExpenseExpand(exp.id)}>
                            <div className="dng-exp-main">
                              <div className="dng-exp-title">
                                <span>{exp.title}</span>
                                {hasReceipt && (
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--dng-accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="دارای فیش">
                                    <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
                                    <path d="M8 7h8M8 11h8" />
                                  </svg>
                                )}
                              </div>
                              <div className="dng-exp-meta">
                                پرداخت {payerName} · {toFaDigits(exp.splitAmongIds.length)} نفر · {exp.splitMode === 'custom' ? 'دستی' : 'مساوی'}
                              </div>
                            </div>
                            <div className="dng-exp-right">
                              <span className="dng-exp-amount">{formatMoney(exp.amount)}</span>
                              <svg
                                width="15"
                                height="15"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="var(--hy-text-secondary)"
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

                              <div className="dng-exp-footer">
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
                )}
              </div>
            )}

            {/* ── TAB 3: MEMBERS & BALANCES ── */}
            {detailTab === 'members' && (
              <div className="dng-tab-panel">
                <div className="dng-section-head">
                  <h3 className="dng-section-title">تراز حساب‌ها</h3>
                  <button
                    type="button"
                    className="dng-link-btn"
                    onClick={() => {
                      setMembersModalTab('members')
                      setIsDongMembersAndGroupsModalOpen(true)
                    }}
                  >
                    مدیریت اعضا و گروه‌ها
                  </button>
                </div>

                {/* Groups (when defined) */}
                {selectedDongEvent.groups && selectedDongEvent.groups.length > 0 && (
                  <div className="dng-surface-card dng-surface-list">
                    {dongSummary.groupBalances.map((gb) => {
                      const isCreditor = gb.net > 5
                      const isDebtor = gb.net < -5
                      const isExpanded = expandedGroupIds.has(gb.id)
                      return (
                        <div key={gb.id} className="dng-bal-row is-clickable">
                          <div className="dng-bal-head" onClick={() => toggleGroupExpand(gb.id)}>
                            <div className="dng-bal-identity">
                              <div className="dng-avatar-dot" aria-hidden="true">
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                                  <circle cx="9" cy="7" r="4" />
                                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                                </svg>
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div className="dng-bal-name">گروه {gb.name}</div>
                                <div className="dng-bal-sub">
                                  {toFaDigits(gb.memberIds.length)} عضو · پرداخت {formatMoney(gb.paid)} · سهم {formatMoney(gb.share)}
                                </div>
                              </div>
                            </div>

                            <div className="dng-bal-figures">
                              <div className={`dng-bal-net${isCreditor ? ' is-creditor' : isDebtor ? ' is-debtor' : ' is-zero'}`}>
                                {renderSignedMoney(gb.net, true)}
                              </div>
                              <div className="dng-bal-state">
                                {isCreditor ? 'طلبکار' : isDebtor ? 'بدهکار' : 'بی‌حساب'}
                              </div>
                            </div>
                          </div>

                          <MemberPotFigures deposits={gb.deposits} deficitCovered={gb.deficitCovered} formatMoney={formatMoney} />

                          {isExpanded && (
                            <div className="dng-bal-submembers">
                              {gb.memberBalances.map((mb) => {
                                const mCred = mb.net > 5
                                const mDebt = mb.net < -5
                                return (
                                  <div key={mb.id} className="dng-submember-item">
                                    <div>
                                      <div style={{ fontWeight: 700, color: 'var(--hy-text)' }}>{mb.name}</div>
                                      <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)' }}>
                                        پرداخت {formatMoney(mb.paid)} · سهم {formatMoney(mb.share)}
                                      </div>
                                    </div>
                                    <span className={`dng-bal-net${mCred ? ' is-creditor' : mDebt ? ' is-debtor' : ' is-zero'}`} style={{ fontSize: 12.5 }}>
                                      {renderSignedMoney(mb.net, true)}
                                    </span>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Independent members or all members */}
                {(() => {
                  const list =
                    selectedDongEvent.groups && selectedDongEvent.groups.length > 0
                      ? dongSummary.ungroupedBalances
                      : dongSummary.balances
                  if (list.length === 0) return null
                  return (
                    <>
                      {selectedDongEvent.groups && selectedDongEvent.groups.length > 0 && (
                        <div className="dng-section-head">
                          <h3 className="dng-section-title">اعضای مستقل</h3>
                        </div>
                      )}
                      <div className="dng-surface-card dng-surface-list">
                        {list.map((b) => {
                          const isCreditor = b.net > 5
                          const isDebtor = b.net < -5
                          return (
                            <div key={b.id} className="dng-bal-row">
                              <div className="dng-bal-head">
                                <div className="dng-bal-identity">
                                  <div className="dng-avatar-dot" aria-hidden="true">
                                    {b.name.trim().slice(0, 1)}
                                  </div>
                                  <div style={{ minWidth: 0 }}>
                                    <div className="dng-bal-name">{b.name}</div>
                                    <div className="dng-bal-sub">
                                      پرداخت {formatMoney(b.paid)} · سهم {formatMoney(b.share)}
                                    </div>
                                  </div>
                                </div>
                                <div className="dng-bal-figures">
                                  <div className={`dng-bal-net${isCreditor ? ' is-creditor' : isDebtor ? ' is-debtor' : ' is-zero'}`}>
                                    {renderSignedMoney(b.net, true)}
                                  </div>
                                  <div className="dng-bal-state">
                                    {isCreditor ? 'طلبکار' : isDebtor ? 'بدهکار' : 'بی‌حساب'}
                                  </div>
                                </div>
                              </div>
                              <MemberPotFigures deposits={b.deposits} deficitCovered={b.deficitCovered} formatMoney={formatMoney} />
                            </div>
                          )
                        })}
                      </div>
                    </>
                  )
                })()}

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="dng-secondary-btn"
                    style={{ flex: 1 }}
                    onClick={() => {
                      setMembersModalTab('groups')
                      setIsDongMembersAndGroupsModalOpen(true)
                    }}
                  >
                    گروه‌بندی اعضا
                  </button>
                  <button
                    type="button"
                    className="dng-secondary-btn"
                    style={{ flex: 1 }}
                    onClick={() => {
                      setMembersModalTab('madre')
                      setIsDongMembersAndGroupsModalOpen(true)
                    }}
                  >
                    {isMadreKharjEnabled(selectedDongEvent) ? 'مدیریت مادرخرج' : 'تنظیم مادرخرج'}
                  </button>
                </div>
              </div>
            )}

            {/* ────────────────── Modal 1: Streamlined Add / Edit Expense ────────────────── */}
            {isDongExpenseModalOpen && (
              <WindowPopup
                title={editingExpId ? 'ویرایش خرج' : 'ثبت خرج جدید'}
                subtitle={selectedDongEvent.title}
                icon="💸"
                isOpen={true}
                onClose={closeExpenseModal}
                defaultWidth={520}
                defaultHeight={620}
              >
                <div className="dng-modal-body">
                  {/* Focal Amount */}
                  <div className="dng-field">
                    <label className="dng-label">مبلغ خرج</label>
                    <div className="dng-amount-field">
                      <input
                        className="dng-amount-input"
                        inputMode="numeric"
                        placeholder="۰"
                        autoFocus
                        value={newExpAmount}
                        onChange={(e) => handleExpenseAmountChange(e.target.value)}
                      />
                      <span className="dng-amount-unit">{unitLabel}</span>
                    </div>
                  </div>

                  {/* Title & Payer */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                    <div className="dng-field" style={{ gridColumn: 'span 2' }}>
                      <label className="dng-label">عنوان</label>
                      <input
                        className="dng-input"
                        placeholder="مثلاً: بنزین، شام رستوران، خرید سوپرمارکت"
                        value={newExpTitle}
                        onChange={(e) => setNewExpTitle(e.target.value)}
                      />
                    </div>

                    <div className="dng-field" style={{ gridColumn: 'span 2' }}>
                      <label className="dng-label">پرداخت‌کننده</label>
                      <select
                        className="dng-select"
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

                  {/* Split Participants */}
                  <div className="dng-modal-section">
                    <div className="dng-section-head" style={{ padding: 0 }}>
                      <span className="dng-label">تقسیم بین چه کسانی؟</span>
                      <button
                        type="button"
                        className="dng-link-btn"
                        onClick={() => {
                          const allIds = selectedDongEvent.participants.map((p) => p.id)
                          const current = newExpSplits.length > 0 ? newExpSplits : allIds
                          setNewExpSplits(current.length === allIds.length ? [] : allIds)
                        }}
                      >
                        {newExpSplits.length === 0 || newExpSplits.length === selectedDongEvent.participants.length
                          ? 'لغو انتخاب همه'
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

                    <div className="dng-chip-group">
                      {selectedDongEvent.participants.map((p) => {
                        const effectiveSplits =
                          newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((x) => x.id)
                        const isChecked = effectiveSplits.includes(p.id)
                        return (
                          <label key={p.id} className={`dng-toggle-chip${isChecked ? ' is-active' : ''}`}>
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
                            <span>{p.name}</span>
                          </label>
                        )
                      })}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 4 }}>
                      <span className="dng-label">نحوه تقسیم</span>
                      <div className="dng-seg is-inline">
                        <button
                          type="button"
                          className={`dng-seg-btn${newExpSplitMode === 'equal' ? ' is-active' : ''}`}
                          style={{ minHeight: 32, fontSize: 12, padding: '0 14px' }}
                          onClick={() => setNewExpSplitMode('equal')}
                        >
                          مساوی
                        </button>
                        <button
                          type="button"
                          className={`dng-seg-btn${newExpSplitMode === 'custom' ? ' is-active' : ''}`}
                          style={{ minHeight: 32, fontSize: 12, padding: '0 14px' }}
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
                      <div className="dng-summary-line">
                        {(() => {
                          const effectiveSplits =
                            newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((p) => p.id)
                          const totalRials = parseAmountToRials(newExpAmount)
                          if (effectiveSplits.length === 0) return 'هیچ فردی انتخاب نشده است.'
                          if (totalRials <= 0) return `تقسیم مساوی بین ${toFaDigits(effectiveSplits.length)} نفر`
                          return `سهم هر نفر: ${formatMoney(Math.round(totalRials / effectiveSplits.length))}`
                        })()}
                      </div>
                    ) : (
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                          <span className="dng-helper" style={{ fontSize: 11.5 }}>باقیمانده خودکار تقسیم می‌شود</span>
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
                              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--hy-text)' }}>{p.name}</span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, maxWidth: 180 }}>
                                <input
                                  className="field-input tabular-nums"
                                  inputMode="numeric"
                                  style={{ minHeight: 36, height: 36, fontSize: 12.5, textAlign: 'left', direction: 'ltr' }}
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
                            <div className={`dng-summary-line${balanced ? ' is-ok' : ' is-error'}`} style={{ marginTop: 8 }}>
                              <span>جمع: {formatMoney(sumCustomRials)}</span>
                              <span>
                                {diff !== 0 && totalRials > 0
                                  ? diff > 0
                                    ? `باقیمانده ${formatMoney(diff)}`
                                    : `اضافه ${formatMoney(-diff)}`
                                  : 'تراز دقیق'}
                              </span>
                            </div>
                          )
                        })()}
                      </div>
                    )}
                  </div>

                  {/* Compact Receipt Row */}
                  <div className="dng-modal-section">
                    <div className="dng-receipt-row">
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
                      <div style={{ fontSize: 12, color: 'var(--dng-expense-text)', fontWeight: 600 }}>{newExpReceiptError}</div>
                    )}

                    {isSafeReceiptImageUrl(newExpReceipt) && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <button
                          type="button"
                          onClick={() => setPreviewReceipt({ title: newExpTitle || 'فیش هزینه', url: newExpReceipt })}
                          style={{ padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', lineHeight: 0 }}
                        >
                          <img
                            src={newExpReceipt}
                            alt="پیش‌نمایش فیش"
                            style={{ width: 52, height: 52, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--dng-border-strong)' }}
                          />
                        </button>
                        <span className="dng-helper" style={{ flex: 1 }}>فیش پیوست شد</span>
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

                  {/* Primary Action Footer */}
                  <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
                    <button
                      className="dng-primary-btn"
                      type="button"
                      style={{ flex: 1, minHeight: 46 }}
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
                      style={{ minHeight: 46 }}
                      onClick={closeExpenseModal}
                    >
                      انصراف
                    </button>
                  </div>
                </div>
              </WindowPopup>
            )}

            {/* ────────────────── Modal 2: Streamlined Manage Members / Groups / MadreKharj ────────────────── */}
            {isDongMembersAndGroupsModalOpen && (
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
                defaultHeight={640}
              >
                <div className="dng-modal-body" style={{ gap: 14 }}>
                  <div className="dng-tabs" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={membersModalTab === 'members'}
                      className={`dng-tab${membersModalTab === 'members' ? ' is-active' : ''}`}
                      onClick={() => setMembersModalTab('members')}
                    >
                      اعضا
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={membersModalTab === 'groups'}
                      className={`dng-tab${membersModalTab === 'groups' ? ' is-active' : ''}`}
                      onClick={() => setMembersModalTab('groups')}
                    >
                      گروه‌ها
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={membersModalTab === 'madre'}
                      className={`dng-tab${membersModalTab === 'madre' ? ' is-active' : ''}`}
                      onClick={() => setMembersModalTab('madre')}
                    >
                      مادرخرج{isMadreKharjEnabled(selectedDongEvent) ? ' ✓' : ''}
                    </button>
                  </div>

                  {/* TAB: MEMBERS */}
                  {membersModalTab === 'members' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div className="dng-field">
                        <label className="dng-label">مدیر رویداد</label>
                        <select
                          className="dng-select"
                          aria-label="مدیر و تصمیم‌گیرنده رویداد"
                          value={selectedDongEvent.managerParticipantId || selectedDongEvent.participants[0]?.id || ''}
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

                      {!isDongGuest(selectedDongEvent) && (
                        <div className="dng-modal-section">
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

                      <div className="dng-modal-section">
                        <span className="dng-label">لیست اعضا ({toFaDigits(selectedDongEvent.participants.length)})</span>
                        <div>
                          {selectedDongEvent.participants.map((p) => {
                            const userGroups = (selectedDongEvent.groups || []).filter((g) => g.memberIds.includes(p.id))
                            const lockedByPot = memberHasPotRole(selectedDongEvent, p.id)
                            const isReferenced =
                              lockedByPot ||
                              selectedDongEvent.expenses.some((e) => e.paidById === p.id || e.splitAmongIds.includes(p.id))
                            const subText = [
                              ...userGroups.map((g) => g.name),
                              lockedByPot ? 'مادرخرج' : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')

                            return (
                              <div key={p.id} className="dng-list-item">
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
                                      className="dng-link-btn"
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
                                  <div className="dng-list-item-head">
                                    <div style={{ minWidth: 0 }}>
                                      <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--hy-text)' }}>{p.name}</div>
                                      {subText ? (
                                        <div style={{ fontSize: 11.5, color: 'var(--hy-text-secondary)', marginTop: 1 }}>{subText}</div>
                                      ) : null}
                                    </div>
                                    {!isDongGuest(selectedDongEvent) && (
                                      <div style={{ display: 'flex', gap: 2 }}>
                                        <button
                                          type="button"
                                          className="dng-link-btn is-muted"
                                          onClick={() => {
                                            setEditingParticipantId(p.id)
                                            setEditingParticipantName(p.name)
                                          }}
                                        >
                                          ویرایش
                                        </button>
                                        {selectedDongEvent.participants.length > 1 && !isReferenced && (
                                          <button
                                            type="button"
                                            className="dng-link-btn is-danger"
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
                                            حذف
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
                    </div>
                  )}

                  {/* TAB: GROUPS */}
                  {membersModalTab === 'groups' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <p className="dng-helper">
                        اعضای یک خانواده یا هم‌اتاقی‌ها را در یک گروه قرار دهید تا تسویه ساده‌تر شود.
                      </p>

                      <div className="dng-field">
                        <div className="dng-section-head" style={{ padding: 0 }}>
                          <label className="dng-label">{editingGroupId ? 'ویرایش گروه' : 'نام گروه جدید'}</label>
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
                        <input
                          className="dng-input"
                          placeholder="مثلاً: خانواده احمدی، اتاق ۱۰۲"
                          value={groupNameInput}
                          onChange={(e) => setGroupNameInput(e.target.value)}
                        />
                      </div>

                      <div className="dng-field">
                        <div className="dng-section-head" style={{ padding: 0 }}>
                          <span className="dng-label">اعضای گروه</span>
                          <button
                            type="button"
                            className="dng-link-btn"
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

                        <div className="dng-chip-group">
                          {selectedDongEvent.participants.map((p) => {
                            const isSelected = groupSelectedMemberIds.includes(p.id)
                            return (
                              <label key={p.id} className={`dng-toggle-chip${isSelected ? ' is-active' : ''}`}>
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={(e) => {
                                    if (e.target.checked) setGroupSelectedMemberIds([...groupSelectedMemberIds, p.id])
                                    else setGroupSelectedMemberIds(groupSelectedMemberIds.filter((id) => id !== p.id))
                                  }}
                                />
                                <span>{p.name}</span>
                              </label>
                            )
                          })}
                        </div>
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

                      <div className="dng-modal-section">
                        <span className="dng-label">گروه‌های تعریف‌شده</span>
                        {!selectedDongEvent.groups || selectedDongEvent.groups.length === 0 ? (
                          <p className="dng-helper">هنوز گروهی تعریف نشده است.</p>
                        ) : (
                          <div>
                            {selectedDongEvent.groups.map((g) => {
                              const members = g.memberIds
                                .map((mid) => selectedDongEvent.participants.find((p) => p.id === mid)?.name)
                                .filter(Boolean)
                              return (
                                <div key={g.id} className="dng-list-item">
                                  <div className="dng-list-item-head">
                                    <div style={{ minWidth: 0 }}>
                                      <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--hy-text)' }}>{g.name}</div>
                                      <div style={{ fontSize: 12, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                                        {toFaDigits(g.memberIds.length)} عضو · {members.join('، ') || 'بدون عضو'}
                                      </div>
                                    </div>
                                    <div style={{ display: 'flex', gap: 2 }}>
                                      <button
                                        type="button"
                                        className="dng-link-btn is-muted"
                                        onClick={() => {
                                          setEditingGroupId(g.id)
                                          setGroupNameInput(g.name)
                                          setGroupSelectedMemberIds(g.memberIds)
                                        }}
                                      >
                                        ویرایش
                                      </button>
                                      <button
                                        type="button"
                                        className="dng-link-btn is-danger"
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
                                        حذف
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>

                      <button className="dng-secondary-btn" type="button" style={{ width: '100%' }} onClick={() => setMembersModalTab('madre')}>
                        مرحله بعد: مادرخرج (اختیاری)
                      </button>
                    </div>
                  )}

                  {/* TAB: MADRE KHARJ */}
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
                      borderRadius: 12,
                      border: '1px solid var(--hy-border-color)',
                    }}
                  />
                  <button type="button" className="dng-secondary-btn" onClick={() => setPreviewReceipt(null)}>
                    بستن
                  </button>
                </div>
              </WindowPopup>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}
