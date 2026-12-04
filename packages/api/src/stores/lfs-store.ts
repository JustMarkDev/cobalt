import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'

// Where Git LFS files live. They are big, so they are streamed in and out and
// never held whole, and what arrives is checked against the id it came under:
// an LFS id is the sha-256 of the file.

export type LfsPut = 'ok' | 'size' | 'hash'

export interface LfsStore {
  /** Keeps the stream under `key`, if it is `size` bytes and hashes to `oid`. */
  put: (
    key: string,
    body: ReadableStream<Uint8Array>,
    expect: { oid: string; size: number },
  ) => Promise<LfsPut>
  get: (
    key: string,
  ) => Promise<{ body: ReadableStream<Uint8Array>; size: number } | null>
  delete: (key: string) => Promise<void>
  /** Every object under a prefix: what a repository's deletion asks for. */
  deleteAll: (prefix: string) => Promise<void>
}

const SAFE = /^[0-9a-zA-Z_-]+\/[0-9a-f]{64}$/
const SAFE_PREFIX = /^[0-9a-zA-Z_-]+$/

export const lfsKey = (storeId: string, oid: string) => `${storeId}/${oid}`

function checkKey(key: string) {
  if (!SAFE.test(key)) throw new Error('bad LFS key')
}

// Reads a stream through a hash and a counter, and stops it if it is longer
// than it said. The sink gets each chunk as it passes.
async function drain(
  body: ReadableStream<Uint8Array>,
  expect: { oid: string; size: number },
  sink: (chunk: Uint8Array) => Promise<void> | void,
): Promise<LfsPut> {
  const hash = createHash('sha256')
  let seen = 0
  const reader = body.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      seen += value.length
      if (seen > expect.size) return 'size'
      hash.update(value)
      await sink(value)
    }
  } finally {
    reader.releaseLock()
  }
  if (seen !== expect.size) return 'size'
  return hash.digest('hex') === expect.oid ? 'ok' : 'hash'
}

export class MemoryLfsStore implements LfsStore {
  readonly objects = new Map<string, Uint8Array>()

  async put(
    key: string,
    body: ReadableStream<Uint8Array>,
    expect: { oid: string; size: number },
  ) {
    checkKey(key)
    const parts: Array<Uint8Array> = []
    const result = await drain(body, expect, (c) => {
      parts.push(c)
    })
    if (result !== 'ok') return result
    const all = new Uint8Array(expect.size)
    let at = 0
    for (const p of parts) {
      all.set(p, at)
      at += p.length
    }
    this.objects.set(key, all)
    return 'ok' as const
  }

  get(key: string) {
    const bytes = this.objects.get(key)
    if (!bytes) return Promise.resolve(null)
    return Promise.resolve({
      size: bytes.length,
      body: new Response(bytes as BodyInit).body!,
    })
  }

  delete(key: string) {
    this.objects.delete(key)
    return Promise.resolve()
  }

  deleteAll(prefix: string) {
    for (const k of this.objects.keys())
      if (k.startsWith(`${prefix}/`)) this.objects.delete(k)
    return Promise.resolve()
  }
}

export class DiskLfsStore implements LfsStore {
  constructor(private readonly dir: string) {}

  private path(key: string) {
    checkKey(key)
    return join(this.dir, key)
  }

  async put(
    key: string,
    body: ReadableStream<Uint8Array>,
    expect: { oid: string; size: number },
  ) {
    const final = this.path(key)
    await mkdir(join(final, '..'), { recursive: true })
    const tmp = `${final}.${crypto.randomUUID()}.part`
    const out = createWriteStream(tmp)
    const failed = new Promise<never>((_, no) => out.once('error', no))
    failed.catch(() => undefined)
    let result: LfsPut
    try {
      result = await drain(body, expect, (chunk) =>
        Promise.race([
          new Promise<void>((yes) => {
            if (out.write(chunk)) yes()
            else out.once('drain', () => yes())
          }),
          failed,
        ]),
      )
      await Promise.race([
        new Promise<void>((yes) => out.end(() => yes())),
        failed,
      ])
    } catch (e) {
      out.destroy()
      await rm(tmp, { force: true })
      throw e
    }
    if (result !== 'ok') {
      await rm(tmp, { force: true })
      return result
    }
    await rename(tmp, final)
    return 'ok' as const
  }

