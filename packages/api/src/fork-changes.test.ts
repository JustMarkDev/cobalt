import { describe, expect, test } from 'bun:test'
import { asPerson, gitWith, harness, onConvex } from './testing'

const R = '/repos/dana/gitfs'

async function headOf(
  h: ReturnType<typeof harness>,
  repo: string,
  ref = 'main',
) {
  return (await h.call('GET', `/repos/${repo}/git/commits?ref=${ref}&limit=1`))
    .json.data[0].sha as string
}

/** stranger, who can only read dana/gitfs, forks it and commits on a branch. */
async function contributor() {
  const h = harness({ git: gitWith({}) })
  const fork = await asPerson(h, 'stranger', 'POST', `${R}/forks`, {})
  expect(fork.status).toBe(201)
  const made = await asPerson(
    h,
    'stranger',
    'POST',
    '/repos/stranger/gitfs/files',
    {
      path: 'docs/faq.md',
      content: '# FAQ\n',
      message: 'Add an FAQ',
      branch: 'faq',
      from: 'main',
      base_sha: await headOf(h, 'stranger/gitfs'),
    },
  )
  expect(made.status).toBe(201)
  return { h, sha: made.json.sha as string }
}

describe('changes from forks', () => {
  test('someone who only reads the repository proposes a branch of their fork', async () => {
    const { h, sha } = await contributor()
    expect(
      (await asPerson(h, 'stranger', 'POST', `${R}/changes`, { branch: 'faq' }))
        .status,
    ).toBe(403)
    const c = await asPerson(h, 'stranger', 'POST', `${R}/changes`, {
      branch: 'faq',
      head_repo: 'stranger/gitfs',
    })
    expect(c.status).toBe(201)
    expect(c.json).toMatchObject({
      branch: 'faq',
      head_repo: 'stranger/gitfs',
      base: 'main',
      title: 'Add an FAQ',
      author: { handle: 'stranger' },
      head: { sha },
    })
    const files = await h.call(
      'GET',
      `${R}/changes/${c.json.number}/patch-sets/1/files`,
    )
    expect(files.json.files.map((f: { path: string }) => f.path)).toEqual([
      'docs/faq.md',
    ])
    // The copy in dana/gitfs is not listed among its branches, and the
    // fork's branch is untouched.
    const refs = (await h.call('GET', `${R}/git/refs`)).json.data as Array<{
      name: string
    }>
    expect(refs.some((r) => r.name.startsWith('fork/'))).toBe(false)
    expect(await headOf(h, 'stranger/gitfs', 'faq')).toBe(sha)
  })

  test('pushing to the fork branch and asking again adds a patch set', async () => {
    const { h } = await contributor()
    const first = await asPerson(h, 'stranger', 'POST', `${R}/changes`, {
      branch: 'faq',
      head_repo: 'stranger/gitfs',
    })
    const next = await asPerson(
      h,
      'stranger',
      'POST',
      '/repos/stranger/gitfs/files',
      {
        path: 'docs/faq.md',
        content: '# FAQ\n\nHow do I mount a bucket?\n',
        message: 'Answer the first question',
        branch: 'faq',
        base_sha: await headOf(h, 'stranger/gitfs', 'faq'),
      },
    )
    const again = await asPerson(h, 'stranger', 'POST', `${R}/changes`, {
      branch: 'faq',
      head_repo: 'stranger/gitfs',
    })
    expect(again.status).toBe(200)
    expect(again.json).toMatchObject({
      number: first.json.number,
      patch_set_count: 2,
      head: { sha: next.json.sha },
    })
  })

  test('refused: not a fork, a fork you cannot push to, a branch it does not have', async () => {
    const { h } = await contributor()
    expect(
      (await asPerson(h, 'stranger', 'POST', '/repos', { name: 'other' }))
        .status,
    ).toBe(201)
    const unrelated = await asPerson(h, 'stranger', 'POST', `${R}/changes`, {
      branch: 'main',
      head_repo: 'stranger/other',
    })
    expect(unrelated.status).toBe(400)
    expect(unrelated.json.errors[0].code).toBe('not_a_fork')
    const notMine = await asPerson(h, 'kai', 'POST', `${R}/changes`, {
      branch: 'faq',
      head_repo: 'stranger/gitfs',
    })
    expect([403, 404]).toContain(notMine.status)
    const none = await asPerson(h, 'stranger', 'POST', `${R}/changes`, {
      branch: 'nope',
      head_repo: 'stranger/gitfs',
    })
    expect(none.status).toBe(404)
  })

  test.skipIf(!onConvex)(
    'a push to the fork branch is the change’s next patch set by itself',
    async () => {
      const { h } = await contributor()
      const first = await asPerson(h, 'stranger', 'POST', `${R}/changes`, {
        branch: 'faq',
        head_repo: 'stranger/gitfs',
      })
      const next = await asPerson(
        h,
        'stranger',
        'POST',
        '/repos/stranger/gitfs/files',
        {
          path: 'docs/faq.md',
          content: '# FAQ\n\nWhat is a bucket?\n',
          message: 'Ask what a bucket is',
          branch: 'faq',
          base_sha: await headOf(h, 'stranger/gitfs', 'faq'),
        },
      )
      expect(next.status).toBe(201)
      const now = await h.call('GET', `${R}/changes/${first.json.number}`)
      expect(now.json).toMatchObject({
        patch_set_count: 2,
        head: { sha: next.json.sha },
      })
    },
  )
})
