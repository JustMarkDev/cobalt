import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { makeFunctionReference } from 'convex/server'
import schema from '../../../convex/schema'
import { load } from '../../../convex/seed'
import { createSampleApi } from './index'
import { exportWorld } from './seed-export'
import type { PipelineRunRec } from './domain/records'
import type { QueryCtx } from '../../../convex/_generated/server'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

const NOW = new Date('2026-11-08T12:00:00Z')
const T = NOW.getTime() - 86_400_000
const TEXT = 'An invented pipeline annotation.\n'.repeat(120)

beforeEach(() => setSystemTime(NOW))
afterEach(() => setSystemTime())

type Row = Pick<PipelineRunRec, 'number' | 'started'> &
  Partial<Pick<PipelineRunRec, 'workflow' | 'status' | 'annotations'>>
type Cursor = { key: number; id: string } | null
type Page = { items: Array<{ id: string }>; next: Cursor }
type Options = { limit?: number; status?: string; workflow?: string }

const idOf = (n: number) => `run_reads_${String(n).padStart(4, '0')}`

const rows = (
  count: number,
  row: (n: number) => Partial<Row> = () => ({}),
): Array<Row> =>
  Array.from({ length: count }, (_, i) => {
    const number = i + 1
    return { number, started: T + number * 1000, ...row(number) }
  })

const repoOf = async (ctx: Pick<QueryCtx, 'db'>) =>
  (await ctx.db.query('repos').take(500)).find(
    (r) => r.owner === 'dana' && r.name === 'gitfs',
  )!

async function setup(oldestFirst: Array<Row>) {
  const sample = createSampleApi({
    seed: (d) => {
      const repo = [...d.repos.values()].find(
        (r) => r.owner === 'dana' && r.name === 'gitfs',
      )!
      const like = repo.pipelines![0]
      const jobs = like.jobs.map((j) => ({
        ...j,
        steps: j.steps.map((s) => ({ ...s, lines: [] })),
      }))
      repo.pipelines = oldestFirst
        .map((r) => ({
          ...like,
          ...r,
          id: idOf(r.number),
          title: `Run ${r.number}`,
          workflow: r.workflow ?? 'Build',
          status: r.status ?? 'success',
          jobs,
        }))
        .reverse()
    },
  })
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    load(ctx, exportWorld(sample.domain, sample.domain.svc.auth as never)),
  )
  const writer = t.withIdentity({
    subject: 'dana',
    issuer: 'https://convex.test',
    cb_api: 'true',
    cb_scp: 'repo:read pulls:read pulls:write',
  })
  return { t, writer }
}

type Reader = Pick<Awaited<ReturnType<typeof setup>>['writer'], 'query'>

const listRef = makeFunctionReference<'query', Record<string, unknown>, string>(
  'forge/pipelines:list',
)

const listArgs = (after: Cursor = null, opts: Options = {}) => ({
  owner: 'dana',
  name: 'gitfs',
  after,
  limit: opts.limit ?? 50,
  ...(opts.status ? { status: opts.status } : {}),
  ...(opts.workflow ? { workflow: opts.workflow } : {}),
})

const pageOf = async (t: Reader, after: Cursor = null, opts: Options = {}) => {
  const { items, next } = JSON.parse(
    await t.query(listRef, listArgs(after, opts)),
  ) as Page
  return { ids: items.map((r) => r.id), next }
}

async function scroll(t: Reader, opts: Options = {}) {
  const pages = [await pageOf(t, null, opts)]
  for (let next = pages[0].next; next; next = pages.at(-1)!.next)
    pages.push(await pageOf(t, next, opts))
  return pages
}

const newest = (count: number, keep: (n: number) => boolean = () => true) =>
  Array.from({ length: count }, (_, i) => count - i).filter(keep)

const idsOf = (ns: Array<number>) => ns.map(idOf)

