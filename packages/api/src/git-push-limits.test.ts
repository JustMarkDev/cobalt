import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync, gzipSync } from 'node:zlib'
import { concat, pkt } from '@cobaltforge/git/transfer'
import { createGitHttp } from './git-http'
import { sampleTokens } from './sample'
import { harness } from './testing'
import type { GitRemotes } from '@cobaltforge/git/remote'

// A real `git push` through the real proxy, with a pretend Code Storage behind
// it that takes whatever reaches it. What matters is what never gets there.

const dirs: Array<string> = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

const enc = new TextEncoder()
const flush = enc.encode('0000')

function band(n: number, payload: Uint8Array) {
  const framed = new Uint8Array(payload.length + 1)
  framed[0] = n
  framed.set(payload, 1)
  const head = enc.encode((framed.length + 4).toString(16).padStart(4, '0'))
  return concat([head, framed])
}

type Limits = { maxObjectBytes: number; maxPackBytes: number } | null

function serve(limits: Limits, opts: { sideband: boolean }) {
  const h = harness()
  const upstream: Array<{ path: string; bytes: number }> = []
  const remotes: GitRemotes = {
    open: () =>
      Promise.resolve({
        url: 'https://pierre.test/repo.git',
        authorization: 'Basic upstream',
      }),
  }
  const caps = opts.sideband ? 'report-status side-band-64k' : 'report-status'
  const fake = (async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname.replace(/^.*\.git\//, '')
    if (init?.method !== 'POST') {
      const zero = '0'.repeat(40)
      return new Response(
        concat([
          pkt('# service=git-receive-pack\n'),
          flush,
          pkt(`${zero} capabilities^{}\0${caps}\n`),
          flush,
        ]) as BodyInit,
        {
          headers: {
            'content-type': 'application/x-git-receive-pack-advertisement',
          },
        },
      )
    }
    const body = new Uint8Array(
      await new Response(init.body as ReadableStream).arrayBuffer(),
    )
    if (body.length > 4) upstream.push({ path, bytes: body.length })
    const report = concat([
      pkt('unpack ok\n'),
      pkt('ok refs/heads/main\n'),
      flush,
    ])
    return new Response(
      (opts.sideband ? concat([band(1, report), flush]) : report) as BodyInit,
      {
        headers: { 'content-type': 'application/x-git-receive-pack-result' },
      },
    )
  }) as unknown as typeof fetch
  const port: typeof h.api.port = Object.create(h.api.port) as typeof h.api.port
  port.gitAccess = async (...a) => ({
    ...(await h.api.port.gitAccess(...a)),
    pushLimits: limits,
  })
  const gitHttp = createGitHttp({
    verifyToken: h.api.verifyToken,
    domain: port,
    remotes,
    fetch: fake,
  })
  const server = Bun.serve({ port: 0, fetch: (req) => gitHttp(req) })
  return {
    server,
    upstream,
    url: `http://git:${sampleTokens.dana}@localhost:${server.port}/dana/gitfs.git`,
    plain: `http://localhost:${server.port}/dana/gitfs.git`,
  }
}

async function git(cwd: string, args: Array<string>) {
  const p = Bun.spawn(
    [
      'git',
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t.test',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    {
      cwd,
      stdout: 'pipe',
      stderr: 'pipe',
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_TERMINAL_PROMPT: '0',
      },
    },
  )
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ])
  return { code, out, err }
}

async function work(files: Record<string, number>) {
  const dir = mkdtempSync(join(tmpdir(), 'cb-push-'))
  dirs.push(dir)
  await git(dir, ['init', '-q', '-b', 'main'])
  for (const [name, size] of Object.entries(files)) {
    const b = new Uint8Array(size)
    for (let k = 0; k < size; k += 65_536)
      crypto.getRandomValues(b.subarray(k, Math.min(k + 65_536, size)))
    writeFileSync(join(dir, name), b)
  }
  await git(dir, ['add', '-A'])
  await git(dir, ['commit', '-q', '-m', 'first'])
  return dir
}

