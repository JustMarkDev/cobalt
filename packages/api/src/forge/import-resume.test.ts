import { expect, test } from 'bun:test'
import { RemoteItems, parseProgress } from './items'
import { MemoryProviderStore } from './store'
import { ProviderSync } from './sync'
import { ProviderError } from './types'
import type { Materialize } from './items'
import type {
  ExternalActor,
  ForgeProvider,
  RemoteComment,
  RemoteIssue,
  RemotePull,
  RemoteRelease,
  RemoteReview,
} from './types'

const BACKOFF = 15 * 60_000
const COMPLETE_MS = 3 * 60 * 60_000

const alice: ExternalActor = {
  id: 'u1',
  login: 'alice',
  name: 'Alice',
  avatar: null,
}

const pull = (
  number: number,
  updated = 100,
  title = `Pull ${number}`,
): RemotePull => ({
  number,
  title,
  body: `Body ${number}`,
  state: 'open',
  draft: false,
  author: alice,
  labels: [],
  head: { ref: `feature-${number}`, sha: `sha-${number}`, fromFork: false },
  base: { ref: 'main' },
  created: 10,
  updated,
  closed: null,
  merged: null,
  url: `https://gitlab.com/o/r/-/merge_requests/${number}`,
})

const issue = (
  number: number,
  updated = 100,
  title = `Issue ${number}`,
): RemoteIssue => ({
  number,
  title,
  body: `Issue body ${number}`,
  state: 'open',
  author: alice,
  labels: [],
  created: 10,
  updated,
  closed: null,
  url: `https://gitlab.com/o/r/-/issues/${number}`,
})

const release = (id: string, updated = 100): RemoteRelease => ({
  id,
  tag: `v${id}`,
  name: `Release ${id}`,
  body: 'Notes.',
  draft: false,
  prerelease: false,
  author: alice,
  created: updated,
  published: updated,
  url: `https://gitlab.com/o/r/-/releases/${id}`,
  assets: [],
})

const comment = (
  id: string,
  author: ExternalActor,
  number: number,
): RemoteComment => ({
  id,
  number,
  body: id,
  author,
  created: 100,
  updated: 100,
})

type Setup = {
  pulls?: Array<RemotePull>
  issues?: Array<RemoteIssue>
  releases?: Array<RemoteRelease>
  comments?: Record<string, Array<RemoteComment>>
  reviews?: Record<number, Array<RemoteReview>>
  failReviewNumber?: number
  window?: number
  limitStatus?: number
  pageSize?: number
  pageEtags?: boolean
  failRelease?: string
}

