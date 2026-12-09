import { parse as parseYaml } from 'yaml'
/**
 * Quality as checks: lint, typecheck, tests, coverage and formal proofs are
 * checks with a kind, run by the repository's own pipelines or tools (there
 * is no verifier of ours), and `trust.require` in the policy file says which
 * a change must show on the tree that lands.
 */

export const CHECK_KINDS = [
  'test',
  'lint',
  'typecheck',
  'coverage',
  'proof',
  'build',
  'scan',
] as const
export type CheckKind = (typeof CHECK_KINDS)[number]

export const PROOF_TOOLS = [
  'tla',
  'dafny',
  'lean',
  'kani',
  'coq',
  'isabelle',
  'fstar',
  'other',
] as const
export type ProofTool = (typeof PROOF_TOOLS)[number]

export type CheckQuality = {
  kind: CheckKind
  /** Percent of lines covered, for a coverage check. */
  coverage?: number
  /** For a proof: the prover, what was proved, and the evidence upload. */
  proof?: {
    tool: ProofTool
    /** Properties or obligations stated, and how many were proved. */
    properties?: number
    proved?: number
    /** An `upl_` evidence upload holding the proof log or certificate. */
    evidence?: string
  }
}

/** What a check measures when it does not say: from its key or name. */
export function kindOf(c: {
  key: string
  name: string
  quality?: CheckQuality
}): CheckKind | null {
  if (c.quality) return c.quality.kind
  const s = `${c.key} ${c.name}`.toLowerCase()
  if (
    /\b(tla\+?|tlc|apalache|dafny|lean|kani|coq|isabelle|f\*|fstar|proof|verif(y|ication))\b/.test(
      s,
    )
  )
    return 'proof'
  if (/\bcoverage|codecov|coveralls\b/.test(s)) return 'coverage'
  if (/\b(typecheck|type-check|tsc|mypy|pyright|flow)\b/.test(s))
    return 'typecheck'
  if (/\b(lint|eslint|clippy|ruff|golangci|rubocop|oxlint|biome)\b/.test(s))
    return 'lint'
  if (/\b(test|tests|jest|vitest|pytest|cargo test|go test)\b/.test(s))
    return 'test'
  return null
}

export type TrustRequire = {
  tests?: boolean
  lint?: boolean
  typecheck?: boolean
  /** The least coverage, in percent, a coverage check must report. */
  coverage?: number
  /** A passing proof, by any prover or by one of these. */
  proof?: boolean | Array<ProofTool>
  /**
   * No dependency in the lockfiles of the tree that lands with a known
   * advisory: of high or critical severity, or of any.
   */
  vulnerabilities?: 'high' | 'any'
  /** Every commit of the change signed with an SSH key an account here added. */
  signed?: boolean
}

type Check = {
  id: string
  key: string
  name: string
  state: 'pending' | 'pass' | 'fail'
  tree: string
  updated: number
  quality?: CheckQuality
}

type Requirement = {
  id: string
  rule: string
  state: 'pass' | 'fail' | 'pending' | 'na'
  detail: string
  needs: Record<string, unknown> | null
  blocking: Array<string>
}

/** The newest check of each key on this tree, of this kind. */
function onTree(checks: ReadonlyArray<Check>, tree: string, kind: CheckKind) {
  const latest = new Map<string, Check>()
  for (const k of checks) {
    if (k.tree !== tree || kindOf(k) !== kind) continue
    const had = latest.get(k.key)
    if (!had || had.updated < k.updated) latest.set(k.key, k)
  }
  return [...latest.values()]
}

const LABEL: Record<'tests' | 'lint' | 'typecheck', [CheckKind, string]> = {
  tests: ['test', 'Tests pass'],
  lint: ['lint', 'Lint passes'],
  typecheck: ['typecheck', 'Types check'],
}