describe.each([
  ['without side-band', false],
  ['with side-band', true],
])('a git push, %s', (_, sideband) => {
  test('a push inside the limits goes through untouched', async () => {
    const s = serve(
      { maxObjectBytes: 2_000_000, maxPackBytes: 10_000_000 },
      { sideband },
    )
    try {
      const dir = await work({ 'a.bin': 300_000, 'b.txt': 10 })
      const r = await git(dir, ['push', s.url, 'main'])
      expect(r.err).not.toContain('rejected')
      expect(r.code).toBe(0)
      expect(s.upstream).toHaveLength(1)
      expect(s.upstream[0].bytes).toBeGreaterThan(300_000)
    } finally {
      void s.server.stop(true)
    }
  })

  test('an object over the limit is refused with the reason, and Code Storage is never asked to take it', async () => {
    const s = serve(
      { maxObjectBytes: 100_000, maxPackBytes: 10_000_000 },
      { sideband },
    )
    try {
      const dir = await work({ 'big.bin': 3_000_000 })
      const r = await git(dir, ['push', s.url, 'main'])
      expect(r.code).not.toBe(0)
      expect(r.err).toContain('rejected')
      expect(r.err).toContain('file too large')
      if (sideband) {
        expect(r.err).toContain('remote:')
        expect(r.err).toContain('3 MB')
        expect(r.err).toContain('git lfs')
      }
      expect(s.upstream).toHaveLength(0)
    } finally {
      void s.server.stop(true)
    }
  })

  test('a repository without room for the pack is refused', async () => {
    const s = serve(
      { maxObjectBytes: 50_000_000, maxPackBytes: 100_000 },
      { sideband },
    )
    try {
      const dir = await work({ 'big.bin': 3_000_000 })
      const r = await git(dir, ['push', s.url, 'main'])
      expect(r.code).not.toBe(0)
      expect(r.err).toContain('no room')
      expect(s.upstream).toHaveLength(0)
    } finally {
      void s.server.stop(true)
    }
  })

  test('a push that only deletes a branch has no pack and is never refused', async () => {
    const s = serve({ maxObjectBytes: 1, maxPackBytes: 0 }, { sideband })
    try {
      const sha = 'a'.repeat(40)
      const zero = '0'.repeat(40)
      const res = await fetch(`${s.plain}/git-receive-pack`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-git-receive-pack-request',
          authorization: `Basic ${btoa(`git:${sampleTokens.dana}`)}`,
        },
        body: concat([
          pkt(`${sha} ${zero} refs/heads/old\0 report-status\n`),
          flush,
        ]) as BodyInit,
      })
      expect(res.status).toBe(200)
      expect(s.upstream).toHaveLength(1)
    } finally {
      void s.server.stop(true)
    }
  })
})

test('a limit of none (an account without limits) passes everything', async () => {
  const s = serve(null, { sideband: true })
  try {
    const dir = await work({ 'big.bin': 1_000_000 })
    expect((await git(dir, ['push', s.url, 'main'])).code).toBe(0)
    expect(s.upstream).toHaveLength(1)
  } finally {
    void s.server.stop(true)
  }
})

test('a push that git sends in chunks is read too', async () => {
  const s = serve(
    { maxObjectBytes: 100_000, maxPackBytes: 10_000_000 },
    { sideband: true },
  )
  try {
    const dir = await work({ 'big.bin': 3_000_000 })
    const r = await git(dir, ['-c', 'http.postBuffer=1', 'push', s.url, 'main'])
    expect(r.code).not.toBe(0)
    expect(r.err).toContain('file too large')
    expect(s.upstream).toHaveLength(0)
  } finally {
    void s.server.stop(true)
  }
})

test('a gzipped request is read too', async () => {
  const s = serve(
    { maxObjectBytes: 100_000, maxPackBytes: 10_000_000 },
    { sideband: true },
  )
  try {
    // One blob of 2 MB of zeros, in a hand-made pack.
    const data = new Uint8Array(2_000_000)
    const head = new Uint8Array(12)
    head.set(enc.encode('PACK'), 0)
    head[7] = 2
    head[11] = 1
    // type 3 (blob), size 2,000,000 as git's variable-length header.
    const size: Array<number> = []
    let n = Math.floor(2_000_000 / 16)
    size.push((3 << 4) | (2_000_000 & 15) | 0x80)
    while (n >= 128) {
      size.push((n & 0x7f) | 0x80)
      n = Math.floor(n / 128)
    }
    size.push(n)
    const sha = 'a'.repeat(40)
    const zero = '0'.repeat(40)
    const body = concat([
      pkt(`${zero} ${sha} refs/heads/main\0 report-status side-band-64k\n`),
      flush,
      head,
      new Uint8Array(size),
      deflateSync(data),
      new Uint8Array(20),
    ])
    const res = await fetch(`${s.plain}/git-receive-pack`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-git-receive-pack-request',
        'content-encoding': 'gzip',
        authorization: `Basic ${btoa(`git:${sampleTokens.dana}`)}`,
      },
      body: gzipSync(body),
    })
    expect(await res.text()).toContain('file too large')
    expect(s.upstream).toHaveLength(0)
  } finally {
    void s.server.stop(true)
  }
})
