import { globMatcher } from './glob'
import type { GlobMatcher } from './glob'

/**
 * CODEOWNERS, as GitHub reads it: one rule per line, a path pattern and the
 * people or teams who own what it matches. The last rule that matches a file
 * wins. Shared by both stores.
 */

/** Where the file is looked for, in this order; the first one found is read. */
export const CODEOWNERS_PATHS = [
  '.github/CODEOWNERS',
  'CODEOWNERS',
  'docs/CODEOWNERS',
] as const

export const MAX_CODEOWNERS_BYTES = 3 * 1024 * 1024

export type CodeownersRule = {
  line: number
  pattern: string
  /** `user` or `org/team`, without the @ */
  owners: Array<string>
}

export type CodeownersError = { line: number; message: string }

export type Codeowners = {
  rules: Array<CodeownersRule>
  errors: Array<CodeownersError>
}

const OWNER =
  /^@([A-Za-z0-9][A-Za-z0-9-]{0,38})(?:\/([A-Za-z0-9][A-Za-z0-9._-]{0,99}))?$/

export function parseCodeowners(text: string): Codeowners {
  const rules: Array<CodeownersRule> = []
  const errors: Array<CodeownersError> = []
  if (text.length > MAX_CODEOWNERS_BYTES)
    return {
      rules,
      errors: [{ line: 1, message: 'The file is over 3 MB; it is not read.' }],
    }
  const lines = text.split(/\r?\n/)
  lines.forEach((raw, i) => {
    const line = i + 1
    const kept = raw.replace(/(^|\s)#.*$/, '').trim()
    if (!kept) return
    const [pattern = '', ...owners] = kept.split(/\s+/)
    if (pattern.startsWith('!')) {
      errors.push({
        line,
        message: `${pattern}: negated patterns are not supported.`,
      })
      return
    }
    if (/[[\]]/.test(pattern)) {
      errors.push({
        line,
        message: `${pattern}: character ranges ([...]) are not supported.`,
      })
      return
    }
    if (pattern.startsWith('\\#')) {
      errors.push({ line, message: `${pattern}: escaped # is not supported.` })
      return
    }
    const good: Array<string> = []
    for (const o of owners) {
      if (o.includes('@') && !o.startsWith('@')) {
        errors.push({
          line,
          message: `${o}: owners are @handles or @org/team, not email addresses.`,
        })
        continue
      }
      const m = OWNER.exec(o)
      if (!m) {
        errors.push({
          line,
          message: `${o} is not an owner: use @handle or @org/team.`,
        })
        continue
      }
      good.push(m[2] ? `${m[1]}/${m[2]}`.toLowerCase() : m[1].toLowerCase())
    }
    rules.push({ line, pattern, owners: good })
  })
  return { rules, errors }
}

/** The glob matchers for a CODEOWNERS pattern, with gitignore's anchoring. */
function matchersOf(pattern: string): Array<GlobMatcher> {
  let p = pattern
  const dir = p.endsWith('/')
  if (dir) p = p.slice(0, -1)
  const anchored = p.startsWith('/') || p.includes('/')
  if (p.startsWith('/')) p = p.slice(1)
  if (p === '*' || p === '') return [globMatcher('**')]
  const base = anchored ? p : `**/${p}`
  return dir
    ? [globMatcher(`${base}/**`)]
    : [globMatcher(base), globMatcher(`${base}/**`)]
}

export type OwnersOf = (path: string) => Array<string> | null

/** Who owns a path: the owners of the last rule that matches, or null. */
export function ownersOf(rules: ReadonlyArray<CodeownersRule>): OwnersOf {
  const compiled = rules.map((r) => ({ r, m: matchersOf(r.pattern) }))
  return (path) => {
    for (let i = compiled.length - 1; i >= 0; i--)
      if (compiled[i].m.some((m) => m.test(path))) return compiled[i].r.owners
    return null
  }
}

/**
 * Who must approve, by file: each owned file with its owners (people, teams
 * as `org/team`). Files whose last matching rule names nobody are not owned.
 */
export function ownedFiles(
  rules: ReadonlyArray<CodeownersRule>,
  files: Iterable<string>,
): Array<{ path: string; owners: Array<string> }> {
  const of = ownersOf(rules)
  const out: Array<{ path: string; owners: Array<string> }> = []
  for (const path of files) {
    const owners = of(path)
    if (owners?.length) out.push({ path, owners })
  }
  return out
}

/**
 * The codeowners requirement: every owned file the change touches needs an
 * approval from one of its owners. `members` expands `org/team`.
 */
export function codeownersRequirement(
  owned: ReadonlyArray<{ path: string; owners: Array<string> }>,
  approvals: ReadonlySet<string>,
  members: (team: string) => ReadonlyArray<string>,
) {
  if (owned.length === 0) return null
  const approved = new Set([...approvals].map((h) => h.toLowerCase()))
  const people = (owners: ReadonlyArray<string>) =>
    owners.flatMap((o) => (o.includes('/') ? members(o) : [o]))
  const missing = owned.filter(
    (f) => !people(f.owners).some((h) => approved.has(h.toLowerCase())),
  )
  const need = [...new Set(missing.flatMap((f) => f.owners))]
  return {
    id: 'codeowners',
    rule: 'Code owners approved what they own',
    state: missing.length ? ('pending' as const) : ('pass' as const),
    detail: missing.length
      ? `${missing.length} owned file${missing.length === 1 ? '' : 's'} wait${missing.length === 1 ? 's' : ''} for ${need.map((o) => `@${o}`).join(', ')}: ${missing
          .slice(0, 3)
          .map((f) => f.path)
          .join(', ')}${missing.length > 3 ? '…' : ''}.`
      : `Every owned file has its owners' approval.`,
    needs: missing.length ? { approve_from: need } : null,
    blocking: [],
  }
}

/** The people to ask for a review: owners of what changed, teams expanded, not the author. */
export function reviewersFor(
  owned: ReadonlyArray<{ owners: Array<string> }>,
  members: (team: string) => ReadonlyArray<string>,
  author: string,
): Array<string> {
  const out = new Set<string>()
  for (const f of owned)
    for (const o of f.owners)
      for (const h of o.includes('/') ? members(o) : [o])
        if (h.toLowerCase() !== author.toLowerCase()) out.add(h.toLowerCase())
  return [...out].sort()
}

/** What a repository keeps of its CODEOWNERS file, read at a commit. */
export type StoredCodeowners = {
  path: string
  sha: string
  rules: Array<CodeownersRule>
  errors: Array<CodeownersError>
  /** Members of each `org/team` the file names, when it was read. */
  teams: Record<string, Array<string>>
}

/** Owned files and the reviewers to ask, for a change touching `files`. */
export function ownersForChange(
  stored: Pick<StoredCodeowners, 'rules' | 'teams'> | null | undefined,
  files: Iterable<string>,
  author: string,
) {
  if (!stored) return { owned: [], reviewers: [] }
  const owned = ownedFiles(stored.rules, files)
  const members = (t: string) => stored.teams[t] ?? []
  return { owned, reviewers: reviewersFor(owned, members, author) }
}
