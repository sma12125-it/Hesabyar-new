export type DashboardWidgetId =
  | 'kpis'
  | 'insight'
  | 'installmentsChart'
  | 'categoryMonthlyChart'
  | 'obligations'
  | 'pending'
  | 'cashflow'
  | 'budget'
  | 'categories'
  | 'recent'

export interface DashboardWidgetMeta {
  id: DashboardWidgetId
  title: string
  description: string
  preview: 'kpis' | 'insight' | 'bars' | 'list' | 'pending' | 'line' | 'donut' | 'hbars' | 'txs'
}

export const WIDGET_CATALOG: DashboardWidgetMeta[] = [
  {
    id: 'kpis',
    title: 'شاخص‌های کلیدی',
    description: 'نقدینگی، اعتبار، پس‌انداز و تراز ماه',
    preview: 'kpis',
  },
  {
    id: 'insight',
    title: 'تحلیل سریع وضعیت',
    description: 'خلاصه هوشمند درآمد و هزینه این ماه',
    preview: 'insight',
  },
  {
    id: 'installmentsChart',
    title: 'اقساط و بدهی‌های ماهانه',
    description: 'نمودار ماهانه و خلاصه کل اقساط',
    preview: 'bars',
  },
  {
    id: 'categoryMonthlyChart',
    title: 'مقایسه ماهانه دسته‌بندی',
    description: 'نمودار مقایسه‌ای ۱۲ ماهه بر اساس دسته انتخابی',
    preview: 'bars',
  },
  {
    id: 'obligations',
    title: 'تعهدات مالی پیش رو',
    description: 'چک‌ها، اقساط نزدیک و بدهی‌های فعال',
    preview: 'list',
  },
  {
    id: 'pending',
    title: 'در انتظار تأیید پیامک',
    description: 'تراکنش‌های بانکی منتظر تأیید شما',
    preview: 'pending',
  },
  {
    id: 'cashflow',
    title: 'جریان نقدی',
    description: 'مقایسه درآمد و هزینه در بازه‌های مختلف',
    preview: 'line',
  },
  {
    id: 'budget',
    title: 'وضعیت بودجه',
    description: 'درصد مصرف بودجه یا درآمد ماهانه',
    preview: 'donut',
  },
  {
    id: 'categories',
    title: 'ترکیب هزینه‌ها',
    description: 'بیشترین دسته‌های هزینه در این ماه',
    preview: 'hbars',
  },
  {
    id: 'recent',
    title: 'آخرین تراکنش‌ها',
    description: 'دسترسی سریع به تراکنش‌های اخیر',
    preview: 'txs',
  },
]

export const WIDGET_META_MAP: Record<DashboardWidgetId, DashboardWidgetMeta> = Object.fromEntries(
  WIDGET_CATALOG.map((w) => [w.id, w]),
) as Record<DashboardWidgetId, DashboardWidgetMeta>

export const DEFAULT_WIDGET_ORDER: DashboardWidgetId[] = [
  'kpis',
  'insight',
  'installmentsChart',
  'categoryMonthlyChart',
  'obligations',
  'pending',
  'cashflow',
  'budget',
  'categories',
  'recent',
]

export const DASHBOARD_WIDGETS_KEY = 'hy_dashboard_widgets_v2'
export const LEGACY_DASHBOARD_LAYOUT_KEY = 'hy_dashboard_layout_v1'

const VALID_IDS = new Set<string>(DEFAULT_WIDGET_ORDER)

function isWidgetId(value: string): value is DashboardWidgetId {
  return VALID_IDS.has(value)
}

function expandLegacyId(id: string): DashboardWidgetId[] {
  if (id === 'cashflowAndBudget') return ['cashflow', 'budget']
  if (id === 'categoriesAndRecent') return ['categories', 'recent']
  if (isWidgetId(id)) return [id]
  return []
}

function dedupe(ids: DashboardWidgetId[]): DashboardWidgetId[] {
  const seen = new Set<DashboardWidgetId>()
  const out: DashboardWidgetId[] = []
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id)
      out.push(id)
    }
  }
  return out
}

export function loadDashboardWidgets(storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): DashboardWidgetId[] {
  if (!storage) return [...DEFAULT_WIDGET_ORDER]
  try {
    const rawV2 = storage.getItem(DASHBOARD_WIDGETS_KEY)
    if (rawV2) {
      const parsed = JSON.parse(rawV2)
      if (Array.isArray(parsed)) {
        const clean = dedupe(parsed.filter((id): id is DashboardWidgetId => typeof id === 'string' && isWidgetId(id)))
        return clean
      }
    }

    const rawV1 = storage.getItem(LEGACY_DASHBOARD_LAYOUT_KEY)
    if (rawV1) {
      const parsed = JSON.parse(rawV1) as { order?: unknown; hidden?: unknown }
      const hiddenSet = new Set<DashboardWidgetId>()
      if (Array.isArray(parsed.hidden)) {
        for (const h of parsed.hidden) {
          if (typeof h === 'string') {
            for (const expanded of expandLegacyId(h)) hiddenSet.add(expanded)
          }
        }
      }
      const order: DashboardWidgetId[] = []
      if (Array.isArray(parsed.order)) {
        for (const item of parsed.order) {
          if (typeof item === 'string') {
            for (const expanded of expandLegacyId(item)) {
              if (!order.includes(expanded)) order.push(expanded)
            }
          }
        }
      }
      for (const fallback of DEFAULT_WIDGET_ORDER) {
        if (!order.includes(fallback)) order.push(fallback)
      }
      return order.filter((id) => !hiddenSet.has(id))
    }
  } catch {
    // Fall back to default order on malformed storage
  }
  return [...DEFAULT_WIDGET_ORDER]
}

export function saveDashboardWidgets(
  order: DashboardWidgetId[],
  storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
) {
  if (!storage) return
  try {
    storage.setItem(DASHBOARD_WIDGETS_KEY, JSON.stringify(dedupe(order)))
  } catch {
    // Ignore storage quota errors
  }
}

export function addWidgetToDashboard(order: DashboardWidgetId[], id: DashboardWidgetId): DashboardWidgetId[] {
  if (order.includes(id)) return order
  return [...order, id]
}

export function insertWidgetAt(
  order: DashboardWidgetId[],
  id: DashboardWidgetId,
  index: number,
): DashboardWidgetId[] {
  const without = order.filter((item) => item !== id)
  const clamped = Math.max(0, Math.min(without.length, index))
  const next = [...without]
  next.splice(clamped, 0, id)
  return next
}

export function removeWidgetFromDashboard(order: DashboardWidgetId[], id: DashboardWidgetId): DashboardWidgetId[] {
  return order.filter((item) => item !== id)
}

export function reorderWidgets(
  order: DashboardWidgetId[],
  fromId: DashboardWidgetId,
  toId: DashboardWidgetId,
): DashboardWidgetId[] {
  if (fromId === toId) return order
  const fromIdx = order.indexOf(fromId)
  const toIdx = order.indexOf(toId)
  if (fromIdx < 0 || toIdx < 0) return order
  const next = [...order]
  const [moved] = next.splice(fromIdx, 1)
  next.splice(toIdx, 0, moved!)
  return next
}

export function moveWidgetByStep(order: DashboardWidgetId[], id: DashboardWidgetId, delta: -1 | 1): DashboardWidgetId[] {
  const idx = order.indexOf(id)
  const target = idx + delta
  if (idx < 0 || target < 0 || target >= order.length) return order
  const next = [...order]
  const [moved] = next.splice(idx, 1)
  next.splice(target, 0, moved!)
  return next
}
