import { useEffect, useState } from 'react'
import { DateField } from './DateField'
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
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px', fontSize: 11.5, color: 'var(--hy-text-secondary)' }}>
      {deposits > 0 ? <span>واریز مادرخرج: <b className="tabular-nums">{formatMoney(deposits)}</b></span> : null}
      {deficitCovered > 0 ? <span>پوشش کسری: <b className="tabular-nums">{formatMoney(deficitCovered)}</b></span> : null}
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
    <div className="dng-surface-list">
      {ledger.map((row) => {
        const inbound = row.signed >= 0
        const absWithUnit = formatMoney(Math.abs(row.amount))
        const absNum = formatMoney(Math.abs(row.amount), false)
        const unitText = absWithUnit.startsWith(absNum) ? absWithUnit.slice(absNum.length) : ''
        return (
          <div key={row.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 0' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--hy-text)' }}>
                {row.title}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                {inbound ? 'واریز' : 'خرج'} · {row.date ? formatPersianDateFull(row.date) : 'بدون تاریخ'} · {row.detail}
              </div>
            </div>
            <div style={{ textAlign: 'left', flexShrink: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 13, color: inbound ? 'var(--dng-income-text)' : 'var(--dng-expense-text)' }} className="tabular-nums">
                <bdi dir="ltr">{inbound ? '+' : '−'}{absNum}</bdi>{unitText}
              </div>
              <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }} className="tabular-nums">
                مانده {formatMoney(row.runningBalance)}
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
  onEdit,
}: {
  event: DongEvent
  summary: DongCalculationSummary
  formatMoney: (amount: number, withUnit?: boolean) => string
  onEdit: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  if (!summary.potActive && !isMadreKharjEnabled(event)) return null
  const responsible = event.participants.find((p) => p.id === summary.responsibleId)
  const balanceColor =
    summary.potBalance < 0 ? 'var(--dng-expense-text)' : summary.potBalance > 0 ? 'var(--dng-income-text)' : 'var(--hy-text)'

  return (
    <section className="madre-card">
      <button
        type="button"
        className="madre-collapsible-head"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--hy-text)' }}>صندوق مادرخرج</div>
          <div style={{ fontSize: 12, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
            مسئول: {responsible?.name ?? 'تعیین‌نشده'} · واریزها {formatMoney(summary.totalDeposits)} · خرج {formatMoney(summary.potSpent)}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <strong className="tabular-nums" style={{ fontSize: 14, color: balanceColor }}>
            {formatMoney(summary.potBalance)}
          </strong>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ color: 'var(--hy-text-secondary)', transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.16s ease' }}
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </div>
      </button>

      {expanded && (
        <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--dng-border)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="dng-surface-list">
            {summary.balances
              .filter((b) => b.deposits > 0)
              .map((b) => (
                <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', fontSize: 12.5 }}>
                  <span style={{ color: 'var(--hy-text-secondary)' }}>{b.name}</span>
                  <b className="tabular-nums" style={{ color: 'var(--hy-text)' }}>{formatMoney(b.deposits)}</b>
                </div>
              ))}
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--hy-text-secondary)' }}>
                گردش صندوق ({toFaDigits(summary.ledger.length)})
              </span>
              <button className="dng-link-btn" type="button" onClick={onEdit}>
                تنظیمات صندوق
              </button>
            </div>
            <PotLedgerList ledger={summary.ledger} formatMoney={formatMoney} />
          </div>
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
  const balanceColor =
    summary.potBalance < 0 ? 'var(--dng-expense-text)' : summary.potBalance > 0 ? 'var(--dng-income-text)' : 'var(--hy-text)'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <p className="dng-helper">
        اختیاری · اگر شخصی صندوق مشترک را نگه می‌دارد، مسئول و سهم اولیه هر عضو را ثبت کنید.
      </p>

      <div className="dng-field">
        <label className="dng-label">مسئول صندوق مادرخرج</label>
        <select
          className="field-input dng-select"
          aria-label="مسئول مادرخرج"
          value={event.participants.some((p) => p.id === responsibleId) ? responsibleId : ''}
          onChange={(e) => setResponsibleId(e.target.value)}
        >
          <option value="">انتخاب مسئول…</option>
          {event.participants.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      <div className="dng-modal-section">
        <div className="dng-label">سهم اولیه هر عضو ({unitLabel})</div>
        <div className="dng-surface-list">
          {event.participants.map((p) => (
            <label
              key={p.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '7px 0',
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--hy-text)' }}>
                {p.name}
                {p.id === responsibleId ? (
                  <span style={{ fontSize: 11, color: 'var(--dng-accent)', marginRight: 6 }}>· مسئول</span>
                ) : null}
              </span>
              <input
                className="field-input tabular-nums"
                inputMode="numeric"
                style={{ maxWidth: 160, minHeight: 38, height: 38, textAlign: 'left', direction: 'ltr', fontSize: 13 }}
                aria-label={`مبلغ ${p.name} به حساب مادرخرج`}
                placeholder="۰"
                value={amounts[p.id] ?? ''}
                onChange={(e) => setAmounts((prev) => ({ ...prev, [p.id]: formatSeparatedNumber(e.target.value) }))}
              />
            </label>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
          <button className="dng-primary-btn" type="button" style={{ flex: 1 }} onClick={saveSetup}>
            {enabled ? 'ذخیره تنظیمات مادرخرج' : 'فعال‌سازی مادرخرج'}
          </button>
          {enabled ? (
            <button className="dng-link-btn is-danger" type="button" onClick={disableSetup}>
              غیرفعال کردن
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

      {/* Collapsible Additional Deposits */}
      <div className="dng-modal-section">
        <button
          type="button"
          className="madre-collapsible-head"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--hy-text)' }}
          onClick={() => setShowDeposits((prev) => !prev)}
        >
          <span style={{ fontSize: 13, fontWeight: 700 }}>
            واریزهای بعدی ({toFaDigits(deposits.length)})
          </span>
          <span style={{ fontSize: 12, color: 'var(--dng-accent)', fontWeight: 700 }}>
            {showDeposits ? 'بستن' : '+ ثبت واریز'}
          </span>
        </button>

        {showDeposits && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {deposits.length > 0 && (
              <div className="dng-surface-list">
                {deposits.map((deposit) => (
                  <div key={deposit.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 0' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                        {dongPayerLabel(event, deposit.memberId)} · <span className="tabular-nums">{formatMoney(deposit.amount)}</span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--hy-text-secondary)', marginTop: 2 }}>
                        {deposit.date ? formatPersianDateFull(deposit.date) : 'بدون تاریخ'}
                        {deposit.note ? ` · ${deposit.note}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button className="dng-link-btn" type="button" onClick={() => editDeposit(deposit)}>ویرایش</button>
                      <button className="dng-link-btn is-danger" type="button" onClick={() => deleteDeposit(deposit)}>حذف</button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              <select
                className="field-input dng-select"
                aria-label="عضو واریزکننده"
                value={depositMember}
                onChange={(e) => setDepositMember(e.target.value)}
              >
                {event.participants.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <input
                className="field-input tabular-nums"
                inputMode="numeric"
                aria-label="مبلغ واریز"
                placeholder={`مبلغ (${unitLabel})`}
                value={depositAmount}
                onChange={(e) => setDepositAmount(formatSeparatedNumber(e.target.value))}
              />
            </div>
            <DateField label="تاریخ واریز" value={depositDate} onChange={setDepositDate} />
            <input
              className="field-input"
              aria-label="توضیح واریز"
              placeholder="توضیح (اختیاری)"
              value={depositNote}
              onChange={(e) => setDepositNote(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="dng-secondary-btn" type="button" style={{ flex: 1 }} onClick={saveDeposit}>
                {editingDepositId ? 'ذخیره ویرایش واریز' : 'ثبت واریز'}
              </button>
              {editingDepositId ? (
                <button
                  className="dng-link-btn is-muted"
                  type="button"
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

      {/* Collapsible Ledger */}
      {summary.potActive && (
        <div className="dng-modal-section">
          <button
            type="button"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--hy-text)' }}
            onClick={() => setShowLedger((prev) => !prev)}
          >
            <span style={{ fontSize: 13, fontWeight: 700 }}>
              موجودی {MADRE_KHARJ_NAME} · <strong className="tabular-nums" style={{ color: balanceColor }}>{formatMoney(summary.potBalance)}</strong>
            </span>
            <span style={{ fontSize: 12, color: 'var(--dng-accent)', fontWeight: 700 }}>
              {showLedger ? 'بستن گردش' : `مشاهده گردش (${toFaDigits(summary.ledger.length)})`}
            </span>
          </button>

          {showLedger && (
            <div>
              <p className="dng-helper" style={{ marginBottom: 8 }}>
                واریزها {formatMoney(summary.totalDeposits)} · خرج از صندوق {formatMoney(summary.potSpent)}
              </p>
              <PotLedgerList ledger={summary.ledger} formatMoney={formatMoney} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
