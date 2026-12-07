import { describe, expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { api, internal } from '../../../convex/_generated/api'
import schema from '../../../convex/schema'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

function component(entry: string) {
  const found = entry.replaceAll('\\', '/')
  const root = `${found.slice(0, found.lastIndexOf('/dist/'))}/dist/component/`
  const mods: Record<string, () => Promise<never>> = {}
  for (const f of new Bun.Glob('**/*.js').scanSync(root))
    mods[`./component/${f.replaceAll('\\', '/')}`] = () =>
      import(`${root}${f}`) as Promise<never>
  const own = require(`${root}schema.js`) as { default: never }
  return { schema: own.default, modules: mods }
}
const betterAuth = component(require.resolve('@convex-dev/better-auth'))

const NOW = Date.parse('2026-11-21T12:00:00Z')

async function world() {
  const t = convexTest(schema, modules)
  t.registerComponent('betterAuth', betterAuth.schema, betterAuth.modules)
  const account = (
    kind: 'person' | 'organization',
    handle: string,
    authId?: string,
  ) =>
    t.run((ctx) =>
      ctx.db.insert('accounts', {
        kind,
        handle,
        name: handle,
        bio: '',
        ...(authId ? { authId } : {}),
        publicId: `acc_${handle}`,
        created: NOW,
        updated: NOW,
        version: 1,
        aclRev: 0,
      }),
    )
  const alice = await account('person', 'alice', 'user_alice')
  const northwind = await account('organization', 'northwind')
  const as = t.withIdentity({
    subject: 'user_alice',
    email: 'alice@mail.test',
    name: 'alice',
  })
  const join = (org: typeof northwind) =>
    t.run((ctx) =>
      ctx.db.insert('memberships', {
        organizationId: org,
        personId: alice,
        role: 'member',
      }),
    )
  const pay = (handle: string, plan: 'solo' | 'team' | 'business') =>
    t.mutation(internal.plans.setSubscription, {
      handle,
      plan,
      status: 'active',
    })
  return { t, as, join, pay, northwind }
}

describe('API rate limits by plan, on Convex', () => {
  test('a login with no plan gets the base limits, and so does nobody', async () => {
    const { t, as } = await world()
    expect(await as.query(api.forge.limits.apiRate, {})).toBe(1)
    expect(await t.query(api.forge.limits.apiRate, {})).toBe(1)
  })

  test('Pro is 2x, Team 5x is 5x and Team 10x is 10x', async () => {
    const { as, pay } = await world()
    await pay('alice', 'solo')
    expect(await as.query(api.forge.limits.apiRate, {})).toBe(2)
    await pay('alice', 'team')
    expect(await as.query(api.forge.limits.apiRate, {})).toBe(5)
    await pay('alice', 'business')
    expect(await as.query(api.forge.limits.apiRate, {})).toBe(10)
  })

  test('a member of an organization on Team 5x gets 5x, and the best plan wins', async () => {
    const { as, pay, join, northwind } = await world()
    await join(northwind)
    expect(await as.query(api.forge.limits.apiRate, {})).toBe(1)
    await pay('northwind', 'team')
    expect(await as.query(api.forge.limits.apiRate, {})).toBe(5)
    await pay('alice', 'business')
    expect(await as.query(api.forge.limits.apiRate, {})).toBe(10)
  })

  test('a lapsed subscription is back to the base limits', async () => {
    const { as, t } = await world()
    await t.mutation(internal.plans.setSubscription, {
      handle: 'alice',
      plan: 'business',
      status: 'lapsed',
    })
    expect(await as.query(api.forge.limits.apiRate, {})).toBe(1)
  })
})
