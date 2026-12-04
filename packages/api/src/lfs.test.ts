import { afterAll, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { createGitHttp } from './git-http'
import { createLfs } from './lfs'
import { sampleTokens } from './sample'
import { harness, onConvex } from './testing'
import { MemoryLfsStore } from './stores/lfs-store'
import type { MemoryDomain } from './domain'
import type { PlanId } from './plans'
import type { GitRemotes } from '@cobaltforge/git/remote'

// Git LFS through the real handler: the protocol by hand, then a real
// `git lfs` client against it.

const dirs: Array<string> = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const bytes = (n: number, fill = 7) => new Uint8Array(n).fill(fill)

function serve(plan?: PlanId) {
  const store = new MemoryLfsStore()
  let domain!: MemoryDomain
  const h = harness({
    seed: (d) => {
      domain = d
      if (plan) d.accounts.get('dana')!.plan = plan
    },
  })
  const remotes: GitRemotes = {
    open: () =>
      Promise.resolve({ url: 'https://pierre.test/r.git', authorization: 'x' }),
  }
  const gitHttp = createGitHttp({
    verifyToken: h.api.verifyToken,
    domain: h.api.port,
    remotes,
    lfs: createLfs({ domain: h.api.port, store }),
    fetch: (() =>
      Promise.resolve(new Response('refs'))) as unknown as typeof fetch,
  })
  const server = Bun.serve({ port: 0, fetch: (req) => gitHttp(req) })
  const base = `http://localhost:${server.port}/dana/gitfs.git/info/lfs`
  const auth = (token: string = sampleTokens.dana) => ({
    authorization: `Basic ${btoa(`git:${token}`)}`,
  })
  const batch = (
    operation: 'upload' | 'download',
    objects: Array<{ oid: string; size: number }>,
    token?: string,
  ) =>
    fetch(`${base}/objects/batch`, {
      method: 'POST',
      headers: {
        ...auth(token),
        accept: 'application/vnd.git-lfs+json',
        'content-type': 'application/vnd.git-lfs+json',
      },
      body: JSON.stringify({ operation, transfers: ['basic'], objects }),
    })
  return {
    server,
    store,
    domain: () => domain,
    base,
    auth,
    batch,
    url: `http://git:${sampleTokens.dana}@localhost:${server.port}/dana/gitfs.git`,
    stop: () => void server.stop(true),
  }
}

describe('the batch API and the basic transfer', () => {
  test('upload, then download, then the same upload is already done', async () => {
    const s = serve()
    try {
      const data = crypto.getRandomValues(new Uint8Array(300_000))
      const oid = sha(data)
      const res = await s.batch('upload', [{ oid, size: data.length }])
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toContain('git-lfs+json')
      const plan = (await res.json()) as {
        transfer: string
        objects: Array<{ actions?: { upload: { href: string } } }>
      }
      expect(plan.transfer).toBe('basic')
      const href = plan.objects[0].actions!.upload.href
      expect(href).toBe(`${s.base}/objects/${oid}`)

      const put = await fetch(href, {
        method: 'PUT',
        headers: s.auth(),
        body: data,
      })
      expect(put.status).toBe(200)
      expect(s.store.objects.size).toBe(1)

      const again = (await (
        await s.batch('upload', [{ oid, size: data.length }])
      ).json()) as { objects: Array<{ actions?: unknown }> }
      expect(again.objects[0].actions).toBeUndefined()

      const down = (await (
        await s.batch('download', [{ oid, size: data.length }])
      ).json()) as {
        objects: Array<{ actions: { download: { href: string } } }>
      }
      const got = await fetch(down.objects[0].actions.download.href, {
        headers: s.auth(),
      })
      expect(got.status).toBe(200)
      expect(got.headers.get('content-length')).toBe(String(data.length))
      expect(sha(new Uint8Array(await got.arrayBuffer()))).toBe(oid)
    } finally {
      s.stop()
    }
  })

  test('bytes that are not the id they came under are refused and not kept', async () => {
    const s = serve()
    try {
      const data = bytes(1_000)
      const oid = sha(data)
      await s.batch('upload', [{ oid, size: 1_000 }])
      const wrong = await fetch(`${s.base}/objects/${oid}`, {
        method: 'PUT',
        headers: s.auth(),
        body: bytes(1_000, 9),
      })
      expect(wrong.status).toBe(422)
      expect(await wrong.json()).toMatchObject({
        message: expect.stringContaining('does not match'),
      })
      const short = await fetch(`${s.base}/objects/${oid}`, {
        method: 'PUT',
        headers: s.auth(),
        body: bytes(999),
      })
      expect(short.status).toBe(422)
      expect(s.store.objects.size).toBe(0)
      // The right bytes still go through afterwards.
      const ok = await fetch(`${s.base}/objects/${oid}`, {
        method: 'PUT',
        headers: s.auth(),
        body: data,
      })
      expect(ok.status).toBe(200)
    } finally {
      s.stop()
    }
  })

  test('a file that was never asked for is not taken, and a longer body is cut off', async () => {
    const s = serve()
    try {
      const data = bytes(500)
      const oid = sha(data)
      const unasked = await fetch(`${s.base}/objects/${oid}`, {
        method: 'PUT',
        headers: s.auth(),
        body: data,
      })
      expect(unasked.status).toBe(404)
      await s.batch('upload', [{ oid, size: 500 }])
      const long = await fetch(`${s.base}/objects/${oid}`, {
        method: 'PUT',
        headers: s.auth(),
        body: bytes(50_000),
      })
      expect(long.status).toBe(422)
      expect(s.store.objects.size).toBe(0)
    } finally {
      s.stop()
    }
  })

  test('downloads of what is missing say so, per object', async () => {
    const s = serve()
    try {
      const res = await s.batch('download', [{ oid: 'a'.repeat(64), size: 5 }])
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({
        objects: [{ error: { code: 404 } }],
      })
      const direct = await fetch(`${s.base}/objects/${'a'.repeat(64)}`, {
        headers: s.auth(),
      })
      expect(direct.status).toBe(404)
    } finally {
      s.stop()
    }
  })

  test('nobody gets in without a token, and a repository you cannot see is not there', async () => {
    const s = serve()
    try {
      const none = await fetch(`${s.base}/objects/batch`, {
        method: 'POST',
        body: '{}',
      })
      expect(none.status).toBe(401)
      expect(none.headers.get('www-authenticate')).toContain('Basic')
      const data = bytes(10)
      const nope = await s.batch(
        'upload',
        [{ oid: sha(data), size: 10 }],
        sampleTokens.hollis,
      )
      expect([403, 404]).toContain(nope.status)
    } finally {
      s.stop()
    }
  })

  // The sample accounts hold a Business grant under Convex; the limits of
  // each plan are covered against it in deletion.test.ts.
  test.skipIf(onConvex)(
    'the limits of the plan come back as errors on the files they stop',
    async () => {
      const s = serve('free')
      try {
        const big = await s.batch('upload', [
          { oid: 'a'.repeat(64), size: 300_000_000 },
          { oid: 'b'.repeat(64), size: 200_000_000 },
          { oid: 'c'.repeat(64), size: 200_000_000 },
          { oid: 'd'.repeat(64), size: 200_000_000 },
        ])
        const out = (await big.json()) as {
          objects: Array<{
            actions?: unknown
            error?: { code: number; message: string }
          }>
        }
        // Free: 256 MB a file, 500 MB of LFS in a repository.
        expect(out.objects[0].error).toMatchObject({ code: 422 })
        expect(out.objects[0].error!.message).toContain('256')
        expect(out.objects[1].actions).toBeDefined()
        expect(out.objects[2].actions).toBeDefined()
        expect(out.objects[3].error).toMatchObject({ code: 507 })
      } finally {
        s.stop()
      }
    },
  )

  test('a push that is only a request for locks is told they are not offered', async () => {
    const s = serve()
    try {
      const res = await fetch(`${s.base}/locks/verify`, {
        method: 'POST',
        headers: s.auth(),
        body: '{}',
      })
      expect(res.status).toBe(501)
    } finally {
      s.stop()
    }
  })

  test('bad requests are told what is wrong', async () => {
    const s = serve()
    try {
      const post = (body: string) =>
        fetch(`${s.base}/objects/batch`, {
          method: 'POST',
          headers: s.auth(),
          body,
        })
      expect((await post('not json')).status).toBe(422)
      expect((await post('{"operation":"sideways","objects":[]}')).status).toBe(
        422,
      )
      expect(
        (await post('{"operation":"upload","transfers":["tus"],"objects":[]}'))
          .status,
      ).toBe(422)
    } finally {
      s.stop()
    }
  })
})

// A real client. It needs git-lfs; a machine without it skips these.
const lfsBin =
  Bun.which('git-lfs') ??
  (process.env.GIT_LFS_BIN ? join(process.env.GIT_LFS_BIN, 'git-lfs') : null)

async function run(cwd: string, args: Array<string>) {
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
        PATH: `${lfsBin ? dirname(lfsBin) : ''}${delimiter}${process.env.PATH}`,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
        GIT_TERMINAL_PROMPT: '0',
      },
    },
  )
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ])
  return { out, err, code }
}

