import { describe, expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { makeFunctionReference } from 'convex/server'
import schema from '../../../convex/schema'
import { load } from '../../../convex/seed'
import { personPrincipal } from './auth'
import { ConvexDomain, claimsOf } from './domain/convex'
import { EventLog } from './events'
import { createSampleApi } from './index'
import { T0 } from './sample'
import { exportWorld } from './seed-export'
import { ConvexExtras } from './stores/convex-extras'
import type { MutationCtx } from '../../../convex/_generated/server'
import type { ConvexCall } from './domain/convex'
import type { Attached } from './domain/records'
import type { MirrorRec } from './extras'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

const mirrorsOf = makeFunctionReference<
  'query',
  { fulls: Array<string> },
  string
>('forge/extras:mirrorsOf')

const now = () => T0 + 3_600_000
const OWNED = Array.from({ length: 11 }, (_, i) => `northwind/batch-${i}`)

const mirror = (
  slug: string,
  state: MirrorRec['state'] = 'in-sync',
): MirrorRec => ({
  id: `mir_${slug}`,
  host: 'git.example',
  slug,
  direction: 'push',
  state,
  lastSync: T0,
  detail: state === 'failing' ? 'The key was refused.' : null,
  created: T0,
})

const document = (mirrors?: Array<MirrorRec>) => ({
  ...(mirrors ? { mirrors } : {}),
  env: [{ name: 'INVENTED_NAME', secret: true, set: ['production'] }],
  sealed: { INVENTED_NAME: { production: 'invented-sealed-value' } },
  confirmations: [{ id: 'invented-confirmation' }],
  audit: [{ at: T0, who: 'dana', action: 'invented-audit-entry' }],
})

async function setup(documents: Record<string, object>) {
  const sample = createSampleApi({})
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    load(ctx, exportWorld(sample.domain, sample.domain.svc.auth as never)),
  )
  await t.run(async (c) => {
    const ctx = c as unknown as MutationCtx
    const repo = (key: string) =>
      ctx.db
        .query('repos')
        .withIndex('by_key', (q) => q.eq('key', key))
        .unique()
    const { _id, _creationTime, ...from } = (await repo('northwind/relay'))!
    const {
      _id: _counters,
      _creationTime: _made,
      ...counters
    } = (await ctx.db
      .query('repoCounters')
      .withIndex('by_repoId', (q) => q.eq('repoId', _id))
      .unique())!
    for (const r of await ctx.db.query('repos').take(500))
      if (r.owner === 'northwind' || r.owner === 'dana')
        await ctx.db.delete('repos', r._id)
    for (const [i, key] of OWNED.entries()) {
      const repoId = await ctx.db.insert('repos', {
        ...from,
        name: key.split('/')[1],
        key,
        publicId: `rep_batch_${i}`,
        storeId: `store_batch_${i}`,
        created: T0 + i,
      })
      await ctx.db.insert('repoCounters', { ...counters, repoId })
      if (key in documents)
        await ctx.db.insert('repoExtras', {
          repoId,
          json: JSON.stringify(documents[key]),
          version: 1,
        })
    }
  })
  const system = t.withIdentity({
    ...claimsOf('system'),
    issuer: 'https://convex.test',
  })
  const calls: Array<{ name: string; args: Record<string, unknown> }> = []
  const broken = { batch: 0 }
  const call: ConvexCall = async (kind, name, args, who) => {
    calls.push({ name, args })
    if (
      name === 'forge/extras:mirrorsOf' &&
      calls.filter((c) => c.name === name).length === broken.batch
    )
      throw new Error('unreachable')
    const as =
      who === null
        ? t
        : t.withIdentity({ ...claimsOf(who), issuer: 'https://convex.test' })
    const fn = (
      as as unknown as Record<
        string,
        (ref: unknown, args: unknown) => Promise<unknown>
      >
    )[kind]
    return await fn(makeFunctionReference(name as never), args)
  }
  const domain = new ConvexDomain(
    { api: 'https://api.test', html: 'https://test' },
    call,
    new EventLog(now),
    {
      extras: new ConvexExtras(call, now),
      git: { commits: () => Promise.resolve([]) },
    } as unknown as Attached,
    now,
  )
  const dana = personPrincipal('dana', now())
  return {
    t,
    system,
    calls,
    broken,
    inbox: () => domain.inbox(dana, 100),
    dashboard: () => domain.dashboard(dana, 'northwind'),
    batches: () =>
      calls
        .filter((c) => c.name === 'forge/extras:mirrorsOf')
        .map((c) => c.args.fulls),
  }
}

describe('mirrorsOf', () => {
  test('refuses anyone but the API server', async () => {
    const { t } = await setup({})
    const dana = t.withIdentity({
      ...claimsOf(personPrincipal('dana', now())),
      issuer: 'https://convex.test',
    })
    for (const as of [t, dana])
      await expect(as.query(mirrorsOf, { fulls: [OWNED[0]] })).rejects.toThrow(
        'Only the API server can do this.',
      )
  })

  test('answers mirrors only, in the order asked, [] for what is missing', async () => {
    const { system } = await setup({
      [OWNED[0]]: document([mirror('zero')]),
      [OWNED[1]]: document(),
      [OWNED[2]]: document([mirror('two-a'), mirror('two-b', 'failing')]),
    })
    const text = await system.query(mirrorsOf, {
      fulls: [OWNED[2], 'northwind/gone', OWNED[1], OWNED[3], OWNED[0]],
    })
    expect(JSON.parse(text)).toEqual([
      [mirror('two-a'), mirror('two-b', 'failing')],
      [],
      [],
      [],
      [mirror('zero')],
    ])
    expect(text).not.toMatch(/invented|env|sealed|confirmations|audit/i)
  })

  test('takes 10 names and rejects 11', async () => {
    const { system } = await setup({})
    expect(
      JSON.parse(await system.query(mirrorsOf, { fulls: OWNED.slice(0, 10) })),
    ).toHaveLength(10)
    await expect(system.query(mirrorsOf, { fulls: OWNED })).rejects.toThrow(
      'at most 10',
    )
  })
})

describe.each(['inbox', 'dashboard'] as const)('the %s', (page) => {
  const documents = Object.fromEntries(
    OWNED.map((full, i) => [
      full,
      document([mirror(`m${i}`, i === 10 ? 'failing' : 'in-sync')]),
    ]),
  )

  test('reads the mirrors of 11 repositories in 2 queries', async () => {
    const s = await setup(documents)
    await s[page]()
    const batches = s.batches() as Array<Array<string>>
    expect(batches.map((b) => b.length)).toEqual([10, 1])
    expect(batches.flat().sort()).toEqual([...OWNED].sort())
    expect(s.calls.map((c) => c.name)).not.toContain('forge/extras:get')
  })

  test('shows a failing mirror from the second batch', async () => {
    const s = await setup(documents)
    const shown = JSON.stringify(await s[page]())
    expect(s.batches()[1]).toEqual([OWNED[10]])
    expect(shown).toContain('The key was refused.')
    expect(shown).toContain(OWNED[10])
  })

  test('fails when the second batch cannot be read', async () => {
    const s = await setup(documents)
    s.broken.batch = 2
    await expect(s[page]()).rejects.toThrow('unreachable')
  })
})
