import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { getDocumentSize } from 'convex/values'
import schema from '../../../convex/schema'
import { load } from '../../../convex/seed'
import { api } from '../../../convex/_generated/api'
import { claimsOf } from './domain/convex'
import { createSampleApi } from './index'
import { exportWorld } from './seed-export'
import type { MutationCtx, QueryCtx } from '../../../convex/_generated/server'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

const NOW = 1_800_000_000_000
const REPO = 'dana/gitfs'
const STATES = ['draft', 'open', 'closed'] as const

const itemKey = (i: number) => `pull-${i}`

async function setup(count: number) {
  const sample = createSampleApi({})
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    load(ctx, exportWorld(sample.domain, sample.domain.svc.auth as never)),
  )
  const seed = await t.run(async (c) => {
    const ctx = c as unknown as MutationCtx
    const repo = (await ctx.db
      .query('repos')
      .withIndex('by_key', (q) => q.eq('key', REPO))
      .unique())!
    const danaId = await ctx.db.insert('externalActors', {
      provider: 'github',
      instance: 'github.com',
      externalId: 'dana-ext',
      login: 'dana',
      name: 'Dana',
      avatar: null,
      deleted: false,
      updated: NOW - 1_000,
    })
    const hollisId = await ctx.db.insert('externalActors', {
      provider: 'github',
      instance: 'github.com',
      externalId: 'hollis-ext',
      login: 'hollis',
      name: 'Hollis',
      avatar: 'https://example.test/hollis.png',
      deleted: false,
      updated: NOW - 1_000,
    })
    const ghostId = await ctx.db.insert('externalActors', {
      provider: 'github',
      instance: 'github.com',
      externalId: 'ghost-ext',
      login: 'ghost',
      name: null,
      avatar: null,
      deleted: true,
      updated: NOW - 2_000,
    })
    await ctx.db.delete('externalActors', ghostId)
    const dana = (await ctx.db.get('externalActors', danaId))!
    const hollis = (await ctx.db.get('externalActors', hollisId))!
    const actorsOut = {
      dana: {
        provider: 'github',
        instance: 'github.com',
        externalId: 'dana-ext',
        login: 'dana',
        name: 'Dana',
        avatar: null,
        deleted: false,
        id: danaId,
      },
      hollis: {
        provider: 'github',
        instance: 'github.com',
        externalId: 'hollis-ext',
        login: 'hollis',
        name: 'Hollis',
        avatar: 'https://example.test/hollis.png',
        deleted: false,
        id: hollisId,
      },
    }
    const itemSizes: Array<number> = []
    const ids: Array<string> = []
    for (let i = 0; i < count; i++) {
      const last = i === count - 1
      const removed = last
        ? { at: NOW + 50_000, byId: null }
        : i % 4 === 0
          ? { at: NOW + 40_000 + i, byId: hollisId }
          : null
      const doc = {
        repoId: repo._id,
        kind: 'pull' as const,
        number: 100 + i,
        key: itemKey(i),
        title: `Pull ${i}`,
        body: `Body ${i}`,
        state: STATES[i % 3],
        authorId: last ? null : i % 2 === 0 ? danaId : ghostId,
        labels: [`label-${i % 2}`],
        url: `https://example.test/${REPO}/pull/${100 + i}`,
        created: NOW + 10_000 + i,
        updated: NOW + 20_000 + i,
        closed: i % 3 === 2 ? NOW + 30_000 + i : null,
        merged: i % 6 === 2 ? NOW + 35_000 + i : null,
        head:
          i % 3 === 0
            ? {
                ref: `feature-${i}`,
                sha: `sha-${i}`,
                base: 'main',
                fromFork: i % 2 === 0,
                commitsHere: i % 4 === 0 ? true : null,
              }
            : undefined,
        flags:
          i % 5 === 0
            ? { draft: i % 2 === 0, prerelease: i % 10 === 0 }
            : undefined,
        hasPatch: i % 4 === 1,
        comments: i,
        checksDigest: i % 2 === 0 ? `digest-${i}` : undefined,
        checksAt: i % 2 === 0 ? NOW + 25_000 + i : undefined,
        removed,
      }
      const id = await ctx.db.insert('remoteItems', doc)
      const stored = (await ctx.db.get('remoteItems', id))!
      itemSizes.push(getDocumentSize(stored))
      ids.push(id)
    }
    return {
      repoSize: getDocumentSize(repo),
      danaSize: getDocumentSize(dana),
      hollisSize: getDocumentSize(hollis),
      itemSizes,
      ids,
      actorsOut,
    }
  })
  const system = t.withIdentity({
    issuer: 'https://convex.test',
    ...claimsOf('system'),
  })
  const read = (run: (ctx: QueryCtx) => Promise<string>) =>
    system.query(async (ctx) => {
      const raw = await run(ctx)
      const m = await (ctx as unknown as QueryCtx).meta.getTransactionMetrics()
      return {
        raw,
        documents: m.documentsRead.used,
        bytes: m.bytesRead.used,
        queries: m.databaseQueries.used,
      }
    })
  return { system, read, seed }
}

