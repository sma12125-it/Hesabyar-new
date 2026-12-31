import * as db from '../db/db'
import { getActiveAccountId } from './accountRegistry'
import { toWesternDigits } from './money'
import { loadSession } from './sync'
import { displayNameOf, HANDLE_PATTERN, type UserProfile } from './profile'
import type { Cheque, DebtInstallmentItem, DebtLoan, InstallmentItem, InstallmentPlan, ShareAssetKind } from '../types'

export type { ShareAssetKind }

export interface SharedUserProfile {
  userId: string
  handle: string
  displayName: string
  firstName?: string
  lastName?: string
  avatarUrl?: string
  email?: string
  sharedAt: string
  legacyLedger?: boolean
}

export interface IncomingSharedAsset {
  id: string
  assetKind: ShareAssetKind
  assetId: string
  assetName: string
  assetDetails?: Record<string, unknown> & {
    bankName?: string
    accountNumber?: string
    pan?: string
    balance?: number
    currency?: string
    sheba?: string
    expiry?: string
    holder?: string
    // Installment details
    installmentAmount?: number
    totalCount?: number
    startDate?: string
    status?: string
    kind?: 'fixed' | 'loan'
    principal?: number
    annualRatePercent?: number
    items?: InstallmentItem[]
    // Debt details
    direction?: string
    party?: string
    amount?: number
    dueDate?: string
    note?: string
    settledAt?: string
    repaidAmount?: number
    repaymentMode?: 'lump-sum' | 'installment'
    installmentCount?: number
    installmentStartDate?: string
    installments?: DebtInstallmentItem[]
    // Cheque details
    sayadId?: string
    clearedAt?: string
  }
  ownerUserId: string
  ownerDisplayName?: string
  status?: 'pending' | 'accepted' | 'rejected'
  sharedAt: string
  updatedAt?: string
}

// Curated authentic real human portrait photos
export const HUMAN_AVATARS: string[] = [
  'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=240&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=240&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?w=240&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1580489944761-15a19d654956?w=240&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=240&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=240&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=240&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=240&auto=format&fit=crop&q=80',
]

const memKv = new Map<string, unknown>()

async function safeGetKv<T>(key: string): Promise<T | undefined> {
  try {
    if (typeof indexedDB !== 'undefined') {
      return await db.getKv<T>(key)
    }
  } catch {}
  if (typeof localStorage !== 'undefined') {
    const raw = localStorage.getItem(key)
    if (raw) {
      try {
        return JSON.parse(raw) as T
      } catch {}
    }
  }
  return memKv.get(key) as T | undefined
}

async function safeSetKv<T>(key: string, value: T): Promise<void> {
  try {
    if (typeof indexedDB !== 'undefined') {
      await db.setKv(key, value)
      return
    }
  } catch {}
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {}
  }
  memKv.set(key, value)
}

function shareKey(kind: ShareAssetKind, id: string): string {
  return `hy_asset_shares:${kind}:${String(id).trim()}`
}

export function serializeInstallmentShareDetails(
  plan: InstallmentPlan,
  planItems: InstallmentItem[],
): Record<string, unknown> {
  return {
    name: plan.name,
    installmentAmount: plan.installmentAmount,
    totalCount: plan.totalCount,
    startDate: plan.startDate,
    status: plan.status,
    kind: plan.kind ?? 'fixed',
    principal: plan.principal,
    annualRatePercent: plan.annualRatePercent,
    updatedAt: plan.updatedAt,
    items: planItems
      .slice()
      .sort((a, b) => a.index - b.index)
      .map((item) => ({
        id: item.id,
        planId: item.planId,
        index: item.index,
        dueDate: item.dueDate,
        amount: item.amount,
        status: item.status,
        paidAt: item.paidAt,
      })),
  }
}

export function serializeDebtShareDetails(debt: DebtLoan): Record<string, unknown> {
  return {
    direction: debt.direction,
    party: debt.party,
    amount: debt.amount,
    dueDate: debt.dueDate,
    note: debt.note,
    status: debt.status,
    settledAt: debt.settledAt,
    repaidAmount: debt.repaidAmount,
    repaymentMode: debt.repaymentMode ?? (debt.installments?.length ? 'installment' : 'lump-sum'),
    installmentCount: debt.installmentCount,
    installmentStartDate: debt.installmentStartDate,
    installments: debt.installments?.map((it) => ({
      id: it.id,
      index: it.index,
      dueDate: it.dueDate,
      amount: it.amount,
      status: it.status,
      paidAt: it.paidAt,
    })),
    updatedAt: debt.updatedAt,
  }
}

export function serializeChequeShareDetails(cheque: Cheque): Record<string, unknown> {
  return {
    direction: cheque.direction,
    sayadId: cheque.sayadId,
    bankName: cheque.bankName,
    amount: cheque.amount,
    dueDate: cheque.dueDate,
    party: cheque.party,
    status: cheque.status,
    note: cheque.note,
    clearedAt: cheque.clearedAt,
    updatedAt: cheque.updatedAt,
  }
}

