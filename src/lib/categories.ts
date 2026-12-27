import type { Category, Transaction } from '../types'

export const INSTALLMENT_CATEGORY_ID = 'installments' as const

export const CATEGORIES: Category[] = [
  { id: 'food', name: 'خوراک و سوپرمارکت', icon: '🛒', kind: 'expense' },
  { id: 'transport', name: 'حمل‌ونقل', icon: '⛽', kind: 'expense' },
  { id: 'bills', name: 'قبوض', icon: '🧾', kind: 'expense' },
  { id: 'shopping', name: 'خرید', icon: '🛍️', kind: 'expense' },
  { id: 'health', name: 'سلامت', icon: '💊', kind: 'expense' },
  { id: INSTALLMENT_CATEGORY_ID, name: 'اقساط', icon: '📅', kind: 'expense' },
  { id: 'other-exp', name: 'سایر', icon: '📦', kind: 'expense' },
  { id: 'salary', name: 'حقوق', icon: '💼', kind: 'income' },
  { id: 'gift', name: 'هدیه', icon: '🎁', kind: 'income' },
  { id: 'sale', name: 'فروش', icon: '🏷️', kind: 'income' },
  { id: 'other-inc', name: 'سایر', icon: '💰', kind: 'income' },
  { id: 'transfer', name: 'انتقال', icon: '⇄', kind: 'transfer' },
]

/** Builtins that must never be deleted. «اقساط» and both «سایر» plus every system default. */
export const PROTECTED_CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id))

/** Builtins that must never be deleted (fallback categories and transfer). */
export const NON_DELETABLE_CATEGORY_IDS = new Set(['other-exp', 'other-inc', 'transfer'])

export const OTHER_CATEGORY_ID = {
  expense: 'other-exp',
  income: 'other-inc',
} as const

export function isProtectedCategory(id: string): boolean {
  return PROTECTED_CATEGORY_IDS.has(id)
}

export function canRenameCategory(id: string): boolean {
  return id !== 'transfer'
}

export function canDeleteCategory(id: string): boolean {
  return !NON_DELETABLE_CATEGORY_IDS.has(id)
}

export function categoriesFor(kind: 'expense' | 'income', custom: Category[] = []): Category[] {
  const overrideById = new Map<string, Category>()
  for (const item of custom) {
    if (item && item.kind === kind) overrideById.set(item.id, item)
  }
  const builtIns = CATEGORIES.filter((c) => c.kind === kind)
    .map((c) => {
      const ov = overrideById.get(c.id)
      if (!ov) return c
      if (ov.hidden) return null
      return { ...c, ...ov, kind: c.kind }
    })
    .filter((c): c is Category => c !== null)
  const extras = custom.filter(
    (c) => c && c.kind === kind && !isProtectedCategory(c.id) && !c.hidden,
  )
  return [...builtIns, ...extras]
}

export function getCategory(id: string, custom: Category[] = []): Category | undefined {
  const override = custom.find((c) => c.id === id)
  const builtIn = CATEGORIES.find((c) => c.id === id)
  if (override && builtIn) return { ...builtIn, ...override, kind: builtIn.kind }
  return override ?? builtIn
}

export function fallbackCategoryId(kind: 'expense' | 'income'): string {
  return OTHER_CATEGORY_ID[kind]
}

export function validateCategoryName(name: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'نام دسته الزامی است'
  if (trimmed.length > 24) return 'نام دسته خیلی طولانی است'
  return null
}

export function transactionsAfterCategoryDelete(
  transactions: Transaction[],
  categoryId: string,
  kind: 'expense' | 'income',
): Transaction[] {
  const fallback = fallbackCategoryId(kind)
  return transactions.map((tx) => (tx.categoryId === categoryId ? { ...tx, categoryId: fallback } : tx))
}

export function accountIcon(type: 'cash' | 'bank', name: string): string {
  if (type === 'cash') return '💵'
  if (name.includes('پس‌انداز') || name.includes('مسکن')) return '🏠'
  return '🏦'
}
