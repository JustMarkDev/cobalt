import { describe, expect, test } from 'bun:test'
import { gitWith, harness, onConvex } from './testing'
import type { DomainPort, MemoryDomain } from './domain'
import { parseTriggerFiles } from './trigger-file'

const R = '/repos/dana/gitfs'
type H = ReturnType<typeof harness>

const port = (h: H) => (h.api as unknown as { port: DomainPort }).port
const commit = (h: H, branch: string, files: Record<string, string>) =>
  port(h).svc.git.commitFiles!('dana/gitfs', {
    branch,
    base: 'main',
    files: Object.entries(files).map(([path, content]) => ({ path, content })),
    message: `edit ${branch}`,
    author: { name: 'dana', email: 'dana@example.test' },
  })

async function queued(h: H, branch: string, files: Record<string, string>) {
  await commit(h, branch, files)
  const c = await h.call('POST', `${R}/changes`, { body: { branch } })
  expect(c.status).toBe(201)
  const n = c.json.number as number
  const tree = c.json.head.tree as string
  await h.call('POST', `${R}/changes/${n}/reviews`, {
    token: h.tokens.hollis,
    body: { state: 'approved' },
  })
  await h.call('POST', `${R}/changes/${n}/checks`, {
    body: { key: 'ci/test', state: 'pass', tree },
  })
  expect((await h.call('PUT', `${R}/changes/${n}/queue`)).status).toBe(200)
  return n
}

type Together = {
  state: string
  sha: string | null
  branch: string
  ahead: Array<number>
  failed: Array<string>
  waiting: Array<string>
  reason: string | null
}
type Entry = { change: number; together: Together | null }

const queue = async (h: H) =>
  (await h.call('GET', `${R}/queue?base=main`)).json as {
    speculation: boolean
    data: Array<Entry>
  }
const together = async (h: H, n: number) =>
  (await queue(h)).data.find((e) => e.change === n)?.together ?? null
const report = (h: H, n: number, tree: string, state: 'pass' | 'fail') =>
  h.call('POST', `${R}/changes/${n}/checks`, {
    body: { key: 'ci/test', state, tree },
  })
const stateOf = async (h: H, n: number) =>
  (await h.call('GET', `${R}/changes/${n}`)).json as {
    state: string
    left_queue: { reason: string } | null
  }
const text = async (h: H, sha: string, path: string) => {
  const b = await port(h).svc.git.blob('dana/gitfs', path, sha)
  return b ? new TextDecoder().decode(b) : null
}

function setup() {
  const h = harness({ git: gitWith({}) })
  return h
}

