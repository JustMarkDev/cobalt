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
import type {
  ChangeRec,
  EvidenceRec,
  GuideRec,
  ReviewCommentRec,
} from '../../../convex/lib/changeTypes'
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
const getRef = makeFunctionReference<'query', Record<string, unknown>, string>(
  'forge/changes:get',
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

type Page = {
  items: Array<{ number: number }>
  next: { key: string | number; id: string } | null
}

type RichRow = Row & {
  offset: number
  label: string
  author: string
  stackId?: string | null
}

const actorRec = (handle: string) => ({ id: `acc_${handle}`, handle })
const atOf = (offset: number) => NOW.getTime() + offset * 1000

const threadOf = (number: number, at: number): Array<ReviewCommentRec> => {
  const root = `rc_${number}_1`
  const other = `rc_${number}_3`
  return [
    {
      id: root,
      author: actorRec('hollis'),
      body: `Please bound the negative cache on change ${number}.`,
      file: 'src/refs.rs',
      line: 13,
      patchSet: 3,
      replyTo: null,
      resolved: true,
      created: at,
      updated: at + 1,
      version: 2,
      anchor: {
        quote: ['            .or_else(|| self.neg.put(name))'],
        before: ['        if self.neg.contains(name) {'],
        after: ['        }'],
        side: 'head',
      },
      placements: { '3': { line: 13 } },
    },
    {
      id: `rc_${number}_2`,
      author: actorRec('dana'),
      body: `Bounded it with the cache size from change ${number}.`,
      file: 'src/refs.rs',
      line: 13,
      patchSet: 3,
      replyTo: root,
      resolved: false,
      created: at + 2,
      updated: at + 2,
      version: 1,
    },
    {
      id: other,
      author: actorRec('greptile'),
      body: `The test for change ${number} does not cover eviction.`,
      file: 'tests/refs_test.rs',
      line: 6,
      patchSet: 3,
      replyTo: null,
      resolved: false,
      created: at + 3,
      updated: at + 3,
      version: 1,
      anchor: {
        quote: ['    assert_eq!(refs.disk_reads(), 1);'],
        before: [],
        after: [],
        side: 'head',
      },
    },
    {
      id: `rc_${number}_4`,
      author: actorRec('dana'),
      body: `Added the eviction case for change ${number}.`,
      file: 'tests/refs_test.rs',
      line: 6,
      patchSet: 3,
      replyTo: other,
      resolved: false,
      created: at + 4,
      updated: at + 4,
      version: 1,
      addressed: {
        patchSet: 3,
        by: actorRec('dana'),
        note: 'Covered in patch set 3.',
        at: at + 5,
      },
    },
  ]
}

const guideOf = (number: number, at: number): GuideRec => ({
  patchSet: 3,
  summary: `Read src/refs.rs first, then tests/refs_test.rs for change ${number}.`,
  order: [
    { path: 'src/refs.rs', why: 'Holds the lookup change', risk: 'medium' },
    {
      path: 'tests/refs_test.rs',
      why: 'Covers the new branch',
      risk: 'low',
    },
  ],
  by: actorRec('claude-t3'),
  created: at,
})

const evidenceOf = (number: number, at: number): Array<EvidenceRec> => [
  {
    id: `ev_${number}`,
    kind: 'image',
    caption: `Screenshot for change ${number}`,
    uploadId: `upl_${number}`,
    upload: {
      id: `upl_${number}`,
      contentType: 'image/png',
      size: 256,
      sha256: '0'.repeat(64),
    },
    by: actorRec('dana'),
    created: at,
  },
]

const RICH_ROWS: Array<RichRow> = [
  {
    number: 9101,
    branch: 'stack-first',
    state: 'open',
    offset: 1,
    label: 'reads',
    author: 'dana',
    stackId: 'stack_eq',
  },
  {
    number: 9102,
    branch: 'stack-second',
    state: 'draft',
    offset: 2,
    label: 'reads',
    author: 'ines',
    stackId: 'stack_eq',
  },
  {
    number: 9103,
    branch: 'gone',
    state: 'abandoned',
    offset: 3,
    label: 'reads',
    author: 'dana',
  },
  {
    number: 9104,
    branch: 'gone',
    state: 'open',
    offset: 4,
    label: 'reads',
    author: 'hollis',
  },
  {
    number: 9105,
    branch: 'docs',
    state: 'landed',
    offset: 5,
    label: 'other',
    author: 'dana',
  },
  {
    number: 9106,
    branch: 'tie',
    state: 'open',
    offset: 3,
    label: 'reads',
    author: 'ines',
  },
]

async function setupRich(rows: Array<RichRow> = RICH_ROWS) {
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
    const base = (
      await hydrate(
        ctx,
        from.find((c) => c.state === 'open' && c.stackId)!,
      )
    ).rec
    for (const d of from) {
      for (const p of await ctx.db
        .query('changeParts')
        .withIndex('by_changeId_and_kind_and_seq', (q) =>
          q.eq('changeId', d._id),
        )
        .take(5000))
        await ctx.db.delete('changeParts', p._id)
      await ctx.db.delete('changes', d._id)
    }
    for (const row of rows) {
      const at = atOf(row.offset)
      const rec: ChangeRec = {
        ...base,
        id: `ch_reads_${row.number}`,
        number: row.number,
        title: `Change ${row.number}`,
        description: `Invented change ${row.number} for list read tests.`,
        state: row.state,
        author: actorRec(row.author),
        branch: row.branch,
        stackId: row.stackId ?? null,
        labels: [row.label],
        mirrors: [],
        comments: threadOf(row.number, at),
        commentRev: 4,
        guide: guideOf(row.number, at),
        evidence: evidenceOf(row.number, at),
        created: at,
        updated: at,
        landed: row.state === 'landed' ? at : null,
        abandonedFrom: row.state === 'abandoned' ? 'open' : undefined,
        autoMerge: null,
        queueLeft: null,
        landFailed: null,
        locked: undefined,
        version: 1,
      }
      await insertChange(ctx, repo, rec)
    }
  })
  return {
    t,
    signed: t.withIdentity({
      subject: 'dana',
      issuer: 'https://convex.test',
      cb_api: 'true',
      cb_scp: [...dana.scopes].join(' '),
    }),
  }
}

