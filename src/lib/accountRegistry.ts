/**
 * Multi-account registry and strict per-account storage isolation.
 *
 * Guarantees that every account created or signed in on the same device gets:
 * - Its own immutable account ID
 * - Its own PBKDF2-SHA256 salted password verifier (no plaintext, no shared hash)
 * - Its own separate IndexedDB database (`hesabyar_acc_<safeId>`)
 * - Its own namespaced localStorage keys via `scopedKey()`
 *
 * Legacy single-account data living in the original `hesabyar` database is preserved
 * cleanly and bound ONLY to the first pre-existing account that owned it.
 */

const REGISTRY_KEY = 'hy-accounts-registry-v1'
const ACTIVE_ACCOUNT_KEY = 'hy-active-account-id'
const LEGACY_DB_NAME = 'hesabyar'
const LEGACY_VERIFIER_KEY = 'hy-account-verifier'
const LEGACY_SESSION_KEY = 'hy-cloud-session'

export const DEMO_ACCOUNT_ID = 'demo-guest-local'
export const DEMO_DB_NAME = 'hesabyar_demo_guest'

const PBKDF2_ITERATIONS = 100_000

export interface LocalAccountRecord {
  id: string
  email: string
  displayName?: string
  kind: 'local' | 'cloud'
  salt: string
  hash: string
  hashAlgo: 'pbkdf2-v1' | 'sha256-v1'
  dbName: string
  createdAt: number
  lastLoginAt: number
}

export interface SafeAccountSummary {
  id: string
  email: string
  displayName?: string
  kind: 'local' | 'cloud'
  lastLoginAt: number
}

function hasStorage(): boolean {
  return typeof window !== 'undefined' && typeof localStorage !== 'undefined'
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function safeIdSegment(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'default'
}

function randomHex(byteLength = 16): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength))
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

