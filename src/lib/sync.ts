import { scopedKey } from './accountRegistry'
import { getSupabaseSettings } from './supabaseClient'

export interface CloudSession {
  accessToken: string
  refreshToken?: string
  expiresAt?: number
  userId: string
  email: string
}

export interface CloudSnapshot<T> {
  updatedAt: number
  data: T
  supabaseUpdatedAt?: number | null
  serverUpdatedAt?: number | null
  source?: 'supabase' | 'server' | 'merged'
  targetsDiffer?: boolean
  supabaseOnlyMissingMirror?: boolean
}

export interface SyncStatusRecord {
  lastSyncAt?: number
  lastMirrorAt?: number
  mirrorOk?: boolean
  supabaseOk?: boolean
  lastError?: string
  mirrorError?: string
  supabaseError?: string
}

const SESSION_KEY = 'hy-cloud-session'
export const ONLINE_SYNC_KEY = 'hy-online-sync-enabled'
export const SECURITY_ONBOARDING_KEY = 'hy-show-security-onboarding'
const SYNC_STATUS_KEY = 'hy-last-sync-status'

export function isOnlineSyncEnabled(): boolean {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false
  const raw = localStorage.getItem(scopedKey(ONLINE_SYNC_KEY))
  if (raw === '0') return false
  if (raw === '1') return true
  return Boolean(loadSession())
}

export function setOnlineSyncEnabled(enabled: boolean): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
  localStorage.setItem(scopedKey(ONLINE_SYNC_KEY), enabled ? '1' : '0')
  window.dispatchEvent(new Event('hy-online-sync-changed'))
}

export function shouldShowSecurityOnboarding(): boolean {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false
  return localStorage.getItem(scopedKey(SECURITY_ONBOARDING_KEY)) === '1'
}

export function setShowSecurityOnboarding(show: boolean): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
  const key = scopedKey(SECURITY_ONBOARDING_KEY)
  if (show) localStorage.setItem(key, '1')
  else localStorage.removeItem(key)
}

export function getLastSyncStatus(): SyncStatusRecord {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(scopedKey(SYNC_STATUS_KEY))
    return raw ? (JSON.parse(raw) as SyncStatusRecord) : {}
  } catch {
    return {}
  }
}

export function updateLastSyncStatus(patch: SyncStatusRecord): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
  try {
    const prev = getLastSyncStatus()
    localStorage.setItem(scopedKey(SYNC_STATUS_KEY), JSON.stringify({ ...prev, ...patch }))
    window.dispatchEvent(new Event('hy-sync-status-changed'))
  } catch {
    // ignore storage quota errors
  }
}

export function supabaseConfig(): { url: string; key: string } {
  const settings = getSupabaseSettings()
  return { url: settings.url, key: settings.anonKey }
}

export function loadSession(): CloudSession | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CloudSession
    if (!parsed?.accessToken || !parsed.userId || parsed.accessToken === 'server_cloud_sync_token') return null
    return parsed
  } catch {
    return null
  }
}

export function saveSession(session: CloudSession | null) {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
  if (!session) localStorage.removeItem(SESSION_KEY)
  else localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  window.dispatchEvent(new Event('hy-cloud-session'))
}

const listeners = new Set<() => void>()
let mute = 0