const richArgs = (
  overrides: Record<string, unknown> = {},
): Record<string, unknown> => {
  const args: Record<string, unknown> = {
    owner: 'dana',
    name: 'gitfs',
    sort: 'updated_at',
    desc: true,
    after: null,
    limit: 100,
    expand: [],
    at: NOW.getTime(),
    ...overrides,
  }
  for (const k of Object.keys(args)) if (args[k] === undefined) delete args[k]
  return args
}

test('changes list matches full-hydrate presentation across states, filters, sorts, cursors and expands', async () => {
  const { t, signed } = await setupRich()
  const fixture = await t.query(async (ctx) => {
    const repo = await repoOf(ctx)
    const docs = (
      await ctx.db
        .query('changes')
        .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id))
        .take(500)
    ).filter((d) => d.publicId.startsWith('ch_reads_'))
    const rows = []
    for (const d of docs)
      rows.push(
        ...(await ctx.db
          .query('changeParts')
          .withIndex('by_changeId_and_kind_and_seq', (q) =>
            q.eq('changeId', d._id),
          )
          .take(200)),
      )
    return {
      kinds: [...new Set(rows.map((r) => r.kind))].sort(),
      comments: rows.filter((r) => r.kind === 'comment').length,
      replies: rows.filter(
        (r) =>
          r.kind === 'comment' &&
          (JSON.parse(r.json) as ReviewCommentRec).replyTo !== null,
      ).length,
      guides: rows.filter((r) => r.kind === 'guide').length,
    }
  })
  expect(fixture).toEqual({
    kinds: [
      'check',
      'comment',
      'evidence',
      'finding',
      'guide',
      'patchSet',
      'review',
    ],
    comments: 24,
    replies: 12,
    guides: 6,
  })
  type ListReader = Pick<Awaited<ReturnType<typeof setupRich>>['t'], 'query'>
  const expected = new Map<string, string>()
  const compareItems = async (
    viewer: ListReader,
    viewerName: string,
    page: Page,
    expand: Array<string>,
  ) => {
    for (const item of page.items) {
      const key = `${viewerName}:${item.number}:${expand.join(',')}`
      let text = expected.get(key)
      if (text === undefined) {
        text = await viewer.query(getRef, {
          owner: 'dana',
          name: 'gitfs',
          ref: String(item.number),
          expand,
          at: NOW.getTime(),
        })
        expected.set(key, text)
      }
      expect(JSON.stringify(item)).toBe(JSON.stringify(JSON.parse(text)))
    }
  }
  const check = async (
    viewerName: string,
    viewer: ListReader,
    overrides: Record<string, unknown>,
  ) => {
    const res = JSON.parse(
      await viewer.query(listRef, richArgs(overrides)),
    ) as Page
    await compareItems(
      viewer,
      viewerName,
      res,
      (overrides.expand as Array<string> | undefined) ?? [],
    )
    return res
  }
  const viewers = [
    ['anonymous', t],
    ['signed', signed],
  ] as const
  const sortings = [
    { sort: 'updated_at', desc: true },
    { sort: 'updated_at', desc: false },
    { sort: 'number', desc: true },
    { sort: 'number', desc: false },
  ]
  const expands = [
    [],
    ['findings', 'check_runs'],
    ['repo', 'findings', 'check_runs'],
  ]
  for (const [viewerName, viewer] of viewers)
    for (const state of [undefined, 'all', 'open', 'landed'])
      for (const sorting of sortings)
        for (const expand of expands)
          await check(viewerName, viewer, { state, ...sorting, expand })
  for (const [viewerName, viewer] of viewers) {
    for (const expand of [
      ['findings'],
      ['check_runs'],
      ['repo'],
      ['findings', 'repo'],
    ])
      await check(viewerName, viewer, { state: 'all', expand })
    for (const state of ['draft', 'abandoned', 'open,landed'])
      await check(viewerName, viewer, {
        state,
        sort: 'number',
        desc: false,
      })
  }
  const numbers = async (
    viewer: ListReader,
    overrides: Record<string, unknown>,
  ) => (await check('signed', viewer, overrides)).items.map((x) => x.number)
  expect(
    await numbers(signed, { state: 'all', sort: 'number', desc: false }),
  ).toEqual([9101, 9102, 9103, 9104, 9105, 9106])
  expect(
    await numbers(signed, { state: 'all', sort: 'number', desc: true }),
  ).toEqual([9106, 9105, 9104, 9103, 9102, 9101])
  expect(
    await numbers(signed, { state: undefined, sort: 'number', desc: false }),
  ).toEqual([9101, 9102, 9104, 9106])
  expect(
    await numbers(signed, { state: 'all', sort: 'updated_at', desc: true }),
  ).toEqual([9105, 9104, 9106, 9103, 9102, 9101])
  expect(
    await numbers(signed, { state: 'all', sort: 'updated_at', desc: false }),
  ).toEqual([9101, 9102, 9103, 9106, 9104, 9105])
  expect(
    await t
      .query(
        listRef,
        richArgs({ state: 'all', author: 'ines', sort: 'number', desc: false }),
      )
      .then((x) => (JSON.parse(x) as Page).items.map((i) => i.number)),
  ).toEqual([9102, 9106])
  await check('anonymous', t, {
    state: 'all',
    author: 'ines',
    sort: 'number',
    desc: false,
  })
  expect(
    await t
      .query(
        listRef,
        richArgs({ state: 'all', label: 'other', sort: 'number', desc: false }),
      )
      .then((x) => (JSON.parse(x) as Page).items.map((i) => i.number)),
  ).toEqual([9105])
  await check('signed', signed, {
    state: 'all',
    label: 'other',
    sort: 'number',
    desc: false,
  })
  expect(
    await t
      .query(
        listRef,
        richArgs({ state: 'all', branch: 'gone', sort: 'number', desc: false }),
      )
      .then((x) => (JSON.parse(x) as Page).items.map((i) => i.number)),
  ).toEqual([9103, 9104])
  await check('signed', signed, {
    state: 'all',
    branch: 'gone',
    sort: 'number',
    desc: false,
  })
  expect(
    await t
      .query(
        listRef,
        richArgs({
          state: 'all',
          author: 'dana',
          label: 'reads',
          branch: 'stack-first',
          sort: 'number',
          desc: false,
        }),
      )
      .then((x) => (JSON.parse(x) as Page).items.map((i) => i.number)),
  ).toEqual([9101])
  for (const [viewerName, viewer] of viewers)
    for (const sorting of [
      { sort: 'updated_at', desc: true },
      { sort: 'number', desc: false },
    ]) {
      const full = JSON.parse(
        await viewer.query(
          listRef,
          richArgs({ state: 'all', ...sorting, limit: 100 }),
        ),
      ) as Page
      const pages: Array<Page> = []
      const seen: Array<number> = []
      let after: Page['next'] = null
      for (;;) {
        const page = JSON.parse(
          await viewer.query(
            listRef,
            richArgs({ state: 'all', ...sorting, limit: 2, after }),
          ),
        ) as Page
        pages.push(page)
        await compareItems(viewer, viewerName, page, [])
        seen.push(...page.items.map((x) => x.number))
        after = page.next
        if (!after) break
      }
      expect(seen).toEqual(full.items.map((x) => x.number))
      expect(pages).toHaveLength(3)
      expect(pages.slice(0, -1).every((p) => p.next !== null)).toBe(true)
      expect(pages.at(-1)!.next).toBeNull()
    }
})

