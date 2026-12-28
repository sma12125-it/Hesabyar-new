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
  const [isCreateDongOpen, setIsCreateDongOpen] = useState(false)
  const [isExpenseListModalOpen, setIsExpenseListModalOpen] = useState(false)
  const [expenseSearchQuery, setExpenseSearchQuery] = useState('')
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

  // Selected Dong detail view states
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

  // Dong Modals & Grouping UI State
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

  // Automatic balanced distribution for "تقسیم دستی"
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
    // If current device is trip owner (not a shared member), full admin rights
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

  // Handle total amount change in expense form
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

  // Reset custom amounts back to equal distribution
  const resetCustomAmountsToEqual = () => {
    if (!selectedDongEvent) return
    const splits = newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((p) => p.id)
    const totalUnits = Number(digitsOnly(newExpAmount)) || 0
    setManualEditedIds(new Set())
    const balanced = recalculateManualDistribution(totalUnits, splits, new Set(), {})
    setNewExpCustomAmounts(balanced)
  }

  // Handle individual user manual amount change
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


  // If URL param is set, sync it with selectedDongId
  if (urlDongId && selectedDongId !== urlDongId) {
    const exists = dongEvents.some((d) => d.id === urlDongId)
    if (exists) {
      setSelectedDongId(urlDongId)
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

  return (
    <div className="app-scroll page-dong" onScroll={(e) => onScroll?.(e.currentTarget.scrollTop > 28)}>
      {/* Unified Hesabyar Page Header */}
      <AppPageHeader
        title="محاسبه دونگ و سفر"
        subtitle="تقسیم هزینه‌های گروهی، تعیین مادرخرج، تراز حساب‌ها و تسویه بدهی‌ها"
      />

      <div>
        {/* If NO event is selected: display sleek list of events and "+ رویداد جدید" button */}
        {!selectedDongEvent ? (
          <div>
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
                  <span className="dng-seg-count">{toFaDigits(activeCount)}</span>
                </button>
                <button
                  className={`dng-seg-btn${dongFilter === 'settled' ? ' is-active' : ''}`}
                  type="button"
                  role="tab"
                  aria-selected={dongFilter === 'settled'}
                  onClick={() => setDongFilter('settled')}
                >
                  <span>تسویه‌شده</span>
                  <span className="dng-seg-count">{toFaDigits(settledCount)}</span>
                </button>
              </div>

              <button
                className="dng-primary-btn"
                type="button"
                onClick={() => {
                  setDongTitle('')
                  setDongMembers(['من'])
                  setDongMemberInput('')
                  setIsCreateDongOpen(true)
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>رویداد جدید</span>
              </button>
            </div>

            {filteredDongEvents.length === 0 ? (
              <div className="dng-empty-card">
                <div className="dng-empty-icon" aria-hidden="true">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <p className="dng-empty-title">
                  {dongFilter === 'active'
                    ? 'هیچ رویداد فعالی وجود ندارد'
                    : 'رویداد تسویه‌شده‌ای موجود نیست'}
                </p>
                <p className="dng-empty-sub">
                  {dongFilter === 'active'
                    ? 'برای تقسیم هزینه‌های سفر، مهمانی یا خرید مشترک، اولین رویداد دونگ خود را بسازید.'
                    : 'وقتی رویدادی را تسویه و پایان دهید، آرشیو آن در این بخش نگهداری می‌شود.'}
                </p>
                {dongFilter === 'active' ? (
                  <button
                    className="dng-primary-btn"
                    type="button"
                    style={{ marginTop: 6 }}
                    onClick={() => {
                      setDongTitle('')
                      setDongMembers(['من'])
                      setDongMemberInput('')
                      setIsCreateDongOpen(true)
                    }}
                  >
                    + ایجاد اولین رویداد دونگ
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="dng-events-grid">
                {filteredDongEvents.map((evt) => {
                  const totalCost = evt.expenses.reduce((sum, e) => sum + e.amount, 0)
                  const groupCount = evt.groups?.length ?? 0
                  return (
                    <article
                      key={evt.id}
                      className={`dng-event-card${evt.settled ? ' is-settled' : ''}`}
                      onClick={() => setSelectedDongId(evt.id)}
                    >
                      <div className="dng-event-head">
                        <div className="dng-event-identity">
                          <div className="dng-event-avatar" aria-hidden="true">
                            {evt.settled ? (
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M20 6 9 17l-5-5" />
                              </svg>
                            ) : (
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                                <circle cx="9" cy="7" r="4" />
                                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                              </svg>
                            )}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div className="dng-event-title">{evt.title}</div>
                            <div className="dng-event-meta">
                              {toFaDigits(evt.participants.length)} نفر
                              {groupCount > 0 ? ` · ${toFaDigits(groupCount)} گروه` : ''}
                              {evt.expenses.length > 0 ? ` · ${toFaDigits(evt.expenses.length)} خرج` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="dng-event-total">
                          <strong className="tabular-nums">{formatMoney(totalCost)}</strong>
                          <small>جمع مخارج</small>
                        </div>
                      </div>

                      <div className="dng-event-chips">
                        <span className={`dng-badge${evt.settled ? ' is-income' : ' is-teal'}`}>
                          {evt.settled ? '✓ تسویه‌شده' : 'در جریان'}
                        </span>
                        {isMadreKharjEnabled(evt) ? (
                          <span className="dng-badge is-info">مادرخرج فعال</span>
                        ) : null}
                        {evt.shareRole === 'member' ? (
                          <span className="dng-badge is-info">اشتراکی</span>
                        ) : null}
                        {evt.pendingApprovals && evt.pendingApprovals.length > 0 ? (
                          <span className="dng-badge is-warn">
                            {toFaDigits(evt.pendingApprovals.length)} در انتظار تأیید
                          </span>
                        ) : null}
                      </div>

                      <div className="dng-event-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          className="dng-secondary-btn"
                          type="button"
                          style={{ flex: 1, minHeight: 36, fontSize: 12 }}
                          onClick={() => setSelectedDongId(evt.id)}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                          <span>مشاهده و تسویه</span>
                        </button>
                        {evt.shareRole === 'member' ? null : (
                          <button
                            className="dng-ghost-btn"
                            type="button"
                            style={{ minHeight: 36, padding: '0 11px' }}
                            title={evt.settled ? 'بازگردانی به رویدادهای فعال' : 'اتمام و انتقال به تسویه شده'}
                            onClick={() => {
                              void saveDongEvent({ ...evt, settled: !evt.settled, settledUpdatedAt: Date.now() })
                              notifyUser(evt.settled ? 'رویداد به حالت فعال برگشت' : 'رویداد پایان یافت و تسویه شد')
                            }}
                          >
                            {evt.settled ? 'فعال‌سازی' : 'تسویه'}
                          </button>
                        )}
                        {evt.shareRole === 'member' ? null : (
                          <button
                            className="dng-ghost-btn is-danger"
                            type="button"
                            style={{ minHeight: 36, padding: '0 11px' }}
                            onClick={() => {
                              if (confirm(`آیا از حذف رویداد «${evt.title}» اطمینان دارید؟`)) {
                                void deleteDongEvent(evt.id)
                                notifyUser('رویداد حذف شد')
                              }
                            }}
                          >
                            حذف
                          </button>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            )}

            {/* Modal for Creating New Dong Event */}
            {isCreateDongOpen && (
              <WindowPopup
                title="ایجاد رویداد دونگ جدید"
                subtitle="سفر، مهمانی، دورهمی یا خریدهای مشترک"
                icon="👥"
                isOpen={true}
                onClose={() => setIsCreateDongOpen(false)}
                defaultWidth={480}
                defaultHeight={520}
              >
                <div className="dng-modal-body">
                  <div className="field-stack">
                    <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--hy-text)' }}>عنوان رویداد</label>
                    <input
                      className="field-input"
                      placeholder="مثلاً: سفر شمال، کافه جمعه، شام تولد"
                      value={dongTitle}
                      onChange={(e) => setDongTitle(e.target.value)}
                    />
                  </div>

                  <div className="dng-panel">
                    <div className="dng-panel-title">
                      <span>افراد حاضر در رویداد</span>
                      <span className="dng-badge is-teal">{toFaDigits(dongMembers.length)} نفر</span>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {dongMembers.map((m, idx) => (
                        <span key={idx} className="dng-member-chip">
                          {editingMemberIdx === idx ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <input
                                className="field-input"
                                style={{ minHeight: 28, height: 28, fontSize: 12, padding: '2px 8px', width: 96 }}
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
                                className="dng-ghost-btn is-success"
                                style={{ minHeight: 26, padding: '0 8px' }}
                                onClick={() => {
                                  if (editingMemberName.trim()) {
                                    const updated = [...dongMembers]
                                    updated[idx] = editingMemberName.trim()
                                    setDongMembers(updated)
                                  }
                                  setEditingMemberIdx(null)
                                }}
                              >
                                ✓
                              </button>
                            </span>
                          ) : (
                            <>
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
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                                </svg>
                              </button>
                              {dongMembers.length > 1 ? (
                                <button
                                  type="button"
                                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--dng-expense-text)', padding: '0 2px', fontSize: 12, fontWeight: 700 }}
                                  title="حذف فرد"
                                  onClick={() => setDongMembers(dongMembers.filter((_, i) => i !== idx))}
                                >
                                  ✕
                                </button>
                              ) : null}
                            </>
                          )}
                        </span>
                      ))}
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        className="field-input"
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
                        + افزودن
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
                        notifyUser('رویداد ساخته شد. گروه‌ها را مشخص کنید؛ تعیین مادرخرج در مرحله بعد اختیاری است.')
                      })
                    }}
                  >
                    ثبت و ایجاد رویداد دونگ
                  </button>
                </div>
              </WindowPopup>
            )}
          </div>
        ) : (
          /* Dedicated Redesigned Event Detail View */
          <div className="dng-detail">
            {/* Compact Single-Row Event Topbar */}
            <div className="dng-detail-topbar">
              <div className="dng-detail-topbar-right">
                <button
                  className="dng-back-btn"
                  type="button"
                  onClick={() => setSelectedDongId(null)}
                  aria-label="بازگشت به لیست رویدادها"
                  title="بازگشت به لیست رویدادها"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </button>
                <div className="dng-detail-title-wrap">
                  <h2 className="dng-detail-title">{selectedDongEvent.title}</h2>
                  <div className="dng-detail-sub">
                    <span className={`dng-badge${selectedDongEvent.settled ? ' is-income' : ' is-teal'}`}>
                      {selectedDongEvent.settled ? '✓ تسویه‌شده' : 'در جریان'}
                    </span>
                    {isDongGuest(selectedDongEvent) ? (
                      <span className="dng-badge is-info">اشتراکی</span>
                    ) : null}
                  </div>
                </div>
              </div>

              {isDongGuest(selectedDongEvent) ? null : (
                <button
                  className={`dng-ghost-btn${selectedDongEvent.settled ? '' : ' is-success'}`}
                  type="button"
                  style={{ minHeight: 34, padding: '0 12px' }}
                  onClick={() => {
                    void saveDongEvent({ ...selectedDongEvent, settled: !selectedDongEvent.settled, settledUpdatedAt: Date.now() })
                    notifyUser(selectedDongEvent.settled ? 'رویداد به حالت فعال بازگردانده شد' : 'رویداد تسویه اعلام شد')
                  }}
                >
                  {selectedDongEvent.settled ? 'فعال‌سازی' : 'پایان و تسویه'}
                </button>
              )}
            </div>

            {/* Clean 2-Button Primary Action Strip */}
            <div className="dng-action-pair">
              <button
                type="button"
                className="dng-primary-btn"
                style={{ minHeight: 44 }}
                onClick={openNewExpenseModal}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>ثبت خرج جدید</span>
              </button>

              <button
                type="button"
                className="dng-secondary-btn"
                style={{ minHeight: 44 }}
                onClick={() => {
                  setMembersModalTab('members')
                  setIsDongMembersAndGroupsModalOpen(true)
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                <span>مدیریت گروه و اعضا</span>
              </button>
            </div>

            {/* Clean 2×2 KPI Grid (Zero Orphan Slot) */}
            <div className="dng-kpi-grid">
              <button
                type="button"
                className="dng-kpi-card is-clickable"
                onClick={() => setIsExpenseListModalOpen(true)}
                title="مشاهده ریز مخارج"
              >
                <span className="dng-kpi-label">مجموع مخارج</span>
                <strong className="dng-kpi-value is-accent tabular-nums">{formatMoney(dongSummary.totalCost)}</strong>
                <span className="dng-kpi-hint">{toFaDigits(selectedDongEvent.expenses.length)} فاکتور ثبت‌شده</span>
              </button>

              <button
                type="button"
                className="dng-kpi-card is-clickable"
                onClick={() => {
                  setMembersModalTab('members')
                  setIsDongMembersAndGroupsModalOpen(true)
                }}
                title="مدیریت اعضا و گروه‌ها"
              >
                <span className="dng-kpi-label">اعضا و گروه‌ها</span>
                <strong className="dng-kpi-value">
                  {toFaDigits(selectedDongEvent.participants.length)} نفر
                  {selectedDongEvent.groups && selectedDongEvent.groups.length > 0
                    ? ` · ${toFaDigits(selectedDongEvent.groups.length)} گروه`
                    : ''}
                </strong>
                <span className="dng-kpi-hint">
                  {selectedDongEvent.groups && selectedDongEvent.groups.length > 0
                    ? 'ویرایش ترکیب گروه'
                    : 'ایجاد گروه جدید'}
                </span>
              </button>

              <div className="dng-kpi-card">
                <span className="dng-kpi-label">تراکنش‌های تسویه</span>
                <strong className="dng-kpi-value is-income">
                  {activeDongTransfers.length === 0
                    ? 'بی‌حساب'
                    : `${toFaDigits(activeDongTransfers.length)} پرداخت`}
                </strong>
                <span className="dng-kpi-hint">
                  {activeDongTransfers.length > 0 && activeDongTransfers.every((t) => t.settled)
                    ? 'همه پرداخت شده‌اند'
                    : 'نیازمند تسویه'}
                </span>
              </div>

              <button
                type="button"
                className="dng-kpi-card is-clickable"
                onClick={() => {
                  setMembersModalTab('madre')
                  setIsDongMembersAndGroupsModalOpen(true)
                }}
                title="تنظیم صندوق مادرخرج"
              >
                <span className="dng-kpi-label">
                  {dongSummary.potActive ? 'موجودی مادرخرج' : 'صندوق مادرخرج'}
                </span>
                <strong
                  className={`dng-kpi-value${
                    dongSummary.potActive
                      ? dongSummary.potBalance < 0
                        ? ' is-expense'
                        : ' is-income'
                      : ''
                  }`}
                >
                  {dongSummary.potActive ? renderSignedMoney(dongSummary.potBalance) : 'غیرفعال'}
                </strong>
                <span className="dng-kpi-hint">
                  {dongSummary.potActive ? 'مشاهده گردش صندوق' : 'فعال‌سازی اختیاری'}
                </span>
              </button>
            </div>

            {/* Pending Approvals Banner */}
            {selectedDongEvent.pendingApprovals && selectedDongEvent.pendingApprovals.length > 0 && (
              <div className="dng-pending-card">
                <div className="dng-section-head">
                  <div className="dng-manager-title">
                    <span>درخواست‌های در انتظار تأیید مدیر ({toFaDigits(selectedDongEvent.pendingApprovals.length)})</span>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--hy-text-secondary)' }}>
                    {selectedDongEvent.shareRole === 'member'
                      ? 'در صف بررسی مدیر'
                      : 'برای اعمال در تراز نهایی بررسی کنید'}
                  </span>
                </div>

                {selectedDongEvent.pendingApprovals.map((req) => (
                  <div key={req.id} className="dng-pending-item">
                    <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--hy-text)' }}>
                        {req.action === 'add-expense' ? 'ثبت خرج جدید: ' : 'حذف خرج: '}
                        <b>{req.expense.title}</b> · <span className="tabular-nums">{formatMoney(req.expense.amount)}</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                        پیشنهاد از: <b>{req.proposedByName}</b> · پرداخت: {dongPayerLabel(selectedDongEvent, req.expense.paidById)}
                      </div>
                      {isSafeReceiptImageUrl(req.expense.receiptPhoto) ? (
                        <button
                          type="button"
                          className="dng-ghost-btn is-accent"
                          style={{ marginTop: 6, minHeight: 28 }}
                          onClick={() => setPreviewReceipt({ title: req.expense.title, url: req.expense.receiptPhoto! })}
                        >
                          مشاهده فیش پیوست‌شده
                        </button>
                      ) : null}
                    </div>

                    {selectedDongEvent.shareRole === 'member' ? (
                      <span className="dng-badge is-warn">در انتظار تأیید</span>
                    ) : (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="dng-ghost-btn is-success"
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
                            notifyUser('درخواست با موفقیت تأیید و در رویداد اعمال شد')
                          }}
                        >
                          ✓ تأیید و اعمال
                        </button>
                        <button
                          type="button"
                          className="dng-ghost-btn is-danger"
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
                          ✕ رد
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Compact Expense Ledger Banner (no duplicate giant total!) */}
            <div
              className="dng-ledger-banner"
              role="button"
              tabIndex={0}
              onClick={() => setIsExpenseListModalOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setIsExpenseListModalOpen(true)
                }
              }}
            >
              <div className="dng-ledger-banner-info">
                <div className="dng-ledger-banner-icon" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
                    <path d="M8 7h8M8 11h8M8 15h5" />
                  </svg>
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="dng-ledger-banner-title">ریز مخارج و فاکتورها</div>
                  <div className="dng-ledger-banner-sub">
                    {selectedDongEvent.expenses.length > 0
                      ? 'جستجو، ویرایش، فیش‌ها و سهم دقیق هر نفر'
                      : 'هنوز خرجی ثبت نشده است'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="dng-primary-btn"
                style={{ minHeight: 36, fontSize: 12, padding: '0 12px' }}
                onClick={(e) => {
                  e.stopPropagation()
                  setIsExpenseListModalOpen(true)
                }}
              >
                <span>مشاهده ({toFaDigits(selectedDongEvent.expenses.length)})</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
            </div>

            <MadreKharjOverview
              event={selectedDongEvent}
              summary={dongSummary}
              formatMoney={formatMoney}
              onEdit={() => {
                setMembersModalTab('madre')
                setIsDongMembersAndGroupsModalOpen(true)
              }}
            />

            {/* Participant & Group Balances Section */}
            <section className="dng-section-card">
              <div className="dng-section-head">
                <h3 className="dng-section-title">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="var(--dng-accent)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 3v18h18" />
                    <path d="M7 16v-4M12 16V8M17 16v-6" />
                  </svg>
                  <span>تراز اعضا و گروه‌ها</span>
                </h3>
                <button
                  type="button"
                  className="dng-ghost-btn"
                  onClick={() => {
                    setMembersModalTab('groups')
                    setIsDongMembersAndGroupsModalOpen(true)
                  }}
                >
                  مدیریت گروه‌ها
                </button>
              </div>

              {selectedDongEvent.groups && selectedDongEvent.groups.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="dng-section-sublabel">
                    <span>تراز تجمیعی گروه‌ها</span>
                    <span style={{ fontSize: 10.5, opacity: 0.85 }}>برای تفکیک اعضا لمس کنید</span>
                  </div>

                  <div className="dng-group-grid">
                    {dongSummary.groupBalances.map((gb) => {
                      const isCreditor = gb.net > 5
                      const isDebtor = gb.net < -5
                      const isExpanded = expandedGroupIds.has(gb.id)

                      return (
                        <div
                          key={gb.id}
                          className={`dng-balance-card is-clickable${isCreditor ? ' is-creditor' : isDebtor ? ' is-debtor' : ''}`}
                          onClick={() => {
                            setExpandedGroupIds((prev) => {
                              const next = new Set(prev)
                              if (next.has(gb.id)) next.delete(gb.id)
                              else next.add(gb.id)
                              return next
                            })
                          }}
                        >
                          <div className="dng-balance-head">
                            <div className="dng-balance-name">
                              <span>گروه {gb.name}</span>
                              <span className="dng-badge is-info">{toFaDigits(gb.memberIds.length)} عضو</span>
                            </div>
                            <span className={`dng-badge${isCreditor ? ' is-income' : isDebtor ? ' is-expense' : ' is-neutral'}`}>
                              {isCreditor ? 'طلبکار' : isDebtor ? 'بدهکار' : 'بی‌حساب'}
                            </span>
                          </div>

                          <div className="dng-balance-row">
                            <span>پرداختی گروه</span>
                            <b className="tabular-nums">{formatMoney(gb.paid)}</b>
                          </div>
                          <MemberPotFigures deposits={gb.deposits} deficitCovered={gb.deficitCovered} formatMoney={formatMoney} />
                          <div className="dng-balance-row">
                            <span>سهم مصرفی</span>
                            <b className="tabular-nums">{formatMoney(gb.share)}</b>
                          </div>
                          <div className="dng-balance-net">
                            <span>تراز نهایی</span>
                            <span>{renderSignedMoney(gb.net, true)}</span>
                          </div>

                          <div className="dng-expand-hint">
                            <span>{isExpanded ? 'بستن تفکیک اعضا' : 'مشاهده تفکیک اعضای گروه'}</span>
                            <svg
                              width="15"
                              height="15"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.3"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              style={{ transform: isExpanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.16s ease' }}
                              aria-hidden="true"
                            >
                              <path d="m6 9 6 6 6-6" />
                            </svg>
                          </div>

                          {isExpanded && (
                            <div className="dng-submember-list" onClick={(e) => e.stopPropagation()}>
                              {gb.memberBalances.map((mb) => {
                                const mCreditor = mb.net > 5
                                const mDebtor = mb.net < -5
                                return (
                                  <div key={mb.id} className="dng-submember-row">
                                    <div className="dng-submember-top">
                                      <span>{mb.name}</span>
                                      <span style={{ color: mCreditor ? 'var(--dng-income-text)' : mDebtor ? 'var(--dng-expense-text)' : 'var(--hy-text-secondary)' }}>
                                        {renderSignedMoney(mb.net, true)}
                                      </span>
                                    </div>
                                    <div className="dng-balance-row" style={{ fontSize: 11 }}>
                                      <span>پرداخت: {formatMoney(mb.paid)}</span>
                                      <span>سهم: {formatMoney(mb.share)}</span>
                                    </div>
                                    <MemberPotFigures deposits={mb.deposits} deficitCovered={mb.deficitCovered} formatMoney={formatMoney} />
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {/* Ungrouped Participants */}
                  {dongSummary.ungroupedBalances.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div className="dng-section-sublabel">
                        <span>اعضای مستقل (خارج از گروه‌ها)</span>
                      </div>
                      <div className="dng-member-grid">
                        {dongSummary.ungroupedBalances.map((b) => {
                          const isCreditor = b.net > 5
                          const isDebtor = b.net < -5
                          return (
                            <div
                              key={b.id}
                              className={`dng-balance-card${isCreditor ? ' is-creditor' : isDebtor ? ' is-debtor' : ''}`}
                              style={{ padding: '11px 12px' }}
                            >
                              <div className="dng-balance-head">
                                <span className="dng-balance-name" style={{ fontSize: 13 }}>{b.name}</span>
                                <span className={`dng-badge${isCreditor ? ' is-income' : isDebtor ? ' is-expense' : ' is-neutral'}`} style={{ fontSize: 10.5, padding: '2px 7px' }}>
                                  {isCreditor ? 'طلبکار' : isDebtor ? 'بدهکار' : 'بی‌حساب'}
                                </span>
                              </div>
                              <div className="dng-balance-row" style={{ fontSize: 11 }}>
                                <span>پرداخت</span>
                                <b className="tabular-nums">{formatMoney(b.paid)}</b>
                              </div>
                              <MemberPotFigures deposits={b.deposits} deficitCovered={b.deficitCovered} formatMoney={formatMoney} />
                              <div className="dng-balance-row" style={{ fontSize: 11 }}>
                                <span>سهم</span>
                                <b className="tabular-nums">{formatMoney(b.share)}</b>
                              </div>
                              <div className="dng-balance-net" style={{ fontSize: 12 }}>
                                <span>تراز</span>
                                <span>{renderSignedMoney(b.net, true)}</span>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="dng-member-grid">
                    {dongSummary.balances.map((b) => {
                      const isCreditor = b.net > 5
                      const isDebtor = b.net < -5
                      return (
                        <div
                          key={b.id}
                          className={`dng-balance-card${isCreditor ? ' is-creditor' : isDebtor ? ' is-debtor' : ''}`}
                          style={{ padding: '11px 12px' }}
                        >
                          <div className="dng-balance-head">
                            <span className="dng-balance-name" style={{ fontSize: 13 }}>{b.name}</span>
                            <span className={`dng-badge${isCreditor ? ' is-income' : isDebtor ? ' is-expense' : ' is-neutral'}`} style={{ fontSize: 10.5, padding: '2px 7px' }}>
                              {isCreditor ? 'طلبکار' : isDebtor ? 'بدهکار' : 'بی‌حساب'}
                            </span>
                          </div>
                          <div className="dng-balance-row" style={{ fontSize: 11 }}>
                            <span>پرداخت</span>
                            <b className="tabular-nums">{formatMoney(b.paid)}</b>
                          </div>
                          <MemberPotFigures deposits={b.deposits} deficitCovered={b.deficitCovered} formatMoney={formatMoney} />
                          <div className="dng-balance-row" style={{ fontSize: 11 }}>
                            <span>سهم</span>
                            <b className="tabular-nums">{formatMoney(b.share)}</b>
                          </div>
                          <div className="dng-balance-net" style={{ fontSize: 12 }}>
                            <span>تراز</span>
                            <span>{renderSignedMoney(b.net, true)}</span>
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  <div className="dng-info-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <span>
                      <b>گروه‌بندی:</b> اعضای یک خانواده یا هم‌اتاقی‌ها را می‌توانید در یک گروه قرار دهید تا تسویه ساده‌تر شود.
                    </span>
                    <button
                      type="button"
                      className="dng-ghost-btn is-accent"
                      onClick={() => {
                        setMembersModalTab('groups')
                        setIsDongMembersAndGroupsModalOpen(true)
                      }}
                    >
                      + ایجاد گروه
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Settlement Calculator Section */}
            <section className="dng-section-card">
              <div className="dng-section-head">
                <h3 className="dng-section-title">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="var(--dng-accent)" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m16 3 4 4-4 4" />
                    <path d="M20 7H4" />
                    <path d="m8 21-4-4 4-4" />
                    <path d="M4 17h16" />
                  </svg>
                  <span>تسویه حساب نهایی</span>
                </h3>
                {activeDongTransfers.length > 0 && activeDongTransfers.every((t) => t.settled) ? (
                  <span className="dng-badge is-income">✓ تمام پرداخت‌ها انجام شد</span>
                ) : null}
              </div>

              {dongSummary.potActive ? (
                <div className="dng-info-box">
                  موجودی مادرخرج {renderSignedMoney(dongSummary.potBalance)} است. واریز هر عضو جزو آورده اوست و سهمش از خرج‌های مادرخرج جزو مصرف حساب می‌شود.
                  {dongSummary.potBalance > 5 ? ' مانده صندوق در همین فهرست به طلبکارها برمی‌گردد.' : ''}
                  {dongSummary.potBalance < -5 ? ' کسری صندوق را مسئول مادرخرج از جیب داده و در طلب او حساب شده است.' : ''}
                </div>
              ) : null}

              {selectedDongEvent.groups && selectedDongEvent.groups.length > 0 && (
                <div className="dng-seg">
                  <button
                    type="button"
                    className={`dng-seg-btn${settlementViewMode === 'group' ? ' is-active' : ''}`}
                    onClick={() => setSettlementViewMode('group')}
                  >
                    <span>تجمیعی گروه‌ها</span>
                    <span className="dng-seg-count">{toFaDigits(dongSummary.groupTransfers.length)}</span>
                  </button>
                  <button
                    type="button"
                    className={`dng-seg-btn${settlementViewMode === 'individual' ? ' is-active' : ''}`}
                    onClick={() => setSettlementViewMode('individual')}
                  >
                    <span>فردی مستقیم</span>
                    <span className="dng-seg-count">{toFaDigits(dongSummary.transfers.length)}</span>
                  </button>
                </div>
              )}

              {activeDongTransfers.length === 0 ? (
                <div className="dng-info-box" style={{ background: 'var(--dng-income-bg)', borderColor: 'var(--dng-income-border)', color: 'var(--dng-income-text)', fontWeight: 700, textAlign: 'center' }}>
                  تمام حساب‌ها کاملاً برابر است و کسی به دیگری بدهکار نیست!
                </div>
              ) : (
                <div className="dng-transfer-list">
                  {activeDongTransfers.map((tr) => (
                    <div key={tr.id} className={`dng-transfer-row${tr.settled ? ' is-settled' : ''}`}>
                      <div className="dng-transfer-top">
                        <div className="dng-transfer-flow">
                          <span className="dng-transfer-from">{tr.fromName}</span>
                          <span className="dng-transfer-arrow">← به ←</span>
                          <span className="dng-transfer-to">{tr.toName}</span>
                        </div>
                        <span className={`dng-badge${tr.settled ? ' is-income' : ' is-expense'}`}>
                          {tr.settled ? 'پرداخت‌شده' : 'در انتظار پرداخت'}
                        </span>
                      </div>

                      <div className="dng-transfer-bottom">
                        <span className="dng-transfer-amount tabular-nums">{formatMoney(tr.amount)}</span>
                        <button
                          type="button"
                          className={tr.settled ? 'dng-ghost-btn is-success' : 'dng-primary-btn'}
                          style={{ minHeight: 34, fontSize: 11.5, padding: '0 12px' }}
                          onClick={() => {
                            const nextSettled = new Set(selectedDongEvent.settledTransfers || [])
                            const wasSettled = nextSettled.has(tr.id)
                            if (wasSettled) {
                              nextSettled.delete(tr.id)
                              notifyUser(`وضعیت پرداخت ${tr.fromName} به حالت تسویه نشده بازگشت`)
                            } else {
                              nextSettled.add(tr.id)
                              notifyUser(`تسویه پرداخت ${tr.fromName} به ${tr.toName} ثبت شد`)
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
                          {tr.settled ? '✓ تسویه‌شده (لغو)' : 'ثبت تسویه'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* ────────────────── Modal 1: Add / Edit Dong Expense Modal ────────────────── */}
            {isDongExpenseModalOpen && (
              <WindowPopup
                title={editingExpId ? 'ویرایش خرج رویداد' : 'ثبت خرج جدید در رویداد'}
                subtitle={selectedDongEvent.title}
                icon="💸"
                isOpen={true}
                onClose={() => {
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
                }}
                defaultWidth={540}
                defaultHeight={640}
              >
                <div className="dng-modal-body">
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 5, display: 'block' }}>
                      عنوان خرج
                    </label>
                    <input
                      className="field-input"
                      placeholder="مثلاً: بنزین، ناهار رستوران، خرید سوپرمارکت"
                      value={newExpTitle}
                      autoFocus
                      onChange={(e) => setNewExpTitle(e.target.value)}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 5, display: 'block' }}>
                        مبلغ کل ({unitLabel})
                      </label>
                      <input
                        className="field-input"
                        inputMode="numeric"
                        placeholder={`مبلغ (${unitLabel})`}
                        value={newExpAmount}
                        onChange={(e) => handleExpenseAmountChange(e.target.value)}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 5, display: 'block' }}>
                        پرداخت‌کننده
                      </label>
                      <select
                        className="field-input dng-select"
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

                  {/* Participant Selection & Split Mode */}
                  <div className="dng-panel">
                    <div className="dng-section-head">
                      <span className="dng-panel-title">این هزینه مربوط به چه کسانی است؟</span>
                      <button
                        type="button"
                        className="dng-ghost-btn"
                        style={{ minHeight: 28, fontSize: 11 }}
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11, color: 'var(--hy-text-secondary)', fontWeight: 700 }}>
                          انتخاب سریع گروه:
                        </span>
                        {selectedDongEvent.groups.map((g) => {
                          const allGroupInSplits = g.memberIds.every((mid) =>
                            (newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((x) => x.id)).includes(mid)
                          )
                          return (
                            <button
                              key={g.id}
                              type="button"
                              className={`dng-ghost-btn${allGroupInSplits ? ' is-accent' : ''}`}
                              style={{ minHeight: 28, fontSize: 11 }}
                              onClick={() => {
                                const effective = newExpSplits.length > 0 ? [...newExpSplits] : selectedDongEvent.participants.map((x) => x.id)
                                if (allGroupInSplits) {
                                  setNewExpSplits(effective.filter((id) => !g.memberIds.includes(id)))
                                } else {
                                  setNewExpSplits(Array.from(new Set([...effective, ...g.memberIds])))
                                }
                              }}
                            >
                              {allGroupInSplits ? `✓ ${g.name}` : `+ ${g.name}`}
                            </button>
                          )
                        })}
                      </div>
                    )}

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {selectedDongEvent.participants.map((p) => {
                        const effectiveSplits =
                          newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((x) => x.id)
                        const isChecked = effectiveSplits.includes(p.id)
                        return (
                          <label key={p.id} className={`dng-check-chip${isChecked ? ' is-checked' : ''}`}>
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

                    <div style={{ paddingTop: 10, borderTop: '1px solid var(--dng-border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div className="dng-section-head">
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--hy-text-secondary)' }}>
                          نحوه تقسیم سهم
                        </span>
                        <div className="dng-seg is-inline">
                          <button
                            type="button"
                            className={`dng-seg-btn${newExpSplitMode === 'equal' ? ' is-active' : ''}`}
                            style={{ padding: '5px 12px', fontSize: 11.5 }}
                            onClick={() => setNewExpSplitMode('equal')}
                          >
                            مساوی
                          </button>
                          <button
                            type="button"
                            className={`dng-seg-btn${newExpSplitMode === 'custom' ? ' is-active' : ''}`}
                            style={{ padding: '5px 12px', fontSize: 11.5 }}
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
                        <div
                          style={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            color: 'var(--dng-accent)',
                            background: 'var(--dng-accent-soft)',
                            border: '1px solid var(--dng-accent-border)',
                            padding: '8px 11px',
                            borderRadius: 10,
                          }}
                        >
                          {(() => {
                            const effectiveSplits =
                              newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((p) => p.id)
                            const totalRials = parseAmountToRials(newExpAmount)
                            if (effectiveSplits.length === 0) return 'هیچ فردی انتخاب نشده است.'
                            if (totalRials <= 0)
                              return `هزینه به صورت برابر بین ${toFaDigits(effectiveSplits.length)} نفر تقسیم می‌شود.`
                            const perShare = Math.round(totalRials / effectiveSplits.length)
                            return `سهم مساوی هر نفر: ${formatMoney(perShare)} (${toFaDigits(effectiveSplits.length)} نفر)`
                          })()}
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div className="dng-section-head">
                            <span style={{ fontSize: 11, color: 'var(--hy-text-secondary)' }}>
                              باقیمانده بین سایر اعضا به‌طور مساوی توزیع می‌شود
                            </span>
                            <button
                              type="button"
                              className="dng-ghost-btn"
                              style={{ minHeight: 26, fontSize: 11 }}
                              onClick={resetCustomAmountsToEqual}
                            >
                              توزیع مساوی
                            </button>
                          </div>
                          {selectedDongEvent.participants.map((p) => {
                            const effectiveSplits =
                              newExpSplits.length > 0 ? newExpSplits : selectedDongEvent.participants.map((x) => x.id)
                            if (!effectiveSplits.includes(p.id)) return null
                            const isManuallySet = manualEditedIds.has(p.id)
                            return (
                              <div key={p.id} className={`dng-manual-row${isManuallySet ? ' is-manual' : ''}`}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>{p.name}</span>
                                  <span style={{ fontSize: 10.5, color: isManuallySet ? 'var(--dng-info-text)' : 'var(--hy-text-secondary)' }}>
                                    {isManuallySet ? 'دستی' : 'خودکار'}
                                  </span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flex: 1, maxWidth: 185 }}>
                                  <input
                                    className="field-input"
                                    inputMode="numeric"
                                    style={{ minHeight: 34, height: 34, fontSize: 12, textAlign: 'left', direction: 'ltr' }}
                                    placeholder="مبلغ"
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
                              <div
                                style={{
                                  fontSize: 11.5,
                                  padding: '8px 11px',
                                  borderRadius: 10,
                                  background: balanced ? 'var(--dng-income-bg)' : 'var(--dng-expense-bg)',
                                  border: `1px solid ${balanced ? 'var(--dng-income-border)' : 'var(--dng-expense-border)'}`,
                                  color: balanced ? 'var(--dng-income-text)' : 'var(--dng-expense-text)',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  fontWeight: 700,
                                }}
                              >
                                <span>جمع سهم‌ها: {formatMoney(sumCustomRials)}</span>
                                {diff !== 0 && totalRials > 0 ? (
                                  <span>
                                    {diff > 0 ? `باقیمانده: ${formatMoney(diff)}` : `اضافه: ${formatMoney(-diff)}`}
                                  </span>
                                ) : (
                                  <span>✓ تراز دقیق</span>
                                )}
                              </div>
                            )
                          })()}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Receipt Upload Zone */}
                  <div className="dng-receipt-zone">
                    <div className="dng-section-head">
                      <span className="dng-panel-title">پیوست فیش یا رسید (اختیاری)</span>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <label className="dng-ghost-btn" style={{ cursor: newExpReceiptBusy ? 'wait' : 'pointer', margin: 0 }}>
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
                        <label className="dng-ghost-btn is-accent" style={{ cursor: newExpReceiptBusy ? 'wait' : 'pointer', margin: 0 }}>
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

                    {newExpReceiptBusy ? (
                      <div style={{ fontSize: 11.5, color: 'var(--hy-text-secondary)' }}>در حال پردازش و فشرده‌سازی تصویر…</div>
                    ) : null}

                    {newExpReceiptError ? (
                      <div style={{ fontSize: 11.5, color: 'var(--dng-expense-text)', fontWeight: 700 }}>{newExpReceiptError}</div>
                    ) : null}

                    {isSafeReceiptImageUrl(newExpReceipt) ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => setPreviewReceipt({ title: newExpTitle || 'فیش هزینه', url: newExpReceipt })}
                          style={{ padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', lineHeight: 0 }}
                          title="بزرگ‌نمایی فیش"
                        >
                          <img
                            src={newExpReceipt}
                            alt="پیش‌نمایش فیش"
                            style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--dng-border-strong)' }}
                          />
                        </button>
                        <div style={{ flex: 1, minWidth: 120, fontSize: 11.5, color: 'var(--hy-text-secondary)' }}>
                          فیش پیوست شد. برای مشاهده کامل روی تصویر بزنید.
                        </div>
                        <button
                          type="button"
                          className="dng-ghost-btn is-danger"
                          onClick={() => {
                            setNewExpReceipt(undefined)
                            setNewExpReceiptError(null)
                          }}
                        >
                          حذف فیش
                        </button>
                      </div>
                    ) : (
                      <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)' }}>
                        فرمت‌های مجاز: JPG، PNG یا WebP (حداکثر ۱۰ مگابایت، فشرده‌سازی خودکار)
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
                    <button
                      className="dng-primary-btn"
                      type="button"
                      style={{ flex: 1, minHeight: 44 }}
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
                          notifyUser('حداقل یک نفر را برای پرداخت دونگ انتخاب کنید')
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
                          notifyUser('خرج جدید برای بررسی و تأیید مدیر رویداد ارسال شد')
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
                          notifyUser('خرج ویرایش و اصلاح شد')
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
                          notifyUser('خرج ثبت شد و دونگ‌ها محاسبه شدند')
                        }

                        void saveDongEvent({ ...selectedDongEvent, expenses: updatedExpenses })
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
                      }}
                    >
                      {editingExpId ? 'ذخیره تغییرات خرج' : 'ثبت خرج در رویداد'}
                    </button>
                    <button
                      type="button"
                      className="dng-secondary-btn"
                      style={{ minHeight: 44 }}
                      onClick={() => {
                        setIsDongExpenseModalOpen(false)
                        setEditingExpId(null)
                        setNewExpTitle('')
                        setNewExpAmount('')
                        setNewExpReceipt(undefined)
                        setNewExpReceiptError(null)
                      }}
                    >
                      انصراف
                    </button>
                  </div>
                </div>
              </WindowPopup>
            )}

            {/* ────────────────── Modal 2: Manage Participants & Groups Modal ────────────────── */}
            {isDongMembersAndGroupsModalOpen && (
              <WindowPopup
                title="تنظیم گروه، اعضا و مادرخرج"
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
                defaultWidth={600}
                defaultHeight={680}
              >
                <div className="dng-modal-body">
                  <div className="dng-seg">
                    <button
                      type="button"
                      className={`dng-seg-btn${membersModalTab === 'members' ? ' is-active' : ''}`}
                      onClick={() => setMembersModalTab('members')}
                    >
                      ۱. افراد
                    </button>
                    <button
                      type="button"
                      className={`dng-seg-btn${membersModalTab === 'groups' ? ' is-active' : ''}`}
                      onClick={() => setMembersModalTab('groups')}
                    >
                      ۲. گروه‌ها
                    </button>
                    <button
                      type="button"
                      className={`dng-seg-btn${membersModalTab === 'madre' ? ' is-active' : ''}`}
                      onClick={() => setMembersModalTab('madre')}
                    >
                      ۳. مادرخرج{isMadreKharjEnabled(selectedDongEvent) ? ' ✓' : ''}
                    </button>
                  </div>

                  {/* TAB 1: MEMBERS */}
                  {membersModalTab === 'members' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      {isDongGuest(selectedDongEvent) ? (
                        <div className="dng-info-box">
                          این سفر با شما به اشتراک گذاشته شده است. ثبت خرج‌های جدید به‌عنوان پیشنهاد برای تأیید مدیر ارسال می‌شود.
                        </div>
                      ) : null}

                      {/* Event Manager Card with FIXED non-clipped <select> */}
                      <div className="dng-manager-card">
                        <div className="dng-manager-head">
                          <span className="dng-manager-title">مدیر و تصمیم‌گیرنده رویداد</span>
                          <span style={{ fontSize: 11, color: 'var(--hy-text-secondary)' }}>
                            مسئول تأیید هزینه‌های اشتراکی
                          </span>
                        </div>
                        <select
                          className="field-input dng-select"
                          aria-label="مدیر و تصمیم‌گیرنده رویداد"
                          value={selectedDongEvent.managerParticipantId || selectedDongEvent.participants[0]?.id || ''}
                          disabled={selectedDongEvent.shareRole === 'member'}
                          onChange={(e) => {
                            const newMgrId = e.target.value
                            void saveDongEvent({ ...selectedDongEvent, managerParticipantId: newMgrId })
                            const name = selectedDongEvent.participants.find((p) => p.id === newMgrId)?.name
                            notifyUser(`مدیریت رویداد به «${name}» واگذار گردید`)
                          }}
                        >
                          {selectedDongEvent.participants.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}{p.id === (selectedDongEvent.managerParticipantId || selectedDongEvent.participants[0]?.id) ? ' (مدیر فعلی)' : ''}
                            </option>
                          ))}
                        </select>
                        {selectedDongEvent.shareRole === 'member' && (
                          <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)' }}>
                            تنها مدیر رویداد اجازه واگذاری مدیریت و تغییر ساختار گروه را دارد.
                          </div>
                        )}
                      </div>

                      {isDongGuest(selectedDongEvent) ? null : (
                        <div className="dng-panel">
                          <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--hy-text)' }}>
                            افزودن فرد جدید
                          </label>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <input
                              className="field-input"
                              style={{ flex: 1 }}
                              placeholder="نام فرد جدید (مثلاً: علی رضایی)"
                              value={eventNewMemberInput}
                              onChange={(e) => setEventNewMemberInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && eventNewMemberInput.trim()) {
                                  e.preventDefault()
                                  const newName = eventNewMemberInput.trim()
                                  const newId = `p_${Date.now()}`
                                  void saveDongEvent({
                                    ...selectedDongEvent,
                                    participants: [...selectedDongEvent.participants, { id: newId, name: newName }],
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
                                  const newId = `p_${Date.now()}`
                                  void saveDongEvent({
                                    ...selectedDongEvent,
                                    participants: [...selectedDongEvent.participants, { id: newId, name: newName }],
                                  })
                                  setEventNewMemberInput('')
                                  notifyUser(`${newName} اضافه شد`)
                                }
                              }}
                            >
                              + افزودن
                            </button>
                          </div>
                        </div>
                      )}

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div className="dng-section-sublabel">
                          <span>لیست اعضای رویداد ({toFaDigits(selectedDongEvent.participants.length)} نفر)</span>
                        </div>
                        {selectedDongEvent.participants.map((p) => {
                          const userGroups = (selectedDongEvent.groups || []).filter((g) => g.memberIds.includes(p.id))
                          const lockedByPot = memberHasPotRole(selectedDongEvent, p.id)
                          const isReferencedInExpenses =
                            lockedByPot ||
                            selectedDongEvent.expenses.some((e) => e.paidById === p.id || e.splitAmongIds.includes(p.id))

                          return (
                            <div key={p.id} className="dng-row-card">
                              {editingParticipantId === p.id ? (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <input
                                    className="field-input"
                                    style={{ minHeight: 36, height: 36, fontSize: 12.5, flex: 1 }}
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
                                        notifyUser('نام فرد ویرایش شد')
                                      } else if (e.key === 'Escape') {
                                        setEditingParticipantId(null)
                                      }
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="dng-ghost-btn is-success"
                                    onClick={() => {
                                      if (editingParticipantName.trim()) {
                                        void saveDongEvent({
                                          ...selectedDongEvent,
                                          participants: selectedDongEvent.participants.map((item) =>
                                            item.id === p.id ? { ...item, name: editingParticipantName.trim() } : item
                                          ),
                                        })
                                        notifyUser('نام فرد ویرایش شد')
                                      }
                                      setEditingParticipantId(null)
                                    }}
                                  >
                                    ذخیره
                                  </button>
                                  <button
                                    type="button"
                                    className="dng-ghost-btn"
                                    onClick={() => setEditingParticipantId(null)}
                                  >
                                    انصراف
                                  </button>
                                </div>
                              ) : (
                                <div className="dng-row-card-head">
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                                    <span style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--hy-text)' }}>{p.name}</span>
                                    {userGroups.map((g) => (
                                      <span key={g.id} className="dng-badge is-info">
                                        {g.name}
                                      </span>
                                    ))}
                                    {lockedByPot ? (
                                      <span className="dng-badge is-neutral">مادرخرج</span>
                                    ) : null}
                                  </div>

                                  {isDongGuest(selectedDongEvent) ? null : (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                      <button
                                        type="button"
                                        className="dng-ghost-btn"
                                        onClick={() => {
                                          setEditingParticipantId(p.id)
                                          setEditingParticipantName(p.name)
                                        }}
                                      >
                                        ویرایش
                                      </button>
                                      {selectedDongEvent.participants.length > 1 && !isReferencedInExpenses ? (
                                        <button
                                          type="button"
                                          className="dng-ghost-btn is-danger"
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
                                              notifyUser(`${p.name} از رویداد حذف شد`)
                                            }
                                          }}
                                        >
                                          حذف
                                        </button>
                                      ) : null}
                                    </div>
                                  )}
                                </div>
                              )}
                              <DongMemberShare event={selectedDongEvent} participant={p} />
                            </div>
                          )
                        })}
                      </div>

                      <div className="dng-info-box">
                        بعد از ثبت اعضا، گروه‌ها را مشخص کنید. تعیین مادرخرج در مرحله سوم اختیاری است.
                      </div>
                      <button className="dng-primary-btn is-block" type="button" onClick={() => setMembersModalTab('groups')}>
                        مرحله بعد: گروه‌بندی
                      </button>
                    </div>
                  )}

                  {/* TAB 2: GROUPS */}
                  {membersModalTab === 'groups' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div className="dng-info-box">
                        اعضای یک خانواده یا هم‌اتاقی‌ها را در یک گروه قرار دهید تا سهم و پرداخت‌هایشان تجمیع و تسویه نهایی ساده‌تر شود.
                      </div>

                      <div className="dng-panel">
                        <div className="dng-section-head">
                          <span className="dng-panel-title">
                            {editingGroupId ? 'ویرایش مشخصات گروه' : 'تعریف گروه جدید'}
                          </span>
                          {editingGroupId ? (
                            <button
                              type="button"
                              className="dng-ghost-btn"
                              onClick={() => {
                                setEditingGroupId(null)
                                setGroupNameInput('')
                                setGroupSelectedMemberIds([])
                              }}
                            >
                              انصراف از ویرایش
                            </button>
                          ) : null}
                        </div>

                        <div>
                          <label style={{ fontSize: 12, fontWeight: 700, marginBottom: 5, display: 'block' }}>
                            نام گروه
                          </label>
                          <input
                            className="field-input"
                            placeholder="مثلاً: خانواده احمدی، اتاق ۱۰۲، تیم فنی"
                            value={groupNameInput}
                            onChange={(e) => setGroupNameInput(e.target.value)}
                          />
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                          <div className="dng-section-head">
                            <label style={{ fontSize: 12, fontWeight: 700 }}>اعضای گروه</label>
                            <button
                              type="button"
                              className="dng-ghost-btn"
                              style={{ minHeight: 28, fontSize: 11 }}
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

                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {selectedDongEvent.participants.map((p) => {
                              const isSelected = groupSelectedMemberIds.includes(p.id)
                              return (
                                <label key={p.id} className={`dng-check-chip${isSelected ? ' is-checked' : ''}`}>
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
                              notifyUser('حداقل یک نفر را به عنوان عضو گروه انتخاب کنید')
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
                              notifyUser(`گروه «${groupNameInput.trim()}» با موفقیت ویرایش شد`)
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
                          {editingGroupId ? 'ذخیره اصلاحات گروه' : '+ ایجاد گروه جدید'}
                        </button>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div className="dng-section-sublabel">
                          <span>گروه‌های تعریف‌شده</span>
                        </div>

                        {!selectedDongEvent.groups || selectedDongEvent.groups.length === 0 ? (
                          <div className="dng-row-card" style={{ textAlign: 'center', color: 'var(--hy-text-secondary)', fontSize: 12 }}>
                            هنوز گروهی تعریف نشده است. می‌توانید از فرم بالا اولین گروه را بسازید.
                          </div>
                        ) : (
                          selectedDongEvent.groups.map((g) => {
                            const members = g.memberIds
                              .map((mid) => selectedDongEvent.participants.find((p) => p.id === mid)?.name)
                              .filter(Boolean)

                            return (
                              <div key={g.id} className="dng-row-card">
                                <div className="dng-row-card-head" style={{ alignItems: 'center' }}>
                                  <div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                      <span style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--hy-text)' }}>{g.name}</span>
                                      <span className="dng-badge is-info">{toFaDigits(g.memberIds.length)} عضو</span>
                                    </div>
                                    <div style={{ fontSize: 11.5, color: 'var(--hy-text-secondary)', marginTop: 4 }}>
                                      اعضا: {members.join('، ') || 'بدون عضو'}
                                    </div>
                                  </div>

                                  <div style={{ display: 'flex', gap: 6 }}>
                                    <button
                                      type="button"
                                      className="dng-ghost-btn"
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
                                      className="dng-ghost-btn is-danger"
                                      onClick={() => {
                                        if (confirm(`آیا از حذف گروه «${g.name}» اطمینان دارید؟ (افراد حذف نمی‌شوند)`)) {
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
                          })
                        )}
                      </div>

                      <button className="dng-secondary-btn" type="button" style={{ width: '100%', minHeight: 42 }} onClick={() => setMembersModalTab('madre')}>
                        مرحله بعد: تنظیم مادرخرج (اختیاری)
                      </button>
                    </div>
                  )}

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
                        notifyUser('مادرخرج رد شد. این گروه مثل قبل بین اعضا حساب می‌شود.')
                      }}
                    />
                  )}
                </div>
              </WindowPopup>
            )}

            {/* ────────────────── Modal 3: Detailed Expenses Breakdown Popup ────────────────── */}
            {isExpenseListModalOpen && selectedDongEvent && (
              <WindowPopup
                title={`ریز مخارج: ${selectedDongEvent.title}`}
                subtitle={`مجموع: ${formatMoney(dongSummary.totalCost)} · ${toFaDigits(selectedDongEvent.expenses.length)} خرج`}
                icon="🧾"
                isOpen={true}
                onClose={() => setIsExpenseListModalOpen(false)}
                defaultWidth={620}
                defaultHeight={580}
              >
                <div className="dng-modal-body">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      className="field-input"
                      placeholder="جستجو در عناوین مخارج..."
                      value={expenseSearchQuery}
                      onChange={(e) => setExpenseSearchQuery(e.target.value)}
                      style={{ flex: '1 1 180px', minWidth: 0 }}
                    />
                    <button
                      type="button"
                      className="dng-primary-btn"
                      onClick={openNewExpenseModal}
                    >
                      + خرج جدید
                    </button>
                  </div>

                  {selectedDongEvent.expenses.length === 0 ? (
                    <div className="dng-empty-card" style={{ padding: '28px 16px' }}>
                      <p className="dng-empty-title">هنوز خرجی ثبت نشده است</p>
                      <p className="dng-empty-sub">با زدن دکمه «+ خرج جدید» اولین هزینه این رویداد را اضافه کنید.</p>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                      {selectedDongEvent.expenses
                        .filter((exp) => !expenseSearchQuery.trim() || exp.title.includes(expenseSearchQuery.trim()))
                        .map((exp) => {
                          const payerName = dongPayerLabel(selectedDongEvent, exp.paidById)
                          return (
                            <div key={exp.id} className="dng-exp-card">
                              <div className="dng-exp-card-top">
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                                  <span className="dng-exp-title">{exp.title}</span>
                                  <span className={`dng-badge${exp.splitMode === 'custom' ? ' is-info' : ' is-teal'}`}>
                                    {exp.splitMode === 'custom' ? 'تقسیم دستی' : 'تقسیم مساوی'}
                                  </span>
                                </div>
                                <span className="dng-exp-amount tabular-nums">{formatMoney(exp.amount)}</span>
                              </div>

                              <div className="dng-exp-meta">
                                <span>پرداخت: <b>{payerName}</b></span>
                                {exp.createdByName && (
                                  <>
                                    <span style={{ margin: '0 6px', opacity: 0.45 }}>·</span>
                                    <span>ثبت: <b>{exp.createdByName}</b></span>
                                  </>
                                )}
                                <span style={{ margin: '0 6px', opacity: 0.45 }}>·</span>
                                <span>
                                  سهم ({toFaDigits(exp.splitAmongIds.length)} نفر):{' '}
                                  {exp.splitAmongIds
                                    .map((id) => {
                                      const part = selectedDongEvent.participants.find((p) => p.id === id)
                                      if (exp.splitMode === 'custom' && exp.customShares && exp.customShares[id] !== undefined) {
                                        return `${part?.name ?? id} (${formatMoney(exp.customShares[id]!)})`
                                      }
                                      return part?.name ?? id
                                    })
                                    .join('، ')}
                                </span>
                              </div>

                              <div className="dng-exp-actions">
                                {isSafeReceiptImageUrl(exp.receiptPhoto) ? (
                                  <button
                                    className="dng-ghost-btn is-accent"
                                    type="button"
                                    onClick={() => setPreviewReceipt({ title: exp.title, url: exp.receiptPhoto! })}
                                  >
                                    مشاهده فیش
                                  </button>
                                ) : null}
                                {canUserEditExpense(exp) ? (
                                  <>
                                    <button
                                      className="dng-ghost-btn"
                                      type="button"
                                      onClick={() => {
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
                                      }}
                                    >
                                      ویرایش
                                    </button>
                                    <button
                                      className="dng-ghost-btn is-danger"
                                      type="button"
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
                                            notifyUser('درخواست حذف برای مدیر ارسال گردید')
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
                                  <span className="dng-badge is-neutral" title="این هزینه توسط عضو دیگری ثبت شده و فقط توسط ایشان قابل ویرایش است">
                                    فقط ثبت‌کننده ({exp.createdByName || payerName})
                                  </span>
                                )}
                              </div>
                            </div>
                          )
                        })}
                    </div>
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
                  <button
                    type="button"
                    className="dng-secondary-btn"
                    onClick={() => setPreviewReceipt(null)}
                  >
                    بستن
                  </button>
                </div>
              </WindowPopup>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
}

