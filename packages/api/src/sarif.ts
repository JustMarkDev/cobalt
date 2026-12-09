/**
 * SARIF 2.1.0, the format scanners share (CodeQL, Semgrep, Bandit, gosec,
 * ESLint, Trivy and more), read into findings: file, line, severity, the
 * rule and what to do. Scanners plug in by running in a pipeline and
 * sending their SARIF; there is no scanning engine of ours.
 */

export const CATEGORIES = [
  'security',
  'correctness',
  'reliability',
  'performance',
  'quality',
  'tests',
] as const
export type FindingCategory = (typeof CATEGORIES)[number]

export type NormalFinding = {
  severity: 'high' | 'medium' | 'low'
  category: FindingCategory
  rule: string | null
  tool: string
  file: string
  line: number
  title: string
  body: string
  prompt: string | null
}

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj =>
  Boolean(x) && typeof x === 'object' && !Array.isArray(x)
const str = (x: unknown) => (typeof x === 'string' ? x : null)
const arr = (x: unknown) => (Array.isArray(x) ? (x as Array<unknown>) : [])

/** A CWE named by a rule's tags (`external/cwe/cwe-89`, `CWE-89`). */
function cweOf(tags: Array<string>) {
  for (const t of tags) {
    const m = /cwe[-/]?(\d+)/i.exec(t)
    if (m) return `CWE-${m[1]}`
  }
  return null
}

/** `security-severity` (CVSS-like, 0–10) first, then the result's level. */
function severityOf(level: string | null, score: number | null) {
  if (score !== null) return score >= 7 ? 'high' : score >= 4 ? 'medium' : 'low'
  return level === 'error' ? 'high' : level === 'warning' ? 'medium' : 'low'
}

/** A path from a SARIF location, relative to the repository root. */
function pathOf(uri: string, base: string | null) {
  let p = decodeURIComponent(uri.replace(/^file:\/\//, ''))
  if (base)
    p = p.replace(
      new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/?`),
      '',
    )
  return p.replace(/^\.?\//, '')
}

/**
 * The findings in a SARIF log, and why any result was left out. Paths are
 * made relative to the repository with `%SRCROOT%` and `file://` removed.
 */
export function readSarif(log: unknown): {
  findings: Array<NormalFinding>
  skipped: Array<string>
} {
  const findings: Array<NormalFinding> = []
  const skipped: Array<string> = []
  if (!isObj(log) || !Array.isArray(log.runs))
    return { findings, skipped: ['Not a SARIF log: it has no runs.'] }
  for (const run of arr(log.runs)) {
    if (!isObj(run)) continue
    const driver =
      isObj(run.tool) && isObj(run.tool.driver) ? run.tool.driver : {}
    const tool = str(driver.name) ?? 'scanner'
    const rules = new Map<string, Obj>()
    for (const r of arr(driver.rules))
      if (isObj(r) && str(r.id)) rules.set(str(r.id)!, r)
    const base =
      isObj(run.originalUriBaseIds) && isObj(run.originalUriBaseIds.SRCROOT)
        ? (str(run.originalUriBaseIds.SRCROOT.uri)?.replace(/^file:\/\//, '') ??
          null)
        : null
    for (const res of arr(run.results)) {
      if (!isObj(res)) continue
      const ruleId =
        str(res.ruleId) ?? (isObj(res.rule) ? str(res.rule.id) : null)
      const rule = ruleId ? rules.get(ruleId) : undefined
      const props = isObj(rule?.properties) ? rule.properties : {}
      const tags = arr(props.tags).filter(
        (t): t is string => typeof t === 'string',
      )
      const score = Number(props['security-severity'])
      const loc = arr(res.locations)[0]
      const phys =
        isObj(loc) && isObj(loc.physicalLocation) ? loc.physicalLocation : null
      const uri =
        phys && isObj(phys.artifactLocation)
          ? str(phys.artifactLocation.uri)
          : null
      const line =
        phys && isObj(phys.region) && typeof phys.region.startLine === 'number'
          ? phys.region.startLine
          : 1
      const message = isObj(res.message) ? (str(res.message.text) ?? '') : ''
      if (!uri) {
        skipped.push(`${tool} ${ruleId ?? 'result'}: no file named.`)
        continue
      }
      const cwe = cweOf(tags)
      const security =
        !!cwe || tags.some((t) => /security/i.test(t)) || Number.isFinite(score)
      const help =
        (isObj(rule?.help) ? str(rule.help.text) : null) ??
        (isObj(rule?.fullDescription) ? str(rule.fullDescription.text) : null)
      const fix = arr(res.fixes)[0]
      const fixText =
        isObj(fix) && isObj(fix.description) ? str(fix.description.text) : null
      const short =
        (isObj(rule?.shortDescription)
          ? str(rule.shortDescription.text)
          : null) ?? message.split('\n')[0]
      findings.push({
        severity: severityOf(
          str(res.level),
          Number.isFinite(score) ? score : null,
        ),
        category: security ? 'security' : 'quality',
        rule: cwe ?? ruleId,
        tool,
        file: pathOf(uri, base),
        line: Math.max(1, Math.trunc(line)),
        title: (short || ruleId || 'Finding').slice(0, 200),
        body: [message, help, ruleId && cwe ? `Rule ${ruleId}.` : null]
          .filter(Boolean)
          .join('\n\n')
          .slice(0, 65536),
        prompt: fixText
          ? `Fix ${pathOf(uri, base)} line ${line}: ${fixText}`
          : null,
      })
    }
  }
  return { findings, skipped }
}
