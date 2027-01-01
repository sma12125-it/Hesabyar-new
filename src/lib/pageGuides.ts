import { DEMO_ACCOUNT_ID, getActiveAccountId, scopedKey } from './accountRegistry'
import type { AppIconName } from '../components/AppIcon'

export type PageGuideKey = 'home' | 'accounts' | 'installments' | 'dong' | 'reports' | 'settings'

export interface PageGuideStep {
  id: string
  /** Optional CSS selector (supports comma-separated fallbacks). If absent/unmounted, card centers cleanly. */
  selector?: string
  title: string
  description: string
  icon: AppIconName
  /** Preferred placement relative to highlighted target */
  placement?: 'top' | 'bottom' | 'auto'
}

export interface PageGuideConfig {
  key: PageGuideKey
  pageLabel: string
  pageIcon: AppIconName
  steps: PageGuideStep[]
}

const GUIDES_ENABLED_KEY = 'hy-page-guides-enabled'
const GUIDES_SEEN_KEY = 'hy-page-guides-seen'
export const PAGE_GUIDES_CHANGE_EVENT = 'hy-page-guides-changed'

export const PAGE_GUIDES: Record<PageGuideKey, PageGuideConfig> = {
  home: {
    key: 'home',
    pageLabel: 'خانه و داشبورد',
    pageIcon: 'home',
    steps: [
      {
        id: 'home-quick-actions',
        selector: '.home-hero-pills',
        title: 'اقدامات سریع مالی',
        description: 'از این نوار می‌توانید در لحظه درآمد، هزینه، انتقال وجه، کارت‌ها و دفتر کل تراکنش‌ها را باز کنید.',
        icon: 'plus',
        placement: 'bottom',
      },
      {
        id: 'home-kpis',
        selector: '.home-kpi-showcase',
        title: 'خلاصه تراز و دارایی‌ها',
        description: 'با ثبت اولین حساب و تراکنش، موجودی کل، ورودی و خروجی ماهانه و شاخص‌های کلیدی شما این‌جا زنده نمایش داده می‌شوند.',
        icon: 'chart',
        placement: 'bottom',
      },
      {
        id: 'home-nav',
        selector: '.tab-bar.mobile-tab-bar, .desktop-sidebar',
        title: 'دسترسی به بخش‌ها',
        description: 'بین خانه، حساب‌ها، تعهدات و دونگ جابه‌جا شوید یا از دکمه «+» برای ثبت سریع هر مورد جدید استفاده کنید.',
        icon: 'layers',
        placement: 'top',
      },
    ],
  },
  accounts: {
    key: 'accounts',
    pageLabel: 'حساب‌ها و کارت‌ها',
    pageIcon: 'bank',
    steps: [
      {
        id: 'acc-classes',
        selector: '.acc-class-strip',
        title: 'تفکیک موجودی حساب‌ها',
        description: 'دارایی‌های شما به‌صورت خودکار در دسته‌های نقدی، اعتباری و سرمایه‌گذاری جمع‌بندی می‌شوند.',
        icon: 'wallet',
        placement: 'bottom',
      },
      {
        id: 'acc-add',
        selector: '.hy-card-fab-btn',
        title: 'ساخت اولین حساب یا کارت',
        description: 'از این دکمه حساب بانکی، کیف پول نقدی یا کارت‌های خود را اضافه کنید تا موجودی واقعی‌تان محاسبه شود.',
        icon: 'plus',
        placement: 'bottom',
      },
      {
        id: 'acc-toolbar',
        selector: '.acc-toolbar',
        title: 'جابه‌جایی و فیلتر سریع',
        description: 'بین نمای حساب‌ها و کارت‌ها سوئیچ کنید و موارد دلخواهتان را مرتب یا فیلتر نمایید.',
        icon: 'filter',
        placement: 'bottom',
      },
    ],
  },
  installments: {
    key: 'installments',
    pageLabel: 'تعهدات مالی',
    pageIcon: 'calendar',
    steps: [
      {
        id: 'ins-plans',
        selector: '.ins-hub-card.tone-plans',
        title: 'وام‌ها و اقساط ماهانه',
        description: 'برنامه‌های اقساط را تعریف کنید تا سررسید هر قسط، مانده بدهی و یادآوری پرداخت خودکار مدیریت شود.',
        icon: 'calendar',
        placement: 'bottom',
      },
      {
        id: 'ins-debts',
        selector: '.ins-hub-card.tone-debts',
        title: 'بدهی‌ها و طلب‌ها',
        description: 'قرض‌ها و مطالبات شخصی را با تاریخ سررسید و وضعیت تسویه مرحله‌ای ثبت و پیگیری کنید.',
        icon: 'swap',
        placement: 'bottom',
      },
      {
        id: 'ins-cheques',
        selector: '.ins-hub-card.tone-cheques',
        title: 'چک‌ها و دسته‌چک‌ها',
        description: 'چک‌های دریافتی و پرداختی و برگه‌های دسته‌چک خود را یکجا کنترل و مدیریت کنید.',
        icon: 'receipt',
        placement: 'top',
      },
    ],
  },
  dong: {
    key: 'dong',
    pageLabel: 'دونگ و هزینه‌های گروهی',
    pageIcon: 'users',
    steps: [
      {
        id: 'dong-new',
        selector: '.dng-hero-new-btn',
        title: 'شروع یک رویداد گروهی',
        description: 'برای سفرها، مهمانی‌ها یا خرج‌های مشترک یک رویداد بسازید، اعضا را اضافه کنید و سهم هر نفر را دقیق محاسبه کنید.',
        icon: 'plus',
        placement: 'bottom',
      },
      {
        id: 'dong-filter',
        selector: '.dng-hero-seg',
        title: 'رویدادهای فعال و تسویه‌شده',
        description: 'دونگ‌های جاری را از موارد تسویه‌شده جدا ببینید و هر زمان آماده بودید تسویه نهایی را ثبت کنید.',
        icon: 'check',
        placement: 'bottom',
      },
    ],
  },
  reports: {
    key: 'reports',
    pageLabel: 'بودجه و اهداف',
    pageIcon: 'target',
    steps: [
      {
        id: 'rep-overview',
        selector: '.bud-overview-shell',
        title: 'پایش بودجه و پس‌انداز',
        description: 'میزان مصرف بودجه ماهانه و درصد پیشرفت اهداف پس‌انداز شما در یک نگاه اینجا نمایش داده می‌شود.',
        icon: 'chart',
        placement: 'bottom',
      },
      {
        id: 'rep-tabs',
        selector: '.bud-tab-seg',
        title: 'بودجه‌بندی و اهداف',
        description: 'برای هر دسته‌بندی سقف هزینه بگذارید یا برای خریدهای مهم و پس‌انداز خود هدف تعریف کنید.',
        icon: 'target',
        placement: 'bottom',
      },
    ],
  },
  settings: {
    key: 'settings',
    pageLabel: 'تنظیمات و امنیت',
    pageIcon: 'settings',
    steps: [
      {
        id: 'set-profile',
        selector: '.settings-hero-card',
        title: 'پروفایل و شناسه کاربری',
        description: 'مشخصات حساب و شناسه اختصاصی خود را برای اشتراک‌گذاری حساب، چک یا دونگ این‌جا ببینید.',
        icon: 'user',
        placement: 'bottom',
      },
      {
        id: 'set-groups',
        selector: '.settings-groups-wrap',
        title: 'ظاهر، پشتیبان و همگام‌سازی',
        description: 'تم و واحد پول را شخصی‌سازی کنید، قفل امنیتی بگذارید و در صورت نیاز همگام‌سازی ابری را فعال نمایید.',
        icon: 'settings',
        placement: 'top',
      },
    ],
  },
}