type Seed = Awaited<ReturnType<typeof setup>>['seed']

const descending = (count: number) =>
  Array.from({ length: count }, (_, i) => count - 1 - i)

const expectedItem = (seed: Seed, count: number, i: number) => ({
  id: seed.ids[i],
  repo: REPO,
  kind: 'pull' as const,
  number: 100 + i,
  key: itemKey(i),
  title: `Pull ${i}`,
  body: `Body ${i}`,
  state: STATES[i % 3],
  author: i === count - 1 ? null : i % 2 === 0 ? seed.actorsOut.dana : null,
  labels: [`label-${i % 2}`],
  url: `https://example.test/${REPO}/pull/${100 + i}`,
  created: NOW + 10_000 + i,
  updated: NOW + 20_000 + i,
  closed: i % 3 === 2 ? NOW + 30_000 + i : null,
  merged: i % 6 === 2 ? NOW + 35_000 + i : null,
  head:
    i % 3 === 0
      ? {
          ref: `feature-${i}`,
          sha: `sha-${i}`,
          base: 'main',
          fromFork: i % 2 === 0,
          commitsHere: i % 4 === 0 ? true : null,
        }
      : null,
  flags: i % 5 === 0 ? { draft: i % 2 === 0, prerelease: i % 10 === 0 } : null,
  hasPatch: i % 4 === 1,
  comments: i,
  checksDigest: i % 2 === 0 ? `digest-${i}` : null,
  checksAt: i % 2 === 0 ? NOW + 25_000 + i : null,
  removed:
    i === count - 1
      ? { at: NOW + 50_000, by: null }
      : i % 4 === 0
        ? { at: NOW + 40_000 + i, by: seed.actorsOut.hollis }
        : null,
})

const itemsArgs = { repo: REPO, kind: 'pull' as const, max: 200 }

test('itemsOf, openItems and item return exact output and read each shared actor once', async () => {
  const { read, seed } = await setup(20)
  const full = await read((ctx) =>
    ctx.runQuery(api.forge.providers.itemsOf, itemsArgs),
  )
  const expected = descending(20).map((i) => expectedItem(seed, 20, i))
  expect(JSON.parse(full.raw)).toEqual(expected)
  expect(full.documents).toBe(1 + 20 + 2)
  expect(full.queries).toBe(1 + 1 + 3)
  expect(full.bytes).toBe(
    seed.repoSize +
      seed.itemSizes.reduce((a, b) => a + b, 0) +
      seed.danaSize +
      seed.hollisSize,
  )

  const open = await read((ctx) =>
    ctx.runQuery(api.forge.providers.openItems, itemsArgs),
  )
  const openRows = [
    ...descending(20).filter((i) => STATES[i % 3] === 'open'),
    ...descending(20).filter((i) => STATES[i % 3] === 'draft'),
  ]
  expect(JSON.parse(open.raw)).toEqual(
    openRows.map((i) => expectedItem(seed, 20, i)),
  )
  expect(openRows).toHaveLength(14)
  expect(open.documents).toBe(1 + 14 + 2)
  expect(open.queries).toBe(1 + 2 + 3)
  expect(open.bytes).toBe(
    seed.repoSize +
      openRows.reduce((n, i) => n + seed.itemSizes[i], 0) +
      seed.danaSize +
      seed.hollisSize,
  )

  const one = await read((ctx) =>
    ctx.runQuery(api.forge.providers.item, {
      repo: REPO,
      kind: 'pull',
      key: itemKey(8),
    }),
  )
  expect(JSON.parse(one.raw)).toEqual(expectedItem(seed, 20, 8))
})

test('actor reads stay constant as the item count grows', async () => {
  const small = await setup(20)
  const large = await setup(60)
  for (const [count, seed, first] of [
    [20, small.seed, small] as const,
    [60, large.seed, large] as const,
  ]) {
    const full = await first.read((ctx) =>
      ctx.runQuery(api.forge.providers.itemsOf, itemsArgs),
    )
    expect(JSON.parse(full.raw)).toEqual(
      descending(count).map((i) => expectedItem(seed, count, i)),
    )
    expect(full.documents - 1 - count).toBe(2)
    expect(full.queries).toBe(1 + 1 + 3)
    expect(full.bytes).toBe(
      seed.repoSize +
        seed.itemSizes.reduce((a, b) => a + b, 0) +
        seed.danaSize +
        seed.hollisSize,
    )
    const open = await first.read((ctx) =>
      ctx.runQuery(api.forge.providers.openItems, itemsArgs),
    )
    const rows = Array.from({ length: count }, (_, i) => i).filter(
      (i) => STATES[i % 3] !== 'closed',
    )
    expect(JSON.parse(open.raw)).toEqual(
      [
        ...descending(count).filter((i) => STATES[i % 3] === 'open'),
        ...descending(count).filter((i) => STATES[i % 3] === 'draft'),
      ].map((i) => expectedItem(seed, count, i)),
    )
    expect(open.documents - 1 - rows.length).toBe(2)
    expect(open.queries).toBe(1 + 2 + 3)
  }
})