async function setup(o: Setup = {}) {
  const t0 = 1_800_000_000_000
  let t = t0
  const limitStatus = o.limitStatus ?? 429
  const pageSize = o.pageSize ?? 100
  const pageEtags = o.pageEtags ?? false
  let windowBucket = Math.floor(t / BACKOFF)
  let windowUsed = 0
  const state = {
    pulls: o.pulls ?? [],
    issues: o.issues ?? [],
    releases: o.releases ?? [],
    comments: o.comments ?? {},
    reviews: o.reviews ?? {},
    etags: { pulls: 'p0', issues: 'i0', releases: 'r0' },
    failRelease: o.failRelease ?? null,
    failReviewNumber: o.failReviewNumber ?? null,
    limit: o.window ?? 1000,
  }
  const calls = {
    requests: 0,
    listPulls: 0,
    listIssues: 0,
    listComments: 0,
    listReleases: 0,
    listReviews: 0,
    putItem: 0,
    patches: [] as Array<Record<string, unknown>>,
    due: [] as Array<[string, number | null]>,
  }
  const spend = () => {
    const bucket = Math.floor(t / BACKOFF)
    if (bucket !== windowBucket) {
      windowBucket = bucket
      windowUsed = 0
    }
    calls.requests++
    if (windowUsed >= state.limit)
      throw new ProviderError('gitlab', limitStatus, 'rate limit exceeded')
    windowUsed++
  }
  const listPage = <T>(
    items: Array<T>,
    etagKey: keyof typeof state.etags,
    options: { cursor?: string | null; etag?: string | null },
  ) => {
    spend()
    const start = options.cursor ? Number(options.cursor) : 0
    const etag =
      pageEtags && start > 0
        ? `${state.etags[etagKey]}:${start}`
        : state.etags[etagKey]
    if (options.etag && options.etag === etag)
      return { items: [], next: null, etag, notModified: true }
    const slice = items.slice(start, start + pageSize)
    const next =
      start + pageSize < items.length ? String(start + pageSize) : null
    return { items: slice, next, etag, notModified: false }
  }
  const forge: Record<string, unknown> = {
    listPulls: (
      _auth: unknown,
      _slug: string,
      options: { cursor?: string | null; etag?: string | null } = {},
    ) => {
      calls.listPulls++
      return Promise.resolve(listPage(state.pulls, 'pulls', options))
    },
    listIssues: (
      _auth: unknown,
      _slug: string,
      options: { cursor?: string | null; etag?: string | null } = {},
    ) => {
      calls.listIssues++
      return Promise.resolve(listPage(state.issues, 'issues', options))
    },
    listReleases: (
      _auth: unknown,
      _slug: string,
      options: { cursor?: string | null; etag?: string | null } = {},
    ) => {
      calls.listReleases++
      return Promise.resolve(listPage(state.releases, 'releases', options))
    },
    listComments: (
      _auth: unknown,
      _slug: string,
      number: number,
      on: 'issue' | 'pull' = 'issue',
    ) => {
      calls.listComments++
      spend()
      return Promise.resolve(state.comments[`${on}:${number}`] ?? [])
    },
  }
  if (o.reviews) {
    forge.listReviews = (_auth: unknown, _slug: string, number: number) => {
      calls.listReviews++
      spend()
      if (state.failReviewNumber === number) {
        state.failReviewNumber = null
        return Promise.reject(new ProviderError('gitlab', 403, 'rate limited'))
      }
      return Promise.resolve(state.reviews[number] ?? [])
    }
  }
  const store = new MemoryProviderStore()
  const putItem = store.putItem.bind(store)
  store.putItem = (...a) => {
    calls.putItem++
    return putItem(...a)
  }
  const patchRemote = store.patchRemote.bind(store)
  store.patchRemote = (...a) => {
    calls.patches.push(a[1])
    return patchRemote(...a)
  }
  const setItemsDue = store.setItemsDue.bind(store)
  store.setItemsDue = (...a) => {
    calls.due.push([a[0], a[1]])
    return setItemsDue(...a)
  }
  const sync = {
    store,
    now: () => t,
    forge: () => forge,
    authOf: () => Promise.resolve({ kind: 'installation', installation: 1 }),
    host: null,
  } as unknown as ProviderSync
  const materialized = new Map<string, number>()
  const materializeCalls: Array<string> = []
  const reviewCounts = new Map<string, number>()
  const keyOf = (item: Parameters<Materialize>[1]) => {
    if (item.kind === 'pull' || item.kind === 'issue')
      return `${item.kind}:${item.number}`
    if (item.kind === 'release') return `release:${item.externalId}`
    return item.kind
  }
  const materialize: Materialize = (_full, item) => {
    const key = keyOf(item)
    materializeCalls.push(key)
    materialized.set(key, (materialized.get(key) ?? 0) + 1)
    if (item.kind === 'pull') reviewCounts.set(key, item.reviews?.length ?? 0)
    if (
      item.kind === 'release' &&
      state.failRelease !== null &&
      item.externalId === state.failRelease
    ) {
      state.failRelease = null
      return Promise.reject(new Error('release failed'))
    }
    return Promise.resolve('updated')
  }
  const items = new RemoteItems(sync, () => Promise.resolve(true), materialize)
  const providerSync = new ProviderSync({
    store,
    forges: { gitlab: forge as unknown as ForgeProvider },
    oauth: {},
    vault: null,
    hookSecret: null,
    githubHookSecret: null,
    hookBase: '',
    stateKey: null,
    now: () => t,
  })
  await store.claimRemote({
    provider: 'gitlab',
    instance: 'gitlab.com',
    externalId: '1',
    fullName: 'o/r',
    repo: 'o/r',
    connectionId: null,
    by: 'dana',
    state: 'linked',
    problem: null,
    installation: null,
    webhookId: null,
    credentialId: null,
    lfs: false,
    meta: { defaultBranch: 'main' },
    lastPull: t,
    lastSync: null,
    at: t,
  } as unknown as Parameters<typeof store.claimRemote>[0])
  const current = async () => (await store.remoteOfRepo('o/r'))!
  const run = async () => {
    const r = await current()
    await items.syncRepo(r)
  }
  return {
    store,
    items,
    providerSync,
    state,
    calls,
    materialized,
    materializeCalls,
    reviewCounts,
    current,
    run,
    start: t0,
    advance: (ms: number) => (t += ms),
    now: () => t,
  }
}

type H = Awaited<ReturnType<typeof setup>>

async function runUntilImported(s: H, max: number) {
  let attempts = 0
  while (attempts < max && (await s.current()).importedAt === null) {
    await s.run()
    attempts++
    if ((await s.current()).importedAt === null) s.advance(BACKOFF)
  }
  return attempts
}

async function seedStale(s: H, kind: 'pull' | 'issue', number: number) {
  await s.store.putItem('o/r', {
    kind,
    number,
    key: String(number),
    title: `Stale ${number}`,
    body: '',
    state: 'open',
    authorId: null,
    labels: [],
    url: 'u',
    created: 1,
    updated: 1,
    closed: null,
    merged: null,
    head:
      kind === 'pull'
        ? {
            ref: 'f',
            sha: 's',
            base: 'main',
            fromFork: false,
            commitsHere: true,
          }
        : null,
    flags: kind === 'pull' ? { draft: false, prerelease: false } : null,
  })
}

