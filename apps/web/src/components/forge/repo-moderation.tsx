import * as React from 'react'
import { Link } from '@tanstack/react-router'
import type { Repo } from '~/lib/model/data'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Field } from '~/components/ui/input'
import { Select, SelectItem } from '~/components/ui/select'
import { StateTabs } from '~/components/ui/tabs'
import { useOp, useOpMaybe, useWrite } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

const LEVELS = [
  ['existing_users', 'Accounts older than a day'],
  ['contributors', 'People who have landed a change here'],
  ['collaborators', 'People with write access'],
] as const
type Level = (typeof LEVELS)[number][0]

const DURATIONS = [
  ['one_day', '1 day'],
  ['three_days', '3 days'],
  ['one_week', '1 week'],
  ['one_month', '1 month'],
  ['six_months', '6 months'],
] as const
type Duration = (typeof DURATIONS)[number][0]

const levelLabel = (l: string) => LEVELS.find(([k]) => k === l)?.[1] ?? l

/** A temporary limit on who can open, comment, review or react. */
export function InteractionLimit({ repo }: { repo: Repo }) {
  const at = { owner: repo.owner, repo: repo.name }
  const write = useWrite()
  const [level, setLevel] = React.useState<Level>('existing_users')
  const [duration, setDuration] = React.useState<Duration>('one_day')
  const [error, setError] = React.useState('')
  const now = repo.interactionLimit
  const done = (r: { error: { message: string } | null }) =>
    setError(r.error?.message ?? '')
  return (
    <div className="max-w-2xl space-y-4">
      {now ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/5 px-4 py-3 text-sm">
          <span className="min-w-0 flex-1">
            Only{' '}
            <b className="font-medium">{levelLabel(now.level).toLowerCase()}</b>{' '}
            can interact until{' '}
            {new Date(now.expiresAt).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
            . Set by {now.by}.
          </span>
          <Button
            size="sm"
            onClick={() =>
              void write('repos.interaction_limit.remove', at).then(done)
            }
          >
            Lift it
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No limit. Anyone who can read this repository can comment and react.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-end">
        <Field
          label="Who can interact"
          className="flex flex-col gap-2 space-y-0"
        >
          <Select
            value={level}
            onValueChange={(v) =>
              setLevel(LEVELS.find(([k]) => k === v)?.[0] ?? 'existing_users')
            }
          >
            {LEVELS.map(([k, label]) => (
              <SelectItem key={k} value={k}>
                {label}
              </SelectItem>
            ))}
          </Select>
        </Field>
        <Field label="For" className="flex flex-col gap-2 space-y-0">
          <Select
            value={duration}
            onValueChange={(v) =>
              setDuration(DURATIONS.find(([k]) => k === v)?.[0] ?? 'one_day')
            }
          >
            {DURATIONS.map(([k, label]) => (
              <SelectItem key={k} value={k}>
                {label}
              </SelectItem>
            ))}
          </Select>
        </Field>
        <Button
          variant="brand"
          onClick={() =>
            void write('repos.interaction_limit.set', {
              ...at,
              body: { level, duration },
            }).then(done)
          }
        >
          {now ? 'Replace limit' : 'Limit'}
        </Button>
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  )
}

/** Where a report's subject lives on the site. */
function subjectLink(repo: Repo, subject: string) {
  const m = /^(issue|change):(\d+)/.exec(subject)
  if (!m) return null
  const [, kind, n] = m
  return {
    to: '/$handle/$repo/$tab' as const,
    params: {
      handle: repo.owner,
      repo: repo.name,
      tab: kind === 'issue' ? 'issues' : 'changes',
    },
    search: { n: Number(n) },
  }
}

/** Reports people filed, for the owners and admins to act on. */
export function Reports({ repo }: { repo: Repo }) {
  const at = { owner: repo.owner, repo: repo.name }
  const [state, setState] = React.useState<'open' | 'all'>('open')
  const list = useOp('reports.list', { ...at, state }).data
  const write = useWrite()
  const [error, setError] = React.useState('')
  return (
    <div className="space-y-3">
      <StateTabs
        label="Which reports"
        value={state}
        onChange={(v) => setState(v === 'all' ? 'all' : 'open')}
        options={[
          { id: 'open', label: 'Open' },
          { id: 'all', label: 'All' },
        ]}
      />
      {list.length === 0 ? (
        <p className="rounded-xl border px-4 py-6 text-center text-sm text-muted-foreground">
          {state === 'open' ? 'Nothing to look at.' : 'No reports yet.'}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border text-sm">
          {list.map((r) => {
            const link = subjectLink(repo, r.subject)
            return (
              <li key={r.id} className="flex flex-wrap items-start gap-3 p-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {link ? (
                      <Link
                        {...link}
                        className="font-mono font-medium hover:underline"
                      >
                        {r.subject}
                      </Link>
                    ) : (
                      <span className="font-mono">{r.subject}</span>
                    )}
                    <Badge tone="outline">{r.reason}</Badge>
                    {r.state !== 'open' && (
                      <span className="text-xs text-muted-foreground">
                        {r.state} by {r.resolved_by}
                      </span>
                    )}
                  </div>
                  {r.note && <p className="text-muted-foreground">{r.note}</p>}
                  <p className="text-xs text-muted-foreground">
                    {r.by} · {timeAgo(r.created_at)}
                  </p>
                </div>
                {r.state === 'open' && (
                  <div className="flex gap-2">
                    {(['resolved', 'dismissed'] as const).map((s) => (
                      <Button
                        key={s}
                        size="sm"
                        variant={s === 'resolved' ? 'brand' : 'outline'}
                        onClick={() =>
                          void write('reports.resolve', {
                            ...at,
                            id: r.id,
                            body: { state: s },
                          }).then((x) => setError(x.error?.message ?? ''))
                        }
                      >
                        {s === 'resolved' ? 'Resolve' : 'Dismiss'}
                      </Button>
                    ))}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  )
}

/** Limits and reports, for the repository's owners and admins. */
export function ModerationPage({ repo }: { repo: Repo }) {
  const perm = useOpMaybe('repos.permission', {
    owner: repo.owner,
    repo: repo.name,
  })
  if (!perm) return null
  if (!perm.admin)
    return (
      <p className="text-sm text-muted-foreground">
        Owners and admins of {repo.owner}/{repo.name} moderate it.
      </p>
    )
  return (
    <div className="space-y-10 [&>*+*]:border-t [&>*+*]:pt-10">
      <div className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-tight">
            Interaction limit
          </h2>
          <p className="text-sm text-muted-foreground">
            For a while, let only some people open issues and changes, comment,
            review or react. People with write access are never limited.
          </p>
        </div>
        <InteractionLimit repo={repo} />
      </div>
      <div className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-tight">Reports</h2>
          <p className="text-sm text-muted-foreground">
            What people flagged here. Each report is also written to the audit
            log.
          </p>
        </div>
        <React.Suspense
          fallback={<div className="h-24 animate-pulse rounded-xl bg-muted" />}
        >
          <Reports repo={repo} />
        </React.Suspense>
      </div>
    </div>
  )
}
