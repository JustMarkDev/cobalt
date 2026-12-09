import * as React from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import {
  FileCodeIcon,
  GitPullRequestIcon,
  MagnifyingGlassIcon,
  PackageIcon,
  UserIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import type { SearchResult } from '@cobaltforge/sdk'
import { Avatar, EmptyState } from '~/components/forge/bits'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { StateTabs } from '~/components/ui/tabs'
import { op } from '~/lib/forge'
import { searchTabs, withType } from '~/lib/search-query'
import type { EntityTab, SearchTab } from '~/lib/search-query'
import { timeAgo } from '~/lib/repo'

type Tab = SearchTab

type Search = { q?: string; type?: Tab }

export const Route = createFileRoute('/search')({
  head: ({ match }) => ({
    meta: [
      {
        title: match.search.q
          ? `${match.search.q} · Search · cobalt`
          : 'Search · cobalt',
      },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    q:
      typeof s.q === 'string' && s.q.trim()
        ? s.q.trim().slice(0, 256)
        : undefined,
    type: searchTabs.find((t) => t === s.type),
  }),
  component: SearchPage,
})

function SearchPage() {
  const { q = '', type = 'repos' } = Route.useSearch()
  const navigate = Route.useNavigate()
  const [text, setText] = React.useState(q)
  const [was, setWas] = React.useState(q)
  if (was !== q) {
    setWas(q)
    setText(q)
  }
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Search</h1>
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          void navigate({ search: { q: text.trim() || undefined, type } })
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              type === 'code'
                ? 'Identifiers, “any text”, /regex/ with repo:, org:, path:src, lang:rust'
                : 'Words, “a phrase”, repo:dana/gitfs, state:open, author:ines, label:bug'
            }
            aria-label="Search"
            className="h-10 pl-9"
            autoFocus={!q}
          />
        </div>
        <Button type="submit" variant="brand" className="h-10">
          Search
        </Button>
      </form>
      <StateTabs
        label="Results"
        value={type}
        onChange={(t) =>
          void navigate({ search: { q: q || undefined, type: t } })
        }
        options={[
          { id: 'repos', label: 'Repositories' },
          { id: 'code', label: 'Code' },
          { id: 'changes', label: 'Changes' },
          { id: 'issues', label: 'Issues' },
          { id: 'people', label: 'People' },
        ]}
      />
      {!q ? (
        <EmptyState
          title={
            type === 'code'
              ? 'Search code in every repository you can read'
              : 'Search repositories, changes, issues and people'
          }
        >
          Every word must match; the last one is a prefix. Narrow with{' '}
          <code className="font-mono text-xs">repo:</code>,{' '}
          <code className="font-mono text-xs">state:</code>,{' '}
          <code className="font-mono text-xs">author:</code> and{' '}
          <code className="font-mono text-xs">label:</code>.
        </EmptyState>
      ) : type === 'people' ? (
        <PeopleResults q={q} />
      ) : type === 'code' ? (
        <CodeResults q={q} />
      ) : (
        <EntityResults q={q} tab={type} />
      )}
    </div>
  )
}

const states: Record<string, 'success' | 'merged' | 'muted' | 'danger'> = {
  open: 'success',
  draft: 'muted',
  landed: 'merged',
  abandoned: 'danger',
  closed: 'muted',
}

function linkOf(r: SearchResult) {
  const [owner = '', name = ''] = r.repo.split('/')
  if (r.type === 'repo')
    return {
      to: '/$handle/$repo/$tab' as const,
      params: { handle: owner, repo: name, tab: 'code' },
    }
  return {
    to: '/$handle/$repo/$tab' as const,
    params: {
      handle: owner,
      repo: name,
      tab: r.type === 'change' ? 'changes' : 'issues',
    },
    search: { n: r.number ?? undefined },
  }
}

function ErrorState({ error }: { error: unknown }) {
  const message =
    error instanceof Error && error.message
      ? error.message
      : 'The search did not work. Try again.'
  return (
    <div
      role="alert"
      className="rounded-2xl border border-danger/30 bg-danger/5 p-6 text-sm text-danger"
    >
      {message}
    </div>
  )
}

