import { isDebtInstallmentMode, debtRemainingAmount } from './debts'
import { formatPersianDateFull } from './dates'
import { addDaysIso, daysUntil, isValidIsoDate, todayIso } from './iso'
import { toFaDigits } from './money'
import type { DebtLoan, InstallmentItem, InstallmentPlan } from '../types'

export type ReminderCategory = 'installment' | 'borrowed' | 'lent' | 'custom'
export type ReminderScheduleMode = 'before-due' | 'exact-date'

export interface NotificationRule {
  id: string
  category: ReminderCategory
  enabled: boolean
  mode: ReminderScheduleMode
  leadDays: number
  customDate?: string
  time: string
  title?: string
  note?: string
  amount?: number
  targetUrl?: string
  updatedAt: number
}

export interface NotificationDefaults {
  enabled: boolean
  popupEnabled: boolean
  deviceEnabled: boolean
  installmentEnabled: boolean
  borrowedEnabled: boolean
  lentEnabled: boolean
  leadDays: number
  time: string
}

export interface NotificationLogEntry {
  id: string
  ruleKey: string
  category: ReminderCategory
  title: string
  body: string
  amount?: number
  dueDate?: string
  fireAt: number
  shownAt: number
  read: boolean
  targetUrl?: string
}

export interface NotificationCenterState {
  version: 1
  defaults: NotificationDefaults
  overrides: Record<string, NotificationRule>
  customReminders: NotificationRule[]
  firedKeys: Record<string, number>
  snoozed: Record<string, number>
  history: NotificationLogEntry[]
}

export interface ScheduledReminder {
  id: string
  ruleKey: string
  category: ReminderCategory
  title: string
  subtitle: string
  amount?: number
  dueDate?: string
  mode: ReminderScheduleMode
  leadDays: number
  customDate?: string
  time: string
  triggerIso: string
  fireAt: number
  daysUntilDue: number | null
  isOverdue: boolean
  enabled: boolean
  hasOverride: boolean
  targetUrl: string
  note?: string
  status: 'scheduled' | 'due-now' | 'snoozed' | 'fired' | 'disabled'
  snoozedUntil?: number
}

export const NOTIFICATION_STORAGE_KEY = 'hy_notification_center_v1'
export const NOTIFICATION_CHANGE_EVENT = 'hy-notifications-changed'
export const NOTIFICATION_TEST_EVENT = 'hy-test-notification'
const MAX_HISTORY_ITEMS = 100

export const DEFAULT_NOTIFICATION_DEFAULTS: NotificationDefaults = {
  enabled: true,
  popupEnabled: true,
  deviceEnabled: true,
  installmentEnabled: true,
  borrowedEnabled: true,
  lentEnabled: true,
  leadDays: 2,
  time: '09:00',
}

export function createEmptyNotificationState(): NotificationCenterState {
  return {
    version: 1,
    defaults: { ...DEFAULT_NOTIFICATION_DEFAULTS },
    overrides: {},
    customReminders: [],
    firedKeys: {},
    snoozed: {},
    history: [],
  }
}

export function normalizeTimeHHmm(raw: unknown, fallback = '09:00'): string {
  if (typeof raw !== 'string') return fallback
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(raw.trim())
  if (!m) return fallback
  const h = Number(m[1])
  const min = Number(m[2])
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return fallback
  }
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

export function parseTimeHHmm(time: string): { hour: number; minute: number } {
  const safe = normalizeTimeHHmm(time)
  const [h, m] = safe.split(':').map(Number)
  return { hour: h ?? 9, minute: m ?? 0 }
}

export function clampLeadDays(value: unknown, fallback = 2): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.max(0, Math.min(60, n))
}

export function categoryLabel(category: ReminderCategory): string {
  switch (category) {
    case 'installment':
      return 'قسط'
    case 'borrowed':
      return 'بدهی'
    case 'lent':
      return 'طلب'
    case 'custom':
      return 'سفارشی'
  }
}

export function emitNotificationChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NOTIFICATION_CHANGE_EVENT))
  }
}

