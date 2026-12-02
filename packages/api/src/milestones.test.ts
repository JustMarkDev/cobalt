import { describe, expect, test } from 'bun:test'
import * as S from './schemas'
import { asPerson, harness } from './testing'

const R = '/repos/dana/gitfs'

async function newIssue(
  h: ReturnType<typeof harness>,
  title: string,
  more = {},
) {
  const r = await h.call('POST', `${R}/issues`, { body: { title, ...more } })
  expect(r.status).toBe(201)
  return r.json.number as number
}

describe('milestones', () => {
  test('create, list, count progress, close, and refuse a closed one', async () => {
    const h = harness()
    const m = await h.call('POST', `${R}/milestones`, {
      body: { title: 'v1.0', due_on: '2027-01-15', description: 'First' },
    })
    expect(m.status).toBe(201)
    expect(S.Milestone.safeParse(m.json).success).toBe(true)
    expect(m.json).toMatchObject({
      number: 1,
      state: 'open',
      due_on: '2027-01-15',
      open_issues: 0,
      closed_issues: 0,
    })
    const a = await newIssue(h, 'Milestone A', { milestone: 1 })
    const b = await newIssue(h, 'Milestone B')
    const moved = await h.call('PATCH', `${R}/issues/${b}`, {
      body: { milestone: 1 },
    })
    expect(moved.json.milestone).toBe(1)
    await h.call('PATCH', `${R}/issues/${a}`, { body: { state: 'closed' } })
    const got = await h.call('GET', `${R}/milestones/1`)
    expect(got.json).toMatchObject({ open_issues: 1, closed_issues: 1 })

    const inIt = await h.call('GET', `${R}/issues?state=all&milestone=1`)
    expect(
      inIt.json.data
        .map((i: { number: number }) => i.number)
        .sort((x: number, y: number) => x - y),
    ).toEqual([a, b].sort((x, y) => x - y))
    const none = await h.call('GET', `${R}/issues?state=all&milestone=none`)
    expect(none.json.data.some((i: { number: number }) => i.number === a)).toBe(
      false,
    )

    const closed = await h.call('PATCH', `${R}/milestones/1`, {
      body: { state: 'closed' },
    })
    expect(closed.json.state).toBe('closed')
    expect(closed.json.closed_at).not.toBeNull()
    const c = await newIssue(h, 'Milestone C')
    const refused = await h.call('PATCH', `${R}/issues/${c}`, {
      body: { milestone: 1 },
    })
    expect(refused.status).toBe(400)
    expect(refused.json.errors[0].code).toBe('milestone_closed')
    expect((await h.call('GET', `${R}/milestones`)).json.data).toHaveLength(0)
    expect(
      (await h.call('GET', `${R}/milestones?state=closed`)).json.data,
    ).toHaveLength(1)
  })

  test('only an empty milestone can be deleted', async () => {
    const h = harness()
    await h.call('POST', `${R}/milestones`, { body: { title: 'Busy' } })
    await h.call('POST', `${R}/milestones`, { body: { title: 'Empty' } })
    const n = await newIssue(h, 'In busy', { milestone: 1 })
    const busy = await h.call('DELETE', `${R}/milestones/1`)
    expect(busy.status).toBe(409)
    expect(busy.json.code).toBe('invalid_state')
    expect((await h.call('DELETE', `${R}/milestones/2`)).status).toBe(204)
    expect((await h.call('GET', `${R}/milestones/2`)).status).toBe(404)
    await h.call('PATCH', `${R}/issues/${n}`, { body: { milestone: null } })
    expect((await h.call('DELETE', `${R}/milestones/1`)).status).toBe(204)
  })

  test('refuses a day that does not exist, a missing milestone, and readers', async () => {
    const h = harness()
    const bad = await h.call('POST', `${R}/milestones`, {
      body: { title: 'x', due_on: '2027-02-30' },
    })
    expect(bad.status).toBe(400)
    const missing = await h.call('POST', `${R}/issues`, {
      body: { title: 'Lost', milestone: 9 },
    })
    expect(missing.status).toBe(404)
    const reader = await asPerson(h, 'stranger', 'POST', `${R}/milestones`, {
      title: 'Nope',
    })
    expect([403, 404]).toContain(reader.status)
  })
})

describe('issues: close reason, assignee filter and sort', () => {
  test('closes as completed or not planned; reopening clears it', async () => {
    const h = harness()
    const n = await newIssue(h, 'Close me')
    const done = await h.call('PATCH', `${R}/issues/${n}`, {
      body: { state: 'closed' },
    })
    expect(done.json.closed_as).toBe('completed')
    const not = await h.call('PATCH', `${R}/issues/${n}`, {
      body: { closed_as: 'not_planned' },
    })
    expect(not.json).toMatchObject({
      state: 'closed',
      closed_as: 'not_planned',
    })
    const open = await h.call('PATCH', `${R}/issues/${n}`, {
      body: { state: 'open' },
    })
    expect(open.json.closed_as).toBeNull()
    const wrong = await h.call('PATCH', `${R}/issues/${n}`, {
      body: { closed_as: 'completed' },
    })
    expect(wrong.status).toBe(400)
  })

  test('filters by assignee and sorts oldest first', async () => {
    const h = harness()
    const n = await newIssue(h, 'For ines', { assignees: ['ines'] })
    const mine = await h.call('GET', `${R}/issues?assignee=ines&limit=100`)
    expect(mine.json.data.length).toBeGreaterThan(0)
    for (const i of mine.json.data)
      expect(
        i.assignees.some((a: { handle: string }) => a.handle === 'ines'),
      ).toBe(true)
    expect(mine.json.data.some((i: { number: number }) => i.number === n)).toBe(
      true,
    )
    const oldest = await h.call(
      'GET',
      `${R}/issues?state=all&sort=oldest&limit=2`,
    )
    expect(oldest.json.next_cursor).not.toBeNull()
    const nums = oldest.json.data.map((i: { number: number }) => i.number)
    expect(nums).toEqual([...nums].sort((a: number, b: number) => a - b))
    const next = await h.call(
      'GET',
      `${R}/issues?state=all&sort=oldest&limit=2&cursor=${oldest.json.next_cursor}`,
    )
    expect(next.json.data[0].number).toBeGreaterThan(nums.at(-1))
  })
})
