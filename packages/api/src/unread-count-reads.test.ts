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
const markRef = makeFunctionReference<
  'mutation',
  Record<string, unknown>,
  string
>('forge/notifications:markRead')

type Note = { repo: string | null; repoId?: string | null; unread: boolean }

const accountOf = async (ctx: Pick<QueryCtx, 'db'>, handle: string) =>
  (await ctx.db
    .query('accounts')
    .withIndex('by_handle', (q) => q.eq('handle', handle))
    .unique())!

const repoOf = async (ctx: Pick<QueryCtx, 'db'>, key: string) =>
  (await ctx.db
    .query('repos')
    .withIndex('by_key', (q) => q.eq('key', key))
    .unique())!

async function addPrivate(
  ctx: MutationCtx,
  name: string,
  collaborators: Array<string>,
) {
  const { _id, _creationTime, ...from } = await repoOf(ctx, 'dana/notes')
  await ctx.db.insert('repos', {
    ...from,
    name,
    key: `dana/${name}`,
    publicId: `rep_${name}`,
    storeId: `store_${name}`,
    collaborators,
  })
}

async function setup(notes: Array<Note>) {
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
    await addPrivate(ctx, 'shared', ['hollis'])
    await addPrivate(ctx, 'other', ['hollis'])
    const after =
      (await ctx.db.query('repos').order('desc').first())?._creationTime ?? 0
    for (const [i, n] of notes.entries())
      await ctx.db.insert('notifications', {
        handle: 'hollis',
        publicId: `ntf_reads_${i}`,
        kind: 'mention',
        title: `Notification ${i}`,
        repoId:
          n.repoId !== undefined
            ? n.repoId
            : n.repo?.includes('/') && !n.repo.startsWith('~')
              ? (await repoOf(ctx, n.repo)).publicId
              : null,
        repo: n.repo,
        path: '/issues/1',
        unread: n.unread,
        created: after + 1 + i,
      })
  })
  const token = (repos?: string) =>
    t.withIdentity({
      subject: 'hollis',
      issuer: 'https://convex.test',
      cb_api: 'true',
      cb_scp: 'notifications:read notifications:write',
      ...(repos ? { cb_rep: repos } : {}),
    })
  return {
    t,
    token,
    person: t.withIdentity({ subject: 'auth_hollis' }),
  }
}

type Caller = ReturnType<Awaited<ReturnType<typeof setup>>['token']>

const count = async (as: Caller) =>
  (JSON.parse(await as.query(countRef, {})) as { unread: number }).unread

const listed = async (as: Caller) => {
  const { items } = JSON.parse(
    await as.query(listRef, { after: null, limit: 2_000 }),
  ) as { items: Array<{ unread: boolean }> }
  return items.filter((x) => x.unread).length
}

const cost = (as: Caller) =>
  as.query(async (ctx) => {
    await ctx.runQuery(countRef, {})
    const m = await ctx.meta.getTransactionMetrics()
    return m.documentsRead.used
  })

const times = (n: number, note: Note) => Array.from({ length: n }, () => note)

const MIXED: Array<Note> = [true, false].flatMap((unread) => [
  { repo: 'dana/gitfs', unread },
  { repo: 'dana/gitfs', repoId: null, unread },
  { repo: 'dana/shared', unread },
  { repo: 'dana/other', unread },
  { repo: 'dana/other', repoId: null, unread },
  { repo: 'dana/notes', unread },
  { repo: 'dana/notes', repoId: null, unread },
  { repo: 'dana/gone', repoId: 'rep_gone', unread },
  { repo: 'dana/gone', repoId: null, unread },
  { repo: '~hollis', unread },
  { repo: 'northwind', unread },
  { repo: null, unread },
])

test('read notifications are not counted and cost no reads', async () => {
  const { token } = await setup([
    ...times(150, { repo: 'dana/gitfs', unread: false }),
    ...times(150, { repo: 'dana/shared', unread: false }),
  ])
  expect(await count(token())).toBe(0)
  expect(await cost(token())).toBe(0)
})

test('the cost follows the unread notifications only', async () => {
  const unread = times(5, { repo: 'dana/gitfs', unread: true })
  const alone = await setup(unread)
  const buried = await setup([
    ...unread,
    ...times(200, { repo: 'dana/gitfs', unread: false }),
  ])
  expect(await count(buried.token())).toBe(5)
  expect(await cost(buried.token())).toBe(await cost(alone.token()))
})

test.each([
  ['a public repository', { repo: 'dana/gitfs' }, 1],
  ['a shared private repository', { repo: 'dana/shared' }, 1],
  ['an unreadable repository', { repo: 'dana/notes' }, 0],
  [
    'an unreadable repository known by name',
    { repo: 'dana/notes', repoId: null },
    0,
  ],
  ['a deleted repository', { repo: 'dana/gone', repoId: 'rep_gone' }, 0],
  [
    'a deleted repository known by name',
    { repo: 'dana/gone', repoId: null },
    0,
  ],
  ['a ~ stream', { repo: '~hollis' }, 1],
  ['a name without an owner', { repo: 'northwind' }, 1],
  ['no repository', { repo: null }, 1],
] as const)('an unread notification in %s', async (_, note, expected) => {
  const { token } = await setup([{ ...note, unread: true }])
  expect(await count(token())).toBe(expected)
  expect(await listed(token())).toBe(expected)
})

test('a mixed inbox counts what the full list shows as unread', async () => {
  const { token, person } = await setup(MIXED)
  for (const [as, expected] of [
    [person, 8],
    [token(), 8],
    [token('dana/shared'), 6],
    [token('dana/gitfs'), 5],
  ] as const) {
    expect(await count(as)).toBe(expected)
    expect(await listed(as)).toBe(expected)
  }
})

test('marking as read changes the next count', async () => {
  const { token } = await setup(MIXED)
  const as = token()
  await as.mutation(markRef, { id: 'ntf_reads_0' })
  expect(await count(as)).toBe(7)
  expect(await listed(as)).toBe(7)
  await as.mutation(markRef, { id: null })
  expect(await count(as)).toBe(0)
  expect(await listed(as)).toBe(0)
})

test('losing access changes the next count', async () => {
  const { t, token, person } = await setup(MIXED)
  await t.run(async (c) => {
    const ctx = c as unknown as MutationCtx
    const shared = await repoOf(ctx, 'dana/shared')
    await ctx.db.patch('repos', shared._id, { collaborators: [] })
  })
  for (const as of [person, token()]) {
    expect(await count(as)).toBe(7)
    expect(await listed(as)).toBe(7)
  }
  expect(await count(token('dana/shared'))).toBe(5)
})
