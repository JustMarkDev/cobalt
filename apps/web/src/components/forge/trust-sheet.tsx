import * as React from 'react'
import {
  CatchBoundary,
  Link,
  useNavigate,
  useSearch,
} from '@tanstack/react-router'
import { CheckCircleIcon, ShieldCheckIcon } from '@phosphor-icons/react'
import type { DependencyReport, SecretAlert } from '@cobaltforge/sdk'
import { trustOfPolicy } from '@cobaltforge/api/quality'
import type { TrustRequire } from '@cobaltforge/api/quality'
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
 * by `?trust=1`: what every change must show, secrets found and stopped,
 * dependencies with advisories, and who wrote what.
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
        className={buttonVariants({ variant: 'outline', size: 'icon' })}
        aria-haspopup="dialog"
        aria-label="Trust"
        title="Trust"
      >
        <ShieldCheckIcon />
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
    <div className="space-y-8">
      <section className="space-y-3">
        <h3 className="text-sm font-medium">What every change must show</h3>
        <Required repo={repo} />
      </section>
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
      <section className="space-y-3">
        <h3 className="text-sm font-medium">Dependencies</h3>
        <Dependencies repo={repo} canWrite={canWrite} />
      </section>
      <section className="space-y-3">
        <h3 className="text-sm font-medium">Provenance</h3>
        <Provenance repo={repo} />
      </section>
    </div>
  )
}

const REQUIRED: Array<[keyof TrustRequire, (v: unknown) => string]> = [
  ['tests', () => 'Tests pass'],
  ['lint', () => 'Lint passes'],
  ['typecheck', () => 'Types check'],
  ['coverage', (v) => `Coverage at least ${String(v)}%`],
  [
    'proof',
    (v) =>
      Array.isArray(v) ? `A proof holds (${v.join(', ')})` : 'A proof holds',
  ],
  [
    'vulnerabilities',
    (v) =>
      v === 'any'
        ? 'No dependency with a known advisory'
        : 'No dependency with a high or critical advisory',
  ],
  ['signed', () => 'Every commit is signed'],
]