/**
 * Returns a stable, persistent User ID for the current app user.
 */
export function getStableUserId(): string {
  const session = loadSession()
  if (session?.userId) {
    return session.userId.length > 16 ? session.userId.slice(0, 12) : session.userId
  }
  const activeId = getActiveAccountId()
  if (activeId) {
    return activeId.length > 16 ? activeId.slice(0, 16) : activeId
  }
  if (typeof localStorage !== 'undefined') {
    let localId = localStorage.getItem('hy_persistent_user_id')
    if (!localId) {
      const rand = typeof crypto?.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
        : Math.random().toString(36).slice(2, 12)
      localId = `usr_${rand}`
      localStorage.setItem('hy_persistent_user_id', localId)
    }
    return localId
  }
  return 'usr_local'
}

/**
 * Strictly determines whether an asset is an incoming shared asset received from
 * another user. Assets owned by the current user always return false.
 */
export function isIncomingSharedAsset(
  item: { isShared?: boolean; ownerUserId?: string; recipientUserId?: string; shareId?: string } | null | undefined,
  myUserId?: string,
): boolean {
  if (!item || item.isShared !== true) return false
  const activeId = (myUserId || getStableUserId()).trim().toLowerCase()
  if (!activeId) return false
  const ownerId = (item.ownerUserId || '').trim().toLowerCase()
  if (ownerId && ownerId === activeId) return false
  const recipientId = (item.recipientUserId || '').trim().toLowerCase()
  if (recipientId && recipientId !== activeId) return false
  return true
}

/**
 * Registers the current active user profile on the server registry.
 */
export async function autoRegisterCurrentProfile(): Promise<void> {
  try {
    const localProfile = await safeGetKv<UserProfile>('userProfile')
    const session = loadSession()
    const fullUserId = session?.userId?.trim() || undefined
    const shortUserId = fullUserId
      ? fullUserId.length > 16
        ? fullUserId.slice(0, 12)
        : fullUserId
      : getStableUserId()

    const dName = localProfile
      ? displayNameOf(localProfile)
      : session?.email?.split('@')[0] || 'کاربر حسابیار'

    await fetch('/api/v1/profiles/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: shortUserId,
        fullUserId,
        shortUserId,
        handle: localProfile?.handle?.trim() || undefined,
        displayName: dName,
        firstName: localProfile?.firstName || '',
        lastName: localProfile?.lastName || '',
        avatarUrl: localProfile?.avatarUrl || HUMAN_AVATARS[0],
        email: localProfile?.email || session?.email,
      }),
    })
  } catch {}
}

/**
 * Searches for a user either by User ID (from Settings) or by manual profile handle (@handle / username).
 * Queries the real server registry (plus cloud fallback when signed in).
 * Strictly returns null if not found (no sample profiles, no fake synthetic user generation).
 */
export async function lookupUserByIdOrHandle(rawInput: string): Promise<SharedUserProfile | null> {
  const query = toWesternDigits(rawInput).trim().replace(/^@+/, '')
  if (!query) return null

  const queryLower = query.toLowerCase()
  const stableId = getStableUserId()

  // 1. Check current local user profile & active session
  try {
    const localProfile = await safeGetKv<UserProfile>('userProfile')
    const session = loadSession()
    const activeUserId = session?.userId
      ? session.userId.length > 16
        ? session.userId.slice(0, 12)
        : session.userId
      : stableId

    const matchHandle = Boolean(localProfile?.handle && localProfile.handle.trim().toLowerCase() === queryLower)
    const matchId =
      queryLower === activeUserId.toLowerCase() ||
      queryLower === stableId.toLowerCase() ||
      Boolean(
        session?.userId &&
          (session.userId.toLowerCase() === queryLower ||
            session.userId.slice(0, 12).toLowerCase() === queryLower),
      )
    const matchEmail = Boolean(
      (localProfile?.email && localProfile.email.trim().toLowerCase() === queryLower) ||
        (session?.email && session.email.trim().toLowerCase() === queryLower),
    )

    if (matchHandle || matchId || matchEmail) {
      const dName = localProfile
        ? displayNameOf(localProfile)
        : session?.email?.split('@')[0] || 'کاربر حسابیار'
      return {
        userId: activeUserId,
        handle: localProfile?.handle?.trim() || `user_${activeUserId.slice(0, 6)}`,
        displayName: dName,
        firstName: localProfile?.firstName || dName.split(' ')[0] || 'کاربر',
        lastName: localProfile?.lastName || dName.split(' ')[1] || '',
        avatarUrl: localProfile?.avatarUrl || HUMAN_AVATARS[0],
        email: localProfile?.email || session?.email,
        sharedAt: new Date().toISOString(),
      }
    }
  } catch {}

  // 2. Query the real server profile registry (includes Supabase cloud fallback on backend)
  try {
    const res = await fetch(`/api/v1/profiles/lookup?q=${encodeURIComponent(query)}`)
    if (res.ok) {
      const json = await res.json()
      if (json.success && json.profile) {
        const p = json.profile
        return {
          userId: p.userId,
          handle: p.handle,
          displayName: p.displayName,
          firstName: p.firstName,
          lastName: p.lastName,
          avatarUrl: p.avatarUrl || HUMAN_AVATARS[0],
          email: p.email,
          sharedAt: new Date().toISOString(),
        }
      }
    }
  } catch {}

  // 3. Fallback: if user is signed into Supabase and searched by handle/ID, query Supabase RPC directly
  try {
    const session = loadSession()
    if (session?.accessToken) {
      const { lookupPublicProfile } = await import('./profileApi')
      const cloudProfile = await lookupPublicProfile(query)
      if (cloudProfile) {
        return {
          userId: cloudProfile.userId || cloudProfile.handle,
          handle: cloudProfile.handle,
          displayName: cloudProfile.displayName,
          avatarUrl: cloudProfile.avatarUrl || HUMAN_AVATARS[0],
          sharedAt: new Date().toISOString(),
        }
      }
    } else if (HANDLE_PATTERN.test(queryLower)) {
      // No active session; rely only on server registry & known profiles
    }
  } catch {}

  // 4. Fallback: check local known profiles
  try {
    const known = (await safeGetKv<SharedUserProfile[]>('hy_known_profiles')) ?? []
    const foundKnown = known.find(
      (u) =>
        u.handle.toLowerCase() === queryLower ||
        u.userId.toLowerCase() === queryLower ||
        (u.email && u.email.toLowerCase() === queryLower),
    )
    if (foundKnown) {
      return {
        ...foundKnown,
        avatarUrl: foundKnown.avatarUrl || HUMAN_AVATARS[0],
        sharedAt: new Date().toISOString(),
      }
    }
  } catch {}

  // User not found on server or locally
  return null
}