export function onLocalChange(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function notifyLocalChange() {
  if (mute > 0 || !isOnlineSyncEnabled()) return
  localStorage.setItem(scopedKey('hy-cloud-dirty'), '1')
  listeners.forEach((listener) => listener())
}

export async function withoutSync<T>(run: () => Promise<T>): Promise<T> {
  mute += 1
  try {
    return await run()
  } finally {
    mute -= 1
  }
}

export function cloudDirty() {
  return localStorage.getItem(scopedKey('hy-cloud-dirty')) === '1'
}

export function clearCloudDirty() {
  localStorage.removeItem(scopedKey('hy-cloud-dirty'))
}

export function notifyUser(message: string) {
  window.dispatchEvent(new CustomEvent('hy-notice', { detail: { message } }))
}

export async function ensureSession(): Promise<CloudSession | null> {
  const session = loadSession()
  if (!session) return null

  if (session.refreshToken && session.expiresAt && session.expiresAt * 1000 - Date.now() > 60_000) {
    return session
  }

  if (!session.refreshToken) return session
  return (await refreshWithToken(session)) ?? session
}

/** Ask Supabase for a new access token even when the stored one has not expired yet. */
export async function refreshSessionNow(): Promise<CloudSession | null> {
  const session = loadSession()
  if (!session) return null
  if (!session.refreshToken) return session
  return (await refreshWithToken(session)) ?? session
}

async function refreshWithToken(session: CloudSession): Promise<CloudSession | null> {
  const cfg = supabaseConfig()
  try {
    const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refreshToken }),
    })
    const json = await readJson(res)
    const accessToken = typeof json.access_token === 'string' ? json.access_token : ''
    if (res.ok && accessToken) {
      const next: CloudSession = {
        ...session,
        accessToken,
        refreshToken: typeof json.refresh_token === 'string' ? json.refresh_token : session.refreshToken,
        expiresAt: expiryFrom(json, session.expiresAt),
      }
      saveSession(next)
      return next
    }
  } catch {
    // Keep this account. A failed refresh must not sign in as someone else.
  }
  return null
}

/** Revoke this device's Supabase session. Local scope leaves the account's other devices signed in. */
export async function signOutCloud(scope: 'local' | 'global' = 'local'): Promise<void> {
  const session = loadSession()
  const cfg = supabaseConfig()
  const token = session?.accessToken
  if (token) {
    try {
      await fetch(`${cfg.url}/auth/v1/logout?scope=${scope}`, {
        method: 'POST',
        headers: {
          apikey: cfg.key,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      })
    } catch {
      // Offline sign-out still clears this device.
    }
  }
  try {
    const { getSupabaseClient } = await import('./supabaseClient')
    await getSupabaseClient().auth.signOut({ scope })
  } catch {
    // The stored client session is removed below even if the call fails.
  }
  clearSupabaseAuthStorage()
}

function clearSupabaseAuthStorage() {
  if (typeof localStorage === 'undefined') return
  const keys: string[] = []
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i)
    if (key && key.startsWith('sb-') && key.includes('auth')) keys.push(key)
  }
  for (const key of keys) localStorage.removeItem(key)
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text()
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    throw new Error('پاسخ ابر نامعتبر بود')
  }
}

export class EmailVerificationRequiredError extends Error {
  constructor() {
    super('حساب ابری ساخته شد. لطفاً ایمیل تأیید را باز کرده و روی لینک فعال‌سازی بزنید، سپس از بخش «ورود به حساب قبلی» وارد شوید.')
    this.name = 'EmailVerificationRequiredError'
  }
}

