import { describe, expect, test } from 'bun:test'
import { blocks, problemsOf, resolveAll, resolveBlock } from './conflicts'

const merged = [
  'const a = 1',
  '<<<<<<< main',
  'const b = 2',
  '=======',
  'const b = 3',
  '>>>>>>> tides',
  'const c = 4',
  '<<<<<<< main',
  'one()',
  '=======',
  'two()',
  '>>>>>>> tides',
  '',
].join('\n')

describe('conflict blocks', () => {
  test('are read in order', () => {
    expect(blocks(merged)).toEqual([
      { base: 'const b = 2\n', change: 'const b = 3\n' },
      { base: 'one()\n', change: 'two()\n' },
    ])
  })

  test('one is resolved, the other kept', () => {
    const once = resolveBlock(merged, 1, 'both')
    expect(blocks(once)).toHaveLength(1)
    expect(once.endsWith('one()\ntwo()\n')).toBe(true)
    expect(resolveBlock(once, 0, 'change')).toBe(
      'const a = 1\nconst b = 3\nconst c = 4\none()\ntwo()\n',
    )
  })

  test('all at once', () => {
    expect(resolveAll(merged, 'base')).toBe(
      'const a = 1\nconst b = 2\nconst c = 4\none()\n',
    )
  })
})

describe('problems', () => {
  test('markers left are errors on their line', () => {
    const p = problemsOf('a.ts', merged)
    expect(p.map((x) => x.line)).toEqual([2, 4, 6, 8, 10, 12])
    expect(p.every((x) => x.level === 'error')).toBe(true)
  })

  test('broken JSON says where', () => {
    const p = problemsOf('package.json', '{\n  "a": 1,\n  "b": \n}\n')
    expect(p).toHaveLength(1)
    expect(p[0].line).toBe(4)
    expect(p[0].level).toBe('error')
    expect(p[0].message).toContain('JSON')
  })

  test('an unclosed bracket warns, strings and comments do not count', () => {
    expect(problemsOf('a.ts', 'f("(", `{`) // )\n/* [ */\n')).toEqual([])
    const p = problemsOf('a.ts', 'function f() {\n  if (x) {\n    y()\n}\n')
    expect(p).toEqual([
      { line: 1, level: 'warning', message: 'This { is never closed.' },
    ])
    expect(problemsOf('a.rs', 'fn f() { )')[0].message).toContain(
      'closes the {',
    )
  })

  test('a clean file has none, and prose is not bracket-checked', () => {
    expect(problemsOf('a.ts', 'const x = [1, 2]\n')).toEqual([])
    expect(problemsOf('README.md', 'a (b\n')).toEqual([])
  })
})