test('changes list reads no comment or guide parts and does not grow with their payload', async () => {
  const { t, signed } = await setupRich()
  const measure = () =>
    signed.query(async (ctx) => {
      const text = await ctx.runQuery(
        listRef,
        richArgs({
          state: 'all',
          expand: ['repo', 'findings', 'check_runs'],
        }),
      )
      const m = await ctx.meta.getTransactionMetrics()
      return {
        text,
        bytes: m.bytesRead.used,
        documents: m.documentsRead.used,
        queries: m.databaseQueries.used,
      }
    })
  const before = await measure()
  expect((JSON.parse(before.text) as Page).items).toHaveLength(6)
  const bigComment = 'A verbose invented review comment.\n'.repeat(100)
  const bigGuide = 'A verbose invented guide paragraph.\n'.repeat(400)
  await t.run(async (ctx) => {
    const repo = await repoOf(ctx)
    const docs = (
      await ctx.db
        .query('changes')
        .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id))
        .take(500)
    ).filter((d) => d.publicId.startsWith('ch_reads_'))
    for (const doc of docs) {
      const parts = await ctx.db
        .query('changeParts')
        .withIndex('by_changeId_and_kind_and_seq', (q) =>
          q.eq('changeId', doc._id),
        )
        .take(200)
      for (const p of parts) {
        if (p.kind === 'guide') {
          const g = JSON.parse(p.json) as GuideRec
          await ctx.db.patch('changeParts', p._id, {
            json: JSON.stringify({ ...g, summary: g.summary + bigGuide }),
          })
        } else if (p.kind === 'comment') {
          const c = JSON.parse(p.json) as ReviewCommentRec
          await ctx.db.patch('changeParts', p._id, {
            json: JSON.stringify({ ...c, body: c.body + bigComment }),
          })
        }
      }
      const root = threadOf(doc.number, NOW.getTime())[0]
      for (let i = 0; i < 20; i++) {
        const key = `rc_${doc.number}_extra_${i}`
        await ctx.db.insert('changeParts', {
          changeId: doc._id,
          kind: 'comment',
          key,
          seq: 5 + i,
          json: JSON.stringify({
            ...root,
            id: key,
            body: bigComment.repeat(2),
          }),
        })
      }
    }
  })
  const after = await measure()
  expect(after).toEqual(before)
  const stored = await t.query(async (ctx) => {
    const repo = await repoOf(ctx)
    const docs = (
      await ctx.db
        .query('changes')
        .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id))
        .take(500)
    ).filter((d) => d.publicId.startsWith('ch_reads_'))
    let count = 0
    let bytes = 0
    for (const doc of docs)
      for (const p of await ctx.db
        .query('changeParts')
        .withIndex('by_changeId_and_kind_and_seq', (q) =>
          q.eq('changeId', doc._id),
        )
        .take(200))
        if (p.kind === 'comment' || p.kind === 'guide') {
          count++
          bytes += getDocumentSize(p)
        }
    return { count, bytes }
  })
  expect(stored.count).toBe(6 * (24 + 1))
  expect(stored.bytes).toBeGreaterThan(400_000)
  expect(before.bytes).toBeLessThan(stored.bytes / 4)
})

