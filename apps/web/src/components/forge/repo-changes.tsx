import * as React from 'react'
import { shownHandle } from '~/lib/shown-handle'
import {
  useQueryClient,
  useSuspenseQueries,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { MultiFileDiff } from '@pierre/diffs/react'
import { FileTree, useFileTree } from '@pierre/trees/react'
import {
  ArrowLeftIcon,
  CheckCircleIcon,
  CheckIcon,
  NotePencilIcon,
  RobotIcon,
  SealCheckIcon,
  ShieldWarningIcon,
  StackIcon,
  XCircleIcon,
} from '@phosphor-icons/react'
import { cn } from 'cn'
import { Chip, EmptyState, Panel, Seg } from './bits'
import {
  EditChange,
  FirstTimeBanner,
  LifecycleButtons,
  NewChangeForm,
  ReviewForm,
  canEditChange,
} from './change-actions'
import { MirrorCard, StackCard } from './change-mirror'
import { MarkdownBody } from './markdown'
import { EditingProvider, useEditorFactory } from './diff-editing'
import { Timeline } from './change-timeline'
import { ChangeDiscussion } from './change-comments'
import { AreaTags, ImpactRow, areaLook } from './impact'
import type { AreaName } from './impact'
import { EvidenceSection, TestReport } from './evidence'
import { slugOf } from './repo-shell'
import { StateIcon, StatusCard } from './status-card'
import { TrustCard } from './trust-card'
import { MergeActions } from './merge-actions'
import { useCanWrite } from './file-editor'
import { HandOff } from './hand-off'
import { ActorMark } from './actor'
import { BrandLogo } from '~/components/brand'
import { Tip } from '~/components/ui/tooltip'
import { WatchButton } from './watch-button'
import { LockedBanner, ReactionBar } from './reactions'
import { idleLanding, landingReducer, landingView } from '~/lib/landing-state'
import { statusRows } from '~/lib/change-status'
import {
  LandingCard,
  rememberLanding,
  useLandingOperation,
} from './landing-card'
import { FileViewers, Viewers, useFileInView, usePresence } from './presence'
import { AREAS } from '@cobaltforge/api/impact'
import type { Viewer } from './presence'
import type { TimelineEvent } from './change-timeline'
import type { StatusItem } from './status-card'
import type { Repo } from '~/lib/model/data'
import type { Change, PatchSetFiles } from '@cobaltforge/sdk'
import type {
  Author,
  ChangeItem,
  FileVersions,
  Finding,
  PatchSet,
} from '~/lib/model/platform'
import { hostName, hostTerms } from '~/lib/change-sync'
import { codeTheme, useCodeOverflow } from '~/lib/highlight'
import { Button } from '~/components/ui/button'
import { Switch } from '~/components/ui/switch'
import { StateTabs } from '~/components/ui/tabs'
import { Select, SelectItem } from '~/components/ui/select'
import { useIsDark } from '~/lib/theme'
import { opQuery, useOp, useOpMaybe, useWrite } from '~/lib/forge'
import { useFilesFollowBase } from '~/lib/patch-set-files'
import { useMe } from '~/lib/auth/accounts'
import {
  timelineOf,
  toChangeItem,
  toFinding,
  toMedia,
  toTestRun,
  toVersions,
} from '~/lib/change'
import { applySuggestion, canApply, lineOf } from '~/lib/suggestions'

function AuthorMark({ author }: { author: Author }) {
  return <ActorMark name={author.name} kind={author.kind} via={author.via} />
}

function ReviewerMark({ r }: { r: ChangeItem['reviewers'][number] }) {
  const dot =
    r.state === 'approved'
      ? 'bg-success'
      : r.state === 'changes'
        ? 'bg-danger'
        : 'bg-muted-foreground/40'
  return (
    <span
      title={`${shownHandle(r.name)}, ${r.state}`}
      className="relative inline-flex shrink-0"
    >
      <ActorMark name={r.name} kind={r.kind} tip={false} />
      <span
        className={cn(
          'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-[var(--row-bg,var(--card))]',
          dot,
        )}
      />
    </span>
  )
}

function standing(c: ChangeItem) {
  if (c.state === 'landed') return null
  if (c.stack && c.stack.index > 1)
    return { tone: 'muted', text: 'Waits for parent' } as const
  if (c.ci === 'fail') return { tone: 'danger', text: 'Blocked: CI' } as const
  if (c.state === 'abandoned')
    return { tone: 'muted', text: 'Abandoned' } as const
  if (c.blocking)
    return {
      tone: 'danger',
      text: `Blocked: ${c.blocking} requirement${c.blocking > 1 ? 's' : ''}`,
    } as const
  if (c.reviewers.some((r) => r.state === 'changes'))
    return { tone: 'warning', text: 'Changes requested' } as const
  return null
}

function Row({
  c,
  repo,
  vouched,
}: {
  c: ChangeItem
  repo: Repo
  vouched: boolean
}) {
  const s = standing(c)
  return (
    <li className="relative">
      <Link
        to="/$handle/$repo/$tab"
        params={{ handle: repo.owner, repo: repo.name, tab: 'changes' }}
        search={{ n: Number(c.id) }}
        className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 focus-ring-inset [--row-bg:var(--card)] hover:bg-muted/50 hover:[--row-bg:color-mix(in_oklch,var(--muted)_50%,var(--card))]"
      >
        <StateIcon state={c.state === 'landed' ? 'pass' : c.ci} />
        <div className="min-w-0 flex-1 basis-[calc(100%-2.5rem)] sm:basis-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{c.title}</span>
            {c.state === 'draft' && <Chip>Draft</Chip>}
            {c.fromRepo && <Chip tone="info">from {c.fromRepo}</Chip>}
            {c.mirror && (
              <Tip
                label={`${hostName[c.mirror.host]} ${hostTerms[c.mirror.host].ref(c.mirror.number)}`}
              >
                <span className="inline-flex">
                  <BrandLogo
                    id={c.mirror.host}
                    className="size-3.5 opacity-60"
                  />
                </span>
              </Tip>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="font-mono">#{c.id}</span>
            {c.stack && (
              <span className="inline-flex items-center gap-1">
                <StackIcon className="size-3.5" />
                {c.stack.index}/{c.stack.of}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <AuthorMark author={c.author} />
              {shownHandle(c.author.name)}
              {vouched && (
                <Tip label="Vouched">
                  <SealCheckIcon className="size-3.5 text-info" />
                </Tip>
              )}
            </span>
            <span>{c.when}</span>
          </div>
        </div>
        {c.impact && c.impact.areas.length > 0 && (
          <span className="flex flex-wrap gap-1.5">
            <AreaTags impact={c.impact} />
          </span>
        )}
        <span className="font-mono text-xs">
          <span className="text-success">+{c.additions}</span>{' '}
          <span className="text-danger">-{c.deletions}</span>
        </span>
        <span className="flex gap-1.5">
          {c.reviewers.map((r) => (
            <ReviewerMark key={r.name} r={r} />
          ))}
        </span>
        {s && <Chip tone={s.tone}>{s.text}</Chip>}
      </Link>
    </li>
  )
}

type ChangeFilter = 'open' | 'draft' | 'landed' | 'abandoned'

function ChangeList({ repo }: { repo: Repo }) {
  const [filter, setFilter] = React.useState<ChangeFilter>('open')
  const [creating, setCreating] = React.useState(false)
  const me = useMe()
  const newButton = me && !creating && (
    <Button size="sm" variant="brand" onClick={() => setCreating(true)}>
      New change
    </Button>
  )
  return (
    <div className="group/changes space-y-5">
      {creating && (
        <React.Suspense fallback={null}>
          <NewChangeForm repo={repo} onCancel={() => setCreating(false)} />
        </React.Suspense>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 group-has-data-no-changes/changes:hidden">
        <Seg
          value={filter}
          onChange={setFilter}
          options={[
            ['open', 'Open'],
            ['draft', 'Drafts'],
            ['landed', 'Landed'],
            ['abandoned', 'Closed'],
          ]}
        />
        {newButton}
      </div>
      {filter === 'open' && <QueueStrip repo={repo} />}
      <React.Suspense fallback={<ChangeRowsSkeleton />}>
        <ChangeRows repo={repo} filter={filter} newButton={newButton} />
      </React.Suspense>
    </div>
  )
}

function ChangeRowsSkeleton() {
  return (
    <Panel className="overflow-hidden">
      <ul className="divide-y" aria-hidden>
        {[0, 1, 2].map((i) => (
          <li key={i} className="px-4 py-3">
            <div className="h-10 animate-pulse rounded-lg bg-muted" />
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function ChangeRows({
  repo,
  filter,
  newButton,
}: {
  repo: Repo
  filter: ChangeFilter
  newButton: React.ReactNode
}) {
  const [area, setArea] = React.useState<AreaName | null>(null)
  const shown = useOp('changes.list', {
    owner: repo.owner,
    repo: repo.name,
    state: filter,
    limit: 100,
  }).data.map((c) => toChangeItem(c))
  const vouched = new Set(
    useOp('repos.get', { owner: repo.owner, repo: repo.name }).vouched,
  )
  if (shown.length === 0)
    return filter === 'open' ? (
      <NoOpenChanges repo={repo} newButton={newButton} />
    ) : (
      <NothingHere />
    )
  const groupOf = (c: ChangeItem) => c.stackId ?? c.id
  const firstGroups = new Set(
    shown.filter((c) => vouched.has(c.author.name)).map(groupOf),
  )
  const rows = [
    ...shown.filter((c) => firstGroups.has(groupOf(c))),
    ...shown.filter((c) => !firstGroups.has(groupOf(c))),
  ].filter((c) => !area || areasOf(c).includes(area))
  return (
    <div className="space-y-3">
      <AreaFilter shown={shown} value={area} onChange={setArea} />
      <Panel className="overflow-hidden">
        <ul className="divide-y">
          {rows.map((c, i) => (
            <React.Fragment key={c.id}>
              {c.stack && !rows.slice(0, i).some((r) => r.stack) && (
                <li className="bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <StackIcon className="size-3.5" />
                    {c.stack.of}
                  </span>
                </li>
              )}
              <Row c={c} repo={repo} vouched={vouched.has(c.author.name)} />
            </React.Fragment>
          ))}
        </ul>
      </Panel>
    </div>
  )
}

const areasOf = (c: ChangeItem) => c.impact?.areas.map((a) => a.area) ?? []

function AreaFilter({
  shown,
  value,
  onChange,
}: {
  shown: Array<ChangeItem>
  value: AreaName | null
  onChange: (area: AreaName | null) => void
}) {
  const used = new Set(shown.flatMap(areasOf))
  if (!used.size) return null
  return (
    <div role="group" aria-label="Affects" className="flex flex-wrap gap-1">
      {AREAS.filter((a) => used.has(a)).map((a) => {
        const { label, Icon } = areaLook[a]
        return (
          <button
            key={a}
            type="button"
            aria-pressed={value === a}
            onClick={() => onChange(value === a ? null : a)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px] text-muted-foreground focus-ring hover:bg-muted hover:text-foreground',
              value === a && 'bg-muted text-foreground',
            )}
          >
            <Icon className="size-4" />
            {label}
          </button>
        )
      })}
    </div>
  )
}

function NoOpenChanges({
  repo,
  newButton,
}: {
  repo: Repo
  newButton: React.ReactNode
}) {
  const any = useOp('changes.list', {
    owner: repo.owner,
    repo: repo.name,
    state: 'all',
    limit: 1,
  }).data
  if (any.length > 0) return <NothingHere />
  return (
    <div data-no-changes>
      <EmptyState title="No changes yet">
        <code className="font-mono text-xs">cb change create</code>
        {newButton && <div className="mt-4">{newButton}</div>}
      </EmptyState>
    </div>
  )
}

function NothingHere() {
  return (
    <Panel className="overflow-hidden">
      <p className="px-4 py-10 text-center text-sm text-muted-foreground">
        Nothing here.
      </p>
    </Panel>
  )
}

const togetherTone = {
  pass: 'success',
  fail: 'danger',
  conflict: 'danger',
  pending: 'muted',
  untestable: 'warning',
} as const

const togetherLabel = {
  pass: 'passed together',
  fail: 'failed together',
  conflict: 'conflicts ahead',
  pending: 'testing together',
  untestable: 'not testable together',
} as const

function QueueStrip({ repo }: { repo: Repo }) {
  const branch = useOp('repos.get', {
    owner: repo.owner,
    repo: repo.name,
  }).default_branch
  const q = useOpMaybe('queues.get', {
    owner: repo.owner,
    repo: repo.name,
    base: branch,
  })
  if (!q?.data.length) return null
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span className="font-medium">Queue for {branch}:</span>
      {q.data.map((e, i) => (
        <React.Fragment key={e.change}>
          {i > 0 && <span className="text-muted-foreground">then</span>}
          <Link
            to="/$handle/$repo/changes/$n"
            params={{
              handle: repo.owner,
              repo: repo.name,
              n: String(e.change),
            }}
            className="underline-offset-4 hover:underline"
          >
            #{e.change} {e.title}
          </Link>
          {e.policy !== 'met' && (
            <Chip tone={e.policy === 'blocked' ? 'danger' : 'muted'}>
              {e.policy === 'blocked' ? 'blocked' : 'waiting'}
            </Chip>
          )}
          {e.together && (
            <Chip tone={togetherTone[e.together.state]}>
              {togetherLabel[e.together.state]}
            </Chip>
          )}
        </React.Fragment>
      ))}
    </p>
  )
}

type FindingState =
  | { s: 'open' }
  | { s: 'dismissed'; reason: string }
  | { s: 'resolved' }
  | { s: 'applied' }

function SuggestedChange({ f }: { f: Finding }) {
  const s = f.suggestion
  if (!s) return null
  return (
    <div className="well overflow-hidden rounded-xl border bg-background">
      <div className="border-b bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
        Suggested change: {s.summary}
      </div>
      <pre className="overflow-x-auto py-1 font-mono text-xs leading-relaxed">
        {s.replace.length === 0 && s.after && (
          <div className="px-3 text-muted-foreground">{`  ${s.after}`}</div>
        )}
        {s.replace.map((l, i) => (
          <div
            key={`d${i}`}
            className="bg-danger/10 px-3 text-danger"
          >{`- ${l}`}</div>
        ))}
        {s.lines.map((l, i) => (
          <div
            key={`a${i}`}
            className="bg-success/10 px-3 text-success"
          >{`+ ${l}`}</div>
        ))}
      </pre>
    </div>
  )
}

function FindingCard({
  f,
  st,
  applicable,
  onSend,
  onApply,
  onDismiss,
  onResolve,
}: {
  f: Finding
  st: FindingState
  applicable: boolean
  onSend: () => void
  onApply: () => void
  onDismiss: (reason: string) => void
  onResolve: () => void
}) {
  const [dismissing, setDismissing] = React.useState(false)
  const [reason, setReason] = React.useState('Not a problem here')
  const closed =
    st.s === 'dismissed' || st.s === 'resolved' || st.s === 'applied'
  return (
    <div
      className={cn(
        'm-2 space-y-2 rounded-xl border bg-card p-3 font-sans text-sm',
        closed && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-2">
        <Tip
          label={[f.severity, f.category, f.rule].filter(Boolean).join(' · ')}
        >
          <span
            className={cn(
              'mt-1.5 size-2 shrink-0 rounded-full',
              f.severity === 'high'
                ? 'bg-danger'
                : f.severity === 'medium'
                  ? 'bg-warning'
                  : 'bg-muted-foreground/50',
            )}
          />
        </Tip>
        <div className="min-w-0 flex-1 font-medium">{f.title}</div>
        {f.category === 'security' && (
          <Tip label="Security">
            <ShieldWarningIcon className="mt-0.5 size-4 shrink-0 text-danger" />
          </Tip>
        )}
        <ActorMark
          name={f.by}
          kind={f.kind === 'human' ? 'human' : 'reviewer'}
          via={f.tool ? { tool: f.tool, model: null, machine: null } : null}
          className="size-5"
        />
      </div>
      {f.body && <p className="text-muted-foreground">{f.body}</p>}
      {st.s === 'open' && <SuggestedChange f={f} />}
      {st.s === 'applied' && (
        <Chip tone="warning">
          <CheckIcon className="size-3" />
          Applied to your draft. Save it as a patch set to share it.
        </Chip>
      )}
      {st.s === 'open' && f.suggestion && !applicable && (
        <Chip tone="muted">Outdated</Chip>
      )}
      {st.s === 'dismissed' && <Chip>Dismissed: {st.reason}</Chip>}
      {st.s === 'resolved' && <Chip tone="success">Resolved</Chip>}
      {st.s === 'open' && !dismissing && (
        <div className="flex flex-wrap gap-2">
          {f.suggestion && (
            <Button
              size="sm"
              variant="brand"
              disabled={!applicable}
              onClick={onApply}
            >
              <CheckIcon className="size-3.5" />
              Accept
            </Button>
          )}
          {f.kind === 'reviewer' && (
            <Button
              size="sm"
              variant={f.suggestion ? 'outline' : 'brand'}
              onClick={onSend}
            >
              <RobotIcon className="size-3.5" />
              Fix with agent
            </Button>
          )}
          <span className="flex-1" />
          <Tip label="Resolve">
            <Button
              size="sm"
              variant="ghost"
              aria-label="Resolve"
              onClick={onResolve}
            >
              <CheckCircleIcon className="size-4" />
            </Button>
          </Tip>
          {f.kind === 'reviewer' && (
            <Tip label="Dismiss">
              <Button
                size="sm"
                variant="ghost"
                aria-label="Dismiss"
                onClick={() => setDismissing(true)}
              >
                <XCircleIcon className="size-4" />
              </Button>
            </Tip>
          )}
        </div>
      )}
      {st.s === 'open' && dismissing && (
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Reason"
            value={reason}
            onValueChange={(v) => setReason(v)}
            className="h-8 w-auto text-xs"
          >
            <SelectItem>Not a problem here</SelectItem>
            <SelectItem>Out of scope for this change</SelectItem>
            <SelectItem>Already handled elsewhere</SelectItem>
            <SelectItem>Reviewer is wrong</SelectItem>
          </Select>
          <Button size="sm" variant="outline" onClick={() => onDismiss(reason)}>
            Dismiss
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setDismissing(false)}
          >
            Cancel
          </Button>
        </div>
      )}
    </div>
  )
}

type At = { owner: string; repo: string; number: string }

type Tab = 'summary' | 'discussion' | 'timeline' | 'code'

function treeOf(text: string) {
  let h = 5381
  for (const c of text) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0
  return h.toString(16).padStart(7, '0').slice(-7)
}

function ChangeLoader({ repo, n }: { repo: Repo; n: number }) {
  const at = { owner: repo.owner, repo: repo.name, number: String(n) }
  const api = useOp('changes.get', { ...at, expand: 'findings,check_runs' })
  const sets = useOp('patch_sets.list', at).data
  useFilesFollowBase(at, api.base)
  const evidence = useSuspenseQuery(opQuery('evidence.list', at)).data.data
  const humans = new Set(
    (api.findings ?? []).filter((f) => !f.via?.model).map((f) => f.by),
  )
  const findingsApi = api.findings ?? []
  return (
    <ChangeDetail
      key={`${api.number}.${api.version}`}
      repo={repo}
      api={api}
      change={toChangeItem(api, sets)}
      list={findingsApi.map((f) => toFinding(f, humans))}
      initial={Object.fromEntries(
        findingsApi.map((f) => [
          f.label,
          f.state === 'resolved'
            ? ({ s: 'resolved' } as const)
            : f.state === 'dismissed'
              ? ({ s: 'dismissed', reason: f.reason ?? '' } as const)
              : ({ s: 'open' } as const),
        ]),
      )}
      testRun={toTestRun(api.check_runs ?? [])}
      media={toMedia(evidence)}
      events={timelineOf(api, sets, findingsApi, api.check_runs ?? [])}
    />
  )
}

function ChangeStack({ repo, change }: { repo: Repo; change: ChangeItem }) {
  const all = useOp('changes.list', {
    owner: repo.owner,
    repo: repo.name,
    state: 'all',
    limit: 100,
  }).data
  return (
    <StackCard
      repo={repo}
      change={change}
      all={all.map((c) => toChangeItem(c))}
    />
  )
}

function ChangeDetail({
  repo,
  api,
  change,
  list,
  initial,
  testRun,
  media,
  events: past,
}: {
  repo: Repo
  api: Change
  change: ChangeItem
  list: Array<Finding>
  initial: Record<string, FindingState>
  testRun: ReturnType<typeof toTestRun>
  media: ReturnType<typeof toMedia>
  events: Array<TimelineEvent>
}) {
  const write = useWrite()
  const at = { owner: repo.owner, repo: repo.name, number: String(api.number) }
  const [draft, setDraft] = React.useState<FileVersions>({})
  const patchSets = change.patchSets
  const latest = patchSets.length
  const [tab, setTab] = React.useState<Tab>('summary')
  const shown = React.useDeferredValue(tab)
  const [editing, setEditing] = React.useState(false)
  const canEdit = canEditChange(api)
  const [ps, setPs] = React.useState(latest)
  const [compare, setCompare] = React.useState(false)
  const me = useMe()
  const mine = api.reviewers.find(
    (r) => r.actor.handle === me?.handle && r.state === 'approved',
  )
  const approvedOn = mine?.patch_set ?? null
  const myApproval =
    approvedOn !== null && approvedOn < api.head.patch_set ? approvedOn : null
  const [style, setStyle] = React.useState<'split' | 'unified'>('unified')
  const [state, setState] =
    React.useState<Record<string, FindingState>>(initial)
  const [error, setError] = React.useState('')
  const [ask, dispatch] = React.useReducer(landingReducer, idleLanding)
  const followed = useLandingOperation(at, ask)
  const [events, setEvents] = React.useState<Array<TimelineEvent>>([])
  const inView = useFileInView(tab === 'code')
  const viewers = usePresence(
    'change',
    at,
    tab === 'code' ? inView : null,
    Boolean(me),
  )

  const openFindings = list.filter((f) => {
    const st = state[f.id]
    return st.s === 'open' || st.s === 'applied'
  })
  const highOpen = openFindings.filter((f) => f.severity === 'high')
  const approved = api.reviewers
    .filter((r) => r.state === 'approved' && r.carries_to_head)
    .map((r) => ({ name: r.actor.handle }))
  const parentWaiting = Boolean(change.stack && change.stack.index > 1)

  const landability = useOpMaybe('changes.landability', at)
  const canWrite = useCanWrite(repo)
  const client = useQueryClient()
  const loadFiles = (wanted: Array<PatchSet>) => {
    for (const q of filesQueries(at, wanted))
      void client.prefetchQuery({ ...q, staleTime: Infinity })
  }
  const moved = JSON.stringify([
    api.head.sha,
    api.state,
    api.reviewers.map((r) => [r.actor.handle, r.state, r.carries_to_head]),
    (api.check_runs ?? []).map((k) => [k.key, k.state, k.tree]),
  ])
  React.useEffect(() => {
    void client.invalidateQueries({
      queryKey: ['cb', 'changes.landability', at],
    })
  }, [moved, client])
  const items: Array<StatusItem> = [
    ...(landability
      ? statusRows(
          landability,
          approved.map((a) => a.name),
        )
      : [
          {
            id: 'loading',
            label: landability === null ? 'Rules unavailable' : 'Rules',
            detail: '',
            state: 'pending' as const,
          },
        ]),
    {
      id: 'findings',
      label: highOpen.length
        ? `${highOpen.length} high finding${highOpen.length === 1 ? '' : 's'}`
        : 'No blocking findings',
      detail: highOpen.length
        ? `${highOpen[0].by}: ${highOpen[0].title}`
        : openFindings.length
          ? `${openFindings.length} minor`
          : '',
      state: highOpen.length ? 'fail' : 'pass',
      goto: 'code',
    },
    ...(change.stack
      ? [
          {
            id: 'stack',
            label: parentWaiting
              ? `After #${api.stack?.parent ?? ''}`
              : `First of ${change.stack.of}`,
            detail: '',
            state: parentWaiting ? ('pending' as const) : ('pass' as const),
          },
        ]
      : []),
  ]
  const blockers = items.filter((i) => i.state !== 'pass')
  const landing = landingView({
    change: change.state,
    blockers: blockers.length,
    ask,
    ...followed,
  })

  const log = (e: TimelineEvent) => setEvents((x) => [...x, e])
  const fail = (r: { error: { message: string } | null }) => {
    if (r.error) setError(r.error.message)
    return !r.error
  }
  const set = (id: string, next: FindingState) => {
    const was = state[id]
    setState((s) => ({ ...s, [id]: next }))
    const undo = (r: { error: { message: string } | null }) => {
      if (!fail(r)) setState((s) => ({ ...s, [id]: was }))
    }
    if (next.s === 'resolved')
      void write('findings.resolve', { ...at, finding: id }).then(undo)
    if (next.s === 'dismissed')
      void write('findings.dismiss', {
        ...at,
        finding: id,
        body: { reason: next.reason },
      }).then(undo)
  }
  const send = (id: string) => {
    const f = list.find((x) => x.id === id)
    const prompt = `${f?.prompt ?? `Address ${id}: ${f?.title ?? ''}`}\n\nIn ${repo.owner}/${repo.name} change #${api.number}. Add a patch set with cb change create.`
    void navigator.clipboard.writeText(prompt).then(
      () =>
        log({
          kind: 'agent',
          who: 'you',
          actor: 'human',
          what: `copied the fix for ${id}`,
          detail: 'Copied. Paste it into your agent.',
          hoursAgo: 0,
        }),
      () => setError('Could not copy to the clipboard.'),
    )
  }

  const applied = (id: string, file: string, contents: string) => {
    edited(file, contents)
    setState((s) => ({ ...s, [id]: { s: 'applied' } }))
    setPs(latest)
    setCompare(false)
  }
  const edited = (file: string, contents: string) =>
    setDraft((d) => ({ ...d, [file]: contents }))
  const discard = () => {
    setDraft({})
    setState((all) =>
      Object.fromEntries(
        Object.entries(all).map(([k, v]) => [
          k,
          v.s === 'applied' ? { s: 'open' } : v,
        ]),
      ),
    )
  }
  const saveDraft = async () => {
    const ids = Object.entries(state)
      .filter(([, v]) => v.s === 'applied')
      .map(([k]) => k)
    const summary = ids.length
      ? `Applied ${ids.join(', ')}`
      : 'Edited in the browser'
    const r = await write('patch_sets.create', {
      ...at,
      body: { files: draft, note: summary },
    })
    if (!fail(r)) return
    for (const id of ids)
      await write('findings.resolve', { ...at, finding: id }).then(fail)
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link
          to="/$handle/$repo/$tab"
          params={{ handle: repo.owner, repo: repo.name, tab: 'changes' }}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3.5" />
          Changes
        </Link>
        {editing && (
          <Panel className="p-4">
            <EditChange at={at} api={api} onDone={() => setEditing(false)} />
          </Panel>
        )}
        <div
          className={cn(
            'flex flex-wrap items-start justify-between gap-4',
            editing && 'hidden',
          )}
        >
          <div className="min-w-0">
            <h2 className="text-2xl font-semibold tracking-tight">
              {change.title}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <AuthorMark author={change.author} />
                <span className="text-foreground">
                  {shownHandle(change.author.name)}
                </span>
              </span>
              <span>{change.when}</span>
              <span className="font-mono text-xs">#{change.id}</span>
              <span className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-xs">
                {api.base} ←{' '}
                {api.head_repo ? `${api.head_repo}:${api.branch}` : api.branch}
              </span>
              {change.stack && (
                <span className="inline-flex items-center gap-1">
                  <StackIcon className="size-3.5" />
                  {change.stack.index}/{change.stack.of}
                </span>
              )}
              <ReactionBar
                at={{ owner: repo.owner, repo: repo.name }}
                subject={`change:${api.number}`}
              />
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="flex flex-wrap justify-end gap-2">
              <HandOff
                repo={slugOf(repo)}
                subject={{
                  kind: 'change',
                  ref: change.id,
                  title: change.title,
                }}
              />
              <WatchButton
                owner={repo.owner}
                repo={repo.name}
                subject={`change:${api.number}`}
                size="sm"
                iconOnly
              />
              <LifecycleButtons
                at={at}
                api={api}
                onEdit={canEdit ? () => setEditing(true) : null}
              />
            </div>
            <Viewers viewers={viewers} />
          </div>
        </div>
      </div>

      <ImpactRow
        at={at}
        api={api}
        canEdit={canEdit}
        onFiles={() => setTab('code')}
      />

      <FirstTimeBanner at={at} />
      <LockedBanner locked={api.locked} />

      <StateTabs
        label="Change"
        value={tab}
        onChange={setTab}
        className={cn(tab !== shown && 'animate-pulse')}
        options={[
          { id: 'summary', label: 'Summary' },
          {
            id: 'discussion',
            label: 'Discussion',
            onIntent: () => loadFiles(patchSets.slice(-1)),
          },
          { id: 'timeline', label: 'Timeline' },
          {
            id: 'code',
            label: 'Code',
            count: change.files,
            onIntent: () => loadFiles(patchSets),
          },
        ]}
      />

      {shown === 'summary' && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
          <div className="min-w-0 space-y-6">
            <StatusCard
              items={change.mirror && change.state === 'landed' ? [] : items}
              landedText={
                change.mirror && change.state === 'landed'
                  ? `Landed on ${hostName[change.mirror.host]}.`
                  : undefined
              }
              landing={landing.phase}
              canLand={landing.canLand}
              changeId={change.id}
              draft={change.state === 'draft'}
              onGoto={setTab}
              onLand={() => {
                if (!landing.canLand) return
                dispatch({ type: 'send' })
                void write('changes.land', {
                  ...at,
                  body: { expected_tree: api.head.tree },
                }).then((r) => {
                  if (r.error)
                    return dispatch({
                      type: 'refused',
                      message: r.error.message,
                    })
                  if (r.data.object === 'operation') {
                    rememberLanding(at, r.data.id)
                    return dispatch({ type: 'following', operation: r.data.id })
                  }
                  dispatch({ type: 'landed' })
                  log({
                    kind: 'land',
                    who: 'you',
                    actor: 'human',
                    what: `landed #${change.id}`,
                    hoursAgo: 0,
                    tone: 'success',
                  })
                })
              }}
            />
            {(landing.message ?? error) && (
              <p className="text-sm text-danger">{landing.message ?? error}</p>
            )}
            <MergeActions
              at={at}
              api={api}
              canWrite={canWrite}
              conflicted={
                landability?.requirements.some(
                  (r) => r.id === 'mergeable' && r.state === 'fail',
                ) ?? false
              }
            />
            {change.stack && (
              <React.Suspense fallback={null}>
                <ChangeStack repo={repo} change={change} />
              </React.Suspense>
            )}
            {api.description && (
              <MarkdownBody
                source={api.description}
                compact
                className="leading-relaxed text-muted-foreground"
              />
            )}
            {media.length > 0 && <EvidenceSection items={media} />}
            {testRun && <TestReport run={testRun} />}
          </div>

          <aside className="space-y-3">
            <ReviewForm at={at} api={api} />
            <LandingCard
              at={at}
              landed={landing.phase === 'landed'}
              {...followed}
            />
            <TrustCard api={api} />
            <MirrorCard change={change} />
          </aside>
        </div>
      )}

      <React.Suspense fallback={<TabSkeleton />}>
        {shown === 'discussion' && (
          <DiscussionTab at={at} patchSets={patchSets} />
        )}

        {shown === 'timeline' && (
          <Timeline
            events={past}
            live={events}
            onOpenPatchSet={(n, sinceLast) => {
              setPs(n)
              setCompare(sinceLast)
              setTab('code')
            }}
          />
        )}

        {shown === 'code' && (
          <CodeTab
            at={at}
            viewers={viewers}
            myApproval={myApproval}
            change={change}
            list={list}
            state={state}
            ps={ps}
            setPs={setPs}
            compare={compare}
            setCompare={setCompare}
            style={style}
            setStyle={setStyle}
            send={send}
            set={set}
            patchSets={patchSets}
            draft={draft}
            onApplied={applied}
            onEdited={edited}
            onSave={() => void saveDraft()}
            onDiscard={discard}
          />
        )}
      </React.Suspense>
    </div>
  )
}

const versionsOf = (all: Array<{ data: PatchSetFiles }>) => {
  const files = all.map((q) => q.data)
  return {
    ...toVersions(files),
    editable: files.at(-1)?.available ?? false,
  }
}

const filesQueries = (at: At, patchSets: Array<PatchSet>) =>
  patchSets.map((p) => opQuery('patch_sets.files', { ...at, patchSet: p.n }))

const useVersions = (at: At, patchSets: Array<PatchSet>) =>
  useSuspenseQueries({
    queries: filesQueries(at, patchSets),
    combine: versionsOf,
  })

export function DiscussionTab({
  at,
  patchSets,
}: {
  at: At
  patchSets: Array<PatchSet>
}) {
  const { versions } = useVersions(at, patchSets.slice(-1))
  return (
    <ChangeDiscussion
      at={at}
      files={versions.at(-1) ?? {}}
      latest={patchSets.length}
    />
  )
}

function TabSkeleton() {
  return <div aria-hidden className="h-96 animate-pulse rounded-2xl bg-muted" />
}

export function CodeTab({
  draft,
  onApplied,
  ...props
}: Omit<
  React.ComponentProps<typeof CodeReview>,
  | 'base'
  | 'saved'
  | 'working'
  | 'draftCount'
  | 'anchors'
  | 'editable'
  | 'onApply'
> & {
  draft: FileVersions
  onApplied: (id: string, file: string, contents: string) => void
}) {
  const { at, list, patchSets } = props
  const { base, versions, editable } = useVersions(at, patchSets)
  const newest = versions.at(-1)
  const working: FileVersions = { ...newest, ...draft }
  if (Object.keys(base).length === 0)
    return (
      <EmptyState title="No files to show">
        This change came without its files, so its diff cannot be drawn here
        yet. Fetch its branch to read it.
      </EmptyState>
    )
  const apply = (id: string) => {
    const sug = list.find((x) => x.id === id)?.suggestion
    if (!sug) return
    const r = applySuggestion(working[sug.file] ?? '', sug)
    if (r.ok) onApplied(id, sug.file, r.contents)
  }
  return (
    <CodeReview
      {...props}
      base={base}
      saved={versions}
      working={working}
      draftCount={Object.keys(draft).length}
      anchors={Object.fromEntries(
        list.map((f) => [
          f.id,
          (newest?.[f.file] ?? '').split('\n')[f.line - 1] ?? '',
        ]),
      )}
      onApply={apply}
      editable={editable}
    />
  )
}

function CodeReview({
  at,
  viewers,
  myApproval,
  change,
  list,
  state,
  ps,
  setPs,
  compare,
  setCompare,
  style,
  setStyle,
  send,
  set,
  patchSets,
  base,
  saved,
  working,
  draftCount,
  anchors,
  onApply,
  onEdited,
  onSave,
  onDiscard,
  editable,
}: {
  at: At
  viewers: Array<Viewer>
  myApproval: number | null
  change: ChangeItem
  list: Array<Finding>
  state: Record<string, FindingState>
  ps: number
  setPs: (n: number) => void
  compare: boolean
  setCompare: (b: boolean) => void
  style: 'split' | 'unified'
  setStyle: (s: 'split' | 'unified') => void
  send: (id: string) => void
  set: (id: string, s: FindingState) => void
  patchSets: Array<PatchSet>
  base: FileVersions
  saved: Array<FileVersions>
  working: FileVersions
  draftCount: number
  anchors: Record<string, string>
  onApply: (id: string) => void
  onEdited: (file: string, contents: string) => void
  onSave: () => void
  onDiscard: () => void
  editable: boolean
}) {
  const dark = useIsDark()
  const overflow = useCodeOverflow()
  const latest = patchSets.length
  const guide = useOpMaybe('changes.guide.get', at)
  const why = new Map(guide?.order.map((o) => [o.path, o]) ?? [])
  const rank = (p: string) =>
    guide ? guide.order.findIndex((o) => o.path === p) + 1 || 1e6 : 0
  const names = Object.keys(base).sort((x, y) => rank(x) - rank(y))
  const canEdit = editable && ps === latest && !compare
  const [wantsEditing, setEditing] = React.useState(false)
  if (wantsEditing && !canEdit) setEditing(false)
  const editing = wantsEditing && canEdit
  const factory = useEditorFactory(editing)
  const { model } = useFileTree({
    paths: names,
    initialExpansion: 'open',
    gitStatus: names.map((path) => ({ path, status: 'modified' as const })),
    onSelectionChange: ([path]) => {
      if (path)
        document
          .getElementById(`file-${path}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    },
  })

  const contentsAt = (n: number) => (n === latest ? working : saved[n - 1])
  const [since, setSince] = React.useState<number | null>(null)
  const sets = names
    .map((name) => ({
      name,
      before:
        since !== null
          ? contentsAt(since)[name]
          : compare && ps > 1
            ? contentsAt(ps - 1)[name]
            : base[name],
      after: contentsAt(since !== null ? latest : ps)[name],
    }))
    .filter((f) => (!compare && since === null) || f.before !== f.after)
  const seen = useOpMaybe('changes.seen.get', at)
  const write = useWrite()
  const seenOf = new Map(seen?.files.map((f) => [f.path, f]) ?? [])
  const toggleSeen = (path: string) =>
    void write('changes.seen.put', {
      ...at,
      body: { paths: [path], seen: !seenOf.get(path)?.seen },
    })

  const showFindings = !compare && ps === latest
  const lineFor = (f: Finding, contents: string) => {
    const there = lineOf(contents, anchors[f.id] ?? '', -1)
    if (there > 0) return there
    const first = f.suggestion?.lines[0]
    return first ? lineOf(contents, first, f.line) : f.line
  }
  const annotations = (file: string, contents: string) =>
    list
      .filter((f) => f.file === file)
      .map((f) => ({
        side: 'additions' as const,
        lineNumber: lineFor(f, contents),
        metadata: f,
      }))
  const current = patchSets.find((p) => p.n === ps)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Seg
            value={String(ps)}
            onChange={(v) => {
              const n = Number(v)
              setSince(null)
              setPs(n)
              if (n === 1) setCompare(false)
            }}
            options={patchSets.map((p): [string, string] => [
              String(p.n),
              `Patch set ${p.n}`,
            ])}
          />
          {latest > 1 && (
            <label
              className={cn(
                'inline-flex items-center gap-2 text-sm',
                ps === 1 && 'text-muted-foreground',
              )}
            >
              <Switch
                checked={compare && ps > 1}
                disabled={ps === 1}
                onCheckedChange={setCompare}
                aria-label="Only what changed since the previous patch set"
              />
              {ps === 1
                ? 'Patch set 1 has nothing before it'
                : `Only what changed since patch set ${ps - 1}`}
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={editing ? 'brand' : 'outline'}
            disabled={!canEdit}
            title={canEdit ? undefined : 'Open the newest patch set to edit it'}
            onClick={() => setEditing((e) => !e)}
          >
            {editing ? <CheckIcon /> : <NotePencilIcon />}
            {editing ? 'Done editing' : 'Edit'}
          </Button>
          <Seg
            value={style}
            onChange={setStyle}
            options={[
              ['unified', 'Unified'],
              ['split', 'Split'],
            ]}
          />
        </div>
      </div>

      {editing && (
        <p className="well rounded-xl border bg-muted/40 px-4 py-2.5 text-sm text-muted-foreground">
          Click into the new version and type. Undo with ⌘Z or Ctrl+Z. Nothing
          is shared until you save it as a patch set.
        </p>
      )}
      {draftCount > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-2.5 text-sm">
          <span className="mr-auto">
            You have unsaved edits in {draftCount} file
            {draftCount > 1 ? 's' : ''}. They are not part of the change yet.
          </span>
          <Button size="sm" variant="ghost" onClick={onDiscard}>
            Discard
          </Button>
          <Button size="sm" variant="brand" disabled={editing} onClick={onSave}>
            {editing
              ? 'Finish editing first'
              : `Save as patch set ${latest + 1}`}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
        <div className="pierre surface h-fit overflow-hidden rounded-2xl border bg-card p-3 md:sticky md:top-header">
          <FileTree model={model} className="block h-36" />
        </div>
        <div className="min-w-0 space-y-4">
          {guide && (
            <div className="well space-y-1 rounded-xl border bg-muted/40 px-4 py-3 text-sm">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Guide by {guide.by.handle}
                {guide.current
                  ? ''
                  : ` · written for patch set ${guide.patch_set}, an older one`}
              </p>
              <p>{guide.summary}</p>
            </div>
          )}
          {(seen || myApproval !== null) && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              {seen && (
                <span className="text-muted-foreground">
                  <b className="font-medium text-foreground">
                    {seen.seen} of {seen.total}
                  </b>{' '}
                  seen
                </span>
              )}
              {myApproval !== null && (
                <Button
                  size="sm"
                  variant={since !== null ? 'brand' : 'ghost'}
                  aria-pressed={since !== null}
                  onClick={() => {
                    setSince(since === null ? myApproval : null)
                    setPs(latest)
                    setCompare(false)
                  }}
                >
                  Changed since your review (patch set {myApproval})
                </Button>
              )}
            </div>
          )}
          {current && since === null && (
            <p className="text-sm text-muted-foreground">
              <b className="font-medium text-foreground">
                Patch set {current.n}
              </b>
              {compare && ps > 1 && ` against patch set ${ps - 1}`}
              {': '}
              {current.note}
              <span className="ml-2 font-mono text-xs">{current.tree}</span>
              <span className="ml-2 text-xs">{current.when}</span>
              {!showFindings && !compare && (
                <span className="block text-xs">
                  Findings are shown on the newest patch set.
                </span>
              )}
            </p>
          )}
          <EditingProvider factory={factory}>
            {sets.map(({ name, before, after }) => (
              <div
                key={`${ps}-${compare}-${since}-${name}`}
                id={`file-${name}`}
                data-presence-file={name}
                className="pierre surface scroll-mt-header overflow-hidden rounded-2xl border bg-card"
              >
                {why.get(name) && (
                  <p className="flex items-start gap-2 border-b px-4 py-1.5 text-xs">
                    <Chip
                      tone={
                        why.get(name)!.risk === 'high'
                          ? 'danger'
                          : why.get(name)!.risk === 'medium'
                            ? 'warning'
                            : 'muted'
                      }
                    >
                      {why.get(name)!.risk} risk
                    </Chip>
                    <span className="text-muted-foreground">
                      {why.get(name)!.why}
                    </span>
                  </p>
                )}
                {seen && (
                  <label className="flex items-center gap-2 border-b bg-muted/40 px-4 py-1.5 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={seenOf.get(name)?.seen ?? false}
                      onChange={() => toggleSeen(name)}
                    />
                    Seen
                    <span className="ml-auto order-last">
                      <FileViewers viewers={viewers} path={name} />
                    </span>
                    {seenOf.get(name)?.changed_since && (
                      <span className="text-warning">
                        changed since you saw it on patch set{' '}
                        {seenOf.get(name)?.patch_set}
                      </span>
                    )}
                  </label>
                )}
                <MultiFileDiff
                  oldFile={{
                    name,
                    contents: before,
                    cacheKey: `${change.id}:${ps}:${compare}:old:${name}:${treeOf(before)}`,
                  }}
                  newFile={{
                    name,
                    contents: after,
                    cacheKey: `${change.id}:${ps}:${compare}:new:${name}:${treeOf(after)}`,
                  }}
                  lineAnnotations={showFindings ? annotations(name, after) : []}
                  renderAnnotation={(a) => {
                    const f = a.metadata
                    const sug = f.suggestion
                    return (
                      <FindingCard
                        f={f}
                        st={state[f.id] ?? { s: 'open' }}
                        applicable={
                          sug ? canApply(working[sug.file] ?? '', sug) : false
                        }
                        onSend={() => send(f.id)}
                        onApply={() => {
                          setEditing(false)
                          onApply(f.id)
                        }}
                        onDismiss={(reason) =>
                          set(f.id, { s: 'dismissed', reason })
                        }
                        onResolve={() => set(f.id, { s: 'resolved' })}
                      />
                    )
                  }}
                  edit={editing && Boolean(factory)}
                  editStateKey={`${change.id}:${name}`}
                  onEditComplete={(e) => {
                    if (e.newFile && e.newFile.contents !== after)
                      onEdited(name, e.newFile.contents)
                    return 'accept'
                  }}
                  options={{
                    theme: codeTheme(dark),
                    overflow,
                    diffStyle: style,
                  }}
                />
              </div>
            ))}
            {sets.length === 0 && (
              <p className="rounded-2xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                Nothing changed between these two patch sets.
              </p>
            )}
          </EditingProvider>
        </div>
      </div>
    </div>
  )
}

export function ChangesPage({ repo, n }: { repo: Repo; n?: number }) {
  return n ? (
    <ChangeLoader key={n} repo={repo} n={n} />
  ) : (
    <ChangeList repo={repo} />
  )
}
