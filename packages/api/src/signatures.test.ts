import { describe, expect, test } from 'bun:test'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { verifyCommit } from './commit-signature'
import { gitWith, harness } from './testing'
import type { DomainPort } from './domain'
import type { GitData } from './git'

const R = '/repos/dana/gitfs'
let sent = 0
const idem = () => ({
  'idempotency-key': `00000000-0000-4000-b000-${String(++sent).padStart(12, '0')}`,
})

const str = (b: Uint8Array | string) => {
  const data = typeof b === 'string' ? new TextEncoder().encode(b) : b
  const out = new Uint8Array(4 + data.length)
  new DataView(out.buffer).setUint32(0, data.length)
  out.set(data, 4)
  return out
}
const cat = (...parts: Array<Uint8Array>) =>
  Uint8Array.from(parts.flatMap((p) => [...p]))

/** An ed25519 key as git and ssh-keygen would use it. */
function sshKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const raw = Buffer.from(publicKey.export({ format: 'jwk' }).x!, 'base64url')
  const blob = cat(str('ssh-ed25519'), str(raw))
  const line = `ssh-ed25519 ${Buffer.from(blob).toString('base64')} dana@laptop`
  /** `ssh-keygen -Y sign -n git`, by hand. */
  const signPayload = (payload: string) => {
    const digest = createHash('sha512').update(payload).digest()
    const signed = cat(
      new TextEncoder().encode('SSHSIG'),
      str('git'),
      str(''),
      str('sha512'),
      str(digest),
    )
    const sig = sign(null, signed, privateKey)
    const body = cat(
      new TextEncoder().encode('SSHSIG'),
      Uint8Array.from([0, 0, 0, 1]),
      str(blob),
      str('git'),
      str(''),
      str('sha512'),
      str(cat(str('ssh-ed25519'), str(sig))),
    )
    const b64 = Buffer.from(body)
      .toString('base64')
      .match(/.{1,70}/g)!
      .join('\n')
    return `-----BEGIN SSH SIGNATURE-----\n${b64}\n-----END SSH SIGNATURE-----`
  }
  return { line, signPayload }
}

describe('SSH commit signatures', () => {
  const k = sshKey()
  const payload =
    'tree abc\nauthor Dana <dana@example.test> 1 +0000\n\nFix it\n'
  const owner = (fp: string) =>
    Promise.resolve(fp.startsWith('SHA256:') ? 'dana' : null)

  test('a good signature by a known key is verified, and names who holds it', async () => {
    const v = await verifyCommit(k.signPayload(payload), payload, owner)
    expect(v).toMatchObject({ state: 'verified', signer: 'dana' })
    expect(v.fingerprint).toMatch(/^SHA256:/)
  })

  test('anything else is said plainly', async () => {
    const sig = k.signPayload(payload)
    expect((await verifyCommit(sig, `${payload}x`, owner)).reason).toBe(
      'bad_signature',
    )
    expect(
      (await verifyCommit(sig, payload, () => Promise.resolve(null))).reason,
    ).toBe('unknown_key')
    expect(
      (
        await verifyCommit(
          '-----BEGIN PGP SIGNATURE-----\nx\n-----END PGP SIGNATURE-----',
          payload,
          owner,
        )
      ).reason,
    ).toBe('gpg_not_checked')
    expect(
      (
        await verifyCommit(
          '-----BEGIN SSH SIGNATURE-----\nAAAA\n-----END SSH SIGNATURE-----',
          payload,
          owner,
        )
      ).reason,
    ).toBe('malformed')
    expect((await verifyCommit(undefined, undefined, owner)).state).toBe(
      'unsigned',
    )
  })
})

/** A git store whose commits on `signed` carry a signature over their message. */
function signingGit(
  signPayload: (p: string) => string,
  signed: Set<string>,
): GitData {
  const base = gitWith({})
  return {
    ...base,
    commit: async (repo, sha) => {
      const c = await base.commit(repo, sha)
      if (!signed.has(c.sha)) return c
      const payload = `commit ${c.sha}\n\n${c.message}\n`
      return { ...c, payload, signature: signPayload(payload) }
    },
  }
}

