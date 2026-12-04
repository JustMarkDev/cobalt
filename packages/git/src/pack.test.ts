import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { PackScanner, scanBody } from './pack'
import { concat, pkt } from './transfer'

const dirs: Array<string> = []
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

function git(cwd: string, args: Array<string>, input?: Uint8Array) {
  const r = Bun.spawnSync(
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
      stdin: input,
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' },
    },
  )
  if (r.exitCode !== 0)
    throw new Error(`git ${args.join(' ')}: ${r.stderr.toString()}`)
  return r.stdout
}

function lines(n: number, seed: number) {
  // Text that deltas well and compresses, so the packs have real deltas.
  let s = ''
  for (let i = 0; i < n; i++) s += `line ${i} of file ${seed} with some words\n`
  return s
}

// A repository whose history grows one file a few times, plus a big binary.
function history(opts: { big?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cb-pack-'))
  dirs.push(dir)
  git(dir, ['init', '-q'])
  for (let i = 0; i < 6; i++) {
    writeFileSync(join(dir, 'notes.txt'), lines(400 + i * 40, 1))
    writeFileSync(join(dir, `f${i}.txt`), lines(30, i))
    if (opts.big && i === 3) {
      const b = new Uint8Array(opts.big)
      crypto.getRandomValues(b.subarray(0, 65_536))
      for (let k = 65_536; k < b.length; k += 65_536)
        b.copyWithin(k, 0, Math.min(65_536, b.length - k))
      writeFileSync(join(dir, 'big.bin'), b)
    }
    git(dir, ['add', '-A'])
    git(dir, ['commit', '-q', '-m', `commit ${i}`])
  }
  const revs = git(dir, ['rev-list', '--objects', '--all'])
  const count = revs.toString().trim().split('\n').length
  const pack = (flags: Array<string>) =>
    new Uint8Array(git(dir, ['pack-objects', '--stdout', ...flags], revs))
  const sizes = git(dir, [
    'cat-file',
    '--batch-all-objects',
    '--batch-check=%(objectsize)',
  ])
    .toString()
    .trim()
    .split('\n')
    .map(Number)
  return { dir, count, pack, largest: Math.max(...sizes) }
}

const ZERO = '0'.repeat(40)
const SHA = 'a'.repeat(40)

// What git sends to receive-pack: the ref updates, a flush, then the pack.
function request(
  pack: Uint8Array | null,
  caps = 'report-status side-band-64k',
) {
  const cmd = pkt(`${ZERO} ${SHA} refs/heads/main\0 ${caps}\n`)
  const flush = new TextEncoder().encode('0000')
  return pack ? concat([cmd, flush, pack]) : concat([cmd, flush])
}

const big = { maxObjectBytes: 1e9, maxPackBytes: 1e12 }

async function scan(
  bytes: Uint8Array,
  chunk: number,
  limits = big,
): Promise<PackScanner> {
  const s = new PackScanner(limits)
  for (let at = 0; at < bytes.length && !s.finding; at += chunk)
    await s.push(bytes.subarray(at, at + chunk))
  s.end()
  return s
}

describe('reading a real push', () => {
  const h = history()

  test('every object is found, whatever size the bytes arrive in', async () => {
    const body = request(h.pack(['--delta-base-offset', '--window=50']))
    for (const chunk of [1, 3, 7, 61, 512, 4096, body.length]) {
      const s = await scan(body, chunk)
      expect(s.finding, `chunks of ${chunk}`).toBeNull()
      expect(s.stats.objects, `chunks of ${chunk}`).toBe(h.count)
      expect(s.hasPack).toBe(true)
    }
  })

  test('deltas against an offset and against a name both read', async () => {
    const ofs = h.pack(['--delta-base-offset', '--window=50'])
    const ref = h.pack(['--window=50'])
    for (const pack of [ofs, ref]) {
      const s = await scan(request(pack), 257)
      expect(s.finding).toBeNull()
      expect(s.stats.objects).toBe(h.count)
    }
  })

  test('the largest object is the largest object', async () => {
    const s = await scan(request(h.pack(['--window=50'])), 1024)
    expect(s.stats.largest).toBe(h.largest)
  })

  test('a push that asks for the push options before the pack is read too', async () => {
    const pack = h.pack([])
    const cmd = pkt(
      `${ZERO} ${SHA} refs/heads/main\0 report-status push-options\n`,
    )
    const flush = new TextEncoder().encode('0000')
    const body = concat([cmd, flush, pkt('ci.skip\n'), flush, pack])
    const s = await scan(body, 100)
    expect(s.finding).toBeNull()
    expect(s.stats.objects).toBe(h.count)
  })

  test('a push that only deletes a branch has no pack, and is fine', async () => {
    const s = await scan(request(null), 10)
    expect(s.finding).toBeNull()
    expect(s.hasPack).toBe(false)
  })

  test('a limit under the largest object stops it, and says how big it was', async () => {
    const h2 = history({ big: 400_000 })
    const s = await scan(request(h2.pack([])), 4096, {
      ...big,
      maxObjectBytes: 100_000,
    })
    expect(s.finding).toMatchObject({
      kind: 'object_too_large',
      size: 400_000,
      limit: 100_000,
    })
  })

  test('a limit just over the largest object lets everything through', async () => {
    const h2 = history({ big: 400_000 })
    const s = await scan(request(h2.pack([])), 4096, {
      ...big,
      maxObjectBytes: h2.largest,
    })
    expect(s.finding).toBeNull()
  })

  test('more pack than the repository has room for stops it', async () => {
    const pack = h.pack([])
    const s = await scan(request(pack), 1000, { ...big, maxPackBytes: 2_000 })
    expect(s.finding).toMatchObject({ kind: 'pack_too_large', limit: 2_000 })
    const fits = await scan(request(pack), 1000, {
      ...big,
      maxPackBytes: pack.length,
    })
    expect(fits.finding).toBeNull()
  })
})

// A pack made by hand, for what git will not make on demand.
function handPack(objects: Array<Uint8Array>) {
  const head = new Uint8Array(12)
  head.set(new TextEncoder().encode('PACK'), 0)
  head[7] = 2
  head[11] = objects.length
  return concat([head, ...objects, new Uint8Array(20)])
}

function header(type: number, size: number) {
  const out: Array<number> = []
  let b = (type << 4) | (size & 15)
  size = Math.floor(size / 16)
  while (size > 0) {
    out.push(b | 0x80)
    b = size & 0x7f
    size = Math.floor(size / 128)
  }
  out.push(b)
  return new Uint8Array(out)
}

const object = (type: number, data: Uint8Array) =>
  concat([header(type, data.length), deflateSync(data)])

function varint(n: number) {
  const out: Array<number> = []
  while (n >= 128) {
    out.push((n & 0x7f) | 0x80)
    n = Math.floor(n / 128)
  }
  out.push(n)
  return out
}

// A delta that says it makes `made` bytes, from a base of `base`.
const delta = (base: number, made: number) =>
  new Uint8Array([...varint(base), ...varint(made), 0x01, 0x78])

const refDelta = (d: Uint8Array) =>
  concat([header(7, d.length), new Uint8Array(20), deflateSync(d)])

describe('what only a delta gives away', () => {
  test('a small delta that makes a huge object is the huge object', async () => {
    const blob = object(3, new TextEncoder().encode('base'))
    const d = delta(4, 900_000)
    const body = request(handPack([blob, refDelta(d)]))
    expect(d.length).toBeLessThan(20)
    const s = await scan(body, 5, { ...big, maxObjectBytes: 50_000 })
    expect(s.finding).toMatchObject({
      kind: 'object_too_large',
      type: 'delta',
      size: 900_000,
    })
  })

  test('a delta that makes something small is let through', async () => {
    const blob = object(3, new TextEncoder().encode('base'))
    const body = request(handPack([blob, refDelta(delta(4, 10_000))]))
    const s = await scan(body, 5, { ...big, maxObjectBytes: 50_000 })
    expect(s.finding).toBeNull()
    expect(s.stats.objects).toBe(2)
  })

  test('an object bigger than its header says is not a push', async () => {
    const lie = concat([header(3, 10), deflateSync(new Uint8Array(5_000))])
    const s = await scan(request(handPack([lie])), 100)
    expect(s.finding).toMatchObject({ kind: 'malformed' })
  })
})

describe('what is not a push', () => {
  test('a pack that stops in the middle is reported when the request ends', async () => {
    const full = request(handPack([object(3, new Uint8Array(3_000))]))
    const s = await scan(full.subarray(0, full.length - 40), 50)
    expect(s.finding).toMatchObject({ kind: 'malformed' })
  })

  test('garbage where the pack should be', async () => {
    const body = concat([
      request(null),
      new TextEncoder().encode('hello there, git'),
    ])
    const s = await scan(body, 4)
    expect(s.finding).toMatchObject({ kind: 'malformed' })
  })

  test('a corrupt zlib stream', async () => {
    const bad = concat([header(3, 100), new Uint8Array(60).fill(0xff)])
    const s = await scan(request(handPack([bad])), 16)
    expect(s.finding).toMatchObject({ kind: 'malformed' })
  })

  test('a pack of a version git does not know', async () => {
    const p = handPack([])
    p[7] = 9
    const s = await scan(request(p), 100)
    expect(s.finding).toMatchObject({ kind: 'malformed' })
  })
})

describe('scanBody', () => {
  test('reads a stream, and hands back the first finding', async () => {
    const blob = object(3, new Uint8Array(2_000_000))
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        const bytes = request(handPack([blob]))
        for (let at = 0; at < bytes.length; at += 9_000)
          c.enqueue(bytes.subarray(at, at + 9_000))
        c.close()
      },
    })
    const f = await scanBody(
      stream,
      new PackScanner({ ...big, maxObjectBytes: 1_000_000 }),
    )
    expect(f).toMatchObject({ kind: 'object_too_large', size: 2_000_000 })
  })
})