function sameShareUser(a: SharedUserProfile, b: SharedUserProfile): boolean {
  const aId = (a.userId || '').trim().toLowerCase()
  const bId = (b.userId || '').trim().toLowerCase()
  const aHandle = (a.handle || '').trim().toLowerCase().replace(/^@+/, '')
  const bHandle = (b.handle || '').trim().toLowerCase().replace(/^@+/, '')
  const aEmail = (a.email || '').trim().toLowerCase()
  const bEmail = (b.email || '').trim().toLowerCase()

  if (aId && bId && aId === bId) return true
  if (aHandle && bHandle && aHandle === bHandle) return true
  if (aEmail && bEmail && aEmail === bEmail) return true
  if (aId && bHandle && aId === bHandle) return true
  if (aHandle && bId && aHandle === bId) return true
  return false
}

/**
 * Gets the list of shared users for a specific asset.
 * Merges server, Supabase cloud shares, legacy shared ledger members, and local storage
 * so previously shared members are always visible and never duplicated when reopened.
 */
export async function getSharedUsers(
  kind: ShareAssetKind,
  id: string,
  options?: { shareId?: string },
): Promise<SharedUserProfile[]> {
  const cleanId = String(id).trim()
  const stored = (await safeGetKv<SharedUserProfile[]>(shareKey(kind, cleanId))) || []
  const merged: SharedUserProfile[] = []

  const pushUnique = (u: SharedUserProfile) => {
    const idx = merged.findIndex((m) => sameShareUser(m, u))
    if (idx === -1) {
      merged.push(u)
      return
    }
    const cur = merged[idx]
    // Preserve richer non-handle userId, displayName, email, and avatar when merging sources
    const curIdIsHandle =
      Boolean(cur.handle) && cur.userId.toLowerCase() === cur.handle.toLowerCase().replace(/^@+/, '')
    const uIdIsHandle =
      Boolean(u.handle) && u.userId.toLowerCase() === u.handle.toLowerCase().replace(/^@+/, '')
    merged[idx] = {
      ...cur,
      ...u,
      userId: !uIdIsHandle && u.userId ? u.userId : curIdIsHandle ? u.userId || cur.userId : cur.userId,
      handle: cur.handle || u.handle,
      displayName: cur.displayName && cur.displayName !== cur.handle ? cur.displayName : u.displayName || cur.displayName,
      avatarUrl: cur.avatarUrl || u.avatarUrl,
      email: cur.email || u.email,
      legacyLedger: cur.legacyLedger && u.legacyLedger,
    }
  }

  try {
    const res = await fetch(`/api/v1/shares/asset?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(cleanId)}`)
    const ct = res.headers?.get?.('content-type') ?? ''
    if (res.ok && (!ct || ct.includes('application/json'))) {
      const json = await res.json().catch(() => null)
      if (json?.success && Array.isArray(json.users)) {
        for (const u of json.users) pushUnique(u)
      }
    }
  } catch {}

  // Also merge outgoing shares from Supabase sharedAssetViews() (refreshing from cloud when signed in)
  try {
    const { replaceSharedAssets, sharedAssetViews } = await import('./shareInbox')
    let allCloud = sharedAssetViews()
    const session = loadSession()
    if (session?.accessToken) {
      const { listSharedAssets } = await import('./profileApi')
      const fresh = await listSharedAssets().catch(() => null)
      if (fresh) {
        allCloud = fresh
        replaceSharedAssets(fresh)
        await safeSetKv('sharedAssets', fresh)
      }
    }
    const cloudOutgoing = allCloud.filter(
      (item) => item.mine && item.kind === kind && String(item.localId).trim() === cleanId,
    )
    for (const item of cloudOutgoing) {
      pushUnique({
        userId: item.handle,
        handle: item.handle,
        displayName: item.displayName || item.handle,
        avatarUrl: HUMAN_AVATARS[0],
        sharedAt: item.updatedAt || new Date().toISOString(),
      })
    }
  } catch {}

  // Also include members of legacy shared_ledgers accounts so previous shares remain visible
  if (kind === 'account' && options?.shareId && !options.shareId.startsWith('share_') && !options.shareId.startsWith('cloud:')) {
    try {
      const session = loadSession()
      if (session?.accessToken) {
        const { listShareMembers } = await import('./share')
        const members = await listShareMembers(options.shareId)
        const myEmail = (session.email || '').trim().toLowerCase()
        for (const m of members) {
          const emailClean = (m.email || '').trim().toLowerCase()
          if (!emailClean || emailClean === myEmail || m.role === 'owner') continue
          const handleGuess = emailClean.split('@')[0] || emailClean
          pushUnique({
            userId: emailClean,
            handle: handleGuess,
            displayName: m.email,
            email: m.email,
            sharedAt: new Date().toISOString(),
            legacyLedger: true,
          })
        }
      }
    } catch {}
  }

  for (const loc of stored) pushUnique(loc)

  const finalUsers = merged.slice(0, 10)
  await safeSetKv(shareKey(kind, cleanId), finalUsers)
  return finalUsers
}