test('a large import resumes across rate-limit windows and mirrors every item once', async () => {
  const pulls = Array.from({ length: 40 }, (_, i) => pull(i + 1))
  const issues = Array.from({ length: 40 }, (_, i) => issue(i + 41))
  const comments: Record<string, Array<RemoteComment>> = {}
  for (const p of pulls)
    comments[`pull:${p.number}`] = [comment(`pc${p.number}`, alice, p.number)]
  for (const i of issues)
    comments[`issue:${i.number}`] = [comment(`ic${i.number}`, alice, i.number)]
  const s = await setup({ pulls, issues, comments, window: 12 })
  const start = s.now()
  await s.run()
  const failed = await s.current()
  expect(failed.importedAt).toBeNull()
  expect(failed.etags._format).toBeUndefined()
  const saved = parseProgress(failed.etags._resume)
  expect(saved).not.toBeNull()
  expect(saved!.fmt).toBe('2')
  expect(saved!.at).toBe(start)
  expect(Array.isArray(saved!.pulls) && saved!.pulls.length > 0).toBe(true)
  expect(saved!.issues).toEqual([])
  expect(saved!.releases).toBe(false)
  expect(s.calls.due.at(-1)).toEqual(['o/r', start + BACKOFF])
  expect(s.materialized.size).toBeGreaterThan(0)

  let attempts = 1
  const max = 25
  while (attempts < max && (await s.current()).importedAt === null) {
    s.advance(BACKOFF)
    await s.run()
    attempts++
  }
  expect(attempts).toBeLessThan(max)
  expect(attempts).toBeGreaterThan(1)
  const end = await s.current()
  expect(end.importedAt).toBe(start)
  expect(end.importedAt).not.toBe(s.now())
  expect(end.etags._resume).toBeUndefined()
  expect(end.etags._format).toBe('2')
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now()])
  for (const p of pulls) {
    const item = await s.store.item('o/r', 'pull', String(p.number))
    expect(item?.title).toBe(p.title)
    expect(item?.removed).toBeNull()
    expect(item?.comments).toBe(1)
    expect(s.materialized.get(`pull:${p.number}`)).toBe(1)
  }
  for (const i of issues) {
    const item = await s.store.item('o/r', 'issue', String(i.number))
    expect(item?.title).toBe(i.title)
    expect(item?.removed).toBeNull()
    expect(item?.comments).toBe(1)
    expect(s.materialized.get(`issue:${i.number}`)).toBe(1)
  }
})

test('a 403 window saves item progress and backs off like a 429', async () => {
  const s = await setup({
    pulls: [pull(1), pull(2), pull(3)],
    issues: [issue(4)],
    window: 3,
    limitStatus: 403,
  })
  const start = s.now()
  await s.run()
  const failed = await s.current()
  expect(failed.importedAt).toBeNull()
  const saved = parseProgress(failed.etags._resume)
  expect(saved?.at).toBe(start)
  expect(saved?.pulls).toEqual(['1', '2'])
  expect(saved?.issues).toEqual([])
  expect(s.calls.due.at(-1)).toEqual(['o/r', start + BACKOFF])
  const attempts = await runUntilImported(s, 15)
  expect(attempts).toBeLessThan(15)
  const end = await s.current()
  expect(end.importedAt).toBe(start)
  expect(end.etags._resume).toBeUndefined()
  expect(s.materialized.get('pull:1')).toBe(1)
  expect(s.materialized.get('pull:2')).toBe(1)
  expect(s.materialized.get('pull:3')).toBe(1)
  expect(s.materialized.get('issue:4')).toBe(1)
})

test('unsorted and reversed provider lists complete every item exactly once across attempts', async () => {
  const pullNumbers = [
    12, 7, 19, 3, 25, 1, 16, 9, 22, 5, 14, 2, 20, 8, 11, 4, 18, 6, 15, 10,
  ]
  const issueNumbers = [9, 2, 11, 5, 1, 8, 3, 10, 4, 7, 6]
  const s = await setup({
    pulls: pullNumbers.map((n) => pull(n)),
    issues: issueNumbers.map((n) => issue(n)),
    pageSize: 6,
    window: 9,
  })
  const attempts = await runUntilImported(s, 25)
  expect(attempts).toBeLessThan(25)
  expect(attempts).toBeGreaterThan(1)
  const end = await s.current()
  expect(end.importedAt).toBe(s.start)
  expect(end.etags._resume).toBeUndefined()
  expect(end.etags._format).toBe('2')
  for (const n of pullNumbers) {
    expect(s.materialized.get(`pull:${n}`)).toBe(1)
    expect((await s.store.item('o/r', 'pull', String(n)))?.removed).toBeNull()
  }
  for (const n of issueNumbers) {
    expect(s.materialized.get(`issue:${n}`)).toBe(1)
    expect((await s.store.item('o/r', 'issue', String(n)))?.removed).toBeNull()
  }
})

