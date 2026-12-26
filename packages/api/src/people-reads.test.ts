import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { makeFunctionReference } from 'convex/server'
import schema from '../../../convex/schema'
import type { MutationCtx } from '../../../convex/_generated/server'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

const listRef = makeFunctionReference<'query', Record<string, unknown>, string>(
  'forge/people:listPeople',
)

const NOW = Date.UTC(2026, 5, 15)
const BASE_URL = 'https://cobaltforge.dev'

type RepoSeed = {
  name: string
  visibility?: 'public' | 'private'
  stars?: number
  languages?: Array<[string, number]>
}

type PersonSeed = {
  handle: string
  name?: string
  bio?: string
  kind?: 'person' | 'organization'
  followers?: number
  searchable?: boolean
  authId?: string
  repos?: Array<RepoSeed>
}

type Entry = {
  object: string
  handle: string
  name: string
  bio: string
  followers: number
  repositories: number
  stars: number
  languages: Array<string>
  html_url: string
  viewer_follows: boolean | null
}

type Page = {
  items: Array<Entry>
  next: { key: number | string; id: string } | null
}

type ListArgs = {
  q?: string
  after?: Page['next']
  limit?: number
}

async function seedPeople(
  ctx: Pick<MutationCtx, 'db'>,
  people: Array<PersonSeed>,
  follows: Array<{ who: string; whom: string }>,
) {
  for (const [i, person] of people.entries()) {
    const accountId = await ctx.db.insert('accounts', {
      kind: person.kind ?? 'person',
      handle: person.handle,
      name: person.name ?? person.handle,
      bio: person.bio ?? '',
      publicId: `acc_${person.handle}`,
      created: NOW + i,
      updated: NOW + i,
      version: 1,
      aclRev: 1,
      ...(person.authId ? { authId: person.authId } : {}),
    })
    if (person.searchable === false)
      await ctx.db.insert('accountPrefs', {
        handle: person.handle,
        prefs: JSON.stringify({ searchable: false }),
      })
    if (person.followers !== undefined)
      await ctx.db.insert('peopleStats', {
        handle: person.handle,
        followers: person.followers,
        following: 0,
        rev: 0,
      })
    for (const [j, repo] of (person.repos ?? []).entries())
      await ctx.db.insert('repos', {
        publicId: `rep_${person.handle}_${repo.name}`,
        storeId: `store_${person.handle}_${repo.name}`,
        ownerId: accountId,
        owner: person.handle,
        name: repo.name,
        key: `${person.handle}/${repo.name}`,
        description: '',
        visibility: repo.visibility ?? 'public',
        defaultBranch: 'main',
        stars: repo.stars ?? 0,
        starsTodayBase: 0,
        forks: 0,
        upstream: null,
        install: null,
        category: null,
        languages: (repo.languages ?? [['TypeScript', 100]]).map(
          ([name, pct]) => [name, pct],
        ),
        license: null,
        website: null,
        docsUrl: null,
        collaborators: [],
        maintainers: [person.handle],
        maintainerGrants: [],
        env: [],
        created: NOW + i * 1000 + j,
        updated: NOW,
        version: 1,
        aclRev: 1,
      })
  }
  for (const follow of follows)
    await ctx.db.insert('follows', { who: follow.who, whom: follow.whom })
}

async function setup(input: {
  people: Array<PersonSeed>
  follows?: Array<{ who: string; whom: string }>
}) {
  const t = convexTest(schema, modules)
  await t.run((ctx) => seedPeople(ctx, input.people, input.follows ?? []))
  const token = (subject: string) =>
    t.withIdentity({
      subject,
      issuer: 'https://convex.test',
      cb_api: 'true',
      cb_scp: 'people:read',
    })
  return { t, token }
}

type Caller = Pick<Awaited<ReturnType<typeof setup>>['t'], 'query'>

const listArgs = (opts: ListArgs) => ({
  ...(opts.q !== undefined ? { q: opts.q } : {}),
  after: opts.after ?? null,
  limit: opts.limit ?? 10,
})