  async get(key: string) {
    const file = this.path(key)
    const info = await stat(file).catch(() => null)
    if (!info?.isFile()) return null
    return {
      size: info.size,
      body: Readable.toWeb(
        createReadStream(file),
      ) as unknown as ReadableStream<Uint8Array>,
    }
  }

  async delete(key: string) {
    await rm(this.path(key), { force: true })
  }

  async deleteAll(prefix: string) {
    if (!SAFE_PREFIX.test(prefix)) throw new Error('bad LFS prefix')
    const dir = join(this.dir, prefix)
    if (existsSync(dir)) await rm(dir, { recursive: true, force: true })
  }
}

type S3File = {
  writer: () => {
    write: (b: Uint8Array) => number | Promise<number>
    end: () => number | Promise<number>
  }
  stream: () => ReadableStream<Uint8Array>
  exists: () => Promise<boolean>
  delete: () => Promise<void>
  size?: number
  stat?: () => Promise<{ size: number }>
}

type S3 = {
  file: (key: string) => S3File
  list: (o: { prefix: string; startAfter?: string }) => Promise<{
    contents?: Array<{ key: string }>
    isTruncated?: boolean
  }>
}

export class BucketLfsStore implements LfsStore {
  private readonly client: S3

  constructor(o: {
    bucket: string
    endpoint?: string
    accessKeyId: string
    secretAccessKey: string
    region?: string
  }) {
    const Client = (
      globalThis as { Bun?: { S3Client: new (o: unknown) => S3 } }
    ).Bun?.S3Client
    if (!Client) throw new Error('The bucket store needs the Bun runtime.')
    this.client = new Client(o)
  }

  private name(key: string) {
    checkKey(key)
    return `lfs/${key}`
  }

  async put(
    key: string,
    body: ReadableStream<Uint8Array>,
    expect: { oid: string; size: number },
  ) {
    const file = this.client.file(this.name(key))
    const w = file.writer()
    let result: LfsPut
    try {
      result = await drain(body, expect, async (c) => {
        await w.write(c)
      })
    } catch (e) {
      await Promise.resolve(w.end()).catch(() => undefined)
      await file.delete().catch(() => undefined)
      throw e
    }
    await w.end()
    if (result !== 'ok') {
      await file.delete().catch(() => undefined)
      return result
    }
    return 'ok' as const
  }

  async get(key: string) {
    const file = this.client.file(this.name(key))
    if (!(await file.exists())) return null
    const info = file.stat ? await file.stat() : { size: file.size ?? 0 }
    return { size: info.size, body: file.stream() }
  }

  async delete(key: string) {
    await this.client.file(this.name(key)).delete()
  }

  async deleteAll(prefix: string) {
    if (!SAFE_PREFIX.test(prefix)) throw new Error('bad LFS prefix')
    let startAfter: string | undefined
    for (;;) {
      const page = await this.client.list({
        prefix: `lfs/${prefix}/`,
        ...(startAfter ? { startAfter } : {}),
      })
      const keys = (page.contents ?? []).map((c) => c.key)
      for (const k of keys) await this.client.file(k).delete()
      if (!page.isTruncated || keys.length === 0) return
      startAfter = keys.at(-1)
    }
  }
}

export function lfsStoreFromEnv(
  env: Record<string, string | undefined>,
  folder: string,
): LfsStore {
  if (env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY)
    return new BucketLfsStore({
      bucket: env.S3_BUCKET,
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    })
  return new DiskLfsStore(join(folder, 'lfs'))
}
