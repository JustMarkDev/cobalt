import { describe, expect, test } from 'bun:test'
import { gitWith, harness, onConvex } from './testing'
import { personPrincipal } from './auth'
import type { ConvexDomain } from './domain/convex'

const R = '/repos/dana/gitfs'
type H = ReturnType<typeof harness>

const port = (h: H) => (h.api as unknown as { port: ConvexDomain }).port
const commit = (h: H, branch: string, files: Record<string, string>) =>
  port(h).svc.git.commitFiles!('dana/gitfs', {
    branch,
    base: 'main',
    files: Object.entries(files).map(([path, content]) => ({ path, content })),
    message: `edit ${branch}`,
    author: { name: 'dana', email: 'dana@example.test' },
  })

async function ready(h: H, branch: string) {
  const c = await h.call('POST', `${R}/changes`, { body: { branch } })
  expect(c.status).toBe(201)
  const tree = c.json.head.tree as string
  await h.call('POST', `${R}/changes/${c.json.number}/checks`, {
    body: { key: 'ci/test', name: 'ci/test', state: 'pass', tree },
  })
  return { n: c.json.number as number, tree }
}

const tide = 'high water\nlow water\nslack\n'

describe.if(onConvex)('two landings on one base', () => {
  test('a change waits while another landing on its base is merged', async () => {
    const h = harness({ git: { ...gitWith({}), authoritative: true } })
    await commit(h, 'main', { 'notes/tide.md': tide })
    await commit(h, 'slack-a', {
      'notes/tide.md': 'high water\nlow water\nslack A\n',
    })
    await commit(h, 'slack-b', {
      'notes/tide.md': 'high water\nlow water\nslack B\n',
    })
    const a = await ready(h, 'slack-a')
    const b = await ready(h, 'slack-b')

    const landed = await h.call('POST', `${R}/changes/${a.n}/land`, {
      body: { expected_tree: a.tree },
    })
    expect(landed.status).toBe(200)

    const held = await h.call('POST', `${R}/changes/${b.n}/land`, {
      body: { expected_tree: b.tree },
    })
    expect(held.status).toBe(409)
    expect(held.json.detail).toContain(
      `#${a.n} has landed on main and is being merged`,
    )
  })

  test('a landing checked before another landed is refused, not merged blind', async () => {
    const h = harness({ git: gitWith({}) })
    await commit(h, 'one', { 'notes/one.md': '1\n' })
    await commit(h, 'two', { 'notes/two.md': '2\n' })
    const one = await ready(h, 'one')
    const two = await ready(h, 'two')
    const d = port(h)
    const seq = (await d.landingOf('dana/gitfs', 'main')).seq
    expect(
      (
        await h.call('POST', `${R}/changes/${one.n}/land`, {
          body: { expected_tree: one.tree },
        })
      ).status,
    ).toBe(200)
    expect((await d.landingOf('dana/gitfs', 'main')).seq).toBe(seq + 1)
    const stale = await d
      .land(
        'dana',
        'gitfs',
        String(two.n),
        personPrincipal('dana', h.now()),
        { expected_tree: two.tree },
        false,
        seq,
      )
      .then(() => 'landed')
      .catch((e: { code?: string }) => e.code)
    expect(stale).toBe('stale_base')
  })

  test('a merge that conflicts after all reopens the change, saying why', async () => {
    let failing = true
    const base = gitWith({})
    const git = {
      ...base,
      authoritative: true,
      merge: () =>
        failing
          ? Promise.reject(new Error('merge conflict'))
          : Promise.resolve({ sha: 'f'.repeat(40), before: 'e'.repeat(40) }),
    }
    const h = harness({ git })
    await commit(h, 'main', { 'notes/tide.md': tide })
    await commit(h, 'neap', {
      'notes/tide.md': 'high water\nlow water\nslack water\n',
    })
    const c = await ready(h, 'neap')
    expect(
      (
        await h.call('POST', `${R}/changes/${c.n}/land`, {
          body: { expected_tree: c.tree },
        })
      ).status,
    ).toBe(200)
    await commit(h, 'main', {
      'notes/tide.md': 'high water\nlow water\nslack (pushed)\n',
    })

    const d = port(h)
    expect(
      await d.landInGit({ repo: 'dana/gitfs', number: c.n, by: 'dana' }),
    ).toBeNull()
    const after = (await h.call('GET', `${R}/changes/${c.n}`)).json
    expect(after.state).toBe('open')
    expect(after.landed_at).toBeNull()
    expect(after.land_failed.reason).toContain('notes/tide.md')
    expect((await d.landingOf('dana/gitfs', 'main')).inFlight).toEqual([])
    failing = false
  })
})