test('an item edited between attempts is caught by the immediate incremental catch-up', async () => {
  const s = await setup({
    pulls: [pull(1, 100, 'Original 1'), pull(2), pull(3)],
    issues: [issue(10)],
    window: 4,
  })
  const start = s.now()
  await s.run()
  const failed = await s.current()
  expect(failed.importedAt).toBeNull()
  const saved = parseProgress(failed.etags._resume)
  expect(saved?.pulls).toBe(true)
  expect(saved?.issues).toEqual([])
  expect(saved?.releases).toBe(false)
  expect(s.calls.due.at(-1)).toEqual(['o/r', start + BACKOFF])
  expect(s.materializeCalls.filter((k) => k === 'pull:1').length).toBe(1)
  expect((await s.store.item('o/r', 'pull', '1'))?.title).toBe('Original 1')

  s.advance(5 * 60_000)
  s.state.pulls[0] = pull(1, s.now(), 'Edited 1')
  s.state.etags.pulls = 'p1'
  s.advance(10 * 60_000)

  await s.run()
  const resumed = await s.current()
  expect(s.now()).toBe(start + BACKOFF)
  expect(resumed.importedAt).toBe(start)
  expect(resumed.etags._resume).toBeUndefined()
  expect(resumed.etags._format).toBe('2')
  expect(resumed.etags.pulls).toBe('p0')
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now()])
  expect((await s.store.item('o/r', 'pull', '1'))?.title).toBe('Original 1')
  expect(s.materializeCalls.filter((k) => k === 'pull:1').length).toBe(1)
  expect((await s.store.item('o/r', 'issue', '10'))?.title).toBe('Issue 10')

  s.advance(BACKOFF)
  await s.run()
  const caughtUp = await s.current()
  expect(caughtUp.importedAt).toBe(s.now())
  expect(caughtUp.etags.pulls).toBe('p1')
  expect((await s.store.item('o/r', 'pull', '1'))?.title).toBe('Edited 1')
  expect(s.materializeCalls.filter((k) => k === 'pull:1').length).toBe(2)
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now() + COMPLETE_MS])
})

test('removeMissing on a resumed pass keeps skipped and late-deleted items while removing stale ones', async () => {
  const s = await setup({
    pulls: [pull(1), pull(2), pull(3)],
    issues: [issue(10), issue(11)],
    window: 5,
  })
  await seedStale(s, 'pull', 999)
  await seedStale(s, 'issue', 888)
  const start = s.now()
  await s.run()
  const failed = await s.current()
  expect(failed.importedAt).toBeNull()
  expect(parseProgress(failed.etags._resume)).toEqual({
    fmt: '2',
    at: start,
    pulls: true,
    issues: [],
    releases: false,
    pullsCursor: null,
    pullsPages: 1,
    issuesCursor: null,
    issuesPages: 0,
  })
  expect((await s.store.item('o/r', 'pull', '999'))?.removed).not.toBeNull()
  expect((await s.store.item('o/r', 'issue', '888'))?.removed).toBeNull()
  expect(s.calls.due.at(-1)).toEqual(['o/r', start + BACKOFF])

  s.state.pulls = s.state.pulls.filter((p) => p.number !== 2)
  s.advance(BACKOFF)
  await s.run()
  const end = await s.current()
  expect(end.importedAt).toBe(start)
  expect(end.etags._resume).toBeUndefined()
  expect(end.etags._format).toBe('2')
  expect(end.etags.pulls).toBe('p0')
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now()])
  expect((await s.store.item('o/r', 'pull', '1'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '2'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '3'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '999'))?.removed).not.toBeNull()
  expect((await s.store.item('o/r', 'issue', '10'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'issue', '11'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'issue', '888'))?.removed).not.toBeNull()
})

test('a tiny rate window completes a multi-page import with cursor resume', async () => {
  const pulls = Array.from({ length: 10 }, (_, i) => pull(i + 1))
  const issues = [issue(11), issue(12), issue(13)]
  const s = await setup({ pulls, issues, pageSize: 1, window: 3 })
  const start = s.now()
  await s.run()
  const first = await s.current()
  expect(first.importedAt).toBeNull()
  expect(first.etags._format).toBeUndefined()
  expect(parseProgress(first.etags._resume)).toEqual({
    fmt: '2',
    at: start,
    pulls: ['1'],
    issues: [],
    releases: false,
    pullsCursor: '1',
    pullsPages: 1,
    issuesCursor: null,
    issuesPages: 0,
  })
  expect(first.etags.pulls).toBe('p0')
  expect(s.materializeCalls).toEqual(['pull:1'])
  expect(s.materialized.get('pull:1')).toBe(1)
  expect(s.materialized.get('pull:2')).toBeUndefined()
  expect(s.calls.due.at(-1)).toEqual(['o/r', start + BACKOFF])

  let attempts = 1
  const max = 20
  while (attempts < max && (await s.current()).importedAt === null) {
    s.advance(BACKOFF)
    await s.run()
    attempts++
    expect(s.materializeCalls.length).toBeLessThanOrEqual(
      pulls.length + issues.length,
    )
  }
  expect(attempts).toBe(13)
  expect(attempts).toBeLessThan(max)
  const end = await s.current()
  expect(end.importedAt).toBe(start)
  expect(end.importedAt).not.toBe(s.now())
  expect(end.etags._resume).toBeUndefined()
  expect(end.etags._format).toBe('2')
  expect(end.etags.pulls).toBe('p0')
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now()])
  expect(s.materializeCalls).toEqual([
    ...pulls.map((p) => `pull:${p.number}`),
    ...issues.map((i) => `issue:${i.number}`),
  ])
  for (const p of pulls) {
    const item = await s.store.item('o/r', 'pull', String(p.number))
    expect(item?.title).toBe(p.title)
    expect(item?.removed).toBeNull()
    expect(s.materialized.get(`pull:${p.number}`)).toBe(1)
  }
  for (const i of issues) {
    const item = await s.store.item('o/r', 'issue', String(i.number))
    expect(item?.title).toBe(i.title)
    expect(item?.removed).toBeNull()
    expect(s.materialized.get(`issue:${i.number}`)).toBe(1)
  }
})

