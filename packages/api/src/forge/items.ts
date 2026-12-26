import { createHash } from 'node:crypto'
import { apiError } from '../problem'
import { remotePullState, remotePullTarget } from '../lifecycles'
import { ProviderError } from './types'
import type { ChangeState } from '../lifecycles'
import type { ProviderSync } from './sync'
import type {
  ActorRec,
  CommentRec,
  ItemKind,
  ItemRec,
  ProviderStore,
  RemoteRec,
} from './store'
import type {
  ExternalActor,
  ForgeProvider,
  IssueClosedAs,
  ProviderAuth,
  ProviderId,
  RemoteAsset,
  RemoteCheck,
  RemoteComment,
  RemoteIssue,
  RemoteLabel,
  RemoteMilestone,
  RemotePull,
  RemoteRelease,
  RemoteReview,
  RemoteReviewComment,
  WebhookEvent,
} from './types'

const FIRST_PAGES = 30
const BACKOFF_MS = 15 * 60_000
export const ITEMS_EVERY_MS = 24 * 60 * 60_000
export const ITEMS_EVERY_UNHOOKED_MS = 3 * 60 * 60_000
const DOWNLOADS_EVERY_MS = 24 * 60 * 60_000
const CHECKS_BATCH_MS = 2 * 60_000
const SETTLE_RETRY_MS = 60_000
const FORMAT = '2'

const iso = (t: number) => new Date(t).toISOString()

const digestOf = (x: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(x))
    .digest('base64url')
    .slice(0, 16)

function releaseDigests(x: RemoteRelease) {
  const { assets = [], ...rest } = x
  return {
    content: digestOf([rest, assets.map((a) => ({ ...a, downloads: 0 }))]),
    downloads: digestOf(assets.map((a) => [a.name, a.downloads])),
  }
}

type ReleaseDigests = Map<string, ReturnType<typeof releaseDigests>>

type ImportProgress = {
  fmt: string
  at: number
  pulls: true | Array<string>
  issues: true | Array<string>
  releases: boolean
  pullsCursor?: string | null
  pullsPages?: number
  issuesCursor?: string | null
  issuesPages?: number
}

const isKeys = (v: unknown): v is true | Array<string> =>
  v === true || (Array.isArray(v) && v.every((x) => typeof x === 'string'))

const isCursor = (v: unknown): v is string | null | undefined =>
  v === undefined || v === null || typeof v === 'string'

const isPages = (v: unknown): v is number | undefined =>
  v === undefined ||
  (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= FIRST_PAGES)

async function fallbackUnlessRateLimited<T>(
  pending: Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await pending
  } catch (e) {
    if (e instanceof ProviderError && (e.status === 403 || e.status === 429))
      throw e
    return fallback
  }
}

export function parseProgress(raw: string | undefined): ImportProgress | null {
  if (!raw) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return null
  const p = parsed as Record<string, unknown>
  const at = p.at
  const pulls = p.pulls
  const issues = p.issues
  const releases = p.releases
  const pullsCursor = p.pullsCursor
  const pullsPages = p.pullsPages
  const issuesCursor = p.issuesCursor
  const issuesPages = p.issuesPages
  if (
    p.fmt !== FORMAT ||
    typeof at !== 'number' ||
    !Number.isFinite(at) ||
    !isKeys(pulls) ||
    !isKeys(issues) ||
    typeof releases !== 'boolean' ||
    !isCursor(pullsCursor) ||
    !isPages(pullsPages) ||
    !isCursor(issuesCursor) ||
    !isPages(issuesPages)
  )
    return null
  return {
    fmt: FORMAT,
    at,
    pulls: pulls === true ? true : [...pulls],
    issues: issues === true ? true : [...issues],
    releases,
    pullsCursor: pullsCursor ?? null,
    pullsPages: pullsPages ?? 0,
    issuesCursor: issuesCursor ?? null,
    issuesPages: issuesPages ?? 0,
  }
}

export const hooked = (r: RemoteRec) =>
  r.webhookId !== null || (r.provider === 'github' && r.installation !== null)

export function checksDigest(sha: string, checks: Array<RemoteCheck>) {
  const parts = checks
    .map((c) => `${c.id}:${c.state}:${c.updated}`)
    .sort()
    .join('|')
  return `${sha}:${parts}`.slice(0, 2048)
}

export function presentActor(a: (ActorRec & { id: string }) | null) {
  if (!a) return null
  return {
    object: 'external_actor' as const,
    provider: a.provider,
    login: a.login,
    name: a.name,
    avatar_url: a.avatar,
    url: `https://${a.instance}/${a.login}`,
    deleted: a.deleted,
  }
}

