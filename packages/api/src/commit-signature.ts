/**
 * SSH commit signatures (`git config gpg.format ssh`): the SSHSIG format of
 * OpenSSH's PROTOCOL.sshsig, checked against the public key it carries, and
 * that key matched to an account here by its fingerprint. OpenPGP signatures
 * (`gpg.format openpgp`, the default) are checked against the public key block
 * an account added, by the issuer fingerprint they carry.
 */
import { createHash, createPublicKey, verify } from 'node:crypto'
import { PgpError, parsePgpRing, parseSignature } from './pgp'
import type { PgpKey } from './pgp'

export type Verification =
  | { state: 'unsigned'; reason: null; signer: null; fingerprint: null }
  | {
      state: 'verified'
      reason: null
      signer: string
      fingerprint: string
    }
  | {
      state: 'unverified'
      reason:
        | 'malformed'
        | 'bad_signature'
        | 'unknown_key'
        | 'unsupported_key'
        | 'key_expired'
        | 'key_revoked'
      signer: null
      fingerprint: string | null
    }

const unsigned: Verification = {
  state: 'unsigned',
  reason: null,
  signer: null,
  fingerprint: null,
}

class Reader {
  at = 0
  constructor(readonly b: Uint8Array) {}
  u32() {
    if (this.at + 4 > this.b.length) throw new Error('short')
    const n =
      ((this.b[this.at] << 24) |
        (this.b[this.at + 1] << 16) |
        (this.b[this.at + 2] << 8) |
        this.b[this.at + 3]) >>>
      0
    this.at += 4
    return n
  }
  bytes() {
    const n = this.u32()
    if (this.at + n > this.b.length) throw new Error('short')
    const out = this.b.subarray(this.at, this.at + n)
    this.at += n
    return out
  }
  text() {
    return new TextDecoder().decode(this.bytes())
  }
}

const sshString = (data: Uint8Array) => {
  const out = new Uint8Array(4 + data.length)
  new DataView(out.buffer).setUint32(0, data.length)
  out.set(data, 4)
  return out
}
const enc = (s: string) => new TextEncoder().encode(s)
const b64url = (b: Uint8Array) => Buffer.from(b).toString('base64url')
/** An SSH mpint as unsigned big-endian bytes. */
const unsigned_ = (b: Uint8Array) => (b[0] === 0 ? b.subarray(1) : b)

/** OpenSSH's fingerprint of a public key blob: `SHA256:<base64, no padding>`. */
export const sshFingerprint = (blob: Uint8Array) =>
  `SHA256:${createHash('sha256').update(blob).digest('base64').replace(/=+$/, '')}`

/** A node KeyObject for an SSH public key blob, or null for types we do not check. */
function keyOf(blob: Uint8Array) {
  const r = new Reader(blob)
  const type = r.text()
  if (type === 'ssh-ed25519')
    return {
      type,
      key: createPublicKey({
        key: { kty: 'OKP', crv: 'Ed25519', x: b64url(r.bytes()) },
        format: 'jwk',
      }),
    }
  if (type === 'ssh-rsa') {
    const e = unsigned_(r.bytes())
    const n = unsigned_(r.bytes())
    return {
      type,
      key: createPublicKey({
        key: { kty: 'RSA', e: b64url(e), n: b64url(n) },
        format: 'jwk',
      }),
    }
  }
  const ec = /^ecdsa-sha2-nistp(256|384|521)$/.exec(type)
  if (ec) {
    r.text()
    const q = r.bytes()
    const size = (q.length - 1) / 2
    return {
      type,
      key: createPublicKey({
        key: {
          kty: 'EC',
          crv: `P-${ec[1]}`,
          x: b64url(q.subarray(1, 1 + size)),
          y: b64url(q.subarray(1 + size)),
        },
        format: 'jwk',
      }),
    }
  }
  return null
}

