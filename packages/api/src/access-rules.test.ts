import { describe, expect, test } from 'bun:test'
import { sampleTokens } from './sample'
import { asPerson, gitWith, harness } from './testing'

const R = '/repos/dana/gitfs'

async function branchWith(
  h: ReturnType<typeof harness>,
  branch: string,
  path: string,
) {
  const base = (await h.call('GET', `${R}/git/commits?ref=main&limit=1`)).json
    .data[0].sha as string
  const r = await h.call('POST', `${R}/files`, {
    body: {
      path,
      content: 'fn main() {}\n',
      message: `Add ${path}`,
      branch,
      from: 'main',
      base_sha: base,
    },
  })
  expect(r.status).toBe(201)
}

async function rule(
  h: ReturnType<typeof harness>,
  id: string,
  body: Record<string, unknown>,
) {
  const r = await h.call('PUT', `${R}/access-rules/${id}`, { body })
  expect(r.status).toBe(201)
  return r.json
}

describe('who writes and reads the rules', () => {
  test('only an owner or admin writes them; a rule cannot hide the default branch', async () => {
    const h = harness()
    const ines = await asPerson(h, 'ines', 'PUT', `${R}/access-rules/x`, {
      kind: 'branch',
      patterns: ['secret/*'],
      readers: ['ines'],
    })
    expect(ines.status).toBe(403)
    const main = await h.call('PUT', `${R}/access-rules/all`, {
      body: { kind: 'branch', patterns: ['*'], readers: ['hollis'] },
    })
    expect(main.status).toBe(400)
    expect(main.json.errors[0].pointer).toBe('/body/patterns/0')
    const nobody = await h.call('PUT', `${R}/access-rules/x`, {
      body: { kind: 'branch', patterns: ['secret/*'], readers: ['no-such'] },
    })
    expect(nobody.status).toBe(400)
  })

  test('an admin sees every rule; a reader the ones naming them; others none', async () => {
    const h = harness()
    await rule(h, 'deal', {
      kind: 'branch',
      patterns: ['deal/*'],
      readers: ['hollis'],
    })
    expect((await h.call('GET', `${R}/access-rules`)).json.data).toHaveLength(1)
    expect(
      (await asPerson(h, 'hollis', 'GET', `${R}/access-rules`)).json.data[0].id,
    ).toBe('deal')
    expect(
      (await asPerson(h, 'ines', 'GET', `${R}/access-rules`)).json.data,
    ).toEqual([])
    expect((await h.call('DELETE', `${R}/access-rules/deal`)).status).toBe(204)
    expect((await h.call('GET', `${R}/access-rules`)).json.data).toEqual([])
  })
})

describe('a private branch', () => {
  test('its changes are seen by its readers and administrators only', async () => {
    const h = harness()
    await rule(h, 'deal', {
      kind: 'branch',
      patterns: ['deal/*'],
      readers: ['hollis'],
    })
    const c = (
      await h.call('POST', `${R}/changes`, {
        body: { branch: 'deal/acme', title: 'Acquire Acme' },
      })
    ).json
    const path = `${R}/changes/${c.number}`
    expect((await h.call('GET', path)).status).toBe(200)
    expect((await asPerson(h, 'hollis', 'GET', path)).status).toBe(200)
    expect((await asPerson(h, 'ines', 'GET', path)).status).toBe(404)
    expect((await h.call('GET', path, { token: null })).status).toBe(404)
    const listed = (
      await asPerson(h, 'ines', 'GET', `${R}/changes?state=all&limit=100`)
    ).json.data
    expect(listed.some((x: any) => x.number === c.number)).toBe(false)
    const events = (
      await asPerson(h, 'ines', 'GET', '/events?repo=dana/gitfs&limit=200')
    ).json.data
    expect(JSON.stringify(events)).not.toContain('Acquire Acme')
    const found = (await asPerson(h, 'ines', 'GET', '/search?q=Acquire')).json
      .data
    expect(found.some((x: any) => x.number === c.number)).toBe(false)
    expect(
      (await asPerson(h, 'hollis', 'GET', '/search?q=Acquire')).json.data.some(
        (x: any) => x.number === c.number,
      ),
    ).toBe(true)
    const sync = (
      await asPerson(h, 'ines', 'GET', '/sync?repo=dana/gitfs&limit=200')
    ).json
    expect(JSON.stringify(sync)).not.toContain('Acquire Acme')
    const opened = await asPerson(h, 'ines', 'POST', `${R}/changes`, {
      branch: 'deal/beta',
    })
    expect(opened.status).toBe(403)
  })

  test('nobody is told about it who cannot see it', async () => {
    const h = harness()
    await rule(h, 'deal', {
      kind: 'branch',
      patterns: ['deal/*'],
      readers: ['hollis'],
    })
    const c = (
      await h.call('POST', `${R}/changes`, { body: { branch: 'deal/acme' } })
    ).json
    await h.call('POST', `${R}/changes/${c.number}/comments`, {
      body: { body: '@ines @hollis have a look' },
    })
    const told = async (who: string) =>
      (await asPerson(h, who, 'GET', '/notifications?kind=mention')).json.data
    expect((await told('hollis')).length).toBeGreaterThan(0)
    expect(await told('ines')).toEqual([])
  })
})

