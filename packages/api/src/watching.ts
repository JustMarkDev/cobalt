export const watchLevels = ['all', 'participating', 'none'] as const
export type WatchLevel = (typeof watchLevels)[number]

export type WatchSubject = '' | `issue:${number}` | `change:${number}`

export const WATCH_SUBJECT = /^(?:(?:issue|change):[1-9]\d{0,9})?$/

export function subjectOf(
  type: string,
  number: number | null,
  data: { issue?: number } | null,
): WatchSubject | null {
  if (type === 'issue.commented' && data?.issue) return `issue:${data.issue}`
  if (number === null) return null
  if (type.startsWith('issue.')) return `issue:${number}`
  if (
    type.startsWith('change.') ||
    type === 'finding.raised' ||
    type === 'ci.failed'
  )
    return `change:${number}`
  return null
}

export function effectiveLevel(
  repoLevel: WatchLevel | null | undefined,
  subjectLevel: WatchLevel | null | undefined,
): WatchLevel {
  return subjectLevel ?? repoLevel ?? 'participating'
}

export function reaches(level: WatchLevel, kind: string): boolean {
  return level !== 'none' || kind === 'mention'
}

type Facts = {
  type: string
  by: string
  full: string
  number: number | null
  title?: string
  issue?: number
  issueTitle?: string
}

export function watchNotice(f: Facts): {
  kind: 'issue' | 'review'
  title: string
  path: string
} | null {
  const n = f.number
  const t = (f.title ?? '').trim()
  const issue = (what: string, num: number, title: string) => ({
    kind: 'issue' as const,
    title: `${f.by} ${what} #${num} ${title}`.trim(),
    path: `/${f.full}/issues?n=${num}`,
  })
  const change = (what: string) => ({
    kind: 'review' as const,
    title: `${f.by} ${what} #${n} ${t}`.trim(),
    path: `/${f.full}/changes?n=${n}`,
  })
  switch (f.type) {
    case 'issue.created':
      return n === null ? null : issue('opened', n, t)
    case 'issue.closed':
      return n === null ? null : issue('closed', n, t)
    case 'issue.commented':
      return f.issue ? issue('commented on', f.issue, f.issueTitle ?? '') : null
    case 'change.opened':
      return n === null ? null : change('opened')
    case 'change.commented':
      return n === null ? null : change('commented on')
    case 'change.reviewed':
      return n === null ? null : change('reviewed')
    case 'change.landed':
      return n === null ? null : change('landed')
    case 'change.abandoned':
      return n === null ? null : change('closed')
    default:
      return null
  }
}
