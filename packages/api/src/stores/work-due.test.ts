import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { api as forge } from '../../../../convex/_generated/api'
import schema from '../../../../convex/schema'
import { load } from '../../../../convex/seed'
import { claimsOf } from '../domain/convex'
import { createSampleApi } from '../index'
import { exportWorld } from '../seed-export'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

const START = new Date('2026-11-08T12:00:00Z').getTime()
beforeEach(() => setSystemTime(new Date(START)))
afterEach(() => setSystemTime())

async function setup() {
  const sample = createSampleApi({})
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    load(ctx, exportWorld(sample.domain, sample.domain.svc.auth as never)),
  )
  const asApi = t.withIdentity(claimsOf('system'))
  const next = async () =>
    JSON.parse(await asApi.query(forge.forge.providers.nextDue, {})) as Record<
      string,
      unknown
    >
  return { t, asApi, next }
}

test('nextDue skips links that are gone and finds the next live one', async () => {
  const { t, asApi, next } = await setup()
  await t.run(async (ctx) => {
    for (const r of await ctx.db.query('remoteRepos').collect())
      await ctx.db.delete('remoteRepos', r._id)
    const repos = await ctx.db.query('repos').take(2)
    for (const [n, repo] of repos.entries())
      await ctx.db.insert('remoteRepos', {
        provider: 'github',
        instance: 'github.com',
        externalId: String(n),
        fullName: `o/${n}`,
        repoId: repo._id,
        connectionId: null,
        by: 'dana',
        state: n === 0 ? 'gone' : 'linked',
        problem: null,
        installation: 1,
        webhookId: null,
        credentialId: null,
        lfs: false,
        meta: {
          private: false,
          archived: false,
          defaultBranch: 'main',
          description: '',
          stars: 0,
          forks: 0,
          license: null,
          website: null,
        },
        lastPull: START,
        lastSync: null,
        itemsDue: START + n * 1_000,
        at: START,
      })
  })
  expect((await next()).items).toBe(START + 1_000)
  const due = JSON.parse(
    await asApi.query(forge.forge.providers.itemsDue, {
      now: START + 1_000,
      max: 1,
    }),
  ) as Array<{ fullName: string }>
  expect(due.map((r) => r.fullName)).toEqual(['o/1'])
})

test('nextDue tells sweeps, sizes and indexes apart', async () => {
  const { t, next } = await setup()
  await t.run(async (ctx) => {
    for (const table of ['sweeps', 'repoSizes', 'codeIndexes'] as const)
      for (const d of await ctx.db.query(table).collect())
        await ctx.db.delete(table, d._id)
  })
  expect(await next()).toMatchObject({
    git: null,
    blob: null,
    provider: null,
    measure: false,
    index: false,
  })
  await t.run(async (ctx) => {
    await ctx.db.insert('sweeps', {
      kind: 'blob',
      key: 'upl_1',
      created: START,
      lease: START + 5_000,
    })
    const repo = (await ctx.db.query('repos').first())!
    await ctx.db.insert('repoSizes', {
      repoId: repo._id,
      storeId: repo.storeId,
      bytes: 0,
      measured: 0,
      stale: true,
    })
  })
  expect(await next()).toMatchObject({
    git: null,
    blob: START + 5_000,
    provider: null,
    measure: true,
    index: false,
  })
})

test('nextDue is the API server’s only', async () => {
  const { t } = await setup()
  await expect(t.query(forge.forge.providers.nextDue, {})).rejects.toThrow()
})

for (const sort of ['updated_at', 'number'] as const)
  for (const desc of [true, false])
    test(`changes by state page like a filtered full list (${sort}, ${desc ? 'desc' : 'asc'})`, async () => {
      const { t, asApi } = await setup()
      await t.run(async (ctx) => {
        for (const [n, c] of (
          await ctx.db.query('changes').collect()
        ).entries())
          await ctx.db.patch('changes', c._id, {
            updated: START - Math.floor(n / 3) * 1_000,
          })
      })
      const list = async (state: string | undefined, limit: number) => {
        const got: Array<{ number: number; state: string }> = []
        type Page = {
          items: Array<{ number: number; state: string }>
          next: { key: string | number; id: string } | null
        }
        let after: Page['next'] = null
        do {
          const page: Page = JSON.parse(
            await asApi.query(forge.forge.changes.list, {
              owner: 'dana',
              name: 'gitfs',
              state,
              sort,
              desc,
              after,
              limit,
              expand: [],
              at: START,
            }),
          )
          got.push(...page.items)
          after = page.next
        } while (after)
        return got.map((c) => [c.number, c.state] as const)
      }
      const all = await list('all', 100)
      expect(all.length).toBeGreaterThan(3)
      const open = all.filter(([, s]) => s === 'open' || s === 'draft')
      expect(open.length).toBeGreaterThan(1)
      expect(await list(undefined, 1)).toEqual(open)
      expect(await list('landed,open', 2)).toEqual(
        all.filter(([, s]) => s === 'open' || s === 'landed'),
      )
    })