const list = async (as: Caller, opts: ListArgs = {}) =>
  JSON.parse(await as.query(listRef, listArgs(opts))) as Page

const cost = (as: Caller, opts: ListArgs = {}) =>
  as.query(async (ctx) => {
    await ctx.runQuery(listRef, listArgs(opts))
    const m = await ctx.meta.getTransactionMetrics()
    return {
      documents: m.documentsRead.used,
      bytes: m.bytesRead.used,
      queries: m.databaseQueries.used,
    }
  })

const DIRECTORY: Array<PersonSeed> = [
  {
    handle: 'ada',
    name: 'Ada Lovelace',
    bio: 'Analytical engines',
    followers: 50,
    repos: [
      {
        name: 'alpha',
        stars: 4,
        languages: [
          ['TypeScript', 80],
          ['Rust', 20],
        ],
      },
      {
        name: 'beta',
        stars: 1,
        languages: [
          ['TypeScript', 50],
          ['Go', 50],
        ],
      },
      {
        name: 'secret',
        visibility: 'private',
        stars: 100,
        languages: [['Rust', 100]],
      },
      {
        name: 'gamma',
        stars: 0,
        languages: [
          ['Rust', 100],
          ['C++', 5],
        ],
      },
    ],
  },
  {
    handle: 'bob',
    name: 'Bob',
    followers: 40,
    repos: [{ name: 'delta', stars: 7, languages: [['Python', 100]] }],
  },
  { handle: 'cy', followers: 40 },
  {
    handle: 'dee',
    followers: 10,
    repos: [{ name: 'epsilon', stars: 2, languages: [['Zig', 100]] }],
  },
  { handle: 'eve', followers: 5 },
  {
    handle: 'hidden',
    followers: 999,
    searchable: false,
    repos: [{ name: 'quiet', stars: 99 }],
  },
  { handle: 'northwind', kind: 'organization', followers: 500 },
]

const pageRepos: Array<RepoSeed> = [
  { name: 'alpha', stars: 2, languages: [['TypeScript', 100]] },
  { name: 'beta', stars: 1, languages: [['Rust', 100]] },
  { name: 'gamma', stars: 0, languages: [['Go', 100]] },
]

const peopleWithBackgroundRepos = (withRepos: boolean): Array<PersonSeed> =>
  Array.from({ length: 60 }, (_pos, i) => ({
    handle: `person-${String(i).padStart(2, '0')}`,
    followers: 100 - i,
    repos:
      i < 3
        ? pageRepos
        : withRepos
          ? Array.from({ length: 1 + (i % 15) }, (_at, j): RepoSeed => ({
              name: `bg-${String(j).padStart(2, '0')}`,
              stars: j,
              languages: [['Rust', 100]],
            }))
          : [],
  }))

test('page cost does not grow with repositories outside the page', async () => {
  const few = await setup({
    people: peopleWithBackgroundRepos(false),
  })
  const many = await setup({
    people: peopleWithBackgroundRepos(true),
  })
  const cheap = await cost(few.t, { limit: 3 })
  const expensive = await cost(many.t, { limit: 3 })
  expect(cheap.documents).toBeGreaterThan(3)
  expect(expensive.queries).toBe(cheap.queries)
  expect(expensive.documents).toBe(cheap.documents)
  expect(expensive.bytes).toBe(cheap.bytes)
  expect((await list(many.t, { limit: 3 })).items.map((p) => p.handle)).toEqual(
    ['person-00', 'person-01', 'person-02'],
  )
})

