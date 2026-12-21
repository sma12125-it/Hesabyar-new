import { describe, expect, it } from 'vitest'
import {
  buildFireTimestamp,
  buildScheduledReminders,
  clampLeadDays,
  collectDueAlerts,
  computeScheduledTrigger,
  createEmptyNotificationState,
  formatReminderBody,
  normalizeTimeHHmm,
  unreadHistoryCount,
} from '../lib/notificationCenter'
import type { DebtLoan, InstallmentItem, InstallmentPlan } from '../types'

describe('notificationCenter', () => {
  it('normalizes time and clamps lead days safely', () => {
    expect(normalizeTimeHHmm('9:5')).toBe('09:05')
    expect(normalizeTimeHHmm('23:59')).toBe('23:59')
    expect(normalizeTimeHHmm('25:00')).toBe('09:00')
    expect(normalizeTimeHHmm('invalid')).toBe('09:00')
    expect(clampLeadDays(-5)).toBe(0)
    expect(clampLeadDays(99)).toBe(60)
    expect(clampLeadDays(3.7)).toBe(4)
  })

  it('computes before-due and exact-date trigger timestamps accurately', () => {
    const before = computeScheduledTrigger('2026-12-25', 'before-due', 3, undefined, '08:30')
    expect(before).not.toBeNull()
    expect(before!.triggerIso).toBe('2026-12-22')
    expect(before!.fireAt).toBe(buildFireTimestamp('2026-12-22', '08:30'))

    const exact = computeScheduledTrigger('2026-12-25', 'exact-date', 3, '2026-12-21', '14:15')
    expect(exact).not.toBeNull()
    expect(exact!.triggerIso).toBe('2026-12-21')
    expect(exact!.fireAt).toBe(buildFireTimestamp('2026-12-21', '14:15'))

    expect(computeScheduledTrigger(undefined, 'before-due', 2, undefined, '09:00')).toBeNull()
  })

  it('builds scheduled reminders for installments, lump-sum & installment debts/loans, and custom entries', () => {
    const plans: InstallmentPlan[] = [
      {
        id: 'p1',
        name: 'وام مسکن',
        installmentAmount: 5_000_000,
        totalCount: 12,
        startDate: '2026-12-01',
        categoryId: 'installments',
        status: 'active',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'p_done',
        name: 'وام قدیمی',
        installmentAmount: 1_000_000,
        totalCount: 1,
        startDate: '2026-10-01',
        categoryId: 'installments',
        status: 'completed',
        createdAt: 1,
        updatedAt: 1,
      },
    ]

    const items: InstallmentItem[] = [
      { id: 'i1', planId: 'p1', index: 1, dueDate: '2026-12-23', amount: 5_000_000, status: 'pending' },
      { id: 'i2', planId: 'p1', index: 2, dueDate: '2027-01-23', amount: 5_000_000, status: 'paid', paidAt: '2026-12-01' },
      { id: 'i_done', planId: 'p_done', index: 1, dueDate: '2026-12-23', amount: 1_000_000, status: 'pending' },
    ]

    const debts: DebtLoan[] = [
      {
        id: 'd_lump',
        direction: 'borrowed',
        party: 'علی',
        amount: 2_000_000,
        dueDate: '2026-12-24',
        note: 'قرض فوری',
        status: 'active',
        createdAt: 1,
      },
      {
        id: 'd_inst',
        direction: 'lent',
        party: 'سارا',
        amount: 4_000_000,
        repaymentMode: 'installment',
        installmentCount: 2,
        note: '',
        status: 'active',
        createdAt: 1,
        installments: [
          { id: 'di1', index: 1, dueDate: '2026-12-20', amount: 2_000_000, status: 'paid' },
          { id: 'di2', index: 2, dueDate: '2026-12-26', amount: 2_000_000, status: 'pending' },
        ],
      },
      {
        id: 'd_settled',
        direction: 'lent',
        party: 'مریم',
        amount: 500_000,
        dueDate: '2026-12-22',
        note: '',
        status: 'settled',
        createdAt: 1,
      },
    ]

    const state = createEmptyNotificationState()
    state.defaults.leadDays = 2
    state.defaults.time = '09:00'
    state.customReminders = [
      {
        id: 'custom:1',
        category: 'custom',
        enabled: true,
        mode: 'exact-date',
        leadDays: 0,
        customDate: '2026-12-21',
        time: '10:00',
        title: 'تماس با بانک',
        amount: 0,
        updatedAt: 1,
      },
    ]

    const nowMs = buildFireTimestamp('2026-12-21', '10:30')!
    const scheduled = buildScheduledReminders(plans, items, debts, state, nowMs)

    expect(scheduled.map((s) => s.id).sort()).toEqual([
      'custom:1',
      'debt-inst:d_inst:di2',
      'debt:d_lump',
      'inst:i1',
    ])

    const due = collectDueAlerts(scheduled, nowMs)
    expect(due.map((d) => d.id).sort()).toEqual(['custom:1', 'inst:i1'])

    const customBody = formatReminderBody(scheduled.find((s) => s.id === 'custom:1')!, (v) => `${v} ریال`)
    expect(customBody).toContain('تاریخ:')
  })

  it('respects firedKeys, snoozed timestamps, category toggles, and per-item overrides', () => {
    const state = createEmptyNotificationState()
    state.defaults.enabled = true
    state.defaults.borrowedEnabled = false
    state.defaults.leadDays = 2
    state.defaults.time = '09:00'

    const debts: DebtLoan[] = [
      {
        id: 'd1',
        direction: 'borrowed',
        party: 'رضا',
        amount: 1_000_000,
        dueDate: '2026-12-22',
        note: '',
        status: 'active',
        createdAt: 1,
      },
    ]

    // Disabled by borrowedEnabled=false
    const nowMs = buildFireTimestamp('2026-12-21', '12:00')!
    expect(buildScheduledReminders([], [], debts, state, nowMs)[0]!.status).toBe('disabled')

    // Re-enabled by explicit exact-date override
    state.overrides['debt:d1'] = {
      id: 'debt:d1',
      category: 'borrowed',
      enabled: true,
      mode: 'exact-date',
      leadDays: 0,
      customDate: '2026-12-21',
      time: '11:00',
      updatedAt: 1,
    }
    let list = buildScheduledReminders([], [], debts, state, nowMs)
    expect(list[0]!.status).toBe('due-now')
    expect(list[0]!.hasOverride).toBe(true)

    // Snoozed into the future
    state.snoozed[list[0]!.ruleKey] = nowMs + 60_000
    list = buildScheduledReminders([], [], debts, state, nowMs)
    expect(list[0]!.status).toBe('snoozed')
    expect(collectDueAlerts(list, nowMs)).toHaveLength(0)

    // Fired key marks completed until schedule changes
    delete state.snoozed[list[0]!.ruleKey]
    state.firedKeys[list[0]!.ruleKey] = nowMs
    list = buildScheduledReminders([], [], debts, state, nowMs)
    expect(list[0]!.status).toBe('fired')

    // Changing time generates a fresh ruleKey that fires again
    state.overrides['debt:d1']!.time = '11:30'
    list = buildScheduledReminders([], [], debts, state, nowMs)
    expect(list[0]!.status).toBe('due-now')

    state.history = [
      { id: '1', ruleKey: 'r1', category: 'borrowed', title: 't', body: 'b', fireAt: 1, shownAt: 1, read: false },
      { id: '2', ruleKey: 'r2', category: 'lent', title: 't', body: 'b', fireAt: 1, shownAt: 1, read: true },
    ]
    expect(unreadHistoryCount(state)).toBe(1)
  })
})
