import { describe, expect, test } from 'bun:test'
import { judgeLfs } from './lfs-rules'
import type { LfsJudgement } from './lfs-rules'

const oid = (n: number) => n.toString(16).padStart(64, '0')

const base: LfsJudgement = {
  operation: 'upload',
  objects: [],
  stored: new Map(),
  caps: { fileBytes: 1_000, repoBytes: 5_000 },
  repoBytes: 0,
  roomBytes: 100_000,
}

const judge = (j: Partial<LfsJudgement>) => judgeLfs({ ...base, ...j })

describe('uploads', () => {
  test('a new file inside the limits is to be uploaded', () => {
    expect(judge({ objects: [{ oid: oid(1), size: 500 }] })).toEqual([
      { oid: oid(1), size: 500, act: 'upload' },
    ])
  })

  test('a file the repository already has is not sent again', () => {
    const stored = new Map([[oid(1), { size: 500, ready: true }]])
    expect(judge({ stored, objects: [{ oid: oid(1), size: 500 }] })).toEqual([
      { oid: oid(1), size: 500, act: 'have' },
    ])
  })

  test('a half-sent file is sent again', () => {
    const stored = new Map([[oid(1), { size: 500, ready: false }]])
    expect(
      judge({ stored, objects: [{ oid: oid(1), size: 500 }] })[0],
    ).toMatchObject({
      act: 'upload',
    })
  })

  test('an id that exists with another size is refused', () => {
    const stored = new Map([[oid(1), { size: 500, ready: true }]])
    expect(
      judge({ stored, objects: [{ oid: oid(1), size: 600 }] })[0],
    ).toMatchObject({
      error: { code: 422 },
    })
  })

  test('one file over the plan’s file size is refused, and says by how much', () => {
    const [v] = judge({ objects: [{ oid: oid(1), size: 1_001 }] })
    expect(v).toMatchObject({ error: { code: 422 } })
    expect((v as { error: { message: string } }).error.message).toContain(
      'at most 1 kB',
    )
  })

  test('files fill the repository in the order asked, and the rest are refused', () => {
    const v = judge({
      objects: [
        { oid: oid(1), size: 1_000 },
        { oid: oid(2), size: 1_000 },
        { oid: oid(3), size: 1_000 },
      ],
      repoBytes: 3_500,
    })
    expect(v.map((x) => ('act' in x ? x.act : x.error.code))).toEqual([
      'upload',
      507,
      507,
    ])
  })

  test('what the account has left is a limit too', () => {
    const v = judge({
      objects: [
        { oid: oid(1), size: 600 },
        { oid: oid(2), size: 600 },
      ],
      roomBytes: 1_000,
    })
    expect(v.map((x) => ('act' in x ? x.act : x.error.code))).toEqual([
      'upload',
      507,
    ])
  })

  test('the same file twice in one request is counted once', () => {
    const v = judge({
      objects: [
        { oid: oid(1), size: 800 },
        { oid: oid(1), size: 800 },
        { oid: oid(2), size: 800 },
      ],
      repoBytes: 3_000,
    })
    expect(v.map((x) => ('act' in x ? x.act : x.error.code))).toEqual([
      'upload',
      'upload',
      'upload',
    ])
  })

  test('an empty file is nothing to keep', () => {
    expect(judge({ objects: [{ oid: oid(1), size: 0 }] })[0]).toMatchObject({
      act: 'have',
    })
  })

  test('a bad id or size is refused', () => {
    const v = judge({
      objects: [
        { oid: 'nope', size: 5 },
        { oid: oid(1), size: -1 },
        { oid: oid(2), size: 1.5 },
        { oid: oid(3), size: Number.NaN },
      ],
    })
    for (const x of v) expect(x).toMatchObject({ error: { code: 422 } })
  })
})

describe('downloads', () => {
  const stored = new Map([
    [oid(1), { size: 500, ready: true }],
    [oid(2), { size: 500, ready: false }],
  ])

  test('what is there can be fetched, at the size it has', () => {
    expect(
      judge({
        operation: 'download',
        stored,
        objects: [{ oid: oid(1), size: 1 }],
      }),
    ).toEqual([{ oid: oid(1), size: 500, act: 'download' }])
  })

  test('what is missing or half-sent is not found', () => {
    const v = judge({
      operation: 'download',
      stored,
      objects: [
        { oid: oid(2), size: 500 },
        { oid: oid(9), size: 500 },
      ],
    })
    for (const x of v) expect(x).toMatchObject({ error: { code: 404 } })
  })

  test('limits do not stop a download', () => {
    expect(
      judge({
        operation: 'download',
        stored,
        caps: { fileBytes: 1, repoBytes: 1 },
        roomBytes: 0,
        objects: [{ oid: oid(1), size: 500 }],
      })[0],
    ).toMatchObject({ act: 'download' })
  })
})
