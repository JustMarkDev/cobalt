import type { GitAdmin } from '@cobaltforge/git/admin'
import type { BlobStore } from '../uploads'
import type { LfsStore } from './lfs-store'
import type { ConvexCall } from './convex'

type Claimed = {
  sweeps: Array<{ id: string; kind: 'git' | 'blob' | 'lfs'; key: string }>
  measure: Array<string>
}

export type StoreDue = {
  git: number | null
  blob: number | null
  lfs: number | null
  measure: boolean
}

const MEASURE_DELAY_MS = 60_000

export type Tick = {
  deleted: number
  measured: number
  transferred: number
  failed: number
}

export class StoreWorker {
  private sinceEgress = Date.now()
  constructor(
    private readonly o: {
      call: ConvexCall
      secret: string
      git?: GitAdmin
      blobs?: BlobStore
      lfs?: LfsStore
      batch?: number
      onError?: (e: unknown) => void
    },
  ) {}

  async tick(): Promise<Tick> {
    const { call, secret, git, blobs, lfs } = this.o
    const kinds: Array<'git' | 'blob' | 'lfs'> = []
    if (git) kinds.push('git')
    if (blobs?.delete) kinds.push('blob')
    if (lfs) kinds.push('lfs')
    const claimed = (await call('storeWorker:claim', {
      secret,
      kinds,
      measure: git !== undefined,
      max: this.o.batch ?? 50,
    })) as Claimed
    const result: Tick = { deleted: 0, measured: 0, transferred: 0, failed: 0 }
    const done: Array<string> = []
    for (const s of claimed.sweeps) {
      try {
        if (s.kind === 'git') await git!.deleteStore(s.key)
        else if (s.kind === 'lfs') await lfs!.deleteAll(s.key)
        else await blobs!.delete!(s.key)
        done.push(s.id)
        result.deleted++
      } catch (e) {
        result.failed++
        this.o.onError?.(e)
      }
    }
    if (done.length) await call('storeWorker:done', { secret, ids: done })
    for (const storeId of claimed.measure) {
      try {
        await call('storeWorker:reportSize', {
          secret,
          storeId,
          bytes: await git!.size(storeId),
        })
        result.measured++
      } catch (e) {
        result.failed++
        this.o.onError?.(e)
      }
    }
    try {
      result.transferred = await this.egress()
    } catch (e) {
      result.failed++
      this.o.onError?.(e)
    }
    return result
  }

  dueAt(next: StoreDue, now: number): number | null {
    const { git, blobs, lfs } = this.o
    const at = [
      git ? next.git : null,
      blobs?.delete ? next.blob : null,
      lfs ? next.lfs : null,
      git && next.measure ? now + MEASURE_DELAY_MS : null,
    ].filter((x) => x !== null)
    return at.length ? Math.min(...at) : null
  }

  async drain() {
    for (;;) {
      const r = await this.tick()
      if (r.deleted + r.measured === 0 || r.failed > 0) return
      if (r.deleted + r.measured < (this.o.batch ?? 50)) return
    }
  }

  private async egress(): Promise<number> {
    const { call, secret, git } = this.o
    if (!git?.egress) return 0
    const since = this.sinceEgress
    const now = Date.now()
    let total = 0
    for (const { storeId, bytes } of await git.egress(since)) {
      if (!(bytes > 0)) continue
      await call('storeWorker:addTransfer', { secret, storeId, bytes })
      total += bytes
    }
    this.sinceEgress = now
    return total
  }
}
