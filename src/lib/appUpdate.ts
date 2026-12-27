export interface RemoteBuildInfo {
  version: string
  buildId: string
  commitSha?: string
  builtAt: string
}

const APPLYING_KEY = 'hy-applying-update'
const LAST_ATTEMPT_KEY = 'hy-update-last-attempt'
const DISMISSED_KEY = 'hy-update-dismissed-id'
const UPDATE_PARAM = 'hy_upd'
const RETRY_COOLDOWN_MS = 90_000

export const UPDATE_CHECK_EVENT = 'hy-check-app-update'

export function getCurrentBuildInfo(): AppBuildInfo {
  if (typeof __APP_BUILD_INFO__ !== 'undefined' && __APP_BUILD_INFO__?.buildId) {
    return __APP_BUILD_INFO__
  }
  return {
    version: '0.5.0',
    buildId: 'dev-local',
    commitSha: '',
    builtAt: '',
  }
}

export function isNewerBuild(current: AppBuildInfo, remote: RemoteBuildInfo | null | undefined): boolean {
  if (!remote || typeof remote.buildId !== 'string' || !remote.buildId.trim()) return false
  if (current.buildId === 'dev-local' || remote.buildId === 'dev-local') return false
  return remote.buildId !== current.buildId
}

export function getDismissedBuildId(): string | null {
  try {
    return sessionStorage.getItem(DISMISSED_KEY)
  } catch {
    return null
  }
}

export function dismissBuildId(buildId: string): void {
  try {
    sessionStorage.setItem(DISMISSED_KEY, buildId)
  } catch {
    // ignore storage errors
  }
}

export function markUpdateAttempted(buildId: string, now = Date.now()): void {
  try {
    sessionStorage.setItem(APPLYING_KEY, '1')
    sessionStorage.setItem(LAST_ATTEMPT_KEY, JSON.stringify({ buildId, at: now }))
    sessionStorage.removeItem(DISMISSED_KEY)
  } catch {
    // ignore storage errors
  }
}

export function wasRecentlyAttempted(buildId: string, now = Date.now()): boolean {
  try {
    const raw = sessionStorage.getItem(LAST_ATTEMPT_KEY)
    if (!raw) return false
    const parsed = JSON.parse(raw) as { buildId?: string; at?: number }
    if (!parsed || parsed.buildId !== buildId || typeof parsed.at !== 'number') return false
    return now - parsed.at < RETRY_COOLDOWN_MS
  } catch {
    return false
  }
}

export function isApplyingUserUpdate(): boolean {
  try {
    return sessionStorage.getItem(APPLYING_KEY) === '1'
  } catch {
    return false
  }
}

export function cleanupUpdateQueryParam(): { justUpdated: boolean } {
  let justUpdated = false
  try {
    if (sessionStorage.getItem(APPLYING_KEY) === '1') {
      justUpdated = true
      sessionStorage.removeItem(APPLYING_KEY)
    }
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    try {
      const url = new URL(window.location.href)
      if (url.searchParams.has(UPDATE_PARAM)) {
        justUpdated = true
        url.searchParams.delete(UPDATE_PARAM)
        const cleanUrl = `${url.pathname}${url.search}${url.hash}`
        window.history.replaceState(window.history.state, '', cleanUrl)
      }
    } catch {
      // ignore URL errors
    }
  }
  return { justUpdated }
}

function getVersionUrl(): string {
  const base = import.meta.env.BASE_URL || '/'
  const normalizedBase = base.endsWith('/') ? base : `${base}/`
  return `${normalizedBase}version.json?t=${Date.now()}`
}

export async function fetchRemoteBuildInfo(signal?: AbortSignal): Promise<RemoteBuildInfo | null> {
  if (typeof window === 'undefined' || !navigator.onLine) return null
  try {
    const res = await fetch(getVersionUrl(), {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store',
        Pragma: 'no-cache',
      },
      signal,
    })
    if (!res.ok) return null
    const contentType = res.headers.get('content-type') || ''
    if (!contentType.includes('json')) return null
    const data = (await res.json()) as Partial<RemoteBuildInfo>
    if (!data || typeof data.buildId !== 'string' || !data.buildId.trim()) return null
    return {
      version: typeof data.version === 'string' && data.version.trim() ? data.version.trim() : '0.5.0',
      buildId: data.buildId.trim(),
      commitSha: typeof data.commitSha === 'string' ? data.commitSha.trim() : '',
      builtAt: typeof data.builtAt === 'string' ? data.builtAt : '',
    }
  } catch {
    return null
  }
}

export async function applyAppUpdate(targetBuildId?: string): Promise<void> {
  if (targetBuildId) {
    markUpdateAttempted(targetBuildId)
  } else {
    try {
      sessionStorage.setItem(APPLYING_KEY, '1')
    } catch {
      // ignore
    }
  }

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations()
      for (const reg of registrations) {
        try {
          reg.active?.postMessage({ type: 'CLEAR_CACHES_FOR_UPDATE' })
          reg.waiting?.postMessage({ type: 'SKIP_WAITING' })
          await reg.update()
        } catch {
          // continue updating other registrations
        }
        try {
          await reg.unregister()
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore SW cleanup errors
  }

  try {
    if ('caches' in window) {
      const keys = await caches.keys()
      await Promise.all(keys.map((key) => caches.delete(key)))
    }
  } catch {
    // ignore CacheStorage cleanup errors
  }

  try {
    localStorage.removeItem('hy-offline-ready')
  } catch {
    // ignore
  }

  if (typeof window !== 'undefined') {
    const url = new URL(window.location.href)
    url.searchParams.set(UPDATE_PARAM, String(Date.now()))
    window.location.replace(url.toString())
  }
}

export function triggerManualUpdateCheck(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(UPDATE_CHECK_EVENT))
  }
}
