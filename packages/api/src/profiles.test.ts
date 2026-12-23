import { describe, expect, test } from 'bun:test'
import { asPerson, harness } from './testing'

const P = '/accounts/dana/profile.md'

const file = `---
name: Dana O.
bio: Builds gitfs
status: Reviewing changes until Friday
links:
  - label: Site
    url: https://gitfs.dev
pinned: [dana/gitfs]
show_achievements: false
---
I work on **gitfs**.
`

describe('profile.md', () => {
  test('before it is written: made from the name and bio, at version 0', async () => {
    const h = harness()
    const r = await h.call('GET', P)
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({
      object: 'profile_document',
      handle: 'dana',
      version: 0,
      status: null,
      links: [],
      pinned: [],
      show_achievements: true,
      updated_at: null,
    })
    expect(r.json.source).toContain(`name: ${r.json.name}`)
  })

  test('written: the fields show, name and bio follow, history keeps it', async () => {
    const h = harness()
    const put = await h.call('PUT', P, { body: { source: file } })
    expect(put.status).toBe(200)
    expect(put.json).toMatchObject({
      version: 1,
      name: 'Dana O.',
      bio: 'Builds gitfs',
      status: 'Reviewing changes until Friday',
      links: [{ label: 'Site', url: 'https://gitfs.dev' }],
      pinned: ['dana/gitfs'],
      show_achievements: false,
      markdown: 'I work on **gitfs**.',
      updated_by: 'dana',
    })
    const account = await h.call('GET', '/accounts/dana')
    expect(account.json).toMatchObject({ name: 'Dana O.', bio: 'Builds gitfs' })
    // Anyone can read it.
    expect((await asPerson(h, 'stranger', 'GET', P)).json.status).toBe(
      'Reviewing changes until Friday',
    )

    // Writing the same file again changes nothing.
    expect(
      (await h.call('PUT', P, { body: { source: file } })).json.version,
    ).toBe(1)
    // Editing name and bio the old way rewrites the file.
    await h.call('PATCH', '/accounts/dana', { body: { bio: 'Git, anywhere' } })
    const after = await h.call('GET', P)
    expect(after.json.version).toBe(2)
    expect(after.json.source).toContain('bio: Git, anywhere')
    expect(after.json.source).toContain('I work on **gitfs**.')

    const versions = await h.call('GET', `${P}/versions`)
    expect(
      versions.json.data.map((v: { version: number }) => v.version),
    ).toEqual([2, 1])
    expect(versions.json.data[1].source).toBe(file)
  })

  test('a file with problems is refused, one pointer per problem', async () => {
    const h = harness()
    const bad = await h.call('PUT', P, {
      body: {
        source: `---
links:
  - label: Site
    url: http://gitfs.dev
pinned: [dana/does-not-exist]
---
<b>bold</b>
`,
      },
    })
    expect(bad.status).toBe(400)
    expect(bad.json.code).toBe('invalid_request')
    expect(bad.json.errors.map((e: { pointer: string }) => e.pointer)).toEqual([
      '/frontmatter/links/0/url',
      '/markdown',
    ])

    const missing = await h.call('PUT', P, {
      body: { source: '---\npinned: [dana/does-not-exist]\n---\n' },
    })
    expect(missing.status).toBe(400)
    expect(missing.json.errors).toEqual([
      expect.objectContaining({
        pointer: '/frontmatter/pinned/0',
        code: 'not_found',
      }),
    ])
    // Nothing was written.
    expect((await h.call('GET', P)).json.version).toBe(0)
  })

  test('refused: someone else, a stale base, history to others', async () => {
    const h = harness()
    expect(
      (await asPerson(h, 'stranger', 'PUT', P, { source: 'Hi' })).status,
    ).toBe(403)
    await h.call('PUT', P, { body: { source: 'One' } })
    const stale = await h.call('PUT', P, {
      body: { source: 'Two', base_version: 0 },
    })
    expect(stale.status).toBe(412)
    expect(
      (await h.call('PUT', P, { body: { source: 'Two', base_version: 1 } }))
        .json.version,
    ).toBe(2)
    expect((await asPerson(h, 'stranger', 'GET', `${P}/versions`)).status).toBe(
      403,
    )
    expect(
      (await h.call('PUT', `${P}?dry_run=true`, { body: { source: 'Three' } }))
        .json.markdown,
    ).toBe('Three')
    expect((await h.call('GET', P)).json.markdown).toBe('Two')
  })
})
