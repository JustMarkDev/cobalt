import { TRIGGERS_DIR } from './trigger-file'
import type { FileError, Trigger } from './trigger-file'

export function presentTriggers(
  repo: string,
  html: string,
  branch: string,
  t: {
    files: Record<string, string>
    sha: string
    set: Array<Trigger>
    errors: Array<FileError>
  } | null,
  runs: Array<{
    triggerId: string
    eventSequence: number
    run: number | null
    state: 'started' | 'failed' | 'capped' | 'waiting'
    error: string | null
    at: number
  }>,
) {
  const link = (file: string) => `${html}/${repo}/blob/${branch}/${file}`
  return {
    object: 'trigger_set' as const,
    repo,
    path: TRIGGERS_DIR,
    sha: t?.sha ?? null,
    files: Object.keys(t?.files ?? {})
      .sort()
      .map((path) => ({ path, html_url: link(path) })),
    triggers: (t?.set ?? []).map((x) => ({
      id: x.id,
      on: [...x.on],
      filter: {
        paths: x.filter.paths,
        labels: x.filter.labels,
        actor: x.filter.actor,
        model: x.filter.model,
      },
      action: { run: x.run },
      file: x.file,
      html_url: link(x.file),
    })),
    errors: (t?.errors ?? []).map((e) => ({
      file: e.file,
      path: e.path,
      line: e.line,
      message: e.message,
    })),
    recent: [...runs]
      .sort((a, b) => b.at - a.at || b.eventSequence - a.eventSequence)
      .slice(0, 20)
      .map((r) => ({
        trigger: r.triggerId,
        event_sequence: r.eventSequence,
        state: r.state,
        run: r.run,
        error: r.error,
        at: new Date(r.at).toISOString(),
      })),
  }
}

/**
 * Change events that start a repository's triggers: a change opening, a new
 * patch set, and a land.
 */
/**
 * Where a run a change starts goes: on landing, the branch it landed on; before
 * that, the change's own branch, so that the run is a check on the change.
 */
export const runBranch = (type: string, c: { base: string; branch: string }) =>
  type === 'change.landed' ? c.base : c.branch

export const runAt = (
  e: { type: string; data?: unknown },
  c: { base: string; branch: string },
  sha: string,
) => {
  const d = e.data as { branch?: unknown; sha?: unknown } | null | undefined
  return e.type === 'change.speculated' &&
    typeof d?.branch === 'string' &&
    typeof d.sha === 'string'
    ? { branch: d.branch, sha: d.sha }
    : { branch: runBranch(e.type, c), sha }
}

export function startsRuns(type: string, changes: ReadonlyArray<string>) {
  return (
    type === 'change.opened' ||
    type === 'change.landed' ||
    (type === 'change.updated' && changes.includes('head.patch_set'))
  )
}
