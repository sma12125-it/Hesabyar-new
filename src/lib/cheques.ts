import type { Cheque, ChequeStatus } from '../types'

export const COMMON_CHEQUE_BANKS = [
  'بانک ملی',
  'بانک ملت',
  'بانک صادرات',
  'بانک تجارت',
  'بانک سپه',
  'بانک پاسارگاد',
  'بانک سامان',
  'بانک پارسیان',
  'بلوبانک',
  'بانک رسالت',
  'بانک آینده',
  'بانک شهر',
  'بانک مسکن',
  'بانک کشاورزی',
  'بانک رفاه',
] as const

export interface ChequeStatusMeta {
  status: ChequeStatus
  label: string
  shortLabel: string
  icon: string
  className: string
  color: string
  bg: string
  border: string
  cardBg: string
  defaultNote: string
}

export const CHEQUE_STATUS_META: Record<ChequeStatus, ChequeStatusMeta> = {
  cleared: {
    status: 'cleared',
    label: 'پاس‌شده',
    shortLabel: 'پاس‌شده',
    icon: '✅',
    className: 'ok',
    color: '#059669',
    bg: 'rgba(16, 185, 129, 0.16)',
    border: 'rgba(16, 185, 129, 0.4)',
    cardBg: 'rgba(16, 185, 129, 0.09)',
    defaultNote: 'وصول و تسویه شده',
  },
  guarantee: {
    status: 'guarantee',
    label: 'ضمانت',
    shortLabel: 'ضمانت',
    icon: '🛡️',
    className: 'guarantee',
    color: '#d97706',
    bg: 'rgba(245, 158, 11, 0.17)',
    border: 'rgba(245, 158, 11, 0.42)',
    cardBg: 'rgba(245, 158, 11, 0.1)',
    defaultNote: 'نگهداری بابت ضمانت',
  },
  bounced: {
    status: 'bounced',
    label: 'برگشت‌خورده',
    shortLabel: 'برگشتی',
    icon: '⚠️',
    className: 'overdue',
    color: '#e11d48',
    bg: 'rgba(244, 63, 94, 0.16)',
    border: 'rgba(244, 63, 94, 0.42)',
    cardBg: 'rgba(244, 63, 94, 0.09)',
    defaultNote: 'نیاز به پیگیری فوری',
  },
  cancelled: {
    status: 'cancelled',
    label: 'ابطال شده',
    shortLabel: 'ابطال شده',
    icon: '🚫',
    className: 'cancelled',
    color: '#7c3aed',
    bg: 'rgba(124, 58, 237, 0.15)',
    border: 'rgba(124, 58, 237, 0.4)',
    cardBg: 'rgba(124, 58, 237, 0.085)',
    defaultNote: 'ابطال شده نزد بانک یا عودت‌داده شده',
  },
  pending: {
    status: 'pending',
    label: 'در جریان',
    shortLabel: 'در جریان',
    icon: '⏳',
    className: 'pending',
    color: '#0284c7',
    bg: 'rgba(14, 165, 233, 0.15)',
    border: 'rgba(14, 165, 233, 0.36)',
    cardBg: 'rgba(14, 165, 233, 0.075)',
    defaultNote: 'در انتظار سررسید',
  },
  unissued: {
    status: 'unissued',
    label: 'صادر نشده',
    shortLabel: 'صادر نشده',
    icon: '📄',
    className: 'unissued',
    color: '#64748b',
    bg: 'rgba(100, 116, 139, 0.12)',
    border: 'rgba(100, 116, 139, 0.24)',
    cardBg: 'rgba(148, 163, 184, 0.05)',
    defaultNote: 'برگ سفید، آماده صدور',
  },
}

export const CHEQUE_STATUS_ORDER: ChequeStatus[] = [
  'cleared',
  'guarantee',
  'pending',
  'bounced',
  'cancelled',
  'unissued',
]

/** Statuses selectable in the long-press action menu (excludes unissued & pending per workflow). */
export const CHEQUE_CONTEXT_STATUS_ACTIONS: Array<'cleared' | 'guarantee' | 'bounced' | 'cancelled'> = [
  'cleared',
  'guarantee',
  'bounced',
  'cancelled',
]

export interface EffectiveChequeDisplay {
  label: string
  icon: string
  color: string
  bg: string
  border: string
  cardBg: string
  defaultNote: string
  isDueOrOverdue: boolean
  isDueToday: boolean
  isOverdue: boolean
  variant: 'cleared' | 'guarantee' | 'bounced' | 'cancelled' | 'due' | 'pending' | 'unissued'
}

export function getEffectiveChequeDisplay(cheque: Cheque, today: string): EffectiveChequeDisplay {
  if (cheque.status === 'pending' && cheque.dueDate && cheque.dueDate <= today) {
    const isDueToday = cheque.dueDate === today
    const isOverdue = cheque.dueDate < today
    return {
      label: isDueToday ? 'سررسید امروز' : 'سررسید شده',
      icon: isDueToday ? '🔔' : '⏰',
      color: isDueToday ? '#ea580c' : '#dc2626',
      bg: isDueToday ? 'rgba(234, 88, 12, 0.17)' : 'rgba(220, 38, 38, 0.17)',
      border: isDueToday ? 'rgba(234, 88, 12, 0.44)' : 'rgba(220, 38, 38, 0.44)',
      cardBg: isDueToday ? 'rgba(249, 115, 22, 0.11)' : 'rgba(239, 68, 68, 0.1)',
      defaultNote: isDueToday ? 'سررسید امروز، در انتظار پاس شدن' : 'از سررسید گذشته و پاس نشده',
      isDueOrOverdue: true,
      isDueToday,
      isOverdue,
      variant: 'due',
    }
  }
  const meta = CHEQUE_STATUS_META[cheque.status] ?? CHEQUE_STATUS_META.pending
  return {
    label: meta.shortLabel,
    icon: meta.icon,
    color: meta.color,
    bg: meta.bg,
    border: meta.border,
    cardBg: meta.cardBg,
    defaultNote: meta.defaultNote,
    isDueOrOverdue: false,
    isDueToday: false,
    isOverdue: false,
    variant: cheque.status,
  }
}

