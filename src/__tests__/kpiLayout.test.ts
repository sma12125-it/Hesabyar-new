import { describe, expect, it } from 'vitest'
import {
  DEFAULT_KPI_LAYOUT,
  KPI_LAYOUT_PRESETS,
  detachKpiCardToNewRow,
  moveKpiCardToSlot,
  moveKpiCardWithinSlot,
  moveKpiRow,
  normalizeKpiLayout,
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
})