test('cursor resume preserves page-0 etags across page fetches and mid-page limits and catches later edits', async () => {
  const s = await setup({
    pulls: [pull(1, 100, 'Original 1'), pull(2), pull(3), pull(4), pull(5)],
    issues: [issue(10)],
    pageSize: 2,
    window: 3,
    pageEtags: true,
  })
  const start = s.now()
  await s.run()
  const first = await s.current()
  expect(first.importedAt).toBeNull()
  expect(parseProgress(first.etags._resume)).toEqual({
    fmt: '2',
    at: start,
    pulls: ['1', '2'],
    issues: [],
    releases: false,
    pullsCursor: '2',
    pullsPages: 1,
    issuesCursor: null,
    issuesPages: 0,
  })
  expect(first.etags.pulls).toBe('p0')
  expect(s.materializeCalls).toEqual(['pull:1', 'pull:2'])
  expect(s.calls.due.at(-1)).toEqual(['o/r', start + BACKOFF])

  s.advance(5 * 60_000)
  s.state.pulls[0] = pull(1, s.now(), 'Edited 1')
  s.state.etags.pulls = 'p1'
  s.advance(10 * 60_000)
  await s.run()
  const second = await s.current()
  expect(parseProgress(second.etags._resume)).toEqual({
    fmt: '2',
    at: start,
    pulls: ['1', '2', '3', '4'],
    issues: [],
    releases: false,
    pullsCursor: '4',
    pullsPages: 2,
    issuesCursor: null,
    issuesPages: 0,
  })
  expect(second.etags.pulls).toBe('p0')
  expect(s.materializeCalls).toEqual(['pull:1', 'pull:2', 'pull:3', 'pull:4'])
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now() + BACKOFF])

  s.advance(BACKOFF)
  await s.run()
  const third = await s.current()
  expect(parseProgress(third.etags._resume)).toEqual({
    fmt: '2',
    at: start,
    pulls: true,
    issues: [],
    releases: false,
    pullsCursor: null,
    pullsPages: 3,
    issuesCursor: null,
    issuesPages: 0,
  })
  expect(third.etags.pulls).toBe('p0')
  expect(s.materializeCalls).toEqual([
    'pull:1',
    'pull:2',
    'pull:3',
    'pull:4',
    'pull:5',
  ])
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now() + BACKOFF])

  s.advance(BACKOFF)
  await s.run()
  const resumed = await s.current()
  expect(resumed.importedAt).toBe(start)
  expect(resumed.etags._resume).toBeUndefined()
  expect(resumed.etags._format).toBe('2')
  expect(resumed.etags.pulls).toBe('p0')
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now()])
  expect((await s.store.item('o/r', 'pull', '1'))?.title).toBe('Original 1')
  expect(s.materializeCalls).toEqual([
    'pull:1',
    'pull:2',
    'pull:3',
    'pull:4',
    'pull:5',
    'issue:10',
  ])

  s.advance(BACKOFF)
  s.state.limit = 10
  s.state.pulls.splice(1, 0, pull(6, s.now(), 'New 6'))
  s.state.etags.pulls = 'p2'
  await s.run()
  const caughtUp = await s.current()
  expect(caughtUp.importedAt).toBe(s.now())
  expect(caughtUp.etags.pulls).toBe('p2')
  expect((await s.store.item('o/r', 'pull', '1'))?.title).toBe('Edited 1')
  expect((await s.store.item('o/r', 'pull', '6'))?.title).toBe('New 6')
  expect(s.materializeCalls).toEqual([
    'pull:1',
    'pull:2',
    'pull:3',
    'pull:4',
    'pull:5',
    'issue:10',
    'pull:1',
    'pull:6',
  ])
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now() + COMPLETE_MS])
})

test('removeMissing on a cursor-resumed complete pass removes absent items and keeps skipped ones', async () => {
  const s = await setup({
    pulls: [pull(1), pull(2), pull(3), pull(4)],
    issues: [issue(10)],
    pageSize: 1,
    window: 7,
  })
  await seedStale(s, 'pull', 999)
  await seedStale(s, 'issue', 888)
  const start = s.now()
  await s.run()
  const failed = await s.current()
  expect(failed.importedAt).toBeNull()
  expect(parseProgress(failed.etags._resume)).toEqual({
    fmt: '2',
    at: start,
    pulls: ['1', '2', '3'],
    issues: [],
    releases: false,
    pullsCursor: '3',
    pullsPages: 3,
    issuesCursor: null,
    issuesPages: 0,
  })
  expect((await s.store.item('o/r', 'pull', '4'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '999'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'issue', '888'))?.removed).toBeNull()
  expect(s.calls.due.at(-1)).toEqual(['o/r', start + BACKOFF])

  s.state.pulls = [pull(1), pull(2), pull(3), pull(5)]
  s.advance(BACKOFF)
  await s.run()
  const end = await s.current()
  expect(end.importedAt).toBe(start)
  expect(end.etags._resume).toBeUndefined()
  expect(end.etags._format).toBe('2')
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now()])
  expect(s.materializeCalls).toEqual([
    'pull:1',
    'pull:2',
    'pull:3',
    'pull:5',
    'issue:10',
  ])
  expect((await s.store.item('o/r', 'pull', '1'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '2'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '3'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '4'))?.removed).not.toBeNull()
  expect((await s.store.item('o/r', 'pull', '5'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '999'))?.removed).not.toBeNull()
  expect((await s.store.item('o/r', 'issue', '10'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'issue', '888'))?.removed).not.toBeNull()
})

