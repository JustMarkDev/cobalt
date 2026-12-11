import { sha1 } from '@noble/hashes/legacy.js'
import { bytesToHex } from '@noble/hashes/utils.js'

export type PgpMaterial =
  | { kind: 'rsa'; n: Uint8Array; e: Uint8Array }
  | { kind: 'eddsa'; point: Uint8Array }
  | { kind: 'ecdsa'; curve: 'P-256' | 'P-384' | 'P-521'; point: Uint8Array }

export type PgpKey = {
  fingerprint: string
  keyId: string
  created: number
  expires: number | null
  revoked: boolean
  canSign: boolean
  primary: boolean
  material: PgpMaterial | null
}

export type PgpRing = {
  keys: Array<PgpKey>
  emails: Array<string>
}

export type PgpSignature = {
  type: number
  pubAlgo: number
  hashAlgo: number
  header: Uint8Array
  created: number | null
  issuerFingerprint: string | null
  issuerKeyId: string | null
  left16: Uint8Array
  mpis: Array<Uint8Array>
}

export const MAX_PGP_BYTES = 16_000

const PUBLIC_BEGIN = '-----BEGIN PGP PUBLIC KEY BLOCK-----'
const SIGNATURE_BEGIN = '-----BEGIN PGP SIGNATURE-----'

const OIDS: Array<[string, 'ed25519' | 'P-256' | 'P-384' | 'P-521']> = [
  ['2b06010401da470f01', 'ed25519'],
  ['2a8648ce3d030107', 'P-256'],
  ['2b81040022', 'P-384'],
  ['2b81040023', 'P-521'],
]

export class PgpError extends Error {}

const bad = (m: string): never => {
  throw new PgpError(m)
}

export function isPgpPublicKey(text: string) {
  return text.trimStart().startsWith(PUBLIC_BEGIN)
}

export function dearmor(text: string, begin: string): Uint8Array {
  const start = text.indexOf(begin)
  if (start < 0) return bad('Not an armored OpenPGP block.')
  const lines = text.slice(start + begin.length).split(/\r?\n/)
  let i = 0
  while (i < lines.length && lines[i].trim() !== '') i++
  const body: Array<string> = []
  for (i++; i < lines.length; i++) {
    const line = lines[i].trim()
    if (line.startsWith('=') || line.startsWith('-----')) break
    body.push(line)
  }
  const joined = body.join('')
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(joined) || joined.length === 0)
    return bad('The armor is not valid base64.')
  const bin = atob(joined)
  const out = new Uint8Array(bin.length)
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k)
  return out
}

type Packet = { tag: number; body: Uint8Array }

function packetsOf(data: Uint8Array): Array<Packet> {
  const out: Array<Packet> = []
  let at = 0
  while (at < data.length) {
    const first = data[at++]
    if (!(first & 0x80)) return bad('Malformed packet header.')
    let tag: number
    let len: number
    if (first & 0x40) {
      tag = first & 0x3f
      if (at >= data.length) return bad('Truncated packet.')
      const b = data[at++]
      if (b < 192) len = b
      else if (b < 224) len = ((b - 192) << 8) + (data[at++] ?? 0) + 192
      else if (b === 255) {
        len =
          ((data[at] << 24) |
            (data[at + 1] << 16) |
            (data[at + 2] << 8) |
            data[at + 3]) >>>
          0
        at += 4
      } else return bad('Partial-length packets are not supported.')
    } else {
      tag = (first >> 2) & 0x0f
      const kind = first & 3
      if (kind === 0) len = data[at++]
      else if (kind === 1) {
        len = (data[at] << 8) | data[at + 1]
        at += 2
      } else if (kind === 2) {
        len =
          ((data[at] << 24) |
            (data[at + 1] << 16) |
            (data[at + 2] << 8) |
            data[at + 3]) >>>
          0
        at += 4
      } else return bad('Indeterminate packet length.')
    }
    if (!(len >= 0) || at + len > data.length) return bad('Truncated packet.')
    out.push({ tag, body: data.subarray(at, at + len) })
    at += len
  }
  return out
}

class Cursor {
  at = 0
  constructor(readonly b: Uint8Array) {}
  u8() {
    if (this.at >= this.b.length) return bad('Truncated packet.')
    return this.b[this.at++]
  }
  u16() {
    return (this.u8() << 8) | this.u8()
  }
  u32() {
    return (this.u16() * 65536 + this.u16()) >>> 0
  }
  take(n: number) {
    if (this.at + n > this.b.length) return bad('Truncated packet.')
    const out = this.b.subarray(this.at, this.at + n)
    this.at += n
    return out
  }
  mpi() {
    const bits = this.u16()
    return this.take(Math.ceil(bits / 8))
  }
  rest() {
    return this.b.subarray(this.at)
  }
}