/**
 * Fetches outgoing share counts keyed by local assetId for a given asset kind.
 * Combines Express server shares, Supabase cloud shares, and cached local share records
 * so owned cards/assets consistently show "اشتراک گذاشته" badges after reload.
 */
export async function getOutgoingShareCounts(
  kind: ShareAssetKind,
  candidateAssetIds: string[] = [],
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  const setMax = (id: string, count: number) => {
    const clean = String(id).trim()
    if (!clean || count <= 0) return
    counts[clean] = Math.max(counts[clean] ?? 0, count)
  }

  // 1. Server outgoing counts
  try {
    const ownerUserId = getStableUserId()
    const res = await fetch(
      `/api/v1/shares/outgoing?ownerUserId=${encodeURIComponent(ownerUserId)}&kind=${encodeURIComponent(kind)}`,
    )
    if (res.ok && isJsonResponse(res)) {
      const json = await res.json().catch(() => null)
      if (json?.success && json.counts && typeof json.counts === 'object') {
        for (const [id, c] of Object.entries(json.counts as Record<string, unknown>)) {
          const n = Number(c)
          if (Number.isFinite(n) && n > 0) setMax(id, n)
        }
      }
    }
  } catch {}

  // 2. Supabase cloud outgoing shares
  try {
    const { replaceSharedAssets, sharedAssetViews } = await import('./shareInbox')
    let allCloud = sharedAssetViews()
    const session = loadSession()
    if (session?.accessToken) {
      const { listSharedAssets } = await import('./profileApi')
      const fresh = await listSharedAssets().catch(() => null)
      if (fresh) {
        allCloud = fresh
        replaceSharedAssets(fresh)
        await safeSetKv('sharedAssets', fresh)
      }
    }
    const cloudCounts = new Map<string, Set<string>>()
    for (const item of allCloud) {
      if (!item.mine || item.kind !== kind) continue
      const id = String(item.localId).trim()
      if (!id) continue
      const set = cloudCounts.get(id) ?? new Set<string>()
      set.add((item.handle || item.displayName || item.id).toLowerCase())
      cloudCounts.set(id, set)
    }
    for (const [id, set] of cloudCounts.entries()) {
      setMax(id, set.size)
    }
  } catch {}

  // 3. Cached local share lists for candidate assets
  for (const rawId of candidateAssetIds) {
    const id = String(rawId).trim()
    if (!id) continue
    try {
      const stored = await safeGetKv<SharedUserProfile[]>(shareKey(kind, id))
      if (Array.isArray(stored) && stored.length > 0) {
        setMax(id, stored.length)
      }
    } catch {}
  }

  return counts
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers?.get?.('content-type') ?? ''
  // Unit tests may omit headers on mocked Response objects
  if (!ct) return true
  return ct.toLowerCase().includes('application/json')
}

