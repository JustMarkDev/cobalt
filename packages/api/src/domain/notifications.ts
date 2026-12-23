import { newId } from '../ids'
import { mentions } from '../references'
import { personPrincipal } from '../auth'
import { apiError } from '../problem'
import type { CursorPosition } from '../cursor'
import type { EventRecord } from '../events'
import type {
  ActorRec,
  NotificationKind,
  NotificationPrefs,
  NotificationRec,
  RepoRec,
  Viewer,
} from './records'
import { DomainSync } from './sync'
import { effectiveLevel, reaches, subjectOf, watchNotice } from '../watching'
import type { WatchLevel } from '../watching'

export const defaultPrefs: NotificationPrefs = {
  handoff: true,
  review: true,
  mention: true,
  release: true,
  ci: true,
  issue: true,
  import: true,
  digest: false,
}

export abstract class DomainNotifications extends DomainSync {
  readonly inboxes = new Map<string, Array<NotificationRec>>()
  readonly notificationPrefs = new Map<string, NotificationPrefs>()
  inboxRev = new Map<string, number>()

  protected override emit(
    repo: RepoRec,
    type: string,
    by: ActorRec,
    subject: { object: string; id: string; number: number | null },
    changes: Array<string>,
    data: Record<string, unknown> | null,
  ): EventRecord {
    const e = super.emit(repo, type, by, subject, changes, data)
    const told = new Set<string>()
    this.fanOut(repo, type, by, subject, changes, data, told)
    this.toWatchers(repo, type, by, subject, data, told)
    return e
  }

  /** repo id → handle → subject (`''` for the repository) → level */
  readonly watches = new Map<string, Map<string, Map<string, WatchLevel>>>()

  watchLevel(repo: RepoRec, handle: string, subject: string) {
    return this.watches.get(repo.id)?.get(handle)?.get(subject) ?? null
  }

  private levelFor(repo: RepoRec, handle: string, subject: string | null) {
    return effectiveLevel(
      this.watchLevel(repo, handle, ''),
      subject ? this.watchLevel(repo, handle, subject) : null,
    )
  }

  async getWatch(owner: string, name: string, p: Viewer, subject: string) {
    const repo = this.resolve(owner, name, p)
    const me = this.me(p)
    return {
      repo: this.watchLevel(repo, me, ''),
      subject: subject ? this.watchLevel(repo, me, subject) : null,
    }
  }

