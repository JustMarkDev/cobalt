import { describe, expect, test } from 'bun:test'
import { asPerson, gitWith, harness } from './testing'

const R = '/repos/dana/gitfs'
const author = { name: 'Dana Okafor', email: 'dana@users.cobaltforge.dev' }

/** What the web does, in order: the calls behind the change screens. */
describe('a change, from the browser', () => {
  test('open from a branch, edit, ready, review, close and reopen', async () => {
    const git = gitWith({})
    const h = harness({ git })
    await git.commitFiles!('dana/gitfs', {
      branch: 'fix/typo',
      base: 'main',
      files: [{ path: 'README.md', content: '# gitfs\n\nFixed.\n' }],
      message: 'Fix a typo',
      author,
    })
    const refs = await h.call('GET', `${R}/git/refs?kind=branch`)
    expect(refs.json.data.map((r: { name: string }) => r.name)).toContain(
      'fix/typo',
    )

    const created = await h.call('POST', `${R}/changes`, {
      body: {
        branch: 'fix/typo',
        base: 'main',
        title: 'Fix a typo',
        draft: true,
      },
    })
    expect(created.status).toBe(201)
    const n = created.json.number as number
    expect(created.json.state).toBe('draft')
    expect(created.json.actions.mark_ready.allowed).toBe(true)

    const edited = await h.call('PATCH', `${R}/changes/${n}`, {
      body: { title: 'Fix the README typo', description: 'One word.' },
    })
    expect(edited.status).toBe(200)
    expect(edited.json.title).toBe('Fix the README typo')

    const ready = await h.call('POST', `${R}/changes/${n}/ready`)
    expect(ready.status).toBe(200)
    expect(ready.json.state).toBe('open')
    expect(ready.json.actions.mark_ready.allowed).toBe(false)

    const own = await h.call('POST', `${R}/changes/${n}/reviews`, {
      body: { state: 'approved' },
    })
    expect(own.status).toBe(403)

    const changes = await asPerson(
      h,
      'ines',
      'POST',
      `${R}/changes/${n}/reviews`,
      {
        state: 'changes',
        body: 'Say which word.',
      },
    )
    expect(changes.status).toBe(201)
    const approve = await asPerson(
      h,
      'ines',
      'POST',
      `${R}/changes/${n}/reviews`,
      {
        state: 'approved',
        patch_set: 1,
      },
    )
    expect(approve.status).toBe(201)
    const after = await h.call('GET', `${R}/changes/${n}`)
    expect(
      after.json.reviewers.some(
        (r: { actor: { handle: string }; state: string }) =>
          r.actor.handle === 'ines' && r.state === 'approved',
      ),
    ).toBe(true)

    const closed = await h.call('POST', `${R}/changes/${n}/abandon`)
    expect(closed.json.state).toBe('abandoned')
    expect(closed.json.actions.restore.allowed).toBe(true)
    const reopened = await h.call('POST', `${R}/changes/${n}/restore`)
    expect(reopened.json.state).toBe('open')
  })

  test('someone without write access sees no lifecycle actions', async () => {
    const h = harness()
    const first = (await h.call('GET', `${R}/changes?limit=1`)).json.data[0]
    const r = await asPerson(
      h,
      'stranger',
      'GET',
      `${R}/changes/${first.number}`,
    )
    expect(r.status).toBe(200)
    for (const a of ['abandon', 'restore', 'mark_ready'] as const)
      expect(r.json.actions[a].allowed).toBe(false)
  })
})
