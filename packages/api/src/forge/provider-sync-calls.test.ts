import { expect, test } from 'bun:test'
import { RemoteItems } from './items'
import { MemoryProviderStore } from './store'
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

const alice: ExternalActor = {
  id: 'u1',
  login: 'alice',
  name: 'Alice',
  avatar: null,
}
const bob: ExternalActor = {
  id: 'u2',
  login: 'bob',
  name: 'Bob',
  avatar: null,
}
const carol: ExternalActor = {
  id: 'u3',
  login: 'carol',
  name: 'Carol',
  avatar: null,
}
const dave: ExternalActor = {
  id: 'u4',
  login: 'dave',
  name: 'Dave',
  avatar: null,
}
const erin: ExternalActor = {
  id: 'u5',
  login: 'erin',
  name: 'Erin',
  avatar: null,
}
const frank: ExternalActor = {
  id: 'u6',
  login: 'frank',
  name: 'Frank',
  avatar: null,
}

const comment = (
  id: string,
  author: ExternalActor,
  number: number,
  body = id,
  created = 100,
): RemoteComment => ({
  id,
  number,
  body,
  author,
  created,
  updated: created,
})

const pull = (number: number, author: ExternalActor | null): RemotePull => ({
  number,
  title: `Pull ${number}`,
  body: `Body ${number}`,
  state: 'open',
  draft: false,
  author,
  labels: [],
  head: { ref: `feature-${number}`, sha: `sha-${number}`, fromFork: false },
  base: { ref: 'main' },
  created: 10,
  updated: 20,
  closed: null,
  merged: null,
  url: `https://gitlab.com/o/r/-/merge_requests/${number}`,
})

const issue = (number: number, author: ExternalActor | null): RemoteIssue => ({
  number,
  title: `Issue ${number}`,
  body: `Issue body ${number}`,
  state: 'open',
  author,
  labels: [],
  created: 10,
  updated: 20,
  closed: null,
  url: `https://gitlab.com/o/r/-/issues/${number}`,
})

const release = (id: string, author: ExternalActor | null): RemoteRelease => ({
  id,
  tag: `v${id}`,
  name: `Release ${id}`,
  body: 'Notes.',
  draft: false,
  prerelease: false,
  author,
  created: 10,
  published: 10,
  url: `https://gitlab.com/o/r/-/releases/${id}`,
  assets: [],
})

type Setup = {
  pulls?: Array<RemotePull>
  issues?: Array<RemoteIssue>
  releases?: Array<RemoteRelease>
  comments?: Record<string, Array<RemoteComment>>
}