const removedOf = (i: ItemRec) =>
  i.removed ? { at: iso(i.removed.at), by: presentActor(i.removed.by) } : null

export function presentPull(provider: ProviderId, i: ItemRec) {
  return {
    object: 'remote_pull' as const,
    provider,
    number: i.number,
    title: i.title,
    body: i.body,
    state: i.state as ChangeState,
    author: presentActor(i.author),
    head_ref: i.head?.ref ?? '',
    head_sha: i.head?.sha ?? '',
    base_ref: i.head?.base ?? '',
    from_fork: i.head?.fromFork ?? false,
    commits_here: i.head?.commitsHere ?? null,
    has_patch: i.hasPatch,
    comments: i.comments,
    url: i.url,
    created_at: iso(i.created),
    updated_at: iso(i.updated),
    closed_at: i.closed === null ? null : iso(i.closed),
    landed_at: i.merged === null ? null : iso(i.merged),
    removed: removedOf(i),
  }
}

export function presentIssue(provider: ProviderId, i: ItemRec) {
  return {
    object: 'remote_issue' as const,
    provider,
    number: i.number,
    title: i.title,
    body: i.body,
    state: i.state as 'open' | 'closed',
    author: presentActor(i.author),
    labels: i.labels,
    comments: i.comments,
    url: i.url,
    created_at: iso(i.created),
    updated_at: iso(i.updated),
    closed_at: i.closed === null ? null : iso(i.closed),
    removed: removedOf(i),
  }
}

export function presentRelease(provider: ProviderId, i: ItemRec) {
  return {
    object: 'remote_release' as const,
    provider,
    tag: i.labels[0] ?? i.key,
    name: i.title,
    body: i.body,
    draft: i.flags?.draft ?? false,
    prerelease: i.flags?.prerelease ?? false,
    author: presentActor(i.author),
    url: i.url,
    created_at: iso(i.created),
    published_at: i.closed === null ? null : iso(i.closed),
    removed: removedOf(i),
  }
}

export function presentComment(c: CommentRec) {
  return {
    object: 'remote_comment' as const,
    author: presentActor(c.author),
    body: c.body,
    created_at: iso(c.created),
    updated_at: iso(c.updated),
    removed: c.removed === null ? null : { at: iso(c.removed), by: null },
  }
}

const who = (a: ExternalActor | null) =>
  a ? { id: a.id, login: a.login } : null

type Who = ReturnType<typeof who>

export type Materialize = (
  full: string,
  item:
    | {
        kind: 'pull'
        host: ProviderId
        number: number
        title: string
        description: string
        state: ChangeState
        author: Who
        base: string
        branch: string
        headSha: string
        created: number
        updated: number
        landed: number | null
        files: Record<string, { add: number; del: number }> | null
        comments: Array<{
          id: string
          author: Who
          body: string
          created: number
        }>
        labels?: Array<string>
        reviews?: Array<{
          id: string
          author: Who
          state: 'approved' | 'changes' | 'commented'
          body: string
          sha: string | null
          created: number
        }>
        lineComments?: Array<{
          id: string
          author: Who
          body: string
          path: string
          line: number | null
          replyTo: string | null
          created: number
          updated: number
        }>
      }
    | {
        kind: 'issue'
        host: ProviderId
        number: number
        title: string
        body: string
        state: 'open' | 'closed'
        author: Who
        labels: Array<string>
        closedAs?: IssueClosedAs | null
        milestone?: RemoteMilestone | null
        assignees?: Array<NonNullable<Who>>
        created: number
        updated: number
        closed: number | null
        comments: Array<{
          id: string
          author: Who
          body: string
          created: number
          updated: number
        }>
      }
    | {
        kind: 'checks'
        host: ProviderId
        number: number
        digest: string
        checks: Array<RemoteCheck>
      }
    | {
        kind: 'secrets'
        host: ProviderId
        names: Array<{ name: string; environment: string | null }>
      }
    | {
        kind: 'release'
        host: ProviderId
        externalId: string
        tag: string
        title: string
        body: string
        prerelease: boolean
        author: Who
        published: number
        assets?: Array<RemoteAsset>
      }
    | {
        kind: 'labels'
        host: ProviderId
        labels: Array<RemoteLabel>
      },
) => Promise<string>

export class RemoteItems {
  private readonly releasesRead = new Map<string, ReleaseDigests>()

  constructor(
    private readonly sync: ProviderSync,
    private readonly hasCommit: (full: string, sha: string) => Promise<boolean>,
    private readonly materialize?: Materialize,
  ) {}

