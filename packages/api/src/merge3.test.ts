import { describe, expect, test } from 'bun:test'
import { hasMarkers, merge3 } from './merge3'

const base = 'one\ntwo\nthree\nfour\nfive\n'

describe('three-way merge', () => {
  test('changes on different lines both land', () => {
    expect(
      merge3(
        base,
        'ONE\ntwo\nthree\nfour\nfive\n',
        'one\ntwo\nthree\nfour\nFIVE\n',
      ),
    ).toEqual({ clean: true, text: 'ONE\ntwo\nthree\nfour\nFIVE\n' })
  })

  test('one side only, or the same change on both, is taken as is', () => {
    expect(merge3(base, base, 'x\n')).toEqual({ clean: true, text: 'x\n' })
    expect(merge3(base, 'y\n', base)).toEqual({ clean: true, text: 'y\n' })
    const both = 'one\nTWO\nthree\nfour\nfive\n'
    expect(merge3(base, both, both)).toEqual({ clean: true, text: both })
  })

  test('additions and deletions merge around each other', () => {
    expect(
      merge3(
        base,
        'zero\none\ntwo\nthree\nfour\nfive\n',
        'one\ntwo\nfour\nfive\nsix\n',
      ),
    ).toEqual({ clean: true, text: 'zero\none\ntwo\nfour\nfive\nsix\n' })
  })

  test('the same lines changed differently is a conflict, with markers', () => {
    const r = merge3(
      base,
      'one\ntwo\nTHREE (main)\nfour\nfive\n',
      'one\ntwo\nthree (change)\nfour\nfive\n',
      { ours: 'main', theirs: 'fix-cache' },
    )
    expect(r.clean).toBe(false)
    expect(r.text).toBe(
      'one\ntwo\n<<<<<<< main\nTHREE (main)\n=======\nthree (change)\n>>>>>>> fix-cache\nfour\nfive\n',
    )
    expect(hasMarkers(r.text)).toBe(true)
    expect(hasMarkers('a\n=== not a marker\n')).toBe(false)
  })

  test('a file with no ancestor, made differently on both sides, conflicts', () => {
    const r = merge3('', 'a\n', 'b\n')
    expect(r).toMatchObject({ clean: false, conflicts: 1 })
  })
})
