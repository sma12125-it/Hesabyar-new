import type { Account } from '../types'

export interface AccountVisual {
  label: string
  bg: string
  shadow: string
  logoSrc?: string
  kind: 'wallet' | 'bank' | 'credit' | 'investment'
}

function bankLogoUrl(file: string): string {
  const base = (import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/')
  return `${base}assets/banks/${file}`
}

const BANK_MATCHERS: Array<{ test: RegExp; label: string; bg: string; shadow: string; logo?: string }> = [
  // Neobanks & fintechs (match specific names before parent banks)
  { test: /بلو|blubank/i, label: 'بلو', bg: 'linear-gradient(135deg, #0ea5e9 0%, #2563eb 100%)', shadow: 'rgba(14, 165, 233, 0.28)', logo: 'blu-bank.svg' },
  { test: /بانکینو|bankino/i, label: 'بانکینو', bg: 'linear-gradient(135deg, #0ea5e9 0%, #1d4ed8 100%)', shadow: 'rgba(14, 165, 233, 0.28)', logo: 'bankino.svg' },
  { test: /اسنپ|snapp/i, label: 'اسنپ', bg: 'linear-gradient(135deg, #0ea5e9 0%, #0369a1 100%)', shadow: 'rgba(14, 165, 233, 0.28)', logo: 'snapp-pay.svg' },
  { test: /دیجی|digipay/i, label: 'دیجی', bg: 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)', shadow: 'rgba(59, 130, 246, 0.26)', logo: 'digipay.svg' },

  // Compound bank names first
  { test: /توسعه\s*صادرات|edbi/i, label: 'توسعه ص', bg: 'linear-gradient(135deg, #0284c7 0%, #0369a1 100%)', shadow: 'rgba(2, 132, 199, 0.26)', logo: 'tosee-saderat.svg' },
  { test: /توسعه\s*تعاون/i, label: 'توسعه ت', bg: 'linear-gradient(135deg, #0d9488 0%, #115e59 100%)', shadow: 'rgba(13, 148, 136, 0.26)', logo: 'tosee-taavon.svg' },
  { test: /مهر\s*اقتصاد/i, label: 'مهر ا', bg: 'linear-gradient(135deg, #16a34a 0%, #166534 100%)', shadow: 'rgba(22, 163, 74, 0.26)', logo: 'mehr-eghtesad.svg' },
  { test: /مهر\s*ایران|mehr/i, label: 'مهر', bg: 'linear-gradient(135deg, #10b981 0%, #047857 100%)', shadow: 'rgba(16, 185, 129, 0.26)', logo: 'mehr-iran.svg' },
  { test: /ایران\s*زمین/i, label: 'ایران‌ز', bg: 'linear-gradient(135deg, #65a30d 0%, #3f6212 100%)', shadow: 'rgba(101, 163, 13, 0.26)', logo: 'iran-zamin.svg' },
  { test: /ایران\s*ونزوئلا/i, label: 'ونزوئلا', bg: 'linear-gradient(135deg, #334155 0%, #1e293b 100%)', shadow: 'rgba(51, 65, 85, 0.26)', logo: 'iran-venezuela.svg' },
  { test: /صنعت\s*و?\s*معدن/i, label: 'صنعت', bg: 'linear-gradient(135deg, #475569 0%, #334155 100%)', shadow: 'rgba(71, 85, 105, 0.26)', logo: 'sanat-madan.svg' },
  { test: /اقتصاد\s*نوین|enbank/i, label: 'نوین', bg: 'linear-gradient(135deg, #8b5cf6 0%, #5b21b6 100%)', shadow: 'rgba(139, 92, 246, 0.26)', logo: 'eghtesad-novin.svg' },
  { test: /پست\s*بانک/i, label: 'پست', bg: 'linear-gradient(135deg, #10b981 0%, #047857 100%)', shadow: 'rgba(16, 185, 129, 0.26)', logo: 'post.svg' },
  { test: /خاور\s*میانه/i, label: 'خاورم', bg: 'linear-gradient(135deg, #b45309 0%, #78350f 100%)', shadow: 'rgba(180, 83, 9, 0.26)', logo: 'khavar-mianeh.svg' },
  { test: /مرکزی/i, label: 'مرکزی', bg: 'linear-gradient(135deg, #0f172a 0%, #020617 100%)', shadow: 'rgba(15, 23, 42, 0.26)', logo: 'markazi.svg' },

  // Merged into Sepah (keep distinct logos!)
  { test: /انصار|ansar/i, label: 'انصار', bg: 'linear-gradient(135deg, #f59e0b 0%, #b45309 100%)', shadow: 'rgba(245, 158, 11, 0.26)', logo: 'ansar.svg' },
  { test: /قوامین|ghavamin/i, label: 'قوامین', bg: 'linear-gradient(135deg, #16a34a 0%, #15803d 100%)', shadow: 'rgba(22, 163, 74, 0.26)', logo: 'ghavamin.svg' },
  { test: /حکمت|hekmat/i, label: 'حکمت', bg: 'linear-gradient(135deg, #374151 0%, #111827 100%)', shadow: 'rgba(55, 65, 81, 0.26)', logo: 'hekmat.svg' },
  { test: /کوثر|kosar/i, label: 'کوثر', bg: 'linear-gradient(135deg, #4338ca 0%, #312e81 100%)', shadow: 'rgba(67, 56, 202, 0.26)', logo: 'kosar.svg' },

  // Major Iranian banks
  { test: /ملت|mellat/i, label: 'ملت', bg: 'linear-gradient(135deg, #ef4444 0%, #b91c1c 100%)', shadow: 'rgba(239, 68, 68, 0.26)', logo: 'mellat.svg' },
  { test: /رفاه|refah/i, label: 'رفاه', bg: 'linear-gradient(135deg, #1d4ed8 0%, #1e3a8a 100%)', shadow: 'rgba(29, 78, 216, 0.26)', logo: 'refah.svg' },
  { test: /رسالت|resalat/i, label: 'رسالت', bg: 'linear-gradient(135deg, #06b6d4 0%, #0284c7 100%)', shadow: 'rgba(6, 182, 212, 0.26)', logo: 'resalat.svg' },
  { test: /سپه|sepah/i, label: 'سپه', bg: 'linear-gradient(135deg, #f59e0b 0%, #b45309 100%)', shadow: 'rgba(245, 158, 11, 0.26)', logo: 'sepah.svg' },
  { test: /ملی|melli|بام/i, label: 'ملی', bg: 'linear-gradient(135deg, #2563eb 0%, #172554 100%)', shadow: 'rgba(37, 99, 235, 0.26)', logo: 'melli.svg' },
  { test: /شهر|shahr/i, label: 'شهر', bg: 'linear-gradient(135deg, #f43f5e 0%, #be123c 100%)', shadow: 'rgba(244, 63, 94, 0.26)', logo: 'shahr.svg' },
  { test: /صادرات|saderat/i, label: 'صادرات', bg: 'linear-gradient(135deg, #059669 0%, #065f46 100%)', shadow: 'rgba(5, 150, 105, 0.26)', logo: 'saderat.svg' },
  { test: /تجارت|tejarat/i, label: 'تجارت', bg: 'linear-gradient(135deg, #0284c7 0%, #1e40af 100%)', shadow: 'rgba(2, 132, 199, 0.26)', logo: 'tejarat.svg' },
  { test: /سامان|saman/i, label: 'سامان', bg: 'linear-gradient(135deg, #38bdf8 0%, #1d4ed8 100%)', shadow: 'rgba(56, 189, 248, 0.26)', logo: 'saman.svg' },
  { test: /کشاورزی|keshavarzi/i, label: 'کشا', bg: 'linear-gradient(135deg, #22c55e 0%, #15803d 100%)', shadow: 'rgba(34, 197, 94, 0.26)', logo: 'keshavarzi.svg' },
  { test: /مسکن|maskan/i, label: 'مسکن', bg: 'linear-gradient(135deg, #fb923c 0%, #c2410c 100%)', shadow: 'rgba(249, 115, 22, 0.26)', logo: 'maskan.svg' },
  { test: /پاسارگاد|pasargad|ویپاد/i, label: 'پاسار', bg: 'linear-gradient(135deg, #eab308 0%, #a16207 100%)', shadow: 'rgba(234, 179, 8, 0.26)', logo: 'pasargad.svg' },
  { test: /پارسیان|parsian/i, label: 'پارسی', bg: 'linear-gradient(135deg, #dc2626 0%, #7f1d1d 100%)', shadow: 'rgba(220, 38, 38, 0.26)', logo: 'parsian.svg' },
  { test: /آینده|ayandeh/i, label: 'آینده', bg: 'linear-gradient(135deg, #d97706 0%, #78350f 100%)', shadow: 'rgba(217, 119, 6, 0.26)', logo: 'ayandeh.svg' },
  { test: /سینا|sina/i, label: 'سینا', bg: 'linear-gradient(135deg, #14b8a6 0%, #0f766e 100%)', shadow: 'rgba(20, 184, 166, 0.26)', logo: 'sina.svg' },
  { test: /گردشگری/i, label: 'گردش', bg: 'linear-gradient(135deg, #6366f1 0%, #3730a3 100%)', shadow: 'rgba(99, 102, 241, 0.26)', logo: 'gardeshgari.svg' },
  { test: /کارآفرین|karafarin/i, label: 'کارآفرین', bg: 'linear-gradient(135deg, #059669 0%, #065f46 100%)', shadow: 'rgba(5, 150, 105, 0.26)', logo: 'karafarin.svg' },
  { test: /سرمایه|sarmayeh/i, label: 'سرمایه', bg: 'linear-gradient(135deg, #6b7280 0%, #374151 100%)', shadow: 'rgba(107, 114, 128, 0.26)', logo: 'sarmayeh.svg' },
  { test: /ملل|melall/i, label: 'ملل', bg: 'linear-gradient(135deg, #0284c7 0%, #075985 100%)', shadow: 'rgba(2, 132, 199, 0.26)', logo: 'melall.svg' },
  { test: /نور\b|noor/i, label: 'نور', bg: 'linear-gradient(135deg, #0d9488 0%, #115e59 100%)', shadow: 'rgba(13, 148, 136, 0.26)', logo: 'noor.svg' },
  { test: /کاسپین|caspian/i, label: 'کاسپین', bg: 'linear-gradient(135deg, #0369a1 0%, #0c4a6e 100%)', shadow: 'rgba(3, 105, 161, 0.26)', logo: 'caspian.svg' },
  { test: /دی\b|day/i, label: 'دی', bg: 'linear-gradient(135deg, #fbbf24 0%, #d97706 100%)', shadow: 'rgba(251, 191, 36, 0.26)', logo: 'dey.svg' },

  // Other wallets & asset categories without bundled SVG
  { test: /تپسی|tapsi/i, label: 'تپسی', bg: 'linear-gradient(135deg, #f97316 0%, #ea580c 100%)', shadow: 'rgba(249, 115, 22, 0.30)' },
  { test: /تارا|tara/i, label: 'تارا', bg: 'linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)', shadow: 'rgba(139, 92, 246, 0.30)' },
  { test: /هوده|hoodeh/i, label: 'هوده', bg: 'linear-gradient(135deg, #06b6d4 0%, #0e7490 100%)', shadow: 'rgba(6, 182, 212, 0.30)' },
  { test: /ازکی|azki/i, label: 'ازکی', bg: 'linear-gradient(135deg, #2563eb 0%, #4338ca 100%)', shadow: 'rgba(37, 99, 235, 0.30)' },
  { test: /طلا|gold|زر/i, label: 'طلا', bg: 'linear-gradient(135deg, #f59e0b 0%, #b45309 100%)', shadow: 'rgba(245, 158, 11, 0.30)' },
  { test: /صندوق|بورس|سهام/i, label: 'سرمایه', bg: 'linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)', shadow: 'rgba(139, 92, 246, 0.30)' },
]

export function resolveBankLogoUrl(bankName: string): string | undefined {
  if (!bankName) return undefined
  for (const m of BANK_MATCHERS) {
    if (m.test.test(bankName) && m.logo) {
      return bankLogoUrl(m.logo)
    }
  }
  return undefined
}

export function getAccountVisual(account: Account): AccountVisual {
  const name = account.name || ''
  const cls = account.classification ?? 'cash'

  if (account.type === 'cash' || /کیف\s*پول|نقدی?\b/.test(name)) {
    return {
      label: 'نقد',
      bg: 'linear-gradient(135deg, #10b981 0%, #0d9488 100%)',
      shadow: 'rgba(16, 185, 129, 0.30)',
      kind: 'wallet',
    }
  }

  for (const m of BANK_MATCHERS) {
    if (m.test.test(name)) {
      return {
        label: m.label,
        bg: m.bg,
        shadow: m.shadow,
        logoSrc: m.logo ? bankLogoUrl(m.logo) : undefined,
        kind: cls === 'credit' ? 'credit' : cls === 'investment' ? 'investment' : 'bank',
      }
    }
  }

  const trimmed = name.replace(/^(بانک|حساب|کارت|صندوق)\s+/, '').trim()
  const fallbackLabel = trimmed.slice(0, 2) || (cls === 'credit' ? 'اعت' : cls === 'investment' ? 'سرم' : 'بن')

  if (cls === 'credit') {
    return {
      label: fallbackLabel,
      bg: 'linear-gradient(135deg, #3b82f6 0%, #0284c7 100%)',
      shadow: 'rgba(59, 130, 246, 0.30)',
      kind: 'credit',
    }
  }
  if (cls === 'investment') {
    return {
      label: fallbackLabel,
      bg: 'linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)',
      shadow: 'rgba(139, 92, 246, 0.30)',
      kind: 'investment',
    }
  }
  return {
    label: fallbackLabel,
    bg: 'linear-gradient(135deg, #0d9488 0%, #0f766e 100%)',
    shadow: 'rgba(13, 148, 136, 0.28)',
    kind: 'bank',
  }
}
