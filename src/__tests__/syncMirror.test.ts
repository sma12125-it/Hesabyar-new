import { afterEach, describe, expect, it, vi } from 'vitest'
import { getLastSyncStatus, pullSnapshot, pushSnapshot, type CloudSession } from '../lib/sync'

vi.mock('../lib/supabaseClient', () => ({
  getSupabaseClient: () => ({ auth: { signOut: async () => ({ error: null }) } }),
  getSupabaseSettings: () => ({ url: 'https://example.supabase.co', anonKey: 'anon', isCustom: false }),
}))

function installBrowser() {
  const store = new Map<string, string>()
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size
    },
  }
  Object.assign(globalThis, {
    localStorage,
    window: { localStorage, dispatchEvent: () => true },
  })
}

const SESSION: CloudSession = {
  accessToken: 'jwt-valid',
  userId: '11111111-1111-1111-1111-111111111111',
  email: 'user@example.com',
}

describe('online sync and mirror resilience', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('does not treat an empty PATCH [] response from Supabase as a successful write', async () => {
    installBrowser()
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/rpc/push_snapshot')) {
        return new Response(JSON.stringify({ message: 'function not found' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (url.includes('/rest/v1/snapshots?on_conflict=user_id') && init?.method === 'POST') {
        return new Response(JSON.stringify({ message: 'conflict' }), {
          status: 409,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (url.includes('/rest/v1/snapshots?user_id=eq.') && init?.method === 'PATCH') {
        return new Response('[]', {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (url === '/api/v1/sync/snapshot' && init?.method === 'POST') {
        return new Response(JSON.stringify({ success: true, updatedAt: 2000 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    await pushSnapshot(SESSION, { updatedAt: 2000, data: { transactions: [] } }, null)
    const status = getLastSyncStatus()
    expect(status.supabaseOk).toBe(false)
    expect(status.mirrorOk).toBe(true)
    expect(status.supabaseError).toContain('ردیف کاربر')
  })

  it('marks both Supabase and mirror ok when both accept the snapshot', async () => {
    installBrowser()
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/rpc/push_snapshot')) {
        return new Response(JSON.stringify({ ok: true, updated_at: '2026-12-31T12:00:00.000Z' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (url.includes('/rest/v1/snapshots?on_conflict=user_id') && init?.method === 'POST') {
        return new Response(JSON.stringify([{ updated_at: '2026-12-31T12:00:00.000Z' }]), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (url === '/api/v1/sync/snapshot' && init?.method === 'POST') {
        return new Response(JSON.stringify({ success: true, updatedAt: 1798718400000 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    await pushSnapshot(SESSION, { updatedAt: 1000, data: { transactions: [{ id: 't1', updatedAt: 1000 }] } }, null)
    const status = getLastSyncStatus()
    expect(status.supabaseOk).toBe(true)
    expect(status.mirrorOk).toBe(true)
    expect(status.supabaseError).toBe('')
    expect(status.mirrorError).toBe('')
  })

  it('flags targetsDiffer and merges rows when Supabase and mirror diverge', async () => {
    installBrowser()
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/v1/sync/snapshot') {
        return new Response(
          JSON.stringify({
            success: true,
            updatedAt: 2000,
            data: { transactions: [{ id: 'tx-mirror', updatedAt: 2000 }] },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      if (url.includes('/rest/v1/snapshots')) {
        return new Response(
          JSON.stringify([
            {
              updated_at: '2026-12-31T12:00:00.000Z',
              payload: { transactions: [{ id: 'tx-supa', updatedAt: 1000 }] },
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const pulled = await pullSnapshot<{ transactions: Array<{ id: string }> }>(SESSION)
    expect(pulled?.source).toBe('merged')
    expect(pulled?.targetsDiffer).toBe(true)
    const ids = pulled?.data.transactions.map((t) => t.id).sort()
    expect(ids).toEqual(['tx-mirror', 'tx-supa'])
  })

  it('flags supabaseOnlyMissingMirror when Supabase has data but mirror is empty', async () => {
    installBrowser()
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === '/api/v1/sync/snapshot') {
        return new Response(JSON.stringify({ success: true, data: null, updatedAt: 0 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      if (url.includes('/rest/v1/snapshots')) {
        return new Response(
          JSON.stringify([
            {
              updated_at: '2026-12-31T12:00:00.000Z',
              payload: { transactions: [{ id: 'tx-supa', updatedAt: 1000 }] },
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const pulled = await pullSnapshot<{ transactions: Array<{ id: string }> }>(SESSION)
    expect(pulled?.source).toBe('supabase')
    expect(pulled?.supabaseOnlyMissingMirror).toBe(true)
  })
})