const hex = (b: Uint8Array) => bytesToHex(b)

function materialOf(algo: number, c: Cursor): PgpMaterial | null {
  if (algo === 1 || algo === 3) {
    const n = c.mpi()
    const e = c.mpi()
    return { kind: 'rsa', n, e }
  }
  if (algo === 22 || algo === 19) {
    const oid = hex(c.take(c.u8()))
    const q = c.mpi()
    const curve = OIDS.find(([o]) => o === oid)?.[1]
    if (algo === 22 && curve === 'ed25519' && q.length === 33 && q[0] === 0x40)
      return { kind: 'eddsa', point: q.subarray(1) }
    if (
      algo === 19 &&
      (curve === 'P-256' || curve === 'P-384' || curve === 'P-521')
    )
      return { kind: 'ecdsa', curve, point: q }
  }
  return null
}

function keyOf(body: Uint8Array, primary: boolean): PgpKey {
  const c = new Cursor(body)
  const version = c.u8()
  if (version !== 4) return bad('Only version 4 OpenPGP keys are supported.')
  const created = c.u32()
  const algo = c.u8()
  let material: PgpMaterial | null = null
  try {
    material = materialOf(algo, c)
  } catch {
    material = null
  }
  const framed = new Uint8Array(3 + body.length)
  framed[0] = 0x99
  framed[1] = body.length >> 8
  framed[2] = body.length & 0xff
  framed.set(body, 3)
  const fingerprint = hex(sha1(framed)).toUpperCase()
  return {
    fingerprint,
    keyId: fingerprint.slice(-16),
    created,
    expires: null,
    revoked: false,
    canSign: false,
    primary,
    material,
  }
}

type Subpacket = { type: number; body: Uint8Array }

function subpacketsOf(area: Uint8Array): Array<Subpacket> {
  const out: Array<Subpacket> = []
  let at = 0
  while (at < area.length) {
    let len = area[at++]
    if (len >= 192 && len < 255) len = ((len - 192) << 8) + area[at++] + 192
    else if (len === 255) {
      len =
        ((area[at] << 24) |
          (area[at + 1] << 16) |
          (area[at + 2] << 8) |
          area[at + 3]) >>>
        0
      at += 4
    }
    if (len < 1 || at + len > area.length) return bad('Malformed signature.')
    out.push({ type: area[at] & 0x7f, body: area.subarray(at + 1, at + len) })
    at += len
  }
  return out
}

const u32of = (b: Uint8Array) =>
  ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0

export function parseSignaturePacket(body: Uint8Array): PgpSignature {
  const c = new Cursor(body)
  const version = c.u8()
  if (version !== 4) return bad('Only version 4 signatures are supported.')
  const type = c.u8()
  const pubAlgo = c.u8()
  const hashAlgo = c.u8()
  const hashedLen = c.u16()
  const hashed = c.take(hashedLen)
  const unhashed = c.take(c.u16())
  const left16 = c.take(2)
  const header = body.subarray(0, 6 + hashedLen)
  const mpis: Array<Uint8Array> = []
  const rest = new Cursor(c.rest())
  while (rest.at < rest.b.length) mpis.push(rest.mpi())
  let created: number | null = null
  let issuerFingerprint: string | null = null
  let issuerKeyId: string | null = null
  for (const s of subpacketsOf(hashed)) {
    if (s.type === 2 && s.body.length === 4) created = u32of(s.body)
    if (s.type === 33 && s.body.length === 21 && s.body[0] === 4)
      issuerFingerprint = hex(s.body.subarray(1)).toUpperCase()
    if (s.type === 16 && s.body.length === 8)
      issuerKeyId = hex(s.body).toUpperCase()
  }
  for (const s of subpacketsOf(unhashed))
    if (s.type === 16 && s.body.length === 8 && !issuerKeyId)
      issuerKeyId = hex(s.body).toUpperCase()
  return {
    type,
    pubAlgo,
    hashAlgo,
    header,
    created,
    issuerFingerprint,
    issuerKeyId,
    left16,
    mpis,
  }
}

