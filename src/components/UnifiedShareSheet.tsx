import { useEffect, useState } from 'react'
import {
  addSharedUser,
  getSharedUsers,
  lookupUserByIdOrHandle,
  removeSharedUser,
  HUMAN_AVATARS,
  type SharedUserProfile,
} from '../lib/userShare'
import { notifyUser } from '../lib/sync'
import { toFaDigits } from '../lib/money'
import type { InstallmentItem, ShareAssetKind } from '../types'

export interface ShareTargetItem {
  id: string
  name: string
  bankName?: string
  pan?: string
  accountNumber?: string
  balance?: number
  amount?: number
  dueDate?: string
  party?: string
  direction?: string
  status?: string
  sayadId?: string
  note?: string
  settledAt?: string
  clearedAt?: string
  repaidAmount?: number
  installmentAmount?: number
  totalCount?: number
  startDate?: string
  planKind?: 'fixed' | 'loan'
  principal?: number
  annualRatePercent?: number
  items?: InstallmentItem[]
  shareId?: string
  details?: Record<string, unknown>
}

const SHARE_KIND_META: Record<ShareAssetKind, { noun: string; defaultTitle: string }> = {
  card: { noun: 'کارت', defaultTitle: 'کارت بانکی' },
  account: { noun: 'حساب', defaultTitle: 'حساب مالی' },
  installment: { noun: 'برنامه اقساط', defaultTitle: 'برنامه اقساط' },
  debt: { noun: 'بدهی / طلب', defaultTitle: 'بدهی / طلب' },
  cheque: { noun: 'چک', defaultTitle: 'چک صیادی' },
}

