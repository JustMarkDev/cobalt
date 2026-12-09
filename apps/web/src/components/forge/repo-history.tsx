import * as React from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { cn } from 'cn'
import { PatchDiff } from '@pierre/diffs/react'
import {
  CheckCircleIcon,
  CopyIcon,
  CpuIcon,
  GitBranchIcon,
  MagnifyingGlassIcon,
  XCircleIcon,
} from '@phosphor-icons/react'
import { Avatar } from './bits'
import type { Repo } from '~/lib/model/data'
import type { Committer } from '~/lib/repo'
import { codeTheme, useCodeOverflow } from '~/lib/highlight'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { Select, SelectItem } from '~/components/ui/select'
import { committerOf, dayOf, timeAgo } from '~/lib/repo'
import { op, opQuery, useOp, useOpMaybe } from '~/lib/forge'
import { useIsDark } from '~/lib/theme'

export function Who({
  who,
  className = 'size-7 text-xs',
}: {
  who: Committer
  className?: string
}) {
  return who.kind === 'human' ? (
    <Avatar handle={who.name} className={className} />
  ) : (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full bg-muted',
        className,
      )}
    >
      <CpuIcon className="size-4" />
    </span>
  )
}

function kindBadge(k: Committer['kind']) {
  return k === 'human' ? null : <Badge>{k === 'agent' ? 'agent' : 'bot'}</Badge>
}

const commitLink = (repo: Repo, sha: string) =>
  ({
    to: '/$handle/$repo/commit/$sha',
    params: { handle: repo.owner, repo: repo.name, sha },
  }) as const

const PAGE = 50

function Checks({ checks }: { checks: 'pass' | 'fail' | null }) {
  if (checks === 'pass')
    return (
      <CheckCircleIcon
        className="size-4 shrink-0 text-success"
        aria-label="Checks passed"
      />
    )
  if (checks === 'fail')
    return (
      <XCircleIcon
        className="size-4 shrink-0 text-danger"
        aria-label="Checks failed"
      />
    )
  return null
}

export function HistoryView({
  repo,
  gitRef,
  path,
}: {
  repo: Repo
  gitRef?: string
  path?: string
}) {
  const at = { owner: repo.owner, repo: repo.name }
  const scope = {
    ...at,
    ...(gitRef ? { ref: gitRef } : {}),
    ...(path ? { path } : {}),
  }
  const [author, setAuthor] = React.useState('')
  const [q, setQ] = React.useState('')
  const first = useOp('git.commits', { ...scope, limit: PAGE })
  const pages = useInfiniteQuery({
    queryKey: ['cb', 'git.commits', scope, 'pages'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      pageParam === undefined
        ? Promise.resolve(first)
        : op('git.commits', { ...scope, limit: PAGE, cursor: pageParam }),
    getNextPageParam: (p) => p.next_cursor ?? undefined,
    initialData: { pages: [first], pageParams: [undefined] },
  })
  const people = useQuery(opQuery('repos.contributors', at)).data?.data ?? []
  const all = pages.data.pages.flatMap((p) => p.data)
  // The contributors' total counts the default branch, whole: only right
  // without a path or another ref. Otherwise count what is listed.
  const whole = !path && !gitRef
  const total = whole ? people.reduce((n, c) => n + c.commits, 0) : all.length
  const more = !whole && pages.hasNextPage
  const filtered = all.filter(
    (c) =>
      (!author || c.author.email.toLowerCase() === author) &&
      (!q || c.message.toLowerCase().includes(q.toLowerCase())),
  )
  const days = [...new Set(filtered.map((c) => dayOf(c.date)))]

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
          <GitBranchIcon className="size-4 shrink-0" />
          <span className="truncate">{gitRef ?? repo.defaultBranch}</span>
          {path && (
            <>
              <span aria-hidden>·</span>
              <span className="truncate font-mono text-xs text-foreground">
                {path}
              </span>
              <Link
                to="/$handle/$repo/$tab"
                params={{ handle: repo.owner, repo: repo.name, tab: 'code' }}
                search={{ view: 'history', ref: gitRef }}
                className="text-xs underline underline-offset-4 hover:text-foreground"
              >
                All files
              </Link>
            </>
          )}
        </span>
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter commits"
            aria-label="Filter commits"
            className="pl-8"
          />
        </div>
        <Select
          value={author}
          onValueChange={(v) => setAuthor(v)}
          aria-label="Author"
          className="w-52"
        >
          <SelectItem value="">Everyone</SelectItem>
          {people.map((c) => (
            <SelectItem key={c.email} value={c.email.toLowerCase()}>
              {c.name}
            </SelectItem>
          ))}
        </Select>
        {total > 0 && (
          <span className="ml-auto text-sm text-muted-foreground">
            {total.toLocaleString('en')}
            {total >= 1000 || more ? '+' : ''} commit
            {total === 1 && !more ? '' : 's'}
          </span>
        )}
      </div>

      {days.map((day) => (
        <section key={day} className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">{day}</h2>
          <ul className="surface divide-y overflow-hidden rounded-2xl border bg-card">
            {filtered
              .filter((c) => dayOf(c.date) === day)
              .map((c) => {
                const who = committerOf(c)
                return (
                  <li
                    key={c.sha}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-muted/40"
                  >
                    <Who who={who} />
                    <div className="min-w-0 flex-1">
                      <Link
                        {...commitLink(repo, c.sha)}
                        className="block truncate text-sm font-medium hover:underline"
                      >
                        {c.message.split('\n')[0]}
                      </Link>
                      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        <span className="text-foreground">{who.name}</span>
                        {kindBadge(who.kind)}
                        <span>committed {timeAgo(c.date)}</span>
                        {c.change !== null && (
                          <Link
                            to="/$handle/$repo/$tab"
                            params={{
                              handle: repo.owner,
                              repo: repo.name,
                              tab: 'changes',
                            }}
                            search={{ n: c.change }}
                            className="font-mono hover:text-foreground"
                          >
                            via #{c.change}
                          </Link>
                        )}
                      </p>
                    </div>
                    <Checks checks={c.checks} />
                    <Link
                      {...commitLink(repo, c.sha)}
                      className="shrink-0 rounded-sm bg-muted px-2 py-1 font-mono text-xs hover:bg-accent"
                    >
                      {c.sha.slice(0, 7)}
                    </Link>
                  </li>
                )
              })}
          </ul>
        </section>
      ))}

      {filtered.length === 0 && (
        <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {all.length === 0
            ? path
              ? 'No commit changed this path.'
              : 'Nothing has been pushed yet.'
            : 'No commits match.'}
        </p>
      )}
      {pages.hasNextPage && (
        <div className="flex justify-center">
          <Button
            onClick={() => void pages.fetchNextPage()}
            disabled={pages.isFetchingNextPage}
          >
            {pages.isFetchingNextPage ? 'Loading…' : 'Show older commits'}
          </Button>
        </div>
      )}
    </div>
  )
}

