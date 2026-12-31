import type { AppIconName } from '../components/AppIcon'

export type ThemeId = 'dark-obsidian' | 'minimal-paper' | 'glass' | 'emerald-gold'

export interface ThemeMeta {
  id: ThemeId
  name: string
  subtitle: string
  isDark: boolean
  iconName: AppIconName
  badge?: string
  preview: {
    bg: string
    card: string
    accent: string
    border: string
    text: string
  }
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'dark-obsidian',
    name: 'تیره (Dark)',
    subtitle: 'کنتراست بالا، سطوح یکدست و مناسب استفاده شبانه و طولانی',
    isDark: true,
    badge: 'پیشنهادی',
    iconName: 'moon',
    preview: {
      bg: '#0b0f17',
      card: '#121824',
      accent: '#0d9488',
      border: '#1f293d',
      text: '#f8fafc',
    },
  },
  {
    id: 'minimal-paper',
    name: 'مینیمال کاغذی (Nordic Clean)',
    subtitle: 'روشن و تمیز با خطوط ظریف و خوانایی عالی در نور روز',
    isDark: false,
    badge: 'روشن',
    iconName: 'sun',
    preview: {
      bg: '#f1f5f9',
      card: '#ffffff',
      accent: '#0f766e',
      border: '#e2e8f0',
      text: '#0f172a',
    },
  },
  {
    id: 'glass',
    name: 'شیشه‌ای و آئورا (Glass)',
    subtitle: 'روشن با شفافیت لطیف، عمق نوری مدرن و سطوح شیشه مات',
    isDark: false,
    iconName: 'layers',
    preview: {
      bg: '#f4f7fb',
      card: 'rgba(255, 255, 255, 0.58)',
      accent: '#0d9488',
      border: 'rgba(255, 255, 255, 0.85)',
      text: '#0f172a',
    },
  },
  {
    id: 'emerald-gold',
    name: 'زمرد سلطنتی و طلا (Luxury Finance)',
    subtitle: 'ترکیب فاخر سبز زمردی عمیق با جزئیات طلایی برای مدیریت مالی لوکس',
    isDark: true,
    badge: 'لوکس',
    iconName: 'sparkles',
    preview: {
      bg: '#041a12',
      card: '#082d20',
      accent: '#f59e0b',
      border: 'rgba(245, 158, 11, 0.35)',
      text: '#ecfdf5',
    },
  },
]

export function normalizeThemeId(saved: string | null | undefined): ThemeId {
  if (!saved) return 'dark-obsidian'
  if (saved === 'glass') return 'glass'
  if (saved === 'emerald-gold') return 'emerald-gold'
  if (saved === 'minimal-paper' || saved === 'light' || saved === 'neobrutal') {
    return 'minimal-paper'
  }
  return 'dark-obsidian'
}

export function getCurrentTheme(): ThemeId {
  if (typeof window === 'undefined') return 'dark-obsidian'
  return normalizeThemeId(localStorage.getItem('hy-theme'))
}

export function applyTheme(themeId: ThemeId): void {
  if (typeof document === 'undefined') return
  const resolved = normalizeThemeId(themeId)
  document.documentElement.dataset.theme = resolved
  localStorage.setItem('hy-theme', resolved)
  const themeColor = document.querySelector('meta[name="theme-color"]')
  if (themeColor) {
    themeColor.setAttribute(
      'content',
      resolved === 'emerald-gold' ? '#041a12' : resolved === 'dark-obsidian' ? '#0b0f17' : '#0f766e',
    )
  }
  window.dispatchEvent(new CustomEvent('hy-theme-change', { detail: { theme: resolved } }))
}