  private get store(): ProviderStore {
    return this.sync.store
  }

  private async linkOf(full: string) {
    const r = await this.store.remoteOfRepo(full)
    if (!r) throw apiError('not_found', `${full} is not linked to a provider.`)
    return r
  }

  async list(full: string, kind: ItemKind) {
    const r = await this.linkOf(full)
    const items = await this.store.itemsOf(full, kind, 200)
    const data =
      kind === 'pull'
        ? items.map((i) => presentPull(r.provider, i))
        : kind === 'issue'
          ? items.map((i) => presentIssue(r.provider, i))
          : items.map((i) => presentRelease(r.provider, i))
    return {
      object: 'list' as const,
      data,
      has_more: false as const,
      next_cursor: null,
    }
  }

  private async one(full: string, kind: 'pull' | 'issue', number: number) {
    const i = await this.store.item(full, kind, String(number))
    if (!i)
      throw apiError(
        'not_found',
        `No ${kind === 'pull' ? 'pull request' : 'issue'} #${number} from the provider in ${full}.`,
      )
    return i
  }

  async pull(full: string, number: number) {
    const r = await this.linkOf(full)
    return presentPull(r.provider, await this.one(full, 'pull', number))
  }

  async issue(full: string, number: number) {
    const r = await this.linkOf(full)
    return presentIssue(r.provider, await this.one(full, 'issue', number))
  }

  async comments(full: string, kind: 'pull' | 'issue', number: number) {
    await this.linkOf(full)
    const i = await this.one(full, kind, number)
    return {
      object: 'list' as const,
      data: (await this.store.commentsOf(i.id)).map(presentComment),
      has_more: false as const,
      next_cursor: null,
    }
  }

  async patch(full: string, number: number) {
    await this.linkOf(full)
    const i = await this.one(full, 'pull', number)
    const p = await this.store.patchOf(i.id)
    if (!p)
      throw apiError(
        'not_found',
        `Pull request #${number} has no patch kept here: its commits are in ${full}.`,
      )
    return {
      object: 'remote_patch' as const,
      number,
      text: p.text,
      truncated: p.truncated,
    }
  }

  private async actor(
    r: RemoteRec,
    a: ExternalActor | null,
    actors?: Map<string, string>,
  ): Promise<string | null> {
    if (!a) return null
    const key = `${r.provider}:${r.instance}:${a.id}`
    const known = actors?.get(key)
    if (known) return known
    const id = await this.store.upsertActor(
      {
        provider: r.provider,
        instance: r.instance,
        externalId: a.id,
        login: a.login,
        name: a.name,
        avatar: a.avatar,
        deleted: false,
      },
      this.sync.now(),
    )
    actors?.set(key, id)
    return id
  }

  private async comments_(
    r: RemoteRec,
    itemId: string,
    list: Array<RemoteComment>,
    actors: Map<string, string> = new Map(),
  ) {
    const out = []
    for (const c of list)
      out.push({
        externalId: c.id,
        body: c.body,
        authorId: await this.actor(r, c.author, actors),
        created: c.created,
        updated: c.updated,
      })
    await this.store.putComments(itemId, out, this.sync.now())
  }

