import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { ConvexError } from 'convex/values'
import schema from '../../../convex/schema'
import { load } from '../../../convex/seed'
import { seesChange } from '../../../convex/lib/accessRules'
import {
  hydrate,
  insertChange,
  loadChange,
  saveChange,
} from '../../../convex/lib/changes'
import { createSampleApi } from './index'
import { exportWorld } from './seed-export'
import type { Actor } from '../../../convex/lib/actor'
import type { Loaded } from '../../../convex/lib/changes'
import type { Doc } from '../../../convex/_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../../../convex/_generated/server'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

type PartKind = Doc<'changeParts'>['kind']
const KINDS: Array<PartKind> = [
  'patchSet',
  'review',
  'finding',
  'check',
  'comment',
  'evidence',
  'guide',
]
const partKey = (kind: PartKind, key: string) => `${kind}:${key}`

async function oldHydrate(ctx: QueryCtx, doc: Doc<'changes'>): Promise<Loaded> {
  const parts = new Map<string, Doc<'changeParts'>>()
  const lists: Record<PartKind, Array<unknown>> = {
    patchSet: [],
    review: [],
    finding: [],
    check: [],
    comment: [],
    evidence: [],
    guide: [],
  }
  for (const kind of KINDS)
    for (const p of await ctx.db
      .query('changeParts')
      .withIndex('by_changeId_and_kind_and_seq', (q) =>
        q.eq('changeId', doc._id).eq('kind', kind),
      )
      .take(5000)) {
      parts.set(partKey(kind, p.key), p)
      lists[kind].push(JSON.parse(p.json))
    }
  const rec = {
    id: doc.publicId,
    number: doc.number,
    title: doc.title,
    description: doc.description,
    state: doc.state,
    author: doc.author,
    base: doc.base,
    branch: doc.branch,
    ...(doc.headRepoId
      ? {
          headRepo: doc.headRepoId,
          headRepoName: doc.headRepoName,
          headBranch: doc.headBranch,
          ...(doc.firstTime ? { firstTime: true } : {}),
          ...(doc.runsApprovedBy ? { runsApprovedBy: doc.runsApprovedBy } : {}),
        }
      : {}),
    ...(doc.requested?.length ? { requested: doc.requested } : {}),
    ...(doc.signed ? { signed: true } : {}),
    ...(doc.autoMerge ? { autoMerge: doc.autoMerge } : {}),
    ...(doc.queueLeft ? { queueLeft: doc.queueLeft } : {}),
    ...(doc.landFailed ? { landFailed: doc.landFailed } : {}),
    ...(doc.locked ? { locked: doc.locked } : {}),
    patchSets: lists.patchSet,
    reviews: lists.review,
    findings: lists.finding,
    checks: lists.check,
    stackId: doc.stackId,
    labels: doc.labels,
    mirrors: doc.mirrors,
    evidence: lists.evidence,
    comments: lists.comment,
    ...(lists.guide.length ? { guide: lists.guide[0] } : {}),
    commentRev: doc.commentRev,
    ...(doc.baseFiles ? { baseFiles: JSON.parse(doc.baseFiles) } : {}),
    created: doc.created,
    updated: doc.updated,
    landed: doc.landed,
    ...(doc.abandonedFrom ? { abandonedFrom: doc.abandonedFrom } : {}),
    version: doc.version,
  } as Loaded['rec']
  return { doc, rec, parts }
}

async function fixture() {
  const sample = createSampleApi({})
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    load(ctx, exportWorld(sample.domain, sample.domain.svc.auth as never)),
  )
  return t
}

async function gitfs(ctx: Pick<QueryCtx, 'db'>) {
  return (await ctx.db.query('repos').take(500)).find(
    (r) => r.owner === 'dana' && r.name === 'gitfs',
  )!
}

function actor(handle: string): Actor {
  return {
    handle,
    actingAs: handle,
    via: { machine: null, tool: null, model: null },
    session: true,
    scopes: new Set(['repo:read', 'pulls:read', 'pulls:write', 'pulls:merge']),
    repos: null,
    tokenId: null,
    system: false,
  }
}

async function addChange(
  ctx: MutationCtx,
  publicId: string,
  number: number,
  withParts: boolean,
) {
  const repo = await gitfs(ctx)
  const existing = await ctx.db
    .query('changes')
    .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id))
    .first()
  const { rec } = await hydrate(ctx, existing!)
  const id = await insertChange(ctx, repo, {
    ...rec,
    id: publicId,
    number,
    title: `Hydrate ${number}`,
    description: '',
    patchSets: [],
    reviews: [],
    findings: [],
    checks: [],
    comments: [],
    evidence: [],
    guide: undefined,
    created: 1762600000000 + number,
    updated: 1762600000000 + number,
  })
  if (withParts)
    for (const kind of KINDS)
      await ctx.db.insert('changeParts', {
        changeId: id,
        kind,
        key: `seed-${kind}`,
        seq: 1,
        json: JSON.stringify({ kind }),
      })
  return id
}

