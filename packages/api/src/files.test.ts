import { describe, expect, test } from 'bun:test'
import { cleanPath } from './ops/files'
import { asPerson, gitWith, harness } from './testing'

const R = '/repos/dana/gitfs'

async function headOf(h: ReturnType<typeof harness>, ref = 'main') {
  return (await h.call('GET', `${R}/git/commits?ref=${ref}&limit=1`)).json
    .data[0].sha as string
}

async function read(h: ReturnType<typeof harness>, path: string, ref = 'main') {
  return h.call(
    'GET',
    `${R}/git/blob?path=${encodeURIComponent(path)}&ref=${ref}`,
  )
}

describe('files.put', () => {
  test('creates, updates and deletes a file on a branch, one commit each', async () => {
    const h = harness({ git: gitWith({}) })
    let base = await headOf(h)
    const created = await h.call('POST', `${R}/files`, {
      body: {
        path: 'docs/new.md',
        content: '# New\n',
        message: 'Add a page',
        branch: 'main',
        base_sha: base,
      },
    })
    expect(created.status).toBe(201)
    expect(created.json).toMatchObject({
      object: 'file_commit',
      path: 'docs/new.md',
      branch: 'main',
      parent: base,
      change: null,
    })
    expect(await headOf(h)).toBe(created.json.sha)
    expect((await read(h, 'docs/new.md')).json.content).toBe('# New\n')
    const commit = (await h.call('GET', `${R}/git/commits/${created.json.sha}`))
      .json
    expect(commit.message).toBe('Add a page')
    expect(commit.author.email).toBe('dana@users.cobaltforge.dev')

    base = created.json.sha
    const updated = await h.call('POST', `${R}/files`, {
      body: {
        path: 'docs/new.md',
        content: '# Newer\n',
        message: 'Edit the page',
        branch: 'main',
        base_sha: base,
      },
    })
    expect(updated.status).toBe(201)
    expect((await read(h, 'docs/new.md')).json.content).toBe('# Newer\n')

    const deleted = await h.call('POST', `${R}/files`, {
      body: {
        path: 'docs/new.md',
        content: null,
        message: 'Drop the page',
        branch: 'main',
        base_sha: updated.json.sha,
      },
    })
    expect(deleted.status).toBe(201)
    expect((await read(h, 'docs/new.md')).status).toBe(404)
  })

  test('a stale base is a 409 and writes nothing', async () => {
    const h = harness({ git: gitWith({}) })
    const base = await headOf(h)
    const first = await h.call('POST', `${R}/files`, {
      body: {
        path: 'A.md',
        content: 'a\n',
        message: 'A',
        branch: 'main',
        base_sha: base,
      },
    })
    expect(first.status).toBe(201)
    const again = await h.call('POST', `${R}/files`, {
      body: {
        path: 'B.md',
        content: 'b\n',
        message: 'B',
        branch: 'main',
        base_sha: base,
      },
    })
    expect(again.status).toBe(409)
    expect(again.json.code).toBe('stale_base')
    expect(again.json.current.sha).toBe(first.json.sha)
    expect((await read(h, 'B.md')).status).toBe(404)
  })

  test('commits to a new branch and opens a change from it', async () => {
    const h = harness({ git: gitWith({}) })
    const base = await headOf(h)
    const r = await h.call('POST', `${R}/files`, {
      body: {
        path: 'README.md',
        content: '# gitfs\n\nEdited in the browser.\n',
        message: 'Say where it was edited',
        branch: 'web/readme',
        from: 'main',
        base_sha: base,
        open_change: { draft: true },
      },
    })
    expect(r.status).toBe(201)
    expect(r.json.branch).toBe('web/readme')
    expect(r.json.change).toMatchObject({
      object: 'change',
      state: 'draft',
      branch: 'web/readme',
      base: 'main',
      title: 'Say where it was edited',
    })
    expect(await headOf(h)).toBe(base)
    expect(await headOf(h, 'web/readme')).toBe(r.json.sha)
    // The change shows the file that was committed, read from git.
    const files = await h.call(
      'GET',
      `${R}/changes/${r.json.change.number}/patch-sets/1/files`,
    )
    expect(files.status).toBe(200)
    expect(files.json.files.map((f: { path: string }) => f.path)).toEqual([
      'README.md',
    ])

    const same = await h.call('POST', `${R}/files`, {
      body: {
        path: 'README.md',
        content: 'x',
        message: 'x',
        branch: 'main',
        base_sha: base,
        open_change: {},
      },
    })
    expect(same.status).toBe(400)
  })

  test('refuses paths outside the tree and under .git', async () => {
    for (const bad of [
      '../etc/passwd',
      'a/../../b',
      '/abs',
      'a//b',
      '.git/config',
      'sub/.GIT/hooks/pre-commit',
      'a/./b',
      'dir/',
      'nul\u0000byte',
      'back\\slash',
    ])
      expect(cleanPath(bad)).toBeNull()
    expect(cleanPath('src/lib/a.ts')).toBe('src/lib/a.ts')
    expect(cleanPath('.github/workflows/ci.yml')).toBe(
      '.github/workflows/ci.yml',
    )
    const h = harness({ git: gitWith({}) })
    const r = await h.call('POST', `${R}/files`, {
      body: {
        path: '../outside.txt',
        content: 'x',
        message: 'x',
        branch: 'main',
        base_sha: await headOf(h),
      },
    })
    expect(r.status).toBe(400)
    expect(r.json.errors[0].code).toBe('invalid_path')
  })

  test('needs write access; a reader gets 403, a stranger to a private repo 404', async () => {
    const h = harness({ git: gitWith({}) })
    const body = {
      path: 'X.md',
      content: 'x\n',
      message: 'x',
      branch: 'main',
      base_sha: await headOf(h),
    }
    const reader = await asPerson(h, 'stranger', 'POST', `${R}/files`, body)
    expect([403, 404]).toContain(reader.status)
    const anon = await h.call('POST', `${R}/files`, { body, token: null })
    expect(anon.status).toBe(401)
    expect((await read(h, 'X.md')).status).toBe(404)
  })

  test('a path an access rule hides is not found, even to a writer', async () => {
    const h = harness({ git: gitWith({}) })
    const put = await h.call('PUT', `${R}/access-rules/deal`, {
      body: { kind: 'path', patterns: ['deals/**'], readers: ['dana'] },
    })
    expect(put.status).toBeLessThan(300)
    const r = await asPerson(h, 'hollis', 'POST', `${R}/files`, {
      path: 'deals/acme.md',
      content: 'x\n',
      message: 'x',
      branch: 'main',
      base_sha: await headOf(h),
    })
    expect(r.status).toBe(404)
  })

  test('creating a file that is already there with the same content is refused', async () => {
    const h = harness({ git: gitWith({}) })
    const base = await headOf(h)
    const readme = (await read(h, 'README.md')).json.content as string
    const r = await h.call('POST', `${R}/files`, {
      body: {
        path: 'README.md',
        content: readme,
        message: 'Nothing',
        branch: 'main',
        base_sha: base,
      },
    })
    expect(r.status).toBe(409)
    expect(r.json.code).toBe('invalid_state')
  })

  test('a dry run checks everything and writes nothing', async () => {
    const h = harness({ git: gitWith({}) })
    const base = await headOf(h)
    const r = await h.call('POST', `${R}/files?dry_run=true`, {
      body: {
        path: 'D.md',
        content: 'd\n',
        message: 'D',
        branch: 'main',
        base_sha: base,
      },
    })
    expect(r.status).toBe(200)
    expect(r.json.sha).toBeNull()
    expect(await headOf(h)).toBe(base)
  })
})