describe('a private path', () => {
  test('its files and every change touching them are hidden from everyone else', async () => {
    const h = harness()
    await rule(h, 'tests', {
      kind: 'path',
      patterns: ['tests/**'],
      readers: ['ines'],
    })
    expect((await h.call('GET', `${R}/changes/216`)).status).toBe(200)
    expect((await asPerson(h, 'ines', 'GET', `${R}/changes/216`)).status).toBe(
      200,
    )
    expect(
      (await asPerson(h, 'hollis', 'GET', `${R}/changes/216`)).status,
    ).toBe(404)
    expect(
      (
        await h.call('GET', `${R}/changes/216`, {
          token: sampleTokens.hollis,
        })
      ).status,
    ).toBe(404)
  })

  test("the repository's files answer as if the path were not there", async () => {
    const h = harness()
    const tree = (await h.call('GET', `${R}/git/tree?recursive=true`)).json
    const file = tree.entries.find((e: any) => e.type === 'blob').path as string
    await rule(h, 'one', { kind: 'path', patterns: [file], readers: ['ines'] })
    const blob = `${R}/git/blob?path=${encodeURIComponent(file)}`
    expect((await h.call('GET', blob)).status).toBe(200)
    expect((await asPerson(h, 'ines', 'GET', blob)).status).toBe(200)
    expect((await asPerson(h, 'hollis', 'GET', blob)).status).toBe(404)
    expect((await h.call('GET', blob, { token: null })).status).toBe(404)
    const raw = `${R}/git/raw?path=${encodeURIComponent(file)}`
    expect((await h.call('GET', raw, { token: null })).status).toBe(404)
    const theirs = (
      await asPerson(h, 'hollis', 'GET', `${R}/git/tree?recursive=true`)
    ).json
    expect(theirs.entries.some((e: any) => e.path === file)).toBe(false)
    expect(theirs.entries.length).toBe(tree.entries.length - 1)
  })

  test('someone who does not read it cannot change it', async () => {
    const h = harness({ git: gitWith({}) })
    await branchWith(h, 'touch-src', 'src/touch.rs')
    await rule(h, 'src', {
      kind: 'path',
      patterns: ['src/**'],
      readers: ['dana'],
    })
    const r = await asPerson(h, 'ines', 'POST', `${R}/changes`, {
      branch: 'touch-src',
    })
    expect(r.status).toBe(403)
    expect(r.json.detail).toContain('private')
  })

  test('presence and seen hide the change from signed-in non-readers', async () => {
    const h = harness()
    await rule(h, 'tests', {
      kind: 'path',
      patterns: ['tests/**'],
      readers: ['ines'],
    })
    const presence = `${R}/changes/216/presence`
    const seen = `${R}/changes/216/seen`
    expect((await asPerson(h, 'hollis', 'GET', presence)).status).toBe(404)
    expect(
      (
        await asPerson(h, 'hollis', 'PUT', presence, {
          session: 'tab-hollis-1',
        })
      ).status,
    ).toBe(404)
    expect((await asPerson(h, 'hollis', 'GET', seen)).status).toBe(404)
    expect(
      (
        await asPerson(h, 'hollis', 'PUT', seen, {
          paths: ['tests/refs_test.rs'],
        })
      ).status,
    ).toBe(404)
    expect((await asPerson(h, 'ines', 'GET', presence)).status).toBe(200)
    expect(
      (
        await asPerson(h, 'ines', 'PUT', presence, {
          session: 'tab-ines-1',
        })
      ).status,
    ).toBe(200)
    expect((await asPerson(h, 'ines', 'GET', seen)).status).toBe(200)
    expect(
      (
        await asPerson(h, 'ines', 'PUT', seen, {
          paths: ['tests/refs_test.rs'],
        })
      ).status,
    ).toBe(200)
    expect((await h.call('GET', presence)).status).toBe(200)
    expect(
      (
        await h.call('PUT', presence, {
          body: { session: 'tab-dana-1' },
        })
      ).status,
    ).toBe(200)
    expect((await h.call('GET', seen)).status).toBe(200)
    expect(
      (
        await h.call('PUT', seen, {
          body: { paths: ['tests/refs_test.rs'] },
        })
      ).status,
    ).toBe(200)
  })
})

