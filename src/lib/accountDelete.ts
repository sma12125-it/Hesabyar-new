import * as db from '../db/db'
import { checkPasswordVerifier, hasPasswordVerifier } from './account'
import {
  DEMO_ACCOUNT_ID,
  getAccountByEmail,
  getAccountById,
  getActiveAccountId,
  getActiveAccountRecord,
  removeAccountFromRegistry,
  setActiveAccountId,
} from './accountRegistry'
import { ensureSession, loadSession, saveSession, setOnlineSyncEnabled, signOutCloud } from './sync'

const DELETION_NOTICE_KEY = 'hy-account-deleted-notice'

export function setAccountDeletedNotice(message: string) {
  try {
    sessionStorage.setItem(DELETION_NOTICE_KEY, message)
  } catch {
    // ignore storage errors
  }
}

export function takeAccountDeletedNotice(): string | null {
  try {
    const val = sessionStorage.getItem(DELETION_NOTICE_KEY)
    if (val) sessionStorage.removeItem(DELETION_NOTICE_KEY)
    return val
  } catch {
    return null
  }
}

let peekedDeleteToken: string | null | undefined

export function takeDeletionTokenFromUrl(): string | null {
  if (peekedDeleteToken !== undefined) return peekedDeleteToken
  if (typeof window === 'undefined') return null
  const query = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const token = (query.get('deleteAccountToken') || hash.get('deleteAccountToken') || '').trim()
  peekedDeleteToken = token || null
  return peekedDeleteToken
}

