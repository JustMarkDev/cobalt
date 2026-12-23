import { expect, test } from 'bun:test'
import { createGitHttp } from './git-http'
import { apiError } from './problem'
import { sampleTokens } from './sample'
import { sshPrincipal } from './ssh-bridge'
import { harness } from './testing'
import { concat, pkt } from '@cobaltforge/git/transfer'
import type { GitRemotes } from '@cobaltforge/git/remote'

// A push that only deletes a branch: commands and no pack.
const deleteOnly = concat([
  pkt(`${'a'.repeat(40)} ${'0'.repeat(40)} refs/heads/old\0 report-status\n`),
  new TextEncoder().encode('0000'),
]) as BodyInit

function setup(beforeGit?: (full: string, write: boolean) => Promise<void>) {
  const h = harness()
  const opened: Array<{ storeId: string; write: boolean; subject: string }> = []
  const remotes: GitRemotes = {
    open: (storeId, o) => {
      opened.push({ storeId, write: o.write, subject: o.subject })
      return Promise.resolve({
        url: `https://git.test/${storeId}.git`,
        authorization: 'Basic upstream',
      })
    },
  }
  const sent: Array<{ url: string; auth: string | null; method: string }> = []
  const gitHttp = createGitHttp({
    verifyToken: h.api.verifyToken,
    domain: h.api.port,
    remotes,
    ...(beforeGit ? { beforeGit } : {}),
    fetch: ((url: string, init?: RequestInit) => {
      sent.push({
        url,
        auth: new Headers(init?.headers).get('authorization'),
        method: init?.method ?? 'GET',
      })
      return Promise.resolve(
        new Response('refs', { headers: { 'content-type': 'x-git' } }),
      )
    }) as unknown as typeof fetch,
  })
  const basic = (token: string) => `Basic ${btoa(`git:${token}`)}`
  const call = (method: string, path: string, token?: string) =>
    gitHttp(
      new Request(`https://cb.test${path}`, {
        method,
        headers: token ? { authorization: basic(token) } : {},
        body: method === 'POST' ? deleteOnly : undefined,
      }),
    )
  return { call, opened, sent }
}

const refs = '/dana/gitfs.git/info/refs?service=git-upload-pack'

test('git asks for the cobalt token, and never passes it on', async () => {
  const g = setup()
  const none = await g.call('GET', refs)
  expect(none.status).toBe(401)
  expect(none.headers.get('www-authenticate')).toContain('Basic')
  const bad = await g.call('GET', refs, 'cbp_nope')
  expect(bad.status).toBe(401)
  expect(g.sent).toHaveLength(0)

  const ok = await g.call('GET', refs, sampleTokens.dana)
  expect(ok.status).toBe(200)
  expect(await ok.text()).toBe('refs')
  expect(g.sent[0]).toMatchObject({
    url: expect.stringContaining('.git/info/refs?service=git-upload-pack'),
    auth: 'Basic upstream',
  })
  expect(g.opened[0]).toMatchObject({ write: false, subject: 'dana' })
})

test('only the four git requests are served', async () => {
  const g = setup()
  expect(
    (await g.call('GET', '/dana/gitfs.git/HEAD', sampleTokens.dana)).status,
  ).toBe(404)
  expect(
    (await g.call('GET', '/dana/dotfiles', sampleTokens.dana)).status,
  ).toBe(404)
  expect(g.sent).toHaveLength(0)
})

test('a repository you cannot see does not exist, and pushing needs write', async () => {
  const g = setup()
  const push = '/dana/gitfs.git/git-receive-pack'
  const own = await g.call('POST', push, sampleTokens.dana)
  expect(own.status).toBe(200)
  expect(g.opened.at(-1)?.write).toBe(true)
  const missing = await g.call(
    'GET',
    '/dana/no-such.git/info/refs?service=git-upload-pack',
    sampleTokens.dana,
  )
  expect(missing.status).toBe(404)
  const others = await g.call(
    'POST',
    '/dana/gitfs.git/git-receive-pack',
    sampleTokens.hollis,
  )
  expect([403, 404]).toContain(others.status)
})

