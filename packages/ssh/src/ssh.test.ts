import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { utils } from 'ssh2'
import { pktOf } from './pkt'
import { createSshServer, fingerprintOf } from './server'
import { parseCommand, withHaves } from './git'
import type { Backend, Service } from './backend'
import type { Pkt } from './pkt'

const have = (cmd: string, flag: string) => spawnSync(cmd, [flag]).status === 0
const tooling = have('git', '--version') && have('ssh', '-V')
const dec = new TextDecoder()
const enc = new TextEncoder()

describe('the command a client sends', () => {
  test('is read into a service and a repository', () => {
    expect(parseCommand("git-upload-pack '/dana/gitfs.git'")).toEqual({
      service: 'git-upload-pack',
      repo: { owner: 'dana', name: 'gitfs' },
    })
    expect(parseCommand("git-receive-pack 'dana/gitfs'")?.service).toBe(
      'git-receive-pack',
    )
  })

  test('anything else is refused', () => {
    for (const c of [
      'ls',
      "git-upload-pack '/a/b/c.git'",
      "git-upload-pack '/../etc'",
      "git-upload-archive 'a/b.git'",
      "git-upload-pack 'a/b;rm -rf'",
      'git-upload-pack',
    ])
      expect(parseCommand(c)).toBeNull()
  })
})

describe('a fetch carries what the client said earlier', () => {
  const oid = (n: number) => String(n).repeat(40)
  const request = (
    lines: Array<string>,
  ): { pkts: Array<Pkt>; raw: Uint8Array } => {
    const pkts: Array<Pkt> = lines.map((l) =>
      l === '0001'
        ? { kind: 'delim', raw: enc.encode('0001') }
        : l === '0000'
          ? { kind: 'flush', raw: enc.encode('0000') }
          : { kind: 'data', raw: pktOf(l), text: l },
    )
    const raw = new Uint8Array(pkts.reduce((n, p) => n + p.raw.length, 0))
    let at = 0
    for (const p of pkts) {
      raw.set(p.raw, at)
      at += p.raw.length
    }
    return { pkts, raw }
  }

  test('the haves of the first round are in the second', () => {
    const seen = new Set<string>()
    withHaves(
      request([
        'command=fetch\n',
        '0001',
        `want ${oid(1)}\n`,
        `have ${oid(2)}\n`,
        '0000',
      ]),
      seen,
    )
    const second = dec.decode(
      withHaves(
        request([
          'command=fetch\n',
          '0001',
          `want ${oid(1)}\n`,
          `have ${oid(3)}\n`,
          'done\n',
          '0000',
        ]),
        seen,
      ),
    )
    expect(second).toContain(oid(2))
    expect(second).toContain(oid(3))
    expect(second.indexOf(oid(2))).toBeLessThan(second.indexOf('done'))
  })

  test('other commands pass as they are', () => {
    const req = request(['command=ls-refs\n', '0001', 'peel\n', '0000'])
    expect(withHaves(req, new Set([oid(9)]))).toBe(req.raw)
  })
})

function git(cwd: string, ...args: Array<string>) {
  const r = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'a',
      GIT_AUTHOR_EMAIL: 'a@example.com',
      GIT_COMMITTER_NAME: 'a',
      GIT_COMMITTER_EMAIL: 'a@example.com',
    },
  })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

/** The HTTP git endpoint, played by git's own stateless-rpc programs on a bare repository. */
function localBackend(
  bare: string,
  owner: string,
  fingerprint: string,
): Backend {
  const run = (
    service: Service,
    args: Array<string>,
    protocol: string | null,
    input?: ReadableStream<Uint8Array> | Uint8Array,
  ) => {
    const child = spawn(
      'git',
      [service.replace('git-', ''), '--stateless-rpc', ...args, bare],
      {
        env: {
          ...process.env,
          ...(protocol ? { GIT_PROTOCOL: protocol } : {}),
        },
      },
    )
    if (input instanceof Uint8Array) child.stdin.end(input)
    else if (input)
      void (async () => {
        for await (const c of input as unknown as AsyncIterable<Uint8Array>)
          child.stdin.write(c)
        child.stdin.end()
      })()
    else child.stdin.end()
    return new Response(
      new ReadableStream<Uint8Array>({
        start(ctl) {
          child.stdout.on('data', (d: Buffer) => ctl.enqueue(new Uint8Array(d)))
          child.stdout.on('end', () => ctl.close())
        },
      }),
    )
  }
  return {
    authenticate: (fp) => Promise.resolve(fp === fingerprint ? owner : null),
    refs: async (_u, _r, service, protocol) => {
      const adv = await run(
        service,
        ['--advertise-refs'],
        protocol,
      ).arrayBuffer()
      if (protocol === 'version=2') return new Response(adv)
      return new Response(
        Buffer.concat([
          Buffer.from(pktOf(`# service=${service}\n`)),
          Buffer.from('0000'),
          Buffer.from(adv),
        ]),
      )
    },
    rpc: (_u, _r, service, protocol, body) =>
      Promise.resolve(run(service, [], protocol, body)),
  }
}

const pair = utils.generateKeyPairSync('ed25519')
const key = {
  privateKey: pair.private,
  blob: Buffer.from(pair.public.split(' ')[1], 'base64'),
}

