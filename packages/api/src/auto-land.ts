import { noteSignedLanding, signedRequirement } from './signatures'
import { secretsRequirement } from './push-protection'
import { mergeableRequirement } from './change-conflicts'
import { vulnerabilitiesRequirement } from './dependency-scan'
import { isSensitivePath } from './sensitive'
import { markLanded, specVerdict, speculate } from './speculation'
import type { DomainPort } from './domain/port'

/**
 * Land a change by itself when it can: the repository lands everything
 * (auto_land), or someone asked for this one (auto-merge or the queue).
 * Then the queue of its base moves on.
 */
export async function tryAutoLand(
  d: DomainPort,
  owner: string,
  name: string,
  ref: string,
): Promise<boolean> {
  const landed = await landOne(d, owner, name, ref)
  await advanceQueue(d, owner, name, ref)
  return landed
}

/** The rules a store cannot read, for a candidate; the first that stops it. */
async function gitStops(
  d: DomainPort,
  ready: NonNullable<Awaited<ReturnType<DomainPort['autoLandCandidate']>>>,
): Promise<{ id: string; state: 'fail' | 'pending'; detail: string } | null> {
  const reqs = [
    await secretsRequirement(d, ready.full, {
      base: ready.base,
      sha: ready.sha,
    }),
    await mergeableRequirement(d, ready.full, {
      base: ready.base,
      branch: ready.branch,
      sha: ready.sha,
    }),
  ]
  if (ready.trust?.vulnerabilities)
    reqs.push(
      await vulnerabilitiesRequirement(
        d,
        ready.full,
        { sha: ready.sha, branch: ready.branch },
        ready.trust.vulnerabilities,
      ),
    )
  if (ready.trust?.signed)
    reqs.push(
      await signedRequirement(d, ready.full, {
        base: ready.base,
        sha: ready.sha,
      }),
    )
  const stop =
    reqs.find((r) => r.state === 'fail') ??
    reqs.find((r) => r.state === 'pending')
  return stop
    ? {
        id: stop.id,
        state: stop.state as 'fail' | 'pending',
        detail: stop.detail,
      }
    : null
}

/** Someone asked for it to land and it conflicts: their agent resolves it. */
async function handConflicts(
  d: DomainPort,
  ready: { full: string; by: string; explicit?: boolean },
  number: number,
  stop: { id: string; state: string } | null,
) {
  if (!ready.explicit || stop?.id !== 'mergeable' || stop.state !== 'fail')
    return false
  return (await d.handConflictsToAgent?.(ready.full, number, ready.by)) ?? false
}

async function landOne(
  d: DomainPort,
  owner: string,
  name: string,
  ref: string,
): Promise<boolean> {
  try {
    const ready = await d.autoLandCandidate(owner, name, ref)
    if (!ready) return false
    const inputs = await d.speculationInputs?.(ready.full, ready.base)
    if (inputs?.enabled && inputs.queue.some((c) => c.number === Number(ref)))
      return false
    // Nobody looked at this change: never what runs CI or holds the policy.
    if (
      !ready.explicit &&
      (await touchesProtected(d, ready.full, ready.base, ready.sha))
    )
      return false
    for (let i = 0; i < 3; i++) {
      const seq = d.landingOf
        ? (await d.landingOf(ready.full, ready.base)).seq
        : undefined
      const stop = await gitStops(d, ready)
      if (stop) {
        await handConflicts(d, ready, Number(ref), stop)
        return false
      }
      if (await d.autoLand(owner, name, ref, ready.sha, seq)) {
        await noteSignedLanding(d, ready.full, {
          number: Number(ref),
          base: ready.base,
          sha: ready.sha,
        })
        return true
      }
      const after = d.landingOf
        ? (await d.landingOf(ready.full, ready.base)).seq
        : undefined
      if (after === seq) return false
    }
    return false
  } catch {
    return false
  }
}

/**
 * The queue of the base `ref`'s change is on: its first change lands when it
 * can; one that cannot for good (a rule failed, it conflicts) is taken out,
 * with why, and the next is tried. One still waiting holds the rest.
 */
