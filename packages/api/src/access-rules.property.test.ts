import { describe, expect, test } from 'bun:test'
import {
  branchHidden,
  changeVisible,
  hiddenRules,
  pathHidden,
  readsRule,
  rulesOverChange,
} from './access-rules'
import type { AccessRule, RuleViewer } from './access-rules'

// Deterministic property tests for the pure access-rule core. The existing
// integration tests cover HTTP behaviour; these check the laws every rule
// must obey, over generated rules, viewers, refs and paths.

const HANDLES = ['dana', 'ines', 'hollis', 'mika']
const TEAMS = ['core', 'release', 'security']
const READERS = [...HANDLES, ...TEAMS.map((t) => `team:${t}`)]
const GLOBS = [
  '*',
  '**',
  'main',
  'release/*',
  'feature/**',
  'src/**',
  'tests/**',
  'docs/*.md',
  'secret/**',
  '**/*.ts',
]
const BRANCHES = [
  'main',
  'release/1.0',
  'feature/x',
  'secret/deal',
  'docs/readme',
]
const PATHS = ['src/a.ts', 'tests/a.ts', 'docs/x.md', 'secret/key', 'README.md']

function picker(seed: number) {
  let state = seed >>> 0
  return (below: number) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    return state % below
  }
}

function makeRule(pick: (below: number) => number, id: number): AccessRule {
  return {
    id: `r${id}`,
    kind: pick(2) === 0 ? 'branch' : 'path',
    patterns: Array.from(
      { length: 1 + pick(3) },
      () => GLOBS[pick(GLOBS.length)],
    ),
    readers: Array.from(
      { length: pick(5) },
      () => READERS[pick(READERS.length)],
    ),
    createdBy: 'dana',
    created: 0,
  }
}

function makeViewer(pick: (below: number) => number): RuleViewer {
  const teams = new Set<string>()
  for (const team of TEAMS) if (pick(3) === 0) teams.add(team)
  return {
    handle: HANDLES[pick(HANDLES.length)],
    teams,
    all: pick(10) === 0,
  }
}

function makeChange(pick: (below: number) => number) {
  return {
    branch: BRANCHES[pick(BRANCHES.length)],
    files: Array.from({ length: pick(4) }, () => PATHS[pick(PATHS.length)]),
  }
}

describe('access rule laws', () => {
  test('readable and hidden partition every rule', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const pick = picker(seed)
      const rules = Array.from({ length: pick(6) }, (_, i) => makeRule(pick, i))
      const viewer = makeViewer(pick)
      const hidden = hiddenRules(rules, viewer)
      for (const rule of rules)
        expect(hidden.includes(rule)).toBe(!readsRule(rule, viewer))
    }
  })

  test('an administrator reads every rule and every change', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const pick = picker(seed)
      const rules = Array.from({ length: pick(6) }, (_, i) => makeRule(pick, i))
      const admin = { handle: 'dana', teams: new Set<string>(), all: true }
      expect(hiddenRules(rules, admin)).toEqual([])
      expect(
        changeVisible(rules, rulesOverChange(rules, makeChange(pick)), admin),
      ).toBe(true)
    }
  })

  test('a change with no overlapping rule is always visible', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const pick = picker(seed)
      const rules = Array.from({ length: pick(5) }, (_, i) => makeRule(pick, i))
      const change = makeChange(pick)
      if (rulesOverChange(rules, change).length === 0)
        expect(changeVisible(rules, [], makeViewer(pick))).toBe(true)
    }
  })

  test('adding the viewer to readers never hides a visible change', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const pick = picker(seed)
      const rules = Array.from({ length: pick(6) }, (_, i) => makeRule(pick, i))
      const viewer = { ...makeViewer(pick), all: false }
      const change = makeChange(pick)
      const over = rulesOverChange(rules, change)
      const before = changeVisible(rules, over, viewer)
      const widened = rules.map((rule) => ({
        ...rule,
        readers: [...rule.readers, viewer.handle],
      }))
      if (before) expect(changeVisible(widened, over, viewer)).toBe(true)
    }
  })

  test('one hidden overlapping rule makes the change invisible', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const pick = picker(seed)
      const rules = Array.from({ length: pick(6) }, (_, i) => makeRule(pick, i))
      const viewer = makeViewer(pick)
      const change = makeChange(pick)
      const over = rulesOverChange(rules, change)
      const hidden = new Set(hiddenRules(rules, viewer).map((r) => r.id))
      if (over.some((id) => hidden.has(id)))
        expect(changeVisible(rules, over, viewer)).toBe(false)
    }
  })

  test('refs ignore path rules and paths ignore branch rules', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const pick = picker(seed)
      const rules = Array.from({ length: pick(6) }, (_, i) => makeRule(pick, i))
      const hidden = hiddenRules(rules, makeViewer(pick))
      const branches = hidden.filter((r) => r.kind === 'branch')
      const paths = hidden.filter((r) => r.kind === 'path')
      const branch = BRANCHES[pick(BRANCHES.length)]
      const path = PATHS[pick(PATHS.length)]
      expect(branchHidden(hidden, branch)).toBe(branchHidden(branches, branch))
      expect(pathHidden(hidden, path)).toBe(pathHidden(paths, path))
    }
  })

  test('adding a hidden rule never un-hides a ref or path', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const pick = picker(seed)
      const rules = Array.from({ length: pick(5) }, (_, i) => makeRule(pick, i))
      const viewer = makeViewer(pick)
      const extra = makeRule(pick, 99)
      const before = hiddenRules(rules, viewer)
      const after = hiddenRules([...rules, extra], viewer)
      const branch = BRANCHES[pick(BRANCHES.length)]
      const path = PATHS[pick(PATHS.length)]
      if (branchHidden(before, branch))
        expect(branchHidden(after, branch)).toBe(true)
      if (pathHidden(before, path)) expect(pathHidden(after, path)).toBe(true)
    }
  })

  test('a null viewer reads no rule and sees no restricted change', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const pick = picker(seed)
      const rules = Array.from({ length: pick(4) }, (_, i) => makeRule(pick, i))
      for (const rule of rules) expect(readsRule(rule, null)).toBe(false)
      const change = makeChange(pick)
      const over = rulesOverChange(rules, change)
      if (over.length > 0) expect(changeVisible(rules, over, null)).toBe(false)
    }
  })
})