test('FIRST_PAGES cap is preserved across cursor-resumed attempts', async () => {
  const pulls = Array.from({ length: 35 }, (_, i) => pull(i + 1))
  const s = await setup({ pulls, issues: [], pageSize: 1, window: 4 })
  const start = s.now()
  let attempts = 0
  let listPullsAtCap = 0
  while (attempts < 20) {
    const r = await s.current()
    const p = parseProgress(r.etags._resume)
    if (attempts > 0) s.advance(BACKOFF)
    if (p?.pullsPages === 30) listPullsAtCap = s.calls.listPulls
    await s.run()
    attempts++
    const after = await s.current()
    if (after.importedAt !== null) break
    expect(
      parseProgress(after.etags._resume)?.pullsPages ?? 0,
    ).toBeLessThanOrEqual(30)
  }
  expect(attempts).toBe(16)
  expect(listPullsAtCap).toBeGreaterThan(0)
  expect(s.calls.listPulls).toBe(listPullsAtCap)
  const end = await s.current()
  expect(end.importedAt).toBe(start)
  expect(end.etags._resume).toBeUndefined()
  expect(end.etags._format).toBe('2')
  expect(s.materializeCalls).toEqual(
    pulls.slice(0, 30).map((p) => `pull:${p.number}`),
  )
  for (const p of pulls.slice(30))
    expect(await s.store.item('o/r', 'pull', String(p.number))).toBeNull()
})

test('parseProgress rejects bad JSON, wrong format and unknown shapes', () => {
  expect(parseProgress(undefined)).toBeNull()
  expect(parseProgress('')).toBeNull()
  expect(parseProgress('not json')).toBeNull()
  expect(parseProgress('[]')).toBeNull()
  expect(parseProgress('{}')).toBeNull()
  expect(
    parseProgress(
      JSON.stringify({
        fmt: '1',
        at: 1,
        pulls: [],
        issues: [],
        releases: false,
      }),
    ),
  ).toBeNull()
  expect(
    parseProgress(
      JSON.stringify({
        fmt: '2',
        at: '1',
        pulls: [],
        issues: [],
        releases: false,
      }),
    ),
  ).toBeNull()
  expect(
    parseProgress(
      JSON.stringify({
        fmt: '2',
        at: 1,
        pulls: [1],
        issues: [],
        releases: false,
      }),
    ),
  ).toBeNull()
  expect(
    parseProgress(
      JSON.stringify({
        fmt: '2',
        at: 1,
        pulls: 'all',
        issues: [],
        releases: false,
      }),
    ),
  ).toBeNull()
  expect(
    parseProgress(
      JSON.stringify({
        fmt: '2',
        at: 1,
        pulls: [],
        issues: [],
        releases: 'no',
      }),
    ),
  ).toBeNull()
  expect(
    parseProgress(JSON.stringify({ fmt: '2', at: 1, pulls: [], issues: [] })),
  ).toBeNull()
  expect(
    parseProgress(
      JSON.stringify({
        fmt: '2',
        at: 123,
        pulls: ['1', '2'],
        issues: true,
        releases: false,
      }),
    ),
  ).toEqual({
    fmt: '2',
    at: 123,
    pulls: ['1', '2'],
    issues: true,
    releases: false,
    pullsCursor: null,
    pullsPages: 0,
    issuesCursor: null,
    issuesPages: 0,
  })
  expect(
    parseProgress(
      JSON.stringify({
        fmt: '2',
        at: 123,
        pulls: ['1'],
        issues: ['2'],
        releases: false,
        pullsCursor: 'pc',
        pullsPages: 5,
        issuesCursor: null,
        issuesPages: 30,
      }),
    ),
  ).toEqual({
    fmt: '2',
    at: 123,
    pulls: ['1'],
    issues: ['2'],
    releases: false,
    pullsCursor: 'pc',
    pullsPages: 5,
    issuesCursor: null,
    issuesPages: 30,
  })
  for (const bad of [
    { pullsCursor: 5 },
    { issuesCursor: {} },
    { pullsPages: -1 },
    { pullsPages: 1.5 },
    { pullsPages: '1' },
    { pullsPages: null },
    { pullsPages: 31 },
    { issuesPages: -1 },
    { issuesPages: 31 },
  ])
    expect(
      parseProgress(
        JSON.stringify({
          fmt: '2',
          at: 1,
          pulls: [],
          issues: [],
          releases: false,
          ...bad,
        }),
      ),
    ).toBeNull()
})

