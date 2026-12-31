import { useEffect, useState } from 'react'
import { DateField } from './DateField'
import { DongAvatar, DongMoney } from './DongVisuals'
import { formatPersianDateFull } from '../lib/dates'
import {
  dongPayerLabel,
  hasPotPayments,
  isMadreKharjEnabled,
  knownDeposits,
  MADRE_KHARJ_NAME,
  type DongCalculationSummary,
  type PotLedgerEntry,
} from '../lib/dong'
import { createId } from '../lib/ids'
import { todayIso } from '../lib/iso'
import { digitsOnly, formatSeparatedNumber, toFaDigits } from '../lib/money'
import type { CurrencyUnit, DongEvent, DongPotDeposit } from '../types'

function rialsToInput(rials: number, unit: CurrencyUnit): string {
  if (!rials) return ''
  const display = unit === 'IRT' ? Math.round(rials / 10) : Math.round(rials)
  return formatSeparatedNumber(display)
}

function inputToRials(raw: string, unit: CurrencyUnit): number {
  const n = Number(digitsOnly(raw)) || 0
  if (n <= 0) return 0
  return unit === 'IRT' ? n * 10 : n
}

export function MemberPotFigures({
  deposits,
  deficitCovered,
  formatMoney,
}: {
  deposits: number
  deficitCovered: number
  formatMoney: (amount: number) => string
}) {
  if (deposits <= 0 && deficitCovered <= 0) return null
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', fontSize: 11, color: 'var(--hy-text-secondary)' }}>
      {deposits > 0 ? <span>واریز صندوق: <b className="tabular-nums" style={{ color: 'var(--dng-accent-deep)' }}>{formatMoney(deposits)}</b></span> : null}
      {deficitCovered > 0 ? <span>پوشش کسری: <b className="tabular-nums" style={{ color: 'var(--dng-warn-text)' }}>{formatMoney(deficitCovered)}</b></span> : null}
    </div>
  )
}

