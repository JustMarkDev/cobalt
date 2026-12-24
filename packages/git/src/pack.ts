import { createInflate } from 'node:zlib'
import type { Inflate } from 'node:zlib'

export type PackLimits = {
  maxObjectBytes: number
  maxPackBytes: number
}

export type PackFinding =
  | {
      kind: 'object_too_large'
      type: string
      size: number
      limit: number
    }
  | { kind: 'pack_too_large'; bytes: number; limit: number }
  | { kind: 'malformed'; reason: string }

export type PackStats = {
  objects: number
  packBytes: number
  largest: number
}

const dec = new TextDecoder()
const EMPTY = new Uint8Array(0)
const TYPES = ['', 'commit', 'tree', 'blob', 'tag', '', 'delta', 'delta']

type State =
  | 'commands'
  | 'options'
  | 'magic'
  | 'header'
  | 'object'
  | 'trailer'
  | 'done'

type Current = {
  type: number
  declared: number
  inflate: Inflate
  used: number
  out: number
  head: Array<number>
  needsResult: boolean
  failed: string | null
  ended: boolean
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length)
  out.set(a, 0)
  out.set(b, a.length)
  return out
}

function deltaResult(head: ReadonlyArray<number>): number | null {
  let at = 0
  const varint = (): number | null => {
    let n = 0
    let shift = 0
    for (;;) {
      if (at >= head.length) return null
      const b = head[at++]
      n += (b & 0x7f) * 2 ** shift
      if (!(b & 0x80)) return n
      shift += 7
      if (shift > 56) return null
    }
  }
  if (varint() === null) return null
  return varint()
}

export class PackScanner {
  private buf: Uint8Array = EMPTY
  private state: State = 'commands'
  private fed = 0
  private packStart = -1
  private hash = 20
  private pushOptions = false
  private first = true
  private left = 0
  private cur: Current | null = null
  private found: PackFinding | null = null
  private sawPack = false
  readonly updates: Array<{ before: string; after: string; ref: string }> = []
  sideband = false
  readonly stats: PackStats = { objects: 0, packBytes: 0, largest: 0 }

  constructor(private readonly limits: PackLimits) {}

  get finding(): PackFinding | null {
    return this.found
  }

  private get inflatingNow(): boolean {
    return this.cur !== null
  }

  get complete(): boolean {
    if (this.found) return false
    if (this.state === 'done') return true
    return (
      this.state === 'magic' && this.updates.every((u) => /^0+$/.test(u.after))
    )
  }

  get hasPack(): boolean {
    return this.sawPack
  }

  private fail(f: PackFinding): void {
    if (!this.found) this.found = f
    this.cur?.inflate.destroy()
    this.cur = null
    this.buf = EMPTY
  }

  async push(chunk: Uint8Array): Promise<PackFinding | null> {
    if (this.found) return this.found
    this.fed += chunk.length
    this.buf = this.buf.length ? concat(this.buf, chunk) : chunk
    await this.run()
    if (!this.finding && this.packStart >= 0) {
      const bytes = this.fed - this.packStart
      this.stats.packBytes = bytes
      if (bytes > this.limits.maxPackBytes)
        this.fail({
          kind: 'pack_too_large',
          bytes,
          limit: this.limits.maxPackBytes,
        })
    }
    return this.found
  }

  end(): PackFinding | null {
    if (this.found) return this.found
    const inside =
      this.state === 'header' ||
      this.state === 'object' ||
      this.state === 'trailer'
    if (this.sawPack && inside)
      this.fail({ kind: 'malformed', reason: 'The pack ends too soon.' })
    this.cur?.inflate.destroy()
    this.cur = null
    return this.found
  }

  private async run(): Promise<void> {
    for (;;) {
      if (this.found) return
      if (this.cur) {
        const rest = await this.inflating(this.buf)
        this.buf = rest
        if (this.inflatingNow) return
        continue
      }
      if (!this.advance()) return
    }
  }

  private advance(): boolean {
    const b = this.buf
    switch (this.state) {
      case 'commands':
      case 'options': {
        if (b.length < 4) return false
        const len = parseInt(dec.decode(b.subarray(0, 4)), 16)
        if (Number.isNaN(len) || len === 2 || len === 3) {
          if (this.state === 'options') return this.expectPack()
          this.fail({ kind: 'malformed', reason: 'The push is not git.' })
          return false
        }
        if (len === 0) {
          this.buf = b.subarray(4)
          if (this.state === 'commands' && this.pushOptions) {
            this.state = 'options'
            this.pushOptions = false
          } else this.state = 'magic'
          return true
        }
        if (b.length < len) return false
        if (this.state === 'commands') {
          const text = dec.decode(b.subarray(4, len))
          const m = /^([0-9a-f]{40,64}) ([0-9a-f]{40,64}) ([^\0\n]+)/.exec(text)
          if (m) this.updates.push({ before: m[1], after: m[2], ref: m[3] })
          if (this.first) {
            this.first = false
            const caps = text.split('\0')[1] ?? ''
            for (const c of caps.trim().split(/\s+/)) {
              if (c === 'push-options') this.pushOptions = true
              if (c === 'object-format=sha256') this.hash = 32
              if (c === 'side-band-64k' || c === 'side-band')
                this.sideband = true
            }
          }
        }
        this.buf = b.subarray(len)
        return true
      }
      case 'magic':
        return this.expectPack()
      case 'header': {
        if (b.length < 12) return false
        const version = (b[4] << 24) | (b[5] << 16) | (b[6] << 8) | b[7]
        if (version !== 2 && version !== 3) {
          this.fail({
            kind: 'malformed',
            reason: 'Not a pack version git knows.',
          })
          return false
        }
        this.left = b[8] * 2 ** 24 + ((b[9] << 16) | (b[10] << 8) | b[11])
        this.buf = b.subarray(12)
        this.state = this.left > 0 ? 'object' : 'trailer'
        return true
      }
      case 'object':
        return this.objectHeader()
      case 'trailer': {
        if (b.length < this.hash) return false
        this.buf = b.subarray(this.hash)
        this.state = 'done'
        return true
      }
      case 'done':
        this.buf = EMPTY
        return false
    }
  }