/** `trust.require` from the policy file, as the server reads it. */
function Required({ repo }: { repo: Repo }) {
  const set = useOp('policy.rules', { owner: repo.owner, repo: repo.name })
  const trust = trustOfPolicy(set.yaml)
  const asked = REQUIRED.filter(
    ([k]) => trust?.[k] !== undefined && trust[k] !== false,
  )
  return (
    <div className="space-y-2 text-sm">
      <ul className="space-y-1">
        <li className="flex items-center gap-2">
          <CheckCircleIcon className="size-4 text-success" />
          No secrets in the diff, and no open high finding
        </li>
        {asked.map(([k, say]) => (
          <li key={k} className="flex items-center gap-2">
            <CheckCircleIcon className="size-4 text-success" />
            {say(trust![k])}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {asked.length
          ? 'From trust.require in the policy file.'
          : 'The policy file asks for nothing more: add trust.require to ask for tests, lint, types, coverage, proofs, safe dependencies or signed commits.'}{' '}
        <Link
          to="/$handle/$repo/$tab"
          params={{ handle: repo.owner, repo: repo.name, tab: 'settings' }}
          search={{ section: 'rules' }}
          className="underline"
        >
          Rules
        </Link>
      </p>
    </div>
  )
}

const SEV_TONE = {
  critical: 'danger',
  high: 'danger',
  medium: 'warning',
  low: 'muted',
  unknown: 'muted',
} as const

function Dependencies({ repo, canWrite }: { repo: Repo; canWrite: boolean }) {
  const r = useOp('dependencies.list', { owner: repo.owner, repo: repo.name })
  if (!r.sha)
    return <p className="text-sm text-muted-foreground">No commits yet.</p>
  if (!r.lockfiles.length)
    return (
      <p className="text-sm text-muted-foreground">
        No lockfile on {r.branch} at {r.sha.slice(0, 7)}, so no dependency
        versions are known. package-lock.json, bun.lock, pnpm-lock.yaml,
        yarn.lock, Cargo.lock, go.mod, poetry.lock, pinned requirements.txt and
        Gemfile.lock are read.
      </p>
    )
  if (!r.lookups)
    return (
      <p className="text-sm text-muted-foreground">
        {r.dependencies} dependencies in {r.lockfiles.join(', ')}. Advisory
        lookups are off for this repository, so nothing is sent to osv.dev and
        nothing is known about them.{' '}
        <Link
          to="/$handle/$repo/$tab"
          params={{ handle: repo.owner, repo: repo.name, tab: 'settings' }}
          search={{ section: 'workflow' }}
          className="underline underline-offset-4"
        >
          Repository settings
        </Link>
      </p>
    )
  if (r.osv === 'unavailable')
    return (
      <p className="text-sm text-muted-foreground">
        {r.dependencies} dependencies in {r.lockfiles.length} lockfiles, but
        advisories could not be read from OSV, so nothing is known about them.
      </p>
    )
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        {r.dependencies} dependencies in{' '}
        {r.lockfiles.length ? r.lockfiles.join(', ') : 'no lockfile'}, read at{' '}
        {r.sha.slice(0, 7)} on {r.branch}. Advisories from OSV, which is sent
        only the names and versions of public packages.
        {r.not_looked_up > 0 &&
          ` ${r.not_looked_up} from another registry, git or a path ${r.not_looked_up === 1 ? 'is' : 'are'} never sent, so not looked up.`}
      </p>
      {r.vulnerable.length === 0 ? (
        <EmptyState title="No known advisories">
          None of the exact versions in the lockfiles has one in OSV.
        </EmptyState>
      ) : (
        <ul className="divide-y rounded-xl border">
          {r.vulnerable.map((v) => (
            <DependencyRow
              key={`${v.ecosystem}:${v.name}@${v.version}`}
              repo={repo}
              v={v}
              canWrite={canWrite}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function DependencyRow({
  repo,
  v,
  canWrite,
}: {
  repo: Repo
  v: DependencyReport['vulnerable'][number]
  canWrite: boolean
}) {
  const write = useWrite()
  const [busy, setBusy] = React.useState(false)
  const [said, setSaid] = React.useState<string | null>(null)
  const fixed = v.advisories
    .map((a) => a.fixed)
    .filter(Boolean)
    .at(-1)
  return (
    <li className="space-y-1.5 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{v.name}</span>
        <code className="font-mono text-xs">{v.version}</code>
        <span className="text-xs text-muted-foreground">
          {v.ecosystem} · {v.file}
          {v.transitive ? ' · from a dependency' : ''}
        </span>
        <span className="ml-auto">
          <Chip tone={SEV_TONE[v.severity]}>{v.severity}</Chip>
        </span>
      </div>
      <ul className="space-y-0.5 text-xs">
        {v.advisories.map((a) => (
          <li key={a.id}>
            <a
              href={a.url}
              target="_blank"
              rel="noreferrer"
              className="font-mono underline"
            >
              {a.id}
            </a>{' '}
            {a.summary}
            {a.fixed ? ` · fixed in ${a.fixed}` : ' · no fix yet'}
          </li>
        ))}
      </ul>
      {canWrite && fixed && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void write('dependencies.update', {
                owner: repo.owner,
                repo: repo.name,
                body: { ecosystem: v.ecosystem as 'npm', name: v.name },
              }).then((r) => {
                setBusy(false)
                if (r.error) return setSaid(r.error.message)
                setSaid(
                  r.data.agent
                    ? 'Your agent will update it and open a draft change.'
                    : 'Queued for your agent. Register a runner with the t3 label to take it.',
                )
              })
            }}
          >
            {busy ? 'Asking…' : `Update to ${fixed}`}
          </Button>
          {said && (
            <span className="text-xs text-muted-foreground">{said}</span>
          )}
        </div>
      )}
    </li>
  )
}

/** Who wrote what lands here: patch sets by the model their tool declared. */
function Provenance({ repo }: { repo: Repo }) {
  const i = useOp('repos.insights', { owner: repo.owner, repo: repo.name })
  const total = i.commits.by_model.reduce((n, m) => n + m.count, 0)
  if (!total)
    return <p className="text-sm text-muted-foreground">No patch sets yet.</p>
  return (
    <div className="space-y-2 text-sm">
      <ul className="space-y-1">
        {i.commits.by_model.map((m) => (
          <li key={m.model ?? 'none'} className="flex items-center gap-3">
            <span className="w-48 truncate">
              {m.model ?? 'No agent declared'}
            </span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
              <span
                className="block h-full rounded-full bg-brand"
                style={{ width: `${Math.round((m.count / total) * 100)}%` }}
              />
            </span>
            <span className="w-16 text-right font-mono text-xs text-muted-foreground">
              {m.count}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        Patch sets, by the model their tool declared. Click a line number in the
        code to follow a line to the change and the run that wrote it.
      </p>
    </div>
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
