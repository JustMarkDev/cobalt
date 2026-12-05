import * as React from 'react'
import {
  CatchBoundary,
  Link,
  useNavigate,
  useSearch,
} from '@tanstack/react-router'
import { ShieldCheckIcon } from '@phosphor-icons/react'
import type { SecretAlert } from '@cobaltforge/sdk'
import { Chip, EmptyState } from './bits'
import { useCanWrite } from './file-editor'
import type { Repo } from '~/lib/model/data'
import { Button, buttonVariants } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { StateTabs } from '~/components/ui/tabs'
import { Select, SelectItem } from '~/components/ui/select'
import { useOp, useWrite } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

/**
 * Can I trust this repository? One sheet over whatever tab is open, opened
 * by `?trust=1`: secrets found and stopped.
 */
export function TrustSheet({ repo }: { repo: Repo }) {
  const search: { trust?: true } = useSearch({ strict: false })
  const navigate = useNavigate()
  const open = search.trust === true
  return (
    <>
      <Link
        to="."
        search={(s: Record<string, unknown>) => ({
          ...s,
          trust: true as const,
        })}
        className={buttonVariants({ variant: 'outline' })}
        aria-haspopup="dialog"
      >
        <ShieldCheckIcon /> Trust
      </Link>
      <Modal
        open={open}
        onClose={() =>
          void navigate({
            to: '.',
            search: (s: Record<string, unknown>) => ({
              ...s,
              trust: undefined,
            }),
            replace: true,
          })
        }
        title="Trust"
        description={`What stands behind the code of ${repo.owner}/${repo.name}.`}
        wide
      >
        {open && (
          <CatchBoundary
            getResetKey={() => `${repo.owner}/${repo.name}`}
            errorComponent={({ error }) => (
              <p role="alert" className="text-sm text-danger">
                Trust did not load.{' '}
                {error instanceof Error ? error.message : ''}
              </p>
            )}
          >
            <React.Suspense
              fallback={
                <p className="text-sm text-muted-foreground">Loading…</p>
              }
            >
              <TrustBody repo={repo} />
            </React.Suspense>
          </CatchBoundary>
        )}
      </Modal>
    </>
  )
}

function TrustBody({ repo }: { repo: Repo }) {
  const canWrite = useCanWrite(repo)
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-medium">Secrets</h3>
      {canWrite ? (
        <SecretAlerts repo={repo} />
      ) : (
        <p className="text-sm text-muted-foreground">
          Secret alerts are shown to people who can write to this repository.
        </p>
      )}
    </section>
  )
}

type State = 'open' | 'blocked' | 'resolved'

function SecretAlerts({ repo }: { repo: Repo }) {
  const [state, setState] = React.useState<State>('open')
  const at = { owner: repo.owner, repo: repo.name }
  const alerts = useOp('secret_alerts.list', { ...at, state }).data
  return (
    <div className="space-y-3">
      <StateTabs
        label="Secret alerts"
        value={state}
        onChange={setState}
        options={[
          { id: 'open', label: 'Open' },
          { id: 'blocked', label: 'Stopped at push' },
          { id: 'resolved', label: 'Resolved' },
        ]}
      />
      {alerts.length === 0 ? (
        <EmptyState
          title={
            state === 'open'
              ? 'No secrets in the code'
              : state === 'blocked'
                ? 'No push was stopped'
                : 'Nothing resolved yet'
          }
        >
          Pushes and edits are scanned for keys and tokens. The value of a
          secret is never kept or shown.
        </EmptyState>
      ) : (
        <ul className="divide-y rounded-xl border">
          {alerts.map((a) => (
            <AlertRow key={a.id} repo={repo} alert={a} />
          ))}
        </ul>
      )}
    </div>
  )
}

const RESOLUTIONS = {
  removed: 'Removed from the code',
  revoked: 'Revoked, still in the code',
  false_positive: 'Not a real secret',
  used_in_tests: 'Used only in tests',
} as const

function AlertRow({ repo, alert: a }: { repo: Repo; alert: SecretAlert }) {
  const write = useWrite()
  const at = { owner: repo.owner, repo: repo.name }
  const [acting, setActing] = React.useState(false)
  const [resolution, setResolution] =
    React.useState<keyof typeof RESOLUTIONS>('removed')
  const [reason, setReason] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const done = (r: { error: { message: string } | null }) => {
    setBusy(false)
    if (r.error) return setError(r.error.message)
    setActing(false)
  }
  return (
    <li className="space-y-2 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{a.rule_name}</span>
        <Link
          to="/$handle/$repo/$tab"
          params={{ handle: repo.owner, repo: repo.name, tab: 'code' }}
          search={{ path: a.path, ref: a.sha }}
          className="font-mono text-xs hover:underline"
        >
          {a.path}:{a.line}
        </Link>
        <code className="font-mono text-xs text-muted-foreground">
          {a.hint}
        </code>
        <span className="ml-auto">
          {a.state === 'resolved' ? (
            <Chip tone="muted">{RESOLUTIONS[a.resolution ?? 'removed']}</Chip>
          ) : a.state === 'blocked' ? (
            <Chip tone="info">stopped</Chip>
          ) : (
            <Chip tone="danger">open</Chip>
          )}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        {a.state === 'blocked' ? 'Push by' : 'Pushed by'} {a.pushed_by} to{' '}
        {a.ref.replace(/^refs\/heads\//, '')} {timeAgo(a.created_at)}
        {a.bypass && ` · let through by ${a.bypass.by}: ${a.bypass.reason}`}
        {a.resolved_by && ` · resolved by ${a.resolved_by}`}
        {a.note && `: ${a.note}`}
      </p>
      {a.state !== 'resolved' && !acting && (
        <Button size="sm" variant="outline" onClick={() => setActing(true)}>
          {a.state === 'open' ? 'Resolve' : 'Allow this secret'}
        </Button>
      )}
      {acting && a.state === 'open' && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            setBusy(true)
            setError(null)
            void write('secret_alerts.resolve', {
              ...at,
              id: a.id,
              body: { resolution },
            }).then(done)
          }}
        >
          <Select
            aria-label="Resolution"
            value={resolution}
            onValueChange={(v) => setResolution(v as keyof typeof RESOLUTIONS)}
            className="h-8 w-auto text-xs"
          >
            {Object.entries(RESOLUTIONS).map(([k, label]) => (
              <SelectItem key={k} value={k}>
                {label}
              </SelectItem>
            ))}
          </Select>
          <Button size="sm" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Resolve'}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setActing(false)}>
            Cancel
          </Button>
        </form>
      )}
      {acting && a.state === 'blocked' && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            setBusy(true)
            setError(null)
            void write('secret_bypasses.create', {
              ...at,
              body: { fingerprint: a.fingerprint, reason: reason.trim() },
            }).then(done)
          }}
        >
          <input
            aria-label="Why it may go in"
            placeholder="Why it may go in (recorded)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="h-8 min-w-0 flex-1 rounded-lg border bg-background px-2 text-xs focus-ring"
          />
          <Button
            size="sm"
            type="submit"
            disabled={busy || reason.trim().length < 10}
          >
            {busy ? 'Saving…' : 'Allow for an hour'}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setActing(false)}>
            Cancel
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </li>
  )
}
