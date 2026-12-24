import { useMemo, useState } from 'react'
import { WindowPopup } from './WindowPopup'
import { COMMON_CHEQUE_BANKS, generateSerialSequence, getChequeBookAccent } from '../lib/cheques'
import { toFaDigits } from '../lib/money'
import { notifyUser } from '../lib/sync'
import { useExtras } from '../store/Extras'
import { useStore } from '../store/Store'
import type { ChequeBook } from '../types'

const LEAF_PRESETS = [5, 10, 25, 50]

export function ChequeBookSheet({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated?: (book: ChequeBook) => void
}) {
  const { createChequeBook } = useExtras()
  const { activeAccounts } = useStore()

  const [bankName, setBankName] = useState<string>(COMMON_CHEQUE_BANKS[1])
  const [title, setTitle] = useState('')
  const [startSerial, setStartSerial] = useState('')
  const [leafCount, setLeafCount] = useState<number>(25)
  const [accountId, setAccountId] = useState<string>(activeAccounts.find((a) => a.type === 'bank')?.id ?? '')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const clampedCount = Math.max(1, Math.min(200, Math.floor(leafCount) || 1))
  const previewSerials = useMemo(() => {
    if (!startSerial.trim()) return []
    return generateSerialSequence(startSerial, clampedCount)
  }, [startSerial, clampedCount])

  const firstSerial = previewSerials[0] ?? ''
  const lastSerial = previewSerials[previewSerials.length - 1] ?? ''
  const accent = getChequeBookAccent(bankName)

  async function handleSubmit() {
    setError(null)
    if (!startSerial.trim()) {
      setError('لطفاً شماره سریال شروع دسته چک را وارد کنید.')
      return
    }
    if (leafCount < 1 || leafCount > 200) {
      setError('تعداد برگ چک باید بین ۱ تا ۲۰۰ باشد.')
      return
    }

    setSaving(true)
    try {
      const { book } = await createChequeBook({
        title: title.trim() || `دسته چک ${bankName}`,
        bankName,
        startSerial: startSerial.trim(),
        leafCount: clampedCount,
        accountId: accountId || undefined,
        note: note.trim() || undefined,
      })
      notifyUser(`دسته چک ${toFaDigits(clampedCount)} برگی با موفقیت ساخته شد`)
      onCreated?.(book)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ایجاد دسته چک')
    } finally {
      setSaving(false)
    }
  }

  return (
    <WindowPopup
      title="ساخت دسته چک جدید"
      subtitle="تولید خودکار برگ‌های چک بر اساس سریال"
      icon="📒"
      isOpen={true}
      onClose={onClose}
      defaultWidth={520}
      defaultHeight={640}
      footer={
        <div style={{ display: 'flex', gap: 8, width: '100%' }}>
          <button
            className="cat-mini"
            type="button"
            disabled={saving}
            onClick={onClose}
            style={{ minWidth: 84, padding: '10px 14px', fontSize: 13 }}
          >
            انصراف
          </button>
          <button
            className="cta-confirm"
            type="button"
            disabled={saving || !startSerial.trim()}
            onClick={() => void handleSubmit()}
            style={{ flex: 1 }}
          >
            {saving ? 'در حال ایجاد…' : `ایجاد دسته چک (${toFaDigits(clampedCount)} برگ)`}
          </button>
        </div>
      }
    >
      <div className="sheet-body-scroll chb-sheet-body">
        {error ? (
          <div className="banner error" style={{ marginBottom: 10 }}>
            <span>{error}</span>
          </div>
        ) : null}

        {/* Live Chequebook Preview Card */}
        <div className="chb-preview-card" style={{ background: accent.gradient }}>
          <div className="chb-preview-top">
            <span className="chb-preview-title">{title.trim() || `دسته چک ${bankName}`}</span>
            <span className="chb-preview-badge">{toFaDigits(clampedCount)} برگ</span>
          </div>
          <div className="chb-preview-serial" dir="ltr">
            {firstSerial && lastSerial ? (
              <>
                {firstSerial} — {lastSerial}
              </>
            ) : (
              'سریال شروع را وارد کنید'
            )}
          </div>
          <div className="chb-preview-foot">
            <span>{bankName}</span>
            <span>وضعیت اولیه: صادر نشده</span>
          </div>
        </div>

        <div className="chb-form-card">
          <div className="chb-field-row">
            <span className="chb-field-label">بانک صادرکننده</span>
            <select
              className="chb-field-input"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
            >
              {COMMON_CHEQUE_BANKS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div className="chb-field-row">
            <span className="chb-field-label">عنوان دسته چک (اختیاری)</span>
            <input
              className="chb-field-input"
              placeholder={`مثلاً: حساب جاری ${bankName}`}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="chb-field-row">
            <span className="chb-field-label">شماره سریال برگ اول *</span>
            <input
              className="chb-field-input"
              dir="ltr"
              placeholder="مثلاً: 123401 یا 004501"
              value={startSerial}
              onChange={(e) => setStartSerial(e.target.value)}
            />
          </div>

          <div className="chb-field-row">
            <span className="chb-field-label">تعداد برگ چک</span>
            <div className="chb-leaf-picker">
              <div className="chb-preset-row">
                {LEAF_PRESETS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`chb-preset-btn${leafCount === n ? ' active' : ''}`}
                    onClick={() => setLeafCount(n)}
                  >
                    {toFaDigits(n)} برگ
                  </button>
                ))}
              </div>
              <input
                className="chb-field-input chb-leaf-num"
                type="number"
                inputMode="numeric"
                min={1}
                max={200}
                value={leafCount}
                onChange={(e) => setLeafCount(Number(e.target.value))}
                aria-label="تعداد دلخواه برگ چک"
              />
            </div>
          </div>

          {activeAccounts.length > 0 ? (
            <div className="chb-field-row">
              <span className="chb-field-label">حساب بانکی متصل (اختیاری)</span>
              <select
                className="chb-field-input"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                <option value="">-- بدون اتصال به حساب --</option>
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.type === 'bank' ? 'بانکی' : 'نقد'})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="chb-field-row">
            <span className="chb-field-label">سری صیاد / توضیحات (اختیاری)</span>
            <input
              className="chb-field-input"
              placeholder="مثلاً: بنفش صیادی سری ۱۴۰۵"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>
      </div>
    </WindowPopup>
  )
}
