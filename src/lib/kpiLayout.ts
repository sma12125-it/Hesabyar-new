import { persistSavedFilter, readLocalSavedFilter } from './savedFilters'

export type KpiCardId = 'balance' | 'cash' | 'credit' | 'savings'

export const ALL_KPI_CARD_IDS: readonly KpiCardId[] = ['balance', 'cash', 'credit', 'savings']

export const KPI_CARD_META: Record<
  KpiCardId,
  { label: string; shortLabel: string; tone: 'balance' | 'cash' | 'credit' | 'savings' }
> = {
  balance: { label: 'تراز ماه', shortLabel: 'تراز ماه', tone: 'balance' },
  cash: { label: 'نقدینگی در دسترس', shortLabel: 'نقدینگی', tone: 'cash' },
  credit: { label: 'اعتبار خرید', shortLabel: 'اعتبار خرید', tone: 'credit' },
  savings: { label: 'پس‌انداز و سرمایه', shortLabel: 'پس‌انداز', tone: 'savings' },
}

export interface KpiSlotConfig {
  cards: KpiCardId[]
}

export interface KpiRowConfig {
  id: string
  span: 'full' | 'half'
  slots: KpiSlotConfig[]
}

export type KpiLayoutConfig = KpiRowConfig[]

export const KPI_LAYOUT_KEY = 'hy_home_kpi_layout_v1' as const

export const DEFAULT_KPI_LAYOUT: KpiLayoutConfig = [
  { id: 'row-balance', span: 'full', slots: [{ cards: ['balance'] }] },
  { id: 'row-assets', span: 'full', slots: [{ cards: ['cash', 'credit', 'savings'] }] },
]

export const KPI_LAYOUT_PRESETS: Array<{
  id: 'default' | 'split_2col' | 'stacked_full'
  label: string
  layout: KpiLayoutConfig
}> = [
  {
    id: 'default',
    label: 'پیش‌فرض (سوایپ ۳ کارتی)',
    layout: [
      { id: 'row-balance', span: 'full', slots: [{ cards: ['balance'] }] },
      { id: 'row-assets', span: 'full', slots: [{ cards: ['cash', 'credit', 'savings'] }] },
    ],
  },
  {
    id: 'split_2col',
    label: '۲‌ستونه (نقدینگی | اعتباری + پس‌انداز)',
    layout: [
      { id: 'row-balance', span: 'full', slots: [{ cards: ['balance'] }] },
      { id: 'row-split', span: 'half', slots: [{ cards: ['cash'] }, { cards: ['credit', 'savings'] }] },
    ],
  },
  {
    id: 'stacked_full',
    label: 'خط به خط (همه تمام‌عرض)',
    layout: [
      { id: 'row-balance', span: 'full', slots: [{ cards: ['balance'] }] },
      { id: 'row-cash', span: 'full', slots: [{ cards: ['cash'] }] },
      { id: 'row-credit', span: 'full', slots: [{ cards: ['credit'] }] },
      { id: 'row-savings', span: 'full', slots: [{ cards: ['savings'] }] },
    ],
  },
]

function isValidCardId(value: unknown): value is KpiCardId {
  return value === 'balance' || value === 'cash' || value === 'credit' || value === 'savings'
}