test('a page of runs costs the same however many runs exist', async () => {
  const note = [
    { level: 'warn' as const, text: TEXT, job: 'build', step: 'test' },
  ]
  const cost = async (count: number) => {
    const { writer } = await setup(rows(count, () => ({ annotations: note })))
    return await writer.query(async (ctx) => {
      await ctx.runQuery(listRef, listArgs())
      const m = await ctx.meta.getTransactionMetrics()
      return { bytes: m.bytesRead.used, documents: m.documentsRead.used }
    })
  }
  const few = await cost(150)
  const many = await cost(300)
  expect(few.bytes).toBeGreaterThan(50 * TEXT.length)
  expect(few.documents).toBeLessThan(100)
  expect(many.bytes).toBe(few.bytes)
  expect(many.documents).toBe(few.documents)
})

test('a full scroll over equal start times returns every run once, in order', async () => {
  const { writer } = await setup(rows(120, () => ({ started: T })))
  const all = idsOf(newest(120))
  expect(await scroll(writer)).toEqual([
    { ids: all.slice(0, 50), next: { key: 50, id: all[49] } },
    { ids: all.slice(50, 100), next: { key: 100, id: all[99] } },
    { ids: all.slice(100), next: null },
  ])
})

const failure = (n: number) => n <= 120 && (n - 1) % 12 < 5
const build = (n: number) => (n - 1) % 3 === 0

test('status and workflow filters hold across pages and a full last page ends the list', async () => {
  const { writer } = await setup(
    rows(170, (n) => ({
      status: failure(n) ? 'failure' : 'success',
      workflow: build(n) ? 'Build' : 'Test',
    })),
  )
  const failed = idsOf(newest(170, failure))
  expect(failed).toHaveLength(50)
  expect(await scroll(writer, { status: 'failure' })).toEqual([
    { ids: failed, next: null },
  ])
  const passed = idsOf(newest(170, (n) => !failure(n)))
  expect(passed).toHaveLength(120)
  expect(await scroll(writer, { status: 'success', limit: 60 })).toEqual([
    { ids: passed.slice(0, 60), next: { key: 60, id: passed[59] } },
    { ids: passed.slice(60), next: null },
  ])
  const built = idsOf(newest(170, build))
  expect(built).toHaveLength(57)
  expect(await scroll(writer, { workflow: 'Build' })).toEqual([
    { ids: built.slice(0, 50), next: { key: 50, id: built[49] } },
    { ids: built.slice(50), next: null },
  ])
  const both = idsOf(newest(170, (n) => failure(n) && build(n)))
  expect(both).toHaveLength(20)
  expect(
    await scroll(writer, { status: 'failure', workflow: 'Build' }),
  ).toEqual([{ ids: both, next: null }])
})

test('a cursor whose run changed status returns an empty final page', async () => {
  const keep = (n: number) => n % 4 !== 0
  const { t, writer } = await setup(
    rows(120, (n) => ({
      status: n % 4 === 0 ? 'failure' : 'success',
    })),
  )
  const passed = newest(120, keep)
  const first = await pageOf(writer, null, { status: 'success' })
  expect(first).toEqual({
    ids: idsOf(passed.slice(0, 50)),
    next: { key: 50, id: idOf(passed[49]) },
  })
  const changed = passed[49]
  await t.run(async (ctx) => {
    const repo = await repoOf(ctx)
    const doc = await ctx.db
      .query('pipelineRuns')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', repo._id).eq('number', changed),
      )
      .unique()
    await ctx.db.patch('pipelineRuns', doc!._id, { status: 'failure' })
  })
  expect(await pageOf(writer, first.next, { status: 'success' })).toEqual({
    ids: [],
    next: null,
  })
  expect(await pageOf(writer, { key: 7, id: 'run_reads_9999' })).toEqual({
    ids: [],
    next: null,
  })
})

test('a match older than the newest 2,000 runs is never returned', async () => {
  const { writer } = await setup(
    rows(2001, (n) => ({
      status: n <= 2 ? 'failure' : 'success',
    })),
  )
  expect(await pageOf(writer, null, { status: 'failure' })).toEqual({
    ids: [idOf(2)],
    next: null,
  })
})
