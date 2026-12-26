import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import schema from '../../../convex/schema'
import { load } from '../../../convex/seed'
import { hydrate, insertChange } from '../../../convex/lib/changes'
import { createSampleApi } from './index'
import { exportWorld } from './seed-export'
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

async function addChange(
  ctx: MutationCtx,
  publicId: string,
  number: number,
  withParts: boolean,
) {
  const repo = (await ctx.db.query('repos').take(500)).find(
    (r) => r.owner === 'dana' && r.name === 'gitfs',
  )!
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