async function authRequest(path: string, body: unknown): Promise<CloudSession> {
  const cfg = supabaseConfig()
  const res = await fetch(`${cfg.url}${path}`, {
    method: 'POST',
    headers: {
      apikey: cfg.key,
      Authorization: `Bearer ${cfg.key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  const json = await readJson(res)
  const accessToken = typeof json.access_token === 'string' ? json.access_token : ''
  const user = json.user as { id?: string; email?: string } | undefined
  if (res.ok && !accessToken && path.includes('/signup') && (user?.id || typeof json.id === 'string')) {
    throw new EmailVerificationRequiredError()
  }
  if (!res.ok || !accessToken || !user?.id) {
    const message = json.error_description || json.msg || json.error || json.message
    throw new Error(typeof message === 'string' ? persianAuthError(message) : 'ورود به ابر ناموفق بود')
  }
  return {
    accessToken,
    refreshToken: typeof json.refresh_token === 'string' ? json.refresh_token : undefined,
    expiresAt: expiryFrom(json),
    userId: user.id,
    email: user.email ?? '',
  }
}

function expiryFrom(json: Record<string, unknown>, fallback?: number) {
  if (typeof json.expires_at === 'number') return json.expires_at
  if (typeof json.expires_in === 'number') return Math.floor(Date.now() / 1000) + json.expires_in
  return fallback
}

export function signUp(email: string, password: string) {
  return authRequest('/auth/v1/signup', { email, password })
}

export function signIn(email: string, password: string) {
  return authRequest('/auth/v1/token?grant_type=password', { email, password })
}

export function signUpWithPhone(phoneE164: string, password: string) {
  return authRequest('/auth/v1/signup', { phone: phoneE164, password })
}

export function signInWithPhone(phoneE164: string, password: string) {
  return authRequest('/auth/v1/token?grant_type=password', { phone: phoneE164, password })
}

function persianAuthError(message: string) {
  const text = message.toLowerCase()
  if (text.includes('already registered') || text.includes('already been registered')) return 'این ایمیل قبلاً ثبت شده است'
  if (text.includes('invalid login') || text.includes('invalid credentials')) return 'ایمیل یا رمز نادرست است'
  if (text.includes('password')) return 'رمز پذیرفته نشد. حداقل ۶ حرف وارد کنید'
  if (text.includes('unable to validate email')) return 'ایمیل نامعتبر است'
  return message
}

export async function requestPasswordReset(email: string) {
  const cfg = supabaseConfig()
  const redirect =
    typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}${window.location.pathname || '/'}`
      : 'https://sma12125-it.github.io/hesabyar/'
  const res = await fetch(`${cfg.url}/auth/v1/recover`, {
    method: 'POST',
    headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, redirect_to: redirect }),
  })
  if (!res.ok) {
    const json = await readJson(res)
    const message = json.error_description || json.msg || json.message
    throw new Error(typeof message === 'string' ? persianAuthError(message) : 'ارسال ایمیل بازیابی ناموفق بود')
  }
}

let recoveryPeek: { accessToken: string; refreshToken?: string; error?: string } | null | undefined

export function takeRecoveryFromUrl(): { accessToken: string; refreshToken?: string; error?: string } | null {
  if (recoveryPeek !== undefined) return recoveryPeek
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const query = new URLSearchParams(window.location.search)
  const accessToken = hash.get('access_token') || ''
  const type = hash.get('type') || query.get('type')
  const error = hash.get('error_description') || query.get('error_description') || ''
  if (type === 'recovery' && accessToken) {
    recoveryPeek = { accessToken, refreshToken: hash.get('refresh_token') || undefined }
    return recoveryPeek
  }
  if (error) {
    recoveryPeek = { accessToken: '', error }
    return recoveryPeek
  }
  recoveryPeek = null
  return null
}

export function clearRecoveryFromUrl() {
  if (!window.location.hash.includes('access_token')) return
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
}

export async function userFromToken(accessToken: string): Promise<{ id: string; email: string }> {
  const cfg = supabaseConfig()
  const res = await fetch(`${cfg.url}/auth/v1/user`, {
    headers: { apikey: cfg.key, Authorization: `Bearer ${accessToken}` },
  })
  const json = await readJson(res)
  const id = typeof json.id === 'string' ? json.id : ''
  const email = typeof json.email === 'string' ? json.email : ''
  if (!res.ok || !id) throw new Error('نشست بازیابی نامعتبر است')
  return { id, email }
}

export async function updatePassword(accessToken: string, password: string) {
  const cfg = supabaseConfig()
  const res = await fetch(`${cfg.url}/auth/v1/user`, {
    method: 'PUT',
    headers: { apikey: cfg.key, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  })
  if (!res.ok) {
    const json = await readJson(res)
    const message = json.error_description || json.msg || json.message
    throw new Error(typeof message === 'string' ? persianAuthError(message) : 'تغییر رمز ناموفق بود')
  }
}

async function rpc(name: string, body: unknown, accessToken?: string) {
  const cfg = supabaseConfig()
  const res = await fetch(`${cfg.url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: cfg.key,
      Authorization: `Bearer ${accessToken || cfg.key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const json = await readJson(res).catch(() => ({} as Record<string, unknown>))
    const message = json.message || json.error_description || json.msg
    throw new Error(typeof message === 'string' ? message : 'بازیابی ناموفق بود')
  }
}

export function saveRecoveryCode(session: CloudSession, code: string) {
  return rpc('set_recovery_code', { p_code: code }, session.accessToken)
}

export function recoverWithCode(email: string, code: string, password: string) {
  return rpc('recover_with_code', { p_email: email, p_code: code, p_password: password })
}

export class SnapshotConflictError extends Error {
  constructor() {
    super('نسخهٔ ابر هم‌زمان تغییر کرد')
    this.name = 'SnapshotConflictError'
  }
}

/** Remembers whether the optional `push_snapshot` RPC is installed (see supabase/migrations). */
let rpcAvailable: boolean | null = null

/**
 * Push a merged snapshot. Returns the version (ms) the cloud now holds, using the
 * server's `updated_at` when it gives one back, so devices do not depend on their own clocks.
 *
 * `baseVersion` is the cloud version the merge was built on. When the optional SQL
 * function is installed the server rejects the write if someone pushed in between
 * (SnapshotConflictError) and the caller pulls, merges, and tries again.
 */
function snapshotMirrorHeaders(session: CloudSession, includeJson = false): Record<string, string> {
  const settings = getSupabaseSettings()
  const headers: Record<string, string> = {
    Authorization: `Bearer ${session.accessToken}`,
  }
  if (includeJson) headers['Content-Type'] = 'application/json'
  if (settings.isCustom && /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(settings.url.replace(/\/$/, ''))) {
    headers['x-supabase-url'] = settings.url.replace(/\/$/, '')
    headers['x-supabase-key'] = settings.anonKey
  }
  return headers
}

let mirrorHostUnavailable = false

function isStaticHostingRuntime(): boolean {
  if (typeof window === 'undefined' || !window.location?.hostname) return false
  const host = window.location.hostname.toLowerCase()
  return host.endsWith('.github.io') || host === 'github.io'
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || ''
  return ct.includes('application/json')
}

function mirrorFailureMessage(status: number, bodyError?: string): string {
  if (bodyError) return bodyError
  if (status === 401 || status === 403) return 'نشست ابری منقضی شده است؛ لطفاً دوباره وارد حساب ابری شوید.'
  if (status === 404 || status === 405) return 'سرور میرور روی این نشانی در دسترس نیست.'
  if (status === 413) return 'حجم اطلاعات از سقف مجاز میرور سرور بیشتر است.'
  if (status >= 500) return 'خطای داخلی سرور هنگام ذخیره میرور رخ داد.'
  return `خطا در میرور سرور (کد ${status})`
}

function extractRemoteErrorDetail(text: string): string {
  if (!text) return ''
  try {
    const json = JSON.parse(text) as Record<string, unknown>
    const raw = json.message || json.error_description || json.error || json.hint || ''
    if (typeof raw !== 'string') return ''
    return raw.replace(/\s+/g, ' ').trim().slice(0, 140)
  } catch {
    return ''
  }
}

function supabaseFailureMessage(status: number, detail?: string): string {
  const suffix = detail ? ` (${detail})` : ''
  if (status === 401 || status === 403) return `نشست ابری منقضی شده یا دسترسی به جدول snapshots مسدود است.${suffix}`
  if (status === 404) return `جدول snapshots روی Supabase پیدا نشد.${suffix}`
  if (status === 413) return 'حجم اطلاعات از سقف مجاز Supabase بیشتر است.'
  if (status >= 500) return `خطای سرور Supabase هنگام همگام‌سازی.${suffix}`
  return `خطا در ارتباط با Supabase (کد ${status})${suffix}`
}

/**
 * Push a snapshot to the HesabYar server mirror only (used when Supabase already holds
 * the exact merged copy and only the mirror server is missing or behind).
 */
export async function mirrorSnapshotOnly<T>(
  session: CloudSession,
  snapshot: CloudSnapshot<T>,
): Promise<boolean> {
  let activeSession = session
  let refreshedOnce = false

  const tryRefresh = async (): Promise<boolean> => {
    if (refreshedOnce || !activeSession.refreshToken) return false
    refreshedOnce = true
    const refreshed = await refreshSessionNow()
    if (!refreshed || refreshed.accessToken === activeSession.accessToken) return false
    activeSession = refreshed
    return true
  }

  const send = async (): Promise<{ ok: boolean; authFailed: boolean; error: string }> => {
    if (mirrorHostUnavailable || isStaticHostingRuntime()) {
      return { ok: false, authFailed: false, error: 'سرور میرور روی این میزبانی استاتیک فعال نیست.' }
    }
    const sRes = await fetch('/api/v1/sync/snapshot', {
      method: 'POST',
      headers: snapshotMirrorHeaders(activeSession, true),
      body: JSON.stringify({ updatedAt: snapshot.updatedAt, data: snapshot.data }),
    })
    if (sRes.status === 404 || sRes.status === 405) {
      mirrorHostUnavailable = true
      return { ok: false, authFailed: false, error: 'سرور میرور روی این نشانی در دسترس نیست.' }
    }
    if (!isJsonResponse(sRes)) {
      mirrorHostUnavailable = true
      return {
        ok: false,
        authFailed: false,
        error: 'پاسخ JSON از سرور میرور دریافت نشد (ممکن است روی هاست استاتیک اجرا شده باشد).',
      }
    }
    const body = (await sRes.json().catch(() => ({}))) as { success?: boolean; error?: string }
    if (sRes.ok && body.success) {
      return { ok: true, authFailed: false, error: '' }
    }
    return {
      ok: false,
      authFailed: sRes.status === 401 || sRes.status === 403,
      error: mirrorFailureMessage(sRes.status, typeof body.error === 'string' ? body.error : undefined),
    }
  }

  try {
    let res = await send()
    if (!res.ok && res.authFailed && (await tryRefresh())) {
      res = await send()
    }
    const now = Date.now()
    if (res.ok) {
      updateLastSyncStatus({ mirrorOk: true, mirrorError: '', lastMirrorAt: now })
      return true
    }
    updateLastSyncStatus({ mirrorOk: false, mirrorError: res.error })
    return false
  } catch {
    updateLastSyncStatus({ mirrorOk: false, mirrorError: 'ارتباط با سرور میرور برقرار نشد.' })
    return false
  }
}

export async function pushSnapshot<T>(
  session: CloudSession,
  snapshot: CloudSnapshot<T>,
  baseVersion?: number | null,
): Promise<number> {
  let activeSession = session
  let refreshedOnce = false
  let supabaseOk = false
  let serverSyncOk = false
  let supabaseError = ''
  let mirrorError = ''
  let version = snapshot.updatedAt

  const tryRefresh = async (): Promise<boolean> => {
    if (refreshedOnce || !activeSession.refreshToken) return false
    refreshedOnce = true
    const refreshed = await refreshSessionNow()
    if (!refreshed || refreshed.accessToken === activeSession.accessToken) return false
    activeSession = refreshed
    return true
  }

  // 1. Push to Supabase first so conflicts never corrupt the server mirror.
  const cfg = supabaseConfig()
  const pushToSupabase = async (): Promise<{ ok: boolean; authFailed: boolean; status: number; detail?: string }> => {
    const headers = {
      apikey: cfg.key,
      Authorization: `Bearer ${activeSession.accessToken}`,
      'Content-Type': 'application/json',
    }
    let lastStatus = 0
    let lastDetail = ''
    if (rpcAvailable !== false) {
      const rpcRes = await fetch(`${cfg.url}/rest/v1/rpc/push_snapshot`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          p_payload: snapshot.data,
          p_base: baseVersion ? new Date(baseVersion).toISOString() : null,
        }),
      })
      lastStatus = rpcRes.status
      if (rpcRes.ok) {
        rpcAvailable = true
        const result = (await rpcRes.json()) as { ok?: boolean; updated_at?: string } | Array<{ ok?: boolean; updated_at?: string }>
        const row = Array.isArray(result) ? result[0] : result
        if (row && row.ok === false) throw new SnapshotConflictError()
        const serverTime = row?.updated_at ? Date.parse(row.updated_at) : NaN
        if (Number.isFinite(serverTime)) version = serverTime
        return { ok: true, authFailed: false, status: rpcRes.status }
      }
      lastDetail = extractRemoteErrorDetail(await rpcRes.text().catch(() => ''))
      if (rpcRes.status === 401 || rpcRes.status === 403) {
        return { ok: false, authFailed: true, status: rpcRes.status, detail: lastDetail }
      }
      if (rpcRes.status === 404 || rpcRes.status === 400) {
        rpcAvailable = false
      }
    }

    let res = await fetch(`${cfg.url}/rest/v1/snapshots?on_conflict=user_id`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({
        user_id: activeSession.userId,
        updated_at: new Date(snapshot.updatedAt).toISOString(),
        payload: snapshot.data,
      }),
    })
    lastStatus = res.status
    if (!res.ok) {
      lastDetail = extractRemoteErrorDetail(await res.text().catch(() => ''))
    }
    if (!res.ok && res.status !== 401 && res.status !== 403) {
      const patchRes = await fetch(`${cfg.url}/rest/v1/snapshots?user_id=eq.${activeSession.userId}`, {
        method: 'PATCH',
        headers: { ...headers, Prefer: 'return=representation' },
        body: JSON.stringify({
          updated_at: new Date(snapshot.updatedAt).toISOString(),
          payload: snapshot.data,
        }),
      })
      if (patchRes.ok) {
        const patchText = await patchRes.text().catch(() => '')
        try {
          const rows = JSON.parse(patchText) as Array<{ updated_at?: string }>
          if (Array.isArray(rows) && rows.length > 0) {
            const serverTime = rows[0]?.updated_at ? Date.parse(rows[0].updated_at) : NaN
            if (Number.isFinite(serverTime)) version = serverTime
            return { ok: true, authFailed: false, status: patchRes.status }
          }
          lastStatus = 404
          lastDetail = 'ردیف کاربر در جدول snapshots یافت نشد.'
        } catch {
          lastStatus = patchRes.status
        }
      } else {
        lastStatus = patchRes.status
        lastDetail = extractRemoteErrorDetail(await patchRes.text().catch(() => '')) || lastDetail
      }
    }
    if (res.ok) {
      try {
        const rows = (await res.json()) as Array<{ updated_at?: string }>
        const serverTime = rows?.[0]?.updated_at ? Date.parse(rows[0].updated_at) : NaN
        if (Number.isFinite(serverTime)) version = serverTime
      } catch {
        // no body
      }
      return { ok: true, authFailed: false, status: res.status }
    }
    return { ok: false, authFailed: res.status === 401 || res.status === 403, status: lastStatus, detail: lastDetail }
  }

  try {
    let supaRes = await pushToSupabase()
    if (!supaRes.ok && supaRes.authFailed && (await tryRefresh())) {
      supaRes = await pushToSupabase()
    }
    if (supaRes.ok) supabaseOk = true
    else supabaseError = supabaseFailureMessage(supaRes.status, supaRes.detail)
  } catch (err) {
    if (err instanceof SnapshotConflictError) throw err
    supabaseError = 'ارتباط با Supabase برقرار نشد.'
  }

  // 2. Mirror the accepted/merged snapshot to the HesabYar server.
  const pushToMirror = async (): Promise<{ ok: boolean; authFailed: boolean; error: string }> => {
    if (mirrorHostUnavailable || isStaticHostingRuntime()) {
      return { ok: false, authFailed: false, error: 'سرور میرور روی این میزبانی استاتیک فعال نیست.' }
    }
    const sRes = await fetch('/api/v1/sync/snapshot', {
      method: 'POST',
      headers: snapshotMirrorHeaders(activeSession, true),
      body: JSON.stringify({ updatedAt: version, data: snapshot.data }),
    })
    if (sRes.status === 404 || sRes.status === 405) {
      mirrorHostUnavailable = true
      return { ok: false, authFailed: false, error: 'سرور میرور روی این نشانی در دسترس نیست.' }
    }
    if (!isJsonResponse(sRes)) {
      mirrorHostUnavailable = true
      return {
        ok: false,
        authFailed: false,
        error: 'پاسخ JSON از سرور میرور دریافت نشد (ممکن است روی هاست استاتیک اجرا شده باشد).',
      }
    }
    const body = (await sRes.json().catch(() => ({}))) as { success?: boolean; error?: string; updatedAt?: number }
    if (sRes.ok && body.success) {
      return { ok: true, authFailed: false, error: '' }
    }
    return {
      ok: false,
      authFailed: sRes.status === 401 || sRes.status === 403,
      error: mirrorFailureMessage(sRes.status, typeof body.error === 'string' ? body.error : undefined),
    }
  }

  try {
    let mirrorRes = await pushToMirror()
    if (!mirrorRes.ok && mirrorRes.authFailed && (await tryRefresh())) {
      mirrorRes = await pushToMirror()
    }
    if (mirrorRes.ok) serverSyncOk = true
    else mirrorError = mirrorRes.error
  } catch {
    mirrorError = 'ارتباط با سرور میرور برقرار نشد.'
  }

  const now = Date.now()
  if (supabaseOk || serverSyncOk) {
    updateLastSyncStatus({
      lastSyncAt: now,
      supabaseOk,
      mirrorOk: serverSyncOk,
      supabaseError: supabaseOk ? '' : supabaseError,
      mirrorError: serverSyncOk ? '' : mirrorError,
      ...(serverSyncOk ? { lastMirrorAt: now } : {}),
      lastError: supabaseOk ? '' : supabaseError,
    })
    return version
  }
  const combinedError =
    mirrorError && supabaseError
      ? `${supabaseError} | ${mirrorError}`
      : mirrorError || supabaseError || 'ارسال به ابر و میرور ناموفق بود'
  updateLastSyncStatus({
    supabaseOk: false,
    mirrorOk: false,
    supabaseError,
    mirrorError,
    lastError: combinedError,
  })
  throw new Error(combinedError)
}

