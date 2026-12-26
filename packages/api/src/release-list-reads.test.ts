import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { makeFunctionReference } from 'convex/server'
import schema from '../../../convex/schema'
import { insertRelease } from '../../../convex/forge/releases'
import { load } from '../../../convex/seed'
import { createSampleApi } from './index'
import { exportWorld } from './seed-export'
import type { Release } from '../../../convex/forge/releases'
import type { QueryCtx } from '../../../convex/_generated/server'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

const NOW = new Date('2026-11-08T12:00:00Z')
const TEXT = 'An invented release note.\n'.repeat(160)

beforeEach(() => setSystemTime(NOW))
afterEach(() => setSystemTime())

type Row = Pick<Release, 'published'> &
  Partial<Pick<Release, 'channel' | 'draft'>>
type Cursor = { key: number; id: string } | null
type Page = { items: Array<{ id: string }>; next: Cursor }

const idOf = (n: number) => `rel_reads_${String(n).padStart(4, '0')}`

const repoOf = async (ctx: Pick<QueryCtx, 'db'>) =>
  (await ctx.db.query('repos').take(500)).find(
    (r) => r.owner === 'dana' && r.name === 'gitfs',
  )!

async function setup(rows: Array<Row>) {
  const sample = createSampleApi({})
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    load(ctx, exportWorld(sample.domain, sample.domain.svc.auth as never)),
  )
  await t.run(async (ctx) => {
    const repo = await repoOf(ctx)
    for (const r of await ctx.db
      .query('releases')
      .withIndex('by_repoId_and_published', (q) => q.eq('repoId', repo._id))
      .take(500))
      await ctx.db.delete('releases', r._id)
    for (const [n, row] of rows.entries()) {
      const release = await insertRelease(ctx, repo._id, {
        id: idOf(n),
        tag: `v${String(n).padStart(4, '0')}`,
        channel: 'stable',
        title: 'Invented release',
        notes: { added: [], changed: [], fixed: [] },
        body: TEXT,
        signed: false,
        commit: null,
        withdrawn: null,
        assets: [
          {
            name: 'tool.tar.gz',
            platform: 'linux',
            arch: 'x64',
            size: 1,
            downloads: 0,
            sha256: '0'.repeat(64),
          },
        ],
        author: { id: 'acc_reads', handle: 'dana' },
        version: 1,
        ...row,
      })
      await ctx.db.insert('downloads', {
        releaseId: release,
        asset: 'tool.tar.gz',
        shard: 0,
        n: 1,
      })
    }
  })
  const writer = t.withIdentity({
    subject: 'dana',
    issuer: 'https://convex.test',
    cb_api: 'true',
    cb_scp: 'repo:read',
  })
  return { t, writer }
}

type Reader = Pick<Awaited<ReturnType<typeof setup>>['writer'], 'query'>

const listRef = makeFunctionReference<'query', Record<string, unknown>, string>(
  'forge/releases:list',
)

const listArgs = (after: Cursor = null, channel?: string) => ({
  owner: 'dana',
  name: 'gitfs',
  after,
  limit: 50,
  ...(channel ? { channel } : {}),
})

const pageOf = async (t: Reader, after: Cursor = null, channel?: string) => {
  const { items, next } = JSON.parse(
    await t.query(listRef, listArgs(after, channel)),
  ) as Page
  return { ids: items.map((r) => r.id), next }
}

async function scroll(t: Reader, channel?: string) {
  const pages = [await pageOf(t, null, channel)]
  for (let next = pages[0].next; next; next = pages.at(-1)!.next)
    pages.push(await pageOf(t, next, channel))
  return pages
}

const dated = (count: number, row: (n: number) => Partial<Row> = () => ({})) =>
  Array.from({ length: count }, (_, n) => ({
    published: NOW.getTime() + n,
    ...row(n),
  }))

const newestFirst = (
  count: number,
  keep: (n: number) => boolean = () => true,
) =>
  Array.from({ length: count }, (_, n) => count - 1 - n)
    .filter(keep)
    .map(idOf)

test('a page of releases costs the same however many releases exist', async () => {
  const cost = async (count: number) => {
    const { writer } = await setup(dated(count))
    return await writer.query(async (ctx) => {
      await ctx.runQuery(listRef, listArgs())
      return (await ctx.meta.getTransactionMetrics()).bytesRead.used
    })
  }
  const few = await cost(60)
  expect(few).toBeGreaterThan(50 * TEXT.length)
  expect(await cost(300)).toBe(few)
})

test('a full scroll over equal dates returns every release once, in order', async () => {
  const { writer } = await setup(
    dated(120, () => ({ published: NOW.getTime() })),
  )
  const pages = await scroll(writer)
  expect(pages.flatMap((p) => p.ids)).toEqual(newestFirst(120))
  expect(pages.map((p) => p.next)).toEqual([
    { key: 50, id: idOf(70) },
    { key: 100, id: idOf(20) },
    null,
  ])
})

test('drafts fill the pages of a writer and never those of an anonymous reader', async () => {
  const draft = (n: number) => n % 3 === 0
  const { t, writer } = await setup(
    dated(120, (n) => (draft(n) ? { draft: true } : {})),
  )
  const all = newestFirst(120)
  const open = newestFirst(120, (n) => !draft(n))
  expect(await scroll(writer)).toEqual([
    { ids: all.slice(0, 50), next: { key: 50, id: all[49] } },
    { ids: all.slice(50, 100), next: { key: 100, id: all[99] } },
    { ids: all.slice(100), next: null },
  ])
  expect(await scroll(t)).toEqual([
    { ids: open.slice(0, 50), next: { key: 50, id: open[49] } },
    { ids: open.slice(50), next: null },
  ])
})

test('the channel filter holds across pages and exactly one full page ends the list', async () => {
  const { writer } = await setup(
    dated(170, (n) => ({
      channel: n < 120 && n % 12 < 5 ? 'beta' : 'stable',
    })),
  )
  const beta = newestFirst(170, (n) => n < 120 && n % 12 < 5)
  const stable = newestFirst(170, (n) => n >= 120 || n % 12 >= 5)
  expect(beta).toHaveLength(50)
  expect(await scroll(writer, 'beta')).toEqual([{ ids: beta, next: null }])
  expect(await scroll(writer, 'stable')).toEqual([
    { ids: stable.slice(0, 50), next: { key: 50, id: stable[49] } },
    { ids: stable.slice(50, 100), next: { key: 100, id: stable[99] } },
    { ids: stable.slice(100), next: null },
  ])
})

test('a cursor whose release was deleted returns an empty final page', async () => {
  const { t, writer } = await setup(dated(60))
  const { next } = await pageOf(writer)
  expect(next).toEqual({ key: 50, id: idOf(10) })
  await t.run(async (ctx) => {
    const repo = await repoOf(ctx)
    const gone = await ctx.db
      .query('releases')
      .withIndex('by_repoId_and_tag', (q) =>
        q.eq('repoId', repo._id).eq('tag', 'v0010'),
      )
      .unique()
    await ctx.db.delete('releases', gone!._id)
  })
  expect(await pageOf(writer, next)).toEqual({ ids: [], next: null })
})
