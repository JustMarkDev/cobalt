import { describe, expect, test } from 'bun:test'
import { sshBridge } from './ssh-bridge'
import type { Principal } from './auth'

const secret = 's'.repeat(40)
const fingerprint = `SHA256:${'A'.repeat(43)}`

function setup() {
  const seen: Array<{ url: string; as?: Principal }> = []
  const bridge = sshBridge({
    secret,
    mount: '/api/ssh',
    owner: (fp) => Promise.resolve(fp === fingerprint ? 'dana' : null),
    git: (req, _ip, as) => {
      seen.push({ url: req.url, as })
      return Promise.resolve(new Response('git'))
    },
    now: () => 1_000,
  })
  const call = (
    path: string,
    init: RequestInit & { token?: string | null } = {},
  ) => {
    const { token = secret, ...rest } = init
    return bridge(
      new Request(`https://forge.test/api/ssh${path}`, {
        ...rest,
        headers: {
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(rest.headers as Record<string, string> | undefined),
        },
      }),
    )
  }
  return { call, seen }
}

const ask = (fp: string) => ({
  method: 'POST',
  body: JSON.stringify({ fingerprint: fp }),
})

describe('the SSH service asking the app', () => {
  test('it names who holds a key, and says so plainly when nobody does', async () => {
    const { call } = setup()
    const found = await call('/auth', ask(fingerprint))
    expect(found.status).toBe(200)
    expect(await found.json()).toEqual({ handle: 'dana' })
    expect((await call('/auth', ask(`SHA256:${'B'.repeat(43)}`))).status).toBe(
      404,
    )
    expect((await call('/auth', ask('nonsense'))).status).toBe(400)
  })

  test('nothing is served without the shared secret, or when none is set', async () => {
    const { call } = setup()
    expect(
      (await call('/auth', { ...ask(fingerprint), token: null })).status,
    ).toBe(401)
    expect(
      (await call('/auth', { ...ask(fingerprint), token: 'x'.repeat(40) }))
        .status,
    ).toBe(401)
    const off = sshBridge({
      secret: 'short',
      mount: '/api/ssh',
      owner: () => Promise.resolve('dana'),
      git: () => Promise.resolve(new Response('git')),
    })
    expect(
      (
        await off(
          new Request('https://forge.test/api/ssh/auth', {
            ...ask(fingerprint),
            headers: { authorization: 'Bearer short' },
          }),
        )
      ).status,
    ).toBe(404)
  })

  test('git is served as the person who signed in, with the rights to read and push and no more', async () => {
    const { call, seen } = setup()
    const res = await call(
      '/dana/gitfs.git/info/refs?service=git-upload-pack',
      {
        headers: { 'x-cobalt-ssh-user': 'dana' },
      },
    )
    expect(await res.text()).toBe('git')
    expect(seen[0].url).toBe(
      'https://forge.test/dana/gitfs.git/info/refs?service=git-upload-pack',
    )
    expect(seen[0].as).toMatchObject({ handle: 'dana', actingAs: 'dana' })
    expect([...seen[0].as!.scopes].sort()).toEqual(['repo:read', 'repo:write'])
    expect(seen[0].as!.repos).toBeNull()
    expect(seen[0].as!.expiresAt).toBeGreaterThan(1_000)
  })

  test('git without a named person is refused', async () => {
    const { call, seen } = setup()
    expect((await call('/dana/gitfs.git/info/refs')).status).toBe(400)
    expect(seen).toHaveLength(0)
  })
})