  async syncRepo(r: RemoteRec, o: { full?: boolean } = {}) {
    const forge = this.sync.forge(r.provider)
    const auth = await this.sync.authOf(r).catch(() => null)
    if (!auth) {
      await this.store.setItemsDue(r.repo, null)
      return 0
    }
    const saved = parseProgress(r.etags._resume)
    const full =
      o.full ??
      (r.importedAt === null || r.etags._format !== FORMAT || saved !== null)
    const resumed = full && saved !== null
    const progress: ImportProgress | null = full
      ? (saved ?? {
          fmt: FORMAT,
          at: this.sync.now(),
          pulls: [],
          issues: [],
          releases: false,
          pullsCursor: null,
          pullsPages: 0,
          issuesCursor: null,
          issuesPages: 0,
        })
      : null
    const since = full ? 0 : (r.importedAt ?? 0) - 5 * 60_000
    const etags = { ...r.etags }
    delete etags._resume
    const actors = new Map<string, string>()
    let changed = 0
    try {
      if (full && forge.listLabels && this.materialize) {
        const labels = await forge
          .listLabels(auth, r.fullName)
          .catch(() => null)
        if (labels)
          await this.materialize(r.repo, {
            kind: 'labels',
            host: r.provider,
            labels,
          })
      }
      changed += await this.pulls(
        r,
        forge,
        auth,
        { full, since, etags },
        actors,
        progress,
      )
      changed += await this.issues(
        r,
        forge,
        auth,
        { full, since, etags },
        actors,
        progress,
      )
      changed += await this.releases(
        r,
        forge,
        auth,
        { full, etags },
        actors,
        progress,
      )
      await this.checks(r, forge, auth)
      if (full && forge.secretNames && this.materialize) {
        const names = await forge
          .secretNames(auth, r.fullName)
          .catch(() => null)
        if (names?.length)
          await this.materialize(r.repo, {
            kind: 'secrets',
            host: r.provider,
            names,
          })
      }
    } catch (e) {
      if (progress) {
        etags._resume = JSON.stringify(progress)
        await this.store.patchRemote(r.id, { etags })
      }
      if (
        e instanceof ProviderError &&
        (e.status === 403 || e.status === 429)
      ) {
        await this.store.setItemsDue(r.repo, this.sync.now() + BACKOFF_MS)
        return changed
      }
      throw e
    }
    const settled =
      r.state === 'syncing' &&
      (await this.hasCommit(r.repo, r.meta.defaultBranch).catch(() => false))
    await this.store.patchRemote(r.id, {
      etags: { ...etags, _format: FORMAT },
      importedAt: progress ? progress.at : this.sync.now(),
      ...(settled
        ? {
            state:
              r.provider === 'github' || r.webhookId
                ? ('linked' as const)
                : ('delayed' as const),
          }
        : {}),
    })
    const now = this.sync.now()
    const waiting = r.state === 'syncing' && !settled
    await this.store.setItemsDue(
      r.repo,
      resumed
        ? now
        : now +
            (waiting
              ? SETTLE_RETRY_MS
              : hooked(r)
                ? ITEMS_EVERY_MS
                : ITEMS_EVERY_UNHOOKED_MS),
    )
    if (settled || r.state === 'linked')
      await this.sync.host?.mirror(r.repo, 'in-sync', null)
    return changed
  }

  private async pages<T extends object>(
    first: (
      cursor: string | null,
      etag: string | null,
    ) => Promise<{
      items: Array<T>
      next: string | null
      etag: string | null
      notModified: boolean
    }>,
    o: {
      full: boolean
      since: number
      etags: Record<string, string>
      key: string
      keepEtag?: boolean
      cursor?: string | null
      pages?: number
      onPage?: (items: Array<T>) => Promise<void>
      onAdvance?: (cursor: string | null, pages: number) => void
    },
  ) {
    const all: Array<T> = []
    let cursor: string | null = o.cursor ?? null
    let pages = o.pages ?? 0
    let complete = false
    let paged = false
    const budget = Math.max(0, FIRST_PAGES - pages)
    for (let page = 0; page < budget; page++) {
      const res = await first(
        cursor,
        cursor === null && !o.full ? (o.etags[o.key] ?? null) : null,
      )
      if (cursor === null && pages === 0 && res.etag && !o.keepEtag)
        o.etags[o.key] = res.etag
      if (res.notModified)
        return { items: all, complete: false, unchanged: true, paged: false }
      all.push(...res.items)
      await o.onPage?.(res.items)
      pages++
      cursor = res.next
      o.onAdvance?.(cursor, pages)
      const older = res.items.some(
        (i) => ((i as { updated?: number }).updated ?? Infinity) < o.since,
      )
      paged ||= res.next !== null
      if (!res.next) {
        complete = true
        break
      }
      if (!o.full && older) break
    }
    return { items: all, complete, unchanged: false, paged }
  }

  private async removeMissing(r: RemoteRec, kind: ItemKind, seen: Set<string>) {
    for (const i of await this.store.itemsOf(r.repo, kind, 5000))
      if (!seen.has(i.key) && !i.removed)
        await this.store.markRemoved(r.repo, kind, i.key, this.sync.now(), null)
  }

