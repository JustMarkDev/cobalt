import { signedRequirement } from './signatures'
import { mergeableRequirement } from './change-conflicts'
import { vulnerabilitiesRequirement } from './dependency-scan'
import { describeHit, scanDiff, scanText } from './secret-scan'
import { apiError } from './problem'
import type { SecretHit } from './secret-scan'
import type { DomainPort } from './domain/port'

const ZERO = /^0+$/
/** Files read at most when a branch has nothing to compare with. */
const FILES_MAX = 2000

/** Secrets the commits from `before` to `after` add. */
export async function secretsAdded(
  d: DomainPort,
  full: string,
  o: { before: string; after: string; base: string },
): Promise<Array<SecretHit>> {
  const git = d.svc.git
  const from = ZERO.test(o.before) ? o.base : o.before
  try {
    const diff = await git.compare(full, from, o.after)
    return scanDiff(diff.files)
  } catch {
    // Nothing to compare with (a first push): every file at `after`.
    const listed = await git.files(full, o.after)
    const out: Array<SecretHit> = []
    for (const path of listed.paths.slice(0, FILES_MAX)) {
      const bytes = await git.blob(full, path, o.after).catch(() => null)
      if (bytes && bytes.length < 1 << 20)
        out.push(...scanText(path, new TextDecoder().decode(bytes)))
    }
    return out
  }
}

/** Let through by a bypass, rather than by an alert resolved as not real. */
const byBypass = (b: { reason: string }) => !b.reason.startsWith('Resolved as ')

/** Split hits into those let through (with who allowed them) and the rest. */
export async function sortHits(
  d: DomainPort,
  full: string,
  hits: Array<SecretHit>,
) {
  const allowed = await d.secretAllowances(full, [
    ...new Set(hits.map((h) => h.fingerprint)),
  ])
  return {
    blocked: hits.filter((h) => !allowed.has(h.fingerprint)),
    /** Let through by a bypass: recorded, so the secret stays tracked. */
    bypassed: hits
      .filter((h) => {
        const a = allowed.get(h.fingerprint)
        return !!a && byBypass(a)
      })
      .map((h) => ({ hit: h, by: allowed.get(h.fingerprint)! })),
  }
}

/**
 * Push protection, after the store took a push and before the pusher hears
 * so: a branch whose new commits add a secret goes back where it was, and
 * its ref is refused with why. Bypassed secrets go through, recorded.
 */
export async function guardPush(
  d: DomainPort,
  at: { full: string; by: string; defaultBranch: string },
  updates: Array<{ ref: string; before: string; after: string }>,
): Promise<Map<string, Array<string>>> {
  const refused = new Map<string, Array<string>>()
  for (const u of updates) {
    if (!u.ref.startsWith('refs/heads/') || ZERO.test(u.after)) continue
    const branch = u.ref.slice('refs/heads/'.length)
    const hits = await secretsAdded(d, at.full, {
      before: u.before,
      after: u.after,
      base: at.defaultBranch,
    })
    if (!hits.length) continue
    const { blocked, bypassed } = await sortHits(d, at.full, hits)
    for (const b of bypassed)
      await d.recordSecretAlerts(at.full, [b.hit], {
        sha: u.after,
        ref: u.ref,
        by: at.by,
        state: 'open',
        bypass: b.by,
      })
    if (!blocked.length) continue
    if (ZERO.test(u.before)) await d.svc.git.deleteBranch?.(at.full, branch)
    else await d.svc.git.resetBranch?.(at.full, branch, u.before, u.after)
    await d.recordSecretAlerts(at.full, blocked, {
      sha: u.after,
      ref: u.ref,
      by: at.by,
      state: 'blocked',
      bypass: null,
    })
    refused.set(u.ref, blocked.map(describeHit))
  }
  return refused
}

/**
 * After any push (also one that did not come through here): what got in
 * becomes an open alert. Secrets resolved as not real are left alone.
 */
export async function scanPush(
  d: DomainPort,
  at: { full: string; by: string; defaultBranch: string },
  u: { ref: string; before: string; after: string },
) {
  if (!u.ref.startsWith('refs/heads/') || ZERO.test(u.after)) return 0
  const hits = await secretsAdded(d, at.full, {
    before: u.before,
    after: u.after,
    base: at.defaultBranch,
  })
  if (!hits.length) return 0
  const { blocked, bypassed } = await sortHits(d, at.full, hits)
  let n = await d.recordSecretAlerts(at.full, blocked, {
    sha: u.after,
    ref: u.ref,
    by: at.by,
    state: 'open',
    bypass: null,
  })
  for (const b of bypassed)
    n += await d.recordSecretAlerts(at.full, [b.hit], {
      sha: u.after,
      ref: u.ref,
      by: at.by,
      state: 'open',
      bypass: b.by,
    })
  return n
}

/**
 * For writes through the API (a file edited in the browser, a commit by an
 * agent): refuse new text that adds a secret no one let through.
 */
export async function assertNoSecrets(
  d: DomainPort,
  full: string,
  path: string,
  next: string,
  previous: string | null,
) {
  const had = new Set(
    previous === null ? [] : scanText(path, previous).map((h) => h.fingerprint),
  )
  const hits = scanText(path, next).filter((h) => !had.has(h.fingerprint))
  if (!hits.length) return []
  const { blocked, bypassed } = await sortHits(d, full, hits)
  if (blocked.length)
    throw apiError(
      'secret_detected',
      `Push protection: ${blocked.map(describeHit).join('; ')}.`,
      {
        extra: {
          secrets: blocked.map((h) => ({
            rule: h.rule,
            name: h.name,
            path: h.path,
            line: h.line,
            fingerprint: h.fingerprint,
            hint: h.hint,
          })),
        },
      },
    )
  return bypassed
}

