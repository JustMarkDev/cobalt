import { changeConflicts } from './change-conflicts'
import { specBranch } from './speculation-names'
export { SPEC_PREFIX, specBranch, specNumber } from './speculation-names'
import type { DomainPort } from './domain/port'

export const SPEC_DEPTH = 4
export type SpecEntry = {
  number: number
  head: string
  parent: string
  commit: string | null
  ahead: Array<number>
  state: 'built' | 'conflict' | 'untestable'
  reason: string | null
  built: number
  landed?: boolean
}

export type SpecChange = {
  number: number
  branch: string
  sha: string
  tree: string
  checks: Array<{
    key?: string
    name: string
    tree: string
    state: 'pass' | 'fail' | 'pending'
    updated: number
  }>
}

export type SpecInputs = {
  enabled: boolean
  queue: Array<SpecChange>
  waitChecks: Array<string>
}

const isBinary = (b: Uint8Array) => b.subarray(0, 8192).includes(0)

async function tip(d: DomainPort, full: string, branch: string) {
  const git = d.svc.git
  return git.head
    ? await git.head(full, branch)
    : ((await git.commits(full, 1, { ref: branch }))[0]?.sha ?? null)
}

async function sameContent(d: DomainPort, full: string, a: string, b: string) {
  if (a === b) return true
  const git = d.svc.git
  const [x, y] = await Promise.all([
    git.compare(full, a, b).catch(() => null),
    git.compare(full, b, a).catch(() => null),
  ])
  if (!x || !y) return false
  const paths = [...new Set([...x.files, ...y.files].map((f) => f.path))]
  if (paths.length > 300) return false
  for (const path of paths) {
    const [p, q] = await Promise.all([
      git.blob(full, path, a).catch(() => undefined),
      git.blob(full, path, b).catch(() => undefined),
    ])
    if (p === undefined || q === undefined) return false
    if (p === null || q === null) {
      if (p !== q) return false
      continue
    }
    if (p.length !== q.length || p.some((v, i) => v !== q[i])) return false
  }
  return true
}

async function filesOf(
  d: DomainPort,
  full: string,
  onto: string,
  c: SpecChange,
): Promise<
  | { files: Array<{ path: string; content: string | null }> }
  | { conflict: Array<string> }
  | { binary: string }
> {
  const r = await changeConflicts(d, full, {
    base: onto,
    branch: c.branch,
    sha: c.sha,
  })
  if (r.conflicts.length) return { conflict: r.conflicts.map((f) => f.path) }
  const files: Array<{ path: string; content: string | null }> = []
  for (const f of r.changed) {
    if (r.clean.has(f.path)) {
      files.push({ path: f.path, content: r.clean.get(f.path)! })
      continue
    }
    if (f.deleted) {
      files.push({ path: f.path, content: null })
      continue
    }
    const b = await d.svc.git.blob(full, f.path, c.sha)
    if (b && isBinary(b)) return { binary: f.path }
    files.push({
      path: f.path,
      content: b === null ? null : new TextDecoder().decode(b),
    })
  }
  return { files }
}

