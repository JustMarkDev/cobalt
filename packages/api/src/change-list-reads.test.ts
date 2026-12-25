import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { getDocumentSize } from 'convex/values'
import { makeFunctionReference } from 'convex/server'
import schema from '../../../convex/schema'
import { load } from '../../../convex/seed'
import { hydrate, insertChange, viewFor } from '../../../convex/lib/changes'
import { createSampleApi } from './index'
import { exportWorld } from './seed-export'
import type { Actor } from '../../../convex/lib/actor'
import type { ChangeRec } from '../../../convex/lib/changeTypes'
import type { QueryCtx } from '../../../convex/_generated/server'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

const NOW = new Date('2026-11-08T12:00:00Z')
const LONG = 'A dependency changelog line.\n'.repeat(1000)

beforeEach(() => setSystemTime(NOW))
afterEach(() => setSystemTime())

const dana: Actor = {
  handle: 'dana',
  actingAs: 'dana',
  via: { machine: null, tool: null, model: null },
  session: true,
  scopes: new Set(['repo:read', 'pulls:read', 'pulls:write', 'pulls:merge']),
  repos: null,
  tokenId: null,
  system: false,
}

type Row = { number: number; branch: string; state: ChangeRec['state'] }

async function setup(rows: Array<Row>) {
  const sample = createSampleApi({})
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    load(ctx, exportWorld(sample.domain, sample.domain.svc.auth as never)),
  )
  await t.run(async (ctx) => {
    const repo = await repoOf(ctx)
    const from = await ctx.db
      .query('changes')
      .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id))
      .take(500)
    const { rec } = await hydrate(
      ctx,
      from.find((c) => c.state === 'open' && !c.stackId)!,
    )
    for (const r of rows)
      await insertChange(ctx, repo, {
        ...rec,
        ...r,
        id: `ch_reads_${r.number}`,
        title: `Change ${r.number}`,
        description: LONG,
        labels: ['reads'],
        created: NOW.getTime() + r.number,
        updated: NOW.getTime() + r.number,
        landed: r.state === 'landed' ? NOW.getTime() : null,
      })
  })
  return t.withIdentity({
    subject: 'dana',
    issuer: 'https://convex.test',
    cb_api: 'true',
    cb_scp: [...dana.scopes].join(' '),
  })
}

const repoOf = async (ctx: Pick<QueryCtx, 'db'>) =>
  (await ctx.db.query('repos').take(500)).find(
    (r) => r.owner === 'dana' && r.name === 'gitfs',
  )!

const listRef = makeFunctionReference<'query', Record<string, unknown>, string>(
  'forge/changes:list',
)

const listArgs = (state: string) => ({
  owner: 'dana',
  name: 'gitfs',
  state,
  label: 'reads',
  sort: 'number',
  desc: false,
  after: null,
  limit: 100,
  expand: [],
  at: NOW.getTime(),
})

const reads = async (ctx: QueryCtx) => {
  const m = await ctx.meta.getTransactionMetrics()
  return { bytes: m.bytesRead.used, documents: m.documentsRead.used }
}

const MIXED: Array<Row> = [
  { number: 9001, branch: 'taken', state: 'abandoned' },
  { number: 9002, branch: 'taken', state: 'open' },
  { number: 9003, branch: 'drafted', state: 'abandoned' },
  { number: 9004, branch: 'drafted', state: 'draft' },
  { number: 9005, branch: 'free', state: 'abandoned' },
  { number: 9006, branch: 'reused', state: 'landed' },
  { number: 9007, branch: 'reused', state: 'abandoned' },
  { number: 9008, branch: 'alone', state: 'open' },
]

test('a list of open, landed and abandoned changes says which can be restored', async () => {
  const t = await setup(MIXED)
  const { items } = JSON.parse(await t.query(listRef, listArgs('all'))) as {
    items: Array<{
      number: number
      actions: Record<string, { allowed: boolean; reasons: Array<string> }>
    }>
  }
  const yes = { allowed: true, reasons: [] }
  const no = (why: string) => ({ allowed: false, reasons: [why] })
  expect(
    items.map(({ number, actions }) => [
      number,
      actions.restore,
      actions.abandon,
      actions.mark_ready,
    ]),
  ).toEqual([
    [9001, no('branch:#9002'), no('state:abandoned'), no('state:abandoned')],
    [9002, no('state:open'), yes, no('state:open')],
    [9003, no('branch:#9004'), no('state:abandoned'), no('state:abandoned')],
    [9004, no('state:draft'), yes, yes],
    [9005, yes, no('state:abandoned'), no('state:abandoned')],
    [9006, no('state:landed'), no('state:landed'), no('state:landed')],
    [9007, yes, no('state:abandoned'), no('state:abandoned')],
    [9008, no('state:open'), yes, no('state:open')],
  ])
})

test('a list reads each change document once when none is abandoned', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    number: 9001 + i,
    branch: `topic-${i}`,
    state: i % 2 ? ('open' as const) : ('landed' as const),
  }))
  const t = await setup(rows)
  const { read, stored } = await t.query(async (ctx) => {
    await ctx.runQuery(listRef, listArgs('open,landed'))
    const used = await reads(ctx)
    const repo = await repoOf(ctx)
    const docs = await ctx.db
      .query('changes')
      .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id))
      .take(500)
    return {
      read: used,
      stored: docs.reduce((n, d) => n + getDocumentSize(d), 0),
    }
  })
  expect(stored).toBeGreaterThan(20 * 2 * LONG.length)
  expect(read.bytes).toBeGreaterThan(stored * 0.9)
  expect(read.bytes).toBeLessThan(stored * 1.5)
})

test('only the branches of abandoned changes are looked up', async () => {
  const t = await setup(MIXED)
  const cost = (states: Array<ChangeRec['state']>) =>
    t.query(async (c) => {
      const ctx = c as unknown as QueryCtx
      const repo = await repoOf(ctx)
      const before = await reads(ctx)
      await viewFor(
        ctx,
        repo,
        dana,
        NOW.getTime(),
        MIXED.filter((r) => states.includes(r.state)).map((r) => ({
          ...r,
          stackId: null,
        })),
      )
      return (await reads(ctx)).documents - before.documents
    })
  const none = await cost([])
  expect(await cost(['open', 'draft', 'landed'])).toBe(none)
  expect(await cost(['abandoned'])).toBe(none + 7)
})

test('a change abandoned after its view was loaded is not shown as restorable', async () => {
  const t = await setup(MIXED)
  await t.query(async (c) => {
    const ctx = c as unknown as QueryCtx
    const repo = await repoOf(ctx)
    const doc = await ctx.db
      .query('changes')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', repo._id).eq('number', 9008),
      )
      .unique()
    const { rec } = await hydrate(ctx, doc!)
    const view = await viewFor(ctx, repo, dana, NOW.getTime(), [rec])
    expect(view.actionsFor(rec, dana).restore.allowed).toBe(false)
    rec.state = 'abandoned'
    expect(() => view.actionsFor(rec, dana)).toThrow('alone')
  })
})
