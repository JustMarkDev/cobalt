import { expect, test } from 'bun:test'
import { RemoteItems } from './items'
import { MemoryProviderStore } from './store'
import type { Materialize } from './items'
import type { RemoteRec } from './store'
import type { ProviderSync } from './sync'
import type { ForgeProvider, RemoteRelease } from './types'

const DAY = 24 * 60 * 60_000

const release = (id: string, downloads = 0): RemoteRelease => ({
  id,
  tag: `v${id}`,
  name: `Release ${id}`,
  body: 'Notes.',
  draft: false,
  prerelease: false,
  author: null,
  created: 1,
  published: 1,
  url: `https://github.com/o/r/releases/${id}`,
  assets: [
    {
      name: 'app.dmg',
      size: 1,
      downloads,
      url: 'https://github.com/app.dmg',
      sha256: null,
    },
  ],
})

async function setup() {
  let t = 1_800_000_000_000
  const remote = {
    releases: [release('1'), release('2'), release('3')],
    etag: 'a',
    next: null as string | null,
    asked: [] as Array<string | null>,
  }
  const empty = { items: [], next: null, etag: null, notModified: false }
  const forge = {
    listPulls: () => Promise.resolve(empty),
    listIssues: () => Promise.resolve(empty),
    listReleases: (
      _auth: unknown,
      _slug: string,
      o: { cursor: string | null; etag: string | null },
    ) => {
      if (o.cursor) return Promise.resolve(empty)
      remote.asked.push(o.etag)
      return Promise.resolve(
        o.etag === remote.etag
          ? { ...empty, etag: remote.etag, notModified: true }
          : { ...empty, items: remote.releases, ...pick(remote) },
      )
    },
  } as unknown as ForgeProvider
  const store = new MemoryProviderStore()
  const log = { put: 0, listed: 0, imported: [] as Array<string> }
  const putItem = store.putItem.bind(store)
  store.putItem = (...a) => {
    log.put++
    return putItem(...a)
  }
  const itemsOf = store.itemsOf.bind(store)
  store.itemsOf = (...a) => {
    log.listed++
    return itemsOf(...a)
  }
  const sync = {
    store,
    now: () => t,
    forge: () => forge,
    authOf: () => Promise.resolve({ kind: 'installation', installation: 1 }),
    host: null,
  } as unknown as ProviderSync
  const materialize: Materialize = (_full, item) => {
    if (item.kind === 'release') log.imported.push(item.externalId)
    return Promise.resolve('updated')
  }
  const fresh = () =>
    new RemoteItems(sync, () => Promise.resolve(true), materialize)
  let items = fresh()
  const made = await store.claimRemote({
    provider: 'github',
    instance: 'github.com',
    externalId: '1',
    fullName: 'o/r',
    repo: 'o/r',
    connectionId: null,
    by: 'dana',
    state: 'linked',
    problem: null,
    installation: 1,
    webhookId: null,
    credentialId: null,
    lfs: false,
    meta: { defaultBranch: 'main' },
    lastPull: t,
    lastSync: null,
    at: t,
  } as unknown as Parameters<typeof store.claimRemote>[0])
  const run = async () => {
    log.put = 0
    log.listed = 0
    log.imported = []
    const link: RemoteRec | null = await store.remoteOfRepo(made.repo)
    await items.syncRepo(link!)
    return log
  }
  await run()
  return {
    remote,
    run,
    store,
    restart: () => (items = fresh()),
    advance: (ms: number) => (t += ms),
  }
}

const pick = (r: { etag: string; next: string | null }) => ({
  etag: r.etag,
  next: r.next,
})

test('unchanged releases are asked for with their etag and cost no writes', async () => {
  const s = await setup()
  const log = await s.run()
  expect(s.remote.asked).toEqual([null, 'a'])
  expect(log).toEqual({ put: 0, listed: 0, imported: [] })
})

test('one edited release writes only that release', async () => {
  const s = await setup()
  s.remote.etag = 'b'
  s.remote.releases[1] = { ...release('2'), body: 'Edited.' }
  expect(await s.run()).toEqual({ put: 1, listed: 0, imported: ['2'] })
})

test('a release that is gone is marked removed', async () => {
  const s = await setup()
  s.remote.etag = 'b'
  s.remote.releases = s.remote.releases.slice(0, 2)
  const log = await s.run()
  expect(log).toEqual({ put: 0, listed: 1, imported: [] })
  expect((await s.store.item('o/r', 'release', '3'))?.removed).toBeTruthy()
})

test('download counts are refreshed at most once a day, also after a restart', async () => {
  const s = await setup()
  s.remote.etag = 'b'
  s.remote.releases[0] = release('1', 5)
  expect((await s.run()).imported).toEqual([])
  s.advance(DAY)
  s.remote.etag = 'c'
  expect((await s.run()).imported).toEqual(['1'])
  s.remote.etag = 'd'
  s.remote.releases[0] = release('1', 9)
  s.restart()
  expect((await s.run()).imported).toEqual([])
  s.advance(DAY)
  s.remote.etag = 'e'
  const log = await s.run()
  expect(log.put).toBe(0)
  expect(log.imported).toContain('1')
})

test('a list over several pages is read in full, since its etag covers one page', async () => {
  const s = await setup()
  s.remote.etag = 'b'
  s.remote.next = 'page-2'
  await s.run()
  const log = await s.run()
  expect(s.remote.asked.at(-1)).toBeNull()
  expect(log).toEqual({ put: 0, listed: 0, imported: [] })
})