export function loadNotificationCenter(): NotificationCenterState {
  const empty = createEmptyNotificationState()
  if (typeof window === 'undefined' || !window.localStorage) return empty
  try {
    const raw = window.localStorage.getItem(NOTIFICATION_STORAGE_KEY)
    if (!raw) return empty
    const parsed = JSON.parse(raw) as Partial<NotificationCenterState>
    if (!parsed || typeof parsed !== 'object') return empty
    const d = (parsed.defaults ?? {}) as Partial<NotificationDefaults>
    const defaults: NotificationDefaults = {
      enabled: typeof d.enabled === 'boolean' ? d.enabled : DEFAULT_NOTIFICATION_DEFAULTS.enabled,
      popupEnabled: typeof d.popupEnabled === 'boolean' ? d.popupEnabled : DEFAULT_NOTIFICATION_DEFAULTS.popupEnabled,
      deviceEnabled: typeof d.deviceEnabled === 'boolean' ? d.deviceEnabled : DEFAULT_NOTIFICATION_DEFAULTS.deviceEnabled,
      installmentEnabled: typeof d.installmentEnabled === 'boolean' ? d.installmentEnabled : DEFAULT_NOTIFICATION_DEFAULTS.installmentEnabled,
      borrowedEnabled: typeof d.borrowedEnabled === 'boolean' ? d.borrowedEnabled : DEFAULT_NOTIFICATION_DEFAULTS.borrowedEnabled,
      lentEnabled: typeof d.lentEnabled === 'boolean' ? d.lentEnabled : DEFAULT_NOTIFICATION_DEFAULTS.lentEnabled,
      leadDays: clampLeadDays(d.leadDays, DEFAULT_NOTIFICATION_DEFAULTS.leadDays),
      time: normalizeTimeHHmm(d.time, DEFAULT_NOTIFICATION_DEFAULTS.time),
    }

    const overrides: Record<string, NotificationRule> = {}
    if (parsed.overrides && typeof parsed.overrides === 'object') {
      for (const [key, val] of Object.entries(parsed.overrides)) {
        if (!val || typeof val !== 'object') continue
        const r = val as Partial<NotificationRule>
        overrides[key] = {
          id: key,
          category: normalizeCategory(r.category),
          enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
          mode: r.mode === 'exact-date' ? 'exact-date' : 'before-due',
          leadDays: clampLeadDays(r.leadDays, defaults.leadDays),
          customDate: typeof r.customDate === 'string' && isValidIsoDate(r.customDate) ? r.customDate : undefined,
          time: normalizeTimeHHmm(r.time, defaults.time),
          title: typeof r.title === 'string' ? r.title : undefined,
          note: typeof r.note === 'string' ? r.note : undefined,
          amount: typeof r.amount === 'number' && Number.isFinite(r.amount) ? r.amount : undefined,
          targetUrl: typeof r.targetUrl === 'string' ? r.targetUrl : undefined,
          updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
        }
      }
    }

    const customReminders: NotificationRule[] = Array.isArray(parsed.customReminders)
      ? (parsed.customReminders as unknown[])
          .filter((item): item is Record<string, unknown> & { id: string } => Boolean(item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string'))
          .map((r) => ({
            id: r.id,
            category: normalizeCategory(r.category, 'custom'),
            enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
            mode: 'exact-date' as const,
            leadDays: 0,
            customDate: typeof r.customDate === 'string' && isValidIsoDate(r.customDate) ? r.customDate : todayIso(),
            time: normalizeTimeHHmm(r.time, defaults.time),
            title: typeof r.title === 'string' && r.title.trim() ? r.title.trim() : 'یادآوری مالی',
            note: typeof r.note === 'string' ? r.note : '',
            amount: typeof r.amount === 'number' && Number.isFinite(r.amount) && r.amount > 0 ? r.amount : undefined,
            targetUrl: typeof r.targetUrl === 'string' ? r.targetUrl : '/notifications',
            updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
          }))
      : []

    const firedKeys: Record<string, number> = {}
    if (parsed.firedKeys && typeof parsed.firedKeys === 'object') {
      for (const [k, v] of Object.entries(parsed.firedKeys)) {
        if (typeof v === 'number' && Number.isFinite(v)) firedKeys[k] = v
      }
    }

    const snoozed: Record<string, number> = {}
    if (parsed.snoozed && typeof parsed.snoozed === 'object') {
      for (const [k, v] of Object.entries(parsed.snoozed)) {
        if (typeof v === 'number' && Number.isFinite(v)) snoozed[k] = v
      }
    }

    const history: NotificationLogEntry[] = Array.isArray(parsed.history)
      ? parsed.history
          .filter((h): h is NotificationLogEntry => Boolean(h && typeof h === 'object' && typeof h.id === 'string' && typeof h.title === 'string'))
          .slice(0, MAX_HISTORY_ITEMS)
      : []

    return {
      version: 1,
      defaults,
      overrides,
      customReminders,
      firedKeys,
      snoozed,
      history,
    }
  } catch {
    return empty
  }
}

function normalizeCategory(raw: unknown, fallback: ReminderCategory = 'installment'): ReminderCategory {
  if (raw === 'installment' || raw === 'borrowed' || raw === 'lent' || raw === 'custom') return raw
  return fallback
}

export function saveNotificationCenter(state: NotificationCenterState, notify = true): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    const trimmed: NotificationCenterState = {
      ...state,
      history: state.history.slice(0, MAX_HISTORY_ITEMS),
    }
    window.localStorage.setItem(NOTIFICATION_STORAGE_KEY, JSON.stringify(trimmed))
    if (notify) emitNotificationChange()
  } catch {
    // ignore storage quota errors
  }
}

