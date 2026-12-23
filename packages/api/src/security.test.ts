import { describe, expect, test } from 'bun:test'
import { asPerson, harness } from './testing'
import { parseSshKey } from './ssh-keys'

const ED =
  'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIE4FiXb3tQWhEGrut1QNptActg1J1Oz6Stlz4ycCB2uD'
const ED_FP = 'SHA256:V/RurFYMWXEhSeTqOni6Knlx+8DivqG72f7G7Gm8lDE'
const OTHER =
  'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK1x1GT5O/7o1J8MBVbuuOHlaegJl85JXpCjTwRLPv8Q'
const ECDSA =
  'ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBDR5CDQHn8kdkI+2O90vKpTd2y8oUknh6StsDJFrmL4+oVnZa9YiEIiZLUNS2SFMfSv+/rGOIk4rW8ha0c8gP6g='
const ECDSA_FP = 'SHA256:5RYCd1r5X9/UghdgK+2/MzSlgKqmFhN7aAqdRihid8s'
const RSA_1024 =
  'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAAAgQDExmJu2WLZWMtqYBwRGdlNAZ08JIAcPikztxl202BlhvzOsHa6bgAPWr8roQ2YpnAek85b9yK0c+iKpjbB9DDBQwWhged5ZjgoTR+MRfQUZXDOMrJ5/+RlSgwRm3Dtouj43PKE/NZpIz4ZSzdt1xBjBfKmeG9CO8pQw+PqPxPk5Q=='

const refuse = (m: string): never => {
  throw new Error(m)
}

describe('ssh key parsing', () => {
  test('fingerprints match ssh-keygen -lf, and the comment is dropped', () => {
    expect(parseSshKey(`${ED} dana@laptop`, refuse)).toEqual({
      type: 'ssh-ed25519',
      key: ED,
      fingerprint: ED_FP,
    })
    expect(parseSshKey(ECDSA, refuse).fingerprint).toBe(ECDSA_FP)
  })

  test('refuses what is not a usable public key', () => {
    expect(() => parseSshKey('hello', refuse)).toThrow(/starts with one of/)
    expect(() =>
      parseSshKey('-----BEGIN OPENSSH PRIVATE KEY-----', refuse),
    ).toThrow(/private key/)
    expect(() => parseSshKey('ssh-ed25519 !!!!', refuse)).toThrow(/base64/)
    expect(() => parseSshKey(`ssh-rsa ${ED.split(' ')[1]}`, refuse)).toThrow(
      /does not match/,
    )
    expect(() => parseSshKey(RSA_1024, refuse)).toThrow(/2048 bits/)
  })
})

describe('ssh keys and the security log', () => {
  test('add, list, read publicly, remove; each step is logged', async () => {
    const h = harness()
    const made = await h.call('POST', '/user/keys', {
      body: { title: 'Laptop', key: `${ED} dana@laptop` },
    })
    expect(made.status).toBe(201)
    expect(made.json).toMatchObject({
      object: 'ssh_key',
      title: 'Laptop',
      key: ED,
      type: 'ssh-ed25519',
      fingerprint: ED_FP,
    })
    const mine = await h.call('GET', '/user/keys')
    expect(mine.json.data.map((k: { id: string }) => k.id)).toEqual([
      made.json.id,
    ])
    const open = await h.call('GET', '/accounts/dana/keys', { token: null })
    expect(open.status).toBe(200)
    expect(open.json.data).toEqual([
      {
        object: 'public_key',
        id: made.json.id,
        key: ED,
        type: 'ssh-ed25519',
        fingerprint: ED_FP,
      },
    ])
    expect(
      (await h.call('GET', '/accounts/nobody-here/keys', { token: null }))
        .status,
    ).toBe(404)

    const gone = await h.call('DELETE', `/user/keys/${made.json.id}`)
    expect(gone.status).toBe(204)
    expect((await h.call('GET', '/user/keys')).json.data).toEqual([])
    expect((await h.call('DELETE', `/user/keys/${made.json.id}`)).status).toBe(
      404,
    )

    const log = await h.call('GET', '/user/security-log')
    expect(log.status).toBe(200)
    expect(
      log.json.data.map((e: { action: string; detail: string }) => [
        e.action,
        e.detail,
      ]),
    ).toEqual([
      ['ssh_key_removed', `Laptop ${ED_FP}`],
      ['ssh_key_added', `Laptop ${ED_FP}`],
    ])
  })

  test('a key belongs to one account; bad keys are refused', async () => {
    const h = harness()
    const first = await h.call('POST', '/user/keys', {
      body: { title: 'One', key: OTHER },
    })
    expect(first.status).toBe(201)
    const again = await asPerson(h, 'ines', 'POST', '/user/keys', {
      title: 'Mine too',
      key: OTHER,
    })
    expect(again.status).toBe(400)
    expect(again.json.detail).toMatch(/already added/)
    const bad = await h.call('POST', '/user/keys', {
      body: { title: 'Oops', key: RSA_1024 },
    })
    expect(bad.status).toBe(400)
    expect(bad.json.detail).toMatch(/2048/)
    expect(
      (await h.call('POST', '/user/keys', { body: { title: '', key: ED } }))
        .status,
    ).toBe(400)
  })

  test('the log is yours alone and pages', async () => {
    const h = harness()
    for (const [i, key] of [ED, OTHER, ECDSA].entries())
      expect(
        (
          await h.call('POST', '/user/keys', {
            body: { title: `k${i}`, key },
          })
        ).status,
      ).toBe(201)
    const one = await h.call('GET', '/user/security-log?limit=2')
    expect(one.json.data).toHaveLength(2)
    expect(one.json.has_more).toBe(true)
    const two = await h.call(
      'GET',
      `/user/security-log?limit=2&cursor=${one.json.next_cursor}`,
    )
    expect(two.json.data).toHaveLength(1)
    expect(two.json.data[0].detail).toBe(`k0 ${ED_FP}`)
    const theirs = await asPerson(h, 'ines', 'GET', '/user/security-log')
    expect(theirs.json.data).toEqual([])
    expect(
      (await h.call('GET', '/user/security-log', { token: null })).status,
    ).toBe(401)
  })
})
