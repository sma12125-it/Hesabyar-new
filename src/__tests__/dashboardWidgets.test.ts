import { describe, expect, it } from 'vitest'
import {
  DASHBOARD_WIDGETS_KEY,
  DEFAULT_WIDGET_ORDER,
  LEGACY_DASHBOARD_LAYOUT_KEY,
  addWidgetToDashboard,
  insertWidgetAt,
  loadDashboardWidgets,
  moveWidgetByStep,
  removeWidgetFromDashboard,
  reorderWidgets,
  saveDashboardWidgets,
} from '../lib/dashboardWidgets'

function makeMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
  }
}

describe('dashboardWidgets', () => {
  it('returns default widget order when storage is empty', () => {
    const storage = makeMemoryStorage()
    expect(loadDashboardWidgets(storage)).toEqual(DEFAULT_WIDGET_ORDER)
  })

  it('migrates legacy v1 layout and expands grouped sections while dropping hidden ones', () => {
    const storage = makeMemoryStorage({
      [LEGACY_DASHBOARD_LAYOUT_KEY]: JSON.stringify({
        order: ['installmentsChart', 'cashflowAndBudget', 'kpis'],
        hidden: ['categoriesAndRecent', 'pending'],
      }),
    })
    const loaded = loadDashboardWidgets(storage)
    expect(loaded.slice(0, 4)).toEqual(['installmentsChart', 'cashflow', 'budget', 'kpis'])
    expect(loaded).not.toContain('categories')
    expect(loaded).not.toContain('recent')
    expect(loaded).not.toContain('pending')
  })

  it('persists empty dashboard when user removes every widget', () => {
    const storage = makeMemoryStorage()
    saveDashboardWidgets([], storage)
    expect(loadDashboardWidgets(storage)).toEqual([])
  })

  it('ignores invalid IDs and deduplicates saved v2 entries', () => {
    const storage = makeMemoryStorage({
      [DASHBOARD_WIDGETS_KEY]: JSON.stringify(['recent', 'bogus', 'recent', 'budget']),
    })
    expect(loadDashboardWidgets(storage)).toEqual(['recent', 'budget'])
  })

  it('adds, removes, reorders, inserts, and steps widgets cleanly', () => {
    const base = ['kpis', 'budget', 'recent'] as const
    expect(addWidgetToDashboard([...base], 'cashflow')).toEqual(['kpis', 'budget', 'recent', 'cashflow'])
    expect(addWidgetToDashboard([...base], 'budget')).toEqual(['kpis', 'budget', 'recent'])
    expect(insertWidgetAt([...base], 'cashflow', 0)).toEqual(['cashflow', 'kpis', 'budget', 'recent'])
    expect(insertWidgetAt([...base], 'cashflow', 1)).toEqual(['kpis', 'cashflow', 'budget', 'recent'])
    expect(insertWidgetAt([...base], 'cashflow', 99)).toEqual(['kpis', 'budget', 'recent', 'cashflow'])
    expect(insertWidgetAt([...base], 'recent', 0)).toEqual(['recent', 'kpis', 'budget'])
    expect(removeWidgetFromDashboard([...base], 'budget')).toEqual(['kpis', 'recent'])
    expect(reorderWidgets([...base], 'recent', 'kpis')).toEqual(['recent', 'kpis', 'budget'])
    expect(moveWidgetByStep([...base], 'budget', -1)).toEqual(['budget', 'kpis', 'recent'])
    expect(moveWidgetByStep([...base], 'kpis', -1)).toEqual(['kpis', 'budget', 'recent'])
  })
})