  async setWatch(
    owner: string,
    name: string,
    p: Viewer,
    subject: string,
    level: WatchLevel | null,
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p)
    const me = this.me(p)
    if (!dry) {
      let people = this.watches.get(repo.id)
      if (!people) this.watches.set(repo.id, (people = new Map()))
      let mine = people.get(me)
      if (!mine) people.set(me, (mine = new Map()))
      if (level === null) mine.delete(subject)
      else mine.set(subject, level)
      if (!mine.size) people.delete(me)
      this.watchRev.set(me, (this.watchRev.get(me) ?? 0) + 1)
    }
    return this.getWatch(owner, name, p, subject).then((w) =>
      dry
        ? {
            repo: subject ? w.repo : level,
            subject: subject ? level : null,
          }
        : w,
    )
  }

  async listWatches(p: Viewer) {
    const me = this.me(p)
    const out: Array<{ repo: string; subject: string; level: WatchLevel }> = []
    for (const r of this.reposById.values()) {
      const mine = this.watches.get(r.id)?.get(me)
      if (!mine || !this.canRead(r, p)) continue
      for (const [subject, level] of mine)
        out.push({ repo: `${r.owner}/${r.name}`, subject, level })
    }
    return out
  }

  readonly watchRev = new Map<string, number>()

  /** Everyone who watches the repository or this subject at `all`. */
  private toWatchers(
    repo: RepoRec,
    type: string,
    by: ActorRec,
    subject: { number: number | null },
    data: Record<string, unknown> | null,
    told: Set<string>,
  ) {
    const people = this.watches.get(repo.id)
    if (!people) return
    const d = (data ?? {}) as { title?: string; issue?: number }
    const subj = subjectOf(type, subject.number, d)
    const notice = watchNotice({
      type,
      by: by.handle,
      full: `${repo.owner}/${repo.name}`,
      number: subject.number,
      title: d.title,
      issue: d.issue,
      issueTitle: d.issue ? repo.issues.get(d.issue)?.title : undefined,
    })
    if (!notice) return
    const about =
      subject.number !== null && !type.startsWith('issue.')
        ? repo.changes.get(subject.number)
        : undefined
    for (const handle of people.keys()) {
      if (handle === by.handle || told.has(handle)) continue
      if (this.levelFor(repo, handle, subj) !== 'all') continue
      const p = personPrincipal(handle, this.now())
      if (!this.canRead(repo, p)) continue
      if (about && repo.accessRules?.length && !this.seesChange(repo, about, p))
        continue
      told.add(handle)
      this.notify(handle, { ...notice, repo: `${repo.owner}/${repo.name}` })
    }
  }

  private fanOut(
    repo: RepoRec,
    type: string,
    by: ActorRec,
    subject: { object: string; id: string; number: number | null },
    changes: Array<string>,
    data: Record<string, unknown> | null,
    told: Set<string>,
  ) {
    const full = `${repo.owner}/${repo.name}`
    const n = subject.number
    const d = (data ?? {}) as {
      title?: string
      body?: string
      author?: { handle: string }
      assignees?: Array<{ handle: string }>
      issue?: number
    }
    const about =
      n !== null && !type.startsWith('issue.') ? repo.changes.get(n) : undefined
    const subj = subjectOf(type, n, d)
    const tell = (
      who: string | undefined,
      kind: NotificationKind,
      title: string,
      path: string,
    ) => {
      if (!who || who === by.handle) return
      if (
        about &&
        repo.accessRules?.length &&
        !this.seesChange(repo, about, personPrincipal(who, this.now()))
      )
        return
      told.add(who)
      if (!reaches(this.levelFor(repo, who, subj), kind)) return
      this.notify(who, { kind, title, repo: full, path })
    }
    if (type === 'issue.created' || type === 'issue.updated') {
      if (
        !d.assignees ||
        (type === 'issue.updated' && !changes.includes('assignees'))
      )
        return
      for (const a of d.assignees)
        tell(
          a.handle,
          'issue',
          `${by.handle} assigned you #${n} ${d.title ?? ''}`.trim(),
          `/${full}/issues?n=${n}`,
        )
      return
    }
    if (type === 'issue.commented') {
      const issue = repo.issues.get(d.issue ?? -1)
      for (const h of mentions(d.body ?? ''))
        tell(
          h,
          'mention',
          `${by.handle} mentioned you on #${d.issue} ${issue?.title ?? ''}`.trim(),
          `/${full}/issues?n=${d.issue}`,
        )
      return
    }
    const author = d.author?.handle
    const addressed = (data as { addressed?: unknown } | null)?.addressed
    if (Array.isArray(addressed)) {
      for (const x of addressed as Array<{ author: string; patch_set: number }>)
        tell(
          x.author,
          'review',
          `${by.handle} addressed your comment on #${n} in patch set ${x.patch_set}`,
          `/${full}/changes?n=${n}`,
        )
      if (type === 'change.comment_addressed') return
    }
    if (type === 'change.commented') {
      const t = data as { body?: string; thread?: Array<string> } | null
      const heard = new Set<string>()
      const where = `/${full}/changes?n=${n}`
      for (const h of mentions(t?.body ?? '')) {
        heard.add(h)
        tell(
          h,
          'mention',
          `${by.handle} mentioned you on #${n} ${d.title ?? ''}`.trim(),
          where,
        )
      }
      for (const h of [author, ...(t?.thread ?? [])])
        if (h && !heard.has(h)) {
          heard.add(h)
          tell(
            h,
            'review',
            `${by.handle} commented on #${n} ${d.title ?? ''}`.trim(),
            where,
          )
        }
      return
    }
    if (type === 'finding.raised')
      tell(
        author,
        'review',
        `${by.handle} raised a finding on #${n} ${d.title ?? ''}`.trim(),
        `/${full}/changes?n=${n}`,
      )
    if (type === 'change.reviewed')
      tell(
        author,
        'review',
        `${by.handle} reviewed #${n} ${d.title ?? ''}`.trim(),
        `/${full}/changes?n=${n}`,
      )
    if (type === 'ci.failed')
      tell(
        author,
        'ci',
        `Checks failed on #${n} ${d.title ?? ''}`.trim(),
        `/${full}/changes?n=${n}`,
      )
    if (type === 'change.landed')
      tell(
        author,
        'review',
        `${by.handle} landed #${n} ${d.title ?? ''}`.trim(),
        `/${full}/changes?n=${n}`,
      )
  }

  protected override onRepoMoved(from: string, to: string) {
    super.onRepoMoved(from, to)
    for (const list of this.inboxes.values())
      for (const x of list)
        if (x.repo === from) {
          x.repo = to
          if (x.path.startsWith(`/${from}/`))
            x.path = `/${to}${x.path.slice(from.length + 1)}`
        }
  }

  notify(
    handle: string,
    n: {
      kind: NotificationKind
      title: string
      repo: string | null
      path: string
      at?: number
      unread?: boolean
      id?: string
    },
  ) {
    const account = this.accounts.get(handle)
    if (account?.kind !== 'person') return
    const prefs = this.notificationPrefs.get(handle) ?? defaultPrefs
    if (!prefs[n.kind]) return
    const at = n.at ?? this.now()
    const list = this.inboxes.get(handle) ?? []
    list.unshift({
      id: n.id ?? newId('notification', at),
      kind: n.kind,
      title: n.title,
      repo: n.repo,
      path: n.path,
      unread: n.unread ?? true,
      created: at,
    })
    if (list.length > 1000) list.length = 1000
    this.inboxes.set(handle, list)
    this.inboxRev.set(handle, (this.inboxRev.get(handle) ?? 0) + 1)
  }

  private me(p: Viewer) {
    if (!p) throw apiError('unauthenticated', 'Sign in to read your inbox.')
    return p.handle
  }

  private visible(p: Viewer, list: Array<NotificationRec>) {
    return list.filter(
      (x) => !x.repo || x.repo.startsWith('~') || this.mayReadRepo(x.repo, p),
    )
  }

  private mayReadRepo(full: string, p: Viewer) {
    const r = this.repos.get(full) ?? this.repos.get(full.toLowerCase())
    if (!r) return !full.includes('/')
    return this.canRead(r, p)
  }

  private presentNotification(x: NotificationRec) {
    return {
      object: 'notification' as const,
      id: x.id,
      kind: x.kind,
      title: x.title,
      repo: x.repo,
      html_url: `${this.urls.html}${x.path}`,
      unread: x.unread,
      created_at: new Date(x.created).toISOString(),
    }
  }

  async listNotifications(
    p: Viewer,
    q: {
      unread?: boolean
      kind?: NotificationKind
      after: CursorPosition | null
      limit: number
    },
  ) {
    const all = this.visible(p, this.inboxes.get(this.me(p)) ?? []).filter(
      (x) => (!q.unread || x.unread) && (!q.kind || x.kind === q.kind),
    )
    let start = 0
    if (q.after) {
      const k = all.findIndex((x) => x.id === q.after!.id)
      start = k >= 0 ? k + 1 : all.length
    }
    const items = all.slice(start, start + q.limit)
    const last = items.at(-1)
    return {
      items: items.map((x) => this.presentNotification(x)),
      next:
        start + q.limit < all.length && last
          ? { key: start + q.limit, id: last.id }
          : null,
    }
  }

  async notificationsVersion(p: Viewer) {
    const h = this.me(p)
    return `${h}.${this.inboxRev.get(h) ?? 0}.${this.accessRevision}`
  }

  async unreadCount(p: Viewer) {
    const list = this.visible(p, this.inboxes.get(this.me(p)) ?? [])
    return {
      object: 'notification_count' as const,
      unread: list.filter((x) => x.unread).length,
    }
  }

  async markRead(p: Viewer, id: string | null) {
    const h = this.me(p)
    const list = this.inboxes.get(h) ?? []
    if (id !== null && !list.some((x) => x.id === id))
      throw apiError('not_found', `No notification ${id}.`)
    let changed = false
    for (const x of list)
      if ((id === null || x.id === id) && x.unread) {
        x.unread = false
        changed = true
      }
    if (changed) this.inboxRev.set(h, (this.inboxRev.get(h) ?? 0) + 1)
  }

  async getNotificationPrefs(p: Viewer) {
    return {
      object: 'notification_preferences' as const,
      ...(this.notificationPrefs.get(this.me(p)) ?? defaultPrefs),
    }
  }

  async updateNotificationPrefs(p: Viewer, body: Partial<NotificationPrefs>) {
    const h = this.me(p)
    const next = { ...(this.notificationPrefs.get(h) ?? defaultPrefs) }
    for (const [k, v] of Object.entries(body) as Array<
      [string, boolean | undefined]
    >)
      if (v !== undefined) next[k as keyof NotificationPrefs] = v
    this.notificationPrefs.set(h, next)
    return { object: 'notification_preferences' as const, ...next }
  }
}
