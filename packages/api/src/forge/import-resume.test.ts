import { expect, test } from 'bun:test'
import { RemoteItems, parseProgress } from './items'
import { MemoryProviderStore } from './store'
import { ProviderError } from './types'
import type { Materialize } from './items'
import type { ProviderSync } from './sync'
import type {
  ExternalActor,
  ForgeProvider,
  RemoteComment,
  RemoteIssue,
  RemotePull,
  RemoteRelease,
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
  window?: number
  limitStatus?: number
  pageSize?: number
  failRelease?: string
}

async function setup(o: Setup = {}) {
  const t0 = 1_800_000_000_000
  let t = t0
  const limit = o.window ?? 1000
  const limitStatus = o.limitStatus ?? 429
  const pageSize = o.pageSize ?? 100
  let windowBucket = Math.floor(t / BACKOFF)
  let windowUsed = 0
  const state = {
    pulls: o.pulls ?? [],
    issues: o.issues ?? [],
    releases: o.releases ?? [],
    comments: o.comments ?? {},
    etags: { pulls: 'p0', issues: 'i0', releases: 'r0' },
    failRelease: o.failRelease ?? null,
  }
  const calls = {
    requests: 0,
    listPulls: 0,
    listIssues: 0,
    listComments: 0,
    listReleases: 0,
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
    if (windowUsed >= limit)
      throw new ProviderError('gitlab', limitStatus, 'rate limit exceeded')
    windowUsed++
  }
  const listPage = <T>(
    items: Array<T>,
    etagKey: keyof typeof state.etags,
    options: { cursor?: string | null; etag?: string | null },
  ) => {
    spend()
    const etag = state.etags[etagKey]
    if (options.etag && options.etag === etag)
      return { items: [], next: null, etag, notModified: true }
    const start = options.cursor ? Number(options.cursor) : 0
    const slice = items.slice(start, start + pageSize)
    const next =
      start + pageSize < items.length ? String(start + pageSize) : null
    return { items: slice, next, etag, notModified: false }
  }
  const forge = {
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
  } as unknown as ForgeProvider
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
    state,
    calls,
    materialized,
    materializeCalls,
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

test('removeMissing on a resumed pass keeps skipped items and removes absent ones', async () => {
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
  const saved = parseProgress(failed.etags._resume)
  expect(saved?.pulls).toBe(true)
  expect(saved?.issues).toEqual([])
  expect(saved?.releases).toBe(false)
  expect(s.calls.due.at(-1)).toEqual(['o/r', start + BACKOFF])

  s.state.pulls = s.state.pulls.filter((p) => p.number !== 2)
  s.advance(BACKOFF)
  await s.run()
  const end = await s.current()
  expect(end.importedAt).toBe(start)
  expect(end.etags._resume).toBeUndefined()
  expect(end.etags._format).toBe('2')
  expect(s.calls.due.at(-1)).toEqual(['o/r', s.now()])
  expect((await s.store.item('o/r', 'pull', '1'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '3'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'pull', '2'))?.removed).not.toBeNull()
  expect((await s.store.item('o/r', 'pull', '999'))?.removed).not.toBeNull()
  expect((await s.store.item('o/r', 'issue', '10'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'issue', '11'))?.removed).toBeNull()
  expect((await s.store.item('o/r', 'issue', '888'))?.removed).not.toBeNull()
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
  })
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
