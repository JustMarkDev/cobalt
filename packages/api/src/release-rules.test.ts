import { describe, expect, test } from 'bun:test'
import { editRefusal, notesFromChanges } from './release-rules'

const c = (
  number: number,
  title: string,
  labels: Array<string> = [],
  day = 2,
) => ({
  number,
  title,
  labels,
  author: { handle: 'dana' },
  landed_at: `2026-11-0${day}T10:00:00.000Z`,
})

describe('notes from landed changes', () => {
  test('sorted by what the title or labels say, oldest first, after the last release', () => {
    const r = notesFromChanges(
      [
        c(4, 'fix(cache): bound the negative cache', [], 4),
        c(3, 'feat: mount over SSH', [], 3),
        c(2, 'Rewrite the index walker', [], 2),
        c(5, 'Crash on empty trees', ['bug'], 5),
        c(1, 'feat: too old', [], 1),
      ],
      Date.parse('2026-11-01T12:00:00.000Z'),
    )
    expect(r.notes).toEqual({
      added: ['Mount over SSH (#3)'],
      changed: ['Rewrite the index walker (#2)'],
      fixed: ['Bound the negative cache (#4)', 'Crash on empty trees (#5)'],
    })
    expect(r.changes).toEqual([2, 3, 4, 5])
  })

  test('an immutable release refuses everything but withdrawal', () => {
    const r = { tag: 'v1', immutable: true }
    expect(editRefusal(r, { withdrawn: 'bad' })).toBeNull()
    expect(editRefusal(r, { title: 'x', notes: {} })).toContain('title, notes')
    expect(editRefusal({ tag: 'v1' }, { draft: true })).toContain('withdraw')
  })
})
