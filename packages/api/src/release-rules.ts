/**
 * Drafts, prereleases and immutable releases, and notes written from the
 * changes that landed since the last release. Both stores follow these.
 */

export type ReleaseFlags = {
  /** Not published yet: only people who can write see it, and nobody is told. */
  draft?: boolean
  /** Not for everyone yet, whatever its channel says. */
  prerelease?: boolean
  /** Published while the repository kept releases immutable: only withdrawal changes it. */
  immutable?: boolean
}

export const presentFlags = (r: ReleaseFlags & { channel: string }) => ({
  draft: !!r.draft,
  prerelease: r.prerelease ?? r.channel !== 'stable',
  immutable: !!r.immutable,
})

export type ReleaseEdit = {
  title?: string
  notes?: unknown
  withdrawn?: string | null
  draft?: boolean
  prerelease?: boolean
}

/** Why an edit is refused, or null. */
export function editRefusal(
  r: ReleaseFlags & { tag: string },
  body: ReleaseEdit,
): string | null {
  if (body.draft === true && !r.draft)
    return `${r.tag} is published; withdraw it instead of making it a draft again.`
  if (r.immutable) {
    const changed = (['title', 'notes', 'prerelease', 'draft'] as const).filter(
      (k) => body[k] !== undefined,
    )
    if (changed.length)
      return `${r.tag} is immutable: its ${changed.join(', ')} cannot change. It can only be withdrawn.`
  }
  return null
}

export function deleteRefusal(
  r: ReleaseFlags & { tag: string },
): string | null {
  return r.immutable
    ? `${r.tag} is immutable and cannot be deleted. Withdraw it instead: it stays listed with the reason.`
    : null
}

type Landed = {
  number: number
  title: string
  labels: Array<string>
  author: { handle: string } | string
  landed_at: string | null
}

const ADDED = /^(feat|feature|add|adds|added|new)\b[(:!\s]/i
const FIXED = /^(fix|fixes|fixed|bug|hotfix)\b[(:!\s]/i
const PREFIX =
  /^(feat|feature|fix|fixes|fixed|bug|hotfix|chore|refactor|docs|perf|test|build|ci|style)(\([^)]*\))?!?:\s*/i

/**
 * Notes from the changes that landed after `since` (the last published
 * release), sorted by kind: what a change says in its title prefix or its
 * labels. Each line ends with the change it came from.
 */
export function notesFromChanges(changes: Array<Landed>, since: number | null) {
  const out = {
    added: [] as Array<string>,
    changed: [] as Array<string>,
    fixed: [] as Array<string>,
  }
  const used: Array<number> = []
  const landed = changes
    .filter(
      (c) => c.landed_at && (since === null || Date.parse(c.landed_at) > since),
    )
    .sort((a, b) => Date.parse(a.landed_at!) - Date.parse(b.landed_at!))
  for (const c of landed) {
    const labels = c.labels.map((l) => l.toLowerCase())
    const kind =
      FIXED.test(c.title) ||
      labels.some((l) => ['bug', 'fix', 'regression'].includes(l))
        ? 'fixed'
        : ADDED.test(c.title) ||
            labels.some((l) => ['feature', 'enhancement'].includes(l))
          ? 'added'
          : 'changed'
    const title = c.title.replace(PREFIX, '').trim()
    const line = `${title.charAt(0).toUpperCase()}${title.slice(1)} (#${c.number})`
    out[kind].push(line)
    used.push(c.number)
  }
  return { notes: out, changes: used }
}
