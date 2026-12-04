import { describe, expect, test } from 'bun:test'
import { clock, harness, onConvex } from './testing'
import { pools as defaults } from './limiter'
import type { MemoryDomain } from './domain'
import type { PlanId } from './plans'

// The API rate limits grow with the plan: 1x on Free, 2x on Pro, 5x on Team 5x
// and 10x on Team 10x. Those are the numbers the pricing page promises.

const base = {
  read: { limit: 5, windowMs: 60_000 },
  write: { limit: 5, windowMs: 60_000 },
  heavy: { limit: 5, windowMs: 60_000 },
  search: { limit: 5, windowMs: 60_000 },
  anonymous: { limit: 3, windowMs: 60_000 },
}

const plan = (d: MemoryDomain, handle: string, p: PlanId) => {
  d.accounts.get(handle)!.plan = p
}

const policyOf = (h: Awaited<ReturnType<ReturnType<typeof harness>['call']>>) =>
  h.headers.get('ratelimit-policy')

// The memory domain is seeded by hand here; the Convex domain has its own
// test below, against the real functions.
describe.skipIf(onConvex)('API rate limits by plan', () => {
  test('a login with no plan gets the base limits', async () => {
    const h = harness({ pools: base })
    expect(policyOf(await h.call('GET', '/repos'))).toBe('"read";q=5;w=60')
  })

  test('a personal plan multiplies them', async () => {
    const h = harness({
      pools: base,
      seed: (d) => plan(d, 'dana', 'solo'),
    })
    expect(policyOf(await h.call('GET', '/repos'))).toBe('"read";q=10;w=60')
    expect(
      policyOf(await h.call('GET', '/repos', { token: h.tokens.hollis })),
    ).toBe('"read";q=5;w=60')
  })

  test('the plan of an organization reaches every member, and only its members', async () => {
    const h = harness({
      pools: base,
      seed: (d) => plan(d, 'northwind', 'team'),
    })
    // dana owns northwind, hollis is a member of it, stranger is not.
    expect(policyOf(await h.call('GET', '/repos'))).toBe('"read";q=25;w=60')
    expect(
      policyOf(await h.call('GET', '/repos', { token: h.tokens.hollis })),
    ).toBe('"read";q=25;w=60')
    const outsider = await h.call('GET', '/repos', { token: h.tokens.stranger })
    expect(outsider.status).toBe(200)
    expect(policyOf(outsider)).toBe('"read";q=5;w=60')
  })

  test('a login gets the best of its own plan and its organizations’', async () => {
    const h = harness({
      pools: base,
      seed: (d) => {
        plan(d, 'dana', 'solo')
        plan(d, 'northwind', 'business')
        plan(d, 'lumen-studio', 'team')
      },
    })
    expect(policyOf(await h.call('GET', '/repos'))).toBe('"read";q=50;w=60')
  })

  test('every pool is multiplied, and the budget is spent against the new limit', async () => {
    const h = harness({
      pools: base,
      seed: (d) => plan(d, 'dana', 'team'),
    })
    expect(policyOf(await h.call('GET', '/repos'))).toBe('"read";q=25;w=60')
    for (let i = 0; i < 24; i++)
      expect((await h.call('GET', '/repos')).status).toBe(200)
    const denied = await h.call('GET', '/repos')
    expect(denied.status).toBe(429)
    expect(denied.json).toMatchObject({ pool: 'read', limit: 25 })
    // Free would already have stopped at 5.
    const free = await h.call('GET', '/repos', { token: h.tokens.stranger })
    expect(policyOf(free)).toBe('"read";q=5;w=60')
  })

  test('someone with no token gets the anonymous limit, whatever plans exist', async () => {
    const h = harness({
      pools: base,
      seed: (d) => plan(d, 'dana', 'business'),
    })
    const res = await h.call('GET', '/repos', {
      token: null,
      headers: { 'x-forwarded-for': '9.9.9.9' },
    })
    expect(policyOf(res)).toBe('"anonymous";q=3;w=60')
  })

  test('a plan change is picked up within a minute, not before', async () => {
    const now = clock()
    let d!: MemoryDomain
    const h = harness({ now, pools: base, seed: (x) => (d = x) })
    expect(policyOf(await h.call('GET', '/repos'))).toBe('"read";q=5;w=60')
    plan(d, 'dana', 'business')
    expect(policyOf(await h.call('GET', '/repos'))).toBe('"read";q=5;w=60')
    now.advance(61_000)
    expect(policyOf(await h.call('GET', '/repos'))).toBe('"read";q=50;w=60')
  })

  test('the principal says what this login gets, and the limits list every plan', async () => {
    const h = harness({
      pools: base,
      seed: (d) => plan(d, 'dana', 'solo'),
    })
    const me = await h.call('GET', '/auth/principal')
    expect(me.json.rate_multiplier).toBe(2)
    // The principal and the limits list the built-in pools, as they always did.
    expect(me.json.pools).toContainEqual({
      name: 'read',
      limit: defaults.read.limit * 2,
      window_seconds: 60,
    })
    expect(me.json.pools).toContainEqual({
      name: 'anonymous',
      limit: defaults.anonymous.limit,
      window_seconds: 60,
    })
    const limits = await h.call('GET', '/limits')
    expect(limits.json.plan_multipliers).toEqual([
      { plan: 'free', name: 'Free', multiplier: 1 },
      { plan: 'solo', name: 'Pro', multiplier: 2 },
      { plan: 'team', name: 'Team 5×', multiplier: 5 },
      { plan: 'business', name: 'Team 10×', multiplier: 10 },
    ])
    expect(limits.json.pools.find((p: any) => p.name === 'read').limit).toBe(
      defaults.read.limit,
    )
  })
})
