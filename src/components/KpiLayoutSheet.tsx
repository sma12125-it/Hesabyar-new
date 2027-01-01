import { useEffect } from 'react'
import { toFaDigits } from '../lib/money'
import { AppIcon } from './AppIcon'
import {
  DEFAULT_KPI_LAYOUT,
  KPI_CARD_META,
  KPI_LAYOUT_PRESETS,
  cloneKpiLayout,
  detachKpiCardToNewRow,
  moveKpiCardToSlot,
  moveKpiCardWithinSlot,
  moveKpiRow,
  swapKpiHalfRowSlots,
  toggleKpiRowSpan,
  type KpiCardId,
  type KpiLayoutConfig,
} from '../lib/kpiLayout'

interface KpiLayoutSheetProps {
  open: boolean
  layout: KpiLayoutConfig
  onChange: (next: KpiLayoutConfig) => void
  onClose: () => void
}

export function KpiLayoutSheet({ open, layout, onChange, onClose }: KpiLayoutSheetProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const slotTargets = layout.flatMap((row, rIdx) => {
    const rNum = toFaDigits(rIdx + 1)
    if (row.span === 'full') {
      return [
        {
          value: `${row.id}::0`,
          rowId: row.id,
          slotIdx: 0,
          label: `ردیف ${rNum} | تمام‌عرض`,
        },
      ]
    }
    return [
      {
        value: `${row.id}::0`,
        rowId: row.id,
        slotIdx: 0,
        label: `ردیف ${rNum} | راست`,
      },
      {
        value: `${row.id}::1`,
        rowId: row.id,
        slotIdx: 1,
        label: `ردیف ${rNum} | چپ`,
      },
    ]
  })

  const handleMoveTarget = (cardId: KpiCardId, value: string) => {
    if (value === '__NEW_ROW__') {
      onChange(detachKpiCardToNewRow(layout, cardId))
      return
    }
    const [targetRowId, rawSlot] = value.split('::')
    const slotIdx = Number(rawSlot)
    if (!targetRowId || !Number.isFinite(slotIdx)) return
    onChange(moveKpiCardToSlot(layout, cardId, targetRowId, slotIdx))
  }

  const totalCards = layout.reduce(
    (sum, r) => sum + r.slots.reduce((s, slot) => s + slot.cards.length, 0),
    0,
  )

  return (
    <div
      className="kpi-layout-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kpi-layout-sheet-title"
      onClick={onClose}
    >
      <div className="kpi-layout-sheet" onClick={(e) => e.stopPropagation()}>
        <header className="kpi-layout-head">
          <div>
            <h3 id="kpi-layout-sheet-title">چیدمان شاخص‌های کلیدی</h3>
            <p>کارت‌ها را کنار هم، سوایپی یا تمام‌عرض بچینید</p>
          </div>
          <button
            type="button"
            className="kpi-layout-close"
            onClick={onClose}
            aria-label="بستن"
          >
            ✕
          </button>
        </header>

        {/* Quick 1-tap presets */}
        <div className="kpi-layout-presets" role="group" aria-label="الگوهای آماده چیدمان">
          {KPI_LAYOUT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="kpi-layout-preset-btn"
              onClick={() => onChange(cloneKpiLayout(preset.layout))}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Visual editable rows */}
        <div className="kpi-layout-rows">
          {layout.map((row, rIdx) => {
            const isHalf = row.span === 'half'
            const rowCardCount = row.slots.reduce((s, slot) => s + slot.cards.length, 0)
            const canMakeHalf = rowCardCount >= 2 || layout.length >= 2

            return (
              <div key={row.id} className="kpi-layout-row-editor">
                <div className="kpi-layout-row-bar">
                  <span className="kpi-layout-row-label">
                    ردیف {toFaDigits(rIdx + 1)}
                    <em className="kpi-layout-row-badge">{isHalf ? 'دو‌ستونه' : 'تمام‌عرض'}</em>
                  </span>

                  <div className="kpi-layout-row-controls">
                    {isHalf ? (
                      <button
                        type="button"
                        className="kpi-layout-mini-btn"
                        title="جابه‌جایی راست و چپ"
                        aria-label="جابه‌جایی راست و چپ"
                        onClick={() => onChange(swapKpiHalfRowSlots(layout, row.id))}
                      >
                        ⇄
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="kpi-layout-mini-btn"
                      disabled={!isHalf && !canMakeHalf}
                      title={isHalf ? 'تبدیل به تمام‌عرض (سوایپی)' : 'تبدیل به دو‌ستونه'}
                      onClick={() => onChange(toggleKpiRowSpan(layout, row.id))}
                    >
                      {isHalf ? '▭ تمام‌عرض' : '▥ دو‌ستونه'}
                    </button>
                    <button
                      type="button"
                      className="kpi-layout-mini-btn is-icon"
                      disabled={rIdx === 0}
                      title="انتقال ردیف به بالا"
                      aria-label="انتقال ردیف به بالا"
                      onClick={() => onChange(moveKpiRow(layout, row.id, -1))}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="kpi-layout-mini-btn is-icon"
                      disabled={rIdx === layout.length - 1}
                      title="انتقال ردیف به پایین"
                      aria-label="انتقال ردیف به پایین"
                      onClick={() => onChange(moveKpiRow(layout, row.id, 1))}
                    >
                      ↓
                    </button>
                  </div>
                </div>

                <div className={`kpi-layout-slots-grid${isHalf ? ' is-half' : ' is-full'}`}>
                  {row.slots.map((slot, sIdx) => {
                    const currentTargetKey = `${row.id}::${sIdx}`
                    const slotTitle = isHalf
                      ? sIdx === 0
                        ? 'سمت راست'
                        : 'سمت چپ'
                      : 'تمام‌عرض'
                    const isSwipeable = slot.cards.length > 1

                    return (
                      <div key={currentTargetKey} className="kpi-layout-slot-box">
                        <div className="kpi-layout-slot-head">
                          <span>{slotTitle}</span>
                          {isSwipeable ? (
                            <em>{toFaDigits(slot.cards.length)} صفحه سوایپی</em>
                          ) : null}
                        </div>

                        <div className="kpi-layout-slot-cards">
                          {slot.cards.map((cardId, cIdx) => {
                            const meta = KPI_CARD_META[cardId]
                            return (
                              <div
                                key={cardId}
                                className={`kpi-layout-card-item is-${meta.tone}`}
                              >
                                <div className="kpi-layout-card-top">
                                  <span className="kpi-layout-card-name">
                                    {isSwipeable ? (
                                      <b className="kpi-layout-page-num">{toFaDigits(cIdx + 1)}</b>
                                    ) : null}
                                    {meta.label}
                                  </span>

                                  {isSwipeable ? (
                                    <span className="kpi-layout-card-order">
                                      <button
                                        type="button"
                                        disabled={cIdx === 0}
                                        title="صفحه قبل"
                                        aria-label="صفحه قبل"
                                        onClick={() =>
                                          onChange(
                                            moveKpiCardWithinSlot(layout, row.id, sIdx, cardId, -1),
                                          )
                                        }
                                      >
                                        <AppIcon name="chevronRight" size={14} strokeWidth={2.3} />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={cIdx === slot.cards.length - 1}
                                        title="صفحه بعد"
                                        aria-label="صفحه بعد"
                                        onClick={() =>
                                          onChange(
                                            moveKpiCardWithinSlot(layout, row.id, sIdx, cardId, 1),
                                          )
                                        }
                                      >
                                        <AppIcon name="chevronLeft" size={14} strokeWidth={2.3} />
                                      </button>
                                    </span>
                                  ) : null}
                                </div>

                                <div className="kpi-layout-card-actions">
                                  <select
                                    className="kpi-layout-move-select"
                                    aria-label={`انتقال کارت ${meta.label}`}
                                    value={currentTargetKey}
                                    onChange={(e) => handleMoveTarget(cardId, e.target.value)}
                                  >
                                    {slotTargets.map((t) => (
                                      <option key={t.value} value={t.value}>
                                        {t.value === currentTargetKey
                                          ? `محل: ${t.label}`
                                          : `انتقال به ${t.label}`}
                                      </option>
                                    ))}
                                    {totalCards > 1 && (row.span === 'half' || slot.cards.length > 1) ? (
                                      <option value="__NEW_ROW__">＋ ردیف جدید (تمام‌عرض)</option>
                                    ) : null}
                                  </select>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>

        <footer className="kpi-layout-foot">
          <button
            type="button"
            className="kpi-layout-foot-btn is-secondary"
            onClick={() => onChange(cloneKpiLayout(DEFAULT_KPI_LAYOUT))}
          >
            بازنشانی پیش‌فرض
          </button>
          <button
            type="button"
            className="kpi-layout-foot-btn is-primary"
            onClick={onClose}
          >
            تأیید و بستن
          </button>
        </footer>
      </div>
    </div>
  )
}
