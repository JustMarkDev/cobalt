import { describe, expect, test } from 'bun:test'
import { gitWith, harness, onConvex } from './testing'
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
