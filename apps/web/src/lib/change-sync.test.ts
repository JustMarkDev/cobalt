import { describe, expect, test } from 'bun:test'
import { branchFor, compatibility } from './change-sync'

describe('branch names', () => {
  test('the number first, then the title as it was', () => {
    expect(branchFor(216, 'Cache negative ref lookups')).toBe(
      'cb/216-cache-negative-ref-lookups',
    )
    expect(branchFor(7, 'Show cache stats in `gitfs doctor`!')).toBe(
      'cb/7-show-cache-stats-in-gitfs-doctor',
    )
    expect(branchFor(9, '???')).toBe('cb/9')
  })
})

describe('what travels', () => {
  test('comparing patch sets never leaves cobalt', () => {
    for (const host of ['github', 'gitlab', 'codeberg', 'gitea'] as const) {
      const ids = compatibility(host).native.map((f) => f.id)
      expect(ids).toContain('interdiff')
      expect(ids).toContain('carry')
    }
  })

  test('reviews are partial on GitLab only', () => {
    const partial = (h: 'github' | 'gitlab') =>
      compatibility(h).partial.map((f) => f.id)
    expect(partial('gitlab')).toContain('reviews')
    expect(partial('github')).not.toContain('reviews')
  })
})
