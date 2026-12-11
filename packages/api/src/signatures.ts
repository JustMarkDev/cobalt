import { REASONS, verifyCommit } from './commit-signature'
import type { Verification } from './commit-signature'
import type { DomainPort } from './domain/port'

/** Verifications by commit: a commit and its signature never change. Keys can, so not for long. */
const seen = new Map<string, { v: Verification; at: number }>()
const KEEP_MS = 10 * 60_000

export async function verificationOf(
  d: DomainPort,
  full: string,
  sha: string,
): Promise<Verification> {
  const key = `${full}\u0000${sha}`
  const had = seen.get(key)
  if (had && Date.now() - had.at < KEEP_MS) return had.v
  const c = await d.svc.git.commit(full, sha)
  const v = await verifyCommit(
    c.signature,
    c.payload,
    (fp) => d.sshKeyOwner(fp),
    (fp) => d.pgpKey(fp),
  )
  seen.set(key, { v, at: Date.now() })
  if (seen.size > 5000) seen.delete(seen.keys().next().value as string)
  return v
}

const COMMITS_MAX = 100

/** The commits a change adds to its base, newest first, at most 100. */
export async function changeCommits(
  d: DomainPort,
  full: string,
  c: { base: string; sha: string },
) {
  const git = d.svc.git
  const cmp = await git.compare(full, c.base, c.sha)
  const stop = cmp.mergeBase
  const list = await git.commits(full, COMMITS_MAX, { ref: c.sha })
  const out: Array<string> = []
  for (const k of list) {
    if (k.sha === stop) break
    out.push(k.sha)
  }
  return out
}

/** Whether each commit of a change is signed by a key an account here added. */
export async function changeSignatures(
  d: DomainPort,
  full: string,
  c: { base: string; sha: string },
) {
  const shas = await changeCommits(d, full, c)
  return Promise.all(
    shas.map(async (sha) => ({ sha, v: await verificationOf(d, full, sha) })),
  )
}

/** `trust.require.signed`: every commit of the change is verified. */
export async function signedRequirement(
  d: DomainPort,
  full: string,
  c: { base: string; sha: string },
) {
  const rule = 'Every commit is signed'
  const all = await changeSignatures(d, full, c).catch(() => null)
  if (!all)
    return {
      id: 'trust:signed',
      rule,
      state: 'pending' as const,
      detail: 'The commits could not be read yet.',
      needs: { signed: true },
      blocking: [],
    }
  const bad = all.filter((x) => x.v.state !== 'verified')
  return {
    id: 'trust:signed',
    rule,
    state: bad.length ? ('fail' as const) : ('pass' as const),
    detail: bad.length
      ? `${bad
          .slice(0, 5)
          .map(
            (x) =>
              `${x.sha.slice(0, 7)} ${x.v.state === 'unsigned' ? 'is not signed' : REASONS[x.v.reason!]}`,
          )
          .join(
            '; ',
          )}${bad.length > 5 ? `; and ${bad.length - 5} more` : ''}. Sign with an SSH key added to your account (git config gpg.format ssh).`
      : `${all.length} commit${all.length === 1 ? '' : 's'}, signed by ${[...new Set(all.map((x) => x.v.signer))].join(', ')}.`,
    needs: bad.length ? { sign: bad.map((x) => x.sha) } : null,
    blocking: [],
  }
}

/**
 * After a change lands: when every commit it brought was signed by a known
 * key, the landing counts as signed (the Verified badge). Never fails the
 * landing it follows.
 */
export async function noteSignedLanding(
  d: DomainPort,
  full: string,
  c: { number: number; base: string; sha: string },
) {
  try {
    const all = await changeSignatures(d, full, c)
    if (all.length && all.every((x) => x.v.state === 'verified'))
      await d.markSignedLanding(full, c.number)
  } catch {
    // Nothing to note when the commits cannot be read.
  }
}
