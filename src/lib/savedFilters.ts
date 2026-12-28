import * as db from '../db/db'
import { notifyLocalChange } from './sync'

export const SAVED_FILTER_KEYS = [
  'hy_filter_accounts_v1',
  'hy_filter_cards_v1',
  'hy_filter_plans',
  'hy_filter_debts',
  'hy_filter_cheques',
  'hy_filter_monthly_obligations',
  'hy_filter_kpi_obligations',
  'hy_filter_kpi_inflows',
  'hy_home_cat_pie_mode',
  'hy_home_kpi_layout_v1',
] as const

export type SavedFilterKey = (typeof SAVED_FILTER_KEYS)[number]

export type SavedFiltersSnapshot = Partial<Record<SavedFilterKey, unknown>> & {
  updatedAt?: number
}

export function readLocalSavedFilter<T>(key: SavedFilterKey, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function readAllLocalSavedFilters(): SavedFiltersSnapshot {
  const out: SavedFiltersSnapshot = {}
  for (const key of SAVED_FILTER_KEYS) {
    try {
      const raw = localStorage.getItem(key)
      if (raw !== null) {
        out[key] = JSON.parse(raw)
      }
    } catch {
      /* ignore corrupt entry */
    }
  }
  return out
}

/**
 * Save a single filter immediately to localStorage, then mirror the full
 * savedFilters snapshot to IndexedDB and schedule cloud sync.
 */
export function persistSavedFilter(key: SavedFilterKey, value: unknown): void {
  try {
    const nextRaw = JSON.stringify(value)
    const prevRaw = localStorage.getItem(key)
    if (prevRaw === nextRaw) return
    localStorage.setItem(key, nextRaw)
  } catch {
    return
  }

  const snapshot: SavedFiltersSnapshot = {
    ...readAllLocalSavedFilters(),
    updatedAt: Date.now(),
  }
  void db
    .setKv('savedFilters', snapshot)
    .then(() => {
      notifyLocalChange()
    })
    .catch(() => {
      /* ignore storage errors */
    })
}

/**
 * Apply savedFilters coming from cloud sync / import without triggering a new upload loop.
 */
export function applyRemoteSavedFilters(raw: unknown): void {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const rec = raw as Record<string, unknown>
  let changed = false
  for (const key of SAVED_FILTER_KEYS) {
    if (!(key in rec) || rec[key] === undefined) continue
    try {
      const nextRaw = JSON.stringify(rec[key])
      if (localStorage.getItem(key) !== nextRaw) {
        localStorage.setItem(key, nextRaw)
        changed = true
      }
    } catch {
      /* ignore */
    }
  }
  if (changed && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('hy-filters-updated'))
    window.dispatchEvent(new CustomEvent('hy-kpi-filters-updated'))
  }
}
