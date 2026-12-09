import { describe, expect, test } from 'bun:test'
import {
  codeownersRequirement,
  ownedFiles,
  ownersOf,
  parseCodeowners,
  reviewersFor,
} from './codeowners'

const FILE = `# Owners of gitfs
*                 @dana
/docs/            @ines @northwind/writers   # the docs team too
*.rs              @hollis
src/vendor/
apps/**/config    @dana
`

describe('parsing CODEOWNERS', () => {
  test('rules with their lines; comments and blank lines skipped', () => {
    const { rules, errors } = parseCodeowners(FILE)
    expect(errors).toEqual([])
    expect(rules).toEqual([
      { line: 2, pattern: '*', owners: ['dana'] },
      { line: 3, pattern: '/docs/', owners: ['ines', 'northwind/writers'] },
      { line: 4, pattern: '*.rs', owners: ['hollis'] },
      { line: 5, pattern: 'src/vendor/', owners: [] },
      { line: 6, pattern: 'apps/**/config', owners: ['dana'] },
    ])
  })

  test('errors say the line', () => {
    const { rules, errors } = parseCodeowners(
      'docs/ dana@example.com\n!secret @dana\n[ab].md @dana\nok @ines @not/a/team\n',
    )
    expect(errors).toEqual([
      {
        line: 1,
        message:
          'dana@example.com: owners are @handles or @org/team, not email addresses.',
      },
      { line: 2, message: '!secret: negated patterns are not supported.' },
      {
        line: 3,
        message: '[ab].md: character ranges ([...]) are not supported.',
      },
      {
        line: 4,
        message: '@not/a/team is not an owner: use @handle or @org/team.',
      },
    ])
    expect(rules.map((r) => [r.line, r.owners])).toEqual([
      [1, []],
      [4, ['ines']],
    ])
  })
})

describe('matching', () => {
  const of = ownersOf(parseCodeowners(FILE).rules)

  test('the last matching rule wins, with gitignore anchoring', () => {
    expect(of('README.md')).toEqual(['dana'])
    expect(of('docs/guide.md')).toEqual(['ines', 'northwind/writers'])
    expect(of('src/docs/note.md')).toEqual(['dana'])
    expect(of('src/lib.rs')).toEqual(['hollis'])
    expect(of('deep/in/tree/mod.rs')).toEqual(['hollis'])
    expect(of('src/vendor/zlib/zlib.rs')).toEqual([])
    expect(of('apps/web/config')).toEqual(['dana'])
    expect(of('apps/web/config/site.json')).toEqual(['dana'])
  })

  test('a file nobody is named for is not owned', () => {
    const owned = ownedFiles(parseCodeowners(FILE).rules, [
      'src/vendor/zlib/zlib.rs',
      'docs/a.md',
      'src/lib.rs',
    ])
    expect(owned.map((f) => f.path)).toEqual(['docs/a.md', 'src/lib.rs'])
  })
})

describe('reviews from code owners', () => {
  const owned = ownedFiles(parseCodeowners(FILE).rules, [
    'docs/a.md',
    'src/lib.rs',
  ])
  const members = (t: string) =>
    t === 'northwind/writers' ? ['mo', 'kai'] : []

  test('owners are asked, teams expanded, never the author', () => {
    expect(reviewersFor(owned, members, 'hollis')).toEqual([
      'ines',
      'kai',
      'mo',
    ])
  })

  test('each owned file needs one of its owners', () => {
    expect(
      codeownersRequirement(owned, new Set(['ines']), members),
    ).toMatchObject({
      state: 'pending',
      needs: { approve_from: ['hollis'] },
    })
    expect(
      codeownersRequirement(owned, new Set(['kai', 'hollis']), members),
    ).toMatchObject({ state: 'pass', needs: null })
    expect(codeownersRequirement([], new Set(), members)).toBeNull()
  })
})
