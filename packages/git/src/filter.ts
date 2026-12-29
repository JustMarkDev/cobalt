import { readAll } from './receive'
import { concat, pkt } from './transfer'

const dec = new TextDecoder()
const enc = new TextEncoder()

type Packet =
  | { kind: 'line'; data: Uint8Array }
  | { kind: 'flush' | 'delimiter' | 'end' }

const special = { 0: 'flush', 1: 'delimiter', 2: 'end' } as const
const marks = { flush: '0000', delimiter: '0001', end: '0002' } as const

function packets(buf: Uint8Array): Array<Packet> | null {
  const out: Array<Packet> = []
  let at = 0
  while (at < buf.length) {
    const head = dec.decode(buf.subarray(at, at + 4))
    if (!/^[0-9a-f]{4}$/i.test(head)) return null
    const len = parseInt(head, 16)
    if (len === 0 || len === 1 || len === 2) {
      out.push({ kind: special[len] })
      at += 4
      continue
    }
    if (len < 4 || at + len > buf.length) return null
    out.push({ kind: 'line', data: buf.subarray(at + 4, at + len) })
    at += len
  }
  return out
}

const encode = (ps: ReadonlyArray<Packet>) =>
  concat(
    ps.map((p) =>
      p.kind === 'line' ? pkt(p.data) : enc.encode(marks[p.kind]),
    ),
  )

const textOf = (p: Packet) =>
  p.kind === 'line' ? dec.decode(p.data).replace(/\n$/, '') : null

const OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

export type RefSeen = (ref: string) => boolean

const shown = (name: string, sees: RefSeen) => {
  const ref = name.replace(/\^\{\}$/, '')
  if (ref === 'HEAD') return true
  return /^refs\/(heads|tags)\//.test(ref) && sees(ref)
}

const V0_REVEALING =
  /^(allow-tip-sha1-in-want|allow-reachable-sha1-in-want|filter)$/

const v0Caps = (caps: string) =>
  caps
    .split(' ')
    .filter((c) => c && !V0_REVEALING.test(c))
    .join(' ')

function v2Line(line: string): string | null {
  if (line.startsWith('fetch=')) {
    const kept = line
      .slice(6)
      .split(' ')
      .filter((w) => w === 'shallow' || w === 'wait-for-done')
    return kept.length ? `fetch=${kept.join(' ')}` : 'fetch'
  }
  return /^(version 2$|agent=|ls-refs|server-option$|object-format=)/.test(line)
    ? line
    : null
}

export function filterAdvertisement(
  buf: Uint8Array,
  sees: RefSeen,
): Uint8Array | null {
  const ps = packets(buf)
  if (!ps) return null
  const lines = ps.map(textOf)
  if (lines.includes('version 2'))
    return encode(
      ps.flatMap((p, i): Array<Packet> => {
        const line = lines[i]
        if (line === null || line.startsWith('#')) return [p]
        const kept = v2Line(line)
        return kept === null
          ? []
          : [{ kind: 'line', data: enc.encode(`${kept}\n`) }]
      }),
    )
  const out: Array<Packet> = []
  let caps: string | null = null
  let zero = '0'.repeat(40)
  const first = { placed: false }
  const place = (sha: string, name: string) => {
    const tail = first.placed || caps === null ? '' : `\0${caps}`
    first.placed = true
    out.push({ kind: 'line', data: enc.encode(`${sha} ${name}${tail}\n`) })
  }
  for (const [i, p] of ps.entries()) {
    const line = lines[i]
    if (line === null) {
      if (caps !== null && !first.placed) place(zero, 'capabilities^{}')
      out.push(p)
      continue
    }
    if (line.startsWith('#') || line === 'version 1') {
      out.push(p)
      continue
    }
    const nul = line.indexOf('\0')
    const ref = nul < 0 ? line : line.slice(0, nul)
    if (nul >= 0) caps = v0Caps(line.slice(nul + 1))
    const space = ref.indexOf(' ')
    const sha = ref.slice(0, space)
    const name = ref.slice(space + 1)
    if (!OID.test(sha)) {
      if (sha === 'shallow') continue
      return null
    }
    zero = '0'.repeat(sha.length)
    if (shown(name, sees)) place(sha, name)
  }
  return encode(out)
}

export function filterListing(
  buf: Uint8Array,
  sees: RefSeen,
): Uint8Array | null {
  const ps = packets(buf)
  if (!ps) return null
  return encode(
    ps.filter((p) => {
      const line = textOf(p)
      if (line === null) return true
      const name = line.split(' ')[1] ?? ''
      return shown(name, sees)
    }),
  )
}

export function visibleTips(
  advertisement: Uint8Array,
  sees: RefSeen,
): Set<string> | null {
  const ps = packets(advertisement)
  if (!ps) return null
  const out = new Set<string>()
  for (const p of ps) {
    const line = textOf(p)?.split('\0')[0]
    if (!line || line.startsWith('#')) continue
    const [sha = '', name = ''] = line.split(' ')
    if (OID.test(sha) && !/^0+$/.test(sha) && shown(name, sees)) out.add(sha)
  }
  return out
}

export type UploadRequest =
  | { kind: 'refs' }
  | { kind: 'fetch'; wants: Array<string> }
  | { kind: 'refused' }

export function readUploadRequest(buf: Uint8Array): UploadRequest {
  const ps = packets(buf)
  if (!ps) return { kind: 'refused' }
  const lines = ps.map(textOf).filter((l): l is string => l !== null)
  const commands = lines.filter((l) => l.startsWith('command='))
  if (commands.length > 1) return { kind: 'refused' }
  if (commands[0] === 'command=ls-refs') return { kind: 'refs' }
  if (commands.length && commands[0] !== 'command=fetch')
    return { kind: 'refused' }
  const wants: Array<string> = []
  for (const l of lines) {
    if (/^(want-ref|filter)\b/.test(l)) return { kind: 'refused' }
    if (!l.startsWith('want ')) continue
    const sha = l.slice(5).split(/[\s\0]/)[0] ?? ''
    if (!OID.test(sha)) return { kind: 'refused' }
    wants.push(sha)
  }
  return { kind: 'fetch', wants }
}

export const gitError = (message: string) => pkt(`ERR ${message}\n`)

export class TooLarge extends Error {}

export async function readBounded(
  stream: ReadableStream<Uint8Array>,
  max: number,
): Promise<Uint8Array> {
  let size = 0
  return readAll(
    stream.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, ctl) {
          size += chunk.length
          if (size > max) ctl.error(new TooLarge('too large'))
          else ctl.enqueue(chunk)
        },
      }),
    ),
  )
}
