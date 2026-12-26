import { hasMarkers, merge3 } from './merge3'
import { apiError } from './problem'
import type { Requirement } from './change-view'
import type { DomainPort } from './domain/port'

const BOTH_MAX = 300

export type ConflictFile = {
  path: string
  kind: 'content' | 'delete' | 'binary'
  ancestor: string | null
  base: string | null
  change: string | null
  merged: string | null
}

export type Conflicts = {
  baseSha: string
  mergeBase: string | null
  conflicts: Array<ConflictFile>
  clean: Map<string, string | null>
  changed: Array<{ path: string; deleted: boolean }>
}

export const isBinary = (b: Uint8Array) => b.subarray(0, 8192).includes(0)

async function tipOf(d: DomainPort, full: string, branch: string) {
  const git = d.svc.git
  const head = git.head
    ? await git.head(full, branch)
    : ((await git.commits(full, 1, { ref: branch }))[0]?.sha ?? null)
  if (!head) throw apiError('not_found', `The branch ${branch} was not found.`)
  return head
}

const memo = new Map<string, Conflicts>()

export async function changeConflicts(
  d: DomainPort,
  full: string,
  c: { base: string; branch: string; sha: string },
): Promise<Conflicts> {
  const git = d.svc.git
  const baseSha = await tipOf(d, full, c.base)
  const key = `${full}\u0000${baseSha}\u0000${c.sha}`
  const had = memo.get(key)
  if (had) return had
  const mine = await git.compare(full, baseSha, c.sha)
  const changed = mine.files.map((f) => ({
    path: f.path,
    deleted: f.state === 'deleted',
  }))
  const mb = mine.mergeBase
  const result: Conflicts = {
    baseSha,
    mergeBase: mb,
    conflicts: [],
    clean: new Map(),
    changed,
  }
  if (mb && mb !== baseSha) {
    const theirs = await git.compare(full, mb, baseSha)
    const onBase = new Set(theirs.files.map((f) => f.path))
    const both = changed.filter((f) => onBase.has(f.path))
    if (both.length > BOTH_MAX)
      throw new Error(`${both.length} files changed on both sides.`)
    const read = (path: string, ref: string) =>
      git.blob(full, path, ref).catch(() => null)
    const text = (b: Uint8Array | null) =>
      b === null ? null : new TextDecoder().decode(b)
    for (const { path } of both) {
      const [a, o, t] = await Promise.all([
        read(path, mb),
        read(path, baseSha),
        read(path, c.sha),
      ])
      const [at, ot, tt] = [text(a), text(o), text(t)]
      if (ot === tt) {
        result.clean.set(path, ot)
        continue
      }
      if (ot === null || tt === null) {
        const kept = ot ?? tt
        if (kept === at) result.clean.set(path, null)
        else
          result.conflicts.push({
            path,
            kind: 'delete',
            ancestor: at,
            base: ot,
            change: tt,
            merged: null,
          })
        continue
      }
      if ((o && isBinary(o)) || (t && isBinary(t))) {
        result.conflicts.push({
          path,
          kind: 'binary',
          ancestor: null,
          base: null,
          change: null,
          merged: null,
        })
        continue
      }
      const m = merge3(at ?? '', ot, tt, { ours: c.base, theirs: c.branch })
      if (m.clean) result.clean.set(path, m.text)
      else
        result.conflicts.push({
          path,
          kind: 'content',
          ancestor: at,
          base: ot,
          change: tt,
          merged: m.text,
        })
    }
  }
  memo.set(key, result)
  if (memo.size > 200) memo.delete(memo.keys().next().value as string)
  return result
}