describe.skipIf(!tooling)('git over SSH, with the git on this machine', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cb-ssh-'))
  const bare = join(dir, 'bare.git')
  const seed = join(dir, 'seed')
  let port = 0
  let server: ReturnType<typeof createSshServer>
  let env: Record<string, string>
  const hostKey = utils.generateKeyPairSync('ed25519').private

  beforeAll(async () => {
    git(dir, 'init', '--bare', '-b', 'main', bare)
    git(dir, 'init', '-b', 'main', seed)
    writeFileSync(join(seed, 'a.txt'), 'one\n')
    git(seed, 'add', '.')
    git(seed, 'commit', '-m', 'one')
    git(seed, 'push', bare, 'main')
    const id = join(dir, 'id_ed25519')
    writeFileSync(id, key.privateKey, { mode: 0o600 })
    server = createSshServer({
      backend: localBackend(bare, 'dana', fingerprintOf(key.blob)),
      hostKeys: [hostKey],
      log: (l) => console.log(JSON.stringify(l)),
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
    port = (server.address() as { port: number }).port
    env = {
      GIT_SSH_COMMAND: `ssh -i ${id} -o IdentitiesOnly=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR`,
    }
  })
  afterAll(() => {
    server.close()
  })

  const url = () => `ssh://git@127.0.0.1:${port}/dana/bare.git`
  const exec = (
    cwd: string,
    extra: Record<string, string>,
    args: Array<string>,
  ) =>
    new Promise<{ ok: boolean; out: string; err: string }>((resolve) => {
      const child = spawn('git', args, {
        cwd,
        env: { ...process.env, ...extra },
      })
      let out = ''
      let err = ''
      child.stdout.on('data', (d: Buffer) => (out += d))
      child.stderr.on('data', (d: Buffer) => (err += d))
      const timer = setTimeout(() => child.kill(), 40_000)
      child.on('close', (code) => {
        clearTimeout(timer)
        resolve({ ok: code === 0, out, err })
      })
    })
  const run = (cwd: string, ...args: Array<string>) => exec(cwd, env, args)

  test('clone, then fetch what was added', async () => {
    const work = join(dir, 'clone')
    const c = await run(dir, 'clone', url(), work)
    expect(c.err).not.toMatch(/fatal|ERROR/)
    expect(c.ok).toBe(true)
    expect(readFileSync(join(work, 'a.txt'), 'utf8')).toBe('one\n')
    writeFileSync(join(seed, 'b.txt'), 'two\n')
    git(seed, 'add', '.')
    git(seed, 'commit', '-m', 'two')
    git(seed, 'push', bare, 'main')
    const f = await run(work, 'pull', '--ff-only')
    expect(f.ok).toBe(true)
    expect(readFileSync(join(work, 'b.txt'), 'utf8')).toBe('two\n')
  })

  test('push a branch, push more to it, and delete it', async () => {
    const work = join(dir, 'pusher')
    expect((await run(dir, 'clone', url(), work)).ok).toBe(true)
    git(work, 'checkout', '-b', 'topic')
    writeFileSync(join(work, 'c.txt'), 'three\n'.repeat(20_000))
    git(work, 'add', '.')
    git(work, 'commit', '-m', 'three')
    const p = await run(work, 'push', 'origin', 'topic')
    expect(p.err).not.toMatch(/error|fatal/i)
    expect(p.ok).toBe(true)
    expect(git(bare, 'rev-parse', 'topic')).toBe(git(work, 'rev-parse', 'HEAD'))
    writeFileSync(join(work, 'd.txt'), 'four\n')
    git(work, 'add', '.')
    git(work, 'commit', '-m', 'four')
    expect((await run(work, 'push', 'origin', 'topic')).ok).toBe(true)
    expect(git(bare, 'rev-parse', 'topic')).toBe(git(work, 'rev-parse', 'HEAD'))
    expect((await run(work, 'push', 'origin', 'topic')).ok).toBe(true)
    expect((await run(work, 'push', 'origin', '--delete', 'topic')).ok).toBe(
      true,
    )
    expect(() => git(bare, 'rev-parse', 'topic')).toThrow()
  })

  test('a push of several megabytes arrives whole, and a second clone has it', async () => {
    const work = join(dir, 'big')
    expect((await run(dir, 'clone', url(), work)).ok).toBe(true)
    git(work, 'checkout', '-b', 'big')
    writeFileSync(join(work, 'noise.bin'), randomBytes(6_000_000))
    git(work, 'add', '.')
    git(work, 'commit', '-m', 'noise')
    const p = await run(work, 'push', 'origin', 'big')
    expect(p.ok).toBe(true)
    const again = join(dir, 'big-again')
    expect((await run(dir, 'clone', '-b', 'big', url(), again)).ok).toBe(true)
    expect(git(again, 'rev-parse', 'HEAD')).toBe(git(work, 'rev-parse', 'HEAD'))
    expect(readFileSync(join(again, 'noise.bin')).length).toBe(6_000_000)
  })

  test('a path that is not a repository, and a key nobody holds, are turned away', async () => {
    const miss = await run(
      dir,
      'ls-remote',
      `ssh://git@127.0.0.1:${port}/dana/../x.git`,
    )
    expect(miss.ok).toBe(false)
    const other = join(dir, 'other')
    const stranger = utils.generateKeyPairSync('ed25519')
    writeFileSync(other, stranger.private, { mode: 0o600 })
    const r = await exec(
      dir,
      {
        GIT_SSH_COMMAND: `ssh -i ${other} -o IdentitiesOnly=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR`,
      },
      ['ls-remote', url()],
    )
    expect(r.ok).toBe(false)
    expect(r.err).toMatch(/Permission denied/)
  })
})
