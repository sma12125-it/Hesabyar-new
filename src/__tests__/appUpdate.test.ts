import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isNewerBuild } from '../lib/appUpdate'

describe('app update detection', () => {
  it('detects when a newer published build id differs from current build id', () => {
    expect(
      isNewerBuild(
        { version: '0.5.0', buildId: '0.5.0-abc1234-1', builtAt: '2026-12-27T01:00:00Z' },
        { version: '0.5.0', buildId: '0.5.0-def5678-2', builtAt: '2026-12-27T02:00:00Z' },
      ),
    ).toBe(true)
  })

  it('ignores matching build ids and dev-local mode', () => {
    expect(
      isNewerBuild(
        { version: '0.5.0', buildId: '0.5.0-abc1234-1', builtAt: '2026-12-27T01:00:00Z' },
        { version: '0.5.0', buildId: '0.5.0-abc1234-1', builtAt: '2026-12-27T01:00:00Z' },
      ),
    ).toBe(false)

    expect(
      isNewerBuild(
        { version: '0.5.0', buildId: 'dev-local', builtAt: '2026-12-27T01:00:00Z' },
        { version: '0.5.0', buildId: '0.5.0-def5678-2', builtAt: '2026-12-27T02:00:00Z' },
      ),
    ).toBe(false)
  })

  it('ensures service worker bypasses cache for version.json', () => {
    const sw = readFileSync('public/sw.js', 'utf8')
    expect(sw).toContain('version.json')
    expect(sw).toContain("cache: 'no-store'")
    expect(sw).toContain('CLEAR_CACHES_FOR_UPDATE')
  })
})
