import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { api } from '../../../convex/_generated/api'
import schema from '../../../convex/schema'
import { load } from '../../../convex/seed'
import { lastMain, pipelines } from '../../../convex/forge/insights'
import { createSampleApi } from './index'
import { exportWorld } from './seed-export'
import type { QueryCtx } from '../../../convex/_generated/server'
import type { PipelineRunRec } from './domain/records'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

const NOW = new Date('2026-11-08T12:00:00Z')
const T = NOW.getTime() - 86_400_000

beforeEach(() => setSystemTime(NOW))
afterEach(() => setSystemTime())

type Row = Pick<PipelineRunRec, 'number' | 'branch' | 'status' | 'started'>

const row = (
  number: number,
  branch: string,
  status: Row['status'],
  started = T + number * 1000,
): Row => ({ number, branch, status, started })

const many = (
  from: number,
  count: number,
  branch: string,
  status: Row['status'] = 'success',
) => Array.from({ length: count }, (_, i) => row(from + i, branch, status))

async function setup(oldestFirst: Array<Row>) {
  const sample = createSampleApi({
    seed: (d) => {
      const repo = [...d.repos.values()].find(
        (r) => r.owner === 'dana' && r.name === 'gitfs',
      )!
      const like = repo.pipelines![0]
      repo.pipelines = oldestFirst
        .map((r) => ({
          ...like,
          ...r,
          id: `run_reads_${r.number}`,
          title: `Run ${r.number}`,
        }))
        .reverse()
    },
  })
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    load(ctx, exportWorld(sample.domain, sample.domain.svc.auth as never)),
  )
  const as = t.withIdentity({
    subject: 'dana',
    issuer: 'https://convex.test',
    cb_api: 'true',
    cb_scp: 'repo:read pulls:read pulls:write',
  })
  const facts = async () => {
    const dashboard = JSON.parse(
      await as.query(api.forge.insights.dashboardFacts, { at: NOW.getTime() }),
    ) as { owned: Array<{ repo: string; runs: Array<Row> }> }
    const inbox = JSON.parse(
      await as.query(api.forge.inbox.facts, { at: NOW.getTime() }),
    ) as { mainFailures: Array<{ repo: string; number: number }> }
    return {
      runs: dashboard.owned
        .find((r) => r.repo === 'dana/gitfs')!
        .runs.map((r) => r.number),
      failures: inbox.mainFailures
        .filter((r) => r.repo === 'dana/gitfs')
        .map((r) => r.number),
    }
  }
  const documents = (read: typeof pipelines | typeof lastMain) =>
    t.query(async (c) => {
      const ctx = c as unknown as QueryCtx
      const repo = (await ctx.db.query('repos').take(500)).find(
        (r) => r.owner === 'dana' && r.name === 'gitfs',
      )!
      const used = async () =>
        (await ctx.meta.getTransactionMetrics()).documentsRead.used
      const before = await used()
      await read(ctx, repo)
      return (await used()) - before
    })
  return { facts, documents }
}

const newest = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => from - i)

test('runs that started together are all returned once, newest first', async () => {
  const { facts } = await setup([
    row(1, 'topic', 'queued', T),
    row(2, 'topic', 'running', T),
    row(3, 'main', 'failure', T),
    row(4, 'topic', 'queued', T),
    row(5, 'main', 'running', T),
  ])
  expect(await facts()).toEqual({ runs: [5, 4, 3, 2, 1], failures: [3] })
})

test('without a main run the newest 200 runs are returned', async () => {
  const { facts, documents } = await setup([
    row(1, 'topic', 'queued'),
    ...many(2, 204, 'topic'),
  ])
  expect(await facts()).toEqual({ runs: newest(205, 200), failures: [] })
  expect(await documents(pipelines)).toBe(200)
  expect(await documents(lastMain)).toBe(200)
})

test('a finished main run counts only within the newest 200', async () => {
  const beyond = await setup([
    row(1, 'main', 'failure'),
    ...many(2, 200, 'topic'),
  ])
  expect(await beyond.facts()).toEqual({
    runs: newest(201, 200),
    failures: [],
  })
  const within = await setup([
    row(1, 'main', 'failure'),
    ...many(2, 199, 'topic'),
  ])
  expect(await within.facts()).toEqual({
    runs: newest(200, 200),
    failures: [1],
  })
})

test('an active run older than the newest 200 is returned', async () => {
  const { facts, documents } = await setup([
    row(1, 'topic', 'running'),
    row(2, 'topic', 'queued'),
    row(3, 'topic', 'waiting'),
    ...many(4, 250, 'main'),
    row(254, 'topic', 'success'),
  ])
  expect(await facts()).toEqual({ runs: [254, 253, 2, 1], failures: [] })
  expect(await documents(pipelines)).toBe(4)
  expect(await documents(lastMain)).toBe(2)
})

test('the 20 newest active runs keep their order across statuses', async () => {
  const active = Array.from({ length: 60 }, (_, i) =>
    row(1 + i, 'topic', i % 3 ? 'queued' : 'running'),
  )
  const { facts } = await setup([...active, row(61, 'main', 'success')])
  const { runs } = await facts()
  expect(runs.slice(0, 21)).toEqual(newest(61, 21))
  expect(new Set(runs).size).toBe(runs.length)
})

test('the inbox reports the newest finished main run, and only if it failed', async () => {
  const failed = [
    row(1, 'main', 'success'),
    row(2, 'main', 'failure'),
    row(3, 'main', 'waiting'),
    row(4, 'main', 'queued'),
    row(5, 'main', 'running'),
    row(6, 'topic', 'failure'),
  ]
  expect((await (await setup(failed)).facts()).failures).toEqual([2])
  const fixed = await setup([...failed, row(7, 'main', 'success')])
  expect((await fixed.facts()).failures).toEqual([])
})
