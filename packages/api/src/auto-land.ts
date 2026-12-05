import { noteSignedLanding, signedRequirement } from './signatures'
import { secretsRequirement } from './push-protection'
import { vulnerabilitiesRequirement } from './dependency-scan'
import { isSensitivePath } from './sensitive'
import type { DomainPort } from './domain/port'

export async function tryAutoLand(
  d: DomainPort,
  owner: string,
  name: string,
  ref: string,
): Promise<boolean> {
  try {
    const ready = await d.autoLandCandidate(owner, name, ref)
    if (!ready) return false
    if (await touchesProtected(d, ready.full, ready.base, ready.sha))
      return false
    // What a store cannot know: the diff's secrets and the lockfiles' advisories.
    const secrets = await secretsRequirement(d, ready.full, {
      base: ready.base,
      sha: ready.sha,
    })
    if (secrets.state === 'fail') return false
    if (ready.trust?.vulnerabilities) {
      const v = await vulnerabilitiesRequirement(
        d,
        ready.full,
        { sha: ready.sha, branch: ready.branch },
        ready.trust.vulnerabilities,
      )
      if (v.state !== 'pass') return false
    }
    if (ready.trust?.signed) {
      const s = await signedRequirement(d, ready.full, {
        base: ready.base,
        sha: ready.sha,
      })
      if (s.state !== 'pass') return false
    }
    const landed = await d.autoLand(owner, name, ref, ready.sha)
    if (landed)
      await noteSignedLanding(d, ready.full, {
        number: Number(ref),
        base: ready.base,
        sha: ready.sha,
      })
    return landed
  } catch {
    return false
  }
}

async function touchesProtected(
  d: DomainPort,
  full: string,
  base: string,
  head: string,
): Promise<boolean> {
  const git = d.svc.git
  const [before, after] = await Promise.all([
    git.files(full, base),
    git.files(full, head),
  ])
  if (before.complete !== true || after.complete !== true) return true
  const paths = new Set(
    [...before.paths, ...after.paths].filter(isSensitivePath),
  )
  for (const path of paths) {
    const [a, b] = await Promise.all([
      git.blob(full, path, before.ref),
      git.blob(full, path, after.ref),
    ])
    if (!a || !b || !sameBytes(a, b)) return true
  }
  return false
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