describe('repos.permission', () => {
  test('says who may write and who may change settings', async () => {
    const h = harness()
    const owner = await h.call('GET', `${R}/permission`)
    expect(owner.json).toEqual({
      object: 'repo_permission',
      read: true,
      write: true,
      admin: true,
    })
    const stranger = await asPerson(h, 'stranger', 'GET', `${R}/permission`)
    expect(stranger.json).toMatchObject({
      read: true,
      write: false,
      admin: false,
    })
    const anon = await h.call('GET', `${R}/permission`, { token: null })
    expect(anon.json).toMatchObject({ read: true, write: false, admin: false })
    const collaborator = await asPerson(h, 'ines', 'GET', `${R}/permission`)
    expect(collaborator.json.write).toBe(true)
  })
})

describe('a change opened from a branch', () => {
  test('is titled by its commit subject when no title is given', async () => {
    const h = harness({ git: gitWith({}) })
    const made = await h.call('POST', `${R}/files`, {
      body: {
        path: 'docs/units.md',
        content: 'Feet unless --metres.\n',
        message: 'Say which units heights are in\n\nLonger body.',
        branch: 'web/units',
        from: 'main',
        base_sha: await headOf(h),
      },
    })
    expect(made.status).toBe(201)
    const c = await h.call('POST', `${R}/changes`, {
      body: { branch: 'web/units' },
    })
    expect(c.status).toBe(201)
    expect(c.json.title).toBe('Say which units heights are in')
  })
})
