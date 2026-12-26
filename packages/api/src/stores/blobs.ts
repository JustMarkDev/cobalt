import {
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import type { BlobStore } from '../uploads'

class DiskBlobStore implements BlobStore {
  private total = 0
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true })
    for (const f of readdirSync(dir)) this.total += statSync(join(dir, f)).size
  }

  private path(id: string) {
    if (!/^[a-z]+_[0-9a-z]+$/.test(id)) throw new Error('bad blob id')
    return join(this.dir, id)
  }

  put(id: string, bytes: Uint8Array) {
    writeFileSync(this.path(id), bytes)
    this.total += bytes.byteLength
  }

  get(id: string) {
    try {
      return new Uint8Array(readFileSync(this.path(id)))
    } catch {
      return null
    }
  }

  delete(id: string) {
    try {
      this.total -= statSync(this.path(id)).size
      rmSync(this.path(id))
    } catch {}
  }

  get bytes() {
    return this.total
  }
}

export type S3Options = {
  bucket: string
  endpoint?: string
  accessKeyId: string
  secretAccessKey: string
  region?: string
}

export function s3Env(
  env: Record<string, string | undefined>,
): S3Options | null {
  if (env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY)
    return {
      bucket: env.S3_BUCKET,
      endpoint: env.S3_ENDPOINT,
      region: env.S3_REGION,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    }
  return null
}

export function s3Client<T>(o: S3Options): T {
  const Client = (
    globalThis as unknown as { Bun?: { S3Client: new (o: unknown) => T } }
  ).Bun?.S3Client
  if (!Client) throw new Error('The bucket store needs the Bun runtime.')
  return new Client(o)
}

class BucketBlobStore implements BlobStore {
  readonly bytes = 0
  private readonly client: {
    file: (key: string) => {
      write: (b: Uint8Array) => Promise<number>
      arrayBuffer: () => Promise<ArrayBuffer>
      exists: () => Promise<boolean>
      delete: () => Promise<void>
    }
  }

  constructor(o: S3Options) {
    this.client = s3Client<BucketBlobStore['client']>(o)
  }

  async put(id: string, bytes: Uint8Array) {
    await this.client.file(`uploads/${id}`).write(bytes)
  }

  async get(id: string) {
    const f = this.client.file(`uploads/${id}`)
    if (!(await f.exists())) return null
    return new Uint8Array(await f.arrayBuffer())
  }

  async delete(id: string) {
    await this.client.file(`uploads/${id}`).delete()
  }
}

export function blobStoreFromEnv(
  env: Record<string, string | undefined>,
  folder: string,
): BlobStore {
  const options = s3Env(env)
  return options ? new BucketBlobStore(options) : new DiskBlobStore(folder)
}