export function UnifiedShareSheet({
  kind,
  item,
  onClose,
}: {
  kind: ShareAssetKind
  item: ShareTargetItem
  onClose: () => void
}) {
  const [sharedUsers, setSharedUsers] = useState<SharedUserProfile[]>([])
  const [loading, setLoading] = useState(true)

  const [isAdding, setIsAdding] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [lookingUp, setLookingUp] = useState(false)
  const [previewUser, setPreviewUser] = useState<SharedUserProfile | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [isEditingName, setIsEditingName] = useState(false)
  const [editedDisplayName, setEditedDisplayName] = useState('')
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({})

  const meta = SHARE_KIND_META[kind] ?? SHARE_KIND_META.account
  const title = (kind === 'card' ? item.bankName : undefined) || item.name || meta.defaultTitle
  const capacityPct = Math.min(100, Math.round((sharedUsers.length / 10) * 100))

  const refreshList = async () => {
    try {
      const list = await getSharedUsers(kind, item.id, { shareId: item.shareId })
      setSharedUsers(list)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refreshList()

    const onUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ kind?: string; id?: string } | undefined>).detail
      if (!detail || (detail.kind === kind && detail.id === item.id)) {
        void refreshList()
      }
    }
    window.addEventListener('hy-share-assets-updated', onUpdate)
    return () => window.removeEventListener('hy-share-assets-updated', onUpdate)
  }, [kind, item.id, item.shareId])

  async function handleLookup(overrideInput?: string) {
    const textToSearch = overrideInput ?? searchInput
    if (!textToSearch.trim()) return
    setErrorMsg(null)
    setPreviewUser(null)
    setIsEditingName(false)
    setLookingUp(true)

    try {
      const found = await lookupUserByIdOrHandle(textToSearch)
      if (!found) {
        setErrorMsg('کاربری با این مشخصات در سرور یافت نشد. لطفاً User ID یا شناسه کاربری را بررسی کنید.')
        return
      }

      const foundId = (found.userId || '').trim().toLowerCase()
      const foundHandle = (found.handle || '').trim().toLowerCase().replace(/^@+/, '')
      const foundEmail = (found.email || '').trim().toLowerCase()
      if (
        sharedUsers.some((u) => {
          const uId = (u.userId || '').trim().toLowerCase()
          const uHandle = (u.handle || '').trim().toLowerCase().replace(/^@+/, '')
          const uEmail = (u.email || '').trim().toLowerCase()
          return (
            (foundId && uId && foundId === uId) ||
            (foundHandle && uHandle && foundHandle === uHandle) ||
            (foundEmail && uEmail && foundEmail === uEmail) ||
            (foundHandle && uId && foundHandle === uId) ||
            (foundId && uHandle && foundId === uHandle)
          )
        })
      ) {
        setErrorMsg(`این کاربر قبلاً به لیست اعضای مجاز این ${meta.noun} اضافه شده است.`)
        return
      }

      setPreviewUser(found)
      setEditedDisplayName(found.displayName)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در استعلام مشخصات کاربر')
    } finally {
      setLookingUp(false)
    }
  }

  async function handleConfirmShare() {
    if (!previewUser) return
    setSubmitting(true)
    setErrorMsg(null)

    const userToSave: SharedUserProfile = {
      ...previewUser,
      displayName: editedDisplayName.trim() || previewUser.displayName,
    }

    try {
      const detailsPayload: Record<string, unknown> = {
        ...(item.details ?? {}),
        name: item.name,
        ...(item.bankName !== undefined ? { bankName: item.bankName } : {}),
        ...(item.pan !== undefined ? { pan: item.pan } : {}),
        ...(item.accountNumber !== undefined ? { accountNumber: item.accountNumber } : {}),
        ...(item.balance !== undefined ? { balance: item.balance } : {}),
        ...(item.amount !== undefined ? { amount: item.amount } : {}),
        ...(item.dueDate !== undefined ? { dueDate: item.dueDate } : {}),
        ...(item.party !== undefined ? { party: item.party } : {}),
        ...(item.direction !== undefined ? { direction: item.direction } : {}),
        ...(item.status !== undefined ? { status: item.status } : {}),
        ...(item.sayadId !== undefined ? { sayadId: item.sayadId } : {}),
        ...(item.note !== undefined ? { note: item.note } : {}),
        ...(item.settledAt !== undefined ? { settledAt: item.settledAt } : {}),
        ...(item.clearedAt !== undefined ? { clearedAt: item.clearedAt } : {}),
        ...(item.repaidAmount !== undefined ? { repaidAmount: item.repaidAmount } : {}),
        ...(item.installmentAmount !== undefined ? { installmentAmount: item.installmentAmount } : {}),
        ...(item.totalCount !== undefined ? { totalCount: item.totalCount } : {}),
        ...(item.startDate !== undefined ? { startDate: item.startDate } : {}),
        ...(item.planKind !== undefined ? { kind: item.planKind } : {}),
        ...(item.principal !== undefined ? { principal: item.principal } : {}),
        ...(item.annualRatePercent !== undefined ? { annualRatePercent: item.annualRatePercent } : {}),
        ...(item.items !== undefined ? { items: item.items } : {}),
      }
      await addSharedUser(kind, item.id, userToSave, detailsPayload)
      notifyUser(`دسترسی برای ${userToSave.displayName} فعال شد`)
      setIsAdding(false)
      setSearchInput('')
      setPreviewUser(null)
      setIsEditingName(false)
      await refreshList()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ثبت اشتراک با خطا مواجه شد')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRevoke(user: SharedUserProfile) {
    if (confirm(`آیا از حذف دسترسی «${user.displayName}» به این ${meta.noun} اطمینان دارید؟`)) {
      setSharedUsers((prev) =>
        prev.filter(
          (u) =>
            u.userId.toLowerCase() !== user.userId.toLowerCase() &&
            u.handle.toLowerCase().replace(/^@+/, '') !== user.handle.toLowerCase().replace(/^@+/, ''),
        ),
      )
      try {
        await removeSharedUser(kind, item.id, user.userId)
        if (user.handle && user.handle !== user.userId) {
          await removeSharedUser(kind, item.id, user.handle)
        }
        notifyUser(`دسترسی «${user.displayName}» لغو شد`)
        await refreshList()
      } catch (err) {
        notifyUser(err instanceof Error ? err.message : 'خطا در لغو دسترسی')
        await refreshList()
      }
    }
  }

  return (
    <>
      <div className="sheet-scrim" onClick={onClose} />
      <div
        className="glass-sheet sheet-sticky-cta sh-sheet"
        role="dialog"
        aria-label={`اشتراک ${title}`}
      >
        <div className="sheet-handle" />

        {/* Header matching dashboard & QuickEntrySheet */}
        <div className="sh-header">
          <div className="sh-header-title">
            <span className="qe-head-badge is-emerald" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </span>
            <div className="sh-header-text">
              <h1>اشتراک {title}</h1>
              <span>امکان اشتراک‌گذاری با حداکثر ۱۰ کاربر مجاز</span>
            </div>
          </div>
          <button className="sheet-close" type="button" onClick={onClose} aria-label="بستن">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="sheet-body-scroll qe-body">
          {/* Capacity Overview Card */}
          <div className="qe-amount-card is-income sh-cap-card">
            <div className="sh-cap-top">
              <div>
                <div className="sh-cap-title">اعضای متصل به این {meta.noun}</div>
                <div className="sh-cap-sub">ظرفیت: {toFaDigits(sharedUsers.length)} از ۱۰ کاربر</div>
              </div>
              <span className={`sh-cap-badge${sharedUsers.length >= 10 ? ' is-full' : sharedUsers.length > 0 ? ' is-active' : ''}`}>
                {sharedUsers.length >= 10 ? 'تکمیل شده' : `${toFaDigits(sharedUsers.length)} / ۱۰`}
              </span>
            </div>
            <div className="sh-cap-track" aria-hidden="true">
              <div className={`sh-cap-fill${sharedUsers.length >= 10 ? ' is-full' : ''}`} style={{ width: `${capacityPct}%` }} />
            </div>
          </div>

          {/* Add User Flow */}
          {isAdding ? (
            <div className="qe-group-card sh-add-card">
              <div className="sh-add-head">
                <div className="sh-add-title">
                  <span className="qe-row-ico tone-emerald is-sm" aria-hidden="true">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                  </span>
                  <span>افزودن کاربر جدید</span>
                </div>
                <button
                  type="button"
                  className="pk-ico-btn"
                  aria-label="بستن فرم افزودن"
                  onClick={() => {
                    setIsAdding(false)
                    setPreviewUser(null)
                    setErrorMsg(null)
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </div>

              <p className="sh-add-desc">
                <strong>User ID</strong> یا <strong>شناسه کاربری (@handle)</strong> کاربر مورد نظر را وارد کنید.
              </p>

              <div className="sh-search-row">
                <input
                  className="sh-search-input"
                  dir="ltr"
                  placeholder="ali_reza یا usr_9a2f1c84"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  disabled={lookingUp || submitting}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void handleLookup()
                    }
                  }}
                />
                <button
                  className="sh-lookup-btn"
                  type="button"
                  disabled={lookingUp || !searchInput.trim()}
                  onClick={() => void handleLookup()}
                >
                  {lookingUp ? 'استعلام…' : 'جستجو'}
                </button>
              </div>

              {errorMsg ? (
                <div className="banner error qe-error-banner">
                  <span className="bico">⚠️</span>
                  <span>{errorMsg}</span>
                </div>
              ) : null}

              {previewUser ? (
                <div className="sh-preview-card">
                  <div className="sh-preview-head">
                    <span>پروفایل پیدا شد</span>
                    <span className="sh-verified-badge">تأیید شده</span>
                  </div>

                  <div className="sh-preview-body">
                    <div className="sh-avatar-wrap">
                      <div className="sh-avatar is-lg">
                        {previewUser.avatarUrl && !failedAvatars[previewUser.avatarUrl] ? (
                          <img
                            src={previewUser.avatarUrl}
                            alt={previewUser.displayName}
                            onError={() => {
                              setFailedAvatars((prev) => ({
                                ...prev,
                                [previewUser.avatarUrl as string]: true,
                              }))
                            }}
                          />
                        ) : (
                          (editedDisplayName || previewUser.displayName).trim().charAt(0) || 'ک'
                        )}
                      </div>
                      <button
                        type="button"
                        className="sh-avatar-cycle"
                        title="تغییر تصویر"
                        onClick={() => {
                          const curIdx = HUMAN_AVATARS.indexOf(previewUser.avatarUrl || '')
                          const nextIdx = (curIdx + 1) % HUMAN_AVATARS.length
                          setPreviewUser({ ...previewUser, avatarUrl: HUMAN_AVATARS[nextIdx] })
                        }}
                      >
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3 12a9 9 0 0 1 15-6.7L21 8" />
                          <path d="M21 3v5h-5" />
                        </svg>
                      </button>
                    </div>

                    <div className="sh-user-info">
                      {isEditingName ? (
                        <div className="sh-edit-name-row">
                          <input
                            className="sh-search-input is-name"
                            value={editedDisplayName}
                            onChange={(e) => setEditedDisplayName(e.target.value)}
                            placeholder="نام نمایشی"
                          />
                          <button
                            type="button"
                            className="sh-lookup-btn is-sm"
                            onClick={() => {
                              if (editedDisplayName.trim()) {
                                setPreviewUser({ ...previewUser, displayName: editedDisplayName.trim() })
                              }
                              setIsEditingName(false)
                            }}
                          >
                            ثبت
                          </button>
                        </div>
                      ) : (
                        <div className="sh-name-line">
                          <strong>{editedDisplayName || previewUser.displayName}</strong>
                          <button
                            type="button"
                            className="pk-ico-btn is-sm"
                            title="ویرایش نام نمایشی"
                            onClick={() => {
                              setEditedDisplayName(previewUser.displayName)
                              setIsEditingName(true)
                            }}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                            </svg>
                          </button>
                        </div>
                      )}
                      <span className="sh-handle" dir="ltr">@{previewUser.handle}</span>
                      <span className="sh-id" dir="ltr">ID: {previewUser.userId}</span>
                    </div>
                  </div>

                  <div className="sh-preview-actions">
                    <button
                      className="qe-submit-btn is-emerald is-compact"
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleConfirmShare()}
                    >
                      {submitting ? 'در حال ثبت…' : 'تأیید و افزودن'}
                    </button>
                    <button
                      className="pk-secondary-btn is-compact"
                      type="button"
                      disabled={submitting}
                      onClick={() => setPreviewUser(null)}
                    >
                      انصراف
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <button
              type="button"
              className={`qe-submit-btn is-emerald${sharedUsers.length >= 10 ? ' is-disabled' : ''}`}
              disabled={sharedUsers.length >= 10}
              onClick={() => {
                setIsAdding(true)
                setSearchInput('')
                setPreviewUser(null)
                setErrorMsg(null)
              }}
            >
              + اضافه کردن کاربر جدید
            </button>
          )}

          {/* Shared Users List */}
          <div className="sh-list-section">
            <div className="sh-list-head">
              <h2>کاربران دارای دسترسی</h2>
              <span className="acd-section-count">{toFaDigits(sharedUsers.length)} نفر</span>
            </div>

            {loading ? (
              <div className="qe-group-card sh-state-card">
                <span>در حال بارگذاری اعضا…</span>
              </div>
            ) : sharedUsers.length === 0 ? (
              <div className="pk-empty-card">
                <span className="qe-row-ico tone-emerald" aria-hidden="true">
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </span>
                <strong>هنوز کاربری اضافه نشده</strong>
                <p>برای اشتراک‌گذاری با دوستان یا خانواده، کاربر جدید را اضافه کنید.</p>
              </div>
            ) : (
              <div className="qe-group-card">
                {sharedUsers.map((user) => (
                  <div key={user.userId || user.handle} className="qe-row sh-user-row">
                    <div className="sh-avatar">
                      {user.avatarUrl && !failedAvatars[user.avatarUrl] ? (
                        <img
                          src={user.avatarUrl}
                          alt={user.displayName}
                          onError={() => {
                            setFailedAvatars((prev) => ({
                              ...prev,
                              [user.avatarUrl as string]: true,
                            }))
                          }}
                        />
                      ) : (
                        user.displayName.trim().charAt(0) || 'ک'
                      )}
                    </div>

                    <div className="sh-user-info">
                      <strong>{user.displayName}</strong>
                      <span className="sh-handle" dir="ltr">
                        {user.email && user.legacyLedger ? user.email : `@${user.handle}`}
                      </span>
                      <span className="sh-id" dir="ltr">
                        {user.legacyLedger ? 'اشتراک ابری قبلی' : `ID: ${user.userId}`}
                      </span>
                    </div>

                    {user.legacyLedger ? (
                      <span className="sh-verified-badge">عضو قبلی</span>
                    ) : (
                      <button
                        type="button"
                        className="qe-inline-btn is-danger is-sm"
                        onClick={() => void handleRevoke(user)}
                      >
                        حذف دسترسی
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="sheet-footer sh-footer">
          <button className="pk-secondary-btn is-full" type="button" onClick={onClose}>
            بستن
          </button>
        </div>
      </div>
    </>
  )
}
