import * as React from 'react'
import { cn } from 'cn'
import { createFileRoute } from '@tanstack/react-router'
import type { WorkFilters } from '~/components/forge/work'
import type { Account } from '~/lib/auth/accounts'
import type { Health } from '~/components/forge/home-rail'
import { RequireAuth } from '~/components/forge/auth'
import { RailTop, RepoBrowser } from '~/components/forge/home-rail'
import {
  EverythingSection,
  GettingStarted,
  KeyHints,
  NeedsSection,
  NotificationsSection,
  useWorkKeys,
} from '~/components/forge/work'
import { Button } from '~/components/ui/button'
import { field } from '~/components/ui/input'
import { SavedViews } from '~/components/forge/saved-views'
import { RepoInvitations } from '~/components/forge/collaborators-panel'
import { Select, SelectItem } from '~/components/ui/select'
import { useAccounts } from '~/lib/auth/accounts'
import { useOp, useOpMaybe } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

type Search = WorkFilters & { unread?: true }

const text = (v: unknown, max = 64) =>
  typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : undefined

const states = ['open', 'draft', 'landed', 'abandoned', 'closed'] as const

export const Route = createFileRoute('/work')({
  head: () => ({ meta: [{ title: 'Work · cobalt' }] }),
  validateSearch: (s: Record<string, unknown>): Search => {
    const repo = text(s.repo, 200)
    const state = text(s.state)
    return {
      repo: repo && /^[^/\s]+\/[^/\s]+$/.test(repo) ? repo : undefined,
      type: s.type === 'change' || s.type === 'issue' ? s.type : undefined,
      state: states.find((x) => x === state),
      author: text(s.author),
      label: text(s.label),
      unread: s.unread === true || s.unread === 'true' ? true : undefined,
    }
  },
  component: () => (
    <RequireAuth>
      <Work />
    </RequireAuth>
  ),
})

function Work() {
  const { active } = useAccounts()
  if (!active) return null
  return <WorkFor key={active.handle} account={active} />
}

function useHealth(account: Account) {
  const d = useOpMaybe('dashboard.get', { account: account.handle })
  const repos: Record<string, Health | undefined> = {}
  for (const r of d?.repos ?? [])
    repos[r.repo.split('/')[1] ?? ''] = {
      checks: r.checks,
      openChanges: r.open_changes,
      openIssues: r.open_issues,
      updated: timeAgo(r.updated_at),
    }
  return { owner: account.handle, repos, empty: d?.empty ?? false }
}

function WorkFor({ account }: { account: Account }) {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const health = useHealth(account)
  const root = React.useRef<HTMLDivElement>(null)
  useWorkKeys(root)
  const { unread, ...filters } = search
  const set = (patch: Partial<Search>) =>
    void navigate({ search: (s) => ({ ...s, ...patch }), replace: true })
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 md:grid-cols-[208px_minmax(0,1fr)] lg:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="flex flex-col gap-6 md:sticky md:top-20 md:max-h-[calc(100dvh-6rem)] md:self-start">
        <RailTop account={account} />
        <RepoBrowser health={health} className="hidden border-t pt-5 md:flex" />
      </aside>
      <div ref={root} className="min-w-0 space-y-10">
        <div className="space-y-4">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">Work</h1>
            <KeyHints />
          </header>
          <RepoInvitations />
          <FilterBar filters={filters} onChange={set} />
          <SavedViews
            scope="work"
            current={{
              repo: filters.repo ?? '',
              type: filters.type ?? '',
              state: filters.state ?? '',
              author: filters.author ?? '',
              label: filters.label ?? '',
            }}
            onApply={(q) =>
              set({
                repo: q.repo || undefined,
                type:
                  q.type === 'change' || q.type === 'issue'
                    ? q.type
                    : undefined,
                state: states.find((s) => s === q.state),
                author: q.author || undefined,
                label: q.label || undefined,
              })
            }
          />
        </div>
        <React.Suspense fallback={null}>
          <NeedsSection filters={{ repo: filters.repo, type: filters.type }} />
        </React.Suspense>
        <React.Suspense fallback={null}>
          <EverythingSection filters={filters} />
        </React.Suspense>
        <React.Suspense fallback={null}>
          <NotificationsSection
            filters={{ repo: filters.repo }}
            unreadOnly={unread === true}
            onUnreadOnly={(on) => set({ unread: on ? true : undefined })}
          />
        </React.Suspense>
        {health.empty && <GettingStarted account={account} />}
        <RepoBrowser health={health} className="md:hidden" />
      </div>
    </div>
  )
}

const ALL = '*'

function FilterBar({
  filters,
  onChange,
}: {
  filters: WorkFilters
  onChange: (patch: Partial<Search>) => void
}) {
  const repos = useOp('repos.list', { limit: 200 }).data
  const active = Object.values(filters).some(Boolean)
  return (
    <form
      role="search"
      aria-label="Filter your work"
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const f = new FormData(e.currentTarget)
        onChange({
          author: text(f.get('author')),
          label: text(f.get('label')),
        })
      }}
    >
      <Select
        aria-label="Repository"
        value={filters.repo ?? ALL}
        onValueChange={(v) => onChange({ repo: v === ALL ? undefined : v })}
        className="w-48"
      >
        <SelectItem value={ALL}>All repositories</SelectItem>
        {repos.map((r) => (
          <SelectItem key={r.id} value={r.full_name}>
            {r.full_name}
          </SelectItem>
        ))}
      </Select>
      <Select
        aria-label="Type"
        value={filters.type ?? ALL}
        onValueChange={(v) =>
          onChange({
            type: v === 'change' || v === 'issue' ? v : undefined,
          })
        }
        className="w-48"
      >
        <SelectItem value={ALL}>All types</SelectItem>
        <SelectItem value="change">Changes</SelectItem>
        <SelectItem value="issue">Issues</SelectItem>
      </Select>
      <Select
        aria-label="State"
        value={filters.state ?? ALL}
        onValueChange={(v) => onChange({ state: states.find((s) => s === v) })}
        className="w-36"
      >
        <SelectItem value={ALL}>Open</SelectItem>
        {states.map((s) => (
          <SelectItem key={s} value={s}>
            {s[0].toUpperCase() + s.slice(1)}
          </SelectItem>
        ))}
      </Select>
      <input
        name="author"
        aria-label="Author"
        placeholder="Author"
        defaultValue={filters.author ?? ''}
        key={`a-${filters.author ?? ''}`}
        onBlur={(e) => {
          if (e.currentTarget.value !== (filters.author ?? ''))
            e.currentTarget.form?.requestSubmit()
        }}
        className={cn(field, 'h-9 w-28 shrink-0')}
      />
      <input
        name="label"
        aria-label="Label"
        placeholder="Label"
        defaultValue={filters.label ?? ''}
        key={`l-${filters.label ?? ''}`}
        onBlur={(e) => {
          if (e.currentTarget.value !== (filters.label ?? ''))
            e.currentTarget.form?.requestSubmit()
        }}
        className={cn(field, 'h-9 w-28 shrink-0')}
      />
      <button type="submit" hidden />
      {active && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() =>
            onChange({
              repo: undefined,
              type: undefined,
              state: undefined,
              author: undefined,
              label: undefined,
            })
          }
        >
          Clear
        </Button>
      )}
    </form>
  )
}