/**
 * Adds a user to the shared list for a specific asset.
 * Enforces a strict maximum of 10 users!
 * Persists to the REST API backend and/or Supabase cloud (when signed in) so sharing works in both server and static-hosted environments.
 */
export async function addSharedUser(
  kind: ShareAssetKind,
  id: string,
  user: SharedUserProfile,
  assetInfo?: Record<string, unknown> & {
    name?: string
    bankName?: string
    pan?: string
    accountNumber?: string
    balance?: number
    sheba?: string
    expiry?: string
  },
): Promise<{ success: boolean; total: number; message?: string }> {
  const cleanId = String(id).trim()
  const current = await getSharedUsers(kind, cleanId)

  // Enforce maximum 10 users limit
  if (current.length >= 10 && !current.some((u) => sameShareUser(u, user))) {
    throw new Error('امکان اشتراک‌گذاری حداکثر با ۱۰ کاربر وجود دارد. سقف ۱۰ کاربر تکمیل شده است.')
  }

  const localProfile = await safeGetKv<UserProfile>('userProfile')
  const session = loadSession()
  const stableId = getStableUserId()
  const ownerDisplayName =
    localProfile?.displayName?.trim() ||
    `${localProfile?.firstName?.trim() || ''} ${localProfile?.lastName?.trim() || ''}`.trim() ||
    (localProfile?.handle ? `@${localProfile.handle.replace(/^@+/, '')}` : '') ||
    session?.email?.trim() ||
    `کاربر ${stableId}`

  const defaultNames: Record<ShareAssetKind, string> = {
    card: 'کارت بانکی',
    account: 'حساب مالی',
    installment: 'برنامه اقساط',
    debt: 'بدهی / طلب',
    cheque: 'چک صیادی',
  }

  const resolvedAssetName = assetInfo?.name || assetInfo?.bankName || defaultNames[kind] || 'دارایی مالی'
  const cleanHandle = (user.handle || '').trim().replace(/^@+/, '').toLowerCase()

  let apiOk = false
  let apiError: string | null = null
  let apiHardRejection = false

  // 1. Try saving on the Express REST API backend
  try {
    const res = await fetch('/api/v1/shares/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assetKind: kind,
        assetId: cleanId,
        assetName: resolvedAssetName,
        assetDetails: assetInfo,
        ownerUserId: stableId,
        ownerDisplayName,
        granteeUser: user,
      }),
    })

    if (res.ok && isJsonResponse(res)) {
      const json = await res.json().catch(() => null)
      if (json && json.success === false) {
        apiError = json.error || 'ثبت اشتراک‌گذاری در سرور ناموفق بود'
        apiHardRejection = true
      } else {
        apiOk = true
      }
    } else if (isJsonResponse(res)) {
      const errJson = await res.json().catch(() => null)
      if (errJson?.error) {
        apiError = String(errJson.error)
        if (res.status === 400 && (apiError.includes('حداکثر با ۱۰ کاربر') || apiError.includes('نامعتبر'))) {
          apiHardRejection = true
        }
      }
    }
    // Non-JSON responses (e.g. static hosting 404/405 HTML page) leave apiOk=false so Supabase handles it.
  } catch {
    // Network error / no local API server: fall through to Supabase cloud
  }

  if (apiHardRejection && apiError) {
    throw new Error(apiError)
  }

  // 2. Also persist via Supabase cloud RPC when user is signed into a cloud account
  let cloudOk = false
  let cloudError: string | null = null
  if (session?.accessToken && cleanHandle && HANDLE_PATTERN.test(cleanHandle)) {
    try {
      const { stripSecrets } = await import('./profile')
      const { shareAssetWithHandle } = await import('./profileApi')
      const { replaceSharedAssets, sharedAssetViews } = await import('./shareInbox')
      const ownerHandle = localProfile?.handle?.replace(/^@+/, '').toLowerCase() || ''
      const safePayload = stripSecrets({
        ...(assetInfo ?? {}),
        name: resolvedAssetName,
        ownerUserId: stableId,
        ownerDisplayName,
        ...(ownerHandle ? { ownerHandle } : {}),
      })
      await shareAssetWithHandle(kind, cleanId, cleanHandle, safePayload)
      cloudOk = true

      const existingViews = sharedAssetViews()
      const nextView = {
        id: `${kind}:${cleanId}:${cleanHandle}`,
        kind,
        localId: cleanId,
        handle: cleanHandle,
        displayName: user.displayName || cleanHandle,
        payload: safePayload,
        updatedAt: new Date().toISOString(),
        mine: true,
      }
      replaceSharedAssets([
        nextView,
        ...existingViews.filter(
          (item) => !(item.mine && item.kind === kind && item.localId === cleanId && item.handle.toLowerCase() === cleanHandle),
        ),
      ])
    } catch (err) {
      cloudError = err instanceof Error ? err.message : 'ثبت اشتراک‌گذاری در ابر ناموفق بود'
    }
  }

  // If neither API backend nor Supabase cloud accepted the share, surface a clear error
  if (!apiOk && !cloudOk) {
    throw new Error(cloudError || apiError || 'ثبت اشتراک‌گذاری در سرور ناموفق بود')
  }

  // 3. Update local state (deduplicated across userId, handle, and email)
  const filtered = current.filter((u) => !sameShareUser(u, user))
  const updated: SharedUserProfile[] = [
    {
      ...user,
      sharedAt: new Date().toISOString(),
    },
    ...filtered,
  ].slice(0, 10)

  await safeSetKv(shareKey(kind, cleanId), updated)

  // Remember in known profiles cache
  try {
    const known = (await safeGetKv<SharedUserProfile[]>('hy_known_profiles')) ?? []
    const updatedKnown = [user, ...known.filter((k) => k.userId !== user.userId && k.handle !== user.handle)].slice(0, 30)
    await safeSetKv('hy_known_profiles', updatedKnown)
  } catch {}

  // Dispatch global event for instant UI sync
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent('hy-share-assets-updated', {
        detail: { kind, id: cleanId, users: updated },
      }),
    )
  }

  return { success: true, total: updated.length }
}