export async function speculate(
  d: DomainPort,
  full: string,
  base: string,
): Promise<Array<SpecEntry> | null> {
  const git = d.svc.git
  if (!d.speculationInputs || !git.commitFiles || !git.deleteBranch) return null
  const inputs = await d.speculationInputs(full, base)
  if (!inputs?.enabled) return null
  const stored = await d.queueSpec!(full, base)
  const baseTip = await tip(d, full, base)
  if (!baseTip) return null
  const out: Array<SpecEntry> = []
  let prevRef = base
  let prevSha = baseTip
  const landed = stored.entries.find((e) => e.landed && e.commit)
  if (landed && !(await sameContent(d, full, landed.commit!, baseTip))) {
    const pending =
      !d.svc.git.authoritative ||
      !d.landingOf ||
      (await d.landingOf(full, base).catch(() => null))?.inFlight.includes(
        landed.number,
      )
    if (pending) {
      out.push(landed)
      prevSha = landed.commit!
      prevRef = specBranch(landed.number)
    }
  }
  for (const c of inputs.queue.slice(0, SPEC_DEPTH)) {
    const ahead = out.filter((e) => !e.landed).map((e) => e.number)
    const old = stored.entries.find((e) => e.number === c.number)
    const reusable =
      old &&
      old.head === c.sha &&
      old.state === 'built' &&
      old.commit !== null &&
      (out.length
        ? old.parent === prevSha
        : await sameContent(d, full, old.parent, prevSha))
    if (reusable) {
      out.push(old)
      prevRef = specBranch(old.number)
      prevSha = old.commit!
      continue
    }
    const made = await filesOf(d, full, prevRef, c).catch(() => null)
    const now = Date.now()
    if (!made) break
    if ('conflict' in made || 'binary' in made) {
      out.push({
        number: c.number,
        head: c.sha,
        parent: prevSha,
        commit: null,
        ahead,
        state: 'conflict' in made ? 'conflict' : 'untestable',
        reason:
          'conflict' in made
            ? `${made.conflict.slice(0, 5).join(', ')} conflict${made.conflict.length === 1 ? 's' : ''} with ${ahead.length ? `${base} and ${ahead.map((n) => `#${n}`).join(', ')} ahead of it in the queue` : base}.`
            : `${made.binary} is binary, so it is tested on its own, not with what is ahead of it.`,
        built: now,
      })
      break
    }
    await git.deleteBranch(full, specBranch(c.number)).catch(() => undefined)
    if (!made.files.length) {
      out.push({
        number: c.number,
        head: c.sha,
        parent: prevSha,
        commit: prevSha,
        ahead,
        state: 'built',
        reason: null,
        built: now,
      })
      continue
    }
    const sha = await git
      .commitFiles(full, {
        branch: specBranch(c.number),
        base: prevRef,
        files: made.files,
        message: `#${c.number} on ${base}${ahead.length ? ` after ${ahead.map((n) => `#${n}`).join(', ')}` : ''}, as the queue would land it`,
        author: { name: 'cobalt', email: 'queue@cobaltforge.dev' },
      })
      .catch(() => null)
    if (!sha) break
    const commit = await git.commit(full, sha).catch(() => null)
    if (!commit || commit.parents[0] !== prevSha) break
    out.push({
      number: c.number,
      head: c.sha,
      parent: prevSha,
      commit: sha,
      ahead,
      state: 'built',
      reason: null,
      built: now,
    })
    prevRef = specBranch(c.number)
    prevSha = sha
  }
  const kept = new Set(out.map((e) => e.number))
  for (const e of stored.entries)
    if (!kept.has(e.number))
      await git.deleteBranch(full, specBranch(e.number)).catch(() => undefined)
  const fresh = out.filter(
    (e) =>
      !stored.entries.some(
        (s) =>
          s.number === e.number && s.commit === e.commit && s.built === e.built,
      ),
  )
  const saved = await d.saveQueueSpec!(full, base, out, stored.version, fresh)
  return saved ? out : (await d.queueSpec!(full, base)).entries
}

export type SpecVerdict = {
  state: 'pass' | 'fail' | 'pending'
  failed: Array<string>
  waiting: Array<string>
}

export function specVerdict(
  e: SpecEntry,
  c: SpecChange,
  waitChecks: ReadonlyArray<string>,
): SpecVerdict {
  if (e.state !== 'built' || e.commit === null)
    return { state: 'fail', failed: [], waiting: [] }
  const names = new Set<string>(waitChecks)
  for (const k of c.checks) if (k.tree === c.tree) names.add(k.key ?? k.name)
  const failed: Array<string> = []
  const waiting: Array<string> = []
  for (const name of names) {
    const run = c.checks
      .filter((k) => (k.key === name || k.name === name) && k.tree === e.commit)
      .sort((a, b) => b.updated - a.updated)
      .at(0)
    if (run?.state === 'pass') continue
    if (run?.state === 'fail') failed.push(name)
    else waiting.push(name)
  }
  return {
    state: failed.length ? 'fail' : waiting.length ? 'pending' : 'pass',
    failed,
    waiting,
  }
}

export async function markLanded(
  d: DomainPort,
  full: string,
  base: string,
  number: number,
) {
  if (!d.queueSpec || !d.saveQueueSpec) return
  for (let i = 0; i < 3; i++) {
    const stored = await d.queueSpec(full, base)
    const e = stored.entries.find((x) => x.number === number)
    if (!e || e.state !== 'built' || !e.commit) return
    const entries = stored.entries
      .filter((x) => !x.landed)
      .map((x) => (x.number === number ? { ...x, landed: true } : x))
    if (await d.saveQueueSpec(full, base, entries, stored.version, [])) return
  }
}
