import { describe, expect, test } from 'bun:test'
import { asPerson, harness } from './testing'

const R = '/repos/dana/gitfs'

async function issue(
  h: ReturnType<typeof harness>,
  title: string,
  parent?: number,
) {
  const r = await h.call('POST', `${R}/issues`, {
    body: { title, ...(parent ? { parent } : {}) },
  })
  expect(r.status).toBe(201)
  return r.json.number as number
}

const set = (h: ReturnType<typeof harness>, n: number, parent: number | null) =>
  h.call('PATCH', `${R}/issues/${n}`, { body: { parent } })

describe('sub-issues', () => {
  test('a parent shows its sub-issues and their progress', async () => {
    const h = harness()
    const epic = await issue(h, 'Mount buckets read-only')
    const a = await issue(h, 'Refuse writes', epic)
    const b = await issue(h, 'Say so in the docs')
    expect((await set(h, b, epic)).json.parent).toBe(epic)
    let top = (await h.call('GET', `${R}/issues/${epic}`)).json
    expect(top.sub_issues).toEqual({ total: 2, closed: 0 })
    expect(top.parent).toBeNull()

    await h.call('PATCH', `${R}/issues/${a}`, { body: { state: 'closed' } })
    top = (await h.call('GET', `${R}/issues/${epic}`)).json
    expect(top.sub_issues).toEqual({ total: 2, closed: 1 })

    const listed = (await h.call('GET', `${R}/issues?parent=${epic}&state=all`))
      .json.data as Array<{ number: number }>
    const by = (x: number, y: number) => x - y
    expect(listed.map((x) => x.number).sort(by)).toEqual([a, b].sort(by))

    expect((await set(h, b, null)).json.parent).toBeNull()
    top = (await h.call('GET', `${R}/issues/${epic}`)).json
    expect(top.sub_issues).toEqual({ total: 1, closed: 1 })
  })

  test('one level: no cycles, no grandchildren', async () => {
    const h = harness()
    const epic = await issue(h, 'Epic')
    const child = await issue(h, 'Child', epic)
    const other = await issue(h, 'Other')

    const self = await set(h, epic, epic)
    expect(self.status).toBe(400)
    expect(self.json.errors[0].pointer).toBe('/body/parent')

    const deeper = await set(h, other, child)
    expect(deeper.status).toBe(400)
    expect(deeper.json.detail).toContain('one level')

    const up = await set(h, epic, other)
    expect(up.status).toBe(400)
    expect(up.json.detail).toContain('has sub-issues')

    expect((await set(h, other, 99999)).status).toBe(400)
  })
})

describe('who opens issues', () => {
  test('anyone who can read opens one; only writers sort it', async () => {
    const h = harness()
    const plain = await asPerson(h, 'stranger', 'POST', `${R}/issues`, {
      title: 'The docs link is broken',
      body: 'It 404s.',
    })
    expect(plain.status, plain.text).toBe(201)
    expect(plain.json.author.handle).toBe('stranger')
    const sorted = await asPerson(h, 'stranger', 'POST', `${R}/issues`, {
      title: 'Another one',
      labels: ['bug'],
      assignees: ['dana'],
    })
    expect(sorted.status).toBe(403)
    expect(sorted.json.detail).toContain('set labels, assignees')
    // A private repository it cannot read stays hidden.
    expect(
      (
        await asPerson(h, 'stranger', 'POST', '/repos/dana/notes/issues', {
          title: 'Hi',
        })
      ).status,
    ).toBe(404)
  })
})
