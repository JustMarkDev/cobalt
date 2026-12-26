import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { makeFunctionReference } from 'convex/server'
import schema from '../../../convex/schema'
import { load } from '../../../convex/seed'
import { createSampleApi } from './index'
import { DAY } from './profile'
import { exportWorld } from './seed-export'
import type { MutationCtx, QueryCtx } from '../../../convex/_generated/server'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

const profileRef = makeFunctionReference<
  'query',
  Record<string, unknown>,
  string
>('forge/people:profile')

type Push = { repo: string; at: number; title: string }

const NOW = Date.UTC(2026, 5, 15)

const repoOf = async (ctx: Pick<QueryCtx, 'db'>, key: string) =>
  (await ctx.db
    .query('repos')
    .withIndex('by_key', (q) => q.eq('key', key))
    .unique())!

async function addPrivate(
  ctx: MutationCtx,
  name: string,
  collaborators: Array<string>,
) {
  const { _id, _creationTime, ...from } = await repoOf(ctx, 'dana/notes')
  return await ctx.db.insert('repos', {
    ...from,
    name,
    key: `dana/${name}`,
    publicId: `rep_${name}`,
    storeId: `store_${name}`,
    collaborators,
  })
}

async function setup() {
  const sample = createSampleApi({})
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    load(ctx, exportWorld(sample.domain, sample.domain.svc.auth as never)),
  )
  await t.run(async (c) => {
    const ctx = c as unknown as MutationCtx
    for (const row of await ctx.db
      .query('contributions')
      .withIndex('by_handle_and_at', (q) => q.eq('handle', 'dana'))
      .take(10_000))
      await ctx.db.delete('contributions', row._id)
    await addPrivate(ctx, 'shared', ['hollis'])
    await addPrivate(ctx, 'secret', [])
    const gone = await addPrivate(ctx, 'gone', ['hollis'])
    await ctx.db.delete('repos', gone)
  })
  const token = (subject: string, repos?: string) =>
    t.withIdentity({
      subject,
      issuer: 'https://convex.test',
      cb_api: 'true',
      cb_scp: 'repo:read',
      ...(repos ? { cb_rep: repos } : {}),
    })
  return { t, token }
}

type Caller = Pick<Awaited<ReturnType<typeof setup>>['t'], 'query'>

const view = async (as: Caller, pushes: Array<Push>) => {
  const p = JSON.parse(
    await as.query(profileRef, { handle: 'dana', at: NOW, pushes }),
  ) as {
    contributions: { total: number; private: number }
    activity: Array<{ title: string; repo: string }>
  }
  return {
    total: p.contributions.total,
    private: p.contributions.private,
    activity: p.activity.map((x) => `${x.title} ${x.repo}`),
  }
}

const cost = (as: Caller, pushes: Array<Push>) =>
  as.query(async (ctx) => {
    await ctx.runQuery(profileRef, { handle: 'dana', at: NOW, pushes })
    const m = await ctx.meta.getTransactionMetrics()
    return {
      documents: m.documentsRead.used,
      queries: m.databaseQueries.used,
    }
  })

const spread = (n: number, repos: Array<string>): Array<Push> =>
  Array.from({ length: n }, (_, i) => ({
    repo: repos[i % repos.length],
    at: NOW - i * 1_000,
    title: `Commit ${i}`,
  }))

const MIXED: Array<Push> = [
  'dana/gitfs',
  'dana/shared',
  'dana/secret',
  'dana/gone',
  'Dana/GitFS',
  'DANA/Shared',
  'dana/gitfs',
  'dana/shared',
  'dana/secret',
  'dana/gone',
]
  .map((repo, i) => ({ repo, at: NOW - (i + 1) * 1_000, title: `c${i}` }))
  .concat({ repo: 'dana/gitfs', at: NOW - 366 * DAY, title: 'old' })

const PUBLIC = ['c0 dana/gitfs', 'c4 dana/gitfs', 'c6 dana/gitfs']
const SHARED = [
  'c0 dana/gitfs',
  'c1 dana/shared',
  'c4 dana/gitfs',
  'c5 dana/shared',
  'c6 dana/gitfs',
  'c7 dana/shared',
]
const ALL = [
  'c0 dana/gitfs',
  'c1 dana/shared',
  'c2 dana/secret',
  'c4 dana/gitfs',
  'c5 dana/shared',
  'c6 dana/gitfs',
  'c7 dana/shared',
  'c8 dana/secret',
]

test('more pushes to the same repositories read no more documents', async () => {
  const { t } = await setup()
  const repos = ['dana/gitfs', 'dana/shared', 'dana/secret']
  const few = await cost(t, spread(10, repos))
  const many = await cost(t, spread(500, repos))
  expect(few.documents).toBeGreaterThan(0)
  expect(many.documents).toBe(few.documents)
})

test('a missing repository is looked up once', async () => {
  const { t } = await setup()
  const one = await cost(t, spread(1, ['dana/gone']))
  const many = await cost(t, spread(500, ['dana/gone']))
  expect(one.queries).toBeGreaterThan(0)
  expect(many.queries).toBe(one.queries)
})

test('each viewer sees only the repositories they can read', async () => {
  const { t, token } = await setup()
  for (const [as, hidden, activity] of [
    [t, 5, PUBLIC],
    [token('dana'), 0, ALL],
    [token('hollis'), 2, SHARED],
    [token('hollis', 'dana/shared'), 2, SHARED],
    [token('hollis', 'dana/gitfs'), 5, PUBLIC],
    [token('dana', 'dana/gitfs'), 5, PUBLIC],
  ] as const)
    expect(await view(as, MIXED)).toEqual({
      total: 8,
      private: hidden,
      activity: [...activity],
    })
})

test('removing a collaborator hides the repository on the next call', async () => {
  const { t, token } = await setup()
  const as = token('hollis')
  expect((await view(as, MIXED)).activity).toEqual(SHARED)
  await t.run(async (c) => {
    const ctx = c as unknown as MutationCtx
    const shared = await repoOf(ctx, 'dana/shared')
    await ctx.db.patch('repos', shared._id, { collaborators: [] })
  })
  expect(await view(as, MIXED)).toEqual({
    total: 8,
    private: 5,
    activity: PUBLIC,
  })
})