describe.skipIf(!lfsBin)('with a real git lfs', () => {
  test('files are tracked, pushed, lost from the disk, and fetched back', async () => {
    const s = serve()
    try {
      const dir = mkdtempSync(join(tmpdir(), 'cb-lfs-'))
      dirs.push(dir)
      await run(dir, ['init', '-q', '-b', 'main'])
      await run(dir, ['lfs', 'install', '--local'])
      await run(dir, ['lfs', 'track', '*.bin'])
      const a = crypto.getRandomValues(new Uint8Array(3_000_000))
      const b = crypto.getRandomValues(new Uint8Array(40_000))
      writeFileSync(join(dir, 'a.bin'), a)
      writeFileSync(join(dir, 'b.bin'), b)
      await run(dir, ['add', '-A'])
      expect((await run(dir, ['commit', '-q', '-m', 'files'])).code).toBe(0)
      // What Git itself keeps is a pointer, a hundred bytes or so.
      const pointer = (await run(dir, ['show', 'HEAD:a.bin'])).out
      expect(pointer).toContain('version https://git-lfs.github.com/spec/v1')
      expect(pointer).toContain(`oid sha256:${sha(a)}`)

      const push = await run(dir, ['lfs', 'push', '--all', s.url])
      expect(push.err + push.out).not.toContain('error')
      expect(push.code).toBe(0)
      expect([...s.store.objects.keys()].sort()).toEqual(
        [sha(a), sha(b)]
          .map((o) => `${[...s.store.objects.keys()][0].split('/')[0]}/${o}`)
          .sort(),
      )

      // Gone from this machine, then fetched from the server.
      rmSync(join(dir, '.git', 'lfs', 'objects'), {
        recursive: true,
        force: true,
      })
      rmSync(join(dir, 'a.bin'))
      rmSync(join(dir, 'b.bin'))
      const fetched = await run(dir, ['lfs', 'fetch', s.url, 'HEAD'])
      expect(fetched.code).toBe(0)
      await run(dir, ['lfs', 'checkout'])
      expect(sha(readFileSync(join(dir, 'a.bin')))).toBe(sha(a))
      expect(sha(readFileSync(join(dir, 'b.bin')))).toBe(sha(b))
    } finally {
      s.stop()
    }
  }, 60_000)

  test.skipIf(onConvex)(
    'a file over the plan’s size is refused by the server, and git lfs says so',
    async () => {
      const s = serve('free')
      try {
        const dir = mkdtempSync(join(tmpdir(), 'cb-lfs-'))
        dirs.push(dir)
        await run(dir, ['init', '-q', '-b', 'main'])
        await run(dir, ['lfs', 'install', '--local'])
        await run(dir, ['lfs', 'track', '*.bin'])
        // A sparse file: 300 MB on paper, nothing on disk until it is read.
        const f = Bun.file(join(dir, 'huge.bin'))
        await Bun.write(f, new Uint8Array(0))
        const { truncateSync } = await import('node:fs')
        truncateSync(join(dir, 'huge.bin'), 300_000_000)
        await run(dir, ['add', '-A'])
        await run(dir, ['commit', '-q', '-m', 'huge'])
        const push = await run(dir, ['lfs', 'push', '--all', s.url])
        expect(push.code).not.toBe(0)
        expect(push.err).toContain('256')
        expect(s.store.objects.size).toBe(0)
      } finally {
        s.stop()
      }
    },
    60_000,
  )
})