/** A message for git, one line per secret, then how to go on. */
export function refusalLines(full: string, secrets: Array<string>) {
  return [
    'Push protection: this push adds a secret, so the branch was left where it was.',
    ...secrets.map((s) => `  ${s}`),
    'Remove it from the commits (rewrite them) and push again. If it is not a real secret,',
    `someone with write access records a bypass for its fingerprint, with a reason:`,
    `POST /v1/repos/${full}/secret-bypasses. It lets that one secret through for an hour.`,
  ]
}

type Requirement = {
  id: string
  rule: string
  state: 'pass' | 'fail' | 'pending' | 'na'
  detail: string
  needs: Record<string, unknown> | null
  blocking: Array<string>
}

/** Scans of a change's diff, by commit: a commit never changes. */
const scanned = new Map<string, Array<SecretHit>>()
const SCANNED_MAX = 500

/** Secrets a change's commits add to its base, read from git. */
export async function changeSecrets(
  d: DomainPort,
  full: string,
  c: { base: string; sha: string },
) {
  const key = `${full}\u0000${c.base}\u0000${c.sha}`
  let hits = scanned.get(key)
  if (!hits) {
    const diff = await d.svc.git.compare(full, c.base, c.sha)
    hits = scanDiff(diff.files)
    scanned.set(key, hits)
    if (scanned.size > SCANNED_MAX)
      scanned.delete(scanned.keys().next().value as string)
  }
  return sortHits(d, full, hits)
}

/** The requirement a change's diff adds to its landability. */
export async function secretsRequirement(
  d: DomainPort,
  full: string,
  c: { base: string; sha: string },
): Promise<Requirement> {
  const rule = 'No secrets in the diff'
  try {
    const { blocked, bypassed } = await changeSecrets(d, full, c)
    if (blocked.length)
      return {
        id: 'secrets',
        rule,
        state: 'fail',
        detail: `${blocked.map(describeHit).join('; ')}. Remove it, or someone with write access records a bypass.`,
        needs: {
          remove: blocked.map((h) => ({
            path: h.path,
            line: h.line,
            rule: h.rule,
            fingerprint: h.fingerprint,
          })),
        },
        blocking: [],
      }
    return {
      id: 'secrets',
      rule,
      state: 'pass',
      detail: bypassed.length
        ? `${bypassed.length} let through by a bypass: ${bypassed.map((b) => `${b.hit.path} line ${b.hit.line} (${b.by.by}: ${b.by.reason})`).join('; ')}.`
        : 'No secrets found in what this change adds.',
      needs: null,
      blocking: [],
    }
  } catch {
    // The diff could not be read (no git store for it): nothing to say.
    return {
      id: 'secrets',
      rule,
      state: 'na',
      detail: 'The diff could not be read, so it was not scanned.',
      needs: null,
      blocking: [],
    }
  }
}

/** A change as the store gives it, read for its base and head. */
export async function changeHead(
  d: DomainPort,
  owner: string,
  name: string,
  ref: string,
  p: Parameters<DomainPort['getChange']>[3],
) {
  return (await d.getChange(owner, name, ref, p)).obj as {
    number: number
    state: string
    base: string
    branch: string
    head: { sha: string }
    head_repo?: string | null
  }
}

/**
 * The rules that read git, which a store cannot: secrets in the diff, that
 * it merges without conflicts, and when the policy asks, advisories in the
 * lockfiles and signatures. Empty for a change that is no longer open.
 */
export async function gitRequirements(
  d: DomainPort,
  owner: string,
  name: string,
  ref: string,
  p: Parameters<DomainPort['getChange']>[3],
  trust: { vulnerabilities?: 'high' | 'any'; signed?: boolean } | undefined,
): Promise<Array<Requirement>> {
  const c = await changeHead(d, owner, name, ref, p)
  if (c.state !== 'open' && c.state !== 'draft') return []
  const full = `${owner}/${name}`
  const out = [
    await secretsRequirement(d, full, { base: c.base, sha: c.head.sha }),
    await mergeableRequirement(d, full, {
      base: c.base,
      branch: c.branch,
      sha: c.head.sha,
      number: c.number,
    }),
  ]
  if (trust?.vulnerabilities)
    out.push(
      await vulnerabilitiesRequirement(
        d,
        full,
        { sha: c.head.sha, branch: c.branch },
        trust.vulnerabilities,
      ),
    )
  if (trust?.signed)
    out.push(
      await signedRequirement(d, full, { base: c.base, sha: c.head.sha }),
    )
  return out
}

/** Before any landing: what the store does not know stops it too. */
export async function assertGitRequirements(
  d: DomainPort,
  owner: string,
  name: string,
  ref: string,
  p: Parameters<DomainPort['getChange']>[3],
) {
  const l = await d.landability(owner, name, ref, p)
  const base = (await changeHead(d, owner, name, ref, p)).base
  const seq = d.landingOf
    ? (await d.landingOf(`${owner}/${name}`, base)).seq
    : undefined
  const reqs = await gitRequirements(d, owner, name, ref, p, l.landing.trust)
  const failed = reqs.filter((r) => r.state === 'fail' || r.state === 'pending')
  if (failed.length)
    throw apiError(
      'policy_blocked',
      `#${l.change} cannot land: ${failed.map((r) => r.detail).join(' ')}`,
      {
        extra: {
          requirements: failed.map((r) => ({
            id: r.id,
            state: r.state,
            needs: r.needs,
          })),
        },
      },
    )
  return seq
}
