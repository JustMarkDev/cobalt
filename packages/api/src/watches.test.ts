import { describe, expect, test } from 'bun:test'
import { asPerson, harness } from './testing'

const R = '/repos/dana/gitfs'

async function notes(h: ReturnType<typeof harness>, who: string) {
  const r = await asPerson(h, who, 'GET', '/notifications?limit=100')
  expect(r.status).toBe(200)
  return r.json.data as Array<{ title: string; kind: string }>
}

describe('watching', () => {
  test('participating by default; levels set and cleared', async () => {
    const h = harness()
    const first = await h.call('GET', `${R}/watch`)
    expect(first.json).toEqual({
      object: 'watch',
      subject: null,
      level: null,
      repository_level: null,
      effective: 'participating',
    })
    const all = await h.call('PUT', `${R}/watch`, { body: { level: 'all' } })
    expect(all.json).toMatchObject({ level: 'all', effective: 'all' })
    const issue = await h.call('PUT', `${R}/watch`, {
      body: { subject: 'issue:1', level: 'none' },
    })
    expect(issue.json).toMatchObject({
      subject: 'issue:1',
      level: 'none',
      repository_level: 'all',
      effective: 'none',
    })
    const cleared = await h.call('PUT', `${R}/watch`, {
      body: { subject: 'issue:1', level: null },
    })
    expect(cleared.json.effective).toBe('all')
    expect((await h.call('GET', `${R}/watch?subject=pr:1`)).status).toBe(400)
    expect((await h.call('GET', `${R}/watch`, { token: null })).status).toBe(
      401,
    )
  })

  test('watching all hears about new issues; participating does not', async () => {
    const h = harness()
    await asPerson(h, 'ines', 'PUT', `${R}/watch`, { level: 'all' })
    const made = await asPerson(h, 'hollis', 'POST', `${R}/issues`, {
      title: 'Watched issue',
    })
    expect(made.status).toBe(201)
    const n = made.json.number
    expect(
      (await notes(h, 'ines')).some((x) =>
        x.title.includes(`hollis opened #${n} Watched issue`),
      ),
    ).toBe(true)
    expect(
      (await notes(h, 'dana')).some((x) => x.title.includes(`opened #${n}`)),
    ).toBe(false)
  })

  test('none silences what is about you, but not a mention', async () => {
    const h = harness()
    const made = await h.call('POST', `${R}/issues`, {
      body: { title: 'Quiet' },
    })
    const n = made.json.number
    await asPerson(h, 'ines', 'PUT', `${R}/watch`, {
      subject: `issue:${n}`,
      level: 'none',
    })
    await h.call('PATCH', `${R}/issues/${n}`, {
      body: { assignees: ['ines'] },
    })
    expect(
      (await notes(h, 'ines')).some((x) =>
        x.title.includes(`assigned you #${n}`),
      ),
    ).toBe(false)
    await h.call('POST', `${R}/issues/${n}/comments`, {
      body: { body: 'Over to you @ines' },
    })
    expect((await notes(h, 'ines')).some((x) => x.kind === 'mention')).toBe(
      true,
    )
  })

  test('the work queue follows watches', async () => {
    const h = harness()
    const before = await h.call('GET', '/work?section=everything&limit=100')
    expect(
      before.json.data.some((x: { repo: string }) => x.repo === 'dana/gitfs'),
    ).toBe(true)
    await h.call('PUT', `${R}/watch`, { body: { level: 'none' } })
    const after = await h.call('GET', '/work?section=everything&limit=100')
    expect(
      after.json.data.some((x: { repo: string }) => x.repo === 'dana/gitfs'),
    ).toBe(false)

    const made = await h.call('POST', `${R}/issues`, {
      body: { title: 'Not about ines' },
    })
    const id = made.json.id
    const ines = () =>
      asPerson(h, 'ines', 'GET', '/work?section=everything&limit=100')
    expect(
      (await ines()).json.data.some((x: { id: string }) => x.id === id),
    ).toBe(false)
    await asPerson(h, 'ines', 'PUT', `${R}/watch`, { level: 'all' })
    expect(
      (await ines()).json.data.some((x: { id: string }) => x.id === id),
    ).toBe(true)
  })
})
