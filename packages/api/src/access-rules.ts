import { globMatcher } from './glob'

export type AccessRule = {
  id: string
  kind: 'branch' | 'path'
  patterns: Array<string>
  except?: Array<string>
  readers: Array<string>
  createdBy: string
  created: number
}

export const MAX_ACCESS_RULES = 20
export const MAX_RULE_PATTERNS = 20
export const MAX_RULE_EXCEPT = 200
export const MAX_RULE_READERS = 50

export const TEAM_READER = 'role:write'

export type RuleViewer = {
  handle: string
  teams: ReadonlySet<string>
  all: boolean
  writes?: boolean
}

export type Hiding = Pick<AccessRule, 'kind' | 'patterns' | 'except'>

export const UNPUBLISHED_RULE = 'unpublished'

export function unpublishedRule(
  defaultBranch: string,
  published: ReadonlyArray<string>,
) {
  return {
    kind: 'branch' as const,
    patterns: ['**'],
    except: [...new Set([defaultBranch, 'fork/**', ...published])],
    readers: [TEAM_READER],
  }
}

export function readsRule(rule: AccessRule, v: RuleViewer | null) {
  if (!v) return false
  if (v.all) return true
  return rule.readers.some((r) =>
    r === TEAM_READER
      ? !!v.writes
      : r.startsWith('team:')
        ? v.teams.has(r.slice(5))
        : r === v.handle,
  )
}

export function hiddenRules(
  rules: ReadonlyArray<AccessRule>,
  v: RuleViewer | null,
): Array<AccessRule> {
  return rules.filter((r) => !readsRule(r, v))
}

const matchAny = (patterns: ReadonlyArray<string>) => {
  const ms = patterns.map(globMatcher)
  return (s: string) => ms.some((m) => m.test(s))
}

const covers = (r: Hiding) => {
  const hit = matchAny(r.patterns)
  const spared = matchAny(r.except ?? [])
  return (s: string) => hit(s) && !spared(s)
}

export function sparing<T extends Hiding>(
  rules: ReadonlyArray<T>,
  defaultBranch: string,
): Array<T> {
  return rules.map((r) =>
    r.kind === 'branch' && covers(r)(defaultBranch)
      ? { ...r, except: [...(r.except ?? []), defaultBranch] }
      : r,
  )
}

export const ruleView = (r: Hiding & { id: string }) => ({
  id: r.id,
  kind: r.kind,
  patterns: [...r.patterns],
  except: [...(r.except ?? [])],
})

export type RuleView = ReturnType<typeof ruleView>

export function branchHidden(hidden: ReadonlyArray<Hiding>, branch: string) {
  return hidden.some((r) => r.kind === 'branch' && covers(r)(branch))
}

export function pathHidden(hidden: ReadonlyArray<Hiding>, path: string) {
  return hidden.some((r) => r.kind === 'path' && covers(r)(path))
}

export function rulesOverChange(
  rules: ReadonlyArray<AccessRule>,
  c: { branch: string; files: Iterable<string> },
): Array<string> {
  const files = [...c.files]
  return rules
    .filter((r) =>
      r.kind === 'branch' ? covers(r)(c.branch) : files.some(covers(r)),
    )
    .map((r) => r.id)
}

export function changeVisible(
  rules: ReadonlyArray<AccessRule>,
  over: ReadonlyArray<string>,
  v: RuleViewer | null,
) {
  if (!over.length) return true
  return rules.filter((r) => over.includes(r.id)).every((r) => readsRule(r, v))
}

const PATTERN = /^[^\s\\]{1,200}$/

export function ruleProblems(
  body: {
    kind: string
    patterns: Array<string>
    except?: Array<string>
    readers: Array<string>
  },
  defaultBranch: string,
): Array<[string, string]> {
  const out: Array<[string, string]> = []
  if (!body.patterns.length)
    out.push(['/body/patterns', 'Name at least one glob.'])
  const wellFormed = (p: string) =>
    PATTERN.test(p) && !p.startsWith('/') && !p.split('/').includes('..')
  const spared = matchAny((body.except ?? []).filter(wellFormed))
  for (const [i, p] of (body.except ?? []).entries())
    if (!wellFormed(p))
      out.push([
        `/body/except/${i}`,
        `${p} is not a glob such as main or release/*.`,
      ])
  for (const [i, p] of body.patterns.entries()) {
    if (!wellFormed(p)) {
      out.push([
        `/body/patterns/${i}`,
        `${p} is not a glob such as secret/* or finance/**.`,
      ])
      continue
    }
    if (
      body.kind === 'branch' &&
      globMatcher(p).test(defaultBranch) &&
      !spared(defaultBranch)
    )
      out.push([
        `/body/patterns/${i}`,
        `${p} matches ${defaultBranch}, the default branch; a rule cannot hide it. Name it in except.`,
      ])
  }
  if (!body.readers.length)
    out.push([
      '/body/readers',
      'Name who may read it. Administrators always can.',
    ])
  return out
}
