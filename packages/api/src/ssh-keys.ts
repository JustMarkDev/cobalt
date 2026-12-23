import { sha256 } from '@noble/hashes/sha2.js'
import { isPgpPublicKey, parsePgpKey } from './pgp'

/**
 * SSH public keys, shared by both stores. A key is the one line from
 * `~/.ssh/id_ed25519.pub`: type, base64 blob, optional comment. The blob is
 * read only far enough to check that it is what the line says it is, and
 * how long an RSA modulus is; the fingerprint is OpenSSH's
 * `SHA256:<base64 of the blob's hash>`.
 */

export const sshKeyTypes = [
  'ssh-ed25519',
  'sk-ssh-ed25519@openssh.com',
  'ecdsa-sha2-nistp256',
  'ecdsa-sha2-nistp384',
  'ecdsa-sha2-nistp521',
  'sk-ecdsa-sha2-nistp256@openssh.com',
  'ssh-rsa',
] as const
export type SshKeyType = (typeof sshKeyTypes)[number]

export const keyTypes = [...sshKeyTypes, 'pgp'] as const
export type KeyType = (typeof keyTypes)[number]

export const MAX_SSH_KEYS = 50
const MIN_RSA_BITS = 2048

export type ParsedKey = {
  type: KeyType
  /** `type blob`, without the comment; the armored block for OpenPGP */
  key: string
  fingerprint: string
  /** OpenPGP only: the fingerprints of its signing subkeys */
  subkeys?: Array<string>
}

type Fail = (message: string) => never

function b64(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text) || text.length % 4 !== 0) return null
  const bin = atob(text)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function toB64(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}

/** Length-prefixed fields of an SSH wire blob, or null if it is malformed. */
function fields(blob: Uint8Array, count: number): Array<Uint8Array> | null {
  const out: Array<Uint8Array> = []
  let at = 0
  for (let i = 0; i < count; i++) {
    if (at + 4 > blob.length) return null
    const n =
      ((blob[at] << 24) |
        (blob[at + 1] << 16) |
        (blob[at + 2] << 8) |
        blob[at + 3]) >>>
      0
    at += 4
    if (at + n > blob.length) return null
    out.push(blob.subarray(at, at + n))
    at += n
  }
  return out
}

function bits(mpint: Uint8Array): number {
  let i = 0
  while (i < mpint.length && mpint[i] === 0) i++
  if (i === mpint.length) return 0
  return (mpint.length - i - 1) * 8 + (32 - Math.clz32(mpint[i]))
}

export function fingerprintOf(blob: Uint8Array): string {
  return `SHA256:${toB64(sha256(blob)).replace(/=+$/, '')}`
}

/** Parses one public key line, or refuses with a reason a person can act on. */
export function parseSshKey(line: string, fail: Fail): ParsedKey {
  const text = line.trim()
  if (/PRIVATE KEY/.test(text))
    fail(
      'That is a private key. Paste the public key: the contents of the file ending in .pub.',
    )
  const [type = '', data = ''] = text.split(/\s+/)
  const known = sshKeyTypes.find((t) => t === type)
  if (!known)
    fail(
      `Paste a public key that starts with one of: ${sshKeyTypes.join(', ')}.`,
    )
  const blob = b64(data)
  if (!blob) fail('The key is not valid base64.')
  const parts = fields(blob, known === 'ssh-rsa' ? 3 : 1)
  if (!parts || new TextDecoder().decode(parts[0]) !== known)
    fail(`The key data does not match its type ${known}.`)
  if (known === 'ssh-rsa' && bits(parts[2]) < MIN_RSA_BITS)
    fail(`RSA keys need at least ${MIN_RSA_BITS} bits. Use ssh-ed25519.`)
  return {
    type: known,
    key: `${known} ${data}`,
    fingerprint: fingerprintOf(blob),
  }
}

/** An SSH public key line or an armored OpenPGP public key block. */
export function parseKey(text: string, fail: Fail): ParsedKey {
  if (isPgpPublicKey(text) || /BEGIN PGP/.test(text)) {
    const p = parsePgpKey(text, fail)
    return {
      type: 'pgp',
      key: p.key,
      fingerprint: p.fingerprint,
      subkeys: p.signing.filter((f) => f !== p.fingerprint),
    }
  }
  return parseSshKey(text, fail)
}

export const securityActions = [
  'account_created',
  'signed_in',
  'sign_in_failed',
  'password_changed',
  'password_reset',
  'email_changed',
  'two_factor_enabled',
  'two_factor_disabled',
  'recovery_codes_regenerated',
  'session_revoked',
  'sessions_revoked',
  'ssh_key_added',
  'ssh_key_removed',
] as const
export type SecurityAction = (typeof securityActions)[number]