const randomOrder = [2, 0, 1]
const commentCount = 5003

test('hydrate matches per-kind reads, caps each kind and keeps every kind', async () => {
  const t = await fixture()
  await t.run(async (ctx) => {
    const id = await addChange(ctx, 'ch_hydrate_eq', 9801, false)
    const rows: Array<{
      kind: PartKind
      key: string
      seq: number
      json: string
    }> = []
    for (const i of randomOrder)
      for (const kind of KINDS) {
        if (kind === 'comment') continue
        const seq = i + 1
        const key = `${kind}-${seq}`
        rows.push({
          kind,
          key,
          seq,
          json: JSON.stringify({ kind, seq, key }),
        })
      }
    for (const row of rows)
      await ctx.db.insert('changeParts', { changeId: id, ...row })
    for (let seq = commentCount; seq >= 1; seq--)
      await ctx.db.insert('changeParts', {
        changeId: id,
        kind: 'comment',
        key: `comment-${seq}`,
        seq,
        json: JSON.stringify({ id: `comment-${seq}`, seq }),
      })
  })
  await t.query(async (c) => {
    const ctx = c as unknown as QueryCtx
    const doc = await ctx.db
      .query('changes')
      .withIndex('by_publicId', (q) => q.eq('publicId', 'ch_hydrate_eq'))
      .unique()
    const loaded = await hydrate(ctx, doc!)
    const old = await oldHydrate(ctx, doc!)
    expect(loaded.rec).toEqual(old.rec)
    expect(loaded.parts.size).toBe(old.parts.size)
    for (const [key, row] of old.parts)
      expect(loaded.parts.get(key)).toEqual(row)
    expect(loaded.rec.patchSets).toHaveLength(3)
    expect(loaded.rec.reviews).toHaveLength(3)
    expect(loaded.rec.findings).toHaveLength(3)
    expect(loaded.rec.checks).toHaveLength(3)
    expect(loaded.rec.evidence).toHaveLength(3)
    expect(loaded.rec.guide as unknown).toEqual({
      kind: 'guide',
      seq: 1,
      key: 'guide-1',
    })
    expect(loaded.rec.comments).toHaveLength(5000)
    expect(loaded.rec.comments?.[0] as unknown).toEqual({
      id: 'comment-1',
      seq: 1,
    })
    expect(loaded.rec.comments?.[4999] as unknown).toEqual({
      id: 'comment-5000',
      seq: 5000,
    })
    expect(loaded.parts.has('comment:comment-5000')).toBe(true)
    expect(loaded.parts.has('comment:comment-5001')).toBe(false)
    expect(loaded.parts.size).toBe(6 * 3 + 5000)
  })
})

test('hydrate runs one database query per change, not seven', async () => {
  const t = await fixture()
  await t.run(async (ctx) => {
    for (let i = 0; i < 4; i++)
      await addChange(ctx, `ch_hydrate_reads_${i}`, 9900 + i, true)
  })
  const delta = await t.query(async (c) => {
    const ctx = c as unknown as QueryCtx
    const repo = (await ctx.db.query('repos').take(500)).find(
      (r) => r.owner === 'dana' && r.name === 'gitfs',
    )!
    const docs = (
      await ctx.db
        .query('changes')
        .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id))
        .take(500)
    ).filter((d) => d.publicId.startsWith('ch_hydrate_reads_'))
    const before = (await ctx.meta.getTransactionMetrics()).databaseQueries.used
    for (const doc of docs) await hydrate(ctx, doc)
    return (
      (await ctx.meta.getTransactionMetrics()).databaseQueries.used - before
    )
  })
  expect(delta).toBe(4)
})