/**
 * Read the cloud copy. When both the app server and Supabase hold one, they are merged
 * row by row instead of picking one by clock, so neither can hide rows of the other.
 * Keeps `supabaseUpdatedAt` strictly separate from the mirror server's timestamp so
 * conflict checks against Supabase never trigger false conflicts.
 */
export async function pullSnapshot<T>(session: CloudSession): Promise<CloudSnapshot<T> | null> {
  let activeSession = session
  let refreshedOnce = false
  let serverSnapshot: CloudSnapshot<T> | null = null

  const tryRefresh = async (): Promise<boolean> => {
    if (refreshedOnce || !activeSession.refreshToken) return false
    refreshedOnce = true
    const refreshed = await refreshSessionNow()
    if (!refreshed || refreshed.accessToken === activeSession.accessToken) return false
    activeSession = refreshed
    return true
  }

  const pullMirror = async (): Promise<{ snapshot: CloudSnapshot<T> | null; authFailed: boolean }> => {
    if (mirrorHostUnavailable || isStaticHostingRuntime()) {
      return { snapshot: null, authFailed: false }
    }
    const sRes = await fetch('/api/v1/sync/snapshot', {
      headers: snapshotMirrorHeaders(activeSession, false),
    })
    if (sRes.status === 404 || sRes.status === 405) {
      mirrorHostUnavailable = true
      return { snapshot: null, authFailed: false }
    }
    if (sRes.status === 401 || sRes.status === 403) {
      return { snapshot: null, authFailed: true }
    }
    if (sRes.ok && isJsonResponse(sRes)) {
      const json = (await sRes.json()) as { success?: boolean; updatedAt?: number; data?: T }
      if (json.success && json.data) {
        const ts = Number(json.updatedAt) || 0
        return {
          snapshot: {
            updatedAt: ts,
            serverUpdatedAt: ts,
            supabaseUpdatedAt: null,
            source: 'server',
            data: json.data,
          },
          authFailed: false,
        }
      }
    }
    return { snapshot: null, authFailed: false }
  }

  try {
    let mRes = await pullMirror()
    if (mRes.authFailed && (await tryRefresh())) {
      mRes = await pullMirror()
    }
    serverSnapshot = mRes.snapshot
  } catch {
    // app server unreachable
  }

  const cfg = supabaseConfig()
  let supabaseSnapshot: CloudSnapshot<T> | null = null
  let supabaseFailed = false

  const pullSupabase = async (): Promise<{ snapshot: CloudSnapshot<T> | null; failed: boolean; authFailed: boolean }> => {
    const res = await fetch(`${cfg.url}/rest/v1/snapshots?user_id=eq.${activeSession.userId}&select=updated_at,payload`, {
      headers: { apikey: cfg.key, Authorization: `Bearer ${activeSession.accessToken}` },
    })
    if (res.status === 401 || res.status === 403) {
      return { snapshot: null, failed: true, authFailed: true }
    }
    if (res.ok) {
      const rows = (await res.json()) as Array<{ updated_at: string; payload: T }>
      const row = rows[0]
      if (row && row.payload) {
        const ts = Date.parse(row.updated_at) || 0
        return {
          snapshot: {
            updatedAt: ts,
            supabaseUpdatedAt: ts,
            serverUpdatedAt: null,
            source: 'supabase',
            data: row.payload,
          },
          failed: false,
          authFailed: false,
        }
      }
      return { snapshot: null, failed: false, authFailed: false }
    }
    return { snapshot: null, failed: true, authFailed: false }
  }

  try {
    let sRes = await pullSupabase()
    if (sRes.authFailed && (await tryRefresh())) {
      sRes = await pullSupabase()
    }
    supabaseSnapshot = sRes.snapshot
    supabaseFailed = sRes.failed
  } catch {
    supabaseFailed = true
  }

  if (serverSnapshot && supabaseSnapshot) {
    const { mergePayload, payloadsEqual } = await import('./syncMerge')
    const supaData = supabaseSnapshot.data as unknown as Record<string, unknown>
    const srvData = serverSnapshot.data as unknown as Record<string, unknown>
    const targetsDiffer = !payloadsEqual(supaData, srvData)
    const { merged } = targetsDiffer ? mergePayload(supaData, srvData) : { merged: supaData }
    return {
      updatedAt: supabaseSnapshot.updatedAt,
      supabaseUpdatedAt: supabaseSnapshot.updatedAt,
      serverUpdatedAt: serverSnapshot.updatedAt,
      source: 'merged',
      targetsDiffer,
      data: merged as unknown as T,
    }
  }
  if (!serverSnapshot && !supabaseSnapshot && supabaseFailed) {
    throw new Error('دریافت از ابر ناموفق بود؛ لطفاً وضعیت اتصال یا نشست حساب ابری را بررسی کنید.')
  }
  if (supabaseSnapshot && !serverSnapshot) {
    return { ...supabaseSnapshot, supabaseOnlyMissingMirror: true }
  }
  return supabaseSnapshot || serverSnapshot || null
}
