import * as db from '../db/db'
import { showConfirm } from '../components/ConfirmModal'
import { clearLock } from './applock'
import { clearCloudDirty, loadSession, saveSession, signOutCloud, withoutSync } from './sync'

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
  const salt = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
  const hash = await digest(password, salt)
  localStorage.setItem(VERIFIER, JSON.stringify({ email, salt, hash }))
  rememberAccountPassword(password)
}

export async function checkPasswordVerifier(password: string): Promise<boolean> {
  try {
    const saved = JSON.parse(localStorage.getItem(VERIFIER) || '') as { salt?: string; hash?: string }
    if (!saved.salt || !saved.hash) return false
    return (await digest(password, saved.salt)) === saved.hash
  } catch {
    return false
  }
}

export function hasPasswordVerifier(): boolean {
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
  try {
    const saved = JSON.parse(localStorage.getItem(VERIFIER) || '') as { email?: string }
    return typeof saved?.email === 'string' ? saved.email : ''
  } catch {
    return ''
  }
}

const PER_USER_LOCAL_KEYS = [
  'hy-cloud-seen',
  'hy-cloud-dirty',
  'hy-online-sync-enabled',
  'hy-show-security-onboarding',
  'hy-last-sync-status',
  VERIFIER,
  'hy_accounts_manual_order',
  'hy_cards_manual_order',
  'hy_plans_manual_order',
  'hy_debts_manual_order',
  'hy_cheques_manual_order',
  'hy-goal-markets',
  'hy-inv-markets',
  'hy-profile-dirty',
]

function clearAccountResidue() {
  clearCloudDirty()
  for (const key of PER_USER_LOCAL_KEYS) localStorage.removeItem(key)
  for (let i = localStorage.length - 1; i >= 0; i -= 1) {
    const key = localStorage.key(i)
    if (key?.startsWith('hy-share-seen:')) localStorage.removeItem(key)
  }
  clearLock()
  saveSession(null)
  rememberedPassword = ''
  sessionStorage.removeItem('hy-device')
}

/**
 * Push pending changes before the device is cleared. Returns false when the user chose
 * to stay signed in because the push failed. A backup is always kept on the device.
 */
async function flushBeforeSignOut(): Promise<boolean> {
  const { backupNow, syncNow, syncReady } = await import('./cloudSync')
  if (!syncReady()) return true
  try {
    await backupNow('پیش از خروج از حساب')
  } catch {
    // backup failure must not block sign-out decisions below
  }
  if (!loadSession()) return true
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
    message: `تغییرات این دستگاه به ابر نرسید (${problem}). یک نسخهٔ پشتیبان روی همین دستگاه نگه داشته شد و پس از ورود دوباره از «تنظیمات › پشتیبان‌گیری» قابل بازگردانی است. باز هم خارج می‌شوید؟`,
    confirmLabel: 'خروج از حساب',
    tone: 'danger',
  })
}

export async function logoutCompletely() {
  if (!(await flushBeforeSignOut())) return
  try {
    await withoutSync(async () => {
      await signOutCloud('local')
      clearAccountResidue()
      try {
        await db.clearAllData()
      } catch {
        // A busy database must not keep the previous account on this device.
      }
    })
  } finally {
    window.location.reload()
  }
}

export function hasCloudAccount() {
  return Boolean(loadSession())
}