async function setup(o: Setup = {}) {
  let t = 1_800_000_000_000
  let auth: { kind: 'installation'; installation: number } | null = {
    kind: 'installation',
    installation: 1,
  }
  const remoteState = {
    pulls: o.pulls ?? [],
    issues: o.issues ?? [],
    releases: o.releases ?? [],
    comments: o.comments ?? {},
  }
  const state = {
    failComments: false,
    createdCommentId: 'c-new',
    issueForWrite: issue(5, alice),
    pullForWrite: pull(7, alice),
  }
  const calls = {
    listPulls: 0,
    listIssues: 0,
    listComments: 0,
    comments: [] as Array<{ number: number; on: 'issue' | 'pull' }>,
    putItem: 0,
    putComments: 0,
    materialize: 0,
    upsertActor: 0,
    upserted: [] as Array<string>,
    patches: [] as Array<Record<string, unknown>>,
    due: [] as Array<[string, number | null]>,
  }
  const actorIds = new Map<string, string>()
  const empty = { items: [], next: null, etag: null, notModified: false }
  const forge = {
    listPulls: () => {
      calls.listPulls++
      return Promise.resolve({ ...empty, items: remoteState.pulls })
    },
    listIssues: () => {
      calls.listIssues++
      return Promise.resolve({ ...empty, items: remoteState.issues })
    },
    listReleases: () =>
      Promise.resolve({ ...empty, items: remoteState.releases }),
    listComments: (
      _auth: unknown,
      _slug: string,
      number: number,
      on: 'issue' | 'pull' = 'issue',
    ) => {
      calls.listComments++
      calls.comments.push({ number, on })
      if (state.failComments)
        return Promise.reject(new Error('comments failed'))
      return Promise.resolve(remoteState.comments[`${on}:${number}`] ?? [])
    },
    pullPatch: () => Promise.resolve(null),
    createComment: () => Promise.resolve({ id: state.createdCommentId }),
    getIssue: () => Promise.resolve(state.issueForWrite),
    createIssue: () => Promise.resolve(state.issueForWrite),
    updateIssue: () => Promise.resolve(state.issueForWrite),
    createPull: () => Promise.resolve(state.pullForWrite),
  } as unknown as ForgeProvider
  const store = new MemoryProviderStore()
  const putItem = store.putItem.bind(store)
  store.putItem = (...a) => {
    calls.putItem++
    return putItem(...a)
  }
  const putComments = store.putComments.bind(store)
  store.putComments = (...a) => {
    calls.putComments++
    return putComments(...a)
  }
  const upsertActor = store.upsertActor.bind(store)
  store.upsertActor = (...a) => {
    calls.upsertActor++
    calls.upserted.push(a[0].externalId)
    return upsertActor(...a).then((id) => {
      actorIds.set(a[0].externalId, id)
      return id
    })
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
    authOf: () => Promise.resolve(auth),
    host: null,
  } as unknown as ProviderSync
  const materialize: Materialize = () => {
    calls.materialize++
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
  const reset = () => {
    calls.listPulls = 0
    calls.listIssues = 0
    calls.listComments = 0
    calls.comments = []
    calls.putItem = 0
    calls.putComments = 0
    calls.materialize = 0
    calls.upsertActor = 0
    calls.upserted = []
    calls.patches = []
    calls.due = []
  }
  const seed = async () => {
    const r = await current()
    await items.syncRepo(r, { full: true })
    const after = await current()
    await store.patchRemote(after.id, { importedAt: t })
    await store.setItemsDue('o/r', null)
    reset()
    return current()
  }
  return {
    store,
    items,
    remoteState,
    state,
    calls,
    actorIds,
    current,
    reset,
    seed,
    advance: (ms: number) => (t += ms),
    setAuth: (ok: boolean) => {
      auth = ok ? { kind: 'installation', installation: 1 } : null
    },
    now: () => t,
  }
}

test('a deleted comment on a pull refreshes only its comments and keeps the import', async () => {
  const s = await setup({
    pulls: [pull(1, alice)],
    issues: [issue(2, bob)],
    comments: {
      'pull:1': [
        comment('c1', alice, 1, 'one', 100),
        comment('c2', bob, 1, 'two', 200),
        comment('c3', alice, 1, 'three', 300),
      ],
      'issue:2': [comment('c4', bob, 2, 'issue comment', 100)],
    },
  })
  const r = await s.seed()
  const pullBefore = (await s.store.item('o/r', 'pull', '1'))!
  const issueBefore = (await s.store.item('o/r', 'issue', '2'))!
  const issueCommentsBefore = await s.store.commentsOf(issueBefore.id)
  s.remoteState.comments['pull:1'] = [
    comment('c1', alice, 1, 'one', 100),
    comment('c3', alice, 1, 'three', 300),
  ]
  await s.items.onEvent(r, {
    kind: 'comment',
    action: 'deleted',
    repo: r.externalId,
    slug: r.fullName,
    number: 1,
    actor: alice,
  })
  expect(s.calls.listComments).toBe(1)
  expect(s.calls.comments).toEqual([{ number: 1, on: 'pull' }])
  expect(s.calls.listPulls).toBe(0)
  expect(s.calls.listIssues).toBe(0)
  expect(s.calls.putItem).toBe(0)
  expect(s.calls.materialize).toBe(0)
  expect(s.calls.putComments).toBe(1)
  expect(s.calls.upsertActor).toBe(1)
  expect(s.calls.upserted).toEqual(['u1'])
  expect(s.calls.patches).toEqual([])
  expect(s.calls.due).toEqual([])
  const pullAfter = (await s.store.item('o/r', 'pull', '1'))!
  expect(pullBefore.comments).toBe(3)
  expect(pullAfter.comments).toBe(2)
  expect(
    (await s.store.commentsOf(pullAfter.id)).map((c) => [
      c.externalId,
      c.removed !== null,
    ]),
  ).toEqual([
    ['c1', false],
    ['c2', true],
    ['c3', false],
  ])
  expect(await s.store.item('o/r', 'issue', '2')).toEqual(issueBefore)
  expect(await s.store.commentsOf(issueBefore.id)).toEqual(issueCommentsBefore)
  expect((await s.current()).importedAt).toBe(r.importedAt)
  expect((await s.current()).importedAt).not.toBeNull()
})

test('a deleted comment on an issue refreshes only its comments and keeps the import', async () => {
  const s = await setup({
    pulls: [pull(1, alice)],
    issues: [issue(2, bob)],
    comments: {
      'pull:1': [comment('c1', alice, 1, 'one', 100)],
      'issue:2': [
        comment('c2', bob, 2, 'two', 100),
        comment('c3', alice, 2, 'three', 200),
        comment('c4', bob, 2, 'four', 300),
      ],
    },
  })
  const r = await s.seed()
  const pullBefore = (await s.store.item('o/r', 'pull', '1'))!
  const pullCommentsBefore = await s.store.commentsOf(pullBefore.id)
  const issueBefore = (await s.store.item('o/r', 'issue', '2'))!
  s.remoteState.comments['issue:2'] = [
    comment('c2', bob, 2, 'two', 100),
    comment('c4', bob, 2, 'four', 300),
  ]
  await s.items.onEvent(r, {
    kind: 'comment',
    action: 'deleted',
    repo: r.externalId,
    slug: r.fullName,
    number: 2,
    actor: alice,
  })
  expect(s.calls.listComments).toBe(1)
  expect(s.calls.comments).toEqual([{ number: 2, on: 'issue' }])
  expect(s.calls.listPulls).toBe(0)
  expect(s.calls.listIssues).toBe(0)
  expect(s.calls.putItem).toBe(0)
  expect(s.calls.materialize).toBe(0)
  expect(s.calls.putComments).toBe(1)
  expect(s.calls.upsertActor).toBe(1)
  expect(s.calls.upserted).toEqual(['u2'])
  expect(s.calls.patches).toEqual([])
  expect(s.calls.due).toEqual([])
  const issueAfter = (await s.store.item('o/r', 'issue', '2'))!
  expect(issueBefore.comments).toBe(3)
  expect(issueAfter.comments).toBe(2)
  expect(
    (await s.store.commentsOf(issueAfter.id)).map((c) => [
      c.externalId,
      c.removed !== null,
    ]),
  ).toEqual([
    ['c2', false],
    ['c3', true],
    ['c4', false],
  ])
  expect(await s.store.item('o/r', 'pull', '1')).toEqual(pullBefore)
  expect(await s.store.commentsOf(pullBefore.id)).toEqual(pullCommentsBefore)
  expect((await s.current()).importedAt).toBe(r.importedAt)
  expect((await s.current()).importedAt).not.toBeNull()
})

test('a deleted comment whose refresh fails falls back to a full reset', async () => {
  for (const mode of ['throw', 'missing', 'auth', 'number'] as const) {
    const s = await setup({
      pulls: [pull(1, alice)],
      comments: {
        'pull:1': [
          comment('c1', alice, 1, 'one', 100),
          comment('c2', bob, 1, 'two', 200),
        ],
      },
    })
    const r = await s.seed()
    s.advance(1000)
    if (mode === 'throw') s.state.failComments = true
    if (mode === 'auth') s.setAuth(false)
    const number = mode === 'missing' ? 99 : mode === 'number' ? null : 1
    await s.items.onEvent(r, {
      kind: 'comment',
      action: 'deleted',
      repo: r.externalId,
      slug: r.fullName,
      number,
      actor: alice,
    })
    expect(s.calls.patches).toContainEqual({ importedAt: null })
    expect((await s.current()).importedAt).toBeNull()
    expect(s.calls.due).toEqual([['o/r', s.now()]])
    expect(s.calls.putComments).toBe(0)
    expect((await s.store.item('o/r', 'pull', '1'))?.comments).toBe(2)
  }
})

test('a deleted checks event never triggers a full item import', async () => {
  const s = await setup({ pulls: [pull(1, alice)] })
  const r = await s.seed()
  s.advance(1000)
  await s.items.onEvent(r, {
    kind: 'checks',
    action: 'deleted',
    repo: r.externalId,
    slug: r.fullName,
    number: null,
    actor: null,
  })
  expect(s.calls.patches).toEqual([])
  expect(s.calls.due).toEqual([['o/r', s.now() + 120_000]])
  expect((await s.current()).importedAt).not.toBeNull()
  expect(s.calls.listPulls).toBe(0)
  expect(s.calls.listIssues).toBe(0)
  expect(s.calls.putItem).toBe(0)
})

test('a repo pass upserts each author once across pulls, issues, releases and comments', async () => {
  const s = await setup({
    pulls: [pull(1, alice), pull(2, bob)],
    issues: [issue(3, carol)],
    releases: [release('r1', alice)],
    comments: {
      'pull:1': [
        comment('c1', alice, 1, 'a1', 100),
        comment('c2', bob, 1, 'b1', 200),
        comment('c3', alice, 1, 'a2', 300),
        comment('c4', carol, 1, 'c1', 400),
      ],
      'pull:2': [
        comment('c5', bob, 2, 'b2', 100),
        comment('c6', bob, 2, 'b3', 200),
        comment('c7', alice, 2, 'a3', 300),
      ],
      'issue:3': [
        comment('c8', carol, 3, 'c2', 100),
        comment('c9', alice, 3, 'a4', 200),
        comment('c10', bob, 3, 'b4', 300),
      ],
    },
  })
  const r = await s.current()
  await s.items.syncRepo(r, { full: true })
  expect(s.calls.upsertActor).toBe(3)
  expect([...s.calls.upserted].sort()).toEqual(['u1', 'u2', 'u3'])
  const id = (u: ExternalActor) => s.actorIds.get(u.id)!
  const p1 = (await s.store.item('o/r', 'pull', '1'))!
  const p2 = (await s.store.item('o/r', 'pull', '2'))!
  const i3 = (await s.store.item('o/r', 'issue', '3'))!
  const rel = (await s.store.item('o/r', 'release', 'r1'))!
  expect(p1.author?.id).toBe(id(alice))
  expect(p2.author?.id).toBe(id(bob))
  expect(i3.author?.id).toBe(id(carol))
  expect(rel.author?.id).toBe(id(alice))
  const rows = async (itemId: string) =>
    (await s.store.commentsOf(itemId)).map((c) => [
      c.externalId,
      c.body,
      c.created,
      c.updated,
      c.author?.id ?? null,
      c.removed,
    ])
  expect(await rows(p1.id)).toEqual([
    ['c1', 'a1', 100, 100, id(alice), null],
    ['c2', 'b1', 200, 200, id(bob), null],
    ['c3', 'a2', 300, 300, id(alice), null],
    ['c4', 'c1', 400, 400, id(carol), null],
  ])
  expect(await rows(p2.id)).toEqual([
    ['c5', 'b2', 100, 100, id(bob), null],
    ['c6', 'b3', 200, 200, id(bob), null],
    ['c7', 'a3', 300, 300, id(alice), null],
  ])
  expect(await rows(i3.id)).toEqual([
    ['c8', 'c2', 100, 100, id(carol), null],
    ['c9', 'a4', 200, 200, id(alice), null],
    ['c10', 'b4', 300, 300, id(bob), null],
  ])
  expect((await s.store.commentsOf(p1.id))[0]?.author).toMatchObject({
    id: id(alice),
    provider: 'gitlab',
    instance: 'gitlab.com',
    externalId: 'u1',
    login: 'alice',
    name: 'Alice',
    avatar: null,
    deleted: false,
  })
})

test('posting a comment on a thread upserts each author once', async () => {
  const authors = [alice, bob, carol, dave, erin, frank]
  const thread = Array.from({ length: 10 }, (_, i) =>
    comment(
      `t${i + 1}`,
      authors[i % authors.length],
      5,
      `body ${i + 1}`,
      100 + i,
    ),
  )
  const s = await setup({ comments: { 'issue:5': thread } })
  s.state.issueForWrite = issue(5, alice)
  const made = await s.items.commentIssue('o/r', 5, 'new comment', 'dana')
  expect(made).toBe('c-new')
  expect(s.calls.upsertActor).toBe(6)
  expect([...s.calls.upserted].sort()).toEqual([
    'u1',
    'u2',
    'u3',
    'u4',
    'u5',
    'u6',
  ])
  expect(s.calls.listIssues).toBe(0)
  expect(s.calls.putItem).toBe(1)
  expect(s.calls.putComments).toBe(1)
  const i = (await s.store.item('o/r', 'issue', '5'))!
  expect(i.author?.id).toBe(s.actorIds.get('u1'))
  const rows = await s.store.commentsOf(i.id)
  expect(rows.map((c) => [c.externalId, c.body, c.author?.id])).toEqual(
    thread.map((c) => [c.id, c.body, s.actorIds.get(c.author!.id)!]),
  )
})

test('creating and updating an issue or a pull upserts each author once', async () => {
  const thread = [
    comment('c1', alice, 5, 'one', 100),
    comment('c2', bob, 5, 'two', 200),
    comment('c3', alice, 5, 'three', 300),
  ]
  const created = await setup({ comments: { 'issue:5': thread } })
  created.state.issueForWrite = issue(5, alice)
  const made = await created.items.createIssue(
    'o/r',
    { title: 'T', body: 'B', labels: [] },
    'dana',
  )
  expect(made).toBe(5)
  expect(created.calls.upsertActor).toBe(2)
  expect([...created.calls.upserted].sort()).toEqual(['u1', 'u2'])

  const updated = await setup({ comments: { 'issue:7': thread } })
  updated.state.issueForWrite = issue(7, alice)
  expect(
    await updated.items.updateIssue('o/r', 7, { title: 'T2' }, 'dana'),
  ).toBe(true)
  expect(updated.calls.upsertActor).toBe(2)
  expect([...updated.calls.upserted].sort()).toEqual(['u1', 'u2'])

  const pulled = await setup({
    comments: {
      'pull:7': [
        comment('c4', alice, 7, 'one', 100),
        comment('c5', bob, 7, 'two', 200),
        comment('c6', alice, 7, 'three', 300),
      ],
    },
  })
  pulled.state.pullForWrite = pull(7, alice)
  expect(
    await pulled.items.createPull(
      'o/r',
      { head: 'feature', base: 'main', title: 'T', body: 'B', draft: false },
      'dana',
    ),
  ).toBe(7)
  expect(pulled.calls.upsertActor).toBe(2)
  expect([...pulled.calls.upserted].sort()).toEqual(['u1', 'u2'])
  expect(pulled.calls.comments).toEqual([{ number: 7, on: 'pull' }])
})