export function PotLedgerList({
  ledger,
  formatMoney,
}: {
  ledger: PotLedgerEntry[]
  formatMoney: (amount: number, withUnit?: boolean) => string
}) {
  if (ledger.length === 0) {
    return <p className="dng-helper">هنوز گردشی در مادرخرج ثبت نشده است.</p>
  }
  return (
    <div>
      {ledger.map((row) => {
        const inbound = row.signed >= 0
        const absWithUnit = formatMoney(Math.abs(row.amount))
        const absNum = formatMoney(Math.abs(row.amount), false)
        const unitText = absWithUnit.startsWith(absNum) ? absWithUnit.slice(absNum.length) : ''
        return (
          <div key={row.id} className="dng-ledger-row">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
              <span className={`dng-ledger-icon${inbound ? ' is-in' : ' is-out'}`} aria-hidden="true">
                {inbound ? '+' : '−'}
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 13, color: 'var(--hy-text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {row.title}
                </div>
                <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                  {inbound ? 'واریز' : 'خرج'} | {row.date ? formatPersianDateFull(row.date) : 'بدون تاریخ'} | {row.detail}
                </div>
              </div>
            </div>
            <div style={{ textAlign: 'left', flexShrink: 0 }}>
              <div style={{ fontWeight: 900, fontSize: 13, color: inbound ? 'var(--dng-income-text)' : 'var(--dng-expense-text)' }} className="tabular-nums">
                <bdi dir="ltr">{inbound ? '+' : '−'}{absNum}</bdi>{unitText}
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--hy-text-secondary)', marginTop: 2 }} className="tabular-nums">
                مانده <bdi dir="ltr">{row.runningBalance < -5 ? '−' : ''}{formatMoney(Math.abs(row.runningBalance), false)}</bdi>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function MadreKharjOverview({
  event,
  summary,
  formatMoney,
  unitLabel,
  onEdit,
}: {
  event: DongEvent
  summary: DongCalculationSummary
  formatMoney: (amount: number, withUnit?: boolean) => string
  unitLabel?: string
  onEdit: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  if (!summary.potActive && !isMadreKharjEnabled(event)) return null
  const responsible = event.participants.find((p) => p.id === summary.responsibleId)
  const depositsByMember = summary.balances.filter((b) => b.deposits > 0)

  return (
    <section className="dng-card lg">
      <div className="dng-card-head">
        <div className="dng-card-title-wrap">
          <h2 className="dng-card-title">
            صندوق {MADRE_KHARJ_NAME}
            <span className="dng-count-pill">{responsible?.name ?? 'تعیین‌نشده'}</span>
          </h2>
          <p className="dng-card-sub">مدیریت واریزها و مخارج مشترک از صندوق</p>
        </div>
        <button className="dng-chip-btn" type="button" onClick={onEdit}>
          ویرایش
        </button>
      </div>

      <div className="dng-pot-stats-3">
        <div className="dng-pot-stat-box">
          <span>موجودی فعلی</span>
          <strong className={summary.potBalance < 0 ? 'is-expense' : summary.potBalance > 0 ? 'is-income' : ''}>
            <DongMoney amount={summary.potBalance} formatMoney={formatMoney} unitLabel={unitLabel} signed />
          </strong>
        </div>
        <div className="dng-pot-stat-box">
          <span>کل واریزها</span>
          <strong>
            <DongMoney amount={summary.totalDeposits} formatMoney={formatMoney} unitLabel={unitLabel} />
          </strong>
        </div>
        <div className="dng-pot-stat-box">
          <span>خرج از صندوق</span>
          <strong className="is-expense">
            <DongMoney amount={summary.potSpent} formatMoney={formatMoney} unitLabel={unitLabel} />
          </strong>
        </div>
      </div>

      <button
        type="button"
        className="dng-expand-more-btn"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
      >
        <span>{expanded ? 'بستن گردش صندوق' : `مشاهده گردش صندوق (${toFaDigits(summary.ledger.length)})`}</span>
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.16s ease' }}
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {expanded && (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {depositsByMember.length > 0 && (
            <div className="dng-chip-group">
              {depositsByMember.map((b) => (
                <div
                  key={b.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 10px 4px 5px',
                    borderRadius: 999,
                    background: 'var(--dng-surface-soft)',
                    border: '1px solid var(--dng-border)',
                    fontSize: 11.5,
                  }}
                >
                  <DongAvatar name={b.name} seed={b.id} size="sm" round style={{ width: 22, height: 22, minWidth: 22, fontSize: 10 }} />
                  <span style={{ color: 'var(--hy-text-secondary)', fontWeight: 700 }}>{b.name}:</span>
                  <strong style={{ color: 'var(--hy-text)' }} className="tabular-nums">{formatMoney(b.deposits)}</strong>
                </div>
              ))}
            </div>
          )}
          <PotLedgerList ledger={summary.ledger} formatMoney={formatMoney} />
        </div>
      )}
    </section>
  )
}

export function MadreKharjSetup({
  event,
  currencyUnit,
  unitLabel,
  formatMoney,
  summary,
  onSave,
  onNotify,
  onBack,
  onSkip,
}: {
  event: DongEvent
  currencyUnit: CurrencyUnit
  unitLabel: string
  formatMoney: (amount: number, withUnit?: boolean) => string
  summary: DongCalculationSummary
  onSave: (event: DongEvent) => void
  onNotify: (message: string) => void
  onBack: () => void
  onSkip: () => void
}) {
  const enabled = isMadreKharjEnabled(event)
  const [responsibleId, setResponsibleId] = useState(event.madreKharj?.responsibleId ?? '')
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    const next: Record<string, string> = {}
    for (const p of event.participants) {
      next[p.id] = rialsToInput(event.madreKharj?.contributions?.[p.id] ?? 0, currencyUnit)
    }
    return next
  })
  const [depositMember, setDepositMember] = useState(event.participants[0]?.id ?? '')
  const [depositAmount, setDepositAmount] = useState('')
  const [depositDate, setDepositDate] = useState(todayIso())
  const [depositNote, setDepositNote] = useState('')
  const [editingDepositId, setEditingDepositId] = useState<string | null>(null)
  const [showDeposits, setShowDeposits] = useState(false)
  const [showLedger, setShowLedger] = useState(false)

  useEffect(() => {
    setResponsibleId(event.madreKharj?.responsibleId ?? '')
    const next: Record<string, string> = {}
    for (const p of event.participants) {
      next[p.id] = rialsToInput(event.madreKharj?.contributions?.[p.id] ?? 0, currencyUnit)
    }
    setAmounts(next)
  }, [event.id, currencyUnit])

  useEffect(() => {
    setAmounts((prev) => {
      let changed = false
      const next = { ...prev }
      for (const p of event.participants) {
        if (next[p.id] === undefined) {
          next[p.id] = rialsToInput(event.madreKharj?.contributions?.[p.id] ?? 0, currencyUnit)
          changed = true
        }
      }
      return changed ? next : prev
    })
    if (!event.participants.some((p) => p.id === depositMember)) {
      setDepositMember(event.participants[0]?.id ?? '')
    }
  }, [event.participants, event.madreKharj, currencyUnit, depositMember])

  function contributionsFromForm(): Record<string, number> {
    const contributions: Record<string, number> = {}
    for (const p of event.participants) {
      const rials = inputToRials(amounts[p.id] ?? '', currencyUnit)
      if (rials > 0) contributions[p.id] = rials
    }
    return contributions
  }

  function saveSetup() {
    if (!event.participants.some((p) => p.id === responsibleId)) {
      onNotify('مسئول مادرخرج را از بین اعضای همین گروه انتخاب کنید')
      return
    }
    onSave({
      ...event,
      madreKharj: {
        enabled: true,
        responsibleId,
        contributions: contributionsFromForm(),
        deposits: event.madreKharj?.deposits ?? [],
      },
    })
    onNotify('مادرخرج ثبت شد. خرج تازه به‌صورت پیش‌فرض از مادرخرج پرداخت می‌شود و باز هم می‌توانید عضو دیگری را انتخاب کنید.')
  }

  function disableSetup() {
    if (hasPotPayments(event)) {
      onNotify('خرج‌هایی از مادرخرج پرداخت شده‌اند. اول پرداخت‌کننده‌شان را عوض کنید، بعد مادرخرج را بردارید.')
      return
    }
    onSave({
      ...event,
      madreKharj: {
        enabled: false,
        responsibleId: event.madreKharj?.responsibleId,
        contributions: event.madreKharj?.contributions,
        deposits: event.madreKharj?.deposits ?? [],
      },
    })
    onNotify('مادرخرج برداشته شد. حساب این گروه مثل قبل بین خود اعضا می‌ماند.')
  }

  function saveDeposit() {
    if (!enabled) {
      onNotify('اول مسئول و مبلغ اعضا را ثبت کنید. بعد می‌توانید واریز بعدی اضافه کنید.')
      return
    }
    const amount = inputToRials(depositAmount, currencyUnit)
    if (!depositMember || amount <= 0) {
      onNotify('عضو و مبلغ واریز لازم است')
      return
    }
    const deposits = [...(event.madreKharj?.deposits ?? [])]
    if (editingDepositId) {
      const idx = deposits.findIndex((d) => d.id === editingDepositId)
      if (idx >= 0) {
        const prev = deposits[idx]
        deposits[idx] = {
          ...prev,
          memberId: depositMember,
          amount,
          date: depositDate || todayIso(),
          note: depositNote.trim() || undefined,
          updatedAt: Date.now(),
        }
      }
    } else {
      const row: DongPotDeposit = {
        id: createId('ddep'),
        memberId: depositMember,
        amount,
        date: depositDate || todayIso(),
        note: depositNote.trim() || undefined,
        createdAt: Date.now(),
      }
      deposits.push(row)
    }
    onSave({
      ...event,
      madreKharj: {
        enabled: true,
        responsibleId: event.madreKharj?.responsibleId,
        contributions: event.madreKharj?.contributions,
        deposits,
      },
    })
    setEditingDepositId(null)
    setDepositAmount('')
    setDepositNote('')
    setDepositDate(todayIso())
    onNotify(editingDepositId ? 'واریز ویرایش شد' : 'واریز به مادرخرج ثبت شد')
  }

  function editDeposit(deposit: DongPotDeposit) {
    setShowDeposits(true)
    setEditingDepositId(deposit.id)
    setDepositMember(deposit.memberId)
    setDepositAmount(rialsToInput(deposit.amount, currencyUnit))
    setDepositDate(deposit.date || todayIso())
    setDepositNote(deposit.note ?? '')
  }

  function deleteDeposit(deposit: DongPotDeposit) {
    const name = event.participants.find((p) => p.id === deposit.memberId)?.name ?? 'عضو'
    if (!confirm(`واریز ${name} حذف شود؟`)) return
    onSave({
      ...event,
      madreKharj: {
        enabled: event.madreKharj?.enabled ?? false,
        responsibleId: event.madreKharj?.responsibleId,
        contributions: event.madreKharj?.contributions,
        deposits: (event.madreKharj?.deposits ?? []).filter((d) => d.id !== deposit.id),
      },
    })
    if (editingDepositId === deposit.id) {
      setEditingDepositId(null)
      setDepositAmount('')
      setDepositNote('')
    }
    onNotify('واریز حذف شد')
  }

  const deposits = knownDeposits(event)
  const formTotalRials = event.participants.reduce(
    (sum, p) => sum + inputToRials(amounts[p.id] ?? '', currencyUnit),
    0,
  )
  const selectedResponsible = event.participants.find((p) => p.id === responsibleId)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Live Hero Pot Banner */}
      <div className={`dng-pot-hero${summary.potActive && summary.potBalance < 0 ? ' is-negative' : ''}`}>
        <div className="dng-pot-hero-top">
          <div>
            <div className="dng-pot-hero-label">
              {summary.potActive ? `موجودی صندوق ${MADRE_KHARJ_NAME}` : `صندوق مشترک (${MADRE_KHARJ_NAME})`}
            </div>
            <div className="dng-pot-hero-balance">
              {summary.potActive ? (
                <DongMoney amount={summary.potBalance} formatMoney={formatMoney} unitLabel={unitLabel} signed />
              ) : (
                <span style={{ fontSize: 16, fontWeight: 800 }}>غیرفعال | اختیاری</span>
              )}
            </div>
          </div>
          <span className={`dng-hero-status-chip${enabled ? ' is-settled' : ''}`}>
            {enabled ? 'فعال' : 'تنظیم‌نشده'}
          </span>
        </div>

        <div className="dng-pot-hero-grid">
          <div className="dng-pot-hero-stat">
            <span>کل واریزها</span>
            <strong>
              <DongMoney amount={summary.potActive ? summary.totalDeposits : formTotalRials} formatMoney={formatMoney} unitLabel={unitLabel} />
            </strong>
          </div>
          <div className="dng-pot-hero-stat">
            <span>خرج از صندوق</span>
            <strong>
              <DongMoney amount={summary.potSpent} formatMoney={formatMoney} unitLabel={unitLabel} />
            </strong>
          </div>
        </div>
      </div>

      {/* Responsible member selector card */}
      <div className="dng-modal-card is-accent">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {selectedResponsible ? (
            <DongAvatar name={selectedResponsible.name} seed={selectedResponsible.id} />
          ) : (
            <span className="dng-avatar" style={{ background: 'var(--dng-accent-fill)' }} aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
                <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
              </svg>
            </span>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="dng-label">مسئول نگهداری صندوق</div>
            <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 1 }}>
              خرج‌های جدید به‌صورت پیش‌فرض از صندوق کسر می‌شوند
            </div>
          </div>
        </div>
        <select
          className="dng-select"
          aria-label="مسئول مادرخرج"
          value={event.participants.some((p) => p.id === responsibleId) ? responsibleId : ''}
          onChange={(e) => setResponsibleId(e.target.value)}
        >
          <option value="">انتخاب مسئول از بین اعضا…</option>
          {event.participants.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* Initial contributions card */}
      <div className="dng-modal-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span className="dng-label">سهم اولیه هر عضو ({unitLabel})</span>
          <span className="dng-count-pill tabular-nums">{formatMoney(formTotalRials)}</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {event.participants.map((p) => (
            <label key={p.id} className="dng-entity-card" style={{ padding: '9px 11px', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                <DongAvatar name={p.name} seed={p.id} size="sm" />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--hy-text)', display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span>{p.name}</span>
                    {p.id === responsibleId ? <span className="dng-role-badge">مسئول</span> : null}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <input
                  className="dng-input tabular-nums"
                  inputMode="numeric"
                  style={{ width: 128, minHeight: 38, height: 38, textAlign: 'left', direction: 'ltr', fontSize: 13, fontWeight: 800, padding: '0 10px' }}
                  aria-label={`مبلغ ${p.name} به حساب مادرخرج`}
                  placeholder="۰"
                  value={amounts[p.id] ?? ''}
                  onChange={(e) => setAmounts((prev) => ({ ...prev, [p.id]: formatSeparatedNumber(e.target.value) }))}
                />
              </div>
            </label>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
          <button className="dng-primary-btn" type="button" style={{ flex: 1 }} onClick={saveSetup}>
            {enabled ? 'ذخیره تنظیمات صندوق' : 'فعال‌سازی مادرخرج'}
          </button>
          {enabled ? (
            <button className="dng-link-btn is-danger" type="button" style={{ minHeight: 44, padding: '0 14px', borderRadius: 13 }} onClick={disableSetup}>
              غیرفعال
            </button>
          ) : (
            <button className="dng-secondary-btn" type="button" onClick={onSkip}>
              رد شدن
            </button>
          )}
        </div>
        <button className="dng-link-btn is-muted" type="button" style={{ alignSelf: 'flex-start' }} onClick={onBack}>
          بازگشت به گروه‌ها
        </button>
      </div>

      {/* Collapsible Additional Deposits Card */}
      <div className="dng-modal-card">
        <button
          type="button"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--hy-text)' }}
          onClick={() => setShowDeposits((prev) => !prev)}
        >
          <span style={{ fontSize: 13, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            واریزهای بعدی
            <span className="dng-count-pill">{toFaDigits(deposits.length)}</span>
          </span>
          <span className="dng-chip-btn">{showDeposits ? 'بستن' : '+ ثبت واریز'}</span>
        </button>

        {showDeposits && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {deposits.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {deposits.map((deposit) => {
                  const pName = dongPayerLabel(event, deposit.memberId)
                  return (
                    <div key={deposit.id} className="dng-entity-card" style={{ padding: '10px 12px', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                        <DongAvatar name={pName} seed={deposit.memberId} size="sm" />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 800, fontSize: 12.5, color: 'var(--hy-text)' }}>
                            {pName} | <span className="tabular-nums">{formatMoney(deposit.amount)}</span>
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                            {deposit.date ? formatPersianDateFull(deposit.date) : 'بدون تاریخ'}
                            {deposit.note ? ` | ${deposit.note}` : ''}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                        <button className="dng-icon-btn" type="button" title="ویرایش" onClick={() => editDeposit(deposit)}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                          </svg>
                        </button>
                        <button className="dng-icon-btn is-danger" type="button" title="حذف" onClick={() => deleteDeposit(deposit)}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              <select
                className="dng-select"
                aria-label="عضو واریزکننده"
                value={depositMember}
                onChange={(e) => setDepositMember(e.target.value)}
              >
                {event.participants.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <input
                className="dng-input tabular-nums"
                inputMode="numeric"
                aria-label="مبلغ واریز"
                placeholder={`مبلغ (${unitLabel})`}
                value={depositAmount}
                onChange={(e) => setDepositAmount(formatSeparatedNumber(e.target.value))}
              />
            </div>
            <DateField label="تاریخ واریز" value={depositDate} onChange={setDepositDate} />
            <input
              className="dng-input"
              aria-label="توضیح واریز"
              placeholder="توضیح (اختیاری)"
              value={depositNote}
              onChange={(e) => setDepositNote(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="dng-primary-btn is-sm" type="button" style={{ flex: 1, minHeight: 40 }} onClick={saveDeposit}>
                {editingDepositId ? 'ذخیره ویرایش واریز' : 'ثبت واریز'}
              </button>
              {editingDepositId ? (
                <button
                  className="dng-secondary-btn"
                  type="button"
                  style={{ minHeight: 40 }}
                  onClick={() => {
                    setEditingDepositId(null)
                    setDepositAmount('')
                    setDepositNote('')
                    setDepositDate(todayIso())
                  }}
                >
                  انصراف
                </button>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Ledger Timeline */}
      {summary.potActive && (
        <div className="dng-modal-card">
          <button
            type="button"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--hy-text)' }}
            onClick={() => setShowLedger((prev) => !prev)}
          >
            <span style={{ fontSize: 13, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              گردش صندوق
              <span className="dng-count-pill">{toFaDigits(summary.ledger.length)}</span>
            </span>
            <span className="dng-chip-btn">{showLedger ? 'بستن' : 'مشاهده'}</span>
          </button>

          {showLedger && <PotLedgerList ledger={summary.ledger} formatMoney={formatMoney} />}
        </div>
      )}
    </div>
  )
}
