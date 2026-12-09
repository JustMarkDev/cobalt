import * as React from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  CheckIcon,
  GitPullRequestIcon,
  PlusIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { cn } from 'cn'
import { EmptyState, Kbd } from './bits'
import { Glyph, NeedRow, noteIcons, noteKinds } from './inbox'
import { CopyField } from './repo-shell'
import type { BadgeTone } from '~/components/ui/badge'
import type { InboxItem, Notification, WorkItem } from '@cobaltforge/sdk'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { useOp, useWrite } from '~/lib/forge'
import { installCommand } from '~/lib/install-script'
import { timeAgo } from '~/lib/repo'

export type WorkFilters = {
  repo?: string
  type?: 'change' | 'issue'
  state?: string
  author?: string
  label?: string
}

const asInbox = (x: WorkItem): InboxItem => ({
  object: 'inbox_item',
  id: x.id,
  kind: x.kind as InboxItem['kind'],
  severity: x.severity ?? 'mention',
  title: x.title,
  repo: x.repo,
  note: x.note ?? '',
  action: x.action ?? 'open',
  path: x.path,
  subject:
    x.number !== null &&
    (x.type === 'change' || x.type === 'issue' || x.type === 'run')
      ? { type: x.type, number: x.number }
      : null,
  created_at: x.updated_at,
})

function SectionHead({
  id,
  title,
  count,
  children,
}: {
  id: string
  title: string
  count: number
  children?: React.ReactNode
}) {
  return (
    <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-3">
      <h2 id={id} className="flex items-baseline gap-2 text-base font-semibold">
        {title}
        <span className="text-xs font-normal text-muted-foreground tabular-nums">
          {count}
        </span>
      </h2>
      {children}
    </div>
  )
}

/**
 * One page of a section, then the next on request. Each page is its own
 * query, so loading more never refetches what is already shown.
 */
function Pages({
  section,
  filters,
  render,
  empty,
}: {
  section: WorkItem['section']
  filters: WorkFilters
  render: (items: Array<WorkItem>) => React.ReactNode
  empty: React.ReactNode
}) {
  const [cursors, setCursors] = React.useState<Array<string | undefined>>([
    undefined,
  ])
  const key = JSON.stringify(filters)
  const [was, setWas] = React.useState(key)
  if (was !== key) {
    setWas(key)
    setCursors([undefined])
  }
  return (
    <>
      {cursors.map((cursor, i) => (
        <React.Suspense key={cursor ?? 'first'} fallback={<RowsSkeleton />}>
          <Page
            section={section}
            filters={filters}
            cursor={cursor}
            render={render}
            empty={i === 0 ? empty : null}
            onMore={
              i === cursors.length - 1
                ? (next) => setCursors((c) => [...c, next])
                : null
            }
          />
        </React.Suspense>
      ))}
    </>
  )
}

function Page({
  section,
  filters,
  cursor,
  render,
  empty,
  onMore,
}: {
  section: WorkItem['section']
  filters: WorkFilters
  cursor: string | undefined
  render: (items: Array<WorkItem>) => React.ReactNode
  empty: React.ReactNode
  onMore: ((next: string) => void) | null
}) {
  const page = useOp('work.list', {
    section,
    limit: 25,
    ...filters,
    ...(cursor ? { cursor } : {}),
  })
  if (page.data.length === 0) return empty
  return (
    <>
      {render(page.data)}
      {onMore && page.next_cursor && (
        <div className="mt-3 flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onMore(page.next_cursor!)}
          >
            Load more
          </Button>
        </div>
      )}
    </>
  )
}

function RowsSkeleton() {
  return (
    <div
      className="surface space-y-3 rounded-2xl border bg-card p-4"
      aria-hidden="true"
    >
      {[80, 65, 72].map((w) => (
        <div
          key={w}
          className="h-4 animate-pulse rounded bg-muted"
          style={{ width: `${w}%` }}
        />
      ))}
    </div>
  )
}

const list = 'surface divide-y overflow-hidden rounded-2xl border bg-card'

const stateTones: Record<string, BadgeTone> = {
  open: 'success',
  draft: 'muted',
  landed: 'merged',
  abandoned: 'danger',
  closed: 'muted',
}

function ItemRow({ x }: { x: WorkItem }) {
  const Icon = x.type === 'change' ? GitPullRequestIcon : WarningCircleIcon
  return (
    <li
      data-work-row
      className="relative flex items-start gap-3 px-4 py-3 focus-within:bg-muted/40 hover:bg-muted/40"
    >
      <Glyph icon={Icon} />
      <span className="min-w-0 flex-1">
        <Link
          to={x.path}
          data-work-primary
          className="block text-sm font-medium break-words focus-ring-inset after:absolute after:inset-0"
        >
          <span className="text-muted-foreground">#{x.number}</span> {x.title}
        </Link>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span>{x.repo}</span>
          {x.author && <span>by {x.author}</span>}
          <span>updated {timeAgo(x.updated_at)}</span>
          {x.labels.map((l) => (
            <span
              key={l}
              className="rounded-full border px-1.5 py-px text-[11px] text-foreground"
            >
              {l}
            </span>
          ))}
        </span>
      </span>
      <Badge tone={stateTones[x.state] ?? 'muted'} className="shrink-0">
        {x.type === 'change' ? 'Change' : 'Issue'} · {x.state}
      </Badge>
    </li>
  )
}