export function resolvePageGuideKey(pathname: string): PageGuideKey | null {
  if (pathname === '/') return 'home'
  if (pathname === '/accounts') return 'accounts'
  if (pathname === '/installments') return 'installments'
  if (pathname === '/dong') return 'dong'
  if (pathname === '/reports') return 'reports'
  if (pathname === '/settings') return 'settings'
  return null
}

function dispatchGuidesChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PAGE_GUIDES_CHANGE_EVENT))
  }
}

export function enablePageGuides(explicitAccountId?: string | null): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(scopedKey(GUIDES_ENABLED_KEY, explicitAccountId), '1')
    localStorage.setItem(scopedKey(GUIDES_SEEN_KEY, explicitAccountId), JSON.stringify([]))
    dispatchGuidesChanged()
  } catch {
    // ignore storage errors
  }
}

export function isPageGuidesEnabled(): boolean {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false
  if (getActiveAccountId() === DEMO_ACCOUNT_ID) return false
  try {
    return localStorage.getItem(scopedKey(GUIDES_ENABLED_KEY)) === '1'
  } catch {
    return false
  }
}

export function getSeenPageGuides(): PageGuideKey[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(scopedKey(GUIDES_SEEN_KEY))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as PageGuideKey[]) : []
  } catch {
    return []
  }
}

export function hasSeenPageGuide(key: PageGuideKey): boolean {
  return getSeenPageGuides().includes(key)
}

export function markPageGuideSeen(key: PageGuideKey): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
  try {
    const seen = new Set(getSeenPageGuides())
    seen.add(key)
    localStorage.setItem(scopedKey(GUIDES_SEEN_KEY), JSON.stringify(Array.from(seen)))
    if (seen.size >= Object.keys(PAGE_GUIDES).length) {
      localStorage.removeItem(scopedKey(GUIDES_ENABLED_KEY))
    }
    dispatchGuidesChanged()
  } catch {
    // ignore storage errors
  }
}

export function skipAllPageGuides(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(scopedKey(GUIDES_ENABLED_KEY))
    localStorage.setItem(
      scopedKey(GUIDES_SEEN_KEY),
      JSON.stringify(Object.keys(PAGE_GUIDES)),
    )
    dispatchGuidesChanged()
  } catch {
    // ignore storage errors
  }
}