  private expectPack(): boolean {
    const b = this.buf
    if (b.length < 4) return false
    if (dec.decode(b.subarray(0, 4)) !== 'PACK') {
      this.fail({ kind: 'malformed', reason: 'The pack does not start.' })
      return false
    }
    this.packStart = this.fed - b.length
    this.sawPack = true
    this.state = 'header'
    return true
  }

  private objectHeader(): boolean {
    const b = this.buf
    if (b.length === 0) return false
    let at = 0
    let byte = b[at++]
    const type = (byte >> 4) & 7
    let size = byte & 15
    let shift = 4
    while (byte & 0x80) {
      if (at >= b.length) return false
      if (shift > 56) {
        this.fail({ kind: 'malformed', reason: 'An object size is too long.' })
        return false
      }
      byte = b[at++]
      size += (byte & 0x7f) * 2 ** shift
      shift += 7
    }
    if (type === 0 || type === 5) {
      this.fail({ kind: 'malformed', reason: 'An object has no type.' })
      return false
    }
    if (type === 6) {
      for (;;) {
        if (at >= b.length) return false
        if (!(b[at++] & 0x80)) break
        if (at > 12) {
          this.fail({
            kind: 'malformed',
            reason: 'A delta offset is too long.',
          })
          return false
        }
      }
    } else if (type === 7) {
      if (b.length - at < this.hash) return false
      at += this.hash
    }
    const name = TYPES[type]
    if (size > this.limits.maxObjectBytes) {
      this.fail({
        kind: 'object_too_large',
        type: name,
        size,
        limit: this.limits.maxObjectBytes,
      })
      return false
    }
    this.buf = b.subarray(at)
    const inflate = createInflate()
    const cur: Current = {
      type,
      declared: size,
      inflate,
      used: 0,
      out: 0,
      head: [],
      needsResult: type === 6 || type === 7,
      failed: null,
      ended: false,
    }
    inflate.on('data', (d: Buffer) => {
      cur.out += d.length
      if (cur.out > cur.declared)
        cur.failed ??= 'An object is bigger than it says.'
      if (cur.needsResult && cur.head.length < 24)
        for (let i = 0; i < d.length && cur.head.length < 24; i++)
          cur.head.push(d[i])
    })
    inflate.on('error', (e: Error) => {
      cur.failed ??= `An object does not inflate: ${e.message}.`
    })
    this.cur = cur
    return true
  }

  private async inflating(data: Uint8Array): Promise<Uint8Array> {
    const cur = this.cur!
    if (data.length === 0) return EMPTY
    const before = cur.inflate.bytesWritten
    await new Promise<void>((resolve) => {
      const done = () => {
        cur.inflate.off('error', done)
        resolve()
      }
      cur.inflate.once('error', done)
      cur.inflate.write(data, done)
    })
    if (cur.failed) {
      this.fail({ kind: 'malformed', reason: cur.failed })
      return EMPTY
    }
    const took = cur.inflate.bytesWritten - before
    cur.used += took
    if (cur.needsResult && cur.head.length >= 2) {
      const made = deltaResult(cur.head)
      if (made !== null && made > this.limits.maxObjectBytes) {
        this.fail({
          kind: 'object_too_large',
          type: 'delta',
          size: made,
          limit: this.limits.maxObjectBytes,
        })
        return EMPTY
      }
    }
    if (took < data.length) {
      return this.finishObject(data.subarray(took))
    }
    return EMPTY
  }

  private finishObject(rest: Uint8Array): Uint8Array {
    const cur = this.cur!
    if (!cur.needsResult && cur.out !== cur.declared) {
      this.fail({
        kind: 'malformed',
        reason: 'An object is not the size it says.',
      })
      return EMPTY
    }
    const made = cur.needsResult ? (deltaResult(cur.head) ?? cur.out) : cur.out
    if (made > this.stats.largest) this.stats.largest = made
    this.stats.objects++
    cur.inflate.destroy()
    this.cur = null
    this.left--
    this.state = this.left > 0 ? 'object' : 'trailer'
    return rest
  }
}
