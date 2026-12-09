import { getGitRepo } from '@cobaltforge/git'
import type { GitStores, ProvisionOptions } from '@cobaltforge/git/stores'
import type { GitRemotes } from '@cobaltforge/git/remote'
import { copyHistory, pushRef } from '@cobaltforge/git/transfer'
import { apiError } from './problem'
import type { EventLog } from './events'
import type {
  CommitFilesOptions,
  GitRepo,
  MergeOptions,
  Refs,
} from '@cobaltforge/git'

export type GitCommit = {
  sha: string
  parents: Array<string>
  message: string
  author: { name: string; email: string }
  committer: { name: string; email: string }
  date: string
  signature?: string
  payload?: string
}

export type GitDiffFile = {
  path: string
  state: 'added' | 'modified' | 'deleted'
  additions: number
  deletions: number
  patch: string
}

export type GitBlameLine = {
  line: number
  sha: string
  author: { name: string; email: string }
  date: string
  summary: string
  originalPath: string
  originalLine: number
}

export type GitCompared = {
  sha: string
  base: string | null
  mergeBase: string | null
  files: Array<GitDiffFile>
}

export interface GitData {
  files: (
    repo: string,
    ref?: string,
  ) => Promise<{ ref: string; paths: Array<string>; complete?: boolean }>
  blob: (repo: string, path: string, ref?: string) => Promise<Uint8Array | null>
  commits: (
    repo: string,
    limit: number,
    from?: { ref?: string; path?: string },
  ) => Promise<Array<GitCommit>>
  commit: (repo: string, sha: string) => Promise<GitCommit>
  /** Every branch and tag with the commit it points at. */
  refs?: (repo: string) => Promise<Refs>
  /** The commit a branch points at, or null when it has none. */
  head?: (repo: string, branch: string) => Promise<string | null>
  /**
   * The branches here are the truth: one that is not here does not exist.
   * False for the sample store, whose changes stand for pushes never made.
   */
  readonly authoritative?: boolean
  /** Commit files on a branch in the store; the new commit's sha. */
  commitFiles?: (repo: string, o: CommitFilesOptions) => Promise<string>
  /** Remove a branch that is not the default. */
  deleteBranch?: (repo: string, branch: string) => Promise<void>
  /** Point a branch back at `sha`, only while it points at `expected`. */
  resetBranch?: (
    repo: string,
    branch: string,
    sha: string,
    expected: string,
  ) => Promise<void>
  /** Land a branch on another in the store. */
  merge?: (
    repo: string,
    o: MergeOptions,
  ) => Promise<{ sha: string; before: string | null }>
  diff: (
    repo: string,
    sha: string,
    base?: string,
  ) => Promise<{ sha: string; base: string | null; files: Array<GitDiffFile> }>
  blame: (
    repo: string,
    path: string,
    ref?: string,
  ) => Promise<{ ref: string; lines: Array<GitBlameLine> }>
  compare: (
    repo: string,
    base: string,
    head: string,
    path?: string,
  ) => Promise<GitCompared>
  setRepo?: (repo: string, storeId: string) => void
  /** Make `storeId` a copy of repository `from`: every branch and tag. */
  fork?: (from: string, storeId: string, defaultBranch: string) => Promise<void>
  /**
   * Point `branch` in repository `to` at `sha`, a commit of repository
   * `from`, bringing what it needs. The caller checks it is a fast-forward.
   */
  syncBranch?: (
    from: string,
    to: string,
    branch: string,
    old: string | null,
    sha: string,
  ) => Promise<void>
  provision?: (storeId: string, opts?: ProvisionOptions) => Promise<void>
  pull?: (storeId: string) => Promise<void>
  detach?: (storeId: string) => Promise<void>
  upstreams?: GitStores
  dropRepo?: (repo: string) => void
  storeOf?: (repo: string) => string | undefined
}

const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i
const LISTINGS_KEPT = 32

type Listing = { ref: string; paths: Array<string>; complete: boolean }

const commitOf = (c: {
  sha: string
  parentShas: Array<string>
  message: string
  authorName: string
  authorEmail: string
  committerName: string
  committerEmail: string
  date: Date
  signature?: string
  payload?: string
}): GitCommit => ({
  sha: c.sha,
  parents: c.parentShas,
  message: c.message,
  author: { name: c.authorName, email: c.authorEmail },
  committer: { name: c.committerName, email: c.committerEmail },
  date: c.date.toISOString(),
  ...(c.signature ? { signature: c.signature } : {}),
  ...(c.payload !== undefined ? { payload: c.payload } : {}),
})

async function guarded<T>(what: string, call: () => Promise<T>): Promise<T> {
  try {
    return await call()
  } catch (e) {
    const status = (e as { status?: number }).status
    if (status === 404) throw apiError('not_found', `${what} was not found.`)
    throw e
  }
}

