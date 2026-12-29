import {
  MAX_ACCESS_RULES,
  MAX_RULE_EXCEPT,
  MAX_RULE_PATTERNS,
  TEAM_READER,
  UNPUBLISHED_RULE,
  branchHidden,
  unpublishedRule,
} from '@cobaltforge/api/access-rules'

export type VisibilityRule = {
  id: string
  kind: 'branch' | 'path'
  patterns: Array<string>
  except: Array<string>
  readers: Array<string>
}

export type Audience = 'public' | 'team' | 'people'

export type Step =
  | { op: 'put'; rule: VisibilityRule }
  | { op: 'delete'; id: string }

const covers = (r: VisibilityRule, branch: string) =>
  r.kind === 'branch' && branchHidden([r], branch)

const sameReaders = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
  [...a].sort().join('\n') === [...b].sort().join('\n')

export const keepsPrivate = (rules: ReadonlyArray<VisibilityRule>) =>
  rules.some((r) => r.id === UNPUBLISHED_RULE)

export function readersOf(
  rules: ReadonlyArray<VisibilityRule>,
  branch: string,
): Array<string> | null {
  const hit = rules.filter((r) => covers(r, branch))
  if (!hit.length) return null
  const named = hit.filter((r) => !r.readers.includes(TEAM_READER))
  return (named[0] ?? hit[0]).readers
}

export function audienceOf(
  rules: ReadonlyArray<VisibilityRule>,
  branch: string,
): Audience {
  const readers = readersOf(rules, branch)
  if (!readers) return 'public'
  return readers.includes(TEAM_READER) ? 'team' : 'people'
}

function uncover(r: VisibilityRule, branch: string): VisibilityRule | null {
  if (!covers(r, branch)) return r
  const patterns = r.patterns.filter((p) => p !== branch)
  if (!patterns.length) return null
  const next = { ...r, patterns }
  return covers(next, branch)
    ? { ...next, except: [...next.except, branch] }
    : next
}

function freshId(rules: ReadonlyArray<VisibilityRule>, base: string) {
  const taken = new Set(rules.map((r) => r.id))
  if (!taken.has(base)) return base
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`
}

export function withReaders(
  rules: ReadonlyArray<VisibilityRule>,
  branch: string,
  readers: ReadonlyArray<string> | null,
): Array<VisibilityRule> {
  const keeps = readers
    ? rules.find((r) => covers(r, branch) && sameReaders(r.readers, readers))
    : undefined
  const next = rules.flatMap((r) => {
    if (r === keeps) return [r]
    const left = uncover(r, branch)
    return left ? [left] : []
  })
  if (!readers || keeps) return next
  const spares = next.find(
    (r) =>
      r.kind === 'branch' &&
      sameReaders(r.readers, readers) &&
      r.except.includes(branch) &&
      covers({ ...r, except: r.except.filter((e) => e !== branch) }, branch),
  )
  if (spares)
    return next.map((r) =>
      r === spares ? { ...r, except: r.except.filter((e) => e !== branch) } : r,
    )
  const room = next.find(
    (r) =>
      r.kind === 'branch' &&
      r.id !== UNPUBLISHED_RULE &&
      !r.except.length &&
      sameReaders(r.readers, readers) &&
      r.patterns.length < MAX_RULE_PATTERNS,
  )
  if (room)
    return next.map((r) =>
      r === room ? { ...r, patterns: [...r.patterns, branch] } : r,
    )
  return [
    ...next,
    {
      id: freshId(next, readers.includes(TEAM_READER) ? 'team' : 'people'),
      kind: 'branch',
      patterns: [branch],
      except: [],
      readers: [...readers],
    },
  ]
}

export function withDefaultPrivate(
  rules: ReadonlyArray<VisibilityRule>,
  on: boolean,
  branches: ReadonlyArray<string>,
  defaultBranch: string,
): Array<VisibilityRule> {
  const others = branches.filter((b) => b !== defaultBranch)
  const rest = rules.filter((r) => r.id !== UNPUBLISHED_RULE)
  if (on) {
    const seen = others.filter((b) => audienceOf(rest, b) !== 'team')
    return [
      ...rest,
      {
        id: UNPUBLISHED_RULE,
        ...unpublishedRule(defaultBranch, seen),
      },
    ]
  }
  return others
    .filter(
      (b) =>
        audienceOf(rules, b) !== 'public' && audienceOf(rest, b) === 'public',
    )
    .reduce<Array<VisibilityRule>>(
      (all, b) => withReaders(all, b, [TEAM_READER]),
      rest,
    )
}

export function tooMany(rules: ReadonlyArray<VisibilityRule>) {
  return (
    rules.length > MAX_ACCESS_RULES ||
    rules.some((r) => r.except.length > MAX_RULE_EXCEPT)
  )
}

const same = (a: VisibilityRule, b: VisibilityRule) =>
  JSON.stringify([a.patterns, a.except, a.readers]) ===
  JSON.stringify([b.patterns, b.except, b.readers])

export function stepsBetween(
  from: ReadonlyArray<VisibilityRule>,
  to: ReadonlyArray<VisibilityRule>,
): Array<Step> {
  const had = new Map(from.map((r) => [r.id, r]))
  const kept = new Set(to.map((r) => r.id))
  const hides: Array<Step> = []
  const opens: Array<Step> = []
  for (const rule of to) {
    const was = had.get(rule.id)
    if (was && same(was, rule)) continue
    const widens =
      !!was &&
      (rule.except.some((e) => !was.except.includes(e)) ||
        was.patterns.some((p) => !rule.patterns.includes(p)))
    ;(widens ? opens : hides).push({ op: 'put', rule })
  }
  for (const r of from)
    if (!kept.has(r.id)) opens.push({ op: 'delete', id: r.id })
  return [...hides, ...opens]
}
