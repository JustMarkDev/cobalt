import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGitHttp } from './git-http'
import { sampleTokens } from './sample'
import { harness } from './testing'

const work = mkdtempSync(join(tmpdir(), 'private-clone-'))
const store = join(work, 'store.git')
const env = {
  PATH: process.env.PATH ?? '',
  HOME: work,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'Dana',
  GIT_AUTHOR_EMAIL: 'dana@example.com',
  GIT_COMMITTER_NAME: 'Dana',
  GIT_COMMITTER_EMAIL: 'dana@example.com',
}
async function git(args: Array<string>, cwd = work) {
  const p = Bun.spawn(['git', ...args], {
    cwd,
    env,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ])
  return { out: out.trim(), err, code }
}

async function upstream(url: string, init?: RequestInit) {
  const at = new URL(url)
  const headers = new Headers(init?.headers)
  const service = (
    at.searchParams.get('service') ?? at.pathname.split('/').pop()!
  ).replace('git-', '')
  const advertise = at.pathname.endsWith('/info/refs')
  let body = new Uint8Array(await new Response(init?.body).arrayBuffer())
  if (headers.get('content-encoding') === 'gzip') body = Bun.gunzipSync(body)
  const p = Bun.spawn(
    [
      'git',
      service,
      '--stateless-rpc',
      ...(advertise ? ['--http-backend-info-refs'] : []),
      store,
    ],
    {
      env: { ...env, GIT_PROTOCOL: headers.get('git-protocol') ?? '' },
      stdin: body,
      stdout: 'pipe',
      stderr: 'ignore',
    },
  )
  const out = new Uint8Array(await new Response(p.stdout).arrayBuffer())
  const name = `# service=git-${service}\n`
  const lead =
    advertise && !headers.get('git-protocol')?.includes('version=2')
      ? `${(name.length + 4).toString(16).padStart(4, '0')}${name}0000`
      : ''
  return new Response(Buffer.concat([Buffer.from(lead), out]), {
    headers: {
      'content-type': `application/x-git-${service}-${advertise ? 'advertisement' : 'result'}`,
    },
  })
}

let server: ReturnType<typeof Bun.serve>
let closed = ''
const h = harness()

beforeAll(async () => {
  await git(['init', '-q', '--bare', '-b', 'main', store])
  await git(['-C', store, 'config', 'http.receivepack', 'true'])
  const src = join(work, 'src')
  mkdirSync(src)
  await git(['init', '-q', '-b', 'main'], src)
  writeFileSync(join(src, 'a.txt'), 'open\n')
  await git(['add', '-A'], src)
  await git(['commit', '-qm', 'open'], src)
  for (const b of ['docs', 'deal/acme', 'cobalt/queue/7']) {
    await git(['checkout', '-qB', b, 'main'], src)
    writeFileSync(join(src, 'b.txt'), `${b}\n`)
    await git(['add', '-A'], src)
    await git(['commit', '-qm', b], src)
  }
  await git(['push', '-q', store, '--all'], src)
  closed = (await git(['rev-parse', 'deal/acme'], src)).out
  const gitHttp = createGitHttp({
    verifyToken: h.api.verifyToken,
    domain: h.api.port,
    remotes: {
      open: () =>
        Promise.resolve({ url: 'https://up.test/x.git', authorization: 'u' }),
    },
    fetch: upstream as unknown as typeof fetch,
  })
  server = Bun.serve({ port: 0, fetch: (req) => gitHttp(req) })
  const r = await h.call('PUT', '/repos/dana/gitfs/access-rules/deal', {
    body: { kind: 'branch', patterns: ['deal/*'], readers: ['dana'] },
  })
  expect(r.status).toBe(201)
})
afterAll(() => {
  void server.stop(true)
  rmSync(work, { recursive: true, force: true })
})

const url = (token: string) =>
  `http://git:${token}@127.0.0.1:${server.port}/dana/gitfs.git`

for (const version of ['0', '2'])
  describe(`git protocol v${version}`, () => {
    const v = ['-c', `protocol.version=${version}`]
    test('a clone carries only the branches its reader may see', async () => {
      const mine = join(work, `dana-${version}`)
      const theirs = join(work, `hollis-${version}`)
      const [a, b] = await Promise.all([
        git([...v, 'clone', '-q', url(sampleTokens.dana), mine]),
        git([...v, 'clone', '-q', url(sampleTokens.hollis), theirs]),
      ])
      expect([a.code, a.err]).toEqual([0, ''])
      expect([b.code, b.err]).toEqual([0, ''])
      expect((await git(['branch', '-r'], mine)).out).toContain('deal/acme')
      const seen = (await git(['branch', '-r'], theirs)).out
      expect(seen).toContain('origin/docs')
      expect(seen).toContain('origin/main')
      expect(seen).not.toMatch(/deal|queue/)
      expect((await git(['cat-file', '-e', closed], mine)).code).toBe(0)
      expect((await git(['cat-file', '-e', closed], theirs)).code).not.toBe(0)
      expect((await git([...v, 'fetch', '-q'], theirs)).code).toBe(0)
      const byId = await git([...v, 'fetch', 'origin', closed], theirs)
      expect(byId.code).not.toBe(0)
      expect((await git(['cat-file', '-e', closed], theirs)).code).not.toBe(0)
    }, 20_000)
  })

test('a private path refuses the clone instead of leaking it', async () => {
  const h2 = await h.call('PUT', '/repos/dana/gitfs/access-rules/keys', {
    body: { kind: 'path', patterns: ['*.key'], readers: ['dana'] },
  })
  expect(h2.status).toBe(201)
  const no = await git(['ls-remote', url(sampleTokens.hollis)])
  expect(no.code).not.toBe(0)
  expect(no.err).toContain('403')
  expect((await git(['ls-remote', url(sampleTokens.dana)])).code).toBe(0)
  await h.call('DELETE', '/repos/dana/gitfs/access-rules/keys')
}, 20_000)
