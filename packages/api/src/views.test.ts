import { describe, expect, test } from 'bun:test'
import { asPerson, harness } from './testing'

describe('saved views', () => {
  test('kept per account, for one repository’s issues or for Work', async () => {
    const h = harness()
    const made = await h.call('POST', '/user/views', {
      body: {
        scope: 'issues',
        repo: 'dana/gitfs',
        name: 'Windows bugs',
        query: { label: 'windows', state: 'open' },
      },
    })
    expect(made.status).toBe(201)
    expect(made.json).toMatchObject({
      object: 'saved_view',
      scope: 'issues',
      repo: 'dana/gitfs',
      name: 'Windows bugs',
      query: { label: 'windows', state: 'open' },
    })
    expect(made.json.id).toMatch(/^svw_/)
    await h.call('POST', '/user/views', {
      body: { scope: 'work', name: 'My changes', query: { type: 'change' } },
    })

    const issues = await h.call(
      'GET',
      '/user/views?scope=issues&repo=dana/gitfs',
    )
    expect(issues.json.data.map((v: { name: string }) => v.name)).toEqual([
      'Windows bugs',
    ])
    expect((await h.call('GET', '/user/views')).json.data).toHaveLength(2)
    // Someone else sees only their own.
    expect(
      (await asPerson(h, 'stranger', 'GET', '/user/views')).json.data,
    ).toEqual([])

    const renamed = await h.call('PATCH', `/user/views/${made.json.id}`, {
      body: { name: 'Windows', query: { label: 'windows' } },
    })
    expect(renamed.json).toMatchObject({
      name: 'Windows',
      query: { label: 'windows' },
    })
    expect((await h.call('DELETE', `/user/views/${made.json.id}`)).status).toBe(
      204,
    )
    expect((await h.call('GET', '/user/views?scope=issues')).json.data).toEqual(
      [],
    )
  })

  test('filters the list does not take, or a missing repository, are refused', async () => {
    const h = harness()
    const bad = await h.call('POST', '/user/views', {
      body: { scope: 'issues', name: 'x', query: { label: 'a' } },
    })
    expect(bad.status).toBe(400)
    expect(bad.json.errors[0].pointer).toBe('/body/repo')
    const key = await h.call('POST', '/user/views', {
      body: { scope: 'work', name: 'x', query: { milestone: '1' } },
    })
    expect(key.json.errors[0].pointer).toBe('/body/query/milestone')
    const hidden = await asPerson(h, 'stranger', 'POST', '/user/views', {
      scope: 'issues',
      repo: 'dana/private-notes',
      name: 'x',
      query: {},
    })
    expect(hidden.status).toBe(404)
  })
})