  private async pulls(
    r: RemoteRec,
    forge: ForgeProvider,
    auth: ProviderAuth,
    o: { full: boolean; since: number; etags: Record<string, string> },
    actors: Map<string, string>,
    progress: ImportProgress | null,
  ) {
    if (progress?.pulls === true) return 0
    const done = new Set(
      progress && Array.isArray(progress.pulls) ? progress.pulls : [],
    )
    let changed = 0
    const got = await this.pages(
      (cursor, etag) => forge.listPulls(auth, r.fullName, { cursor, etag }),
      {
        ...o,
        key: 'pulls',
        keepEtag: Boolean(progress && done.size),
        cursor: progress?.pullsCursor ?? null,
        pages: progress?.pullsPages ?? 0,
        onPage: async (items) => {
          for (const p of items) {
            if (!o.full && p.updated < o.since) continue
            const key = String(p.number)
            if (progress && done.has(key)) continue
            if (await this.pullIn(r, forge, auth, p, o.full, actors)) {
              changed++
              if (progress) {
                done.add(key)
                if (Array.isArray(progress.pulls)) progress.pulls.push(key)
              }
            }
          }
        },
        onAdvance: (cursor, pages) => {
          if (progress) {
            progress.pullsCursor = cursor
            progress.pullsPages = pages
          }
        },
      },
    )
    if (progress && got.complete) progress.pulls = true
    if (o.full && got.complete)
      await this.removeMissing(
        r,
        'pull',
        new Set([...done, ...got.items.map((p) => String(p.number))]),
      )
    return changed
  }

  private async issues(
    r: RemoteRec,
    forge: ForgeProvider,
    auth: ProviderAuth,
    o: { full: boolean; since: number; etags: Record<string, string> },
    actors: Map<string, string>,
    progress: ImportProgress | null,
  ) {
    if (progress?.issues === true) return 0
    const done = new Set(
      progress && Array.isArray(progress.issues) ? progress.issues : [],
    )
    let changed = 0
    const got = await this.pages(
      (cursor, etag) => forge.listIssues(auth, r.fullName, { cursor, etag }),
      {
        ...o,
        key: 'issues',
        keepEtag: Boolean(progress && done.size),
        cursor: progress?.issuesCursor ?? null,
        pages: progress?.issuesPages ?? 0,
        onPage: async (items) => {
          for (const i of items) {
            if (!o.full && i.updated < o.since) continue
            const key = String(i.number)
            if (progress && done.has(key)) continue
            if (await this.issueIn(r, forge, auth, i, o.full, actors)) {
              changed++
              if (progress) {
                done.add(key)
                if (Array.isArray(progress.issues)) progress.issues.push(key)
              }
            }
          }
        },
        onAdvance: (cursor, pages) => {
          if (progress) {
            progress.issuesCursor = cursor
            progress.issuesPages = pages
          }
        },
      },
    )
    if (progress && got.complete) progress.issues = true
    if (o.full && got.complete)
      await this.removeMissing(
        r,
        'issue',
        new Set([...done, ...got.items.map((i) => String(i.number))]),
      )
    return changed
  }

  private async pullIn(
    r: RemoteRec,
    forge: ForgeProvider,
    auth: ProviderAuth,
    p: RemotePull,
    full: boolean,
    actors: Map<string, string> = new Map(),
  ) {
    const key = String(p.number)
    const prev = await this.store.item(r.repo, 'pull', key)
    const next = remotePullState(p)
    const state =
      remotePullTarget(
        (prev?.state as ChangeState | undefined) ?? null,
        next,
      ) ?? (prev?.state as ChangeState)
    const commitsHere = await this.hasCommit(r.repo, p.head.sha).catch(
      () => null,
    )
    const put = await this.store.putItem(r.repo, {
      kind: 'pull',
      number: p.number,
      key,
      title: p.title,
      body: p.body,
      state,
      authorId: await this.actor(r, p.author, actors),
      labels: p.labels ?? [],
      url: p.url,
      created: p.created,
      updated: p.updated,
      closed: p.closed,
      merged: p.merged,
      head: {
        ref: p.head.ref,
        sha: p.head.sha,
        base: p.base.ref,
        fromFork: p.head.fromFork,
        commitsHere,
      },
      flags: { draft: p.draft, prerelease: false },
    })
    const id =
      put ??
      (full ? ((await this.store.item(r.repo, 'pull', key))?.id ?? null) : null)
    if (!id) return false
    if (commitsHere === false) {
      const text = await fallbackUnlessRateLimited<string | null>(
        forge.pullPatch(auth, r.fullName, p.number),
        null,
      )
      if (text) await this.store.putPatch(id, text)
    }
    const comments = await forge.listComments(
      auth,
      r.fullName,
      p.number,
      'pull',
    )
    await this.comments_(r, id, comments, actors)
    await this.materialize?.(r.repo, {
      kind: 'pull',
      host: r.provider,
      number: p.number,
      title: p.title,
      description: p.body,
      state,
      author: who(p.author),
      base: p.base.ref,
      branch: p.head.ref,
      headSha: p.head.sha,
      created: p.created,
      updated: p.updated,
      landed: p.merged,
      files: forge.pullFiles
        ? await fallbackUnlessRateLimited<Record<
            string,
            { add: number; del: number }
          > | null>(forge.pullFiles(auth, r.fullName, p.number), null)
        : null,
      comments: comments.map((c) => ({
        id: c.id,
        author: who(c.author),
        body: c.body,
        created: c.created,
      })),
      labels: p.labels ?? [],
      reviews: forge.listReviews
        ? (
            await fallbackUnlessRateLimited<Array<RemoteReview>>(
              forge.listReviews(auth, r.fullName, p.number),
              [],
            )
          ).map((x) => ({ ...x, author: who(x.author) }))
        : [],
      lineComments: forge.listReviewComments
        ? (
            await fallbackUnlessRateLimited<Array<RemoteReviewComment>>(
              forge.listReviewComments(auth, r.fullName, p.number),
              [],
            )
          ).map((x) => ({ ...x, author: who(x.author) }))
        : [],
    })
    return true
  }

