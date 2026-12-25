import { describe, expect, test } from 'bun:test'
import { ConvexDomain } from './domain/convex'
import type { ConvexCall } from './domain/convex'
import type { Attached } from './domain/records'
import type { EventLog } from './events'
import { Health } from './health'
import { ConvexExtras } from './stores/convex-extras'

const READS = [
  'forge/health:record',
  'forge/health:report',
  'forge/insights:statusFacts',
  'forge/extras:mirrors',
]

function setup() {
  let at = Date.parse('2026-11-08T12:00:00Z')
  const now = () => at
  const calls: Array<string> = []
  const failing = { next: false }
  const call: ConvexCall = async (_kind, name) => {
    calls.push(name)
    await Promise.resolve()
    if (name === 'forge/health:report') return JSON.stringify({ areas: {} })
    if (name === 'forge/extras:mirrors') return '[]'
    if (name === 'forge/insights:statusFacts') {
      if (failing.next) {
        failing.next = false
        throw new Error('unreachable')
      }
      return JSON.stringify({
        waiting: 0,
        oldest: null,
        counts: { accounts: 1, repositories: 2, changes: 3, issues: 4 },
      })
    }
    return 'null'
  }
  const health = new Health(now)
  const svc = {
    health,
    extras: new ConvexExtras(call, now),
  } as unknown as Attached
  const domain = new ConvexDomain(
    { api: 'https://api.test', html: 'https://test' },
    call,
    {} as EventLog,
    svc,
    now,
  )
  const status = () => {
    health.record('api', 10, 200)
    return domain.status()
  }
  return {
    calls,
    failing,
    status,
    advance: (ms: number) => {
      at += ms
    },
  }
}

describe('the shared status report', () => {
  test('concurrent requests share one set of reads', async () => {
    const s = setup()
    const [a, b] = await Promise.all([s.status(), s.status()])
    expect(a).toEqual(b)
    expect(s.calls).toEqual(READS)
  })

  test('a request within 60 seconds reads nothing, a later one reads again', async () => {
    const s = setup()
    await s.status()
    s.advance(59_999)
    await s.status()
    expect(s.calls).toEqual(READS)
    s.advance(1)
    await s.status()
    expect(s.calls).toEqual([...READS, ...READS])
  })

  test('a failure reaches everyone waiting and the next request retries', async () => {
    const s = setup()
    s.failing.next = true
    const both = await Promise.allSettled([s.status(), s.status()])
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected'])
    const before = s.calls.length
    expect((await s.status()).counts.repositories).toBe(2)
    expect(s.calls.slice(before)).toEqual(READS)
  })

  test('a late failure does not drop the report that replaced it', async () => {
    const s = setup()
    s.failing.next = true
    const old = s.status()
    s.advance(60_000)
    const fresh = s.status()
    await expect(old).rejects.toThrow('unreachable')
    await fresh
    const before = s.calls.length
    await s.status()
    expect(s.calls).toHaveLength(before)
  })

  test('changing one answer does not change the next', async () => {
    const s = setup()
    const first = await s.status()
    first.counts.repositories = 99
    first.services.length = 0
    const second = await s.status()
    expect(second.counts.repositories).toBe(2)
    expect(second.services.length).toBeGreaterThan(0)
  })
})