/**
 * Syncs updated details/status for an existing shared asset to all shared recipients on the server and Supabase cloud.
 */
export async function syncSharedAssetState(
  kind: ShareAssetKind,
  id: string,
  assetName: string,
  assetDetails: Record<string, unknown>,
): Promise<void> {
  const cleanId = String(id).trim()
  if (!cleanId) return

  try {
    await fetch('/api/v1/shares/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assetKind: kind,
        assetId: cleanId,
        ownerUserId: getStableUserId(),
        assetName,
        assetDetails,
      }),
    })
  } catch {
    // Offline or static host: ignore
  }

  // Also sync to Supabase cloud recipients when signed in
  try {
    const session = loadSession()
    if (!session?.accessToken) return
    const { stripSecrets } = await import('./profile')
    const { shareAssetWithHandle } = await import('./profileApi')
    const { sharedAssetViews } = await import('./shareInbox')
    const outgoing = sharedAssetViews().filter(
      (item) => item.mine && item.kind === kind && String(item.localId).trim() === cleanId,
    )
    if (!outgoing.length) return
    const safePayload = stripSecrets({ ...assetDetails, name: assetName })
    for (const item of outgoing) {
      if (HANDLE_PATTERN.test(item.handle.toLowerCase())) {
        await shareAssetWithHandle(kind, cleanId, item.handle, safePayload).catch(() => {})
      }
    }
  } catch {
    // Non-fatal
  }
}

/**
 * Revokes access of a shared user from an asset on both REST API and Supabase cloud.
 */
export async function removeSharedUser(
  kind: ShareAssetKind,
  id: string,
  targetUserIdOrHandle: string,
  shareId?: string,
  extraIdentifiers?: string[],
): Promise<number> {
  const cleanId = String(id).trim()
  const rawList = [targetUserIdOrHandle, ...(extraIdentifiers ?? [])]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
  const cleanTargets = new Set(
    rawList.map((v) => v.toLowerCase().replace(/^@+/, '')).filter(Boolean),
  )

  // 1. Revoke on Express REST API server
  try {
    await fetch('/api/v1/shares/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assetKind: kind,
        assetId: cleanId,
        granteeUserId: targetUserIdOrHandle,
        ...(shareId ? { shareId } : {}),
        ...(extraIdentifiers?.length ? { extraIdentifiers } : {}),
      }),
    })
  } catch {}

  // 2. Revoke on Supabase cloud when signed in
  try {
    const session = loadSession()
    if (session?.accessToken && cleanTargets.size > 0) {
      const { revokeAssetShare } = await import('./profileApi')
      const { replaceSharedAssets, sharedAssetViews } = await import('./shareInbox')
      const existingViews = sharedAssetViews()
      const matched = existingViews.filter(
        (item) =>
          item.mine &&
          item.kind === kind &&
          String(item.localId).trim() === cleanId &&
          (cleanTargets.has(item.handle.toLowerCase().replace(/^@+/, '')) ||
            cleanTargets.has((item.displayName || '').toLowerCase())),
      )
      const handlesToRevoke = new Set<string>(matched.map((m) => m.handle.toLowerCase().replace(/^@+/, '')))
      for (const t of cleanTargets) {
        if (HANDLE_PATTERN.test(t)) handlesToRevoke.add(t)
      }
      for (const handle of handlesToRevoke) {
        await revokeAssetShare(kind, cleanId, handle).catch(() => {})
      }
      if (handlesToRevoke.size > 0) {
        const nextViews = existingViews.filter(
          (item) =>
            !(
              item.mine &&
              item.kind === kind &&
              String(item.localId).trim() === cleanId &&
              handlesToRevoke.has(item.handle.toLowerCase().replace(/^@+/, ''))
            ),
        )
        replaceSharedAssets(nextViews)
        await safeSetKv('sharedAssets', nextViews)
      }
    }
  } catch {}

  // 3. Revoke locally
  const current = (await safeGetKv<SharedUserProfile[]>(shareKey(kind, cleanId))) || []
  const updated = current.filter((u) => {
    const uId = (u.userId || '').trim().toLowerCase()
    const uHandle = (u.handle || '').trim().toLowerCase().replace(/^@+/, '')
    const uEmail = (u.email || '').trim().toLowerCase()
    return !cleanTargets.has(uId) && !cleanTargets.has(uHandle) && !(uEmail && cleanTargets.has(uEmail))
  })

  await safeSetKv(shareKey(kind, cleanId), updated)

  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent('hy-share-assets-updated', {
        detail: { kind, id: cleanId, users: updated },
      }),
    )
  }

  return updated.length
}