export function clearDeletionTokenFromUrl() {
  peekedDeleteToken = null
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  if (!url.searchParams.has('deleteAccountToken') && !url.hash.includes('deleteAccountToken')) return
  url.searchParams.delete('deleteAccountToken')
  let nextHash = url.hash
  if (nextHash.includes('deleteAccountToken')) {
    const hashParams = new URLSearchParams(nextHash.replace(/^#/, ''))
    hashParams.delete('deleteAccountToken')
    const str = hashParams.toString()
    nextHash = str ? `#${str}` : ''
  }
  window.history.replaceState(null, '', `${url.pathname}${url.search}${nextHash}`)
}

function deleteIndexedDbByName(dbName: string): Promise<void> {
  return new Promise((resolve) => {
    if (!dbName || typeof indexedDB === 'undefined') {
      resolve()
      return
    }
    try {
      const req = indexedDB.deleteDatabase(dbName)
      req.onsuccess = () => resolve()
      req.onerror = () => resolve()
      req.onblocked = () => resolve()
    } catch {
      resolve()
    }
  })
}

const LEGACY_SCOPED_BASES = [
  'hy-online-sync-enabled',
  'hy-cloud-dirty',
  'hy-cloud-seen',
  'hy-last-sync-status',
  'hy-sync-blocked',
  'hy-show-security-onboarding',
  'hy-lock',
  'hy-profile',
  'hy-page-guides-enabled',
  'hy-page-guides-seen',
  'hy-home-widgets',
  'hy-dashboard-config',
  'hy-theme',
  'hy-currency-unit',
  'hy-account-verifier',
]

/**
 * Permanently removes ONLY the specified account's local IndexedDB database,
 * scoped localStorage keys, and registry record.
 */
export async function purgeLocalAccountData(accountId: string): Promise<void> {
  if (!accountId || accountId === DEMO_ACCOUNT_ID) return
  const record = getAccountById(accountId)
  const isLegacyDb = record?.dbName === 'hesabyar'

  if (getActiveAccountId() === accountId) {
    try {
      setOnlineSyncEnabled(false)
    } catch {
      // ignore
    }
    db.resetDbConnection()
  }

  if (record?.dbName) {
    await deleteIndexedDbByName(record.dbName)
  }

  if (typeof localStorage !== 'undefined') {
    const suffix = `::${accountId}`
    const keysToRemove: string[] = []
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (!key) continue
      if (key.endsWith(suffix)) {
        keysToRemove.push(key)
      } else if (isLegacyDb && LEGACY_SCOPED_BASES.includes(key)) {
        keysToRemove.push(key)
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key)
    }
  }

  removeAccountFromRegistry(accountId)

  const currentSession = loadSession()
  if (currentSession && currentSession.userId === accountId) {
    await signOutCloud('local').catch(() => undefined)
    saveSession(null)
  }
  if (getActiveAccountId() === accountId) {
    setActiveAccountId(null)
  }
}

export async function deleteLocalAccountWithPassword(password: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const activeId = getActiveAccountId()
  if (!activeId || activeId === DEMO_ACCOUNT_ID) {
    return { ok: false, error: 'حالت دمو قابل حذف دائمی نیست.' }
  }

  if (hasPasswordVerifier()) {
    if (!password) {
      return { ok: false, error: 'لطفاً رمز عبور ورود خود را وارد کنید.' }
    }
    const valid = await checkPasswordVerifier(password)
    if (!valid) {
      return { ok: false, error: 'رمز عبور واردشده نادرست است.' }
    }
  }

  await purgeLocalAccountData(activeId)
  setAccountDeletedNotice('حساب کاربری محلی و تمام اطلاعات آن از این دستگاه حذف شد.')
  return { ok: true }
}

function readErrorMessage(json: Record<string, unknown>, res: Response, fallback: string): string {
  if (typeof json.error === 'string' && json.error.trim()) return json.error
  const ct = (res.headers.get('content-type') || '').toLowerCase()
  if (res.status === 404 || res.status === 405 || !ct.includes('application/json')) {
    return 'سرویس حذف آنلاین روی این آدرس در دسترس نیست. لطفاً برنامه را از آدرس اصلی سرور باز کنید.'
  }
  return `${fallback} (کد ${res.status})`
}

export async function requestOnlineAccountDeletion(): Promise<
  | { ok: true; maskedEmail: string; expiresInSec: number; senderEmail: string }
  | { ok: false; error: string }
> {
  const active = await ensureSession()
  if (!active?.accessToken) {
    return { ok: false, error: 'نشست ابری معتبر نیست. لطفاً دوباره وارد حساب خود شوید.' }
  }
  try {
    const res = await fetch('/api/v1/auth/delete-account/request', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${active.accessToken}`,
      },
      body: JSON.stringify({
        appOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
      }),
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok || json.success !== true) {
      return {
        ok: false,
        error: readErrorMessage(json, res, 'ارسال ایمیل تأیید حذف حساب انجام نشد'),
      }
    }
    return {
      ok: true,
      maskedEmail: String(json.maskedEmail || active.email),
      expiresInSec: Number(json.expiresInSec || 1800),
      senderEmail: String(json.senderEmail || 'sma12125@gmail.com'),
    }
  } catch {
    return { ok: false, error: 'اتصال به سرور برای ارسال ایمیل تأیید برقرار نشد.' }
  }
}

export async function inspectDeletionToken(token: string): Promise<
  | { ok: true; email: string; expiresAt: number }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch('/api/v1/auth/delete-account/inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok || json.success !== true || typeof json.email !== 'string') {
      return {
        ok: false,
        error: readErrorMessage(json, res, 'لینک تأیید حذف حساب نامعتبر یا منقضی است'),
      }
    }
    return {
      ok: true,
      email: json.email,
      expiresAt: Number(json.expiresAt || 0),
    }
  } catch {
    return { ok: false, error: 'اتصال به سرور برای بررسی لینک حذف برقرار نشد.' }
  }
}

export async function confirmOnlineAccountDeletion(token: string): Promise<
  | { ok: true; userId: string; email: string }
  | { ok: false; error: string }
> {
  try {
    const res = await fetch('/api/v1/auth/delete-account/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
    if (!res.ok || json.success !== true) {
      return {
        ok: false,
        error: readErrorMessage(json, res, 'حذف دائمی حساب کاربری انجام نشد'),
      }
    }
    const userId = String(json.userId || '')
    const email = String(json.email || '')

    // Clean up matching local database on this device if present
    const matchingById = userId ? getAccountById(userId) : null
    const matchingByEmail = !matchingById && email ? getAccountByEmail(email) : null
    const targetId = matchingById?.id || matchingByEmail?.id
    if (targetId) {
      await purgeLocalAccountData(targetId)
    } else if (loadSession()?.userId === userId) {
      saveSession(null)
      const activeRec = getActiveAccountRecord()
      if (activeRec && activeRec.id === userId) {
        await purgeLocalAccountData(activeRec.id)
      }
    }

    setAccountDeletedNotice('حساب کاربری ابری و اطلاعات آن به‌طور دائمی حذف شدند.')
    return { ok: true, userId, email }
  } catch {
    return { ok: false, error: 'اتصال به سرور هنگام تأیید حذف حساب برقرار نشد.' }
  }
}