function NoteRow({
  x,
  selected,
  onSelect,
}: {
  x: WorkItem
  selected: boolean
  onSelect: (on: boolean) => void
}) {
  const write = useWrite()
  const navigate = useNavigate()
  const kind = x.kind as Notification['kind']
  const [error, setError] = React.useState<string | null>(null)
  const markRead = async () => {
    const r = await write('notifications.read', { notification: x.id })
    setError(r.error ? r.error.message : null)
  }
  return (
    <li
      data-work-row
      className="group/note relative flex items-start gap-3 px-4 py-3 focus-within:bg-muted/40 hover:bg-muted/40"
    >
      <input
        type="checkbox"
        checked={selected}
        disabled={!x.unread}
        onChange={(e) => onSelect(e.target.checked)}
        aria-label={`Select “${x.title}”`}
        data-work-select
        className="relative z-10 mt-2.5 size-4 shrink-0 accent-brand disabled:opacity-30"
      />
      <Glyph icon={noteIcons[kind]} unread={x.unread} />
      <button
        type="button"
        data-work-primary
        onClick={() => {
          if (x.unread) void markRead()
          void navigate({ href: x.path })
        }}
        className="min-w-0 flex-1 text-left focus-ring-inset after:absolute after:inset-0"
      >
        <span className={cn('block text-sm', x.unread && 'font-medium')}>
          {x.title}
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {x.repo ? `${x.repo}, ` : ''}
          {timeAgo(x.updated_at)}
        </span>
        {error && (
          <span role="alert" className="mt-1 block text-xs text-danger">
            {error}
          </span>
        )}
      </button>
      <span className="relative flex shrink-0 items-center gap-1 self-center">
        {x.unread && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Mark as read"
            title="Mark as read"
            className="md:opacity-0 md:group-focus-within/note:opacity-100 md:group-hover/note:opacity-100"
            onClick={() => void markRead()}
          >
            <CheckIcon />
          </Button>
        )}
        <Badge tone={noteKinds[kind].tone} className="max-sm:hidden">
          {noteKinds[kind].label}
        </Badge>
      </span>
    </li>
  )
}

export function NeedsSection({ filters }: { filters: WorkFilters }) {
  const counts = useOp('work.counts', filters)
  return (
    <section aria-labelledby="work-needs">
      <SectionHead id="work-needs" title="Needs you" count={counts.needs} />
      <Pages
        section="needs"
        filters={filters}
        render={(items) => (
          <ul className={list}>
            {items.map((x) => (
              <NeedRow key={x.id} x={asInbox(x)} />
            ))}
          </ul>
        )}
        empty={
          <EmptyState title="Nothing waits on you">
            Reviews, failing builds, blocked changes, steps waiting on you and
            mentions show up here.
          </EmptyState>
        }
      />
    </section>
  )
}

export function EverythingSection({ filters }: { filters: WorkFilters }) {
  const counts = useOp('work.counts', filters)
  return (
    <section aria-labelledby="work-everything">
      <SectionHead
        id="work-everything"
        title="Everything"
        count={counts.everything}
      />
      <Pages
        section="everything"
        filters={filters}
        render={(items) => (
          <ul className={list}>
            {items.map((x) => (
              <ItemRow key={x.id} x={x} />
            ))}
          </ul>
        )}
        empty={
          <EmptyState title="No open work">
            Changes and issues you opened, are assigned to, or that live in your
            accounts show up here.
          </EmptyState>
        }
      />
    </section>
  )
}

export function NotificationsSection({
  filters,
  unreadOnly,
  onUnreadOnly,
}: {
  filters: WorkFilters
  unreadOnly: boolean
  onUnreadOnly: (on: boolean) => void
}) {
  const counts = useOp('work.counts', { repo: filters.repo })
  const write = useWrite()
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set())
  const [error, setError] = React.useState<string | null>(null)
  const markSelected = async () => {
    const ids = [...selected]
    const done = await Promise.all(
      ids.map((id) => write('notifications.read', { notification: id })),
    )
    const failed = done.find((r) => r.error)
    setError(failed?.error ? failed.error.message : null)
    setSelected(new Set())
  }
  const markAll = async () => {
    const r = await write('notifications.read_all', {})
    setError(r.error ? r.error.message : null)
    setSelected(new Set())
  }
  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  const noteFilters: WorkFilters = {
    repo: filters.repo,
    ...(unreadOnly ? { state: 'unread' } : {}),
  }
  return (
    <section aria-labelledby="work-notes">
      <SectionHead id="work-notes" title="Notifications" count={counts.unread}>
        <div className="flex flex-wrap items-center gap-2">
          {selected.size > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void markSelected()}
            >
              Mark {selected.size} as read
            </Button>
          )}
          {counts.unread > 0 && (
            <Button size="sm" variant="ghost" onClick={() => void markAll()}>
              Mark all as read
            </Button>
          )}
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => onUnreadOnly(e.target.checked)}
              className="size-4 accent-brand"
            />
            Unread only
          </label>
        </div>
      </SectionHead>
      {error && (
        <p role="alert" className="mb-2 text-sm text-danger">
          {error}
        </p>
      )}
      <Pages
        section="notifications"
        filters={noteFilters}
        render={(items) => (
          <ul className={list}>
            {items.map((x) => (
              <NoteRow
                key={x.id}
                x={x}
                selected={selected.has(x.id)}
                onSelect={(on) => toggle(x.id, on)}
              />
            ))}
          </ul>
        )}
        empty={
          <EmptyState
            title={unreadOnly ? 'You are all caught up' : 'No notifications'}
          >
            Reviews of your changes, mentions, releases and finished imports
            show up here.
          </EmptyState>
        }
      />
    </section>
  )
}

