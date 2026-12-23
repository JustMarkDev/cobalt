import { expect, test } from 'bun:test'
import { convexTest } from 'convex-test'
import type { FunctionArgs } from 'convex/server'
import schema from '../../../convex/schema'
import { load } from '../../../convex/seed'
import { api } from '../../../convex/_generated/api'
import { createSampleApi } from './index'
import { exportWorld } from './seed-export'
import { claimsOf } from './domain/convex'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = new URL('../../../convex/', import.meta.url).pathname
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f}`] = () => import(`${dir}${f}`) as Promise<never>

async function setup() {
  const sample = createSampleApi({})
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    load(ctx, exportWorld(sample.domain, sample.domain.svc.auth as never)),
  )
  const system = t.withIdentity({
    issuer: 'https://convex.test',
    ...claimsOf('system'),
  })
  return { t, system, repo: 'dana/gitfs' }
}

type Imported = FunctionArgs<typeof api.forge.issues.importIssue>

const issue = (o: Partial<Imported>): Imported => ({
  repo: 'dana/gitfs',
  host: 'github',
  number: 9001,
  title: 'From GitHub',
  body: '',
  state: 'open' as const,
  author: { id: '9', login: 'rev' },
  labels: [],
  created: 1,
  updated: 2,
  closed: null,
  comments: [],
  ...o,
})

test('an issue from GitHub brings its close reason and its milestone, matched by title', async () => {
  const { t, system, repo } = await setup()
  const read = () =>
    t.run(async (ctx) => {
      const r = (await ctx.db
        .query('repos')
        .withIndex('by_key', (q) => q.eq('key', repo))
        .unique())!
      const i = await ctx.db
        .query('issues')
        .withIndex('by_repoId_and_number', (q) =>
          q.eq('repoId', r._id).eq('number', 9001),
        )
        .unique()
      const ms = await ctx.db
        .query('milestones')
        .withIndex('by_repoId_and_number', (q) => q.eq('repoId', r._id))
        .collect()
      return {
        closedAs: i?.closedAs ?? null,
        milestone: i?.milestone ?? null,
        milestones: ms.map((m) => [
          m.number,
          m.title,
          m.due,
          m.openIssues,
          m.closedIssues,
        ]),
      }
    })
  const v1 = {
    title: 'v1.0',
    description: '',
    state: 'open' as const,
    due: '2027-01-15',
  }
  await system.mutation(api.forge.issues.importIssue, issue({ milestone: v1 }))
  const first = await read()
  expect(first.milestone).not.toBeNull()
  expect(first.milestones).toContainEqual([
    first.milestone,
    'v1.0',
    '2027-01-15',
    1,
    0,
  ])

  await system.mutation(
    api.forge.issues.importIssue,
    issue({
      state: 'closed',
      closed: 3,
      updated: 3,
      closedAs: 'not_planned',
      milestone: v1,
    }),
  )
  const closed = await read()
  expect(closed.closedAs).toBe('not_planned')
  expect(closed.milestone).toBe(first.milestone)
  expect(closed.milestones.filter((m) => m[1] === 'v1.0')).toEqual([
    [first.milestone, 'v1.0', '2027-01-15', 0, 1],
  ])

  await system.mutation(
    api.forge.issues.importIssue,
    issue({ state: 'closed', closed: 3, updated: 4, milestone: null }),
  )
  const off = await read()
  expect(off.milestone).toBeNull()
  expect(off.milestones.filter((m) => m[1] === 'v1.0')).toEqual([
    [first.milestone, 'v1.0', '2027-01-15', 0, 0],
  ])

  // A provider without milestones leaves ours alone.
  await system.mutation(
    api.forge.issues.importIssue,
    issue({ updated: 5, milestone: v1 }),
  )
  await system.mutation(
    api.forge.issues.importIssue,
    issue({ updated: 6, title: 'Renamed' }),
  )
  expect((await read()).milestone).toBe(first.milestone)
})