/**
 * Revokes all outgoing shares for an asset when the owner deletes the asset.
 */
export async function revokeAllAssetShares(kind: ShareAssetKind, id: string): Promise<void> {
  const cleanId = String(id).trim()
  if (!cleanId) return

  const localUsers = (await safeGetKv<SharedUserProfile[]>(shareKey(kind, cleanId))) || []
  try {
    await fetch('/api/v1/shares/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assetKind: kind,
        assetId: cleanId,
        granteeUserId: '*',
      }),
    })
  } catch {}

  try {
    const session = loadSession()
    if (session?.accessToken) {
      const { revokeAssetShare } = await import('./profileApi')
      const { replaceSharedAssets, sharedAssetViews } = await import('./shareInbox')
      const existingViews = sharedAssetViews()
      const outgoing = existingViews.filter(
        (item) => item.mine && item.kind === kind && String(item.localId).trim() === cleanId,
      )
      const handles = new Set<string>()
      for (const o of outgoing) if (o.handle) handles.add(o.handle.toLowerCase().replace(/^@+/, ''))
      for (const u of localUsers) if (u.handle) handles.add(u.handle.toLowerCase().replace(/^@+/, ''))
      for (const h of handles) {
        if (HANDLE_PATTERN.test(h)) {
          await revokeAssetShare(kind, cleanId, h).catch(() => {})
        }
      }
      const nextViews = existingViews.filter(
        (item) => !(item.mine && item.kind === kind && String(item.localId).trim() === cleanId),
      )
      replaceSharedAssets(nextViews)
      await safeSetKv('sharedAssets', nextViews)
    }
  } catch {}

  await safeSetKv(shareKey(kind, cleanId), [])
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent('hy-share-assets-updated', {
        detail: { kind, id: cleanId, users: [] },
      }),
    )
  }
}

/**
 * Responds to an incoming asset share (accept or reject).
 * Persists rejection locally by both shareId AND canonical assetKey so rejected
 * invitations never re-appear from either the REST server or Supabase cloud.
 */
export async function respondIncomingShare(
  shareId: string,
  action: 'accept' | 'reject',
  meta?: { assetKind?: ShareAssetKind; assetId?: string; ownerUserId?: string },
): Promise<boolean> {
  const decision: 'accepted' | 'rejected' = action === 'reject' ? 'rejected' : 'accepted'
  const canonicalAssetKey =
    meta?.assetKind && meta?.assetId
      ? `${meta.assetKind}:${String(meta.assetId).trim().toLowerCase()}`
      : null

  const saveDecision = async () => {
    try {
      const map = (await safeGetKv<Record<string, 'accepted' | 'rejected'>>('hy_cloud_share_decisions')) ?? {}
      map[shareId] = decision
      if (canonicalAssetKey) map[canonicalAssetKey] = decision
      await safeSetKv('hy_cloud_share_decisions', map)
    } catch {}
  }

  // Always record locally first so UI converges immediately and never loops
  await saveDecision()

  const localProfile = await safeGetKv<UserProfile>('userProfile').catch(() => undefined)
  const myUserId = getStableUserId()
  const myHandle = localProfile?.handle || ''

  // Handle cloud-only Supabase share IDs gracefully (and persist tombstone on server too)
  if (shareId.startsWith('cloud:')) {
    if (action === 'reject' && canonicalAssetKey) {
      try {
        await fetch('/api/v1/shares/respond', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            shareId,
            action,
            assetKind: meta?.assetKind,
            assetId: meta?.assetId,
            ownerUserId: meta?.ownerUserId,
            granteeUserId: myUserId,
            granteeHandle: myHandle,
          }),
        })
      } catch {}
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('hy-share-assets-updated'))
    }
    return true
  }
  try {
    const res = await fetch('/api/v1/shares/respond', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        shareId,
        action,
        assetKind: meta?.assetKind,
        assetId: meta?.assetId,
        ownerUserId: meta?.ownerUserId,
        granteeUserId: myUserId,
        granteeHandle: myHandle,
      }),
    })
    if (res.ok) {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('hy-share-assets-updated'))
      }
      return true
    }
  } catch {}
  return false
}

/**
 * Fetches assets shared WITH the current user from the server and Supabase cloud.
 */
