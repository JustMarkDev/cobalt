import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { makeFunctionReference } from 'convex/server'
import schema from '../../../convex/schema'
import { load } from '../../../convex/seed'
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

const countRef = makeFunctionReference<
  'query',
  Record<string, unknown>,
  string
>('forge/notifications:unreadCount')
const listRef = makeFunctionReference<'query', Record<string, unknown>, string>(
  'forge/notifications:list',
)

type Repo = {
  full: string
  id: string
  visibility: 'public' | 'private'
  collaborators?: Array<string>
}
type Note = {
  repo: string | null
  repoId?: string | null
  unread?: boolean
  kind?: string
  created?: number
}

const ONE: Repo = { full: 'acme/one', id: 'rep_one', visibility: 'private' }
const TWO: Repo = { full: 'acme/two', id: 'rep_two', visibility: 'private' }
const OPEN: Repo = { full: 'acme/open', id: 'rep_open', visibility: 'public' }
const SHARED: Repo = {
  full: 'dana/shared',
  id: 'rep_shared',
  visibility: 'private',
  collaborators: ['hollis'],
}
const HIDDEN: Repo = {
  full: 'dana/hidden',
  id: 'rep_hidden',
  visibility: 'private',
}
const REPOS = [ONE, TWO, OPEN, SHARED, HIDDEN]

const accountOf = async (ctx: Pick<QueryCtx, 'db'>, handle: string) =>
  (await ctx.db
    .query('accounts')
    .withIndex('by_handle', (q) => q.eq('handle', handle))
    .unique())!

async function setup(repos: Array<Repo>, notes: Array<Note>) {
  const sample = createSampleApi({})
  const t = convexTest(schema, modules)
  await t.run((ctx) =>
    load(ctx, exportWorld(sample.domain, sample.domain.svc.auth as never)),
  )
  await t.run(async (c) => {
    const ctx = c as unknown as MutationCtx
    for (const n of await ctx.db
      .query('notifications')
      .withIndex('by_handle_and_created', (q) => q.eq('handle', 'hollis'))
      .take(500))
      await ctx.db.delete('notifications', n._id)
    const hollis = await accountOf(ctx, 'hollis')
    await ctx.db.patch('accounts', hollis._id, { authId: 'auth_hollis' })
    const { _id, _creationTime, ...org } = await accountOf(ctx, 'northwind')
    await ctx.db.insert('memberships', {
      organizationId: await ctx.db.insert('accounts', {
        ...org,
        handle: 'acme',
        publicId: 'acc_acme',
        requireTwoFactor: false,
      }),
      personId: hollis._id,
      role: 'member',
    })
    const {
      _id: _r,
      _creationTime: _c,
      ...from
    } = (await ctx.db
      .query('repos')
      .withIndex('by_key', (q) => q.eq('key', 'dana/notes'))
      .unique())!
    for (const r of repos) {
      const [owner, name] = r.full.split('/')
      await ctx.db.insert('repos', {
        ...from,
        ownerId: (await accountOf(ctx, owner))._id,
        owner,
        name,
        key: r.full,
        publicId: r.id,
        storeId: `store_${r.id}`,
        visibility: r.visibility,
        collaborators: r.collaborators ?? [],
      })
    }
    const after =
      (await ctx.db.query('repos').order('desc').first())?._creationTime ?? 0
    for (const [i, n] of notes.entries())
      await ctx.db.insert('notifications', {
        handle: 'hollis',
        publicId: `n${i}`,
        kind: n.kind ?? 'mention',
        title: `Notification ${i}`,
        repoId: n.repoId ?? null,
        repo: n.repo,
        path: '/issues/1',
        unread: n.unread ?? true,
        created: n.created ?? after + 1 + i,
      })
  })
  const token = (claims: Record<string, string> = {}) =>
    t.withIdentity({
      subject: 'hollis',
      issuer: 'https://convex.test',
      cb_api: 'true',
      cb_scp: 'notifications:read',
      ...claims,
    })
  return { t, token, person: t.withIdentity({ subject: 'auth_hollis' }) }
}

type Caller = ReturnType<Awaited<ReturnType<typeof setup>>['token']>
type After = { key: number; id: string }
type Page = {
  items: Array<{ id: string; repo: string | null; html_url: string }>
  next: After | null
}

const list = async (as: Caller, args: Record<string, unknown> = {}) =>
  JSON.parse(
    await as.query(listRef, { after: null, limit: 2_000, ...args }),
  ) as Page

const shown = async (as: Caller, args?: Record<string, unknown>) =>
  (await list(as, args)).items.map((x) => x.id)