test('a malformed saved progress is ignored and a fresh pass completes', async () => {
  const s = await setup({ pulls: [pull(1)], issues: [issue(2)] })
  const r = await s.current()
  await s.store.patchRemote(r.id, {
    etags: { _resume: '{bad', _format: '1' },
  })
  await s.run()
  const end = await s.current()
  expect(end.importedAt).toBe(s.now())
  expect(end.etags._resume).toBeUndefined()
  expect(end.etags._format).toBe('2')
  expect((await s.store.item('o/r', 'pull', '1'))?.title).toBe('Pull 1')
  expect((await s.store.item('o/r', 'issue', '2'))?.title).toBe('Issue 2')
})

test('a non-rate-limit failure saves progress and retries releases whole kind', async () => {
  const s = await setup({
    pulls: [pull(1)],
    issues: [issue(2)],
    releases: [release('r1'), release('r2')],
    failRelease: 'r2',
  })
  const start = s.now()
  await expect(s.run()).rejects.toThrow('release failed')
  const failed = await s.current()
  expect(failed.importedAt).toBeNull()
  expect(s.calls.due).toEqual([])
  expect(parseProgress(failed.etags._resume)).toEqual({
    fmt: '2',
    at: start,
    pulls: true,
    issues: true,
    releases: false,
    pullsCursor: null,
    pullsPages: 1,
    issuesCursor: null,
    issuesPages: 1,
  })
  expect(s.materialized.get('release:r1')).toBe(1)
  expect(s.materialized.get('release:r2')).toBe(1)

  await s.run()
  const done = await s.current()
  expect(done.importedAt).toBe(start)
  expect(done.etags._resume).toBeUndefined()
  expect(done.etags._format).toBe('2')
  expect(s.materialized.get('release:r1')).toBe(2)
  expect(s.materialized.get('release:r2')).toBe(2)
  expect(s.calls.listReleases).toBe(2)
  expect((await s.store.item('o/r', 'release', 'r1'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'release', 'r2'))?.removed).toBeNull()
})

test('a rate-limited catch-up after a resumed pass keeps old etags and retries new and edited pulls', async () => {
  const s = await setup({
    pulls: [pull(1, 100, 'Original 1'), pull(2), pull(3)],
    issues: [issue(10)],
    window: 4,
  })
  const start = s.now()
  await s.run()
  expect(parseProgress((await s.current()).etags._resume)?.pulls).toBe(true)
  s.advance(5 * 60_000)
  s.state.pulls[0] = pull(1, s.now(), 'Edited 1')
  s.state.pulls.push(pull(4, s.now()), pull(5, s.now()), pull(6, s.now()))
  s.state.etags.pulls = 'p1'
  s.advance(10 * 60_000)
  await s.run()
  const resumed = await s.current()
  expect(s.now()).toBe(start + BACKOFF)
  expect(resumed.importedAt).toBe(start)
  expect(resumed.etags._resume).toBeUndefined()
  expect(resumed.etags.pulls).toBe('p0')
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now()])
  expect((await s.store.item('o/r', 'pull', '1'))?.title).toBe('Original 1')
  expect(await s.store.item('o/r', 'pull', '6')).toBeNull()
  expect(s.materialized.get('pull:6')).toBeUndefined()

  s.advance(BACKOFF)
  s.state.limit = 3
  await s.run()
  const failed = await s.current()
  expect(failed.importedAt).toBe(start)
  expect(failed.etags.pulls).toBe('p0')
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now() + BACKOFF])
  expect((await s.store.item('o/r', 'pull', '1'))?.title).toBe('Edited 1')
  expect((await s.store.item('o/r', 'pull', '4'))?.title).toBe('Pull 4')
  expect((await s.store.item('o/r', 'pull', '5'))?.title).toBe('Pull 5')
  expect(await s.store.item('o/r', 'pull', '6')).toBeNull()
  expect(s.materialized.get('pull:4')).toBe(1)
  expect(s.materialized.get('pull:6')).toBeUndefined()

  s.state.limit = 10
  s.advance(BACKOFF)
  await s.run()
  const caughtUp = await s.current()
  expect(caughtUp.importedAt).toBe(s.now())
  expect(caughtUp.etags.pulls).toBe('p1')
  expect((await s.store.item('o/r', 'pull', '1'))?.title).toBe('Edited 1')
  expect((await s.store.item('o/r', 'pull', '6'))?.title).toBe('Pull 6')
  expect(s.materialized.get('pull:6')).toBe(1)
  for (const n of [1, 2, 3, 4, 5, 6])
    expect((await s.store.item('o/r', 'pull', String(n)))?.removed).toBeNull()
})

test('a rate-limited plain incremental pass does not persist page-0 etags and imports new pulls on retry', async () => {
  const s = await setup({ pulls: [pull(1), pull(2)], issues: [issue(9)] })
  const start = s.now()
  await s.run()
  const seeded = await s.current()
  expect(seeded.importedAt).toBe(start)
  expect(seeded.etags.pulls).toBe('p0')
  s.advance(BACKOFF)
  s.state.pulls.push(pull(3, s.now()), pull(4, s.now()), pull(5, s.now()))
  s.state.etags.pulls = 'p1'
  s.state.limit = 2
  await s.run()
  const failed = await s.current()
  expect(failed.importedAt).toBe(start)
  expect(failed.etags.pulls).toBe('p0')
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now() + BACKOFF])
  expect(s.materialized.get('pull:3')).toBe(1)
  expect(await s.store.item('o/r', 'pull', '5')).toBeNull()
  expect(s.materialized.get('pull:5')).toBeUndefined()
  s.state.limit = 10
  s.advance(BACKOFF)
  await s.run()
  const done = await s.current()
  expect(done.importedAt).toBe(s.now())
  expect(done.etags.pulls).toBe('p1')
  expect((await s.store.item('o/r', 'pull', '3'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '4'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '5'))?.title).toBe('Pull 5')
  expect(s.materialized.get('pull:5')).toBe(1)
})