export function parseChequeStatus(raw: unknown): ChequeStatus {
  if (
    raw === 'unissued' ||
    raw === 'pending' ||
    raw === 'cleared' ||
    raw === 'guarantee' ||
    raw === 'bounced' ||
    raw === 'cancelled'
  ) {
    return raw
  }
  return 'pending'
}

function normalizeDigitsToLatin(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
}

/**
 * Generates sequential cheque serial numbers from a starting serial string
 * while preserving prefix text and leading zeros (e.g. "004201" -> "004201", "004202", ...).
 */
export function generateSerialSequence(startSerial: string, leafCount: number): string[] {
  const count = Math.max(1, Math.min(200, Math.floor(leafCount) || 1))
  const clean = normalizeDigitsToLatin(startSerial.trim())
  const match = clean.match(/^(.*?)(\d+)$/)
  if (!match) {
    const base = clean || '1001'
    return Array.from({ length: count }, (_, i) => `${base}-${i + 1}`)
  }
  const [, prefix, numPart] = match
  const width = numPart.length
  let startNum: bigint
  try {
    startNum = BigInt(numPart)
  } catch {
    return Array.from({ length: count }, (_, i) => `${clean}-${i + 1}`)
  }
  return Array.from({ length: count }, (_, i) => {
    const next = (startNum + BigInt(i)).toString().padStart(width, '0')
    return `${prefix}${next}`
  })
}

export interface ChequeBookStats {
  total: number
  cleared: number
  guarantee: number
  bounced: number
  cancelled: number
  pending: number
  unissued: number
  issued: number
}

export function getChequeBookStats(leaves: Cheque[]): ChequeBookStats {
  let cleared = 0
  let guarantee = 0
  let bounced = 0
  let cancelled = 0
  let pending = 0
  let unissued = 0
  for (const c of leaves) {
    if (c.status === 'cleared') cleared += 1
    else if (c.status === 'guarantee') guarantee += 1
    else if (c.status === 'bounced') bounced += 1
    else if (c.status === 'cancelled') cancelled += 1
    else if (c.status === 'unissued') unissued += 1
    else pending += 1
  }
  const total = leaves.length
  return {
    total,
    cleared,
    guarantee,
    bounced,
    cancelled,
    pending,
    unissued,
    issued: total - unissued,
  }
}

export function getChequeBookAccent(bankName: string): {
  gradient: string
  color: string
} {
  const b = bankName.trim()
  if (b.includes('ملت')) return { gradient: 'linear-gradient(135deg, #be123c 0%, #e11d48 100%)', color: '#e11d48' }
  if (b.includes('ملی')) return { gradient: 'linear-gradient(135deg, #1d4ed8 0%, #0284c7 100%)', color: '#0284c7' }
  if (b.includes('صادرات')) return { gradient: 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)', color: '#2563eb' }
  if (b.includes('تجارت')) return { gradient: 'linear-gradient(135deg, #0369a1 0%, #0891b2 100%)', color: '#0891b2' }
  if (b.includes('سپه')) return { gradient: 'linear-gradient(135deg, #b45309 0%, #d97706 100%)', color: '#d97706' }
  if (b.includes('پاسارگاد')) return { gradient: 'linear-gradient(135deg, #a16207 0%, #ca8a04 100%)', color: '#ca8a04' }
  if (b.includes('سامان')) return { gradient: 'linear-gradient(135deg, #0369a1 0%, #0ea5e9 100%)', color: '#0ea5e9' }
  if (b.includes('بلو')) return { gradient: 'linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)', color: '#3b82f6' }
  if (b.includes('رسالت') || b.includes('مهر')) return { gradient: 'linear-gradient(135deg, #0f766e 0%, #10b981 100%)', color: '#0d9488' }
  if (b.includes('مسکن')) return { gradient: 'linear-gradient(135deg, #c2410c 0%, #f97316 100%)', color: '#ea580c' }
  if (b.includes('کشاورزی')) return { gradient: 'linear-gradient(135deg, #15803d 0%, #22c55e 100%)', color: '#16a34a' }
  return { gradient: 'linear-gradient(135deg, #0f766e 0%, #0d9488 100%)', color: '#0d9488' }
}

export function sortChequeBookLeaves(leaves: Cheque[]): Cheque[] {
  return leaves.slice().sort((a, b) => {
    if (typeof a.leafIndex === 'number' && typeof b.leafIndex === 'number') {
      return a.leafIndex - b.leafIndex
    }
    if (a.serialNumber && b.serialNumber) {
      return a.serialNumber.localeCompare(b.serialNumber, 'en', { numeric: true })
    }
    return a.createdAt - b.createdAt
  })
}