function EntityResults({ q, tab }: { q: string; tab: EntityTab }) {
  const query = withType(q, tab)
  const pages = useInfiniteQuery({
    queryKey: ['cb', 'search.query', query, 'pages'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      op('search.query', {
        q: query,
        limit: 20,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (p) => p.next_cursor ?? undefined,
  })
  if (pages.isPending)
    return <p className="text-sm text-muted-foreground">Searching…</p>
  if (pages.isError) return <ErrorState error={pages.error} />
  const all = pages.data.pages.flatMap((p) => p.data)
  if (all.length === 0)
    return (
      <EmptyState title={`Nothing found for “${q}”`}>
        Try fewer words, or another tab. Only what you can read is searched.
      </EmptyState>
    )
  const Icon =
    tab === 'repos'
      ? PackageIcon
      : tab === 'changes'
        ? GitPullRequestIcon
        : WarningCircleIcon
  return (
    <div className="space-y-3">
      <ul className="surface divide-y overflow-hidden rounded-2xl border bg-card">
        {all.map((r) => (
          <li
            key={r.id}
            className="relative flex items-start gap-3 px-4 py-3 hover:bg-muted/40"
          >
            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <Link
                {...linkOf(r)}
                className="block text-sm font-medium break-words focus-ring-inset after:absolute after:inset-0"
              >
                {r.type === 'repo' ? (
                  r.title
                ) : (
                  <>
                    <span className="text-muted-foreground">
                      {r.repo} #{r.number}
                    </span>{' '}
                    {r.title}
                  </>
                )}
              </Link>
              {r.snippet && (
                <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">
                  {r.snippet}
                </span>
              )}
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Updated {timeAgo(r.updated_at)}
              </span>
            </span>
            {r.type !== 'repo' && (
              <Badge tone={states[r.state] ?? 'muted'} className="shrink-0">
                {r.state}
              </Badge>
            )}
          </li>
        ))}
      </ul>
      {pages.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            size="sm"
            disabled={pages.isFetchingNextPage}
            onClick={() => void pages.fetchNextPage()}
          >
            {pages.isFetchingNextPage ? 'Loading…' : 'Load more'}
          </Button>
        </div>
      )}
    </div>
  )
}

function PeopleResults({ q }: { q: string }) {
  const pages = useInfiniteQuery({
    queryKey: ['cb', 'people.list', q, 'pages'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      op('people.list', {
        q: q.slice(0, 100),
        limit: 24,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (p) => p.next_cursor ?? undefined,
  })
  if (pages.isPending)
    return <p className="text-sm text-muted-foreground">Searching…</p>
  if (pages.isError) return <ErrorState error={pages.error} />
  const all = pages.data.pages.flatMap((p) => p.data)
  if (all.length === 0)
    return (
      <EmptyState title={`No one found for “${q}”`}>
        People who keep their profile out of search are not listed.
      </EmptyState>
    )
  return (
    <div className="space-y-3">
      <ul className="grid gap-3 sm:grid-cols-2">
        {all.map((p) => (
          <li key={p.handle}>
            <Link
              to="/$handle"
              params={{ handle: p.handle }}
              className="surface flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 focus-ring hover:bg-muted/40"
            >
              <Avatar handle={p.handle} className="size-9 text-xs" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">
                  {p.name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  @{p.handle}
                </span>
              </span>
              <UserIcon className="size-4 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
      {pages.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            size="sm"
            disabled={pages.isFetchingNextPage}
            onClick={() => void pages.fetchNextPage()}
          >
            {pages.isFetchingNextPage ? 'Loading…' : 'Load more'}
          </Button>
        </div>
      )}
    </div>
  )
}

function CodeResults({ q }: { q: string }) {
  const found = useQuery({
    queryKey: ['cb', 'search.code', q],
    queryFn: () => op('search.code', { q, limit: 50 }),
    retry: false,
  })
  if (found.isPending)
    return <p className="text-sm text-muted-foreground">Searching…</p>
  if (found.isError) return <ErrorState error={found.error} />
  const all = found.data.data
  if (all.length === 0)
    return (
      <EmptyState title={`No code found for “${q}”`}>
        Words match whole identifiers or their parts; put text in quotes to find
        it inside words. Only default branches are indexed; add{' '}
        <code className="font-mono text-xs">repo:</code> and{' '}
        <code className="font-mono text-xs">branch:</code> to read another.
      </EmptyState>
    )
  const groups = new Map<string, typeof all>()
  for (const m of all) groups.set(m.repo, [...(groups.get(m.repo) ?? []), m])
  return (
    <div className="space-y-4">
      {found.data.partial && (
        <p className="text-sm text-muted-foreground">
          The search stopped before reading every file; narrow it with{' '}
          <code className="font-mono text-xs">path:</code>.
        </p>
      )}
      {[...groups].map(([repo, matches]) => {
        const [handle = '', name = ''] = repo.split('/')
        return (
          <section key={repo} className="space-y-2">
            <h2 className="flex items-center gap-2 text-sm font-medium">
              <PackageIcon className="size-4 text-muted-foreground" />
              <Link
                to="/$handle/$repo/$tab"
                params={{ handle, repo: name, tab: 'code' }}
                className="hover:underline"
              >
                {repo}
              </Link>
            </h2>
            <ul className="surface divide-y overflow-hidden rounded-2xl border bg-card">
              {matches.map((m) => (
                <li key={m.path} className="px-4 py-3">
                  <Link
                    to="/$handle/$repo/$tab"
                    params={{ handle, repo: name, tab: 'code' }}
                    search={{ path: m.path, ref: m.sha ?? m.branch }}
                    className="flex items-center gap-2 font-mono text-sm font-medium break-all hover:underline"
                  >
                    <FileCodeIcon className="size-4 shrink-0 text-muted-foreground" />
                    {m.path}
                    {m.language && (
                      <Badge tone="muted" className="ml-auto shrink-0">
                        {m.language}
                      </Badge>
                    )}
                  </Link>
                  {m.matches.length > 0 && (
                    <pre className="mt-2 overflow-x-auto rounded-lg bg-muted/50 py-1.5 font-mono text-xs leading-5">
                      {m.matches.map((l) => (
                        <div key={l.line} className="flex">
                          <span className="w-12 shrink-0 pr-3 text-right text-muted-foreground select-none">
                            {l.line}
                          </span>
                          <span className="pr-3 whitespace-pre">{l.text}</span>
                        </div>
                      ))}
                    </pre>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {found.data.has_more && (
        <p className="text-center text-sm text-muted-foreground">
          More files match. Narrow it with{' '}
          <code className="font-mono text-xs">repo:</code>,{' '}
          <code className="font-mono text-xs">path:</code> or{' '}
          <code className="font-mono text-xs">lang:</code>.
        </p>
      )}
    </div>
  )
}
