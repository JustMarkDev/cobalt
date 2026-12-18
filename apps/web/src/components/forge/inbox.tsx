import * as React from 'react'
import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import {
  ArrowClockwiseIcon,
  ChatCircleIcon,
  CheckIcon,
  GitMergeIcon,
  HandIcon,
  HardDrivesIcon,
  KeyIcon,
  LinkIcon,
  PauseCircleIcon,
  ProhibitIcon,
  RocketLaunchIcon,
  WarningCircleIcon,
  XCircleIcon,
} from '@phosphor-icons/react'
import type { Icon as PhosphorIcon } from '@phosphor-icons/react'
import type { BadgeTone } from '~/components/ui/badge'
import type { InboxItem, Notification } from '@cobaltforge/sdk'
import { BrandLogo } from '~/components/brand'
import { Button } from '~/components/ui/button'
import { op, useWrite } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

const severities: Record<
  InboxItem['severity'],
  { label: string; tone: BadgeTone }
> = {
  stopped: { label: 'Stopped', tone: 'danger' },
  failing: { label: 'Failing', tone: 'danger' },
  blocked: { label: 'Blocked', tone: 'warning' },
  review: { label: 'Review', tone: 'merged' },
  handoff: { label: 'Waiting on you', tone: 'info' },
  assigned: { label: 'Assigned', tone: 'info' },
  mention: { label: 'Mention', tone: 'muted' },
}

const needIcons: Record<InboxItem['kind'], PhosphorIcon> = {
  mirror_stopped: LinkIcon,
  secret_found: KeyIcon,
  main_failing: XCircleIcon,
  change_blocked: ProhibitIcon,
  checks_failing: XCircleIcon,
  review_requested: GitMergeIcon,
  pipeline_waiting: PauseCircleIcon,
  runner_missing: HardDrivesIcon,
  issue_assigned: WarningCircleIcon,
  mention: ChatCircleIcon,
}

const actions: Record<InboxItem['action'], string> = {
  open: 'Open',
  review: 'Review',
  fix: 'Open',
  retry: 'See the run',
  resume: 'Open',
  answer: 'Answer',
}

export const noteIcons: Record<Notification['kind'], PhosphorIcon> = {
  handoff: HandIcon,
  review: GitMergeIcon,
  mention: ChatCircleIcon,
  release: RocketLaunchIcon,
  ci: XCircleIcon,
  issue: WarningCircleIcon,
  import: LinkIcon,
}

export const noteKinds: Record<
  Notification['kind'],
  { label: string; tone: BadgeTone }
> = {
  handoff: { label: 'Waiting', tone: 'info' },
  review: { label: 'Review', tone: 'merged' },
  ci: { label: 'Failed', tone: 'danger' },
  issue: { label: 'Assigned', tone: 'info' },
  mention: { label: 'Mention', tone: 'muted' },
  release: { label: 'Release', tone: 'muted' },
  import: { label: 'Import', tone: 'muted' },
}

export function Glyph({
  icon: I,
  unread,
  className,
  label,
}: {
  icon: PhosphorIcon
  unread?: boolean
  className?: string
  label?: string
}) {
  return (
    <span
      title={label}
      className="relative mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted"
    >
      <I className={cn('size-4 text-muted-foreground', className)} />
      {unread && (
        <span className="absolute -top-px -right-px size-2.5 rounded-full bg-brand ring-2 ring-card">
          <span className="sr-only">Unread</span>
        </span>
      )}
    </span>
  )
}

const repoOf = (x: InboxItem) => {
  const [owner = '', repo = ''] = (x.repo ?? '').split('/')
  return { owner, repo }
}

type Quick = { label: string; icon: PhosphorIcon; run: () => Promise<string> }

/** The one-click way to deal with an item where it stands, when there is one. */
function useQuick(item: InboxItem): Quick | null {
  const write = useWrite()
  const run = item.subject?.type === 'run' ? item.subject.number : null
  if (run === null) return null
  const at = { ...repoOf(item), run }
  if (item.kind === 'main_failing')
    return {
      label: 'Retry',
      icon: ArrowClockwiseIcon,
      run: async () => {
        const r = await write('pipelines.rerun', at)
        if (r.error) throw new Error(r.error.message)
        return `Run #${r.data.number} started`
      },
    }
  if (item.kind === 'pipeline_waiting')
    return {
      label: 'Approve',
      icon: CheckIcon,
      run: async () => {
        const detail = await op('pipelines.get', at)
        const waiting = (detail.jobs ?? [])
          .flatMap((j, ji) =>
            j.steps.flatMap((s, si) =>
              s.status === 'waiting' ? [{ job: ji + 1, step: si + 1 }] : [],
            ),
          )
          .at(0)
        if (!waiting) throw new Error('Nothing waits on this run any more.')
        const r = await write('pipelines.resume', {
          ...at,
          ...waiting,
          body: { status: 'success', summary: 'Approved from the inbox.' },
        })
        if (r.error) throw new Error(r.error.message)
        return 'Approved'
      },
    }
  return null
}