describe('through the API', () => {
  test('a commit says who signed it; the policy can ask for every commit signed; landing one earns Verified', async () => {
    const k = sshKey()
    const signed = new Set<string>()
    const h = harness({ git: signingGit(k.signPayload, signed) })
    const d = (h.api as unknown as { port: DomainPort }).port
    expect(
      (
        await h.call('POST', '/user/keys', {
          body: { title: 'laptop', key: k.line },
        })
      ).status,
    ).toBe(201)

    // The policy first, landed like any change.
    const made = await h.call('POST', `${R}/policy/proposals`, {
      body: { edits: [{ op: 'set_landing', trust: { signed: true } }] },
      headers: idem(),
    })
    const p = made.json.change as number
    await h.call('POST', `${R}/changes/${p}/reviews`, {
      token: h.tokens.hollis,
      body: { state: 'approved' },
    })
    const pl = (await h.call('GET', `${R}/changes/${p}/landability`)).json
    await h.call('POST', `${R}/changes/${p}/checks`, {
      body: { key: 'ci/test', state: 'pass', tree: pl.tree },
    })
    expect(
      (
        await h.call('POST', `${R}/changes/${p}/land`, {
          body: { expected_tree: pl.tree },
        })
      ).status,
    ).toBe(200)

    const commit = (branch: string, message: string) =>
      d.svc.git.commitFiles!('dana/gitfs', {
        branch,
        base: 'main',
        files: [{ path: `notes/${message}.md`, content: `${message}\n` }],
        message,
        author: { name: 'dana', email: 'dana@users.cobaltforge.dev' },
      })
    /** Open a change from a branch, approved and green. */
    const open = async (branch: string) => {
      const c = await h.call('POST', `${R}/changes`, { body: { branch } })
      const n = c.json.number as number
      await h.call('POST', `${R}/changes/${n}/reviews`, {
        token: h.tokens.hollis,
        body: { state: 'approved' },
      })
      const tree = c.json.head.tree as string
      await h.call('POST', `${R}/changes/${n}/checks`, {
        body: { key: 'ci/test', state: 'pass', tree },
      })
      const l = (await h.call('GET', `${R}/changes/${n}/landability`)).json
      return {
        n,
        tree,
        req: l.requirements.find(
          (r: { id: string }) => r.id === 'trust:signed',
        ),
      }
    }

    // Unsigned: held back, and the commit is named.
    const plain = await commit('plain-work', 'plain')
    const a = await open('plain-work')
    expect(a.req.state).toBe('fail')
    expect(a.req.detail).toContain(`${plain.slice(0, 7)} is not signed`)
    expect(
      (
        await h.call('POST', `${R}/changes/${a.n}/land`, {
          body: { expected_tree: a.tree },
        })
      ).status,
    ).toBe(409)

    // Signed: the commit says who signed it, and the change lands.
    const one = await commit('signed-work', 'one')
    const two = await commit('signed-work', 'two')
    signed.add(one)
    signed.add(two)
    const v = (await h.call('GET', `${R}/git/commits/${one}`)).json.verification
    expect(v).toMatchObject({ state: 'verified', signer: 'dana', reason: null })
    const b = await open('signed-work')
    expect(b.req).toMatchObject({ state: 'pass' })
    expect(b.req.detail).toBe('2 commits, signed by dana.')
    expect(
      (
        await h.call('POST', `${R}/changes/${b.n}/land`, {
          body: { expected_tree: b.tree },
        })
      ).status,
    ).toBe(200)
    const badges = (await h.call('GET', '/accounts/dana/achievements')).json
      .data
    expect(badges.map((x: { id: string }) => x.id)).toContain('verified')
  })
})
