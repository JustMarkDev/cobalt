import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createConvexApi } from './convex-api'
import { fakeConvex } from './fake-convex'
import type { ConvexApiOptions } from './convex-api'

const ORIGIN = 'https://cobalt.test'
let convex: Awaited<ReturnType<typeof fakeConvex>>
let errors: ReturnType<typeof spyOn<Console, 'error'>>
let lines: ReturnType<typeof spyOn<Console, 'log'>>

beforeEach(async () => {
  convex = await fakeConvex()
  errors = spyOn(console, 'error').mockImplementation(() => {})
  lines = spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(async () => {
  errors.mockRestore()
  lines.mockRestore()
  await convex.stop()
})

const start = (more: Partial<ConvexApiOptions> = {}) =>
  createConvexApi({
    convexUrl: convex.url,
    jwt: { issuer: ORIGIN, privateJwk: convex.privateJwk },
    uploadSecret: 'upload-secret',
    mount: '/api/v1',
    base: `${ORIGIN}/api/v1`,
    htmlBase: ORIGIN,
    sessions: {} as never,
    blobFolder: join(tmpdir(), 'cobalt-convex-boot'),
    env: { CB_OSV: 'off' },
    ...more,
  })

const until = async (what: () => boolean | Promise<boolean>) => {
  const end = Date.now() + 4_000
  while (!(await what())) {
    if (Date.now() > end) throw new Error('It did not happen in time.')
    await Bun.sleep(5)
  }
}

const root = () => new Request(`${ORIGIN}/api/v1`)

const QUICK = { retryMs: 10, retryMaxMs: 20 }
const count = (list: Array<string>, name: string) =>
  list.filter((x) => x === name).length

test('an API started while Convex is down answers once Convex is back', async () => {
  const api = start({ boot: QUICK })
  for (let i = 0; i < 50; i++) {
    const res = await api.fetch(root())
    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe('5')
    expect(((await res.json()) as { code: string }).code).toBe(
      'backend_unavailable',
    )
  }
  expect((await api.gitHttp(root())).status).toBe(503)
  expect((await api.sshBridge(root())).status).toBe(503)
  expect((await api.receiveHook('github', root())).status).toBe(503)
  expect(errors).toHaveBeenCalledTimes(1)
  expect(convex.subscriptions).toEqual([])

  convex.up = true
  await until(async () => (await api.fetch(root())).status === 200)
  await until(() => convex.subscriptions.length === 3)
  await Bun.sleep(100)
  expect(convex.opened).toBe(1)
  expect([...convex.subscriptions].sort()).toEqual([
    'forge/events:head',
    'forge/providers:nextDue',
    'forge/webhooks:nextDue',
  ])
  expect(errors).toHaveBeenCalledTimes(1)
  expect(lines).toHaveBeenCalledTimes(1)
})

test('requests at the same time share one attempt and never cause a retry', async () => {
  const api = start({ boot: { retryMs: 60_000 } })
  const burst = () =>
    Promise.all(
      Array.from({ length: 100 }, async () => (await api.fetch(root())).status),
    )
  expect(new Set(await burst())).toEqual(new Set([503]))
  expect(new Set(await burst())).toEqual(new Set([503]))
  expect(convex.calls).toEqual(['forge/events:head'])
  expect(errors).toHaveBeenCalledTimes(1)
})

test('a retry does not seed again', async () => {
  convex.up = true
  convex.down.add('forge/search:docs')
  const api = start({ boot: QUICK, seedSample: () => '{}' })
  await until(() => count(convex.calls, 'forge/search:docs') >= 3)
  expect((await api.fetch(root())).status).toBe(503)
  convex.down.clear()
  await api.ready
  expect(count(convex.calls, 'seed:loadSample')).toBe(1)
})

test('a failing events subscription logs once per streak', async () => {
  convex.up = true
  const api = start()
  expect((await api.fetch(root())).status).toBe(200)
  await until(() => convex.subscriptions.length === 3)
  const send = async (failed: boolean) => {
    convex.sendHead(failed)
    await Bun.sleep(30)
  }
  await send(true)
  await send(true)
  expect(errors).toHaveBeenCalledTimes(1)
  expect(errors.mock.calls[0]?.[0]).toBe('[api] cannot follow events')
  await send(false)
  await send(true)
  expect(errors).toHaveBeenCalledTimes(2)
})
