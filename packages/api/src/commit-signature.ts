/**
 * SSH commit signatures (`git config gpg.format ssh`): the SSHSIG format of
 * OpenSSH's PROTOCOL.sshsig, checked against the public key it carries, and
 * that key matched to an account here by its fingerprint. OpenPGP signatures
 * are recognised but not checked yet.
 */
import { createHash, createPublicKey, verify } from 'node:crypto'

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
        | 'gpg_not_checked'
        | 'malformed'
        | 'bad_signature'
        | 'unknown_key'
        | 'unsupported_key'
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

/**
 * Check a commit's signature over its payload, and name the account that
 * holds the key. `ownerOf` maps a key fingerprint to a handle.
 */
export async function verifyCommit(
  signature: string | undefined,
  payload: string | undefined,
  ownerOf: (fingerprint: string) => Promise<string | null>,
): Promise<Verification> {
  if (!signature || payload === undefined) return unsigned
  if (signature.includes('BEGIN PGP SIGNATURE'))
    return {
      state: 'unverified',
      reason: 'gpg_not_checked',
      signer: null,
      fingerprint: null,
    }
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
  gpg_not_checked: 'Signed with OpenPGP, which is not checked yet.',
  malformed: 'The signature could not be read.',
  bad_signature: 'The signature does not match the commit.',
  unknown_key: 'Signed with an SSH key no account here has added.',
  unsupported_key: 'Signed with a kind of key that is not checked.',
}