export function buildFireTimestamp(isoDate: string, time: string): number | null {
  if (!isValidIsoDate(isoDate)) return null
  const [y, m, d] = isoDate.split('-').map(Number)
  const { hour, minute } = parseTimeHHmm(time)
  const dt = new Date(y!, m! - 1, d!, hour, minute, 0, 0)
  const ms = dt.getTime()
  return Number.isFinite(ms) ? ms : null
}

export function computeScheduledTrigger(
  dueDate: string | undefined,
  mode: ReminderScheduleMode,
  leadDays: number,
  customDate: string | undefined,
  time: string,
): { triggerIso: string; fireAt: number } | null {
  const safeTime = normalizeTimeHHmm(time)
  let triggerIso = ''
  if (mode === 'exact-date') {
    if (!customDate || !isValidIsoDate(customDate)) return null
    triggerIso = customDate
  } else {
    if (!dueDate || !isValidIsoDate(dueDate)) return null
    triggerIso = addDaysIso(dueDate, -clampLeadDays(leadDays, 0))
  }
  const fireAt = buildFireTimestamp(triggerIso, safeTime)
  if (fireAt === null) return null
  return { triggerIso, fireAt }
}

function defaultCategoryEnabled(category: ReminderCategory, defaults: NotificationDefaults): boolean {
  if (!defaults.enabled) return false
  if (category === 'installment') return defaults.installmentEnabled
  if (category === 'borrowed') return defaults.borrowedEnabled
  if (category === 'lent') return defaults.lentEnabled
  return true
}

function resolveStatus(
  enabled: boolean,
  ruleKey: string,
  fireAt: number,
  state: NotificationCenterState,
  nowMs: number,
): { status: ScheduledReminder['status']; snoozedUntil?: number } {
  if (!enabled) return { status: 'disabled' }
  if (state.firedKeys[ruleKey]) return { status: 'fired' }
  const snoozedUntil = state.snoozed[ruleKey]
  if (snoozedUntil && snoozedUntil > nowMs) {
    return { status: 'snoozed', snoozedUntil }
  }
  if (snoozedUntil && snoozedUntil <= nowMs) {
    return { status: 'due-now', snoozedUntil }
  }
  if (fireAt <= nowMs) return { status: 'due-now' }
  return { status: 'scheduled' }
}

