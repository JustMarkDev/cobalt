import { describe, expect, test } from 'bun:test'
import { asPerson, gitWith, harness, onConvex } from './testing'
import type { ConvexDomain } from './domain/convex'

const R = '/repos/dana/gitfs'

describe.if(onConvex)('landing in git', () => {
  test('a landed change is merged once, however often its event arrives', async () => {
    const merges: Array<string> = []
    let fail = true
    const git = {
      ...gitWith({}),
      merge: (_repo: string, o: { source: string; sha: string }) => {
        merges.push(o.source)
        if (fail) {
          fail = false
          return Promise.reject(new Error('the store is down'))
        }
        return Promise.resolve({ sha: 'f'.repeat(40), before: 'e'.repeat(40) })
      },
    }
    const h = harness({ git })
    const c = await h.call('POST', `${R}/changes`, { body: { branch: 'once' } })
    const tree = c.json.head.tree as string
    await h.call('POST', `${R}/changes/${c.json.number}/checks`, {
      body: { key: 'ci/test', name: 'ci/test', state: 'pass', tree },
    })
    const l = await h.call('POST', `${R}/changes/${c.json.number}/land`, {
      body: { expected_tree: tree },
    })
    expect(l.status).toBe(200)
    const d = (h.api as unknown as { port: ConvexDomain }).port
    const event = { repo: 'dana/gitfs', number: c.json.number, by: 'dana' }

    // A failed merge gives its claim back, so the next delivery retries.
    await expect(d.landInGit(event)).rejects.toThrow('the store is down')
    expect(await d.landInGit(event)).toMatchObject({ sha: 'f'.repeat(40) })
    // Replayed, or read by a second server: nothing more happens.
    expect(await d.landInGit(event)).toBeNull()
    expect(await d.landInGit(event)).toBeNull()
    expect(merges).toEqual(['once', 'once'])
  })
})

describe.if(onConvex)('landing a change from a fork', () => {
  test("the copy of the fork's branch is deleted; the fork keeps its own", async () => {
    const base = gitWith({})
    const git = {
      ...base,
      merge: () =>
        Promise.resolve({ sha: 'f'.repeat(40), before: 'e'.repeat(40) }),
    }
    const h = harness({ git })
    expect(
      (await asPerson(h, 'stranger', 'POST', `${R}/forks`, {})).status,
    ).toBe(201)
    const tip = (
      await h.call('GET', '/repos/stranger/gitfs/git/commits?limit=1')
    ).json.data[0].sha as string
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
        base_sha: tip,
      },
    )
    expect(made.status).toBe(201)
    const c = await asPerson(h, 'stranger', 'POST', `${R}/changes`, {
      branch: 'faq',
      head_repo: 'stranger/gitfs',
    })
    const n = c.json.number as number
    await h.call('POST', `${R}/changes/${n}/runs/approve`)
    const tree = c.json.head.tree as string
    await h.call('POST', `${R}/changes/${n}/checks`, {
      body: { key: 'ci/test', name: 'ci/test', state: 'pass', tree },
    })
    const mirrors = async () =>
      (await base.refs!('dana/gitfs')).branches
        .map((b) => b.name)
        .filter((b) => b.startsWith('fork/'))
    expect(await mirrors()).toHaveLength(1)
    const l = await h.call('POST', `${R}/changes/${n}/land`, {
      body: { expected_tree: tree },
    })
    expect(l.status, l.text).toBe(200)
    const d = (h.api as unknown as { port: ConvexDomain }).port
    await d.landInGit({ repo: 'dana/gitfs', number: n, by: 'dana' })
    expect(await mirrors()).toEqual([])
    const fork = (await base.refs!('stranger/gitfs')).branches.map(
      (b) => b.name,
    )
    expect(fork).toContain('faq')
  })
})

describe.if(onConvex)('deleting a branch once it lands', () => {
  test('only when the repository asks, and never while another change builds on it', async () => {
    const base = gitWith({})
    const git = {
      ...base,
      merge: () =>
        Promise.resolve({ sha: 'f'.repeat(40), before: 'e'.repeat(40) }),
    }
    const h = harness({ git })
    const d = (h.api as unknown as { port: ConvexDomain }).port
    const branches = async () =>
      (await base.refs!('dana/gitfs')).branches.map((b) => b.name)
    const branch = async (name: string, from: string) => {
      const tip = (await h.call('GET', `${R}/git/commits?ref=${from}&limit=1`))
        .json.data[0].sha as string
      const r = await h.call('POST', `${R}/files`, {
        body: {
          path: `notes/${name}.md`,
          content: `${name}\n`,
          message: name,
          branch: name,
          from,
          base_sha: tip,
        },
      })
      expect(r.status, r.text).toBe(201)
    }
    const landIt = async (b: string, baseBranch = 'main') => {
      const c = await h.call('POST', `${R}/changes`, {
        body: { branch: b, base: baseBranch },
      })
      const n = c.json.number as number
      const tree = c.json.head.tree as string
      await h.call('POST', `${R}/changes/${n}/checks`, {
        body: { key: 'ci/test', name: 'ci/test', state: 'pass', tree },
      })
      const l = await h.call('POST', `${R}/changes/${n}/land`, {
        body: { expected_tree: tree },
      })
      expect(l.status, l.text).toBe(200)
      await d.landInGit({ repo: 'dana/gitfs', number: n, by: 'dana' })
    }

    // Off (the default): the branch stays.
    await branch('kept', 'main')
    await landIt('kept')
    expect(await branches()).toContain('kept')

    const repo = await h.call('GET', R)
    const on = await h.call('PATCH', R, {
      body: { delete_branch_on_land: true },
      headers: { 'if-match': repo.headers.get('etag')! },
    })
    expect(on.json.delete_branch_on_land).toBe(true)

    await branch('gone', 'main')
    await landIt('gone')
    expect(await branches()).not.toContain('gone')

    // Another open change builds on it: it stays.
    await branch('parent', 'main')
    await branch('child', 'parent')
    await h.call('POST', `${R}/changes`, {
      body: { branch: 'child', base: 'parent' },
    })
    await landIt('parent')
    expect(await branches()).toContain('parent')
  })
})
