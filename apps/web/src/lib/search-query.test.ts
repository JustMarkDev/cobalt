import { describe, expect, test } from 'bun:test'
import { withType } from './search-query'

describe('withType', () => {
  test('adds the tab type', () => {
    expect(withType('cache', 'changes')).toBe('cache type:change')
    expect(withType('gitfs', 'repos')).toBe('gitfs type:repo')
  })
  test('keeps a type the query already names', () => {
    expect(withType('type:issue cache', 'changes')).toBe('type:issue cache')
    expect(withType('cache is:changes', 'issues')).toBe('cache is:changes')
  })
  test('a state qualifier is not a type', () => {
    expect(withType('is:open cache', 'issues')).toBe('is:open cache type:issue')
  })
})