test('a linked repository is checked before git starts: a broken link refuses a push with a reason', async () => {
  const seen: Array<[string, boolean]> = []
  const g = setup((full, write) => {
    seen.push([full, write])
    return write
      ? Promise.reject(
          apiError('invalid_state', 'dana/gitfs is not syncing with GitLab.', {
            hint: 'An admin can take the link over.',
          }),
        )
      : Promise.resolve()
  })
  const read = await g.call('GET', refs, sampleTokens.dana)
  expect(read.status).toBe(200)
  const push = await g.call(
    'GET',
    '/dana/gitfs.git/info/refs?service=git-receive-pack',
    sampleTokens.dana,
  )
  expect(push.status).toBe(403)
  expect(await push.text()).toBe(
    'dana/gitfs is not syncing with GitLab.\nAn admin can take the link over.\n',
  )
  await g.call('POST', '/dana/gitfs.git/git-upload-pack', sampleTokens.dana)
  expect(seen).toEqual([
    ['dana/gitfs', false],
    ['dana/gitfs', true],
  ])
})

test('push protection: a refused ref comes back as ng, with why on the progress band', async () => {
  const h = harness()
  const line = (s: string) =>
    `${(s.length + 4).toString(16).padStart(4, '0')}${s}`
  const a = '1'.repeat(40)
  const b = '2'.repeat(40)
  const c = '3'.repeat(40)
  const pack = new Uint8Array(32)
  pack.set(new TextEncoder().encode('PACK'), 0)
  pack[7] = 2
  const request = concat([
    new TextEncoder().encode(
      line(`${a} ${b} refs/heads/main\0report-status side-band-64k\n`) +
        line(`${a} ${c} refs/heads/docs\n`) +
        '0000',
    ),
    pack,
  ])
  // The store took both refs.
  const stored =
    line(
      '\u0001' +
        line('unpack ok\n') +
        line('ok refs/heads/main\n') +
        line('ok refs/heads/docs\n') +
        '0000',
    ) + '0000'
  const recorded: Array<string> = []
  const gitHttp = createGitHttp({
    verifyToken: h.api.verifyToken,
    domain: h.api.port,
    remotes: {
      open: () =>
        Promise.resolve({
          url: 'https://git.test/x.git',
          authorization: 'Basic u',
        }),
    },
    afterPush: (_at, updates) => {
      recorded.push(...updates.map((u) => u.ref))
      return Promise.resolve()
    },
    guardPush: (_at, updates) =>
      Promise.resolve(
        new Map(
          updates
            .filter((u) => u.ref === 'refs/heads/main')
            .map((u) => [u.ref, ['  GitHub token in keys.txt line 1 (ghp_…)']]),
        ),
      ),
    fetch: (async (_url: string, init?: RequestInit) => {
      await new Response(init?.body as BodyInit).arrayBuffer()
      return new Response(stored)
    }) as unknown as typeof fetch,
  })
  const res = await gitHttp(
    new Request('https://cb.test/dana/gitfs.git/git-receive-pack', {
      method: 'POST',
      headers: { authorization: `Basic ${btoa(`git:${sampleTokens.dana}`)}` },
      body: request as BodyInit,
    }),
  )
  const text = await res.text()
  expect(text).toContain('ng refs/heads/main push protection: a secret')
  expect(text).toContain('ok refs/heads/docs')
  expect(text).toContain('\u0002  GitHub token in keys.txt line 1')
  expect(recorded).toEqual(['refs/heads/docs'])
})

test('a person signed in over SSH reads and pushes where they may, and nowhere else', async () => {
  const h = harness()
  const sent: Array<string> = []
  const gitHttp = createGitHttp({
    verifyToken: h.api.verifyToken,
    domain: h.api.port,
    remotes: {
      open: () =>
        Promise.resolve({
          url: 'https://git.test/x.git',
          authorization: 'Basic upstream',
        }),
    },
    fetch: ((url: string) => {
      sent.push(url)
      return Promise.resolve(new Response('refs'))
    }) as unknown as typeof fetch,
  })
  const as = (handle: string, path: string, method = 'GET') =>
    gitHttp(
      new Request(`https://cb.test${path}`, {
        method,
        body: method === 'POST' ? deleteOnly : undefined,
      }),
      undefined,
      sshPrincipal(handle, Date.now()),
    )
  expect((await as('dana', refs)).status).toBe(200)
  expect(
    (await as('dana', '/dana/gitfs.git/info/refs?service=git-receive-pack'))
      .status,
  ).toBe(200)
  const notes = (service: string) =>
    `/dana/notes.git/info/refs?service=git-${service}-pack`
  expect((await as('dana', notes('upload'))).status).toBe(200)
  // A stranger sees public code, but a private repository does not exist for them.
  expect((await as('stranger', refs)).status).toBe(200)
  expect((await as('stranger', notes('upload'))).status).toBe(404)
  expect(
    (await as('stranger', '/dana/gitfs.git/info/refs?service=git-receive-pack'))
      .status,
  ).not.toBe(200)
  expect(sent).toHaveLength(4)
})