const count = async (as: Caller) =>
  (JSON.parse(await as.query(countRef, {})) as { unread: number }).unread

const cost = (
  as: Caller,
  ref: typeof listRef,
  args: Record<string, unknown> = {},
) =>
  as.query(async (ctx) => {
    await ctx.runQuery(ref, args)
    const m = await ctx.meta.getTransactionMetrics()
    return {
      documents: m.documentsRead.used,
      queries: m.databaseQueries.used,
    }
  })

const of = (r: Repo): Note => ({ repo: r.full, repoId: r.id })
const legacy = (r: Repo): Note => ({ repo: r.full, repoId: null })
const repeat = (n: number, notes: Array<Note>) =>
  Array.from({ length: n }, () => notes).flat()

const MIXED: Array<Note> = [
  of(ONE),
  of(HIDDEN),
  legacy(ONE),
  legacy(HIDDEN),
  of(TWO),
  of(OPEN),
  legacy(OPEN),
  of(SHARED),
  legacy(SHARED),
  { repo: 'dana/gone', repoId: 'rep_gone' },
  { repo: 'dana/gone' },
  { repo: '~hollis' },
  { repo: '~hollis', repoId: HIDDEN.id },
  { repo: 'northwind' },
  { repo: null },
]
const ALWAYS = [14, 13, 12, 11]
const OPENED = [6, 5]
const ids = (...at: Array<number>) =>
  at.sort((a, b) => b - a).map((i) => `n${i}`)

test.each([
  [
    'the private one first',
    [
      ['rep_old', false],
      ['rep_new', true],
    ],
  ],
  [
    'the public one first',
    [
      ['rep_new', true],
      ['rep_old', false],
    ],
  ],
] as const)(
  'a deleted private repository stays hidden when its name is reused, %s',
  async (_, order) => {
    const { token, person } = await setup(
      [{ full: 'dana/reused', id: 'rep_new', visibility: 'public' }],
      repeat(
        2,
        order.map(([repoId]) => ({ repo: 'dana/reused', repoId })),
      ),
    )
    const seen = ids(...[0, 1, 2, 3].filter((i) => order[i % order.length][1]))
    for (const as of [token(), person]) {
      expect(await shown(as)).toEqual(seen)
      expect(await count(as)).toBe(2)
    }
  },
)

test('a legacy notification predating a new repository stays hidden', async () => {
  const { t, token, person } = await setup(
    [],
    [{ repo: 'dana/reused', repoId: null, created: 1 }],
  )
  await t.run(async (c) => {
    const ctx = c as unknown as MutationCtx
    const {
      _id: _r,
      _creationTime: _c,
      ...from
    } = (await ctx.db
      .query('repos')
      .withIndex('by_key', (q) => q.eq('key', 'dana/notes'))
      .unique())!
    await ctx.db.insert('repos', {
      ...from,
      ownerId: (await accountOf(ctx, 'dana'))._id,
      owner: 'dana',
      name: 'reused',
      key: 'dana/reused',
      publicId: 'rep_new',
      storeId: 'store_rep_new',
      visibility: 'public',
      collaborators: [],
    })
  })
  for (const as of [token(), person]) {
    expect(await shown(as)).toEqual([])
    expect(await count(as)).toBe(0)
  }
})

test('legacy notifications for an existing readable repository stay visible', async () => {
  const { t, token, person } = await setup(
    [ONE, OPEN, SHARED, HIDDEN],
    [legacy(ONE), legacy(OPEN), legacy(SHARED), legacy(HIDDEN)],
  )
  await t.run(async (c) => {
    const ctx = c as unknown as MutationCtx
    const repo = (await ctx.db
      .query('repos')
      .withIndex('by_key', (q) => q.eq('key', OPEN.full))
      .unique())!
    const note = (await ctx.db
      .query('notifications')
      .withIndex('by_publicId', (q) => q.eq('publicId', 'n1'))
      .unique())!
    await ctx.db.patch('notifications', note._id, {
      created: repo._creationTime,
    })
  })
  for (const as of [token(), person]) {
    expect((await shown(as)).sort()).toEqual(['n0', 'n1', 'n2'])
    expect(await count(as)).toBe(3)
  }
})

test('a renamed repository is read and shown by its id', async () => {
  const { token } = await setup(
    [ONE, { full: 'acme/before', id: 'rep_taken', visibility: 'private' }],
    [{ repo: 'acme/before', repoId: ONE.id }, of(ONE)],
  )
  const { items } = await list(token())
  expect(items.map((x) => x.repo)).toEqual(['acme/one', 'acme/one'])
  expect(items[1].html_url).toEndWith('/acme/one/issues/1')
})

