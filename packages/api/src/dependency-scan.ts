import { isLockfile, lookupable, readLockfile, uniqueDeps } from './deps'
import type { Dependency } from './deps'
import type { Advisory, Severity } from './osv'
import type { DomainPort } from './domain/port'

export type Vulnerable = { dep: Dependency; advisories: Array<Advisory> }

/** What the lockfiles of one commit say, and what OSV knows of it. */
export type DependencyScan = {
  sha: string
  branch: string
  scanned: number
  lockfiles: Array<string>
  dependencies: number
  /** `unavailable`: OSV is off here or did not answer, so nothing is known. */
  osv: 'ok' | 'unavailable'
  /** False when the repository turned lookups off. Absent on scans from before. */
  lookups?: boolean
  /** Packages from another registry, git or a path: never sent, so not looked up. */
  notLookedUp?: number
  vulnerable: Array<Vulnerable>
}

const RANK: Record<Severity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
  unknown: 0,
}
export const worst = (v: Vulnerable) =>
  Math.max(...v.advisories.map((a) => RANK[a.severity]))

const LOCKFILES_MAX = 20

/** Read the lockfiles of a commit and ask OSV about every version in them. */
export async function scanCommit(
  d: DomainPort,
  full: string,
  at: { sha: string; branch: string },
): Promise<DependencyScan> {
  const git = d.svc.git
  const listed = await git.files(full, at.sha)
  const lockfiles = listed.paths.filter(isLockfile).slice(0, LOCKFILES_MAX)
  const deps: Array<Dependency> = []
  for (const path of lockfiles) {
    const bytes = await git.blob(full, path, at.sha).catch(() => null)
    if (bytes) deps.push(...readLockfile(path, new TextDecoder().decode(bytes)))
  }
  const unique = uniqueDeps(deps)
  const { dependencyLookups: lookups } = await d.repoSettings(full)
  // Only what the public registries hold is ever sent.
  const sent = unique.filter(lookupable)
  let osv: DependencyScan['osv'] = 'unavailable'
  const vulnerable: Array<Vulnerable> = []
  if (lookups && d.svc.osv && sent.length) {
    try {
      const found = await d.svc.osv.query(sent)
      for (const [i, advisories] of found.entries())
        if (advisories.length) vulnerable.push({ dep: sent[i], advisories })
      osv = 'ok'
    } catch {
      osv = 'unavailable'
    }
  } else if (lookups && d.svc.osv) osv = 'ok'
  vulnerable.sort(
    (a, b) => worst(b) - worst(a) || a.dep.name.localeCompare(b.dep.name),
  )
  return {
    sha: at.sha,
    branch: at.branch,
    scanned: d.now(),
    lockfiles,
    dependencies: unique.length,
    osv,
    lookups,
    notLookedUp: unique.length - sent.length,
    vulnerable,
  }
}

/** The default branch's scan, read again when the branch moved. */
export async function repoScan(d: DomainPort, full: string) {
  const st = await d.codeIndexState(full)
  const sha =
    (await d.svc.git.commits(full, 1, { ref: st.branch }).catch(() => []))[0]
      ?.sha ?? null
  if (!sha) return null
  const kept = await d.getDependencyScan(full)
  const { dependencyLookups } = await d.repoSettings(full)
  if (
    kept &&
    kept.sha === sha &&
    kept.osv === 'ok' &&
    kept.lookups === dependencyLookups
  )
    return kept
  const scan = await scanCommit(d, full, { sha, branch: st.branch })
  await d.putDependencyScan(full, scan)
  return scan
}

const changeScans = new Map<string, DependencyScan>()

/** A change's tree, scanned once per commit. */
export async function changeScan(
  d: DomainPort,
  full: string,
  c: { sha: string; branch: string },
) {
  const { dependencyLookups } = await d.repoSettings(full)
  const key = `${full}\u0000${c.sha}`
  const had = changeScans.get(key)
  if (had && had.osv === 'ok' && had.lookups === dependencyLookups) return had
  const scan = await scanCommit(d, full, c)
  changeScans.set(key, scan)
  if (changeScans.size > 500)
    changeScans.delete(changeScans.keys().next().value as string)
  return scan
}

/** `trust.require.vulnerabilities`: what a change's lockfiles carry. */
export async function vulnerabilitiesRequirement(
  d: DomainPort,
  full: string,
  c: { sha: string; branch: string },
  level: 'high' | 'any',
) {
  const rule =
    level === 'high'
      ? 'No dependency with a high or critical advisory'
      : 'No dependency with a known advisory'
  const scan = await changeScan(d, full, c).catch(() => null)
  if (scan && scan.lookups === false)
    return {
      id: 'trust:vulnerabilities',
      rule,
      state: 'fail' as const,
      detail:
        'The policy asks about advisories, but dependency lookups are off for this repository. Turn them on in settings, or take vulnerabilities out of the policy.',
      needs: { vulnerabilities: level, dependency_lookups: true },
      blocking: [],
    }
  if (!scan || scan.osv === 'unavailable')
    return {
      id: 'trust:vulnerabilities',
      rule,
      state: 'pending' as const,
      detail: 'Advisories could not be read from OSV yet.',
      needs: { vulnerabilities: level },
      blocking: [],
    }
  const bad = scan.vulnerable.filter((v) =>
    level === 'any' ? true : worst(v) >= RANK.high,
  )
  return {
    id: 'trust:vulnerabilities',
    rule,
    state: bad.length ? ('fail' as const) : ('pass' as const),
    detail: bad.length
      ? `${bad
          .slice(0, 5)
          .map(
            (v) =>
              `${v.dep.name} ${v.dep.version} (${v.advisories.map((a) => a.id).join(', ')}${v.advisories.some((a) => a.fixed) ? `; fixed in ${v.advisories.find((a) => a.fixed)!.fixed}` : ''})`,
          )
          .join('; ')}${bad.length > 5 ? `, and ${bad.length - 5} more` : ''}.`
      : `${scan.dependencies} dependencies in ${scan.lockfiles.length} lockfiles; none with ${level === 'high' ? 'a high or critical' : 'a known'} advisory.`,
    needs: bad.length
      ? {
          update: bad.map((v) => ({
            ecosystem: v.dep.ecosystem,
            name: v.dep.name,
          })),
        }
      : null,
    blocking: [],
  }
}

/** A hand-off subject for a dependency update: `dep:<ecosystem>:<name>`. */
export const DEP_SUBJECT = /^dep:(npm|crates\.io|PyPI|Go|RubyGems):(\S{1,214})$/

export function depSubject(subject: string) {
  const m = DEP_SUBJECT.exec(subject)
  return m ? { ecosystem: m[1], name: m[2] } : null
}
