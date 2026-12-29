import { CHECK_KINDS, kindOf } from './quality'
import type { CheckKind, CheckQuality } from './quality'
import { globMatcher } from './glob'
import { touchedFiles } from './paths'

export const AREAS = [
  'rules',
  'ci',
  'dependencies',
  'environment',
  'database',
  'api',
  'infrastructure',
] as const
export type Area = (typeof AREAS)[number]

export const AREA_PATHS: Record<Area, ReadonlyArray<string>> = {
  rules: ['.source/**', '**/CODEOWNERS'],
  ci: [
    '.github/workflows/**',
    '.github/actions/**',
    '.gitlab-ci.yml',
    '.circleci/**',
    '.woodpecker/**',
    '.forgejo/workflows/**',
  ],
  dependencies: [
    '**/package.json',
    '**/bun.lock',
    '**/bun.lockb',
    '**/package-lock.json',
    '**/pnpm-lock.yaml',
    '**/yarn.lock',
    '**/Cargo.toml',
    '**/Cargo.lock',
    '**/go.mod',
    '**/go.sum',
    '**/pyproject.toml',
    '**/uv.lock',
    '**/poetry.lock',
    '**/requirements*.txt',
    '**/Gemfile',
    '**/Gemfile.lock',
    '**/package.blood',
    '**/package.lock',
    '.gitmodules',
  ],
  environment: ['**/.env', '**/.env.*', '**/.envrc'],
  database: [
    '**/migrations/**',
    '**/*.sql',
    '**/*.prisma',
    '**/schema.ts',
    '**/schema.rb',
  ],
  api: [
    '**/openapi*.json',
    '**/openapi*.yaml',
    '**/openapi*.yml',
    '**/*.proto',
    '**/*.graphql',
  ],
  infrastructure: [
    '**/Dockerfile',
    '**/Dockerfile.*',
    '**/docker-compose*.yml',
    '**/compose.yaml',
    '**/*.tf',
    '**/wrangler.toml',
    '**/wrangler.json',
    '**/wrangler.jsonc',
    '**/railway.toml',
    '**/railway.json',
    '**/k8s/**',
  ],
}

const matchers = AREAS.map(
  (area) => [area, AREA_PATHS[area].map(globMatcher)] as const,
)

export function areasOf(
  files: Iterable<string>,
): Array<{ area: Area; paths: Array<string> }> {
  const found = new Map<Area, Array<string>>()
  for (const path of files)
    for (const [area, globs] of matchers)
      if (globs.some((g) => g.test(path)))
        found.set(area, [...(found.get(area) ?? []), path])
  return AREAS.filter((e) => found.has(e)).map((area) => ({
    area,
    paths: found.get(area)!.sort(),
  }))
}

export type Expects = { areas?: Array<Area>; checks?: Array<CheckKind> }

export const AREA_NAMES: Record<Area, string> = {
  rules: 'rules',
  ci: 'CI',
  dependencies: 'dependencies',
  environment: 'environment',
  database: 'database',
  api: 'API',
  infrastructure: 'infrastructure',
}

export const CHECK_NAMES: Record<CheckKind, string> = {
  test: 'tests',
  lint: 'lint',
  typecheck: 'types',
  coverage: 'coverage',
  proof: 'proofs',
  build: 'build',
  scan: 'security scan',
}

export const listed = (names: ReadonlyArray<string>) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

export const namesOf = (areas: ReadonlyArray<Area>) =>
  listed(areas.map((a) => AREA_NAMES[a]))

const pick = <T extends string>(all: ReadonlyArray<T>, given: unknown) =>
  Array.isArray(given) ? all.filter((x) => given.includes(x)) : undefined

export function expectsOf(given: {
  areas?: unknown
  checks?: unknown
}): Expects | undefined {
  const areas = pick(AREAS, given.areas)
  const checks = pick(CHECK_KINDS, given.checks)
  if (!areas && !checks?.length) return undefined
  return { ...(areas ? { areas } : {}), ...(checks?.length ? { checks } : {}) }
}

