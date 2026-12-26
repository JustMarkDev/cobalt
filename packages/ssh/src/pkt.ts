import { concat, pkt as pktOf } from '@cobaltforge/git/transfer'
export { concat, pktOf }

export type Pkt =
  | { kind: 'flush'; raw: Uint8Array }
  | { kind: 'delim'; raw: Uint8Array }
  | { kind: 'end'; raw: Uint8Array }
  | { kind: 'data'; raw: Uint8Array; text: string }

const dec = new TextDecoder()

export class PktReader {
  private buf: Uint8Array = new Uint8Array(0)
  private readonly it: AsyncIterator<Uint8Array>
  private over = false

  constructor(input: AsyncIterable<Uint8Array>) {
    this.it = input[Symbol.asyncIterator]()
  }

  private async more(): Promise<boolean> {
    if (this.over) return false
    const r = await this.it.next()
    if (r.done) {
      this.over = true
      return false
    }
    this.buf = this.buf.length ? concat([this.buf, r.value]) : r.value
    return true
  }

  async next(): Promise<Pkt | null> {
    while (this.buf.length < 4) if (!(await this.more())) return null
    const len = parseInt(dec.decode(this.buf.subarray(0, 4)), 16)
    if (Number.isNaN(len) || len === 3)
      throw new Error('The client did not speak git.')
    if (len <= 2) {
      const raw = this.buf.subarray(0, 4)
      this.buf = this.buf.subarray(4)
      return { kind: len === 0 ? 'flush' : len === 1 ? 'delim' : 'end', raw }
    }
    while (this.buf.length < len) if (!(await this.more())) return null
    const raw = this.buf.subarray(0, len)
    this.buf = this.buf.subarray(len)
    return { kind: 'data', raw, text: dec.decode(raw.subarray(4)) }
  }
}
