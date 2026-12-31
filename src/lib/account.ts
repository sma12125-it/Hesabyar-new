import * as db from '../db/db'
import { showConfirm } from '../components/ConfirmModal'
import {
  getActiveAccountId,
  getActiveAccountRecord,
  removeAccountFromRegistry,
  setActiveAccountId,
  updateAccountPasswordInRegistry,
  verifyRecordPassword,
} from './accountRegistry'
import { clearCloudDirty, isOnlineSyncEnabled, loadSession, saveSession, signOutCloud, withoutSync } from './sync'

const VERIFIER = 'hy-account-verifier'
let rememberedPassword = ''

export function rememberAccountPassword(password: string) {
  rememberedPassword = password
}

export function rememberedAccountPassword() {
  return rememberedPassword
}

export function generateRecoveryCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  const raw = [...bytes].map((byte) => alphabet[byte % alphabet.length]).join('')
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`
}

async function digest(value: string, salt: string) {
  const bytes = new TextEncoder().encode(`${salt}:${value}`)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function savePasswordVerifier(email: string, password: string) {
  const activeId = getActiveAccountId()
  if (activeId) {
    await updateAccountPasswordInRegistry(activeId, password)
  }
  // Keep legacy verifier updated only for legacy single-account migration compatibility.
  const active = getActiveAccountRecord()
  if (!active || active.dbName === 'hesabyar') {
    const salt = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
    const hash = await digest(password, salt)
    localStorage.setItem(VERIFIER, JSON.stringify({ email, salt, hash }))
  }
  rememberAccountPassword(password)
}

export async function checkPasswordVerifier(password: string): Promise<boolean> {
  const active = getActiveAccountRecord()
  if (active?.hash && active?.salt) {
    return verifyRecordPassword(active, password)
  }
  try {
    const saved = JSON.parse(localStorage.getItem(VERIFIER) || '') as { salt?: string; hash?: string }
    if (!saved.salt || !saved.hash) return false
    return (await digest(password, saved.salt)) === saved.hash
  } catch {
    return false
  }
}

export function hasPasswordVerifier(): boolean {
  const active = getActiveAccountRecord()
  if (active?.hash && active?.salt) return true
  try {
    const raw = localStorage.getItem(VERIFIER)
    if (!raw) return false
    const saved = JSON.parse(raw) as { salt?: string; hash?: string }
    return Boolean(saved?.salt && saved?.hash)
  } catch {
    return false
  }
}

export function getLocalAccountEmail(): string {
  const active = getActiveAccountRecord()
  if (active?.email) return active.email
  try {
    const saved = JSON.parse(localStorage.getItem(VERIFIER) || '') as { email?: string }
    return typeof saved?.email === 'string' ? saved.email : ''
  } catch {
    return ''
  }
}

/**
 * Push pending changes before signing out of a cloud-synced account.
 * Returns false when the user chose to stay signed in because the push failed.
 */
async function flushBeforeSignOut(): Promise<boolean> {
  if (!isOnlineSyncEnabled() || !loadSession()) return true
  const { backupNow, syncNow, syncReady } = await import('./cloudSync')
  if (!syncReady()) return true
  try {
    await backupNow('پیش از خروج از حساب')
  } catch {
    // backup failure must not block sign-out decisions below
  }
  let problem = ''
  try {
    const result = await Promise.race([
      syncNow({ force: true }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('ارسال به ابر طول کشید')), 20000)),
    ])
    if (result.status === 'blocked') problem = 'نسخهٔ ابر با این دستگاه اختلاف زیادی دارد و ادغام نشد'
  } catch (err) {
    problem = err instanceof Error ? err.message : 'ارسال به ابر ناموفق بود'
  }
  if (!problem) return true
  return showConfirm({
    title: 'خروج بدون همگام‌سازی کامل',
    message: `تغییرات این دستگاه به ابر نرسید (${problem}). اطلاعات شما همچنان در دیتابیس اختصاصی همین دستگاه محفوظ است. باز هم خارج می‌شوید؟`,
    confirmLabel: 'خروج از حساب',
    tone: 'danger',
  })
}

/**
 * Signs out to the login screen WITHOUT deleting any account's isolated local database
 * or password verifier. This guarantees Account A's data stays safely locked in Account A's
 * own database while Account B can sign up or sign in cleanly on the same device.
 */
export async function logoutCompletely() {
  if (!(await flushBeforeSignOut())) return
  try {
    await withoutSync(async () => {
      if (loadSession()) {
        await signOutCloud('local')
      }
      saveSession(null)
      setActiveAccountId(null)
      rememberedPassword = ''
      sessionStorage.removeItem('hy-device')
      sessionStorage.removeItem('hy-app-open')
      sessionStorage.removeItem('hy-just-entered')
      db.resetDbConnection()
    })
  } finally {
    window.location.reload()
  }
}

/**
 * Permanently erases ONLY the currently active account's local database from this device.
 * Other accounts on the same device remain completely untouched.
 */
export async function deleteCurrentAccountLocalData() {
  const active = getActiveAccountRecord()
  if (!active) return
  try {
    await withoutSync(async () => {
      clearCloudDirty()
      if (loadSession()) {
        await signOutCloud('local')
      }
      await db.deleteDatabaseByName(active.dbName)
      const suffix = `::${active.id}`
      for (let i = localStorage.length - 1; i >= 0; i -= 1) {
        const key = localStorage.key(i)
        if (key && key.endsWith(suffix)) localStorage.removeItem(key)
      }
      if (active.dbName === 'hesabyar') {
        localStorage.removeItem(VERIFIER)
      }
      removeAccountFromRegistry(active.id)
      saveSession(null)
      rememberedPassword = ''
      sessionStorage.removeItem('hy-device')
      sessionStorage.removeItem('hy-app-open')
      sessionStorage.removeItem('hy-just-entered')
      db.resetDbConnection()
    })
  } finally {
    window.location.reload()
  }
}

export function hasCloudAccount() {
  return Boolean(loadSession())
}
