import { describe, expect, it } from 'vitest'
import {
  DEFAULT_KPI_LAYOUT,
  KPI_LAYOUT_PRESETS,
  detachKpiCardToNewRow,
  moveKpiCardToSlot,
  moveKpiCardWithinSlot,
  moveKpiRow,
  normalizeKpiLayout,
  placeKpiCardRelative,
  swapKpiHalfRowSlots,
  toggleKpiRowSpan,
} from '../lib/kpiLayout'

describe('KPI customizable layout', () => {
  it('supports placing cash right, credit + savings swipeable left, and balance on top', () => {
    const split = KPI_LAYOUT_PRESETS.find((p) => p.id === 'split_2col')!.layout
    const normalized = normalizeKpiLayout(split)
    expect(normalized).toHaveLength(2)
    expect(normalized[0]!.span).toBe('full')
    expect(normalized[0]!.slots[0]!.cards).toEqual(['balance'])
    expect(normalized[1]!.span).toBe('half')
    expect(normalized[1]!.slots[0]!.cards).toEqual(['cash'])
    expect(normalized[1]!.slots[1]!.cards).toEqual(['credit', 'savings'])
  })

  it('recovers missing cards and drops duplicates safely', () => {
    const normalized = normalizeKpiLayout([
      { id: 'r1', span: 'full', slots: [{ cards: ['cash', 'cash'] }] },
    ])
    const allCards = normalized.flatMap((r) => r.slots.flatMap((s) => s.cards))
    expect(allCards.sort()).toEqual(['balance', 'cash', 'credit', 'savings'])
  })

  it('splits a full multi-card row into half slots and merges back', () => {
    const split = toggleKpiRowSpan(DEFAULT_KPI_LAYOUT, 'row-assets')
    expect(split[1]!.span).toBe('half')
    expect(split[1]!.slots[0]!.cards).toEqual(['cash'])
    expect(split[1]!.slots[1]!.cards).toEqual(['credit', 'savings'])

    const merged = toggleKpiRowSpan(split, 'row-assets')
    expect(merged[1]!.span).toBe('full')
    expect(merged[1]!.slots[0]!.cards).toEqual(['cash', 'credit', 'savings'])
  })

  it('detaches cards into standalone full rows, moves cards across slots, reorders rows and pages', () => {
    const detached = detachKpiCardToNewRow(DEFAULT_KPI_LAYOUT, 'savings')
    expect(detached).toHaveLength(3)
    expect(detached[2]!.span).toBe('full')
    expect(detached[2]!.slots[0]!.cards).toEqual(['savings'])

    const paired = toggleKpiRowSpan(detached, detached[2]!.id)
    expect(paired).toHaveLength(2)
    expect(paired[1]!.span).toBe('half')

    const swapped = swapKpiHalfRowSlots(paired, paired[1]!.id)
    expect(swapped[1]!.slots[0]!.cards).toEqual(['savings'])

    const movedRow = moveKpiRow(detached, detached[2]!.id, -1)
    expect(movedRow[1]!.slots[0]!.cards).toEqual(['savings'])

    const movedToBalance = moveKpiCardToSlot(detached, 'savings', 'row-balance', 0)
    expect(movedToBalance[0]!.slots[0]!.cards).toEqual(['balance', 'savings'])

    const reorderedPage = moveKpiCardWithinSlot(movedToBalance, 'row-balance', 0, 'savings', -1)
    expect(reorderedPage[0]!.slots[0]!.cards).toEqual(['savings', 'balance'])
  })

  it('places dragged cards via drop zones: right/left 2-col, center swipe merge, top/bottom rows', () => {
    // Center merge: savings onto balance
    const merged = placeKpiCardRelative(DEFAULT_KPI_LAYOUT, 'savings', 'balance', 'center')
    expect(merged[0]!.slots[0]!.cards).toEqual(['balance', 'savings'])

    // Right edge split: credit dropped on right edge of balance (RTL slots[0] = right, slots[1] = left)
    const stacked = KPI_LAYOUT_PRESETS.find((p) => p.id === 'stacked_full')!.layout
    const splitRight = placeKpiCardRelative(stacked, 'credit', 'balance', 'right')
    expect(splitRight[0]!.span).toBe('half')
    expect(splitRight[0]!.slots[0]!.cards).toEqual(['credit'])
    expect(splitRight[0]!.slots[1]!.cards).toEqual(['balance'])

    // Left edge split: cash dropped on left edge of savings
    const splitLeft = placeKpiCardRelative(stacked, 'cash', 'savings', 'left')
    const savingsRow = splitLeft.find((r) => r.slots.some((s) => s.cards.includes('savings')))!
    expect(savingsRow.span).toBe('half')
    expect(savingsRow.slots[0]!.cards).toEqual(['savings'])
    expect(savingsRow.slots[1]!.cards).toEqual(['cash'])

    // Same half row edge swap
    const swapped = placeKpiCardRelative(splitRight, 'credit', 'balance', 'left')
    expect(swapped[0]!.slots[0]!.cards).toEqual(['balance'])
    expect(swapped[0]!.slots[1]!.cards).toEqual(['credit'])

    // Top separate full row
    const movedTop = placeKpiCardRelative(stacked, 'savings', 'balance', 'top')
    expect(movedTop[0]!.span).toBe('full')
    expect(movedTop[0]!.slots[0]!.cards).toEqual(['savings'])
    expect(movedTop[1]!.slots[0]!.cards).toEqual(['balance'])

    // Bottom separate full row
    const movedBottom = placeKpiCardRelative(stacked, 'balance', 'savings', 'bottom')
    expect(movedBottom[movedBottom.length - 1]!.slots[0]!.cards).toEqual(['balance'])
  })
})