export async function mergeableRequirement(
  d: DomainPort,
  full: string,
  c: { base: string; branch: string; sha: string; number?: number },
): Promise<Requirement> {
  const rule = `Merges into ${c.base} without conflicts`
  const flying = d.landingOf
    ? (await d.landingOf(full, c.base).catch(() => null))?.inFlight.filter(
        (n) => n !== c.number,
      )
    : undefined
  if (flying?.length)
    return {
      id: 'mergeable',
      rule,
      state: 'pending',
      detail: `#${flying[0]} has landed on ${c.base} and is being merged; this is checked against it once it is in.`,
      needs: null,
      blocking: [],
    }
  try {
    const r = await changeConflicts(d, full, c)
    if (!r.conflicts.length)
      return {
        id: 'mergeable',
        rule,
        state: 'pass',
        detail: r.clean.size
          ? `${r.clean.size} file${r.clean.size === 1 ? '' : 's'} changed on both sides merge cleanly.`
          : `Nothing on ${c.base} touches what this change does.`,
        needs: null,
        blocking: [],
      }
    const paths = r.conflicts.map((f) => f.path)
    return {
      id: 'mergeable',
      rule,
      state: 'fail',
      detail: `${paths.length} file${paths.length === 1 ? ' conflicts' : 's conflict'} with ${c.base}: ${paths.slice(0, 5).join(', ')}${paths.length > 5 ? ', …' : ''}. Resolve them in the browser, or rebase and push.`,
      needs: { resolve_conflicts: paths },
      blocking: [],
    }
  } catch (e) {
    const missing =
      typeof e === 'object' &&
      e !== null &&
      (e as { _tag?: string })._tag === 'ApiError' &&
      (e as { code?: string }).code === 'not_found'
    if (missing && !d.svc.git.authoritative)
      return {
        id: 'mergeable',
        rule,
        state: 'na',
        detail: 'This git store does not keep the change branches.',
        needs: null,
        blocking: [],
      }
    return {
      id: 'mergeable',
      rule,
      state: 'pending',
      detail: 'Whether it merges cleanly could not be read from git.',
      needs: null,
      blocking: [],
    }
  }
}

export async function resolveConflicts(
  d: DomainPort,
  full: string,
  c: { number: number; base: string; branch: string; sha: string },
  resolutions: Record<string, string | null>,
  author: { name: string; email: string },
): Promise<{ sha: string; resolved: Array<string> }> {
  const git = d.svc.git
  if (!git.commitFiles || !git.resetBranch)
    throw apiError(
      'invalid_state',
      'This git store cannot write commits, so conflicts cannot be resolved here.',
    )
  const r = await changeConflicts(d, full, c)
  const want = new Set(r.conflicts.map((f) => f.path))
  const problems: Array<{ pointer: string; code: string; message: string }> = []
  for (const f of r.conflicts)
    if (!(f.path in resolutions))
      problems.push({
        pointer: `/body/files/${f.path}`,
        code: 'unresolved',
        message: `${f.path} still conflicts: send what it should be (null deletes it).`,
      })
  for (const [path, content] of Object.entries(resolutions)) {
    if (!want.has(path))
      problems.push({
        pointer: `/body/files/${path}`,
        code: 'not_conflicted',
        message: `${path} does not conflict; it merges by itself.`,
      })
    else if (content !== null && hasMarkers(content))
      problems.push({
        pointer: `/body/files/${path}`,
        code: 'markers_left',
        message: `${path} still has conflict markers (<<<<<<<, =======, >>>>>>>).`,
      })
  }
  if (problems.length)
    throw apiError(
      'invalid_request',
      r.conflicts.length
        ? 'The resolution does not match the conflicts.'
        : `#${c.number} has no conflicts with ${c.base}.`,
      { errors: problems },
    )
  const files: Array<{ path: string; content: string | null }> = []
  for (const f of r.changed) {
    if (want.has(f.path))
      files.push({ path: f.path, content: resolutions[f.path] })
    else if (r.clean.has(f.path))
      files.push({ path: f.path, content: r.clean.get(f.path)! })
    else if (f.deleted) files.push({ path: f.path, content: null })
    else {
      const b = await git.blob(full, f.path, c.sha)
      if (b && isBinary(b))
        throw apiError(
          'invalid_state',
          `${f.path} is binary, and a commit made here carries text only. Rebase and push instead.`,
        )
      files.push({
        path: f.path,
        content: b === null ? null : new TextDecoder().decode(b),
      })
    }
  }
  const temp = `cobalt/resolve/${c.number}-${r.baseSha.slice(0, 12)}`
  const sha = await git.commitFiles(full, {
    branch: temp,
    base: c.base,
    files,
    message: `Resolve conflicts with ${c.base} (#${c.number})\n\n${r.conflicts.map((f) => `Resolved: ${f.path}`).join('\n')}`,
    author,
  })
  const drop = () => git.deleteBranch?.(full, temp).catch(() => undefined)
  try {
    const made = await git.commit(full, sha)
    if (made.parents[0] !== r.baseSha)
      throw apiError(
        'stale_base',
        `${c.base} moved while the resolution was made. Read the conflicts again.`,
        { extra: { current: { sha: made.parents[0] ?? null } } },
      )
    try {
      await git.resetBranch(full, c.branch, sha, c.sha)
    } catch {
      throw apiError(
        'stale_head',
        `${c.branch} moved while the resolution was made. Read the conflicts again.`,
      )
    }
  } finally {
    await drop()
  }
  return { sha, resolved: [...want] }
}