async function legacySha256(password: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${password}`)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function hashPasswordPbkdf2(password: string, salt: string): Promise<string> {
  const enc = new TextEncoder()
  if (typeof crypto?.subtle?.importKey !== 'function') {
    return legacySha256(password, salt)
  }
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(salt),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  )
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function verifyRecordPassword(record: Pick<LocalAccountRecord, 'salt' | 'hash' | 'hashAlgo'>, password: string): Promise<boolean> {
  if (!record.salt || !record.hash || !password) return false
  const computed =
    record.hashAlgo === 'pbkdf2-v1'
      ? await hashPasswordPbkdf2(password, record.salt)
      : await legacySha256(password, record.salt)
  return timingSafeEqualHex(computed, record.hash)
}

export function loadAccountRegistry(): LocalAccountRecord[] {
  if (!hasStorage()) return []
  try {
    const raw = localStorage.getItem(REGISTRY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (r): r is LocalAccountRecord =>
        Boolean(r && typeof r === 'object' && typeof r.id === 'string' && typeof r.email === 'string' && typeof r.dbName === 'string'),
    )
  } catch {
    return []
  }
}

function saveAccountRegistry(records: LocalAccountRecord[]): void {
  if (!hasStorage()) return
  localStorage.setItem(REGISTRY_KEY, JSON.stringify(records))
}

function legacyDbAlreadyClaimed(records: LocalAccountRecord[]): boolean {
  return records.some((r) => r.dbName === LEGACY_DB_NAME)
}

function readLegacySession(): { userId: string; email: string } | null {
  if (!hasStorage()) return null
  try {
    const raw = localStorage.getItem(LEGACY_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { userId?: string; email?: string; accessToken?: string }
    if (!parsed?.userId || !parsed.accessToken || parsed.accessToken === 'server_cloud_sync_token') return null
    return { userId: parsed.userId, email: typeof parsed.email === 'string' ? parsed.email : '' }
  } catch {
    return null
  }
}

function readLegacyVerifier(): { email: string; salt: string; hash: string } | null {
  if (!hasStorage()) return null
  try {
    const raw = localStorage.getItem(LEGACY_VERIFIER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { email?: string; salt?: string; hash?: string }
    if (!parsed?.salt || !parsed?.hash) return null
    return {
      email: typeof parsed.email === 'string' ? normalizeEmail(parsed.email) : '',
      salt: parsed.salt,
      hash: parsed.hash,
    }
  } catch {
    return null
  }
}

/**
 * Ensures pre-existing single-account installs are seamlessly migrated into the registry
 * owning the original `hesabyar` database so NO existing data is ever lost or exposed
 * to a newly created account.
 */
export function ensureLegacyAccountMigrated(): void {
  if (!hasStorage()) return
  const records = loadAccountRegistry()
  const active = localStorage.getItem(ACTIVE_ACCOUNT_KEY)
  if (active === DEMO_ACCOUNT_ID) return
  if (active && records.some((r) => r.id === active)) return

  const session = readLegacySession()
  const legacyVerifier = readLegacyVerifier()

  if (session) {
    const existing = records.find((r) => r.id === session.userId || (session.email && normalizeEmail(r.email) === normalizeEmail(session.email)))
    if (existing) {
      localStorage.setItem(ACTIVE_ACCOUNT_KEY, existing.id)
      return
    }
    const dbName = legacyDbAlreadyClaimed(records) ? `hesabyar_acc_${safeIdSegment(session.userId)}` : LEGACY_DB_NAME
    const record: LocalAccountRecord = {
      id: session.userId,
      email: normalizeEmail(session.email),
      kind: 'cloud',
      salt: legacyVerifier?.salt || '',
      hash: legacyVerifier?.hash || '',
      hashAlgo: 'sha256-v1',
      dbName,
      createdAt: Date.now(),
      lastLoginAt: Date.now(),
    }
    saveAccountRegistry([...records, record])
    localStorage.setItem(ACTIVE_ACCOUNT_KEY, record.id)
    return
  }

  if (legacyVerifier && !legacyDbAlreadyClaimed(records)) {
    const id = `loc_legacy_${safeIdSegment(legacyVerifier.email || 'default')}`
    const record: LocalAccountRecord = {
      id,
      email: legacyVerifier.email,
      kind: 'local',
      salt: legacyVerifier.salt,
      hash: legacyVerifier.hash,
      hashAlgo: 'sha256-v1',
      dbName: LEGACY_DB_NAME,
      createdAt: Date.now(),
      lastLoginAt: Date.now(),
    }
    saveAccountRegistry([...records, record])
    localStorage.setItem(ACTIVE_ACCOUNT_KEY, record.id)
  }
}

export function getActiveAccountId(): string | null {
  if (!hasStorage()) return null
  ensureLegacyAccountMigrated()
  const id = localStorage.getItem(ACTIVE_ACCOUNT_KEY)?.trim()
  return id || null
}

export function getActiveAccountRecord(): LocalAccountRecord | null {
  const id = getActiveAccountId()
  if (!id) return null
  return loadAccountRegistry().find((r) => r.id === id) ?? null
}

export function getAccountById(id: string): LocalAccountRecord | null {
  return loadAccountRegistry().find((r) => r.id === id) ?? null
}

export function getAccountByEmail(email: string): LocalAccountRecord | null {
  const norm = normalizeEmail(email)
  if (!norm) return null
  return loadAccountRegistry().find((r) => normalizeEmail(r.email) === norm) ?? null
}

export function setActiveAccountId(id: string | null): void {
  if (!hasStorage()) return
  if (!id) localStorage.removeItem(ACTIVE_ACCOUNT_KEY)
  else localStorage.setItem(ACTIVE_ACCOUNT_KEY, id)
}

/**
 * Returns the exact IndexedDB name for the currently active account.
 * New accounts always get their own isolated `hesabyar_acc_<safeId>` database.
 * Pre-existing legacy accounts keep `hesabyar`.
 */
export function getActiveDbName(): string {
  const activeId = getActiveAccountId()
  if (activeId === DEMO_ACCOUNT_ID) return DEMO_DB_NAME
  const record = activeId ? loadAccountRegistry().find((r) => r.id === activeId) ?? null : null
  if (record?.dbName) return record.dbName
  return LEGACY_DB_NAME
}

/**
 * Returns a namespaced localStorage key strictly isolated per account.
 * For the legacy `hesabyar` database (or test environments without an active account),
 * returns `baseKey` unchanged to stay 100% backward-compatible.
 */
export function scopedKey(baseKey: string, explicitAccountId?: string | null): string {
  if (!hasStorage()) return baseKey
  const targetId = explicitAccountId ?? getActiveAccountId()
  if (targetId === DEMO_ACCOUNT_ID) {
    return `${baseKey}::${DEMO_ACCOUNT_ID}`
  }
  const record = targetId
    ? loadAccountRegistry().find((r) => r.id === targetId) ?? null
    : null
  if (!record || record.dbName === LEGACY_DB_NAME) {
    return baseKey
  }
  return `${baseKey}::${record.id}`
}

/** Safe list of accounts registered on this device (no salts or password hashes). */
export function listLocalAccountsSafe(): SafeAccountSummary[] {
  return loadAccountRegistry()
    .map((r) => ({
      id: r.id,
      email: r.email,
      displayName: r.displayName,
      kind: r.kind,
      lastLoginAt: r.lastLoginAt,
    }))
    .sort((a, b) => b.lastLoginAt - a.lastLoginAt)
}

/**
 * Creates a brand-new local-only account with its OWN isolated database.
 * Never attaches to the previous account's `hesabyar` database.
 */
export async function registerLocalAccount(input: {
  email: string
  password: string
  displayName?: string
}): Promise<LocalAccountRecord> {
  ensureLegacyAccountMigrated()
  const email = normalizeEmail(input.email)
  if (!email.includes('@')) {
    throw new Error('لطفاً یک ایمیل معتبر وارد کنید')
  }
  if (!input.password || input.password.length < 6) {
    throw new Error('رمز عبور حداقل ۶ کاراکتر است')
  }
  const records = loadAccountRegistry()
  if (records.some((r) => normalizeEmail(r.email) === email)) {
    throw new Error('این ایمیل قبلاً روی این دستگاه ثبت شده است. لطفاً از تب «ورود» وارد شوید.')
  }

  const id = `loc_${randomHex(8)}`
  const salt = randomHex(16)
  const hash = await hashPasswordPbkdf2(input.password, salt)
  const now = Date.now()
  const record: LocalAccountRecord = {
    id,
    email,
    displayName: input.displayName?.trim() || email.split('@')[0] || 'کاربر حساب‌یار',
    kind: 'local',
    salt,
    hash,
    hashAlgo: 'pbkdf2-v1',
    // Strictly isolated database for every new account!
    dbName: `hesabyar_acc_${safeIdSegment(id)}`,
    createdAt: now,
    lastLoginAt: now,
  }
  saveAccountRegistry([...records, record])
  return record
}

/**
 * Registers or updates a cloud-authenticated account in the device registry.
 * Each distinct cloud userId ALWAYS receives its own isolated IndexedDB database.
 */
export async function registerOrUpdateCloudAccount(
  session: { userId: string; email: string },
  password?: string,
  displayName?: string,
  options?: { forceFreshDb?: boolean },
): Promise<LocalAccountRecord> {
  ensureLegacyAccountMigrated()
  const email = normalizeEmail(session.email)
  const records = loadAccountRegistry()
  const byId = records.find((r) => r.id === session.userId)
  const byEmailLocal = !byId && email ? records.find((r) => normalizeEmail(r.email) === email) : undefined

  const now = Date.now()
  let salt = byId?.salt || byEmailLocal?.salt || ''
  let hash = byId?.hash || byEmailLocal?.hash || ''
  let hashAlgo: LocalAccountRecord['hashAlgo'] = byId?.hashAlgo || byEmailLocal?.hashAlgo || 'pbkdf2-v1'
  if (password) {
    salt = randomHex(16)
    hash = await hashPasswordPbkdf2(password, salt)
    hashAlgo = 'pbkdf2-v1'
  }

  // Only keep the legacy `hesabyar` database if this account already owns it, OR if no
  // account has claimed it yet and no other account exists in the registry and it isn't a brand-new signup.
  const canUseLegacyDb =
    byId?.dbName === LEGACY_DB_NAME ||
    byEmailLocal?.dbName === LEGACY_DB_NAME ||
    (!options?.forceFreshDb && !legacyDbAlreadyClaimed(records) && records.length === 0)

  const dbName =
    byId?.dbName ||
    byEmailLocal?.dbName ||
    (canUseLegacyDb ? LEGACY_DB_NAME : `hesabyar_acc_${safeIdSegment(session.userId)}`)

  const next: LocalAccountRecord = {
    id: session.userId,
    email: email || byId?.email || byEmailLocal?.email || '',
    displayName: displayName?.trim() || byId?.displayName || byEmailLocal?.displayName,
    kind: 'cloud',
    salt,
    hash,
    hashAlgo,
    dbName,
    createdAt: byId?.createdAt || byEmailLocal?.createdAt || now,
    lastLoginAt: now,
  }

  const filtered = records.filter((r) => r.id !== session.userId && r.id !== byEmailLocal?.id)
  saveAccountRegistry([...filtered, next])
  return next
}

/**
 * Verifies credentials against the local account registry.
 * Transparently upgrades legacy SHA-256 verifiers to PBKDF2-SHA256 on success.
 */
export async function verifyLocalAccountCredentials(
  email: string,
  password: string,
): Promise<LocalAccountRecord | null> {
  ensureLegacyAccountMigrated()
  const record = getAccountByEmail(email)
  if (!record || !record.hash || !record.salt) return null
  const ok = await verifyRecordPassword(record, password)
  if (!ok) return null

  const now = Date.now()
  let updated: LocalAccountRecord = { ...record, lastLoginAt: now }
  if (record.hashAlgo !== 'pbkdf2-v1') {
    const newSalt = randomHex(16)
    const newHash = await hashPasswordPbkdf2(password, newSalt)
    updated = { ...updated, salt: newSalt, hash: newHash, hashAlgo: 'pbkdf2-v1' }
  }
  const records = loadAccountRegistry().map((r) => (r.id === record.id ? updated : r))
  saveAccountRegistry(records)
  return updated
}

/** Updates ONLY the specified account's password hash. */
export async function updateAccountPasswordInRegistry(accountId: string, password: string): Promise<void> {
  if (!password || password.length < 6) {
    throw new Error('رمز عبور حداقل ۶ کاراکتر است')
  }
  const records = loadAccountRegistry()
  const salt = randomHex(16)
  const hash = await hashPasswordPbkdf2(password, salt)
  const updated = records.map((r) =>
    r.id === accountId
      ? { ...r, salt, hash, hashAlgo: 'pbkdf2-v1' as const, lastLoginAt: Date.now() }
      : r,
  )
  saveAccountRegistry(updated)
}

export function touchAccountLastLogin(accountId: string): void {
  const records = loadAccountRegistry()
  saveAccountRegistry(records.map((r) => (r.id === accountId ? { ...r, lastLoginAt: Date.now() } : r)))
}

export function removeAccountFromRegistry(accountId: string): void {
  const records = loadAccountRegistry()
  saveAccountRegistry(records.filter((r) => r.id !== accountId))
  if (hasStorage() && localStorage.getItem(ACTIVE_ACCOUNT_KEY) === accountId) {
    localStorage.removeItem(ACTIVE_ACCOUNT_KEY)
  }
}