test('manual scheduleItems full reset clears saved resume progress and starts fresh', async () => {
  const s = await setup({
    pulls: [pull(1), pull(2)],
    issues: [issue(3)],
    window: 2,
  })
  const start = s.now()
  await s.run()
  const failed = await s.current()
  expect(failed.importedAt).toBeNull()
  expect(parseProgress(failed.etags._resume)?.pulls).toEqual(['1'])
  expect(s.materialized.get('pull:1')).toBe(1)
  s.calls.patches = []
  await s.providerSync.scheduleItems('o/r', 0)
  const reset = await s.current()
  expect(reset.importedAt).toBeNull()
  expect(reset.etags._resume).toBeUndefined()
  expect(s.calls.patches.at(-1)).toEqual({
    importedAt: null,
    etags: { pulls: 'p0' },
  })
  expect(s.calls.due.at(-1)).toEqual(['o/r', start])
  s.state.limit = 20
  s.advance(BACKOFF)
  await s.run()
  const done = await s.current()
  expect(done.importedAt).toBe(s.now())
  expect(done.importedAt).not.toBe(start)
  expect(done.etags._resume).toBeUndefined()
  expect(done.etags._format).toBe('2')
  expect(s.materialized.get('pull:1')).toBe(2)
  expect(s.materialized.get('pull:2')).toBe(1)
  expect((await s.store.item('o/r', 'pull', '1'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '2'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'issue', '3'))?.removed).toBeNull()
})

test('deleted resets clear saved resume progress on both fallback paths', async () => {
  const s = await setup({
    pulls: [pull(1)],
    issues: [issue(2)],
    comments: { 'pull:1': [comment('c1', alice, 1)] },
  })
  const start = s.now()
  await s.run()
  const seeded = await s.current()
  expect(seeded.importedAt).toBe(start)
  const expected = { ...seeded.etags }
  const resume = JSON.stringify({
    fmt: '2',
    at: start - 1000,
    pulls: ['1'],
    issues: [],
    releases: false,
  })
  await s.store.patchRemote(seeded.id, {
    etags: { ...expected, _resume: resume },
  })
  s.calls.patches = []
  const withResume = await s.current()
  await s.items.onEvent(withResume, {
    kind: 'comment',
    action: 'deleted',
    repo: withResume.externalId,
    slug: withResume.fullName,
    number: 99,
    actor: alice,
  })
  const afterComment = await s.current()
  expect(afterComment.importedAt).toBeNull()
  expect(afterComment.etags).toEqual(expected)
  expect(afterComment.etags._format).toBe('2')
  expect(s.calls.patches.at(-1)).toEqual({ importedAt: null, etags: expected })
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now()])

  await s.store.patchRemote(seeded.id, {
    importedAt: start,
    etags: { ...expected, _resume: resume },
  })
  const again = await s.current()
  s.calls.patches = []
  await s.items.onEvent(again, {
    kind: 'issues',
    action: 'deleted',
    repo: again.externalId,
    slug: again.fullName,
    number: 2,
    actor: alice,
  })
  const afterIssue = await s.current()
  expect(afterIssue.importedAt).toBeNull()
  expect(afterIssue.etags).toEqual(expected)
  expect(s.calls.patches.at(-1)).toEqual({ importedAt: null, etags: expected })
})

test('a review rate limit keeps the pull pending and retries it with reviews on the next pass', async () => {
  const s = await setup({
    pulls: [pull(1)],
    issues: [issue(2)],
    reviews: {
      1: [
        {
          id: 'rv1',
          author: alice,
          state: 'approved',
          body: 'LGTM',
          sha: 'sha-1',
          created: 100,
        },
      ],
    },
    failReviewNumber: 1,
  })
  const start = s.now()
  await s.run()
  const failed = await s.current()
  expect(failed.importedAt).toBeNull()
  expect(parseProgress(failed.etags._resume)).toEqual({
    fmt: '2',
    at: start,
    pulls: [],
    issues: [],
    releases: false,
    pullsCursor: null,
    pullsPages: 0,
    issuesCursor: null,
    issuesPages: 0,
  })
  expect(s.calls.due.at(-1)).toEqual(['o/r', start + BACKOFF])
  expect(s.calls.listReviews).toBe(1)
  expect(s.reviewCounts.get('pull:1')).toBeUndefined()
  expect(s.materialized.get('pull:1')).toBeUndefined()
  s.advance(BACKOFF)
  await s.run()
  const done = await s.current()
  expect(done.importedAt).toBe(start)
  expect(done.etags._resume).toBeUndefined()
  expect(done.etags._format).toBe('2')
  expect(s.calls.listReviews).toBe(2)
  expect(s.reviewCounts.get('pull:1')).toBe(1)
  expect(s.materialized.get('pull:1')).toBe(1)
})
