import { describe, expect, test } from 'bun:test'
import { asPerson, gitWith, harness } from './testing'

const R = '/repos/dana/gitfs'

async function headOf(
  h: ReturnType<typeof harness>,
  repo: string,
  ref = 'main',
) {
  return (await h.call('GET', `/repos/${repo}/git/commits?ref=${ref}&limit=1`))
    .json.data[0].sha as string
}

async function commit(
  h: ReturnType<typeof harness>,
  repo: string,
  path: string,
  as: string = 'dana',
) {
  const base = await headOf(h, repo)
  const r = await asPerson(h, as, 'POST', `/repos/${repo}/files`, {
    path,
    content: `${path}\n`,
    message: `Add ${path}`,
    branch: 'main',
    base_sha: base,
  })
  expect(r.status).toBe(201)
  return r.json.sha as string
}

describe('forks', () => {
  test('a fork copies the history; asking again changes nothing', async () => {
    const h = harness({ git: gitWith({}) })
    const made = await asPerson(h, 'ines', 'POST', `${R}/forks`, {})
    expect(made.status).toBe(201)
    expect(made.json).toMatchObject({
      full_name: 'ines/gitfs',
      fork: true,
      parent: 'dana/gitfs',
      visibility: 'public',
      default_branch: 'main',
    })
    expect(await headOf(h, 'ines/gitfs')).toBe(await headOf(h, 'dana/gitfs'))
    expect((await h.call('GET', R)).json.forks).toBeGreaterThan(0)
    const forks = await h.call('GET', `${R}/forks`)
    expect(
      forks.json.data.map((r: { full_name: string }) => r.full_name),
    ).toContain('ines/gitfs')
    const again = await asPerson(h, 'ines', 'POST', `${R}/forks`, {})
    expect(again.status).toBe(200)
    expect(again.json.id).toBe(made.json.id)
  })

  test('a name already taken by another repository is refused', async () => {
    const h = harness({ git: gitWith({}) })
    expect(
      (await asPerson(h, 'ines', 'POST', '/repos', { name: 'gitfs' })).status,
    ).toBe(201)
    const r = await asPerson(h, 'ines', 'POST', `${R}/forks`, {})
    expect(r.status).toBe(409)
    expect(r.json.code).toBe('invalid_state')
    const named = await asPerson(h, 'ines', 'POST', `${R}/forks`, {
      name: 'gitfs-fork',
    })
    expect(named.status).toBe(201)
  })

  test('sync moves the branch forward, and refuses when the fork has its own commits', async () => {
    const h = harness({ git: gitWith({}) })
    await asPerson(h, 'ines', 'POST', `${R}/forks`, {})
    const up = await commit(h, 'dana/gitfs', 'docs/one.md')
    const synced = await asPerson(
      h,
      'ines',
      'POST',
      '/repos/ines/gitfs/fork/sync',
      {},
    )
    expect(synced.status).toBe(200)
    expect(synced.json).toMatchObject({
      object: 'fork_sync',
      branch: 'main',
      parent: 'dana/gitfs',
      after: up,
      outcome: 'updated',
    })
    expect(await headOf(h, 'ines/gitfs')).toBe(up)
    expect(
      (await asPerson(h, 'ines', 'POST', '/repos/ines/gitfs/fork/sync', {}))
        .json.outcome,
    ).toBe('unchanged')

    await commit(h, 'ines/gitfs', 'docs/mine.md', 'ines')
    await commit(h, 'dana/gitfs', 'docs/two.md')
    const diverged = await asPerson(
      h,
      'ines',
      'POST',
      '/repos/ines/gitfs/fork/sync',
      {},
    )
    expect(diverged.status).toBe(409)
    expect(diverged.json.detail).toContain('has commits')
    expect((await h.call('POST', `${R}/fork/sync`, { body: {} })).status).toBe(
      409,
    )
  })

  test('the fork is its owner’s: detaching and deleting the parent leave it standing', async () => {
    const h = harness({ git: gitWith({}) })
    await asPerson(h, 'ines', 'POST', `${R}/forks`, {})
    const theirs = await h.call(
      'DELETE',
      '/repos/ines/gitfs?confirm=ines/gitfs',
    )
    expect([403, 404]).toContain(theirs.status)

    const before = (await h.call('GET', R)).json.forks as number
    const detached = await asPerson(
      h,
      'ines',
      'POST',
      '/repos/ines/gitfs/fork/detach',
    )
    expect(detached.status).toBe(200)
    expect(detached.json).toMatchObject({ fork: false, parent: null })
    expect((await h.call('GET', R)).json.forks).toBe(before - 1)

    await asPerson(h, 'hollis', 'POST', `${R}/forks`, {})
    expect((await h.call('DELETE', `${R}?confirm=dana/gitfs`)).status).toBe(204)
    const left = await asPerson(h, 'hollis', 'GET', '/repos/hollis/gitfs')
    expect(left.status).toBe(200)
    expect(left.json).toMatchObject({ fork: false, parent: null })
  })

  test('a private repository forks only as private', async () => {
    const h = harness({ git: gitWith({}) })
    const made = await h.call('POST', '/repos', {
      body: { name: 'secret', visibility: 'private' },
    })
    expect(made.status).toBe(201)
    const pub = await h.call('POST', '/repos/dana/secret/forks', {
      body: { owner: 'northwind', name: 'secret', visibility: 'public' },
    })
    expect(pub.status).toBe(400)
    expect(pub.json.errors[0].pointer).toBe('/body/visibility')
    const inherited = await h.call('POST', '/repos/dana/secret/forks', {
      body: { owner: 'northwind', name: 'secret2' },
    })
    expect([201, 402]).toContain(inherited.status)
    if (inherited.status === 201)
      expect(inherited.json.visibility).toBe('private')
  })
})