export class StoreGit implements GitData {
  readonly authoritative: boolean
  private readonly stores = new Map<string, string>()
  constructor(
    private readonly open: ((storeId: string) => GitRepo) & {
      copy?: (from: string, to: string) => void
      setBranch?: (
        from: string,
        to: string,
        branch: string,
        sha: string,
      ) => void
    } = getGitRepo,
    provisioner?: GitStores,
    remotes?: GitRemotes,
  ) {
    this.authoritative = remotes !== undefined
    const copy = open.copy
    const setBranch = open.setBranch
    if (remotes)
      this.syncBranch = async (from, to, branch, old, sha) => {
        const [a, b] = await Promise.all([
          this.storeIdOf(from),
          this.storeIdOf(to),
        ])
        const [src, dst] = await Promise.all([
          remotes.open(a, { write: false, subject: 'cobalt-fork-sync' }),
          remotes.open(b, { write: true, subject: 'cobalt-fork-sync' }),
        ])
        await pushRef(src, dst, `refs/heads/${branch}`, old, sha)
        this.listings.clear()
      }
    else if (setBranch)
      this.syncBranch = async (from, to, branch, _old, sha) => {
        setBranch(
          await this.storeIdOf(from),
          await this.storeIdOf(to),
          branch,
          sha,
        )
      }
    if (provisioner && remotes)
      this.fork = async (from, storeId, defaultBranch) => {
        const source = await this.storeIdOf(from)
        await provisioner.provision(storeId, { defaultBranch })
        const [src, dst] = await Promise.all([
          remotes.open(source, { write: false, subject: 'cobalt-fork' }),
          remotes.open(storeId, { write: true, subject: 'cobalt-fork' }),
        ])
        await copyHistory(src, dst, { first: `refs/heads/${defaultBranch}` })
      }
    else if (copy)
      this.fork = async (from, storeId) => {
        copy(await this.storeIdOf(from), storeId)
      }
    if (provisioner) {
      this.provision = (storeId, opts) => provisioner.provision(storeId, opts)
      this.pull = (storeId) => provisioner.pull(storeId)
      this.detach = (storeId) => provisioner.detach(storeId)
      this.upstreams = provisioner
    }
  }

  fork?: GitData['fork']
  syncBranch?: GitData['syncBranch']
  provision?: GitData['provision']
  pull?: GitData['pull']
  detach?: GitData['detach']
  upstreams?: GitStores

  setRepo(repo: string, storeId: string) {
    this.stores.set(repo.toLowerCase(), storeId)
  }

  dropRepo(repo: string) {
    this.stores.delete(repo.toLowerCase())
  }

  storeOf(repo: string) {
    return this.stores.get(repo.toLowerCase())
  }

  resolveStore?: (full: string) => Promise<string | null>

  private async storeIdOf(full: string) {
    const key = full.toLowerCase()
    let id = this.stores.get(key)
    if (!id && this.resolveStore) {
      id = (await this.resolveStore(full)) ?? undefined
      if (!id) throw apiError('not_found', `No repository ${full}.`)
      this.stores.set(key, id)
    }
    return id ?? full.split('/')[1]
  }

  private async repo(full: string) {
    return this.open(await this.storeIdOf(full))
  }

  // Whole file listings of repositories that take several pages to list, by
  // commit. A listing of a commit never changes, and putting one together costs
  // a call per page, so the newest few are kept.
  private readonly listings = new Map<string, Promise<Listing>>()

  files(repo: string, ref?: string) {
    return guarded(`The ref ${ref ?? 'main'}`, async () => {
      const store = await this.repo(repo)
      const first = await store.listFiles({ ref, recursive: true })
      if (!first.hasMore || !first.nextCursor)
        return { ref: first.ref, paths: first.paths, complete: true }
      // The rest is read at the commit the first page answered for, so the
      // pages are one listing even if the branch moves in between.
      const pinned = FULL_SHA.test(first.ref)
      const at = pinned ? first.ref : ref
      const rest = () => this.restOfListing(store, at, first)
      if (!pinned) return rest()
      const key = `${repo.toLowerCase()}\u0000${first.ref}`
      let listing = this.listings.get(key)
      if (listing) {
        this.listings.delete(key)
      } else {
        listing = rest()
        listing.catch(() => {
          if (this.listings.get(key) === listing) this.listings.delete(key)
        })
      }
      this.listings.set(key, listing)
      while (this.listings.size > LISTINGS_KEPT) {
        const oldest = this.listings.keys().next()
        if (oldest.done) break
        this.listings.delete(oldest.value)
      }
      const done = await listing
      return { ...done, paths: done.paths.slice() }
    })
  }

  private async restOfListing(
    store: GitRepo,
    ref: string | undefined,
    first: Awaited<ReturnType<GitRepo['listFiles']>>,
  ): Promise<Listing> {
    const paths = [...first.paths]
    let cursor = first.nextCursor
    for (let page = 1; page < 100; page++) {
      const r = await store.listFiles({ ref, recursive: true, cursor })
      paths.push(...r.paths)
      if (!r.hasMore || !r.nextCursor)
        return { ref: first.ref, paths, complete: true }
      cursor = r.nextCursor
    }
    return { ref: first.ref, paths, complete: false }
  }

