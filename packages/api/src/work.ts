import { inboxSeverities } from './inbox'
import type { z } from 'zod'
import type { SearchDoc } from './search'
import type * as S from './schemas'

/**
 * The work queue: one list in three sections. `needs` is the inbox (what
 * waits on you, ranked), `everything` is open work that involves you across
 * the repositories you can read, `notifications` is what happened. This
 * module only shapes and filters; the operation loads the records.
 */

export type WorkItem = z.output<typeof S.WorkItem>
export type WorkSection = WorkItem['section']
export type WorkType = WorkItem['type']

export type WorkFilter = {
  repo?: string
  type?: WorkType
  state?: string
  author?: string
  label?: string
}

const iso = (ms: number) => new Date(ms).toISOString()

export function workFromNeed(x: z.output<typeof S.InboxItem>): WorkItem {
  return {
    object: 'work_item',
    id: x.id,
    section: 'needs',
    type:
      x.subject?.type ??
      (x.kind === 'mirror_stopped'
        ? 'mirror'
        : x.kind === 'secret_found'
          ? 'secret'
          : 'run'),
    kind: x.kind,
    title: x.title,
    repo: x.repo,
    number: x.subject?.number ?? null,
    state: 'open',
    severity: x.severity,
    action: x.action,
    author: null,
    labels: [],
    note: x.note,
    unread: true,
    path: x.path,
    updated_at: x.created_at,
  }
}

const tab = (type: 'change' | 'issue') =>
  type === 'change' ? 'changes' : 'issues'

export function workFromDoc(doc: SearchDoc): WorkItem {
  const type = doc.type === 'change' ? 'change' : 'issue'
  return {
    object: 'work_item',
    id: doc.id,
    section: 'everything',
    type,
    kind: type,
    title: doc.title,
    repo: doc.repo,
    number: doc.number,
    state: doc.state,
    severity: null,
    action: null,
    author: doc.author || null,
    labels: doc.labels,
    note: null,
    unread: false,
    path: `/${doc.repo}/${tab(type)}?n=${doc.number}`,
    updated_at: iso(doc.updated),
  }
}

const pathOf = (url: string) => {
  const u = new URL(url, 'http://x')
  return `${u.pathname}${u.search}`
}

export function workFromNotification(
  n: z.output<typeof S.Notification>,
): WorkItem {
  const path = pathOf(n.html_url)
  const num =
    /[?&]n=(\d+)/.exec(path) ?? /\/(?:changes|issues)\/(\d+)/.exec(path)
  return {
    object: 'work_item',
    id: n.id,
    section: 'notifications',
    type: 'notification',
    kind: n.kind,
    title: n.title,
    repo: n.repo && n.repo.includes('/') ? n.repo : null,
    number: num ? Number(num[1]) : null,
    state: n.unread ? 'unread' : 'read',
    severity: null,
    action: null,
    author: null,
    labels: [],
    note: null,
    unread: n.unread,
    path,
    updated_at: n.created_at,
  }
}

export type Watched = {
  /** `owner/name` lower-cased → level set for the repository */
  repos: ReadonlyMap<string, 'all' | 'participating' | 'none'>
  /** `owner/name#issue:N` lower-cased → level set for that subject */
  subjects: ReadonlyMap<string, 'all' | 'participating' | 'none'>
}

export const noWatches: Watched = { repos: new Map(), subjects: new Map() }

/**
 * Open work that involves `me`: theirs, assigned to them, in their accounts,
 * or in something they watch at `all`. What they set to `none` is left out.
 */
export function involves(
  doc: SearchDoc,
  me: string,
  accounts: ReadonlySet<string>,
  watched: Watched = noWatches,
): boolean {
  if (doc.type !== 'change' && doc.type !== 'issue') return false
  const repo = doc.repo.toLowerCase()
  const level =
    watched.subjects.get(`${repo}#${doc.type}:${doc.number}`) ??
    watched.repos.get(repo)
  if (level === 'none') return false
  if (level === 'all') return true
  const lower = me.toLowerCase()
  if (doc.author.toLowerCase() === lower) return true
  if (doc.assignees?.some((a) => a.toLowerCase() === lower)) return true
  const owner = doc.repo.split('/')[0]?.toLowerCase() ?? ''
  return accounts.has(owner)
}

const OPEN = new Set(['open', 'draft'])

export function matches(x: WorkItem, f: WorkFilter): boolean {
  if (f.repo && x.repo?.toLowerCase() !== f.repo.toLowerCase()) return false
  if (f.type && x.type !== f.type) return false
  if (f.state) {
    if (x.state !== f.state) return false
  } else if (x.section === 'everything' && !OPEN.has(x.state)) return false
  if (f.author && x.author?.toLowerCase() !== f.author.toLowerCase())
    return false
  if (
    f.label &&
    !x.labels.some((l) => l.toLowerCase() === f.label!.toLowerCase())
  )
    return false
  return true
}

const rank = Object.fromEntries(inboxSeverities.map((s, i) => [s, i]))

/**
 * The order a section is listed in, as a string that sorts ascending:
 * needs by how costly, then newest; the others newest first.
 */
export function sortKey(x: WorkItem): string {
  const newest = String(9e15 - Date.parse(x.updated_at)).padStart(16, '0')
  return x.section === 'needs'
    ? `${rank[x.severity ?? 'mention'] ?? 9}:${newest}`
    : newest
}

export function sortWork(items: Array<WorkItem>): Array<WorkItem> {
  return items
    .map((x) => [sortKey(x), x] as const)
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x.id < y.id ? -1 : 1))
    .map(([, x]) => x)
}
