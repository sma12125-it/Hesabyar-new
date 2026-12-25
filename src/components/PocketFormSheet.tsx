import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { WindowPopup } from './WindowPopup'
import { AmountField } from './AmountField'
import { useStore } from '../store/Store'
import { useExtras } from '../store/Extras'
import { computePocketLedger } from '../lib/balance'
import { formatRial, toFaDigits } from '../lib/money'
import { notifyUser } from '../lib/sync'
import type { Pocket } from '../types'

export function PocketFormSheet({
  accountId,
  pocket,
  onClose,
  onMinimize,
}: {
  accountId: string
  pocket?: Pocket
  onClose: () => void
  onMinimize?: () => void
}) {
  const navigate = useNavigate()
  const { accounts, transactions, pockets, pocketTransfers, createPocket, updatePocket, deletePocket } = useStore()
  const { formatMoney, unitLabel } = useExtras()
  const account = accounts.find((a) => a.id === accountId)
  const isDirectEdit = Boolean(pocket)

  const accountPockets = useMemo(
    () => (pockets ?? []).filter((p) => p.accountId === accountId && !p.archived),
    [pockets, accountId],
  )

  const pocketLedger = useMemo(
    () => (account ? computePocketLedger(account, transactions, pockets, pocketTransfers) : null),
    [account, transactions, pockets, pocketTransfers],
  )
  const mainPocket = accountPockets.find((p) => p.isMain)
  const mainBalance = mainPocket
    ? (pocketLedger?.entries[mainPocket.id]?.displayBalance ?? 0)
    : (account?.balance ?? 0)

  // When opened directly with a pocket prop -> edit form immediately.
  // When opened from the account menu ("جیب‌ها") -> show manager with list + create tab.
  const [mode, setMode] = useState<'list' | 'form'>(isDirectEdit ? 'form' : 'list')
  const [activePocket, setActivePocket] = useState<Pocket | undefined>(pocket)

  const [name, setName] = useState(pocket?.name ?? '')
  const [isOwn, setIsOwn] = useState(pocket?.isOwn ?? true)
  const [openingBalance, setOpeningBalance] = useState(pocket?.openingBalance ?? 0)
  const [priorityOrder, setPriorityOrder] = useState<number>(
    typeof pocket?.priorityOrder === 'number'
      ? pocket.priorityOrder
      : pocket?.isMain
        ? 0
        : accountPockets.length,
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const isEdit = Boolean(activePocket)
  const isMain = Boolean(activePocket?.isMain)
  const trimmedName = name.trim()
  const disabled = saving || !trimmedName

  function openCreateForm() {
    setActivePocket(undefined)
    setName('')
    setIsOwn(true)
    setOpeningBalance(0)
    setPriorityOrder(accountPockets.length)
    setError(null)
    setMode('form')
  }

  function openEditForm(target: Pocket) {
    setActivePocket(target)
    setName(target.name)
    setIsOwn(target.isOwn)
    setOpeningBalance(target.openingBalance ?? 0)
    setPriorityOrder(
      typeof target.priorityOrder === 'number'
        ? target.priorityOrder
        : target.isMain
          ? 0
          : accountPockets.length,
    )
    setError(null)
    setMode('form')
  }

  async function handleSave() {
    if (!trimmedName) {
      setError('نام جیب را وارد کنید')
      return
    }
    if (!account) {
      setError('حساب یافت نشد')
      return
    }

    setError(null)
    setSaving(true)
    try {
      if (isEdit && activePocket) {
        await updatePocket(activePocket.id, {
          name: trimmedName,
          isOwn: isMain ? true : isOwn,
          openingBalance: isMain ? activePocket.openingBalance : openingBalance,
          priorityOrder: Math.max(0, Math.round(priorityOrder)),
        })
        notifyUser('تغییرات جیب ذخیره شد')
      } else {
        await createPocket({
          accountId,
          name: trimmedName,
          isOwn,
          openingBalance,
          priorityOrder: Math.max(0, Math.round(priorityOrder)),
        })
        notifyUser('جیب جدید با موفقیت ایجاد شد')
      }
      if (isDirectEdit) {
        onClose()
      } else {
        setActivePocket(undefined)
        setName('')
        setIsOwn(true)
        setOpeningBalance(0)
        setMode('list')
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'خطا در ثبت جیب'
      setError(msg)
      notifyUser(msg)
    } finally {
      setSaving(false)
    }
  }

  function handleDeletePocket(target: Pocket) {
    if (window.confirm(`آیا از حذف جیب «${target.name}» اطمینان دارید؟ تراکنش‌های مرتبط به جیب اصلی نسبت داده می‌شوند.`)) {
      void deletePocket(target.id)
      notifyUser(`جیب «${target.name}» با موفقیت حذف شد`)
    }
  }

  const popupTitle = isDirectEdit
    ? 'ویرایش جیب'
    : mode === 'form'
      ? isEdit
        ? 'ویرایش جیب'
        : 'ساخت جیب جدید'
      : 'جیب‌های حساب'

  return (
    <WindowPopup
      title={popupTitle}
      subtitle={account ? `حساب: ${account.name}` : undefined}
      icon="pocket"
      iconNode={
        <span className="qe-head-badge is-violet" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
            <path d="M16 14h2" />
          </svg>
        </span>
      }
      isOpen={true}
      onClose={onClose}
      onMinimize={onMinimize}
      defaultWidth={500}
      defaultHeight={590}
      footer={
        mode === 'form' ? (
          <div className="pk-footer-row">
            {!isDirectEdit ? (
              <button
                type="button"
                className="pk-secondary-btn"
                onClick={() => {
                  setError(null)
                  setMode('list')
                }}
              >
                بازگشت
              </button>
            ) : null}
            <button
              className={`qe-submit-btn is-violet${disabled ? ' is-disabled' : ''}`}
              type="button"
              onClick={() => void handleSave()}
              disabled={disabled}
            >
              {saving ? 'در حال ثبت…' : isEdit ? 'ذخیره تغییرات' : 'ایجاد جیب'}
            </button>
          </div>
        ) : (
          <button
            className="qe-submit-btn is-violet"
            type="button"
            onClick={openCreateForm}
          >
            + ساخت جیب جدید
          </button>
        )
      }
    >
      <div className="sheet-body-scroll qe-body">
        {/* Segmented tab switcher when managing account pockets */}
        {!isDirectEdit ? (
          <div className="qe-seg pk-seg" role="tablist" aria-label="مدیریت جیب‌ها">
            <div className={`qe-seg-thumb is-violet${mode === 'form' ? ' is-left' : ''}`} aria-hidden="true" />
            <button
              className={`qe-seg-btn${mode === 'list' ? ' active' : ''}`}
              type="button"
              role="tab"
              aria-selected={mode === 'list'}
              onClick={() => {
                setError(null)
                setMode('list')
              }}
            >
              لیست جیب‌ها ({toFaDigits(accountPockets.length)})
            </button>
            <button
              className={`qe-seg-btn${mode === 'form' ? ' active' : ''}`}
              type="button"
              role="tab"
              aria-selected={mode === 'form'}
              onClick={openCreateForm}
            >
              جیب جدید
            </button>
          </div>
        ) : null}

        {mode === 'list' ? (
          <>
            {/* Compact Account Balance Summary Card */}
            <div className="qe-amount-card is-violet pk-summary-card">
              <div className="pk-summary-top">
                <span className="pk-summary-label">موجودی جیب اصلی</span>
                <span className="pk-summary-count">{toFaDigits(accountPockets.length)} جیب فعال</span>
              </div>
              <div className="pk-summary-val">
                <strong className="tabular-nums">{formatMoney(mainBalance, false)}</strong>
                <small>{unitLabel}</small>
              </div>
            </div>

            {accountPockets.length === 0 ? (
              <div className="pk-empty-card">
                <span className="qe-row-ico tone-violet" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
                    <path d="M16 14h2" />
                  </svg>
                </span>
                <strong>هنوز جیبی ساخته نشده</strong>
                <p>برای تفکیک بودجه، پس‌انداز یا پول امانی داخل این حساب، یک جیب جدید بسازید.</p>
              </div>
            ) : (
              <div className="qe-group-card">
                {(pocketLedger?.orderedPockets ?? accountPockets).map((p) => {
                  const entry = pocketLedger?.entries[p.id]
                  const bal = entry?.displayBalance ?? 0
                  const subParts = [p.isMain ? 'اصلی' : p.isOwn ? 'شخصی' : 'امانی']
                  if (p.linkedDebtId) {
                    subParts.push(
                      p.linkedDebtRole === 'borrowed'
                        ? 'متصل به بدهی'
                        : p.linkedDebtRole === 'lent'
                          ? 'متصل به طلب'
                          : 'متصل به تعهدات',
                    )
                  }
                  const owesText = entry?.owesTo?.length
                    ? entry.owesTo.map((o) => `بدهکار ${formatMoney(o.amount, false)} به ${o.name}`).join(' · ')
                    : null
                  const creditText = entry?.owedBy?.length
                    ? entry.owedBy.map((o) => `طلبکار ${formatMoney(o.amount, false)} از ${o.name}`).join(' · ')
                    : null
                  return (
                    <div key={p.id} className="qe-row pk-list-row">
                      <button
                        type="button"
                        className="pk-list-main"
                        onClick={() => {
                          onClose()
                          navigate(`/accounts/${accountId}/pockets/${p.id}`)
                        }}
                      >
                        <span
                          className={`acd-pocket-ico${p.isMain ? ' is-main' : !p.isOwn ? ' is-trust' : ''}`}
                          aria-hidden="true"
                        >
                          {p.isMain ? 'اص' : p.isOwn ? 'ج' : 'ام'}
                        </span>
                        <span className="qe-row-body">
                          <span className="qe-row-value qe-row-value-inline">
                            <span>{p.name}</span>
                          </span>
                          <span className="qe-row-label">{subParts.join(' · ')}</span>
                          {owesText ? <span className="acd-pocket-rel is-debt">{owesText}</span> : null}
                          {creditText ? <span className="acd-pocket-rel is-credit">{creditText}</span> : null}
                        </span>
                        <span className={`pk-list-bal${bal > 0 ? ' is-pos' : entry && entry.totalOwed > 0 ? ' is-zero-debt' : ''}`}>
                          <span className="tabular-nums">{formatMoney(bal, false)}</span>
                          <small>{unitLabel}</small>
                        </span>
                      </button>

                      {!p.isMain ? (
                        <div className="pk-list-actions">
                          <button
                            type="button"
                            className="pk-ico-btn"
                            aria-label={`ویرایش ${p.name}`}
                            title="ویرایش"
                            onClick={() => openEditForm(p)}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            className="pk-ico-btn is-danger"
                            aria-label={`حذف ${p.name}`}
                            title="حذف"
                            onClick={() => handleDeletePocket(p)}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M3 6h18" />
                              <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                              <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                            </svg>
                          </button>
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )}
          </>
        ) : (
          <>
            {error ? (
              <div className="banner error qe-error-banner">
                <span className="bico">⚠️</span>
                <span>{error}</span>
              </div>
            ) : null}

            {isMain ? (
              <div className="banner info pk-info-banner">
                <span className="bico">ℹ️</span>
                <span>این جیب، جیب اصلی حساب است و همواره موجودی پایه کارت را نگه می‌دارد.</span>
              </div>
            ) : null}

            {!isMain ? (
              <div className="qe-amount-card is-violet">
                <AmountField
                  variant="hero"
                  value={openingBalance}
                  onChange={setOpeningBalance}
                  hint="موجودی اولیه جیب (به ریال · اختیاری)"
                  ariaLabel="موجودی اولیه جیب به ریال"
                />
                <div className="pk-amount-hint">
                  موجودی جیب اصلی: <strong className="tabular-nums">{formatRial(mainBalance)} ریال</strong>
                </div>
              </div>
            ) : null}

            <div className="qe-group-card">
              <div className="qe-row is-input">
                <span className="qe-row-ico tone-amber" aria-hidden="true">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z" />
                    <path d="M7 7h.01" />
                  </svg>
                </span>
                <div className="qe-row-body">
                  <label className="qe-row-label" htmlFor="pk-name-input">نام جیب</label>
                  <input
                    id="pk-name-input"
                    className="qe-note-input"
                    placeholder="مثلاً: سهم مادر، خرج سفر، پس‌انداز…"
                    value={name}
                    autoFocus
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => e.stopPropagation()}
                  />
                </div>
              </div>

              <div className="qe-row is-input">
                <span className="qe-row-ico tone-teal" aria-hidden="true">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 6h18M3 12h18M3 18h18" />
                  </svg>
                </span>
                <div className="qe-row-body">
                  <label className="qe-row-label" htmlFor="pk-priority-input">اولویت پوشش کسری (عدد کوچک‌تر زودتر استفاده می‌شود)</label>
                  <input
                    id="pk-priority-input"
                    type="number"
                    min={0}
                    step={1}
                    className="qe-note-input tabular-nums"
                    value={priorityOrder}
                    onChange={(e) => setPriorityOrder(Number(e.target.value) || 0)}
                    onKeyDown={(e) => e.stopPropagation()}
                  />
                </div>
              </div>
            </div>

            {!isMain ? (
              <div className="qe-group-card pk-ownership-card">
                <span className="qe-row-label pk-ownership-label">مالکیت وجوه این جیب</span>
                <div className="qe-seg pk-own-seg" role="tablist" aria-label="مالکیت وجوه جیب">
                  <div className={`qe-seg-thumb ${isOwn ? 'is-violet' : 'is-trust is-left'}`} aria-hidden="true" />
                  <button
                    className={`qe-seg-btn${isOwn ? ' active' : ''}`}
                    type="button"
                    role="tab"
                    aria-selected={isOwn}
                    onClick={() => setIsOwn(true)}
                  >
                    شخصی خودم
                  </button>
                  <button
                    className={`qe-seg-btn${!isOwn ? ' active' : ''}`}
                    type="button"
                    role="tab"
                    aria-selected={!isOwn}
                    onClick={() => setIsOwn(false)}
                  >
                    امانی / دیگران
                  </button>
                </div>
                <p className="pk-ownership-note">
                  {isOwn
                    ? 'متعلق به خودتان است (برای بودجه‌بندی هزینه‌ها یا پس‌انداز هدفمند).'
                    : 'متعلق به دیگران است (مثل سهم مادر یا دوست). هنگام خرج از آن پیشنهاد ثبت قرض داده می‌شود.'}
                </p>
              </div>
            ) : null}
          </>
        )}
      </div>
    </WindowPopup>
  )
}