/** One requirement per thing `trust.require` asks for, on the head tree. */
export function trustRequirements(
  req: TrustRequire | undefined,
  checks: ReadonlyArray<Check>,
  tree: string,
): Array<Requirement> {
  if (!req) return []
  const out: Array<Requirement> = []
  for (const key of ['tests', 'lint', 'typecheck'] as const) {
    if (!req[key]) continue
    const [kind, rule] = LABEL[key]
    const runs = onTree(checks, tree, kind)
    const failed = runs.filter((k) => k.state === 'fail')
    const state = !runs.length
      ? 'pending'
      : failed.length
        ? 'fail'
        : runs.some((k) => k.state === 'pending')
          ? 'pending'
          : 'pass'
    out.push({
      id: `trust:${key}`,
      rule,
      state,
      detail: !runs.length
        ? `No ${kind} check on tree ${tree} yet.`
        : failed.length
          ? `${failed.map((k) => k.name).join(', ')} failed on tree ${tree}.`
          : state === 'pending'
            ? `${runs.map((k) => k.name).join(', ')} running on tree ${tree}.`
            : `${runs.map((k) => k.name).join(', ')} passed on tree ${tree}.`,
      needs: state === 'pass' ? null : { check_kind: kind, tree },
      blocking: failed.map((k) => k.id),
    })
  }
  if (req.coverage !== undefined) {
    const min = req.coverage
    const runs = onTree(checks, tree, 'coverage').filter(
      (k) => k.state !== 'pending' && k.quality?.coverage !== undefined,
    )
    const best = runs.sort((a, b) => b.updated - a.updated).at(0)
    const pct = best?.quality?.coverage
    out.push({
      id: 'trust:coverage',
      rule: `Coverage at least ${min}%`,
      state: pct === undefined ? 'pending' : pct >= min ? 'pass' : 'fail',
      detail:
        pct === undefined
          ? `No coverage reported for tree ${tree} yet.`
          : `${best!.name} reports ${pct}% on tree ${tree}; the policy wants ${min}%.`,
      needs: pct !== undefined && pct >= min ? null : { coverage: min, tree },
      blocking: pct !== undefined && pct < min ? [best!.id] : [],
    })
  }
  if (req.proof) {
    const tools = Array.isArray(req.proof) ? req.proof : null
    const runs = onTree(checks, tree, 'proof').filter(
      (k) =>
        !tools || (k.quality?.proof && tools.includes(k.quality.proof.tool)),
    )
    const passed = runs.filter((k) => k.state === 'pass')
    const failed = runs.filter((k) => k.state === 'fail')
    const what = tools ? `a ${tools.join(' or ')} proof` : 'a proof'
    out.push({
      id: 'trust:proof',
      rule: `A proof holds (${tools ? tools.join(', ') : 'any prover'})`,
      state: failed.length ? 'fail' : passed.length ? 'pass' : 'pending',
      detail: failed.length
        ? `${failed.map((k) => k.name).join(', ')} failed on tree ${tree}.`
        : passed.length
          ? passed
              .map((k) => {
                const p = k.quality?.proof
                return p?.properties !== undefined
                  ? `${k.name}: ${p.proved ?? p.properties} of ${p.properties} properties proved`
                  : `${k.name} passed`
              })
              .join('; ') + ` on tree ${tree}.`
          : `No ${what} reported for tree ${tree} yet.`,
      needs: passed.length ? null : { proof: tools ?? true, tree },
      blocking: failed.map((k) => k.id),
    })
  }
  return out
}

/** `trust:` in the policy file: `require:` and what it asks. */
export function readTrust(
  raw: unknown,
  err: (path: string, message: string) => void,
): TrustRequire | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    err('', 'trust is a map with require.')
    return undefined
  }
  const t = raw as Record<string, unknown>
  for (const k of Object.keys(t))
    if (k !== 'require') err(k, `Unknown key ${k}. Use require.`)
  const r = t.require
  if (r === undefined || r === null) return {}
  if (typeof r !== 'object' || Array.isArray(r)) {
    err('require', 'require is a map: tests, lint, typecheck, coverage, proof.')
    return undefined
  }
  const out: TrustRequire = {}
  for (const [k, v] of Object.entries(r as Record<string, unknown>)) {
    if (k === 'tests' || k === 'lint' || k === 'typecheck' || k === 'signed') {
      if (typeof v !== 'boolean') err(`require.${k}`, `${k} is true or false.`)
      else out[k] = v
    } else if (k === 'coverage') {
      if (typeof v !== 'number' || v < 0 || v > 100)
        err('require.coverage', 'coverage is a percent, 0 to 100.')
      else out.coverage = v
    } else if (k === 'proof') {
      if (typeof v === 'boolean') out.proof = v
      else if (
        Array.isArray(v) &&
        v.length &&
        v.every((x) => (PROOF_TOOLS as ReadonlyArray<unknown>).includes(x))
      )
        out.proof = v as Array<ProofTool>
      else
        err(
          'require.proof',
          `proof is true, or a list of provers: ${PROOF_TOOLS.join(', ')}.`,
        )
    } else if (k === 'vulnerabilities') {
      if (v !== 'high' && v !== 'any')
        err('require.vulnerabilities', 'vulnerabilities is high or any.')
      else out.vulnerabilities = v
    } else
      err(
        `require.${k}`,
        `Unknown key ${k}. Use tests, lint, typecheck, coverage, proof, vulnerabilities or signed.`,
      )
  }
  return out
}

/** What a check report says it measures, or undefined when it says nothing. */
export function qualityOfReport(b: {
  kind?: CheckKind
  coverage?: number
  proof?: CheckQuality['proof']
}): CheckQuality | undefined {
  const kind =
    b.kind ??
    (b.proof ? 'proof' : b.coverage !== undefined ? 'coverage' : undefined)
  if (!kind) return undefined
  return {
    kind,
    ...(b.coverage !== undefined ? { coverage: b.coverage } : {}),
    ...(b.proof ? { proof: b.proof } : {}),
  }
}

/** `trust.require` of a policy file's text, or undefined when it asks nothing or does not read. */
export function trustOfPolicy(text: string): TrustRequire | undefined {
  try {
    const doc = parseYaml(text) as { trust?: unknown } | null
    return readTrust(doc?.trust, () => undefined)
  } catch {
    return undefined
  }
}