test('cursor pages return the next people and their fields', async () => {
  const { token } = await setup({
    people: DIRECTORY,
    follows: [
      { who: 'viewer', whom: 'ada' },
      { who: 'viewer', whom: 'dee' },
      { who: 'ada', whom: 'bob' },
    ],
  })
  const as = token('viewer')
  const first = await list(as, { limit: 2 })
  expect(first.items.map((p) => p.handle)).toEqual(['ada', 'bob'])
  expect(first.next).toEqual({ key: 2, id: 'bob' })
  const second = await list(as, { after: first.next, limit: 2 })
  expect(second.items.map((p) => p.handle)).toEqual(['cy', 'dee'])
  expect(second.next).toEqual({ key: 4, id: 'dee' })
  expect(second.items).toEqual([
    {
      object: 'person',
      handle: 'cy',
      name: 'cy',
      bio: '',
      followers: 40,
      repositories: 0,
      stars: 0,
      languages: [],
      html_url: `${BASE_URL}/cy`,
      viewer_follows: false,
    },
    {
      object: 'person',
      handle: 'dee',
      name: 'dee',
      bio: '',
      followers: 10,
      repositories: 1,
      stars: 2,
      languages: ['Zig'],
      html_url: `${BASE_URL}/dee`,
      viewer_follows: true,
    },
  ])
  const third = await list(as, { after: second.next, limit: 2 })
  expect(third.items.map((p) => p.handle)).toEqual(['eve'])
  expect(third.next).toBeNull()
})

test('hidden and non-searchable people stay filtered out', async () => {
  const { t, token } = await setup({ people: DIRECTORY })
  expect((await list(t)).items.map((p) => p.handle)).toEqual([
    'ada',
    'bob',
    'cy',
    'dee',
    'eve',
  ])
  expect((await list(t, { q: 'hidden' })).items).toEqual([])
  expect((await list(t, { q: 'northwind' })).items).toEqual([])
  expect(
    (await list(token('viewer'))).items.map((p) => p.handle),
  ).not.toContain('hidden')
  const own = await list(token('hidden'), { q: 'hidden' })
  expect(own.items.map((p) => p.handle)).toEqual(['hidden'])
})

test('person fields come from the public repositories only', async () => {
  const { t, token } = await setup({
    people: DIRECTORY,
    follows: [
      { who: 'viewer', whom: 'ada' },
      { who: 'ada', whom: 'bob' },
    ],
  })
  const first = await list(token('viewer'), { limit: 1 })
  expect(first.items[0]).toEqual({
    object: 'person',
    handle: 'ada',
    name: 'Ada Lovelace',
    bio: 'Analytical engines',
    followers: 50,
    repositories: 3,
    stars: 5,
    languages: ['TypeScript', 'Rust', 'Go'],
    html_url: `${BASE_URL}/ada`,
    viewer_follows: true,
  })
  const all = await list(token('viewer'))
  const bob = all.items.find((p) => p.handle === 'bob')!
  expect(bob.repositories).toBe(1)
  expect(bob.stars).toBe(7)
  expect(bob.languages).toEqual(['Python'])
  expect(bob.viewer_follows).toBe(false)
  const own = await list(token('ada'))
  expect(own.items.find((p) => p.handle === 'ada')!.viewer_follows).toBeNull()
  expect(own.items.find((p) => p.handle === 'bob')!.viewer_follows).toBe(true)
  expect((await list(t)).items.every((p) => p.viewer_follows === null)).toBe(
    true,
  )
})

test('a search reads preferences only for matching people', async () => {
  const people: Array<PersonSeed> = [
    ...Array.from({ length: 80 }, (_pos, i): PersonSeed => ({
      handle: `other-${String(i).padStart(2, '0')}`,
      followers: i,
      repos: [{ name: 'one', languages: [['TypeScript', 100]] }],
    })),
    {
      handle: 'person-123',
      followers: 7,
      repos: [{ name: 'two', stars: 1, languages: [['Rust', 100]] }],
    },
  ]
  const { t } = await setup({ people })
  const found = await list(t, { q: 'person-123', limit: 10 })
  expect(found.items.map((p) => p.handle)).toEqual(['person-123'])
  const matches = 1
  const { queries } = await cost(t, { q: 'person-123', limit: 10 })
  expect(queries).toBeLessThanOrEqual(matches + 5)
})
