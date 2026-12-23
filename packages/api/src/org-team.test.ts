import { describe, expect, test } from 'bun:test'
import { asPerson, harness, onConvex } from './testing'

const NW = '/accounts/northwind'
const RELAY = '/repos/northwind/relay'

type Acc = { twoFactor?: boolean }
const account = (h: ReturnType<typeof harness>, handle: string) =>
  (
    h.api as unknown as { port: { accounts: Map<string, Acc> } }
  ).port.accounts.get(handle)!

describe('a second factor for an organization', () => {
  test('an owner without one cannot require it', async () => {
    const h = harness()
    const r = await h.call('PATCH', `${NW}/security`, {
      body: { require_two_factor: true },
    })
    expect(r.status).toBe(409)
    expect(r.json.detail).toContain('second factor')
    const shown = await h.call('GET', `${NW}/security`)
    expect(shown.json).toMatchObject({ require_two_factor: false })
    expect(
      shown.json.without_two_factor.map((x: { handle: string }) => x.handle),
    ).toEqual(['dana', 'hollis'])
    // A member is not an owner.
    expect(
      (
        await h.call('PATCH', `${NW}/security`, {
          token: h.tokens.hollis,
          body: { require_two_factor: false },
        })
      ).status,
    ).toBe(403)
  })

  test.skipIf(onConvex)(
    'required, members without one are left out until they turn it on',
    async () => {
      const h = harness()
      account(h, 'dana').twoFactor = true
      const made = await h.call('POST', '/repos', {
        body: { owner: 'northwind', name: 'ledger', visibility: 'private' },
      })
      expect(made.status).toBe(201)
      const LEDGER = '/repos/northwind/ledger'
      expect(
        (await h.call('GET', LEDGER, { token: h.tokens.hollis })).status,
      ).toBe(200)
      const on = await h.call('PATCH', `${NW}/security`, {
        body: { require_two_factor: true },
      })
      expect(on.status).toBe(200)
      expect(on.json.without_two_factor).toEqual([
        { handle: 'hollis', role: 'member' },
      ])
      // hollis can no longer reach the organization's private repository…
      const out = await h.call('GET', LEDGER, { token: h.tokens.hollis })
      expect(out.status).toBe(404)
      // …until a second factor is on.
      account(h, 'hollis').twoFactor = true
      expect(
        (await h.call('GET', LEDGER, { token: h.tokens.hollis })).status,
      ).toBe(200)
    },
  )
})

describe('outside collaborators', () => {
  test('invited, accepted, then able to write; removed, not', async () => {
    const h = harness()
    const G = '/repos/dana/gitfs'
    const invited = await h.call('PUT', `${G}/collaborators/stranger`)
    expect(invited.status).toBe(200)
    expect(invited.json).toMatchObject({
      login: 'stranger',
      state: 'invited',
      permission: 'write',
    })
    const list = (await h.call('GET', `${G}/collaborators`)).json.data
    expect(
      list.find((c: { login: string }) => c.login === 'stranger').state,
    ).toBe('invited')

    const mine = await asPerson(
      h,
      'stranger',
      'GET',
      '/user/repository-invitations',
    )
    expect(mine.json.data).toHaveLength(1)
    expect(mine.json.data[0].repo).toBe('dana/gitfs')
    const id = mine.json.data[0].id as string
    // Not yet a collaborator: no write.
    const before = await asPerson(h, 'stranger', 'PATCH', `${G}/issues/4`, {
      title: 'x',
    })
    expect([403, 404]).toContain(before.status)
    expect(
      (
        await asPerson(
          h,
          'stranger',
          'POST',
          `/user/repository-invitations/${id}/accept`,
        )
      ).status,
    ).toBe(204)
    const after = (await h.call('GET', `${G}/collaborators`)).json.data
    expect(
      after.find((c: { login: string }) => c.login === 'stranger').state,
    ).toBe('active')

    // Someone already in the account is given a team instead.
    const member = await h.call('PUT', `${RELAY}/collaborators/hollis`)
    expect(member.status).toBe(409)
    // Only owners and admins invite.
    const notAdmin = await h.call('PUT', `${G}/collaborators/stranger`, {
      token: h.tokens.hollis,
    })
    expect([403, 404]).toContain(notAdmin.status)

    expect((await h.call('DELETE', `${G}/collaborators/stranger`)).status).toBe(
      204,
    )
    const gone = (await h.call('GET', `${G}/collaborators`)).json.data
    expect(gone.some((c: { login: string }) => c.login === 'stranger')).toBe(
      false,
    )
    expect((await h.call('DELETE', `${G}/collaborators/stranger`)).status).toBe(
      404,
    )
  })

  test('declined, nothing changes', async () => {
    const h = harness()
    const G = '/repos/dana/gitfs'
    await h.call('PUT', `${G}/collaborators/stranger`)
    const id = (
      await asPerson(h, 'stranger', 'GET', '/user/repository-invitations')
    ).json.data[0].id
    expect(
      (
        await asPerson(
          h,
          'stranger',
          'DELETE',
          `/user/repository-invitations/${id}`,
        )
      ).status,
    ).toBe(204)
    const list = (await h.call('GET', `${G}/collaborators`)).json.data
    expect(list.some((c: { login: string }) => c.login === 'stranger')).toBe(
      false,
    )
  })
})