test('a subset loads only the requested kinds and marks the load partial', async () => {
  const t = await fixture()
  await t.run(async (ctx) => {
    await addChange(ctx, 'ch_hydrate_subset', 9802, true)
  })
  await t.query(async (c) => {
    const ctx = c as unknown as QueryCtx
    const doc = await ctx.db
      .query('changes')
      .withIndex('by_publicId', (q) => q.eq('publicId', 'ch_hydrate_subset'))
      .unique()
    const full = await hydrate(ctx, doc!)
    const subset = await hydrate(ctx, doc!, ['check', 'comment'])
    expect('partial' in full).toBe(false)
    expect(subset.partial).toBe(true)
    expect(subset.rec.checks).toEqual(full.rec.checks)
    expect(subset.rec.comments).toEqual(full.rec.comments)
    expect(subset.rec.patchSets).toEqual([])
    expect(subset.rec.reviews).toEqual([])
    expect(subset.rec.findings).toEqual([])
    expect(subset.rec.evidence).toEqual([])
    expect(subset.rec.guide).toBeUndefined()
    expect([...subset.parts.keys()].sort()).toEqual([
      'check:seed-check',
      'comment:seed-comment',
    ])
    const deduped = await hydrate(ctx, doc!, ['comment', 'check', 'comment'])
    expect(deduped.partial).toBe(true)
    expect(deduped.rec.checks).toEqual(full.rec.checks)
    expect(deduped.rec.comments).toEqual(full.rec.comments)
    expect([...deduped.parts.keys()].sort()).toEqual([
      'check:seed-check',
      'comment:seed-comment',
    ])
    const empty = await hydrate(ctx, doc!, [])
    expect(empty.partial).toBe(true)
    expect(empty.parts.size).toBe(0)
    expect(empty.rec.patchSets).toEqual([])
    expect(empty.rec.reviews).toEqual([])
    expect(empty.rec.findings).toEqual([])
    expect(empty.rec.checks).toEqual([])
    expect(empty.rec.comments).toEqual([])
    expect(empty.rec.evidence).toEqual([])
    expect(empty.rec.guide).toBeUndefined()
    expect(empty.rec.number).toBe(full.rec.number)
  })
})

test('all seven kinds keep the single range and subsets run one query per kind', async () => {
  const t = await fixture()
  await t.run(async (ctx) => {
    await addChange(ctx, 'ch_hydrate_counts', 9803, true)
  })
  const result = await t.query(async (c) => {
    const ctx = c as unknown as QueryCtx
    const doc = await ctx.db
      .query('changes')
      .withIndex('by_publicId', (q) => q.eq('publicId', 'ch_hydrate_counts'))
      .unique()
    const measure = async (kinds?: Array<PartKind>) => {
      const before = (await ctx.meta.getTransactionMetrics()).databaseQueries
        .used
      const loaded = await hydrate(ctx, doc!, kinds)
      const after = (await ctx.meta.getTransactionMetrics()).databaseQueries
        .used
      return { loaded, queries: after - before }
    }
    const full = await measure()
    const all = await measure([...KINDS])
    const one = await measure(['check'])
    const two = await measure(['check', 'comment'])
    const none = await measure([])
    return {
      fullQueries: full.queries,
      allQueries: all.queries,
      oneQueries: one.queries,
      twoQueries: two.queries,
      noneQueries: none.queries,
      sameRec:
        JSON.stringify(all.loaded.rec) === JSON.stringify(full.loaded.rec),
      sameParts:
        all.loaded.parts.size === full.loaded.parts.size &&
        [...full.loaded.parts].every(
          ([key, row]) =>
            JSON.stringify(all.loaded.parts.get(key)) === JSON.stringify(row),
        ),
      allPartial: 'partial' in all.loaded,
      fullPartial: 'partial' in full.loaded,
      onePartial: one.loaded.partial,
      twoPartial: two.loaded.partial,
      nonePartial: none.loaded.partial,
    }
  })
  expect(result).toEqual({
    fullQueries: 1,
    allQueries: 1,
    oneQueries: 1,
    twoQueries: 2,
    noneQueries: 0,
    sameRec: true,
    sameParts: true,
    allPartial: false,
    fullPartial: false,
    onePartial: true,
    twoPartial: true,
    nonePartial: true,
  })
})

test('a subset caps the requested kind at 5,000 rows', async () => {
  const t = await fixture()
  await t.run(async (ctx) => {
    const id = await addChange(ctx, 'ch_hydrate_cap', 9804, false)
    for (let seq = 5003; seq >= 1; seq--)
      await ctx.db.insert('changeParts', {
        changeId: id,
        kind: 'check',
        key: `check-${seq}`,
        seq,
        json: JSON.stringify({ id: `check-${seq}`, seq }),
      })
    await ctx.db.insert('changeParts', {
      changeId: id,
      kind: 'comment',
      key: 'comment-1',
      seq: 1,
      json: JSON.stringify({ id: 'comment-1' }),
    })
  })
  await t.query(async (c) => {
    const ctx = c as unknown as QueryCtx
    const doc = await ctx.db
      .query('changes')
      .withIndex('by_publicId', (q) => q.eq('publicId', 'ch_hydrate_cap'))
      .unique()
    const loaded = await hydrate(ctx, doc!, ['check'])
    expect(loaded.partial).toBe(true)
    expect(loaded.rec.checks).toHaveLength(5000)
    expect(loaded.rec.checks[0] as unknown).toEqual({ id: 'check-1', seq: 1 })
    expect(loaded.rec.checks[4999] as unknown).toEqual({
      id: 'check-5000',
      seq: 5000,
    })
    expect(loaded.rec.comments).toEqual([])
    expect(loaded.parts.size).toBe(5000)
    expect(loaded.parts.has('check:check-5000')).toBe(true)
    expect(loaded.parts.has('check:check-5001')).toBe(false)
    expect(loaded.parts.has('comment:comment-1')).toBe(false)
  })
})