/**
 * `j` and `k` move between rows, `x` selects a notification, Enter opens what
 * has focus. Keys are ignored while typing.
 */
export function useWorkKeys(root: React.RefObject<HTMLElement | null>) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target
      if (
        t instanceof HTMLElement &&
        (t.tagName === 'INPUT' ||
          t.tagName === 'TEXTAREA' ||
          t.tagName === 'SELECT' ||
          t.isContentEditable) &&
        !(t instanceof HTMLInputElement && t.type === 'checkbox')
      )
        return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key !== 'j' && e.key !== 'k' && e.key !== 'x') return
      const el = root.current
      if (!el) return
      const rows = [...el.querySelectorAll<HTMLElement>('[data-work-row]')]
      if (rows.length === 0) return
      const at = rows.findIndex((r) => r.contains(document.activeElement))
      if (e.key === 'x') {
        if (at < 0) return
        rows[at]?.querySelector<HTMLInputElement>('[data-work-select]')?.click()
        e.preventDefault()
        return
      }
      const next =
        at < 0
          ? 0
          : Math.min(
              rows.length - 1,
              Math.max(0, at + (e.key === 'j' ? 1 : -1)),
            )
      const row = rows[next]
      const target =
        row.querySelector<HTMLElement>('[data-work-primary]') ?? row
      target.focus()
      target.scrollIntoView({ block: 'nearest' })
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [root])
}

export function KeyHints() {
  return (
    <p className="text-xs text-muted-foreground max-md:hidden">
      <Kbd>j</Kbd> <Kbd>k</Kbd> move, <Kbd>enter</Kbd> opens, <Kbd>x</Kbd>{' '}
      selects a notification
    </p>
  )
}

export function GettingStarted({
  account,
}: {
  account: { kind: 'person' | 'organization'; handle: string; name: string }
}) {
  const org = account.kind === 'organization'
  const steps: Array<{
    title: string
    body: string
    action: React.ReactNode
  }> = [
    {
      title: org
        ? 'Create or import its first repository'
        : 'Create or import a repository',
      body: org
        ? `Repositories you create here belong to ${account.name}, not to you.`
        : 'Start something new, or bring a project and its history from GitHub, GitLab, Codeberg or Gitea.',
      action: (
        <Button
          variant="brand"
          render={<Link to="/new" />}
          nativeButton={false}
        >
          <PlusIcon /> New repository
        </Button>
      ),
    },
    org
      ? {
          title: 'Invite your team',
          body: 'People join with a role. Owners manage everything, admins manage people, members work in the repositories.',
          action: (
            <Button
              render={
                <Link
                  to="/organizations/$handle/$section"
                  params={{ handle: account.handle, section: 'members' }}
                />
              }
              nativeButton={false}
            >
              Invite people
            </Button>
          ),
        }
      : {
          title: 'Install the CLI',
          body: 'One file, nothing else to install. It never asks a question and every command speaks JSON, so scripts and agents can use it.',
          action: (
            <CopyField value={installCommand('https://cobaltforge.dev')} />
          ),
        },
    org
      ? {
          title: 'Act as it from the CLI',
          body: 'One login, any account. Switch once and every cb command works as the organization.',
          action: <CopyField value={`cb account switch ${account.handle}`} />,
        }
      : {
          title: 'Teach your agents',
          body: 'One command makes any coding agent fluent in cb, with scoped access and no secret values.',
          action: <CopyField value="cb skill install" />,
        },
  ]
  return (
    <section aria-labelledby="start">
      <h2 id="start" className="mb-3 text-base font-semibold">
        Get started
      </h2>
      <ol className={list}>
        {steps.map((step, i) => (
          <li
            key={step.title}
            className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4"
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-xs text-muted-foreground">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1 basis-64 space-y-0.5">
              <div className="text-sm font-medium">{step.title}</div>
              <p className="text-sm text-muted-foreground">{step.body}</p>
            </div>
            <div className="w-full sm:w-80">{step.action}</div>
          </li>
        ))}
      </ol>
    </section>
  )
}
