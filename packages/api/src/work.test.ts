import { describe, expect, test } from 'bun:test'
import { asPerson, harness } from './testing'

type Item = {
  object: string
  id: string
  section: string
  type: string
  kind: string
  repo: string | null
  number: number | null
  state: string
  author: string | null
  labels: Array<string>
  unread: boolean
  path: string
}

async function work(h: ReturnType<typeof harness>, who: string, query: string) {
  const r = await asPerson(h, who, 'GET', `/work?${query}`)
  expect(r.status).toBe(200)
  return r.json as {
    data: Array<Item>
    has_more: boolean
    next_cursor: string | null
  }
}

describe('the work queue', () => {
  test('needs a sign-in', async () => {
    const h = harness()
    expect((await h.call('GET', '/work', { token: null })).status).toBe(401)
    expect((await h.call('GET', '/work/counts', { token: null })).status).toBe(
      401,
    )
  })

  test('needs is the inbox, in the same order', async () => {
    const h = harness()
    const inbox = (await asPerson(h, 'dana', 'GET', '/inbox?limit=100')).json
    const w = await work(h, 'dana', 'section=needs&limit=100')
    expect(w.data.map((x) => x.id)).toEqual(
      inbox.items.map((x: { id: string }) => x.id),
    )
    expect(w.data.every((x) => x.section === 'needs' && x.unread)).toBe(true)
  })

  test('everything is open work that involves you, in repositories you can read', async () => {
    const h = harness()
    const w = await work(h, 'dana', 'section=everything&limit=100')
    expect(w.data.length).toBeGreaterThan(0)
    for (const x of w.data) {
      expect(['change', 'issue']).toContain(x.type)
      expect(['open', 'draft']).toContain(x.state)
      expect(x.path).toMatch(/^\/[^/]+\/[^/]+\/(changes|issues)\?n=\d+$/)
    }
    const closed = await work(h, 'dana', 'section=everything&state=closed')
    for (const x of closed.data) expect(x.state).toBe('closed')
  })

  test('filters narrow, and pages walk the whole list once', async () => {
    const h = harness()
    const all = await work(h, 'dana', 'section=everything&limit=100')
    const changes = await work(
      h,
      'dana',
      'section=everything&type=change&limit=100',
    )
    expect(changes.data.every((x) => x.type === 'change')).toBe(true)
    const repo = all.data[0].repo!
    const inRepo = await work(
      h,
      'dana',
      `section=everything&repo=${repo}&limit=100`,
    )
    expect(inRepo.data.every((x) => x.repo === repo)).toBe(true)

    const seen: Array<string> = []
    let cursor: string | null = null
    do {
      const page: Awaited<ReturnType<typeof work>> = await work(
        h,
        'dana',
        `section=everything&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
      )
      seen.push(...page.data.map((x) => x.id))
      cursor = page.next_cursor
    } while (cursor)
    expect(seen).toEqual(all.data.map((x) => x.id))

    const first = await work(h, 'dana', 'section=everything&limit=1')
    if (first.next_cursor) {
      const r = await asPerson(
        h,
        'dana',
        'GET',
        `/work?section=needs&limit=1&cursor=${first.next_cursor}`,
      )
      expect(r.status).toBe(400)
      expect(r.json.code).toBe('cursor_mismatch')
    }
  })

  test('notifications carry read state, and counts agree with the lists', async () => {
    const h = harness()
    const notes = await work(h, 'dana', 'section=notifications&limit=100')
    for (const x of notes.data) {
      expect(x.type).toBe('notification')
      expect(x.state).toBe(x.unread ? 'unread' : 'read')
    }
    const counts = (await asPerson(h, 'dana', 'GET', '/work/counts')).json
    expect(counts.object).toBe('work_counts')
    expect(counts.needs).toBe(
      (await work(h, 'dana', 'section=needs&limit=100')).data.length,
    )
    expect(counts.everything).toBe(
      (await work(h, 'dana', 'section=everything&limit=100')).data.length,
    )
    expect(counts.unread).toBe(notes.data.filter((x) => x.unread).length)
  })

  test('a person sees only what they can read', async () => {
    const h = harness()
    const dana = await work(h, 'dana', 'section=everything&limit=100')
    const someone = await work(h, 'ines', 'section=everything&limit=100')
    const danaOnly = new Set(dana.data.map((x) => x.id))
    for (const x of someone.data) {
      const can = await asPerson(h, 'ines', 'GET', `/repos/${x.repo}`)
      expect(can.status).toBe(200)
    }
    expect(danaOnly.size).toBeGreaterThan(0)
  })

  test('an unknown filter is refused', async () => {
    const h = harness()
    const r = await asPerson(h, 'dana', 'GET', '/work?colour=blue')
    expect(r.status).toBe(400)
    expect((await asPerson(h, 'dana', 'GET', '/work?repo=nope')).status).toBe(
      400,
    )
  })
})