export async function fetchIncomingShares(): Promise<IncomingSharedAsset[]> {
  const results: IncomingSharedAsset[] = []
  const seenKey = (kind: string, assetId: string, owner: string) =>
    `${kind}:${String(assetId).trim().toLowerCase()}:${String(owner).trim().toLowerCase()}`
  const assetKey = (kind: string, assetId: string) =>
    `${kind}:${String(assetId).trim().toLowerCase()}`
  const seen = new Set<string>()
  const blockedAssets = new Set<string>()
  const decisions = (await safeGetKv<Record<string, 'accepted' | 'rejected'>>('hy_cloud_share_decisions')) ?? {}

  try {
    const localProfile = await safeGetKv<UserProfile>('userProfile')
    const userId = getStableUserId()
    const handle = localProfile?.handle || ''

    const res = await fetch(
      `/api/v1/shares/incoming?userId=${encodeURIComponent(userId)}&handle=${encodeURIComponent(handle)}`,
    )
    if (res.ok && isJsonResponse(res)) {
      const json = await res.json().catch(() => null)
      if (json?.success && Array.isArray(json.shares)) {
        for (const s of json.shares) {
          const ak = assetKey(s.assetKind, s.assetId)
          const effectiveStatus: 'pending' | 'accepted' | 'rejected' =
            s.status === 'rejected' || decisions[s.id] === 'rejected' || decisions[ak] === 'rejected'
              ? 'rejected'
              : s.status === 'accepted' || decisions[s.id] === 'accepted' || decisions[ak] === 'accepted'
                ? 'accepted'
                : 'pending'
          if (effectiveStatus === 'rejected') {
            blockedAssets.add(ak)
            seen.add(seenKey(s.assetKind, s.assetId, s.ownerUserId))
            continue
          }
          const item: IncomingSharedAsset = {
            id: s.id,
            assetKind: s.assetKind,
            assetId: s.assetId,
            assetName: s.assetName,
            assetDetails: s.assetDetails,
            ownerUserId: s.ownerUserId,
            ownerDisplayName: s.ownerDisplayName,
            status: effectiveStatus,
            sharedAt: s.sharedAt,
            updatedAt: s.updatedAt,
          }
          results.push(item)
          seen.add(seenKey(item.assetKind, item.assetId, item.ownerUserId))
        }
      }
    }
  } catch {}

  // Also merge incoming shares from Supabase cloud
  try {
    const { replaceSharedAssets, sharedAssetViews } = await import('./shareInbox')
    let allCloud = sharedAssetViews()
    const session = loadSession()
    if (session?.accessToken) {
      const { listSharedAssets } = await import('./profileApi')
      const fresh = await listSharedAssets().catch(() => null)
      if (fresh) {
        allCloud = fresh
        replaceSharedAssets(fresh)
        await safeSetKv('sharedAssets', fresh)
      }
    }
    const cloudIncoming = allCloud.filter((item) => !item.mine)
    for (const row of cloudIncoming) {
      const cloudShareId = `cloud:${row.id}`
      const p = (row.payload ?? {}) as Record<string, unknown>
      const payloadOwnerId = typeof p.ownerUserId === 'string' ? p.ownerUserId.trim() : ''
      const payloadOwnerHandle = typeof p.ownerHandle === 'string' ? p.ownerHandle.trim().replace(/^@+/, '') : ''
      const payloadOwnerName = typeof p.ownerDisplayName === 'string' ? p.ownerDisplayName.trim() : ''
      const ownerId = payloadOwnerId || (payloadOwnerHandle ? `@${payloadOwnerHandle}` : '') || 'cloud_owner'
      const resolvedOwnerName =
        payloadOwnerName ||
        (payloadOwnerHandle ? `@${payloadOwnerHandle}` : '') ||
        (typeof p.holder === 'string' && p.holder.trim() ? p.holder.trim() : '') ||
        'مالک حساب'
      const ak = assetKey(row.kind, row.localId)
      const k = seenKey(row.kind, row.localId, ownerId)
      if (blockedAssets.has(ak) || decisions[cloudShareId] === 'rejected' || decisions[ak] === 'rejected') {
        continue
      }
      const assetDup = results.some(
        (existing) =>
          existing.assetKind === row.kind &&
          String(existing.assetId).trim().toLowerCase() === String(row.localId).trim().toLowerCase(),
      )
      if (seen.has(k) || assetDup) continue
      seen.add(k)
      const name = String(p.name || p.bankName || p.party || 'دارایی مشترک')
      results.push({
        id: cloudShareId,
        assetKind: row.kind,
        assetId: row.localId,
        assetName: name,
        assetDetails: p,
        ownerUserId: ownerId,
        ownerDisplayName: resolvedOwnerName,
        status: decisions[cloudShareId] || decisions[ak] || 'pending',
        sharedAt: row.updatedAt || new Date().toISOString(),
        updatedAt: row.updatedAt,
      })
    }
  } catch {}

  return results
}