export function buildScheduledReminders(
  plans: InstallmentPlan[],
  items: InstallmentItem[],
  debts: DebtLoan[],
  state: NotificationCenterState,
  nowMs = Date.now(),
): ScheduledReminder[] {
  const today = todayIso(new Date(nowMs))
  const out: ScheduledReminder[] = []
  const defaults = state.defaults

  const pushEntity = (params: {
    id: string
    category: ReminderCategory
    title: string
    subtitle: string
    amount?: number
    dueDate?: string
    targetUrl: string
    note?: string
  }) => {
    const override = state.overrides[params.id]
    const mode: ReminderScheduleMode = override?.mode ?? 'before-due'
    const leadDays = override ? clampLeadDays(override.leadDays, defaults.leadDays) : defaults.leadDays
    const customDate = override?.customDate
    const time = override ? normalizeTimeHHmm(override.time, defaults.time) : defaults.time
    const enabled = override ? (defaults.enabled && override.enabled) : defaultCategoryEnabled(params.category, defaults)

    const trigger = computeScheduledTrigger(params.dueDate, mode, leadDays, customDate, time)
    if (!trigger) return

    const ruleKey = `${params.id}:${trigger.triggerIso}:${time}`
    const dueDays = params.dueDate ? daysUntil(params.dueDate, today) : null
    const { status, snoozedUntil } = resolveStatus(enabled, ruleKey, trigger.fireAt, state, nowMs)

    out.push({
      id: params.id,
      ruleKey,
      category: params.category,
      title: params.title,
      subtitle: params.subtitle,
      amount: params.amount,
      dueDate: params.dueDate,
      mode,
      leadDays,
      customDate,
      time,
      triggerIso: trigger.triggerIso,
      fireAt: trigger.fireAt,
      daysUntilDue: dueDays,
      isOverdue: dueDays !== null && dueDays < 0,
      enabled,
      hasOverride: Boolean(override),
      targetUrl: params.targetUrl,
      note: override?.note ?? params.note,
      status,
      snoozedUntil,
    })
  }

  // 1. Active installment plan items
  const activePlans = plans.filter((p) => p.status === 'active')
  const planMap = new Map(activePlans.map((p) => [p.id, p]))
  for (const item of items) {
    if (item.status === 'paid' || item.transactionId) continue
    const plan = planMap.get(item.planId)
    if (!plan) continue
    pushEntity({
      id: `inst:${item.id}`,
      category: 'installment',
      title: `${plan.name} — قسط ${toFaDigits(item.index)}`,
      subtitle: `برنامه اقساط (${toFaDigits(item.index)} از ${toFaDigits(plan.totalCount)})`,
      amount: item.amount,
      dueDate: item.dueDate,
      targetUrl: `/installments/${plan.id}`,
    })
  }

  // 2. Active debts & loans (both lump-sum and installment mode)
  for (const debt of debts) {
    if (debt.status === 'settled') continue
    const category: ReminderCategory = debt.direction === 'borrowed' ? 'borrowed' : 'lent'
    const dirLabel = debt.direction === 'borrowed' ? 'بدهی به' : 'طلب از'
    if (isDebtInstallmentMode(debt) && debt.installments?.length) {
      for (const inst of debt.installments) {
        if (inst.status === 'paid') continue
        pushEntity({
          id: `debt-inst:${debt.id}:${inst.id}`,
          category,
          title: `${dirLabel} ${debt.party} — قسط ${toFaDigits(inst.index)}`,
          subtitle: debt.direction === 'borrowed' ? 'بازپرداخت اقساطی بدهی' : 'دریافت اقساطی طلب',
          amount: inst.amount,
          dueDate: inst.dueDate,
          targetUrl: '/installments?tab=debts',
          note: debt.note || undefined,
        })
      }
    } else {
      pushEntity({
        id: `debt:${debt.id}`,
        category,
        title: `${dirLabel} ${debt.party}`,
        subtitle: debt.direction === 'borrowed' ? 'بدهی یکجا' : 'طلب یکجا',
        amount: debtRemainingAmount(debt),
        dueDate: debt.dueDate,
        targetUrl: '/installments?tab=debts',
        note: debt.note || undefined,
      })
    }
  }

  // 3. Standalone custom reminders
  for (const custom of state.customReminders) {
    if (!custom.customDate || !isValidIsoDate(custom.customDate)) continue
    const time = normalizeTimeHHmm(custom.time, defaults.time)
    const fireAt = buildFireTimestamp(custom.customDate, time)
    if (fireAt === null) continue
    const ruleKey = `${custom.id}:${custom.customDate}:${time}`
    const enabled = defaults.enabled && custom.enabled
    const { status, snoozedUntil } = resolveStatus(enabled, ruleKey, fireAt, state, nowMs)
    out.push({
      id: custom.id,
      ruleKey,
      category: custom.category,
      title: custom.title || 'یادآوری سفارشی',
      subtitle: 'یادآوری دستی با تاریخ و ساعت انتخابی',
      amount: custom.amount,
      dueDate: custom.customDate,
      mode: 'exact-date',
      leadDays: 0,
      customDate: custom.customDate,
      time,
      triggerIso: custom.customDate,
      fireAt,
      daysUntilDue: daysUntil(custom.customDate, today),
      isOverdue: fireAt < nowMs,
      enabled,
      hasOverride: true,
      targetUrl: custom.targetUrl || '/notifications',
      note: custom.note,
      status,
      snoozedUntil,
    })
  }

  // Sort: due-now first, then earliest upcoming fireAt, then fired/disabled
  const rank = (s: ScheduledReminder['status']) => {
    if (s === 'due-now') return 0
    if (s === 'snoozed') return 1
    if (s === 'scheduled') return 2
    if (s === 'fired') return 3
    return 4
  }
  return out.sort((a, b) => {
    const r = rank(a.status) - rank(b.status)
    if (r !== 0) return r
    return a.fireAt - b.fireAt
  })
}

export function collectDueAlerts(
  scheduled: ScheduledReminder[],
  nowMs = Date.now(),
): ScheduledReminder[] {
  return scheduled.filter((item) => {
    if (!item.enabled) return false
    if (item.status !== 'due-now') return false
    if (item.snoozedUntil && item.snoozedUntil <= nowMs) return true
    return item.fireAt <= nowMs
  })
}