  async createPull(
    full: string,
    pr: {
      head: string
      base: string
      title: string
      body: string
      draft: boolean
    },
    by: string,
  ): Promise<number | null> {
    const w = await this.writable(full, by)
    if (!w?.forge.createPull) return null
    const made = await w.forge.createPull(w.write, w.r.fullName, {
      ...pr,
      body: w.asPerson
        ? pr.body
        : `${pr.body}${pr.body ? '\n\n' : ''}<sub>Opened on cobalt by ${by} (a cobalt account, not a GitHub one).</sub>`,
    })
    await this.pullIn(
      w.r,
      w.forge,
      w.write,
      made,
      true,
      new Map<string, string>(),
    ).catch(() => this.store.setItemsDue(w.r.repo, this.sync.now()))
    return made.number
  }

  private async issueIn(
    r: RemoteRec,
    forge: ForgeProvider,
    auth: ProviderAuth,
    i: RemoteIssue,
    full: boolean,
    actors: Map<string, string> = new Map(),
  ) {
    const put = await this.store.putItem(r.repo, {
      kind: 'issue',
      number: i.number,
      key: String(i.number),
      title: i.title,
      body: i.body,
      state: i.state,
      authorId: await this.actor(r, i.author, actors),
      labels: i.labels,
      url: i.url,
      created: i.created,
      updated: i.updated,
      closed: i.closed,
      merged: null,
      head: null,
      flags: null,
    })
    const id =
      put ??
      (full
        ? ((await this.store.item(r.repo, 'issue', String(i.number)))?.id ??
          null)
        : null)
    if (!id) return false
    const comments = await forge.listComments(
      auth,
      r.fullName,
      i.number,
      'issue',
    )
    await this.comments_(r, id, comments, actors)
    await this.materialize?.(r.repo, {
      kind: 'issue',
      host: r.provider,
      number: i.number,
      title: i.title,
      body: i.body,
      state: i.state,
      author: who(i.author),
      labels: i.labels,
      closedAs: i.closedAs ?? null,
      ...(i.milestone === undefined ? {} : { milestone: i.milestone }),
      assignees: (i.assignees ?? []).map((a) => who(a)!),
      created: i.created,
      updated: i.updated,
      closed: i.closed,
      comments: comments.map((c) => ({
        id: c.id,
        author: who(c.author),
        body: c.body,
        created: c.created,
        updated: c.updated,
      })),
    })
    return true
  }

  async createIssue(
    full: string,
    issue: { title: string; body: string; labels: Array<string> },
    by: string,
  ): Promise<number | null> {
    const w = await this.writable(full, by)
    if (!w?.forge.createIssue) return null
    const login = w.asPerson ? await this.sync.githubLogin(by) : null
    const recent =
      login && w.forge.recentIssuesBy
        ? await w.forge
            .recentIssuesBy(
              w.write,
              w.r.fullName,
              login,
              this.sync.now() - 10 * 60_000,
            )
            .catch(() => [])
        : []
    const made =
      recent.find((i) => i.title === issue.title) ??
      (await w.forge.createIssue(w.write, w.r.fullName, {
        title: issue.title,
        body: w.asPerson
          ? issue.body
          : `${issue.body}${issue.body ? '\n\n' : ''}<sub>Opened on cobalt by ${by} (a cobalt account, not a GitHub one).</sub>`,
        labels: issue.labels,
      }))
    await this.issueIn(
      w.r,
      w.forge,
      w.write,
      made,
      true,
      new Map<string, string>(),
    ).catch(() => this.store.setItemsDue(w.r.repo, this.sync.now()))
    return made.number
  }