function makeRowId(): string {
  return `row-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function cloneKpiLayout(layout: KpiLayoutConfig): KpiLayoutConfig {
  return layout.map((r) => ({
    id: r.id,
    span: r.span,
    slots: r.slots.map((s) => ({ cards: [...s.cards] })),
  }))
}

export function normalizeKpiLayout(raw: unknown): KpiLayoutConfig {
  if (!Array.isArray(raw) || raw.length === 0) {
    return cloneKpiLayout(DEFAULT_KPI_LAYOUT)
  }
  const seen = new Set<KpiCardId>()
  const rows: KpiRowConfig[] = []

  raw.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return
    const rec = entry as { id?: unknown; span?: unknown; slots?: unknown }
    const span: 'full' | 'half' = rec.span === 'half' ? 'half' : 'full'
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `row-${idx + 1}`
    const rawSlots = Array.isArray(rec.slots) ? rec.slots : []
    const slotCount = span === 'half' ? 2 : 1

    const slots: KpiSlotConfig[] = Array.from({ length: slotCount }, (_, sIdx) => {
      const slotRaw = rawSlots[sIdx] as { cards?: unknown } | undefined
      const cardsRaw = Array.isArray(slotRaw?.cards) ? slotRaw!.cards : []
      const cards: KpiCardId[] = []
      for (const c of cardsRaw) {
        if (isValidCardId(c) && !seen.has(c)) {
          seen.add(c)
          cards.push(c)
        }
      }
      return { cards }
    })

    // Collapse extra cards from overflowing slots into last slot
    if (rawSlots.length > slotCount) {
      for (let extra = slotCount; extra < rawSlots.length; extra++) {
        const slotRaw = rawSlots[extra] as { cards?: unknown } | undefined
        const cardsRaw = Array.isArray(slotRaw?.cards) ? slotRaw!.cards : []
        for (const c of cardsRaw) {
          if (isValidCardId(c) && !seen.has(c)) {
            seen.add(c)
            slots[slotCount - 1]!.cards.push(c)
          }
        }
      }
    }

    const totalCards = slots.reduce((sum, s) => sum + s.cards.length, 0)
    if (totalCards === 0) return

    // If a half row has cards only in slot 1, move them cleanly to slot 0 and collapse to full
    if (span === 'half') {
      const nonEmpty = slots.filter((s) => s.cards.length > 0)
      if (nonEmpty.length === 1) {
        rows.push({ id, span: 'full', slots: [{ cards: nonEmpty[0]!.cards }] })
        return
      }
    }

    rows.push({ id, span, slots })
  })

  for (const cardId of ALL_KPI_CARD_IDS) {
    if (!seen.has(cardId)) {
      rows.push({ id: `row-${cardId}`, span: 'full', slots: [{ cards: [cardId] }] })
    }
  }

  return rows.length > 0 ? rows : cloneKpiLayout(DEFAULT_KPI_LAYOUT)
}

export function loadKpiLayout(): KpiLayoutConfig {
  const raw = readLocalSavedFilter<unknown>(KPI_LAYOUT_KEY, null)
  return normalizeKpiLayout(raw)
}

export function saveKpiLayout(layout: KpiLayoutConfig): KpiLayoutConfig {
  const normalized = normalizeKpiLayout(layout)
  persistSavedFilter(KPI_LAYOUT_KEY, normalized)
  return normalized
}

export function moveKpiRow(layout: KpiLayoutConfig, rowId: string, dir: -1 | 1): KpiLayoutConfig {
  const next = cloneKpiLayout(layout)
  const idx = next.findIndex((r) => r.id === rowId)
  if (idx === -1) return next
  const target = idx + dir
  if (target < 0 || target >= next.length) return next
  const [moved] = next.splice(idx, 1)
  next.splice(target, 0, moved!)
  return normalizeKpiLayout(next)
}

export function toggleKpiRowSpan(layout: KpiLayoutConfig, rowId: string): KpiLayoutConfig {
  const next = cloneKpiLayout(layout)
  const idx = next.findIndex((r) => r.id === rowId)
  if (idx === -1) return next
  const row = next[idx]!

  if (row.span === 'half') {
    // Merge both columns into one full-width swipeable row
    const merged = [...(row.slots[0]?.cards ?? []), ...(row.slots[1]?.cards ?? [])]
    next[idx] = { id: row.id, span: 'full', slots: [{ cards: merged }] }
    return normalizeKpiLayout(next)
  }

  // Converting full -> half
  const cards = row.slots[0]?.cards ?? []
  if (cards.length >= 2) {
    next[idx] = {
      id: row.id,
      span: 'half',
      slots: [{ cards: [cards[0]!] }, { cards: cards.slice(1) }],
    }
    return normalizeKpiLayout(next)
  }

  // Only 1 card in this full row: pair it with the next row (or previous if last)
  const partnerIdx = idx + 1 < next.length ? idx + 1 : idx - 1
  if (partnerIdx < 0) return next
  const partner = next[partnerIdx]!
  const partnerCards = partner.slots.flatMap((s) => s.cards)
  if (partnerCards.length === 0) return next

  if (partnerIdx > idx) {
    next[idx] = {
      id: row.id,
      span: 'half',
      slots: [{ cards: [...cards] }, { cards: partnerCards }],
    }
    next.splice(partnerIdx, 1)
  } else {
    next[partnerIdx] = {
      id: partner.id,
      span: 'half',
      slots: [{ cards: partnerCards }, { cards: [...cards] }],
    }
    next.splice(idx, 1)
  }
  return normalizeKpiLayout(next)
}

export function moveKpiCardToSlot(
  layout: KpiLayoutConfig,
  cardId: KpiCardId,
  targetRowId: string,
  targetSlotIdx: number,
): KpiLayoutConfig {
  const next = cloneKpiLayout(layout)
  for (const r of next) {
    for (const s of r.slots) {
      s.cards = s.cards.filter((c) => c !== cardId)
    }
  }
  const targetRow = next.find((r) => r.id === targetRowId)
  if (!targetRow) return normalizeKpiLayout(next)
  const clampedSlot = Math.max(0, Math.min(targetRow.slots.length - 1, targetSlotIdx))
  targetRow.slots[clampedSlot]!.cards.push(cardId)
  return normalizeKpiLayout(next)
}

export function detachKpiCardToNewRow(layout: KpiLayoutConfig, cardId: KpiCardId): KpiLayoutConfig {
  const next = cloneKpiLayout(layout)
  let insertAfterIdx = next.length - 1
  next.forEach((r, idx) => {
    for (const s of r.slots) {
      if (s.cards.includes(cardId)) {
        insertAfterIdx = idx
        s.cards = s.cards.filter((c) => c !== cardId)
      }
    }
  })
  next.splice(insertAfterIdx + 1, 0, {
    id: makeRowId(),
    span: 'full',
    slots: [{ cards: [cardId] }],
  })
  return normalizeKpiLayout(next)
}

export function swapKpiHalfRowSlots(layout: KpiLayoutConfig, rowId: string): KpiLayoutConfig {
  const next = cloneKpiLayout(layout)
  const row = next.find((r) => r.id === rowId)
  if (!row || row.span !== 'half' || row.slots.length < 2) return next
  const tmp = row.slots[0]!
  row.slots[0] = row.slots[1]!
  row.slots[1] = tmp
  return normalizeKpiLayout(next)
}

export function moveKpiCardWithinSlot(
  layout: KpiLayoutConfig,
  rowId: string,
  slotIdx: number,
  cardId: KpiCardId,
  dir: -1 | 1,
): KpiLayoutConfig {
  const next = cloneKpiLayout(layout)
  const row = next.find((r) => r.id === rowId)
  const slot = row?.slots[slotIdx]
  if (!slot) return next
  const idx = slot.cards.indexOf(cardId)
  if (idx === -1) return next
  const target = idx + dir
  if (target < 0 || target >= slot.cards.length) return next
  const [moved] = slot.cards.splice(idx, 1)
  slot.cards.splice(target, 0, moved!)
  return normalizeKpiLayout(next)
}

export type KpiDropZone = 'center' | 'left' | 'right' | 'top' | 'bottom'

/**
 * Places `draggedCardId` relative to `targetCardId` based on the drop zone:
 * - 'center': merges into target card's swipeable slot
 * - 'right' / 'left': splits into a 2-column RTL row (slots[0] = right, slots[1] = left)
 * - 'top' / 'bottom': inserts as its own full-width row above/below target's row
 */
export function placeKpiCardRelative(
  layout: KpiLayoutConfig,
  draggedCardId: KpiCardId,
  targetCardId: KpiCardId,
  zone: KpiDropZone,
): KpiLayoutConfig {
  if (draggedCardId === targetCardId) return normalizeKpiLayout(layout)

  const next = cloneKpiLayout(layout)

  // Locate target before removal
  let origTargetRowId = ''
  let origTargetSlotIdx = 0
  for (const r of next) {
    r.slots.forEach((s, sIdx) => {
      if (s.cards.includes(targetCardId)) {
        origTargetRowId = r.id
        origTargetSlotIdx = sIdx
      }
    })
  }
  if (!origTargetRowId) return normalizeKpiLayout(next)

  // Check if same half row edge-swap
  const origTargetRow = next.find((r) => r.id === origTargetRowId)!
  const sameHalfRow =
    origTargetRow.span === 'half' &&
    origTargetRow.slots.some((s) => s.cards.includes(draggedCardId))

  if (sameHalfRow && (zone === 'left' || zone === 'right')) {
    const desiredIdx = zone === 'right' ? 0 : 1
    if (origTargetSlotIdx !== desiredIdx) {
      // Already on the desired side — just keep as-is
      return normalizeKpiLayout(next)
    }
    return swapKpiHalfRowSlots(next, origTargetRowId)
  }

  // Remove draggedCardId from everywhere
  for (const r of next) {
    for (const s of r.slots) {
      s.cards = s.cards.filter((c) => c !== draggedCardId)
    }
  }

  // Re-locate target row (still exists because targetCardId != draggedCardId)
  const targetRowIdx = next.findIndex((r) =>
    r.slots.some((s) => s.cards.includes(targetCardId)),
  )
  if (targetRowIdx === -1) return normalizeKpiLayout(next)
  const targetRow = next[targetRowIdx]!
  const targetSlotIdx = targetRow.slots.findIndex((s) => s.cards.includes(targetCardId))

  if (zone === 'center') {
    targetRow.slots[targetSlotIdx]!.cards.push(draggedCardId)
    return normalizeKpiLayout(next)
  }

  if (zone === 'top' || zone === 'bottom') {
    const insertIdx = zone === 'top' ? targetRowIdx : targetRowIdx + 1
    next.splice(insertIdx, 0, {
      id: makeRowId(),
      span: 'full',
      slots: [{ cards: [draggedCardId] }],
    })
    return normalizeKpiLayout(next)
  }

  // zone === 'left' || zone === 'right'
  // Collapse all remaining cards of targetRow into a single group on the opposite side of the dropped edge
  const remainingTargetCards = targetRow.slots.flatMap((s) => s.cards)
  if (zone === 'right') {
    // RTL: slots[0] is right, slots[1] is left
    next[targetRowIdx] = {
      id: targetRow.id,
      span: 'half',
      slots: [{ cards: [draggedCardId] }, { cards: remainingTargetCards }],
    }
  } else {
    next[targetRowIdx] = {
      id: targetRow.id,
      span: 'half',
      slots: [{ cards: remainingTargetCards }, { cards: [draggedCardId] }],
    }
  }

  return normalizeKpiLayout(next)
}