export function CommitView({ repo, sha }: { repo: Repo; sha: string }) {
  const at = { owner: repo.owner, repo: repo.name, sha }
  const c = useOpMaybe('git.commit', at)
  const diff = useOpMaybe('git.diff', at, !!c)
  const [copied, setCopied] = React.useState(false)
  if (c === undefined)
    return (
      <p className="p-10 text-center text-sm text-muted-foreground">Loading…</p>
    )
  if (c === null)
    return (
      <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        No commit {sha} here.
      </p>
    )
  const who = committerOf(c)
  const [title, ...rest] = c.message.split('\n')
  const more = rest.join('\n').trim()
  const parent = c.parents[0]
  return (
    <div className="space-y-6">
      <Link
        to="/$handle/$repo/$tab"
        params={{ handle: repo.owner, repo: repo.name, tab: 'code' }}
        search={{ view: 'history' }}
        className="text-sm text-muted-foreground hover:text-foreground"
      >
        All commits
      </Link>
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {more && (
          <p className="text-sm whitespace-pre-wrap text-muted-foreground">
            {more}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-2">
            <Who who={who} />
            <span className="text-foreground">{who.name}</span>
            {kindBadge(who.kind)}
          </span>
          <span>committed {timeAgo(c.date)}</span>
          {c.checks && (
            <span className="inline-flex items-center gap-1">
              <Checks checks={c.checks} />
              checks {c.checks === 'pass' ? 'passed' : 'failed'}
            </span>
          )}
          {c.change !== null && (
            <Link
              to="/$handle/$repo/$tab"
              params={{ handle: repo.owner, repo: repo.name, tab: 'changes' }}
              search={{ n: c.change }}
              className="font-mono hover:text-foreground"
            >
              landed via #{c.change}
            </Link>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-mono text-muted-foreground">
            commit <span className="text-foreground">{c.sha}</span>
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void navigator.clipboard.writeText(c.sha)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          >
            <CopyIcon /> {copied ? 'Copied' : 'Copy'}
          </Button>
          {parent && (
            <span className="font-mono text-muted-foreground">
              parent{' '}
              <Link
                {...commitLink(repo, parent)}
                className="text-foreground hover:underline"
              >
                {parent.slice(0, 7)}
              </Link>
            </span>
          )}
        </div>
        {diff && (
          <p className="text-sm text-muted-foreground">
            {diff.stats.files} file{diff.stats.files === 1 ? '' : 's'} changed,{' '}
            <span className="text-success">+{diff.stats.additions}</span>{' '}
            <span className="text-danger">-{diff.stats.deletions}</span>
          </p>
        )}
      </div>
      {diff === undefined && (
        <p className="text-sm text-muted-foreground">Loading the diff…</p>
      )}
      {diff && <DiffFiles files={diff.files} />}
    </div>
  )
}

type DiffFile = {
  path: string
  state: string
  patch: string
  truncated: boolean
}

function DiffFiles({ files }: { files: Array<DiffFile> }) {
  const dark = useIsDark()
  const overflow = useCodeOverflow()
  return (
    <>
      {files.map((f) => (
        <div
          key={f.path}
          className="pierre surface overflow-hidden rounded-2xl border bg-card"
        >
          {f.patch ? (
            <PatchDiff
              patch={patchOf(f)}
              options={{
                theme: codeTheme(dark),
                overflow,
                diffStyle: 'unified',
              }}
            />
          ) : (
            <p className="px-4 py-3 font-mono text-sm">
              {f.path}{' '}
              <span className="text-muted-foreground">
                ({f.state}, no text changes)
              </span>
            </p>
          )}
          {f.truncated && (
            <p className="border-t px-4 py-2 text-xs text-muted-foreground">
              This diff is cut at 64 KB.
            </p>
          )}
        </div>
      ))}
    </>
  )
}

/** What `head` changed since it split from `base`, from the Refs sheet. */
export function CompareView({
  repo,
  base,
  head,
}: {
  repo: Repo
  base: string
  head: string
}) {
  const at = { owner: repo.owner, repo: repo.name }
  const branches = useOp('git.refs', { ...at, kind: 'branch', limit: 200 }).data
  const c = useOpMaybe('git.compare', { ...at, base, head })
  const pick = (which: 'base' | 'ref', value: string) => ({
    to: '/$handle/$repo/$tab' as const,
    params: { handle: repo.owner, repo: repo.name, tab: 'code' },
    search: {
      view: 'compare' as const,
      ref: which === 'ref' ? value : head,
      base: which === 'base' ? value : base,
    },
  })
  const navigate = useNavigate()
  return (
    <div className="space-y-6">
      <Link
        to="/$handle/$repo/$tab"
        params={{ handle: repo.owner, repo: repo.name, tab: 'code' }}
        search={{ ref: head === repo.defaultBranch ? undefined : head }}
        className="text-sm text-muted-foreground hover:text-foreground"
      >
        Back to the code
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-2xl font-semibold tracking-tight">Compare</h1>
        <Select
          aria-label="Base"
          value={base}
          onValueChange={(v) => void navigate(pick('base', v))}
          className="w-48"
        >
          {branches.map((b) => (
            <SelectItem key={b.name} value={b.name}>
              {b.name}
            </SelectItem>
          ))}
        </Select>
        <span className="text-muted-foreground" aria-hidden>
          ←
        </span>
        <Select
          aria-label="Compare"
          value={head}
          onValueChange={(v) => void navigate(pick('ref', v))}
          className="w-48"
        >
          {branches.map((b) => (
            <SelectItem key={b.name} value={b.name}>
              {b.name}
            </SelectItem>
          ))}
        </Select>
      </div>
      {c === undefined && (
        <p className="text-sm text-muted-foreground">Comparing…</p>
      )}
      {c === null && (
        <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          These two cannot be compared: one of them was not found.
        </p>
      )}
      {c && c.merge_base === c.head && (
        <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          {head} has nothing that {base} does not already have.
        </p>
      )}
      {c && c.merge_base !== c.head && (
        <>
          <p className="text-sm text-muted-foreground">
            {c.stats.files} file{c.stats.files === 1 ? '' : 's'} changed,{' '}
            <span className="text-success">+{c.stats.additions}</span>{' '}
            <span className="text-danger">-{c.stats.deletions}</span>, since{' '}
            <span className="font-mono text-xs">
              {c.merge_base?.slice(0, 7)}
            </span>
          </p>
          <DiffFiles files={c.files} />
        </>
      )}
    </div>
  )
}

function patchOf(f: { path: string; state: string; patch: string }) {
  if (f.patch.startsWith('diff --git') || f.patch.startsWith('---'))
    return f.patch
  const from = f.state === 'added' ? '/dev/null' : `a/${f.path}`
  const to = f.state === 'deleted' ? '/dev/null' : `b/${f.path}`
  return `diff --git a/${f.path} b/${f.path}\n--- ${from}\n+++ ${to}\n${f.patch}`
}