describe('branches private until published', () => {
  const unpublished = (published: Array<string> = []) => ({
    kind: 'branch',
    patterns: ['**'],
    except: ['main', 'fork/**', ...published],
    readers: ['role:write'],
  })

  test('the team reads every branch, everyone else the published ones', async () => {
    const h = harness({ git: gitWith({}) })
    await branchWith(h, 'idea', 'src/idea.rs')
    await rule(h, 'unpublished', unpublished())
    const refs = async (token?: string | null) =>
      (await h.call('GET', `${R}/git/refs?kind=branch`, { token })).json.data
        .map((r: any) => r.name)
        .sort()
    expect(await refs()).toContain('idea')
    expect(await refs(null)).toEqual(['main'])
    const put = await h.call('PUT', `${R}/access-rules/unpublished`, {
      body: unpublished(['idea']),
    })
    expect(put.json.except).toEqual(['main', 'fork/**', 'idea'])
    expect(await refs(null)).toEqual(['idea', 'main'])
  })

  test('a commit on a private branch cannot be read by its id', async () => {
    const h = harness({ git: gitWith({}) })
    await branchWith(h, 'idea', 'src/idea.rs')
    const tip = (await h.call('GET', `${R}/git/commits?ref=idea&limit=1`)).json
      .data[0].sha as string
    const main = (await h.call('GET', `${R}/git/commits?ref=main&limit=1`)).json
      .data[0].sha as string
    await rule(h, 'unpublished', unpublished())
    const paths = (sha: string) => [
      `${R}/git/commits/${sha}`,
      `${R}/git/commits/${sha.slice(0, 7)}/diff`,
      `${R}/git/tree?ref=${sha}`,
      `${R}/git/commits?ref=${sha}`,
      `${R}/git/compare?base=main&head=${sha}`,
      `${R}/workflows?ref=${sha}`,
    ]
    for (const path of [
      ...paths(tip),
      `${R}/git/blob?ref=${tip}&path=src/idea.rs`,
      `${R}/git/tree?ref=refs/heads/idea`,
      `${R}/git/tree?ref=cobalt/queue/216`,
    ])
      expect([
        path,
        (await h.call('GET', path, { token: null })).status,
      ]).toEqual([path, 404])
    for (const path of paths(tip))
      expect((await h.call('GET', path)).status).toBe(200)
    for (const path of paths(main))
      expect([
        path,
        (await h.call('GET', path, { token: null })).status,
      ]).toEqual([path, 200])
  })

  test('its pipeline runs and their logs stay with the team', async () => {
    const h = harness({ git: gitWith({}) })
    const runs = async (token?: string | null) =>
      (await h.call('GET', `${R}/pipelines?limit=100`, { token })).json
        .data as Array<{ number: number; branch: string }>
    const all = await runs()
    const other = all.find((r) => r.branch !== 'main')!
    expect(other).toBeDefined()
    await rule(h, 'unpublished', unpublished())
    expect(await runs()).toHaveLength(all.length)
    expect((await runs(null)).every((r) => r.branch === 'main')).toBe(true)
    for (const path of ['', '/jobs/1/steps/1/log'])
      expect(
        (
          await h.call('GET', `${R}/pipelines/${other.number}${path}`, {
            token: null,
          })
        ).status,
      ).toBe(404)
  })

  test('a fork carries only published branches, and none with private paths', async () => {
    const h = harness()
    await branchWith(h, 'idea', 'src/idea.rs')
    await rule(h, 'unpublished', unpublished())
    const fork = await asPerson(h, 'hollis', 'POST', `${R}/forks`, {
      name: 'gitfs-copy',
    })
    expect(fork.status).toBe(201)
    const refs = await asPerson(
      h,
      'hollis',
      'GET',
      '/repos/hollis/gitfs-copy/git/refs?kind=branch',
    )
    expect(refs.json.data.map((r: any) => r.name)).not.toContain('idea')
    await rule(h, 'keys', {
      kind: 'path',
      patterns: ['*.key'],
      readers: ['dana'],
    })
    const second = await asPerson(h, 'ines', 'POST', `${R}/forks`, {
      name: 'gitfs-two',
    })
    expect(second.status).toBe(403)
  })
})