async function setupBudget(count: number) {
  const sample = createSampleApi({})
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    load(ctx, exportWorld(sample.domain, sample.domain.svc.auth as never)),
  )
  await t.run(async (ctx) => {
    const repo = await repoOf(ctx)
    for (let i = 0; i < count; i++) {
      const number = 1000 + i
      const at = NOW.getTime() + i
      const tree = (0x2000000 + i).toString(16)
      const by = actorRec('dana')
      await insertChange(ctx, repo, {
        id: `ch_budget_${number}`,
        number,
        title: `Budget change ${number}`,
        description: `Invented change ${number} for range budget tests.`,
        state: 'abandoned',
        abandonedFrom: 'open',
        author: by,
        base: 'main',
        branch: `budget-branch-${number}`,
        stackId: `budget-stack-${number}`,
        labels: [],
        mirrors: [],
        patchSets: [
          {
            n: 1,
            sha: tree.padEnd(40, '0'),
            tree,
            note: 'Initial version',
            author: by,
            created: at,
            kind: 'initial',
            files: { 'src/refs.rs': { hash: 'a1', add: 20, del: 2 } },
          },
        ],
        reviews: [
          {
            id: `rev_${number}`,
            actor: actorRec('hollis'),
            state: 'approved',
            patchSet: 1,
            carries: true,
            body: '',
            created: at,
          },
        ],
        findings: [
          {
            id: `fnd_${number}`,
            label: 'F-1',
            by: 'greptile',
            severity: 'low',
            state: 'resolved',
            reason: 'Addressed',
            file: 'src/refs.rs',
            line: 2,
            title: 'Invented finding',
            body: 'Invented finding body.',
            patchSet: 1,
            created: at,
          },
        ],
        checks: [
          {
            id: `chk_${number}`,
            key: 'ci/test',
            name: 'ci/test',
            state: 'pass',
            tree,
            detailsUrl: null,
            created: at,
            updated: at,
          },
        ],
        evidence: [
          {
            id: `ev_${number}`,
            kind: 'image',
            caption: `Captured run ${number}`,
            uploadId: `upl_${number}`,
            upload: {
              id: `upl_${number}`,
              contentType: 'image/png',
              size: 128,
              sha256: '0'.repeat(64),
            },
            by,
            created: at,
          },
        ],
        comments: [],
        created: at,
        updated: at,
        landed: null,
        version: 1,
      })
    }
  })
  return t.withIdentity({
    subject: 'dana',
    issuer: 'https://convex.test',
    cb_api: 'true',
    cb_scp: [...dana.scopes].join(' '),
  })
}