export function parseSignature(armored: string): PgpSignature {
  const packets = packetsOf(dearmor(armored, SIGNATURE_BEGIN))
  const p = packets.find((x) => x.tag === 2)
  if (!p) return bad('No signature in the block.')
  return parseSignaturePacket(p.body)
}

type Binding = {
  at: number
  flags: number | null
  expires: number | null
}

const newer = (a: Binding | undefined, b: Binding) =>
  !a || b.at >= a.at ? b : a

/** The keys of an armored public key block, with what their own signatures say. */
export function parsePgpRing(armored: string): PgpRing {
  const packets = packetsOf(dearmor(armored, PUBLIC_BEGIN))
  if (packets.length === 0 || packets[0].tag !== 6)
    return bad('The block does not start with a public key.')
  const keys: Array<PgpKey> = [keyOf(packets[0].body, true)]
  const bindings = new Map<PgpKey, Binding>()
  const emails: Array<string> = []
  let current = keys[0]
  for (const p of packets.slice(1)) {
    if (p.tag === 14) {
      current = keyOf(p.body, false)
      keys.push(current)
    } else if (p.tag === 13) {
      const m = /<([^<>\s]+@[^<>\s]+)>/.exec(new TextDecoder().decode(p.body))
      if (m) emails.push(m[1].toLowerCase())
    } else if (p.tag === 2) {
      let s: PgpSignature
      try {
        s = parseSignaturePacket(p.body)
      } catch {
        continue
      }
      if (s.type === 0x20 && current.primary) current.revoked = true
      else if (s.type === 0x28 && !current.primary) current.revoked = true
      else if (
        (s.type === 0x18 && !current.primary) ||
        (s.type >= 0x10 && s.type <= 0x13 && current.primary) ||
        (s.type === 0x1f && current.primary)
      ) {
        const hashedLen = (s.header[4] << 8) | s.header[5]
        const area = s.header.subarray(6, 6 + hashedLen)
        let flags: number | null = null
        let expires: number | null = null
        try {
          for (const sp of subpacketsOf(area)) {
            if (sp.type === 27 && sp.body.length > 0) flags = sp.body[0]
            if (sp.type === 9 && sp.body.length === 4) expires = u32of(sp.body)
          }
        } catch {
          continue
        }
        bindings.set(
          current,
          newer(bindings.get(current), {
            at: s.created ?? 0,
            flags,
            expires,
          }),
        )
      }
    }
  }
  for (const k of keys) {
    const b = bindings.get(k)
    if (b?.expires) k.expires = k.created + b.expires
    if (k.primary) k.canSign = b?.flags == null ? true : (b.flags & 0x02) !== 0
    else k.canSign = b?.flags != null && (b.flags & 0x02) !== 0
  }
  return { keys, emails: [...new Set(emails)] }
}

export type ParsedPgp = {
  type: 'pgp'
  key: string
  fingerprint: string
  signing: Array<string>
}

/** Checks an armored public key block a person pasted, or refuses with a reason they can act on. */
export function parsePgpKey(
  text: string,
  fail: (m: string) => never,
): ParsedPgp {
  const armored = text.trim()
  if (/PRIVATE KEY BLOCK/.test(armored))
    fail(
      'That is a private key. Export the public one: gpg --armor --export <id>.',
    )
  if (armored.length > MAX_PGP_BYTES)
    fail(`The key block is longer than ${MAX_PGP_BYTES} characters.`)
  if (!isPgpPublicKey(armored))
    fail('Paste the armored public key, starting with ' + PUBLIC_BEGIN + '.')
  let ring: PgpRing
  try {
    ring = parsePgpRing(armored)
  } catch (e) {
    return fail(
      e instanceof PgpError ? e.message : 'The key could not be read.',
    )
  }
  const primary = ring.keys[0]
  if (primary.revoked) fail('That key has been revoked.')
  const signing = ring.keys.filter(
    (k) => k.canSign && !k.revoked && k.material !== null,
  )
  if (!signing.length)
    fail(
      'That key cannot sign commits, or uses an algorithm that is not supported (RSA, Ed25519 and NIST P-256, P-384 and P-521 are).',
    )
  for (const k of signing)
    if (k.material?.kind === 'rsa' && k.material.n.length * 8 < 2000)
      fail('RSA keys need at least 2048 bits. Use Ed25519.')
  return {
    type: 'pgp',
    key: armored,
    fingerprint: primary.fingerprint,
    signing: signing.map((k) => k.fingerprint),
  }
}
