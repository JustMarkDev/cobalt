import { REASONS, verifyCommit } from './commit-signature'
import type { Verification } from './commit-signature'
import type { DomainPort } from './domain/port'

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

async function changeCommits(
  d: DomainPort,
  full: string,
  c: { base: string; sha: string },
) {
  const git = d.svc.git
  const cmp = await git.compare(full, c.base, c.sha)
  const stop = cmp.mergeBase
  let list: Array<{ sha: string }> = []
  const caps = [COMMITS_MAX, 1000, 5000]
  for (let i = 0; i < caps.length; i++) {
    const limit = caps[i]
    list = await git.commits(full, limit, { ref: c.sha })
    if (list.length < limit) break
    if (stop && list.some((k) => k.sha === stop)) break
    if (i === caps.length - 1)
      throw new Error('The change has too many commits to check.')
  }
  const out: Array<string> = []
  for (const k of list) {
    if (k.sha === stop) break
    out.push(k.sha)
  }
  return out
}

async function changeSignatures(
  d: DomainPort,
  full: string,
  c: { base: string; sha: string },
) {
  const shas = await changeCommits(d, full, c)
  return Promise.all(
    shas.map(async (sha) => ({ sha, v: await verificationOf(d, full, sha) })),
  )
}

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
  const detail = !all.length
    ? 'No commits to check.'
    : bad.length
      ? `${bad
          .slice(0, 5)
          .map(
            (x) =>
              `${x.sha.slice(0, 7)} ${x.v.state === 'unsigned' ? 'is not signed' : REASONS[x.v.reason!]}`,
          )
          .join(
            '; ',
          )}${bad.length > 5 ? `; and ${bad.length - 5} more` : ''}. Sign with an SSH key added to your account (git config gpg.format ssh).`
      : `${all.length} commit${all.length === 1 ? '' : 's'}, signed by ${[...new Set(all.map((x) => x.v.signer))].join(', ')}.`
  return {
    id: 'trust:signed',
    rule,
    state: bad.length ? ('fail' as const) : ('pass' as const),
    detail,
    needs: bad.length ? { sign: bad.map((x) => x.sha) } : null,
    blocking: [],
  }
}

export async function noteSignedLanding(
  d: DomainPort,
  full: string,
  c: { number: number; base: string; sha: string },
) {
  try {
    const all = await changeSignatures(d, full, c)
    if (all.length && all.every((x) => x.v.state === 'verified'))
      await d.markSignedLanding(full, c.number)
  } catch {}
}
