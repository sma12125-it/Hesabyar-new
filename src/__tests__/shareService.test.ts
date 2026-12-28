import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  registerUserProfile,
  lookupUserProfile,
  shareAssetWithUser,
  getAssetShares,
  revokeAssetShare,
  getIncomingSharesForUser,
} from '../server/shareService'

describe('server shareService', () => {
  let tempDataDir: string
  let prevDataDir: string | undefined

  beforeAll(() => {
    prevDataDir = process.env.HESABYAR_DATA_DIR
    tempDataDir = mkdtempSync(join(tmpdir(), 'hesabyar-share-test-'))
    process.env.HESABYAR_DATA_DIR = tempDataDir
  })

  afterAll(() => {
    if (prevDataDir === undefined) {
      delete process.env.HESABYAR_DATA_DIR
    } else {
      process.env.HESABYAR_DATA_DIR = prevDataDir
    }
    if (tempDataDir) {
      rmSync(tempDataDir, { recursive: true, force: true })
    }
  })

  it('registers and looks up a real user profile', () => {
    const registered = registerUserProfile({
      userId: 'usr_test_ali',
      handle: 'ali_rezaei',
      displayName: 'علی رضایی',
      firstName: 'علی',
      lastName: 'رضایی',
      avatarUrl: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=240',
      email: 'ali@example.com',
    })

    expect(registered.userId).toBe('usr_test_ali')
    expect(registered.handle).toBe('ali_rezaei')

    // Lookup by handle with @
    const byHandle = lookupUserProfile('@ali_rezaei')
    expect(byHandle).not.toBeNull()
    expect(byHandle?.displayName).toBe('علی رضایی')
    expect(byHandle?.userId).toBe('usr_test_ali')

    // Lookup by userId
    const byId = lookupUserProfile('usr_test_ali')
    expect(byId).not.toBeNull()
    expect(byId?.handle).toBe('ali_rezaei')

    // Lookup by non-existent query returns null (strictly no fake sample user generation)
    const notFound = lookupUserProfile('usr_unknown_random_user_999')
    expect(notFound).toBeNull()
  })

  it('shares an asset and enforces maximum 10 users capacity', () => {
    const assetId = `acc_test_unique_${Date.now()}_${Math.random().toString(36).slice(2)}`

    for (let i = 1; i <= 10; i++) {
      const res = shareAssetWithUser({
        assetKind: 'account',
        assetId,
        assetName: 'حساب بانک صادرات',
        ownerUserId: 'usr_owner_1',
        ownerDisplayName: 'محمد صاحب‌حساب',
        granteeUser: {
          userId: `usr_grantee_${i}`,
          handle: `user_grantee_${i}`,
          displayName: `عضو مجاز ${i}`,
          avatarUrl: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=240',
        },
      })
      expect(res.success).toBe(true)
      expect(res.total).toBe(i)
    }

    const currentShares = getAssetShares('account', assetId)
    expect(currentShares.length).toBe(10)

    // Attempting to add an 11th user should throw max capacity error
    expect(() =>
      shareAssetWithUser({
        assetKind: 'account',
        assetId,
        assetName: 'حساب بانک صادرات',
        ownerUserId: 'usr_owner_1',
        granteeUser: {
          userId: 'usr_grantee_11',
          handle: 'user_grantee_11',
          displayName: 'عضو مجاز ۱۱',
        },
      }),
    ).toThrow('حداکثر با ۱۰ کاربر')

    // Revoking 1 user allows adding again
    const revokeRes = revokeAssetShare('account', assetId, 'usr_grantee_1')
    expect(revokeRes.success).toBe(true)
    expect(revokeRes.remaining).toBe(9)

    const reAddRes = shareAssetWithUser({
      assetKind: 'account',
      assetId,
      assetName: 'حساب بانک صادرات',
      ownerUserId: 'usr_owner_1',
      granteeUser: {
        userId: 'usr_grantee_11',
        handle: 'user_grantee_11',
        displayName: 'عضو مجاز ۱۱',
      },
    })
    expect(reAddRes.success).toBe(true)
    expect(reAddRes.total).toBe(10)
  })

  it('retrieves incoming shares for a recipient user', () => {
    const cardId = 'card_test_incoming_789'

    shareAssetWithUser({
      assetKind: 'card',
      assetId: cardId,
      assetName: 'کارت بانک ملت',
      assetDetails: { bankName: 'بانک ملت', pan: '6104-3378-9999-1111' },
      ownerUserId: 'usr_owner_boss',
      ownerDisplayName: 'امیر مدیر',
      granteeUser: {
        userId: 'usr_recipient_sara',
        handle: 'sara_recipient',
        displayName: 'سارا تقوی',
      },
    })

    const saraShares = getIncomingSharesForUser('usr_recipient_sara', 'sara_recipient')
    expect(saraShares.length).toBeGreaterThanOrEqual(1)
    const foundCard = saraShares.find((s) => s.assetId === cardId)
    expect(foundCard).toBeDefined()
    expect(foundCard?.ownerDisplayName).toBe('امیر مدیر')
    expect(foundCard?.assetName).toBe('کارت بانک ملت')
  })

  it('uses strict exact match in getIncomingSharesForUser, excludes owner, and resolves owner name from profiles', () => {
    registerUserProfile({
      userId: 'usr_exact_owner',
      handle: 'exact_owner_handle',
      displayName: 'زهرا کریمی',
    })

    const uniqueAccId = `acc_strict_${Date.now()}`
    const sharedRes = shareAssetWithUser({
      assetKind: 'account',
      assetId: uniqueAccId,
      assetName: 'حساب بانک ملی',
      ownerUserId: 'usr_exact_owner',
      ownerDisplayName: 'مالک حساب', // Generic should be resolved from registered profile
      granteeUser: {
        userId: 'usr_exact_grantee',
        handle: 'ali_rezaei_unique',
        displayName: 'علی رضایی',
      },
    })
    expect(sharedRes.share.ownerDisplayName).toBe('زهرا کریمی')

    // Querying as owner must NOT return own share as incoming
    const ownerIncoming = getIncomingSharesForUser('usr_exact_owner', 'exact_owner_handle')
    expect(ownerIncoming.some((s) => s.assetId === uniqueAccId)).toBe(false)

    // Substring userId or handle must NOT match (fixes includes("") & partial match leak)
    const partialMatch = getIncomingSharesForUser('usr_exact_grantee_super', 'ali_rezaei_unique_2')
    expect(partialMatch.some((s) => s.assetId === uniqueAccId)).toBe(false)

    // Exact match returns it
    const exactMatch = getIncomingSharesForUser('usr_exact_grantee', 'ali_rezaei_unique')
    expect(exactMatch.some((s) => s.assetId === uniqueAccId)).toBe(true)

    // Leave share by shareId also revokes cleanly on server
    const revokeByShareId = revokeAssetShare('account', `shared_${sharedRes.share.id}`, 'usr_exact_grantee', sharedRes.share.id)
    expect(revokeByShareId.success).toBe(true)
    const afterLeave = getIncomingSharesForUser('usr_exact_grantee', 'ali_rezaei_unique')
    expect(afterLeave.some((s) => s.assetId === uniqueAccId)).toBe(false)
  })

  it('registers multiple users without overwriting each other and supports UUID prefix & Persian digit lookup', () => {
    const uuidA = '11111111-aaaa-4111-8111-111111111111'
    const uuidB = '22222222-bbbb-4222-8222-222222222222'
    registerUserProfile({
      userId: '11111111-aaa',
      fullUserId: uuidA,
      shortUserId: '11111111-aaa',
      handle: 'user_111111',
      displayName: 'کاربر اول',
    })
    registerUserProfile({
      userId: '22222222-bbb',
      fullUserId: uuidB,
      shortUserId: '22222222-bbb',
      handle: 'user_222222',
      displayName: 'کاربر دوم',
    })
    registerUserProfile({
      userId: 'usr_9876',
      handle: 'reza_9876',
      displayName: 'رضا',
    })

    expect(lookupUserProfile(uuidA)?.displayName).toBe('کاربر اول')
    expect(lookupUserProfile('11111111-aaa')?.displayName).toBe('کاربر اول')
    expect(lookupUserProfile(uuidB)?.displayName).toBe('کاربر دوم')
    expect(lookupUserProfile('usr_۹۸۷۶')?.displayName).toBe('رضا')
  })

  it('shares, syncs, strips secrets, and revokes installment, debt, and cheque assets', async () => {
    const { syncAssetShareDetails } = await import('../server/shareService')
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const ownerId = `usr_commit_owner_${suffix}`
    const grantee = {
      userId: `usr_commit_member_${suffix}`,
      handle: `member_${suffix}`,
      displayName: 'مریم شریک',
    }

    const planId = `plan_${suffix}`
    const debtId = `debt_${suffix}`
    const chequeId = `cheque_${suffix}`

    const planRes = shareAssetWithUser({
      assetKind: 'installment',
      assetId: planId,
      assetName: 'وام مسکن',
      assetDetails: { installmentAmount: 5_000_000, totalCount: 12, cvv: '999', pin: '1234' },
      ownerUserId: ownerId,
      ownerDisplayName: 'امیر',
      granteeUser: grantee,
    })
    expect(planRes.success).toBe(true)
    expect(planRes.share.assetDetails).not.toHaveProperty('cvv')
    expect(planRes.share.assetDetails).not.toHaveProperty('pin')

    shareAssetWithUser({
      assetKind: 'debt',
      assetId: debtId,
      assetName: 'قرض سفر',
      assetDetails: { party: 'حسین', amount: 2_000_000, status: 'active' },
      ownerUserId: ownerId,
      granteeUser: grantee,
    })

    shareAssetWithUser({
      assetKind: 'cheque',
      assetId: chequeId,
      assetName: 'چک رهن',
      assetDetails: { party: 'مالک', bankName: 'بانک ملی', amount: 10_000_000, status: 'pending' },
      ownerUserId: ownerId,
      granteeUser: grantee,
    })

    const incomingBeforeSync = getIncomingSharesForUser(grantee.userId, grantee.handle)
    expect(incomingBeforeSync.some((s) => s.assetKind === 'installment' && s.assetId === planId)).toBe(true)
    expect(incomingBeforeSync.some((s) => s.assetKind === 'debt' && s.assetId === debtId)).toBe(true)
    expect(incomingBeforeSync.some((s) => s.assetKind === 'cheque' && s.assetId === chequeId)).toBe(true)

    // Non-owner cannot sync owned share details
    const blockedSync = syncAssetShareDetails({
      assetKind: 'debt',
      assetId: debtId,
      ownerUserId: 'usr_attacker',
      assetName: 'جعلی',
      assetDetails: { status: 'settled' },
    })
    expect(blockedSync.updatedCount).toBe(0)

    // Owner sync updates status and strips secrets
    const ownerSync = syncAssetShareDetails({
      assetKind: 'debt',
      assetId: debtId,
      ownerUserId: ownerId,
      assetName: 'قرض سفر (تسویه)',
      assetDetails: { status: 'settled', settledAt: '2026-11-26', password: 'leak' },
    })
    expect(ownerSync.updatedCount).toBe(1)

    const updatedDebtShare = getIncomingSharesForUser(grantee.userId, grantee.handle).find(
      (s) => s.assetKind === 'debt' && s.assetId === debtId,
    )
    expect(updatedDebtShare?.assetDetails?.status).toBe('settled')
    expect(updatedDebtShare?.assetDetails).not.toHaveProperty('password')

    revokeAssetShare('cheque', chequeId, grantee.userId)
    expect(getAssetShares('cheque', chequeId)).toHaveLength(0)
  })
})

