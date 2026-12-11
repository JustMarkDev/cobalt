import { describe, expect, test } from 'bun:test'
import { verifyCommit } from './commit-signature'
import { parsePgpKey, parsePgpRing, parseSignature } from './pgp'
import {
  edKey,
  edSig,
  p256Key,
  p256Sig,
  payload,
  rsaKey,
  rsaSig,
  subKey,
  subSig,
} from './pgp.fixtures'
import { harness } from './testing'

const fingerprints = {
  rsa: '1FECBAFCBC813903010F92DF698FBBA8998E565B',
  ed: '028FF49E234BBB401B84B9A9E3A32741DCFAE344',
  p256: 'F8855B759EA05D66B1AF6D8B0EB84CBFF713FDBA',
  sub: 'F3C4E91F406308F79571B850E7D4FB8447B4B8D6',
  subSigning: 'B9F96696515EB04014043F5C820BC273EB43F4DE',
}

const keys = new Map([
  [fingerprints.rsa, rsaKey],
  [fingerprints.ed, edKey],
  [fingerprints.p256, p256Key],
  [fingerprints.sub, subKey],
  [fingerprints.subSigning, subKey],
])
const lookup = (fp: string) => {
  const key = keys.get(fp)
  return Promise.resolve(key ? { handle: 'dana', key } : null)
}
const none = () => Promise.resolve(null)
const check = (sig: string, text = payload, find = lookup) =>
  verifyCommit(sig, text, none, find)

describe('OpenPGP keys', () => {
  test('fingerprints are the ones gpg prints', () => {
    expect(parsePgpRing(rsaKey).keys[0].fingerprint).toBe(fingerprints.rsa)
    expect(parsePgpRing(edKey).keys[0].fingerprint).toBe(fingerprints.ed)
    expect(parsePgpRing(p256Key).keys[0].fingerprint).toBe(fingerprints.p256)
    const sub = parsePgpRing(subKey)
    expect(sub.keys.map((k) => k.fingerprint)).toEqual([
      fingerprints.sub,
      fingerprints.subSigning,
    ])
    expect(sub.emails).toEqual(['sub@example.com'])
  })

  test('a key says which of its keys can sign', () => {
    const sub = parsePgpRing(subKey).keys
    expect(sub.map((k) => k.canSign)).toEqual([false, true])
    const parsed = parsePgpKey(subKey, (m) => {
      throw new Error(m)
    })
    expect(parsed.fingerprint).toBe(fingerprints.sub)
    expect(parsed.signing).toContain(fingerprints.subSigning)
  })

  test('private keys and other text are refused with a reason', () => {
    const fail = (m: string): never => {
      throw new Error(m)
    }
    expect(() =>
      parsePgpKey('-----BEGIN PGP PRIVATE KEY BLOCK-----\nx', fail),
    ).toThrow(/private key/)
    expect(() => parsePgpKey('hello', fail)).toThrow(/armored public key/)
    expect(() =>
      parsePgpKey(
        '-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nAAAA\n-----END PGP PUBLIC KEY BLOCK-----',
        fail,
      ),
    ).toThrow()
  })
})

describe('OpenPGP commit signatures', () => {
  test('RSA, Ed25519 and NIST P-256 signatures from gpg are verified', async () => {
    for (const [sig, fp] of [
      [rsaSig, fingerprints.rsa],
      [edSig, fingerprints.ed],
      [p256Sig, fingerprints.p256],
    ] as const) {
      const v = await check(sig)
      expect(v).toMatchObject({ state: 'verified', signer: 'dana' })
      expect(v.fingerprint).toBe(fp)
    }
  })

  test('a signature by a subkey is found by the subkey and checked against it', async () => {
    expect(parseSignature(subSig).issuerFingerprint).toBe(
      fingerprints.subSigning,
    )
    expect(await check(subSig)).toMatchObject({
      state: 'verified',
      signer: 'dana',
      fingerprint: fingerprints.subSigning,
    })
  })

  test('a changed commit, a stranger and a wrong key are each said plainly', async () => {
    for (const sig of [rsaSig, edSig, p256Sig, subSig])
      expect((await check(sig, `${payload}x`)).reason).toBe('bad_signature')
    expect((await check(edSig, payload, none)).reason).toBe('unknown_key')
    const swapped = (fp: string) =>
      Promise.resolve({
        handle: 'dana',
        key: fp === fingerprints.ed ? rsaKey : edKey,
      })
    expect((await check(edSig, payload, swapped)).reason).not.toBe(undefined)
    expect((await check(edSig, payload, swapped)).state).toBe('unverified')
    expect(
      (
        await check(
          '-----BEGIN PGP SIGNATURE-----\nx\n-----END PGP SIGNATURE-----',
        )
      ).reason,
    ).toBe('malformed')
  })

  test('the signature is checked, not just its claim of who made it', async () => {
    const tamper = (armored: string) => {
      const body = armored
        .split('\n')
        .slice(2)
        .filter((l) => !l.startsWith('=') && !l.startsWith('-----'))
        .join('')
      const bytes = Buffer.from(body, 'base64')
      bytes[bytes.length - 5] ^= 0xff
      const lines = bytes
        .toString('base64')
        .match(/.{1,64}/g)!
        .join('\n')
      return `-----BEGIN PGP SIGNATURE-----\n\n${lines}\n-----END PGP SIGNATURE-----`
    }
    for (const sig of [rsaSig, edSig, p256Sig, subSig])
      expect((await check(tamper(sig))).state).toBe('unverified')
  })
})

describe('adding OpenPGP keys', () => {
  test('a key is added, listed with its type and fingerprint, and found by anyone', async () => {
    const h = harness()
    const add = await h.call('POST', '/user/keys', {
      body: { title: 'work gpg', key: subKey },
    })
    expect(add.status).toBe(201)
    expect(add.json).toMatchObject({
      type: 'pgp',
      fingerprint: fingerprints.sub,
    })
    expect((await h.call('GET', '/user/keys')).json.data).toHaveLength(1)
    const pub = await h.call('GET', '/accounts/dana/keys', { token: null })
    expect(pub.json.data[0]).toMatchObject({ type: 'pgp' })
  })

  test('a key, or one of its subkeys, belongs to one account', async () => {
    const h = harness()
    await h.call('POST', '/user/keys', { body: { title: 'a', key: subKey } })
    const again = await h.call('POST', '/user/keys', {
      body: { title: 'b', key: subKey },
    })
    expect(again.status).toBe(400)
    const other = await h.call('POST', '/user/keys', {
      body: { title: 'c', key: 'nonsense' },
    })
    expect(other.status).toBe(400)
  })

  test('removing a key stops its signatures counting', async () => {
    const h = harness()
    const id = (
      await h.call('POST', '/user/keys', { body: { title: 'a', key: subKey } })
    ).json.id as string
    const d = h.api.port
    expect(await d.pgpKey(fingerprints.subSigning)).toMatchObject({
      handle: 'dana',
    })
    expect((await h.call('DELETE', `/user/keys/${id}`)).status).toBe(204)
    expect(await d.pgpKey(fingerprints.subSigning)).toBeNull()
  })
})