export function formatReminderBody(
  item: Pick<ScheduledReminder, 'category' | 'amount' | 'dueDate' | 'daysUntilDue' | 'mode' | 'note'>,
  formatMoney: (value: number) => string,
): string {
  const parts: string[] = []
  if (typeof item.amount === 'number' && item.amount > 0) {
    parts.push(`مبلغ: ${formatMoney(item.amount)}`)
  }
  if (item.dueDate) {
    if (item.category === 'custom') {
      parts.push(`تاریخ: ${formatPersianDateFull(item.dueDate)}`)
    } else if (item.daysUntilDue === 0) {
      parts.push(`سررسید: امروز (${formatPersianDateFull(item.dueDate)})`)
    } else if (item.daysUntilDue !== null && item.daysUntilDue > 0) {
      parts.push(`سررسید: ${toFaDigits(item.daysUntilDue)} روز دیگر (${formatPersianDateFull(item.dueDate)})`)
    } else if (item.daysUntilDue !== null && item.daysUntilDue < 0) {
      parts.push(`سررسید گذشته: ${toFaDigits(Math.abs(item.daysUntilDue))} روز پیش (${formatPersianDateFull(item.dueDate)})`)
    } else {
      parts.push(`سررسید: ${formatPersianDateFull(item.dueDate)}`)
    }
  }
  if (item.note && item.note.trim()) {
    parts.push(item.note.trim())
  }
  return parts.join(' • ') || 'زمان یادآوری فرا رسیده است.'
}

export function formatTriggerScheduleText(item: Pick<ScheduledReminder, 'triggerIso' | 'time' | 'mode' | 'leadDays'>): string {
  const dateFa = formatPersianDateFull(item.triggerIso)
  const timeFa = toFaDigits(item.time)
  if (item.mode === 'exact-date') {
    return `${dateFa} ساعت ${timeFa}`
  }
  const leadText = item.leadDays === 0 ? 'روز سررسید' : `${toFaDigits(item.leadDays)} روز قبل`
  return `${leadText} (${dateFa}، ساعت ${timeFa})`
}

export function unreadHistoryCount(state: NotificationCenterState): number {
  return state.history.reduce((count, entry) => count + (entry.read ? 0 : 1), 0)
}

export interface DeviceNotifyResult {
  ok: boolean
  method: 'sw' | 'window' | 'unsupported' | 'denied'
  error?: string
}

/**
 * Displays a notification in the phone/OS notification bar using the Service Worker
 * registration when available (required on Android Chrome / mobile PWAs), falling back
 * to the window Notification constructor on desktop browsers.
 */
export async function showDeviceNotification(
  title: string,
  body: string,
  opts?: { tag?: string; url?: string },
): Promise<DeviceNotifyResult> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return { ok: false, method: 'unsupported', error: 'این مرورگر از اعلان سیستمی پشتیبانی نمی‌کند.' }
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, method: 'denied', error: 'مجوز نمایش اعلان روی گوشی داده نشده است.' }
  }

  const tag = opts?.tag || `hy-${Date.now()}`
  const targetUrl = opts?.url || '/notifications'

  if ('serviceWorker' in navigator) {
    try {
      const ready = Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1200)),
      ])
      const reg = await ready
      if (reg && typeof reg.showNotification === 'function') {
        const options: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
          body,
          icon: '/icons/icon-192.png',
          badge: '/icons/icon-192.png',
          dir: 'rtl',
          lang: 'fa',
          tag,
          renotify: true,
          vibrate: [180, 80, 180],
          data: { url: targetUrl },
        }
        await reg.showNotification(title, options)
        return { ok: true, method: 'sw' }
      }
    } catch {
      // fall through to window Notification fallback
    }
  }

  try {
    const n = new Notification(title, {
      body,
      icon: '/icons/icon-192.png',
      dir: 'rtl',
      lang: 'fa',
      tag,
    })
    n.onclick = () => {
      try {
        window.focus()
        window.dispatchEvent(new CustomEvent('hy-open-url', { detail: { url: targetUrl } }))
      } catch {
        // ignore
      }
      n.close()
    }
    return { ok: true, method: 'window' }
  } catch (err) {
    return {
      ok: false,
      method: 'unsupported',
      error: err instanceof Error ? err.message : 'نمایش اعلان ممکن نشد.',
    }
  }
}

export function triggerTestNotification(sample?: { title?: string; body?: string }): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent(NOTIFICATION_TEST_EVENT, {
      detail: {
        title: sample?.title || 'اعلان آزمایشی حساب‌یار',
        body: sample?.body || 'یادآوری‌های اقساط، بدهی و طلب شما با موفقیت فعال است.',
      },
    }),
  )
}