test('each viewer gets their own result from the same inbox', async () => {
  const { token, person } = await setup(REPOS, repeat(2, MIXED))
  const twice = (...at: Array<number>) =>
    ids(...at, ...at.map((i) => i + MIXED.length))
  const everything = twice(...ALWAYS, ...OPENED, 0, 2, 4, 7, 8)
  const viewers: Array<[Caller, Array<string>]> = [
    [person, everything],
    [token(), everything],
    [token({ cb_rep: 'acme/one' }), twice(...ALWAYS, ...OPENED, 0, 2)],
    [token({ cb_rep: 'dana/hidden' }), twice(...ALWAYS, ...OPENED)],
    [
      token({ cb_rep: 'acme/two', cb_pth: '["docs/**"]' }),
      twice(...ALWAYS, ...OPENED, 4),
    ],
    [
      token({ cb_run: 'run_1', cb_act: 'acme' }),
      twice(...ALWAYS, ...OPENED, 0, 2, 4),
    ],
    [token({ cb_run: 'run_1', cb_act: 'hollis' }), twice(...ALWAYS, ...OPENED)],
  ]
  for (const [as, expected] of [...viewers, ...[...viewers].reverse()]) {
    expect(await shown(as)).toEqual(expected)
    expect(await count(as)).toBe(expected.length)
  }
})

test('losing access changes the next result', async () => {
  const { t, token, person } = await setup(REPOS, MIXED)
  const readable = [...ALWAYS, ...OPENED, 0, 2, 4, 7, 8]
  for (const as of [person, token()])
    expect(await shown(as)).toEqual(ids(...readable))
  await t.run(async (c) => {
    const ctx = c as unknown as MutationCtx
    const [acme, hollis] = [
      await accountOf(ctx, 'acme'),
      await accountOf(ctx, 'hollis'),
    ]
    const m = await ctx.db
      .query('memberships')
      .withIndex('by_organizationId_and_personId', (q) =>
        q.eq('organizationId', acme._id).eq('personId', hollis._id),
      )
      .unique()
    await ctx.db.delete('memberships', m!._id)
  })
  const left = ids(...ALWAYS, ...OPENED, 7, 8)
  for (const as of [person, token()]) {
    expect(await shown(as)).toEqual(left)
    expect(await count(as)).toBe(left.length)
  }
})

test('pages skip unreadable rows, with and without filters', async () => {
  const notes = Array.from({ length: 24 }, (_, i) => ({
    ...[of(ONE), of(HIDDEN), legacy(HIDDEN), of(SHARED)][i % 4],
    unread: i % 3 !== 0,
    kind: i % 5 === 0 ? 'review' : 'mention',
  }))
  const as = (await setup(REPOS, notes)).token()
  const readable = notes
    .map((n, i) => ({ ...n, i }))
    .filter((n) => n.repo !== HIDDEN.full)
  for (const [filter, keep] of [
    [{}, () => true],
    [{ unread: true }, (n: Note) => !!n.unread],
    [{ kind: 'mention' }, (n: Note) => n.kind === 'mention'],
    [
      { unread: true, kind: 'review' },
      (n: Note) => !!n.unread && n.kind === 'review',
    ],
  ] as const) {
    const expected = ids(...readable.filter(keep).map((n) => n.i))
    const got: Array<string> = []
    let after: After | null = null
    do {
      const page: Page = await list(as, { ...filter, after, limit: 2 })
      expect(page.items).toHaveLength(Math.min(2, expected.length - got.length))
      got.push(...page.items.map((x) => x.id))
      after = page.next
    } while (after)
    expect(got).toEqual(expected)
  }
})

test('a cursor that no longer matches gives an empty last page', async () => {
  const as = (await setup(REPOS, repeat(4, [of(ONE), of(HIDDEN)]))).token()
  for (const id of ['n_gone', 'n1'])
    expect(await list(as, { after: { key: 2, id }, limit: 2 })).toEqual({
      items: [],
      next: null,
    })
  expect(
    await list(as, { unread: false, kind: 'ci', after: null, limit: 2 }),
  ).toEqual({ items: [], next: null })
})

test('access is evaluated once per repository', async () => {
  const each = [of(ONE), of(TWO), of(HIDDEN), of(OPEN), legacy(SHARED)]
  const once = (await setup(REPOS, each)).token()
  const often = (await setup(REPOS, repeat(20, each))).token()
  const more = each.length * 19
  for (const [ref, args] of [
    [countRef, {}],
    [listRef, { after: null, limit: 20 }],
  ] as const) {
    const few = await cost(once, ref, args)
    expect(await cost(often, ref, args)).toEqual({
      documents: few.documents + more,
      queries: few.queries,
    })
  }
})
