import { describe, expect, test } from 'bun:test'
import { asPerson, harness } from './testing'

const R = '/repos/dana/gitfs'

async function issueWithComment(h: ReturnType<typeof harness>) {
  const i = await h.call('POST', `${R}/issues`, {
    body: { title: 'Slow mounts' },
  })
  const c = await h.call('POST', `${R}/issues/${i.json.number}/comments`, {
    body: { body: 'Seen it too.' },
  })
  expect(c.status).toBe(201)
  return { n: i.json.number as number, comment: c.json.id as string }
}

describe('reactions', () => {
  test('on an issue, a comment and a change; once each; taken back', async () => {
    const h = harness()
    const { n, comment } = await issueWithComment(h)
    for (const subject of [
      `issue:${n}`,
      `issue:${n}/comment:${comment}`,
      'change:216',
    ]) {
      const add = (as: string, reaction: string) =>
        asPerson(h, as, 'PUT', `${R}/reactions`, { subject, reaction })
      expect((await add('dana', 'rocket')).status).toBe(200)
      await add('dana', 'rocket')
      await add('ines', 'rocket')
      const third = await add('ines', 'eyes')
      expect(third.json).toEqual({
        object: 'reactions',
        subject,
        counts: [
          { reaction: 'rocket', count: 2, mine: true },
          { reaction: 'eyes', count: 1, mine: true },
        ],
      })
      const off = await asPerson(
        h,
        'ines',
        'DELETE',
        `${R}/reactions?subject=${encodeURIComponent(subject)}&reaction=rocket`,
      )
      expect(off.json.counts).toEqual([
        { reaction: 'rocket', count: 1, mine: false },
        { reaction: 'eyes', count: 1, mine: true },
      ])
    }
  })

  test('refused: an unknown reaction, a subject that is not there', async () => {
    const h = harness()
    expect(
      (
        await h.call('PUT', `${R}/reactions`, {
          body: { subject: 'issue:1', reaction: 'fire' },
        })
      ).status,
    ).toBe(400)
    expect(
      (
        await h.call('PUT', `${R}/reactions`, {
          body: { subject: 'issue:99999', reaction: 'eyes' },
        })
      ).status,
    ).toBe(404)
    expect(
      (await h.call('GET', `${R}/reactions?subject=issue:1/comment:cmt_nope`))
        .status,
    ).toBe(404)
  })
})

describe('locks', () => {
  test('a locked issue takes comments and reactions only from people who can write', async () => {
    const h = harness()
    const { n } = await issueWithComment(h)
    expect(
      (
        await asPerson(h, 'stranger', 'PUT', `${R}/issues/${n}/lock`, {
          reason: 'too heated',
        })
      ).status,
    ).toBe(403)
    const locked = await h.call('PUT', `${R}/issues/${n}/lock`, {
      body: { reason: 'too heated' },
    })
    expect(locked.status).toBe(200)
    expect(locked.json.locked).toMatchObject({
      reason: 'too heated',
      by: 'dana',
    })

    const theirs = await asPerson(
      h,
      'stranger',
      'POST',
      `${R}/issues/${n}/comments`,
      {
        body: 'But…',
      },
    )
    expect(theirs.status).toBe(409)
    expect(theirs.json.detail).toContain('locked (too heated)')
    expect(
      (
        await asPerson(h, 'stranger', 'PUT', `${R}/reactions`, {
          subject: `issue:${n}`,
          reaction: '-1',
        })
      ).status,
    ).toBe(409)
    expect(
      (
        await asPerson(h, 'ines', 'POST', `${R}/issues/${n}/comments`, {
          body: 'Noted.',
        })
      ).status,
    ).toBe(201)

    const open = await h.call('DELETE', `${R}/issues/${n}/lock`)
    expect(open.json.locked).toBeNull()
    expect(
      (
        await asPerson(h, 'stranger', 'POST', `${R}/issues/${n}/comments`, {
          body: 'Thanks.',
        })
      ).status,
    ).toBe(201)
  })

  test('a locked change takes no line comments from people who cannot write', async () => {
    const h = harness()
    const locked = await h.call('PUT', `${R}/changes/216/lock`, {
      body: { reason: 'resolved' },
    })
    expect(locked.status).toBe(200)
    expect(locked.json.locked).toMatchObject({ reason: 'resolved' })
    const theirs = await asPerson(
      h,
      'stranger',
      'POST',
      `${R}/changes/216/comments`,
      {
        body: 'One more thing',
      },
    )
    expect(theirs.status).toBe(409)
  })
})