export async function advanceQueue(
  d: DomainPort,
  owner: string,
  name: string,
  ref: string,
) {
  try {
    for (let i = 0; i < 20; i++) {
      const head = await d.queueHead(owner, name, ref)
      if (!head) return
      if (head.failed) {
        await d.leaveQueue(owner, name, head.number, head.failed)
        continue
      }
      const judged = await judgeTogether(d, owner, name, head)
      if (judged === 'left') continue
      if (judged === 'wait') return
      const ready = await d.autoLandCandidate(owner, name, String(head.number))
      if (!ready) return
      const seq = d.landingOf
        ? (await d.landingOf(ready.full, ready.base)).seq
        : undefined
      const stop = await gitStops(d, ready)
      if (stop?.state === 'fail') {
        const handed = await handConflicts(d, ready, head.number, stop)
        await d.leaveQueue(
          owner,
          name,
          head.number,
          handed
            ? `${stop.detail} It was handed to ${ready.by}'s agent to resolve; queue it again once it is.`
            : stop.detail,
        )
        continue
      }
      if (stop) return
      if (!(await d.autoLand(owner, name, String(head.number), ready.sha, seq)))
        return
      await markLanded(d, ready.full, ready.base, head.number)
      await noteSignedLanding(d, ready.full, {
        number: head.number,
        base: ready.base,
        sha: ready.sha,
      })
    }
  } catch (e) {
    console.error('[queue] could not move on', `${owner}/${name}`, e)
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

export async function retryWaiting(
  d: DomainPort & {
    waitingToLand?: (full: string, base: string) => Promise<Array<number>>
  },
  full: string,
  number: number,
) {
  const [owner, name] = full.split('/')
  const c = await d
    .getChange(owner, name, String(number), 'system' as never)
    .catch(() => null)
  if (!c) return
  const { base } = JSON.parse(JSON.stringify(c)) as { base: string }
  await advanceQueue(d, owner, name, String(number))
  for (const n of (await d.waitingToLand?.(full, base).catch(() => [])) ?? [])
    await landOne(d, owner, name, String(n))
}

const named = (ns: ReadonlyArray<number>) => ns.map((n) => `#${n}`).join(', ')

async function judgeTogether(
  d: DomainPort,
  owner: string,
  name: string,
  head: { number: number; base: string },
): Promise<'left' | 'wait' | 'go'> {
  const full = `${owner}/${name}`
  const spec = (await speculate(d, full, head.base).catch(() => null))?.filter(
    (e) => !e.landed,
  )
  if (!spec?.length || !d.speculationInputs) return 'go'
  const inputs = await d.speculationInputs(full, head.base)
  if (!inputs) return 'go'
  const byNumber = new Map(inputs.queue.map((c) => [c.number, c]))
  const verdicts = spec.map((e) => {
    const c = byNumber.get(e.number)
    return c ? specVerdict(e, c, inputs.waitChecks) : null
  })
  const front = spec[0]
  if (front.number === head.number) {
    if (front.state === 'conflict') {
      await d.leaveQueue(
        owner,
        name,
        front.number,
        front.reason ?? 'It conflicts.',
      )
      return 'left'
    }
    const v = verdicts[0]
    if (front.state === 'built' && v?.state === 'fail') {
      await d.leaveQueue(
        owner,
        name,
        front.number,
        `${v.failed.join(', ')} failed with it merged into ${head.base}.`,
      )
      return 'left'
    }
    for (let k = 1; k < spec.length; k++) {
      const e = spec[k]
      if (!verdicts.slice(0, k).every((x) => x?.state === 'pass')) break
      const vk = verdicts[k]
      if (
        e.state === 'conflict' ||
        (e.state === 'built' && vk?.state === 'fail')
      )
        await d.leaveQueue(
          owner,
          name,
          e.number,
          e.state === 'conflict'
            ? (e.reason ?? 'It conflicts with what is ahead of it.')
            : `${vk!.failed.join(', ')} failed with it merged into ${head.base} after ${named(e.ahead)}, which passed.`,
        )
    }
    if (front.state === 'built' && v?.state === 'pending') return 'wait'
  }
  return 'go'
}