describe('the queue tests changes together', () => {
  test('each is merged with what is ahead of it, on its own branch', async () => {
    const h = setup()
    await h.call('PATCH', R, { body: { queue_speculation: true } })
    const a = await queued(h, 'tide-a', { 'notes/a.md': 'a\n' })
    const b = await queued(h, 'tide-b', { 'notes/b.md': 'b\n' })
    const q = await queue(h)
    expect(q.speculation).toBe(true)
    const ta = (await together(h, a))!
    const tb = (await together(h, b))!
    expect(ta).toMatchObject({
      state: 'pending',
      ahead: [],
      waiting: ['ci/test'],
    })
    expect(tb).toMatchObject({
      state: 'pending',
      ahead: [a],
      branch: `cobalt/queue/${b}`,
    })
    expect(await text(h, tb.sha!, 'notes/a.md')).toBe('a\n')
    expect(await text(h, tb.sha!, 'notes/b.md')).toBe('b\n')
    expect(await text(h, ta.sha!, 'notes/b.md')).toBeNull()
    const refs = (await h.call('GET', `${R}/git/refs?kind=branch`)).json.data
    expect(
      refs.some((r: { name: string }) => r.name.startsWith('cobalt/queue/')),
    ).toBe(false)
    const refused = await h.call('POST', `${R}/changes`, {
      body: { branch: `cobalt/queue/${b}` },
    })
    expect(refused.status).toBe(400)
  })

  test('the first lands only once its checks pass together too', async () => {
    const h = setup()
    await h.call('PATCH', R, { body: { queue_speculation: true } })
    const a = await queued(h, 'tide-a', { 'notes/a.md': 'a\n' })
    expect((await stateOf(h, a)).state).toBe('open')
    const ta = (await together(h, a))!
    await report(h, a, ta.sha!, 'pass')
    expect((await stateOf(h, a)).state).toBe('landed')
  })

  test('the first is taken out when it fails together', async () => {
    const h = setup()
    await h.call('PATCH', R, { body: { queue_speculation: true } })
    const a = await queued(h, 'tide-a', { 'notes/a.md': 'a\n' })
    const b = await queued(h, 'tide-b', { 'notes/b.md': 'b\n' })
    await report(h, a, (await together(h, a))!.sha!, 'fail')
    expect(await stateOf(h, a)).toMatchObject({ state: 'open' })
    expect((await stateOf(h, a)).left_queue!.reason).toContain(
      'ci/test failed with it merged into main',
    )
    const tb = (await together(h, b))!
    expect(tb.ahead).toEqual([])
    expect(await text(h, tb.sha!, 'notes/a.md')).toBeNull()
  })

  test('a later one that fails while everything ahead passed goes at once', async () => {
    const h = setup()
    await h.call('PATCH', R, { body: { queue_speculation: true } })
    await h.call('PATCH', R, { body: { auto_land: false } })
    const a = await queued(h, 'tide-a', { 'notes/a.md': 'a\n' })
    const b = await queued(h, 'tide-b', { 'notes/b.md': 'b\n' })
    const c = await queued(h, 'tide-c', { 'notes/c.md': 'c\n' })
    await report(h, b, (await together(h, b))!.sha!, 'pass')
    await report(h, c, (await together(h, c))!.sha!, 'fail')
    expect((await stateOf(h, c)).left_queue).toBeNull()
    await h.call('POST', `${R}/changes/${a}/reviews`, {
      token: h.tokens.hollis,
      body: { state: 'changes_requested' },
    })
    await report(h, a, (await together(h, a))!.sha!, 'pass')
    const out = await stateOf(h, c)
    expect(out.left_queue?.reason).toContain(`after #${a}, #${b}, which passed`)
  })

  test('one that conflicts with a change ahead of it says so', async () => {
    const h = setup()
    await h.call('PATCH', R, { body: { queue_speculation: true } })
    await commit(h, 'main', { 'notes/tide.md': 'high\nlow\nslack\n' })
    const a = await queued(h, 'slack-a', {
      'notes/tide.md': 'high\nlow\nslack A\n',
    })
    const b = await queued(h, 'slack-b', {
      'notes/tide.md': 'high\nlow\nslack B\n',
    })
    const tb = (await together(h, b))!
    expect(tb.state).toBe('conflict')
    expect(tb.reason).toContain(`#${a} ahead of it in the queue`)
    expect(tb.sha).toBeNull()
  })

  test('off by default: the queue is as before', async () => {
    const h = setup()
    const a = await queued(h, 'tide-a', { 'notes/a.md': 'a\n' })
    expect((await queue(h)).speculation).toBe(false)
    expect((await stateOf(h, a)).state).toBe('landed')
  })
})

describe('after one lands', () => {
  test('the next, already tested on top of it, lands without testing again', async () => {
    const h = setup()
    await h.call('PATCH', R, { body: { queue_speculation: true } })
    const a = await queued(h, 'tide-a', { 'notes/a.md': 'a\n' })
    const b = await queued(h, 'tide-b', { 'notes/b.md': 'b\n' })
    const tb = (await together(h, b))!
    await report(h, b, tb.sha!, 'pass')
    expect((await stateOf(h, b)).state).toBe('open')
    await report(h, a, (await together(h, a))!.sha!, 'pass')
    expect((await stateOf(h, a)).state).toBe('landed')
    expect((await stateOf(h, b)).state).toBe('landed')
  })

  test('once the base holds what landed, the next keeps its merged commit', async () => {
    const h = setup()
    await h.call('PATCH', R, { body: { queue_speculation: true } })
    const a = await queued(h, 'tide-a', { 'notes/a.md': 'a\n' })
    const b = await queued(h, 'tide-b', { 'notes/b.md': 'b\n' })
    const tb = (await together(h, b))!
    await report(h, a, (await together(h, a))!.sha!, 'pass')
    expect((await stateOf(h, a)).state).toBe('landed')
    await commit(h, 'main', { 'notes/a.md': 'a\n' })
    expect((await together(h, b))!.sha).toBe(tb.sha)
    await report(h, b, tb.sha!, 'pass')
    expect((await stateOf(h, b)).state).toBe('landed')
  })
})

describe.skipIf(onConvex)('CI on the merged commit', () => {
  test('a trigger on change.speculated runs on the queue branch at that commit', async () => {
    const h = setup()
    const files = {
      '.source/triggers/queue.yml':
        'triggers:\n  - id: together\n    on: change.speculated\n    run: test\n',
    }
    const { triggers } = parseTriggerFiles(files)
    const repo = (port(h) as unknown as MemoryDomain).repos.get('dana/gitfs')!
    repo.triggers = { files, sha: 'x', set: triggers!, errors: [], rev: 1 }
    await h.call('PATCH', R, { body: { queue_speculation: true } })
    const a = await queued(h, 'tide-a', { 'notes/a.md': 'a\n' })
    const ta = (await together(h, a))!
    const runs = (await h.call('GET', `${R}/pipelines?limit=100`)).json.data
    expect(runs).toContainEqual(
      expect.objectContaining({
        workflow: 'test',
        branch: ta.branch,
        sha: ta.sha,
      }),
    )
  })
})
