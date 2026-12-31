import { beforeEach, describe, expect, it } from 'vitest'
import {
  getActiveDbName,
  listLocalAccountsSafe,
  registerLocalAccount,
  registerOrUpdateCloudAccount,
  scopedKey,
  setActiveAccountId,
  updateAccountPasswordInRegistry,
  verifyLocalAccountCredentials,
} from '../lib/accountRegistry'

class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length() {
    return this.map.size
  }
  clear() {
    this.map.clear()
  }
  getItem(key: string) {
    return this.map.get(key) ?? null
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null
  }
  removeItem(key: string) {
    this.map.delete(key)
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value))
  }
}

describe('multi-account database and storage isolation', () => {
  beforeEach(() => {
    const ls = new MemoryStorage()
    Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true })
    Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true })
  })

  it('gives every new local account its own isolated database and namespaced keys', async () => {
    const accA = await registerLocalAccount({ email: 'ali@example.com', password: 'passwordA1', displayName: 'علی' })
    const accB = await registerLocalAccount({ email: 'sara@example.com', password: 'passwordB2', displayName: 'سارا' })

    expect(accA.id).not.toBe(accB.id)
    expect(accA.dbName).not.toBe(accB.dbName)
    expect(accA.dbName).toMatch(/^hesabyar_acc_/)
    expect(accB.dbName).toMatch(/^hesabyar_acc_/)

    setActiveAccountId(accA.id)
    expect(getActiveDbName()).toBe(accA.dbName)
    expect(scopedKey('hy-app-lock')).toBe(`hy-app-lock::${accA.id}`)
    expect(scopedKey('hy-online-sync-enabled')).toBe(`hy-online-sync-enabled::${accA.id}`)

    setActiveAccountId(accB.id)
    expect(getActiveDbName()).toBe(accB.dbName)
    expect(scopedKey('hy-app-lock')).toBe(`hy-app-lock::${accB.id}`)
    expect(scopedKey('hy-online-sync-enabled')).toBe(`hy-online-sync-enabled::${accB.id}`)
  })

  it('rejects duplicate emails and verifies passwords strictly per account', async () => {
    await registerLocalAccount({ email: 'user1@example.com', password: 'secret-one' })
    await expect(
      registerLocalAccount({ email: 'USER1@example.com', password: 'secret-two' }),
    ).rejects.toThrow()

    const user2 = await registerLocalAccount({ email: 'user2@example.com', password: 'secret-two' })

    expect(await verifyLocalAccountCredentials('user1@example.com', 'secret-two')).toBeNull()
    expect(await verifyLocalAccountCredentials('user1@example.com', 'secret-one')).not.toBeNull()
    expect(await verifyLocalAccountCredentials('user2@example.com', 'secret-two')).not.toBeNull()

    await updateAccountPasswordInRegistry(user2.id, 'new-secret-2')
    expect(await verifyLocalAccountCredentials('user2@example.com', 'secret-two')).toBeNull()
    expect(await verifyLocalAccountCredentials('user2@example.com', 'new-secret-2')).not.toBeNull()
    // Account 1 remains completely untouched
    expect(await verifyLocalAccountCredentials('user1@example.com', 'secret-one')).not.toBeNull()
  })

  it('preserves legacy database exclusively for the pre-existing account and isolates new cloud accounts', async () => {
    localStorage.setItem(
      'hy-cloud-session',
      JSON.stringify({
        accessToken: 'tok_legacy',
        userId: 'cloud-legacy-1',
        email: 'owner@example.com',
      }),
    )

    // Pre-existing account owns legacy `hesabyar` DB
    expect(getActiveDbName()).toBe('hesabyar')

    // Newly created local account on the same device gets a brand-new isolated DB
    const freshLocal = await registerLocalAccount({ email: 'fresh@example.com', password: 'fresh-password' })
    expect(freshLocal.dbName).not.toBe('hesabyar')

    // Another cloud account also gets its own isolated DB
    const freshCloud = await registerOrUpdateCloudAccount({ userId: 'cloud-user-2', email: 'second@example.com' })
    expect(freshCloud.dbName).not.toBe('hesabyar')
    expect(freshCloud.dbName).not.toBe(freshLocal.dbName)
  })

  it('never exposes salts or password hashes in safe account summaries', async () => {
    await registerLocalAccount({ email: 'safe@example.com', password: 'super-secret-password' })
    const list = listLocalAccountsSafe()
    expect(list).toHaveLength(1)
    expect(JSON.stringify(list)).not.toContain('hash')
    expect(JSON.stringify(list)).not.toContain('salt')
    expect(JSON.stringify(list)).not.toContain('super-secret-password')
  })
})