/** An SSH ECDSA signature (two mpints) as the DER node expects. */
function ecdsaDer(sig: Uint8Array) {
  const r = new Reader(sig)
  const int = (x: Uint8Array) => {
    let v = unsigned_(x)
    if (v[0] & 0x80) v = Uint8Array.from([0, ...v])
    return Uint8Array.from([0x02, v.length, ...v])
  }
  const body = Uint8Array.from([...int(r.bytes()), ...int(r.bytes())])
  return Uint8Array.from([0x30, body.length, ...body])
}

export type PgpLookup = (
  fingerprint: string,
) => Promise<{ handle: string; key: string } | null>

const HASHES: Record<number, string> = {
  8: 'sha256',
  9: 'sha384',
  10: 'sha512',
  11: 'sha224',
}

const unpad = (b: Uint8Array, size: number) => {
  if (b.length > size) return null
  const out = new Uint8Array(size)
  out.set(b, size - b.length)
  return out
}

function pgpVerifies(
  key: PgpKey,
  sig: ReturnType<typeof parseSignature>,
  payload: string,
  hash: string,
) {
  const m = key.material
  if (!m) return null
  const trailer = new Uint8Array(6)
  trailer[0] = 4
  trailer[1] = 0xff
  new DataView(trailer.buffer).setUint32(2, sig.header.length)
  const signed = Buffer.concat([
    Buffer.from(payload, 'utf8'),
    sig.header,
    trailer,
  ])
  if (m.kind === 'rsa') {
    if (sig.pubAlgo !== 1 && sig.pubAlgo !== 3) return false
    const size = m.n.length
    const s = unpad(sig.mpis[0] ?? new Uint8Array(), size)
    if (!s) return false
    return verify(
      hash,
      signed,
      createPublicKey({
        key: { kty: 'RSA', n: b64url(m.n), e: b64url(m.e) },
        format: 'jwk',
      }),
      s,
    )
  }
  if (sig.mpis.length !== 2) return false
  if (m.kind === 'eddsa') {
    if (sig.pubAlgo !== 22) return false
    const r = unpad(sig.mpis[0], 32)
    const s = unpad(sig.mpis[1], 32)
    if (!r || !s) return false
    const digest = createHash(hash).update(signed).digest()
    return verify(
      null,
      digest,
      createPublicKey({
        key: { kty: 'OKP', crv: 'Ed25519', x: b64url(m.point) },
        format: 'jwk',
      }),
      Buffer.concat([r, s]),
    )
  }
  if (sig.pubAlgo !== 19) return false
  const size = (m.point.length - 1) / 2
  const der = ecdsaDer(
    Uint8Array.from([...sshString(sig.mpis[0]), ...sshString(sig.mpis[1])]),
  )
  return verify(
    hash,
    signed,
    createPublicKey({
      key: {
        kty: 'EC',
        crv: m.curve,
        x: b64url(m.point.subarray(1, 1 + size)),
        y: b64url(m.point.subarray(1 + size)),
      },
      format: 'jwk',
    }),
    der,
  )
}

async function verifyPgp(
  armored: string,
  payload: string,
  lookup: PgpLookup | undefined,
): Promise<Verification> {
  const fail = (
    reason: Exclude<Verification['reason'], null>,
    fingerprint: string | null = null,
  ): Verification => ({
    state: 'unverified',
    reason,
    signer: null,
    fingerprint,
  })
  let sig: ReturnType<typeof parseSignature>
  try {
    sig = parseSignature(armored)
  } catch {
    return fail('malformed')
  }
  const hash = HASHES[sig.hashAlgo]
  if (sig.type !== 0x00 && sig.type !== 0x01) return fail('malformed')
  if (!hash) return fail('unsupported_key', sig.issuerFingerprint)
  const issuer = sig.issuerFingerprint
  if (!issuer || !lookup) return fail('unknown_key', issuer)
  const held = await lookup(issuer)
  if (!held) return fail('unknown_key', issuer)
  try {
    const key = parsePgpRing(held.key).keys.find(
      (k) => k.fingerprint === issuer,
    )
    if (!key?.canSign || !key.material) return fail('unsupported_key', issuer)
    if (!pgpVerifies(key, sig, payload, hash))
      return fail('bad_signature', issuer)
    if (key.revoked) return fail('key_revoked', issuer)
    if (sig.created !== null) {
      if (sig.created < key.created) return fail('bad_signature', issuer)
      if (key.expires !== null && sig.created >= key.expires)
        return fail('key_expired', issuer)
    }
  } catch (e) {
    return fail(e instanceof PgpError ? 'malformed' : 'bad_signature', issuer)
  }
  return {
    state: 'verified',
    reason: null,
    signer: held.handle,
    fingerprint: issuer,
  }
}

