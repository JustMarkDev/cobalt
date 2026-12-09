import { describe, expect, test } from 'bun:test'
import { asPerson, harness } from './testing'
import { earned } from './achievements'
import type { Fact } from './achievements'

const R = '/repos/dana/gitfs'
type H = ReturnType<typeof harness>

/** Open a change on a new branch and land it on green checks. */
async function land(
  h: H,
  branch: string,
  headers: Record<string, string> = {},
) {
  const c = await h.call('POST', `${R}/changes`, { body: { branch }, headers })
  expect(c.status, c.text).toBe(201)
  const tree = c.json.head.tree as string
  await h.call('POST', `${R}/changes/${c.json.number}/checks`, {
    body: { key: 'ci/test', name: 'ci/test', state: 'pass', tree },
  })
  const l = await h.call('POST', `${R}/changes/${c.json.number}/land`, {
    body: { expected_tree: tree },
  })
  expect(l.status, l.text).toBe(200)
  return c.json.number as number
}

const badges = async (h: H, who: string, as = who) =>
  (await asPerson(h, as, 'GET', `/accounts/${who}/achievements`)).json

describe('achievements', () => {
  test('none until earned; then first land and agent-assisted, from what happened', async () => {
    const h = harness()
    expect((await badges(h, 'dana')).data).toEqual([])
    await land(h, 'one')
    expect(
      (await badges(h, 'dana')).data.map((b: { id: string }) => b.id),
    ).toEqual(['first_land'])
    await land(h, 'two', { 'cb-model': 'claude-opus-5-5' })
    const got = (await badges(h, 'dana')).data
    expect(got.map((b: { id: string }) => b.id)).toEqual([
      'first_land',
      'agent_assisted',
    ])
    expect(got[0]).toMatchObject({
      object: 'achievement',
      title: 'First land',
      how: 'Landed a first change.',
    })
    // Reading again changes nothing: same badges, same dates.
    expect((await badges(h, 'dana')).data).toEqual(got)
  })

  test('reviewer after ten reviews with comments; approvals without words do not count', async () => {
    const h = harness()
    const n = (await h.call('POST', `${R}/changes`, { body: { branch: 'r' } }))
      .json.number
    for (let i = 0; i < 3; i++)
      await asPerson(h, 'hollis', 'POST', `${R}/changes/${n}/reviews`, {
        state: 'approved',
      })
    expect((await badges(h, 'hollis')).data).toEqual([])
    for (let i = 0; i < 10; i++)
      await asPerson(h, 'hollis', 'POST', `${R}/changes/${n}/reviews`, {
        state: 'commented',
        body: `Point ${i}`,
      })
    expect(
      (await badges(h, 'hollis')).data.map((b: { id: string }) => b.id),
    ).toEqual(['reviewer'])
  })

  test('maintainer after ten changes land on a repository they own', async () => {
    const h = harness()
    for (let i = 0; i < 10; i++) await land(h, `m${i}`)
    expect(
      (await badges(h, 'dana')).data.map((b: { id: string }) => b.id),
    ).toContain('maintainer')
  })

  test('hidden in profile.md: others see none, they still see theirs', async () => {
    const h = harness()
    await land(h, 'one')
    await h.call('PUT', '/accounts/dana/profile.md', {
      body: { source: '---\nshow_achievements: false\n---\n' },
    })
    const theirs = await badges(h, 'dana', 'stranger')
    expect(theirs).toMatchObject({ hidden: true, data: [] })
    const own = await badges(h, 'dana')
    expect(own.hidden).toBe(true)
    expect(own.data).toHaveLength(1)
  })

  test('fork bridge when a change from their fork lands upstream', async () => {
    const h = harness()
    expect(
      (await asPerson(h, 'stranger', 'POST', `${R}/forks`, {})).status,
    ).toBe(201)
    const c = await asPerson(h, 'stranger', 'POST', `${R}/changes`, {
      branch: 'main',
      head_repo: 'stranger/gitfs',
    })
    expect(c.status).toBe(201)
    const n = c.json.number as number
    await h.call('POST', `${R}/changes/${n}/runs/approve`)
    const tree = c.json.head.tree as string
    await h.call('POST', `${R}/changes/${n}/checks`, {
      body: { key: 'ci/test', name: 'ci/test', state: 'pass', tree },
    })
    const l = await h.call('POST', `${R}/changes/${n}/land`, {
      body: { expected_tree: tree },
    })
    expect(l.status, l.text).toBe(200)
    expect(
      (await badges(h, 'stranger')).data.map((b: { id: string }) => b.id),
    ).toEqual(['first_land', 'fork_bridge'])
  })

  test('only people have them', async () => {
    const h = harness()
    expect(
      (await h.call('GET', '/accounts/northwind/achievements')).status,
    ).toBe(404)
  })
})

describe('earned, from facts', () => {
  const landed = (
    at: number,
    more: Partial<Extract<Fact, { kind: 'land' }>> = {},
  ): Fact => ({
    kind: 'land',
    handle: 'a',
    key: `c${at}`,
    at,
    agent: false,
    fromFork: false,
    stack: null,
    verified: false,
    ...more,
  })

  test('each badge dates from the fact that earned it', () => {
    const got = earned([
      landed(5),
      landed(9, { fromFork: true }),
      landed(3, { stack: 's' }),
      landed(4, { stack: 's' }),
      landed(7, { stack: 's' }),
      landed(8, { stack: 't' }),
    ])
    expect(Object.fromEntries(got)).toEqual({
      first_land: 3,
      fork_bridge: 9,
      stack_builder: 7,
    })
  })

  test('the same facts twice give the same badges', () => {
    const facts = [landed(1), landed(2, { agent: true })]
    expect(earned([...facts, ...facts])).toEqual(earned(facts))
  })

  test('maintainer counts landings per repository', () => {
    const owned = (repo: string, at: number): Fact => ({
      kind: 'owned_land',
      handle: 'a',
      key: `${repo}${at}`,
      at,
      repo,
    })
    const spread = Array.from({ length: 10 }, (_, i) =>
      owned(i % 2 ? 'x' : 'y', i),
    )
    expect(earned(spread).has('maintainer')).toBe(false)
    const one = Array.from({ length: 10 }, (_, i) => owned('x', i + 1))
    expect(earned(one).get('maintainer')).toBe(10)
  })
})
