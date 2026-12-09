import { describe, expect, test } from 'bun:test'
import { asPerson, gitWith, harness } from './testing'
import type { DomainPort } from './domain'

const R = '/repos/dana/gitfs'
type H = ReturnType<typeof harness>

/** A change on its own branch, touching its own file. */
async function open(h: H, branch: string) {
  const d = (h.api as unknown as { port: DomainPort }).port
  await d.svc.git.commitFiles!('dana/gitfs', {
    branch,
    base: 'main',
    files: [{ path: `notes/${branch}.md`, content: `${branch}\n` }],
    message: branch,
    author: { name: 'dana', email: 'dana@example.test' },
  })
  const c = await h.call('POST', `${R}/changes`, { body: { branch } })
  expect(c.status).toBe(201)
  return {
    n: c.json.number as number,
    tree: c.json.head.tree as string,
  }
}
const approve = (h: H, n: number) =>
  h.call('POST', `${R}/changes/${n}/reviews`, {
    token: h.tokens.hollis,
    body: { state: 'approved' },
  })
const check = (h: H, c: { n: number; tree: string }, state: 'pass' | 'fail') =>
  h.call('POST', `${R}/changes/${c.n}/checks`, {
    body: { key: 'ci/test', state, tree: c.tree },
  })
const stateOf = async (h: H, n: number) =>
  (await h.call('GET', `${R}/changes/${n}`)).json as {
    state: string
    auto_merge: { mode: string; by: string } | null
    left_queue: { reason: string } | null
  }

describe('auto-merge', () => {
  test('a change lands by itself once everything holds, and not before', async () => {
    const h = harness({ git: gitWith({}) })
    const c = await open(h, 'tide-tables')
    const set = await h.call('PUT', `${R}/changes/${c.n}/auto-merge`)
    expect(set.status).toBe(200)
    expect(set.json.auto_merge).toMatchObject({ mode: 'auto', by: 'dana' })
    expect(set.json.state).toBe('open')

    await approve(h, c.n)
    expect((await stateOf(h, c.n)).state).toBe('open')
    await check(h, c, 'pass')
    expect(await stateOf(h, c.n)).toMatchObject({
      state: 'landed',
      auto_merge: null,
    })
  })

  test('it can be taken back, and is refused for a draft or without access', async () => {
    const h = harness({ git: gitWith({}) })
    const c = await open(h, 'neap-tables')
    await h.call('PUT', `${R}/changes/${c.n}/auto-merge`)
    const off = await h.call('DELETE', `${R}/changes/${c.n}/auto-merge`)
    expect(off.json.auto_merge).toBeNull()
    await approve(h, c.n)
    await check(h, c, 'pass')
    expect((await stateOf(h, c.n)).state).toBe('open')

    const d = await h.call('POST', `${R}/changes`, {
      body: { branch: 'draft-work', draft: true },
    })
    const refused = await h.call(
      'PUT',
      `${R}/changes/${d.json.number}/auto-merge`,
    )
    expect(refused.status).toBe(409)
    expect(refused.json.detail).toContain('mark it ready first')
    const stranger = await asPerson(
      h,
      'stranger',
      'PUT',
      `${R}/changes/${c.n}/auto-merge`,
    )
    expect([403, 404]).toContain(stranger.status)
  })
})

describe('merge queue', () => {
  test('changes land in the order they were queued', async () => {
    const h = harness({ git: gitWith({}) })
    const a = await open(h, 'first')
    const b = await open(h, 'second')
    for (const c of [a, b]) {
      expect((await h.call('PUT', `${R}/changes/${c.n}/queue`)).status).toBe(
        200,
      )
      await approve(h, c.n)
    }
    const q = (await h.call('GET', `${R}/queue?base=main`)).json
    expect(q.data.map((e: { change: number }) => e.change)).toEqual([a.n, b.n])
    expect(q.data[0]).toMatchObject({ position: 1, queued_by: 'dana' })

    // The second is ready first, but waits its turn.
    await check(h, b, 'pass')
    expect((await stateOf(h, b.n)).state).toBe('open')
    // The first lands, and the second goes after it.
    await check(h, a, 'pass')
    expect((await stateOf(h, a.n)).state).toBe('landed')
    expect((await stateOf(h, b.n)).state).toBe('landed')
    expect((await h.call('GET', `${R}/queue?base=main`)).json.data).toEqual([])
  })

  test('one that fails is taken out with the reason, and the next goes', async () => {
    const h = harness({ git: gitWith({}) })
    const a = await open(h, 'broken')
    const b = await open(h, 'fine')
    for (const c of [a, b]) {
      await h.call('PUT', `${R}/changes/${c.n}/queue`)
      await approve(h, c.n)
    }
    await check(h, b, 'pass')
    await check(h, a, 'fail')
    const out = await stateOf(h, a.n)
    expect(out.state).toBe('open')
    expect(out.auto_merge).toBeNull()
    expect(out.left_queue?.reason).toContain('ci/test')
    expect((await stateOf(h, b.n)).state).toBe('landed')

    // Queued again while it still fails: out again at once, saying why.
    const still = await h.call('PUT', `${R}/changes/${a.n}/queue`)
    expect(still.json.auto_merge).toBeNull()
    expect(still.json.left_queue.reason).toContain('ci/test')
    // Fixed, then queued again: it lands.
    await check(h, a, 'pass')
    const again = await h.call('PUT', `${R}/changes/${a.n}/queue`)
    expect(again.json).toMatchObject({ state: 'landed', left_queue: null })
  })
})