/**
 * Check a commit's signature over its payload, and name the account that
 * holds the key. `ownerOf` maps an SSH key fingerprint to a handle, and
 * `pgpKey` an OpenPGP (sub)key fingerprint to the handle and public key block.
 */
export async function verifyCommit(
  signature: string | undefined,
  payload: string | undefined,
  ownerOf: (fingerprint: string) => Promise<string | null>,
  pgpKey?: PgpLookup,
): Promise<Verification> {
  if (!signature || payload === undefined) return unsigned
  if (signature.includes('BEGIN PGP SIGNATURE'))
    return verifyPgp(signature, payload, pgpKey)
  const m =
    /-----BEGIN SSH SIGNATURE-----([\s\S]+?)-----END SSH SIGNATURE-----/.exec(
      signature,
    )
  const bad = (
    reason: Exclude<Verification['reason'], null>,
    fingerprint: string | null = null,
  ): Verification => ({
    state: 'unverified',
    reason,
    signer: null,
    fingerprint,
  })
  if (!m) return bad('malformed')
  let fingerprint: string | null = null
  try {
    const blob = Uint8Array.from(
      Buffer.from(m[1].replace(/\s+/g, ''), 'base64'),
    )
    const r = new Reader(blob)
    const magic = new TextDecoder().decode(blob.subarray(0, 6))
    r.at = 6
    if (magic !== 'SSHSIG' || r.u32() !== 1) return bad('malformed')
    const publicKey = r.bytes()
    const namespace = r.text()
    const reserved = r.bytes()
    const hashAlg = r.text()
    const sigBlob = r.bytes()
    fingerprint = sshFingerprint(publicKey)
    if (namespace !== 'git' || (hashAlg !== 'sha512' && hashAlg !== 'sha256'))
      return bad('malformed', fingerprint)
    const k = keyOf(publicKey)
    if (!k) return bad('unsupported_key', fingerprint)
    const digest = createHash(hashAlg).update(payload).digest()
    const signed = Uint8Array.from([
      ...enc('SSHSIG'),
      ...sshString(enc(namespace)),
      ...sshString(reserved),
      ...sshString(enc(hashAlg)),
      ...sshString(digest),
    ])
    const s = new Reader(sigBlob)
    const sigType = s.text()
    const raw = s.bytes()
    const ok =
      k.type === 'ssh-ed25519'
        ? verify(null, signed, k.key, raw)
        : k.type === 'ssh-rsa'
          ? verify(
              sigType === 'rsa-sha2-256' ? 'sha256' : 'sha512',
              signed,
              k.key,
              raw,
            )
          : verify(
              k.type.endsWith('256')
                ? 'sha256'
                : k.type.endsWith('384')
                  ? 'sha384'
                  : 'sha512',
              signed,
              k.key,
              ecdsaDer(raw),
            )
    if (!ok) return bad('bad_signature', fingerprint)
  } catch {
    return bad('malformed', fingerprint)
  }
  const signer = await ownerOf(fingerprint)
  if (!signer) return bad('unknown_key', fingerprint)
  return { state: 'verified', reason: null, signer, fingerprint }
}

/** The words a person reads for a verification state. */
export const REASONS: Record<Exclude<Verification['reason'], null>, string> = {
  malformed: 'The signature could not be read.',
  bad_signature: 'The signature does not match the commit.',
  unknown_key: 'Signed with a key no account here has added.',
  unsupported_key: 'Signed with a kind of key that is not checked.',
  key_expired: 'The key had expired when the commit was signed.',
  key_revoked: 'The key has been revoked.',
}