function QuickButton({ quick }: { quick: Quick }) {
  const [state, setState] = React.useState<
    { busy: true } | { done: string } | { error: string } | null
  >(null)
  if (state && 'done' in state)
    return (
      <span
        role="status"
        className="flex items-center gap-1 text-xs text-success"
      >
        <CheckIcon className="size-3.5" />
        {state.done}
      </span>
    )
  const Icon = quick.icon
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="brand"
        disabled={state !== null && 'busy' in state}
        onClick={() => {
          setState({ busy: true })
          quick.run().then(
            (done) => setState({ done }),
            (e: unknown) =>
              setState({
                error: e instanceof Error ? e.message : 'That did not work.',
              }),
          )
        }}
      >
        <Icon />
        {quick.label}
      </Button>
      {state && 'error' in state && (
        <span role="alert" className="max-w-48 text-right text-xs text-danger">
          {state.error}
        </span>
      )}
    </span>
  )
}

/** What can be handed to an agent: something broken or assigned, not a review. */
const handable = new Set<InboxItem['kind']>([
  'main_failing',
  'checks_failing',
  'change_blocked',
  'pipeline_waiting',
  'issue_assigned',
])

type Sent =
  | { state: 'idle' }
  | { state: 'sending' }
  | { state: 'sent'; agent: boolean; run: number | null }
  | { state: 'failed'; message: string }

/** Queues the item for your agent, a runner labelled t3 that opens T3 Code. */
function useHandOff(x: InboxItem) {
  const write = useWrite()
  const [sent, setSent] = React.useState<Sent>({ state: 'idle' })
  const { owner, repo } = repoOf(x)
  const subject = x.subject
  const send =
    handable.has(x.kind) && x.repo && subject
      ? () => {
          setSent({ state: 'sending' })
          void write('handoffs.start', {
            owner,
            repo,
            body: {
              subject:
                subject.type === 'run'
                  ? `run:${subject.number}`
                  : String(subject.number),
              to: 't3',
            },
          }).then((r) =>
            setSent(
              r.error
                ? { state: 'failed', message: r.error.message }
                : { state: 'sent', agent: r.data.agent, run: r.data.run },
            ),
          )
        }
      : null
  return { sent, send, owner, repo }
}

function HandOffState({
  sent,
  owner,
  repo,
}: {
  sent: Sent
  owner: string
  repo: string
}) {
  if (sent.state === 'failed')
    return (
      <span role="alert" className="mt-1.5 block text-xs text-danger">
        {sent.message}
      </span>
    )
  if (sent.state !== 'sent') return null
  if (!sent.agent)
    return (
      <span
        role="status"
        className="mt-1.5 block text-xs text-muted-foreground"
      >
        <span className="font-medium text-foreground">
          Queued, but no agent takes hand-offs yet.
        </span>{' '}
        Once, on the machine with T3 Code:{' '}
        <code className="font-mono text-foreground">
          cb runner register my-mac --labels t3
        </code>
        , then{' '}
        <code className="font-mono text-foreground">cb runner start</code>.
      </span>
    )
  return (
    <span
      role="status"
      className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-success"
    >
      <CheckIcon className="size-3.5" />
      {sent.run === null
        ? 'Already with your agent.'
        : 'Sent. Your agent opens a T3 Code thread on its machine.'}
      {sent.run !== null && (
        <Link
          to="/$handle/$repo/$tab"
          params={{ handle: owner, repo, tab: 'pipelines' }}
          search={{ n: sent.run }}
          className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          Run #{sent.run}
        </Link>
      )}
    </span>
  )
}

const glyphTone: Partial<Record<BadgeTone, string>> = {
  danger: 'text-danger',
  warning: 'text-warning',
  merged: 'text-merged',
  info: 'text-info',
}

export function NeedRow({ x }: { x: InboxItem }) {
  const s = severities[x.severity]
  const quick = useQuick(x)
  const hand = useHandOff(x)
  return (
    <li
      data-work-row
      className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3 focus-within:bg-muted/40"
    >
      <Glyph
        icon={needIcons[x.kind]}
        label={s.label}
        className={glyphTone[s.tone]}
      />
      <span className="min-w-0 flex-1 basis-48">
        <span className="block text-sm font-medium break-words">{x.title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          {x.note && !x.note.endsWith(' opened it.') && `${x.note} · `}
          {x.repo ? `${x.repo}, ` : ''}
          {timeAgo(x.created_at)}
        </span>
        <HandOffState sent={hand.sent} owner={hand.owner} repo={hand.repo} />
      </span>
      <span className="ml-11 flex shrink-0 flex-wrap items-start justify-end gap-2 self-center sm:ml-0">
        {quick && <QuickButton quick={quick} />}
        {hand.send && hand.sent.state !== 'sent' && (
          <Button
            size="sm"
            variant="outline"
            disabled={hand.sent.state === 'sending'}
            onClick={hand.send}
          >
            <BrandLogo id="t3code" className="size-4" />
            {x.subject?.type === 'issue'
              ? 'Start with T3 Code'
              : 'Fix with T3 Code'}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          render={<Link to={x.path} data-work-primary />}
          nativeButton={false}
        >
          {actions[x.action]}
        </Button>
      </span>
    </li>
  )
}