test('a 200-item page of stacked abandoned changes stays under 4096 queries and clamps larger limits', async () => {
  const signed = await setupBudget(205)
  const runPage = (limit: number) =>
    signed.query(async (ctx) => {
      const text = await ctx.runQuery(
        listRef,
        richArgs({
          state: 'all',
          sort: 'number',
          desc: true,
          limit,
          expand: ['repo', 'findings', 'check_runs'],
        }),
      )
      const m = await ctx.meta.getTransactionMetrics()
      return {
        page: JSON.parse(text) as {
          items: Array<{ number: number; stack: { id: string } | null }>
          next: Page['next']
        },
        queries: m.databaseQueries.used,
      }
    })
  const page = await runPage(200)
  expect(page.queries).toBeLessThan(4096)
  expect(page.page.items).toHaveLength(200)
  expect(page.page.items[0].number).toBe(1204)
  expect(page.page.items[199].number).toBe(1005)
  expect(page.page.next).not.toBeNull()
  expect(
    page.page.items.every((x) => x.stack?.id === `budget-stack-${x.number}`),
  ).toBe(true)
  const large = await runPage(5000)
  expect(large.queries).toBeLessThan(4096)
  expect(large.page.items).toHaveLength(200)
  expect(large.page).toEqual(page.page)
})