  blob(repo: string, path: string, ref?: string) {
    return guarded(`${path} at ${ref ?? 'main'}`, async () => {
      const res = await (await this.repo(repo)).getFileStream({ path, ref })
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null
    })
  }

  commits(repo: string, limit: number, from?: { ref?: string; path?: string }) {
    return guarded(
      from?.path ? `The history of ${from.path}` : 'The history',
      async () =>
        (
          await (
            await this.repo(repo)
          ).listCommits({
            limit,
            ...(from?.ref ? { branch: from.ref } : {}),
            ...(from?.path ? { path: from.path } : {}),
          })
        ).commits.map(commitOf),
    )
  }

  commitFiles(repo: string, o: CommitFilesOptions) {
    return guarded(`Committing to ${o.branch}`, async () => {
      const store = await this.repo(repo)
      if (!store.commitFiles) throw new Error('This git store cannot commit.')
      return store.commitFiles(o)
    })
  }

  resetBranch(repo: string, branch: string, sha: string, expected: string) {
    return guarded(`Moving ${branch} back`, async () => {
      const store = await this.repo(repo)
      if (!store.resetBranch)
        throw new Error('This git store cannot move branches.')
      await store.resetBranch({ branch, sha, expected })
    })
  }

  deleteBranch(repo: string, branch: string) {
    return guarded(`Deleting ${branch}`, async () => {
      const store = await this.repo(repo)
      if (!store.deleteBranch)
        throw new Error('This git store cannot delete branches.')
      await store.deleteBranch({ branch })
    })
  }

  merge(repo: string, o: MergeOptions) {
    return guarded(`Landing ${o.source}`, async () => {
      const store = await this.repo(repo)
      if (!store.merge) throw new Error('This git store cannot merge.')
      return store.merge(o)
    })
  }

  refs(repo: string): Promise<Refs> {
    return guarded(`The repository ${repo}`, async () => {
      const store = await this.repo(repo)
      if (!store.listRefs) {
        const sha = (await store.listCommits({ limit: 1 })).commits[0]?.sha
        return { branches: sha ? [{ name: 'main', sha }] : [], tags: [] }
      }
      return store.listRefs()
    })
  }

  head(repo: string, branch: string) {
    return guarded(`Branch ${branch}`, async () => {
      const page = await (
        await this.repo(repo)
      ).listCommits({ branch, limit: 1 })
      return page.commits[0]?.sha ?? null
    })
  }

  commit(repo: string, sha: string) {
    return guarded(`Commit ${sha}`, async () =>
      commitOf((await (await this.repo(repo)).getCommit({ sha })).commit),
    )
  }

  diff(repo: string, sha: string, base?: string) {
    return guarded(`Commit ${sha}`, async () => {
      const d = await (
        await this.repo(repo)
      ).getCommitDiff({
        sha,
        ...(base ? { base } : {}),
      })
      return {
        sha: d.sha,
        base: d.baseSha ?? null,
        files: d.files.map((f) => ({
          path: f.path,
          state: f.state,
          additions: f.additions,
          deletions: f.deletions,
          patch: f.raw,
        })),
      }
    })
  }
  blame(repo: string, path: string, ref?: string) {
    return guarded(`${path} at ${ref ?? 'main'}`, async () => {
      const b = await (await this.repo(repo)).blame({ path, ref })
      return {
        ref: b.sha,
        lines: b.lines.map((l) => ({
          line: l.line,
          sha: l.sha,
          author: { name: l.authorName, email: l.authorEmail },
          date: l.date.toISOString(),
          summary: l.summary,
          originalPath: l.originalPath,
          originalLine: l.originalLine,
        })),
      }
    })
  }

  compare(repo: string, base: string, head: string, path?: string) {
    return guarded(`${base}...${head}`, async () => {
      const c = await (
        await this.repo(repo)
      ).compare({ base, head, ...(path ? { paths: [path] } : {}) })
      return {
        sha: c.sha,
        base: c.baseSha ?? null,
        mergeBase: c.mergeBaseSha ?? null,
        files: c.files.map((f) => ({
          path: f.path,
          state: f.state,
          additions: f.additions,
          deletions: f.deletions,
          patch: f.raw,
        })),
      }
    })
  }
}

/**
 * A push moves a branch, so what the read cache believes about where the
 * branches point is stale. Every server process hears the push on its own copy
 * of the event feed and forgets it. Content read by commit id stays: it never
 * changes.
 */
export function invalidateOnPush(
  events: Pick<EventLog, 'subscribe'>,
  git: Pick<GitData, 'storeOf'>,
  invalidate: (storeId: string) => void,
) {
  return events.subscribe((e) => {
    if (e.type !== 'repository.pushed' || !e.repo) return
    const id = git.storeOf?.(e.repo)
    if (id) invalidate(id)
  })
}