  private async writable(full: string, by: string) {
    const r = await this.store.remoteOfRepo(full)
    if (!r || r.state === 'gone' || r.state === 'archived') return null
    const forge = this.sync.forge(r.provider)
    const auth = await this.sync.authOf(r)
    if (!auth) return null
    const mine = r.provider === 'github' ? await this.sync.githubAs(by) : null
    if (r.provider === 'github' && !mine && !r.botWrites)
      throw githubLinkRequired(full, r)
    return { r, forge, auth, write: mine ?? auth, asPerson: Boolean(mine) }
  }

  async updateIssue(
    full: string,
    number: number,
    patch: Parameters<NonNullable<ForgeProvider['updateIssue']>>[3],
    by: string,
  ): Promise<boolean> {
    const w = await this.writable(full, by)
    if (!w?.forge.updateIssue) return false
    const made = await w.forge.updateIssue(w.write, w.r.fullName, number, patch)
    await this.issueIn(
      w.r,
      w.forge,
      w.write,
      made,
      true,
      new Map<string, string>(),
    ).catch(() => this.store.setItemsDue(w.r.repo, this.sync.now()))
    return true
  }

  async commentIssue(
    full: string,
    number: number,
    body: string,
    by: string,
  ): Promise<string | null> {
    const w = await this.writable(full, by)
    if (!w?.forge.createComment || !w.forge.getIssue) return null
    const made = await w.forge.createComment(
      w.write,
      w.r.fullName,
      number,
      w.asPerson
        ? body
        : `${body}\n\n<sub>Written on cobalt by ${by} (a cobalt account, not a GitHub one).</sub>`,
    )
    const issue = await w.forge.getIssue(w.write, w.r.fullName, number)
    await this.issueIn(
      w.r,
      w.forge,
      w.write,
      issue,
      true,
      new Map<string, string>(),
    ).catch(() => this.store.setItemsDue(w.r.repo, this.sync.now()))
    return made.id
  }

  private async releases(
    r: RemoteRec,
    forge: ForgeProvider,
    auth: ProviderAuth,
    o: { full: boolean; etags: Record<string, string> },
    actors: Map<string, string>,
    progress: ImportProgress | null,
  ) {
    if (progress?.releases) return 0
    const etags = { ...o.etags }
    const got = await this.pages(
      (cursor, etag) => forge.listReleases(auth, r.fullName, { cursor, etag }),
      { full: o.full, since: 0, etags, key: 'releases' },
    )
    if (got.unchanged) {
      if (progress) progress.releases = true
      return 0
    }
    const read: ReleaseDigests = new Map(
      got.items.map((x) => [x.id, releaseDigests(x)]),
    )
    const all = [...read]
    const ids = digestOf(all.map(([id]) => id).sort())
    const content = digestOf(all.map(([id, d]) => [id, d.content]))
    const downloads = digestOf(all.map(([id, d]) => [id, d.downloads]))
    const known = o.full ? undefined : this.releasesRead.get(r.id)
    const now = this.sync.now()
    const countsDue =
      o.full ||
      (o.etags._downloads !== downloads &&
        now - (Number(o.etags._downloadsAt) || 0) >= DOWNLOADS_EVERY_MS)
    let changed = 0
    for (const x of got.items) {
      const was = known?.get(x.id)
      const is = read.get(x.id)!
      const edited =
        o.full || (o.etags._releases !== content && was?.content !== is.content)
      if (edited) {
        if (await this.releaseIn(r, x, actors)) changed++
      } else if (countsDue && was?.downloads !== is.downloads)
        await this.releaseHere(r, x)
    }
    if (got.complete && (o.full || o.etags._releaseIds !== ids))
      await this.removeMissing(r, 'release', new Set(read.keys()))
    const settled = countsDue || o.etags._downloads === downloads
    this.releasesRead.set(
      r.id,
      new Map(
        all.map(([id, d]) => [
          id,
          {
            ...d,
            downloads: settled
              ? d.downloads
              : (known?.get(id)?.downloads ?? ''),
          },
        ]),
      ),
    )
    Object.assign(o.etags, etags, {
      _releases: content,
      _releaseIds: ids,
      ...(countsDue
        ? { _downloads: downloads, _downloadsAt: String(now) }
        : {}),
    })
    if (got.paged) delete o.etags.releases
    if (progress) progress.releases = true
    return changed
  }