test('loadChange always includes patchSets and enforces path rules', async () => {
  const t = await fixture()
  await t.run(async (ctx) => {
    const repo = await gitfs(ctx)
    await ctx.db.insert('repoAccessRules', {
      repoId: repo._id,
      ruleId: 'tests',
      kind: 'path',
      patterns: ['tests/**'],
      readers: ['ines'],
      createdBy: 'dana',
      created: 1762600000000,
    })
  })
  await t.query(async (c) => {
    const ctx = c as unknown as QueryCtx
    const repo = await gitfs(ctx)
    const doc = await ctx.db
      .query('changes')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', repo._id).eq('number', 216),
      )
      .unique()
    const full = await hydrate(ctx, doc!)
    const blind = await hydrate(ctx, doc!, ['check'])
    const dana = actor('dana')
    const ines = actor('ines')
    const hollis = actor('hollis')
    expect(blind.rec.patchSets).toEqual([])
    expect(await seesChange(ctx, repo, blind.rec, hollis)).toBe(true)
    expect(await seesChange(ctx, repo, full.rec, hollis)).toBe(false)
    let refused: string | null = null
    try {
      await loadChange(ctx, repo, '216', hollis, ['check'])
    } catch (e) {
      refused =
        e instanceof ConvexError
          ? ((e.data as { code?: string }).code ?? null)
          : null
    }
    expect(refused).toBe('not_found')
    for (const who of [dana, ines]) {
      const loaded = await loadChange(ctx, repo, '216', who, ['check'])
      expect(loaded.partial).toBe(true)
      expect(loaded.rec.patchSets).toEqual(full.rec.patchSets)
      expect(loaded.rec.checks).toEqual(full.rec.checks)
      expect(await seesChange(ctx, repo, loaded.rec, who)).toBe(true)
    }
    const internal = await loadChange(ctx, repo, '216', 'internal', ['check'])
    expect(internal.partial).toBe(true)
    expect(internal.rec.patchSets).toEqual(full.rec.patchSets)
  })
})

test('saveChange refuses a partial load and leaves the change and parts untouched', async () => {
  const t = await fixture()
  await t.run(async (ctx) => {
    await addChange(ctx, 'ch_hydrate_partial_save', 9805, true)
  })
  await t.run(async (ctx) => {
    const doc = await ctx.db
      .query('changes')
      .withIndex('by_publicId', (q) =>
        q.eq('publicId', 'ch_hydrate_partial_save'),
      )
      .unique()
    const beforeParts = (
      await ctx.db
        .query('changeParts')
        .withIndex('by_changeId_and_kind_and_seq', (q) =>
          q.eq('changeId', doc!._id),
        )
        .take(5000)
    ).map((p) => ({ kind: p.kind, key: p.key, seq: p.seq, json: p.json }))
    const partial = await hydrate(ctx, doc!, ['check'])
    expect(partial.partial).toBe(true)
    partial.rec.title = 'Should not be saved'
    partial.rec.version = partial.rec.version + 100
    let message = ''
    try {
      await saveChange(ctx, partial)
    } catch (e) {
      message = e instanceof Error ? e.message : String(e)
    }
    expect(message).toContain('partial')
    const after = (await ctx.db.get('changes', doc!._id))!
    expect(after.title).toBe(doc!.title)
    expect(after.version).toBe(doc!.version)
    const afterParts = (
      await ctx.db
        .query('changeParts')
        .withIndex('by_changeId_and_kind_and_seq', (q) =>
          q.eq('changeId', doc!._id),
        )
        .take(5000)
    ).map((p) => ({ kind: p.kind, key: p.key, seq: p.seq, json: p.json }))
    expect(afterParts).toEqual(beforeParts)
    expect(afterParts).toHaveLength(KINDS.length)
  })
})
