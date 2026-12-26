export type ReleaseFlags = {
  draft?: boolean
  prerelease?: boolean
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

export type Landed = {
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