export const mergeExpects = (
  had: Expects | undefined,
  given: Expects | null,
): Expects | undefined => (given ? expectsOf({ ...had, ...given }) : undefined)

type Check = {
  key: string
  name: string
  state: 'pending' | 'pass' | 'fail'
  tree: string
  updated: number
  quality?: CheckQuality
}

function proofOf(kind: CheckKind, checks: ReadonlyArray<Check>, tree: string) {
  const latest = new Map<string, Check>()
  for (const k of checks) {
    if (k.tree !== tree || kindOf(k) !== kind) continue
    const had = latest.get(k.key)
    if (!had || had.updated < k.updated) latest.set(k.key, k)
  }
  const states = [...latest.values()].map((k) => k.state)
  return states.includes('fail')
    ? ('fail' as const)
    : states.length === 0 || states.includes('pending')
      ? ('pending' as const)
      : ('pass' as const)
}

type Subject = {
  expects?: Expects
  checks: ReadonlyArray<Check>
  head: {
    tree: string
    files: Record<string, unknown>
    contents?: Record<string, unknown> | null
  }
}

export function impactOf(c: Subject) {
  const expected = c.expects?.areas
  const areas = areasOf(touchedFiles(c.head)).map((u) => ({
    area: u.area,
    expected: expected ? expected.includes(u.area) : null,
    files: u.paths.length,
    paths: u.paths.slice(0, 5),
  }))
  const unexpected = areas
    .filter((a) => a.expected === false)
    .map((a) => a.area)
  return {
    state: !areas.length
      ? ('none' as const)
      : unexpected.length
        ? ('unexpected' as const)
        : expected
          ? ('expected' as const)
          : ('unconfirmed' as const),
    summary: areas.length
      ? `Changes ${namesOf(areas.map((a) => a.area))}`
      : 'Changes code only',
    areas,
    unexpected,
    checks: (c.expects?.checks ?? []).map((kind) => ({
      kind,
      state: proofOf(kind, c.checks, c.head.tree),
    })),
  }
}

export const IMPACT_RULE = 'impact'

export function impactRequirement(c: Subject) {
  const k = impactOf(c)
  const base = {
    id: IMPACT_RULE,
    rule: 'Nothing unexpected changes',
    blocking: [] as Array<string>,
  }
  if (k.state === 'unexpected' || k.state === 'unconfirmed') {
    const open = k.areas.filter((a) => !a.expected)
    const names = open.map((a) => a.area)
    return {
      ...base,
      state: 'fail' as const,
      detail: `Changes ${namesOf(names)}, which nobody confirmed: ${open[0].paths[0]}${open[0].files > 1 ? ` and ${open[0].files - 1} more` : ''}.`,
      needs: {
        confirm: names,
        files: Object.fromEntries(open.map((a) => [a.area, a.paths])),
        body: {
          expects: {
            areas: AREAS.filter(
              (a) => names.includes(a) || c.expects?.areas?.includes(a),
            ),
          },
        },
      },
    }
  }
  const failed = k.checks.filter((p) => p.state === 'fail').map((p) => p.kind)
  const waiting = k.checks
    .filter((p) => p.state === 'pending')
    .map((p) => p.kind)
  if (failed.length || waiting.length)
    return {
      ...base,
      state: failed.length ? ('fail' as const) : ('pending' as const),
      detail: failed.length
        ? `Failed: ${listed(failed.map((x) => CHECK_NAMES[x]))}.`
        : `Waiting for ${listed(waiting.map((x) => CHECK_NAMES[x]))}.`,
      needs: { checks: [...failed, ...waiting], tree: c.head.tree },
    }
  return {
    ...base,
    state: 'pass' as const,
    detail: `${k.summary}.`,
    needs: null,
  }
}
