import { describe, expect, test } from 'bun:test'
import { asPerson, gitWith, harness } from './testing'
import * as S from './schemas'
import type { DomainPort } from './domain'

const R = '/repos/dana/gitfs'
type H = ReturnType<typeof harness>

const port = (h: H) => (h.api as unknown as { port: DomainPort }).port
const commit = (
  h: H,
  branch: string,
  base: string,
  files: Record<string, string | null>,
) =>
  port(h).svc.git.commitFiles!('dana/gitfs', {
    branch,
    base,
    files: Object.entries(files).map(([path, content]) => ({ path, content })),
    message: `edit ${Object.keys(files).join(', ')}`,
    author: { name: 'dana', email: 'dana@example.test' },
  })

const tide = 'high water\nlow water\nslack\nspring tide\n'

/** main and a change that both edit the third line of notes/tide.md. */
async function conflicting(h: H) {
  await commit(h, 'main', 'main', { 'notes/tide.md': tide })
  await commit(h, 'neap', 'main', {
    'notes/tide.md': 'high water\nlow water\nslack water\nspring tide\n',
    'notes/neap.md': 'neap tide\n',
  })
  await commit(h, 'main', 'main', {
    'notes/tide.md': 'HIGH water\nlow water\nslack (main)\nspring tide\n',
  })
  const c = await h.call('POST', `${R}/changes`, { body: { branch: 'neap' } })
  expect(c.status).toBe(201)
  return c.json as { number: number; head: { sha: string } }
}

describe('conflicts', () => {
  test('are read line by line, block landing, and are resolved in one new patch set', async () => {
    const h = harness({ git: gitWith({}) })
    const c = await conflicting(h)
    const at = `${R}/changes/${c.number}`

    const r = (await h.call('GET', `${at}/conflicts`)).json
    // The published shape, exactly (the shape test cannot make a conflict).
    expect(S.ChangeConflicts.safeParse(r).success).toBe(true)
    expect(r).toMatchObject({
      object: 'change_conflicts',
      base: 'main',
      mergeable: false,
      resolvable: true,
      head_sha: c.head.sha,
    })
    expect(r.files).toHaveLength(1)
    expect(r.files[0]).toMatchObject({ path: 'notes/tide.md', kind: 'content' })
    expect(r.files[0].merged).toBe(
      'HIGH water\nlow water\n<<<<<<< main\nslack (main)\n=======\nslack water\n>>>>>>> neap\nspring tide\n',
    )

    const l = (await h.call('GET', `${at}/landability`)).json
    const req = l.requirements.find((x: { id: string }) => x.id === 'mergeable')
    expect(req).toMatchObject({ state: 'fail' })
    expect(req.detail).toContain('notes/tide.md')

    // Markers left in, or a file that does not conflict: refused.
    const bad = await h.call('POST', `${at}/conflicts`, {
      body: {
        expected_head: c.head.sha,
        files: { 'notes/tide.md': r.files[0].merged, 'notes/neap.md': 'x' },
      },
    })
    expect(bad.status).toBe(400)
    expect(bad.json.errors.map((e: { code: string }) => e.code).sort()).toEqual(
      ['markers_left', 'not_conflicted'],
    )
    const stale = await h.call('POST', `${at}/conflicts`, {
      body: { expected_head: 'a'.repeat(40), files: {} },
    })
    expect(stale.status).toBe(409)

    const resolved = 'HIGH water\nlow water\nslack water (both)\nspring tide\n'
    const ps = await h.call('POST', `${at}/conflicts`, {
      body: {
        expected_head: c.head.sha,
        files: { 'notes/tide.md': resolved },
      },
    })
    expect(ps.status).toBe(201)
    expect(ps.json.note).toContain('Resolved conflicts with main')

    const after = (await h.call('GET', `${at}/conflicts`)).json
    expect(after.mergeable).toBe(true)
    const head = (await h.call('GET', at)).json.head.sha as string
    const made = await port(h).svc.git.commit('dana/gitfs', head)
    const mainTip = (await h.call('GET', `${R}/git/commits?ref=main&limit=1`))
      .json.data[0].sha
    expect(made.parents).toEqual([mainTip])
    const file = await port(h).svc.git.blob('dana/gitfs', 'notes/tide.md', head)
    expect(new TextDecoder().decode(file!)).toBe(resolved)
    const neap = await port(h).svc.git.blob('dana/gitfs', 'notes/neap.md', head)
    expect(new TextDecoder().decode(neap!)).toBe('neap tide\n')
  })

  test('only someone who can write resolves them', async () => {
    const h = harness({ git: gitWith({}) })
    const c = await conflicting(h)
    const r = await asPerson(
      h,
      'stranger',
      'POST',
      `${R}/changes/${c.number}/conflicts`,
      { expected_head: c.head.sha, files: { 'notes/tide.md': tide } },
    )
    expect(r.status).toBe(403)
  })
})

describe('revert', () => {
  test('opens a change that puts back what a landed change replaced', async () => {
    const h = harness({ git: gitWith({}) })
    await commit(h, 'main', 'main', { 'notes/tide.md': tide })
    await commit(h, 'ebb', 'main', {
      'notes/tide.md': 'high water\nlow water\nebb\nspring tide\n',
      'notes/ebb.md': 'ebb\n',
    })
    const c = await h.call('POST', `${R}/changes`, { body: { branch: 'ebb' } })
    const n = c.json.number as number
    const tree = c.json.head.tree as string
    await h.call('POST', `${R}/changes/${n}/reviews`, {
      token: h.tokens.hollis,
      body: { state: 'approved' },
    })
    await h.call('POST', `${R}/changes/${n}/checks`, {
      body: { key: 'ci/test', state: 'pass', tree },
    })
    expect(
      (
        await h.call('POST', `${R}/changes/${n}/land`, {
          body: { expected_tree: tree },
        })
      ).status,
    ).toBe(200)
    // What the store does on landing; then an unrelated edit on top.
    await commit(h, 'main', 'main', {
      'notes/tide.md': 'high water\nlow water\nebb\nspring tide\nneap\n',
      'notes/ebb.md': 'ebb\n',
    })

    const r = await h.call('POST', `${R}/changes/${n}/revert`, { body: {} })
    expect(r.status).toBe(201)
    expect(r.json).toMatchObject({
      title: `Revert “${c.json.title}”`,
      branch: `revert-${n}`,
      base: 'main',
    })
    const head = r.json.head.sha as string
    const read = async (path: string) => {
      const b = await port(h).svc.git.blob('dana/gitfs', path, head)
      return b === null ? null : new TextDecoder().decode(b)
    }
    // Its own line goes back; the later one stays.
    expect(await read('notes/tide.md')).toBe(`${tide}neap\n`)
    expect(await read('notes/ebb.md')).toBeNull()

    expect(
      (
        await h.call('POST', `${R}/changes/${r.json.number}/revert`, {
          body: {},
        })
      ).status,
    ).toBe(409)
  })
})