  private async releaseIn(
    r: RemoteRec,
    x: RemoteRelease,
    actors: Map<string, string> = new Map(),
  ) {
    const put = await this.store.putItem(r.repo, {
      kind: 'release',
      number: 0,
      key: x.id,
      title: x.name,
      body: x.body,
      state: x.draft ? 'draft' : 'published',
      authorId: await this.actor(r, x.author, actors),
      labels: [x.tag],
      url: x.url,
      created: x.created,
      updated: x.published ?? x.created,
      closed: x.published,
      merged: null,
      head: null,
      flags: { draft: x.draft, prerelease: x.prerelease },
    })
    const id =
      put ?? (await this.store.item(r.repo, 'release', x.id))?.id ?? null
    if (!id) return false
    await this.releaseHere(r, x)
    return true
  }

  private async releaseHere(r: RemoteRec, x: RemoteRelease) {
    if (x.draft) return
    await this.materialize?.(r.repo, {
      kind: 'release',
      host: r.provider,
      externalId: x.id,
      tag: x.tag,
      title: x.name,
      body: x.body,
      prerelease: x.prerelease,
      author: who(x.author),
      published: x.published ?? x.created,
      assets: x.assets ?? [],
    })
  }

  private async checks(r: RemoteRec, forge: ForgeProvider, auth: ProviderAuth) {
    if (!forge.checksOf || !this.materialize) return
    const open = (await this.store.itemsOpen(r.repo, 'pull', 200)).filter((p) =>
      Boolean(p.head),
    )
    for (const p of open.slice(0, 50)) {
      const sha = p.head!.sha
      const checks = await forge
        .checksOf(auth, r.fullName, sha)
        .catch(() => null)
      if (!checks) continue
      const digest = checksDigest(sha, checks)
      if (p.checksDigest === digest) continue
      await this.materialize(r.repo, {
        kind: 'checks',
        host: r.provider,
        number: p.number,
        digest,
        checks,
      })
    }
  }

  private async refreshDeletedComment(r: RemoteRec, number: number) {
    try {
      for (const kind of ['pull', 'issue'] as const) {
        const item = await this.store.item(r.repo, kind, String(number))
        if (!item) continue
        const auth = await this.sync.authOf(r)
        if (!auth) return false
        const forge = this.sync.forge(r.provider)
        const comments = await forge.listComments(
          auth,
          r.fullName,
          number,
          kind,
        )
        await this.comments_(r, item.id, comments, new Map())
        return true
      }
      return false
    } catch {
      return false
    }
  }

  private async resetImport(r: RemoteRec) {
    const patch: Parameters<ProviderStore['patchRemote']>[1] = {
      importedAt: null,
    }
    if (Object.hasOwn(r.etags, '_resume')) {
      const etags = { ...r.etags }
      delete etags._resume
      patch.etags = etags
    }
    await this.store.patchRemote(r.id, patch)
  }

  async onEvent(
    r: RemoteRec,
    ev: Extract<
      WebhookEvent,
      { kind: 'pull_request' | 'issues' | 'release' | 'comment' | 'checks' }
    >,
  ) {
    if (
      ev.action === 'deleted' &&
      ev.number !== null &&
      ev.kind !== 'comment' &&
      ev.kind !== 'checks'
    ) {
      const kind: ItemKind =
        ev.kind === 'pull_request'
          ? 'pull'
          : ev.kind === 'issues'
            ? 'issue'
            : 'release'
      if (kind !== 'release')
        await this.store.markRemoved(
          r.repo,
          kind,
          String(ev.number),
          this.sync.now(),
          await this.actor(r, ev.actor),
        )
    }
    if (ev.kind === 'comment' && ev.action === 'deleted') {
      if (
        ev.number !== null &&
        (await this.refreshDeletedComment(r, ev.number))
      )
        return
      await this.resetImport(r)
    } else if (
      ev.action === 'deleted' &&
      ev.kind !== 'comment' &&
      ev.kind !== 'checks'
    ) {
      await this.resetImport(r)
    }
    const now = this.sync.now()
    if (ev.kind === 'checks') {
      const due = r.itemsDue
      if (due !== undefined && due <= now + CHECKS_BATCH_MS) return
      await this.store.setItemsDue(r.repo, now + CHECKS_BATCH_MS)
      return
    }
    await this.store.setItemsDue(r.repo, now)
  }
}

export function githubLinkRequired(full: string, r: { fullName: string }) {
  return apiError(
    'link_required',
    `${full} is mirrored to GitHub (${r.fullName}): link your GitHub account to write to it, so it shows under your name there.`,
    {
      hint: 'Link GitHub in Settings, Accounts. Or an owner can let the cobalt app write for people without one again (Settings, Contributions).',
    },
  )
}
