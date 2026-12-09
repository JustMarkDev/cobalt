import { describe, expect, test } from 'bun:test'
import { asPerson, harness } from './testing'

const R = '/repos/dana/gitfs'

describe('topics', () => {
  test('set, normalized, shown; bad ones refused with a pointer', async () => {
    const h = harness()
    const set = await h.call('PATCH', R, {
      body: { topics: ['FUSE', 'object-storage', ' fuse ', 'rust'] },
    })
    expect(set.status).toBe(200)
    expect(set.json.topics).toEqual(['fuse', 'object-storage', 'rust'])
    expect((await h.call('GET', R)).json.topics).toEqual([
      'fuse',
      'object-storage',
      'rust',
    ])
    const bad = await h.call('PATCH', R, { body: { topics: ['no spaces'] } })
    expect(bad.status).toBe(400)
    expect(bad.json.errors[0].pointer).toBe('/body/topics/0')
    const many = await h.call('PATCH', R, {
      body: { topics: Array.from({ length: 21 }, (_, i) => `t${i}`) },
    })
    expect(many.status).toBe(400)
  })
})

describe('interaction limits', () => {
  test('collaborators only: others are turned away until it is lifted', async () => {
    const h = harness()
    const n = (await h.call('POST', `${R}/issues`, { body: { title: 'Open' } }))
      .json.number as number
    const say = (as: string) =>
      asPerson(h, as, 'POST', `${R}/issues/${n}/comments`, { body: 'Hi' })
    expect(
      (
        await asPerson(h, 'stranger', 'PUT', `${R}/interaction-limit`, {
          level: 'collaborators',
          duration: 'one_day',
        })
      ).status,
    ).toBe(403)
    const on = await h.call('PUT', `${R}/interaction-limit`, {
      body: { level: 'collaborators', duration: 'one_day' },
    })
    expect(on.status).toBe(200)
    expect(on.json.interaction_limit).toMatchObject({
      level: 'collaborators',
      by: 'dana',
    })

    const theirs = await say('stranger')
    expect(theirs.status).toBe(403)
    expect(theirs.json.detail).toContain('only from collaborators')
    expect(
      (
        await asPerson(h, 'stranger', 'PUT', `${R}/reactions`, {
          subject: 'change:216',
          reaction: 'eyes',
        })
      ).status,
    ).toBe(403)
    expect((await say('ines')).status).toBe(201)

    const off = await h.call('DELETE', `${R}/interaction-limit`)
    expect(off.json.interaction_limit).toBeNull()
    expect((await say('stranger')).status).toBe(201)
  })

  test('contributors only: someone who never landed a change is turned away', async () => {
    const h = harness()
    const n = (await h.call('POST', `${R}/issues`, { body: { title: 'Open' } }))
      .json.number as number
    await h.call('PUT', `${R}/interaction-limit`, {
      body: { level: 'contributors', duration: 'one_week' },
    })
    const theirs = await asPerson(
      h,
      'stranger',
      'POST',
      `${R}/issues/${n}/comments`,
      { body: 'Hello' },
    )
    expect(theirs.status).toBe(403)
    expect(theirs.json.detail).toContain('contributed')
  })
})

describe('blocks', () => {
  test('a blocked person cannot open, comment or react; unblocked they can', async () => {
    const h = harness()
    const i = await h.call('POST', `${R}/issues`, { body: { title: 'Open' } })
    const n = i.json.number as number
    expect((await h.call('PUT', '/accounts/dana/blocks/stranger')).status).toBe(
      204,
    )
    const list = await h.call('GET', '/accounts/dana/blocks')
    expect(list.json.data).toEqual([
      expect.objectContaining({
        object: 'block',
        account: 'dana',
        handle: 'stranger',
        by: 'dana',
      }),
    ])
    const comment = await asPerson(
      h,
      'stranger',
      'POST',
      `${R}/issues/${n}/comments`,
      { body: 'Hi' },
    )
    expect(comment.status).toBe(403)
    expect(comment.json.detail).toContain('dana has blocked you')
    expect(
      (
        await asPerson(h, 'stranger', 'PUT', `${R}/reactions`, {
          subject: `issue:${n}`,
          reaction: 'eyes',
        })
      ).status,
    ).toBe(403)

    expect(
      (await h.call('DELETE', '/accounts/dana/blocks/stranger')).status,
    ).toBe(204)
    expect((await h.call('GET', '/accounts/dana/blocks')).json.data).toEqual([])
    expect(
      (
        await asPerson(h, 'stranger', 'POST', `${R}/issues/${n}/comments`, {
          body: 'Hi',
        })
      ).status,
    ).toBe(201)
  })

  test('refused: blocking yourself, a stranger managing your blocks, nobody', async () => {
    const h = harness()
    expect((await h.call('PUT', '/accounts/dana/blocks/dana')).status).toBe(400)
    expect(
      (await h.call('PUT', '/accounts/dana/blocks/nobody-at-all')).status,
    ).toBe(404)
    expect(
      (await asPerson(h, 'stranger', 'GET', '/accounts/dana/blocks')).status,
    ).toBe(403)
  })
})

describe('reports', () => {
  test('anyone who reads files one; owners list and close it', async () => {
    const h = harness()
    const filed = await asPerson(h, 'stranger', 'POST', `${R}/reports`, {
      subject: 'change:216',
      reason: 'spam',
      note: 'Links to a casino.',
    })
    expect(filed.status).toBe(201)
    expect(filed.json).toMatchObject({
      object: 'report',
      subject: 'change:216',
      reason: 'spam',
      by: 'stranger',
      state: 'open',
      resolved_by: null,
    })
    expect(filed.json.id).toMatch(/^rpt_/)

    expect((await asPerson(h, 'stranger', 'GET', `${R}/reports`)).status).toBe(
      403,
    )
    const open = await h.call('GET', `${R}/reports`)
    expect(open.json.data.map((r: { id: string }) => r.id)).toEqual([
      filed.json.id,
    ])

    const done = await h.call('PATCH', `${R}/reports/${filed.json.id}`, {
      body: { state: 'dismissed' },
    })
    expect(done.json).toMatchObject({
      state: 'dismissed',
      resolved_by: 'dana',
    })
    expect((await h.call('GET', `${R}/reports`)).json.data).toEqual([])
    expect(
      (await h.call('GET', `${R}/reports?state=all`)).json.data,
    ).toHaveLength(1)
  })

  test('refused: a subject that is not there', async () => {
    const h = harness()
    expect(
      (
        await h.call('POST', `${R}/reports`, {
          body: { subject: 'issue:99999', reason: 'spam' },
        })
      ).status,
    ).toBe(404)
  })
})
