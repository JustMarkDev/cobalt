import * as React from 'react'
import { shownHandle } from '~/lib/shown-handle'
import { Link, useNavigate } from '@tanstack/react-router'
import { useInfiniteQuery } from '@tanstack/react-query'
import {
  ChatCircleIcon,
  CheckCircleIcon,
  FlagIcon,
  ImageIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react'
import { cn } from 'cn'
import { Chip, EmptyState, Panel, SectionLabel, Seg, Tile } from './bits'
import { slugOf } from './repo-shell'
import { HandOff } from './hand-off'
import { WatchButton } from './watch-button'
import { LockButton, LockedBanner, ReactionBar } from './reactions'
import type { Repo } from '~/lib/model/data'
import { SavedViews } from './saved-views'
import type { Label, Milestone } from '@cobaltforge/sdk'
import { useCanWrite } from './file-editor'
import {
  AssigneesEditor,
  CloseButtons,
  LabelsButton,
  LabelsEditor,
  MilestoneEditor,
  MilestonesView,
  SubIssuesSection,
  labelTone,
} from './issue-tools'
import { Select, SelectItem } from '~/components/ui/select'
import { compact, latestStable } from '~/lib/model/data'
import { op, useOp, useOpMaybe, useWrite } from '~/lib/forge'
import { toMedia } from '~/lib/change'
import { EvidenceSection } from './evidence'
import { IssueHistory } from './issue-history'
import { Viewers, usePresence } from './presence'
import { useMe } from '~/lib/auth/accounts'
import { timeAgo } from '~/lib/repo'
import { ShareBar, TrendChart } from '~/components/charts'
import { Button } from '~/components/ui/button'
import { MarkdownBody } from './markdown'
import { field } from '~/components/ui/input'

type LabelColor = Label['color']

function useLabelColors(repo: Repo) {
  const labels = useOpMaybe('labels.list', {
    owner: repo.owner,
    repo: repo.name,
  })
  return React.useMemo(
    () => new Map(labels?.data.map((l) => [l.name, l.color]) ?? []),
    [labels],
  )
}

function Labels({
  labels,
  colors,
}: {
  labels: Array<string>
  colors: Map<string, LabelColor>
}) {
  return (
    <>
      {labels.map((l) => (
        <span
          key={l}
          className={cn(
            'rounded-full px-2 py-0.5 text-xs font-medium',
            labelTone[colors.get(l) ?? 'gray'],
          )}
        >
          {l}
        </span>
      ))}
    </>
  )
}

const ISSUES_PAGE = 50
const ANY = '*'

type IssueFilter = {
  state: 'open' | 'closed'
  label?: string
  assignee?: string
  milestone?: number | 'none'
  sort: 'newest' | 'oldest'
}

export function IssuesPage({
  repo,
  n,
  section,
}: {
  repo: Repo
  n?: number
  section?: string
}) {
  if (n !== undefined) return <IssueDetail key={n} repo={repo} n={n} />
  return <IssueList repo={repo} milestones={section === 'milestones'} />
}

function IssueList({ repo, milestones }: { repo: Repo; milestones: boolean }) {
  const at = { owner: repo.owner, repo: repo.name }
  const colors = useLabelColors(repo)
  const me = useMe()
  const canWrite = useCanWrite(repo)
  const navigate = useNavigate()
  const [filter, setFilter] = React.useState<IssueFilter>({
    state: 'open',
    sort: 'newest',
  })
  const [composing, setComposing] = React.useState(false)
  const labels = useOp('labels.list', at).data
  const allMilestones = useOp('milestones.list', { ...at, state: 'all' }).data
  const people = useOp('repos.contributors', at).data
  const go = (section: string | undefined) =>
    void navigate({
      to: '/$handle/$repo/$tab',
      params: { handle: repo.owner, repo: repo.name, tab: 'issues' },
      search: { section },
    })

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Issues or milestones"
          className="flex gap-1"
        >
          <Button
            variant={milestones ? 'ghost' : 'outline'}
            aria-pressed={!milestones}
            onClick={() => go(undefined)}
          >
            Issues
          </Button>
          <Button
            variant={milestones ? 'outline' : 'ghost'}
            aria-pressed={milestones}
            onClick={() => go('milestones')}
          >
            <FlagIcon /> Milestones
          </Button>
        </div>
        <span className="ml-auto flex gap-2">
          {canWrite && <LabelsButton repo={repo} />}
          {me && !milestones && (
            <Button variant="brand" onClick={() => setComposing((c) => !c)}>
              New issue
            </Button>
          )}
        </span>
      </div>

      {milestones ? (
        <MilestonesView
          repo={repo}
          canWrite={canWrite}
          onOpen={(m) => {
            setFilter({ state: 'open', sort: 'newest', milestone: m })
            go(undefined)
          }}
        />
      ) : (
        <>
          {composing && (
            <React.Suspense fallback={null}>
              <NewIssue
                repo={repo}
                canWrite={canWrite}
                onClose={() => setComposing(false)}
              />
            </React.Suspense>
          )}
          <div
            role="search"
            aria-label="Filter issues"
            className="mb-4 flex flex-wrap items-center gap-2"
          >
            <Seg
              value={filter.state}
              onChange={(state) => setFilter({ ...filter, state })}
              options={[
                ['open', 'Open'],
                ['closed', 'Closed'],
              ]}
            />
            <Select
              aria-label="Label"
              value={filter.label ?? ANY}
              onValueChange={(v) =>
                setFilter({ ...filter, label: v === ANY ? undefined : v })
              }
              className="w-40"
            >
              <SelectItem value={ANY}>Any label</SelectItem>
              {labels.map((l) => (
                <SelectItem key={l.id} value={l.name}>
                  {l.name}
                </SelectItem>
              ))}
            </Select>
            <Select
              aria-label="Assignee"
              value={filter.assignee ?? ANY}
              onValueChange={(v) =>
                setFilter({ ...filter, assignee: v === ANY ? undefined : v })
              }
              className="w-40"
            >
              <SelectItem value={ANY}>Anyone</SelectItem>
              {[
                ...new Set([
                  ...(me ? [me.handle] : []),
                  ...people.flatMap((p) => (p.handle ? [p.handle] : [])),
                ]),
              ].map((h) => (
                <SelectItem key={h} value={h}>
                  {h === me?.handle ? `${h} (you)` : h}
                </SelectItem>
              ))}
            </Select>
            <Select
              aria-label="Milestone"
              value={
                filter.milestone === undefined ? ANY : String(filter.milestone)
              }
              onValueChange={(v) =>
                setFilter({
                  ...filter,
                  milestone:
                    v === ANY ? undefined : v === 'none' ? 'none' : Number(v),
                })
              }
              className="w-44"
            >
              <SelectItem value={ANY}>Any milestone</SelectItem>
              <SelectItem value="none">No milestone</SelectItem>
              {allMilestones.map((m) => (
                <SelectItem key={m.id} value={String(m.number)}>
                  {m.title}
                </SelectItem>
              ))}
            </Select>
            <SavedViews
              scope="issues"
              repo={`${repo.owner}/${repo.name}`}
              current={{
                state: filter.state,
                label: filter.label ?? '',
                assignee: filter.assignee ?? '',
                milestone:
                  filter.milestone === undefined
                    ? ''
                    : String(filter.milestone),
                sort: filter.sort === 'newest' ? '' : filter.sort,
              }}
              onApply={(q) =>
                setFilter({
                  state: q.state === 'closed' ? 'closed' : 'open',
                  sort: q.sort === 'oldest' ? 'oldest' : 'newest',
                  ...(q.label ? { label: q.label } : {}),
                  ...(q.assignee ? { assignee: q.assignee } : {}),
                  ...(q.milestone
                    ? {
                        milestone:
                          q.milestone === 'none' ? 'none' : Number(q.milestone),
                      }
                    : {}),
                })
              }
            />
            <Select
              aria-label="Sort"
              value={filter.sort}
              onValueChange={(v) =>
                setFilter({
                  ...filter,
                  sort: v === 'oldest' ? 'oldest' : 'newest',
                })
              }
              className="w-32"
            >
              <SelectItem value="newest">Newest</SelectItem>
              <SelectItem value="oldest">Oldest</SelectItem>
            </Select>
          </div>
          <IssueRows
            repo={repo}
            filter={filter}
            colors={colors}
            milestones={allMilestones}
          />
        </>
      )}
    </>
  )
}

function IssueRows({
  repo,
  filter,
  colors,
  milestones,
}: {
  repo: Repo
  filter: IssueFilter
  colors: Map<string, LabelColor>
  milestones: Array<Milestone>
}) {
  const input = {
    owner: repo.owner,
    repo: repo.name,
    state: filter.state,
    sort: filter.sort,
    ...(filter.label ? { label: filter.label } : {}),
    ...(filter.assignee ? { assignee: filter.assignee } : {}),
    ...(filter.milestone === undefined ? {} : { milestone: filter.milestone }),
  }
  const pages = useInfiniteQuery({
    queryKey: ['cb', 'issues.list', input, 'pages'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      op('issues.list', {
        ...input,
        limit: ISSUES_PAGE,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (p) => p.next_cursor ?? undefined,
  })
  const titleOf = new Map(milestones.map((m) => [m.number, m.title]))
  if (pages.isPending)
    return <p className="text-sm text-muted-foreground">Loading issues…</p>
  if (pages.isError)
    return (
      <p role="alert" className="text-sm text-danger">
        {pages.error instanceof Error
          ? pages.error.message
          : 'The issues did not load.'}
      </p>
    )
  const shown = pages.data.pages.flatMap((p) => p.data)
  if (shown.length === 0)
    return (
      <EmptyState title="No issues here">
        Nothing matches these filters.
      </EmptyState>
    )
  return (
    <div className="space-y-3">
      <Panel className="divide-y overflow-hidden">
        {shown.map((i) => (
          <div
            key={i.number}
            className="relative flex gap-3 px-4 py-3 hover:bg-muted/40"
          >
            {i.state === 'open' ? (
              <WarningCircleIcon className="mt-0.5 size-4 shrink-0 text-success" />
            ) : (
              <CheckCircleIcon
                className={cn(
                  'mt-0.5 size-4 shrink-0',
                  i.closed_as === 'not_planned'
                    ? 'text-muted-foreground'
                    : 'text-merged',
                )}
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to="/$handle/$repo/$tab"
                  params={{
                    handle: repo.owner,
                    repo: repo.name,
                    tab: 'issues',
                  }}
                  search={{ n: i.number }}
                  className="row-link font-medium hover:underline"
                >
                  {i.title}
                </Link>
                <Labels labels={i.labels} colors={colors} />
              </div>
              <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                <span>
                  #{i.number} opened {timeAgo(i.created_at)} by{' '}
                  {shownHandle(i.author.handle)}
                </span>
                {i.milestone !== null && titleOf.has(i.milestone) && (
                  <span className="inline-flex items-center gap-1">
                    <FlagIcon className="size-3" />
                    {titleOf.get(i.milestone)}
                  </span>
                )}
                {i.assignees.length > 0 && (
                  <span>
                    assigned to {i.assignees.map((a) => a.handle).join(', ')}
                  </span>
                )}
                {i.sub_issues && (
                  <span className="tabular-nums">
                    {i.sub_issues.closed}/{i.sub_issues.total} sub-issues done
                  </span>
                )}
                {i.parent !== null && <span>sub-issue of #{i.parent}</span>}
              </p>
            </div>
            {i.comments > 0 && (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <ChatCircleIcon className="size-3.5" />
                {i.comments}
              </span>
            )}
          </div>
        ))}
      </Panel>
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

/** A new issue, from a template when the repository has some. */
function NewIssue({
  repo,
  canWrite,
  onClose,
}: {
  repo: Repo
  canWrite: boolean
  onClose: () => void
}) {
  const at = { owner: repo.owner, repo: repo.name }
  const templates = useOp('issues.templates', at).data
  const write = useWrite()
  const navigate = useNavigate()
  const [picked, setPicked] = React.useState<string | null>(
    templates.length ? null : '',
  )
  const [draft, setDraft] = React.useState({
    title: '',
    body: '',
    labels: [] as Array<string>,
    assignees: [] as Array<string>,
  })
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  if (picked === null)
    return (
      <Panel className="mb-4 space-y-3 p-4">
        <h3 className="text-sm font-medium">Start from a template</h3>
        <ul className="divide-y rounded-xl border">
          {templates.map((t) => (
            <li key={t.path} className="flex items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{t.name}</span>
                {t.about && (
                  <span className="block text-xs text-muted-foreground">
                    {t.about}
                  </span>
                )}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setDraft({
                    title: t.title,
                    body: t.body,
                    labels: t.labels,
                    assignees: t.assignees,
                  })
                  setPicked(t.path)
                }}
              >
                Use
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex justify-between gap-2">
          <Button variant="ghost" onClick={() => setPicked('')}>
            Blank issue
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </Panel>
    )
  async function submit() {
    setBusy(true)
    const r = await write('issues.create', {
      ...at,
      body: {
        title: draft.title.trim(),
        body: draft.body,
        // Labels and assignees are for people who can write; a template's
        // are left for a maintainer otherwise.
        ...(canWrite && draft.labels.length ? { labels: draft.labels } : {}),
        ...(canWrite && draft.assignees.length
          ? { assignees: draft.assignees }
          : {}),
      },
    })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    onClose()
    void navigate({
      to: '/$handle/$repo/$tab',
      params: { handle: repo.owner, repo: repo.name, tab: 'issues' },
      search: { n: r.data.number },
    })
  }
  return (
    <Panel className="mb-4 space-y-3 p-4">
      <label className="block space-y-2 text-sm">
        <span className="font-medium">Title</span>
        <input
          value={draft.title}
          onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          className={cn(field, 'h-9')}
          autoFocus
        />
      </label>
      <label className="block space-y-2 text-sm">
        <span className="font-medium">Description</span>
        <textarea
          value={draft.body}
          onChange={(e) => setDraft({ ...draft, body: e.target.value })}
          rows={8}
          className={cn(field, 'py-2')}
        />
      </label>
      {canWrite && (draft.labels.length > 0 || draft.assignees.length > 0) && (
        <p className="text-xs text-muted-foreground">
          {draft.labels.length > 0 && `Labels: ${draft.labels.join(', ')}. `}
          {draft.assignees.length > 0 &&
            `Assigned to ${draft.assignees.join(', ')}.`}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="brand"
          disabled={!draft.title.trim() || busy}
          onClick={() => void submit()}
        >
          Submit issue
        </Button>
      </div>
    </Panel>
  )
}

function IssueDetail({ repo, n }: { repo: Repo; n: number }) {
  const at = { owner: repo.owner, repo: repo.name, number: n }
  const issue = useOp('issues.get', at)
  const comments = useOp('comments.list', { ...at, limit: 200 }).data
  const evidence = useOp('issue_evidence.list', at).data
  const [attaching, setAttaching] = React.useState('')
  const colors = useLabelColors(repo)
  const me = useMe()
  const canClose = useCanWrite(repo)
  const labels = useOp('labels.list', {
    owner: repo.owner,
    repo: repo.name,
  }).data
  const milestones = useOp('milestones.list', {
    owner: repo.owner,
    repo: repo.name,
    state: 'all',
  }).data
  const milestone = milestones.find((m) => m.number === issue.milestone)
  const write = useWrite()
  const [text, setText] = React.useState('')
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)

  async function attach(file: File) {
    setError('')
    const types = [
      'image/png',
      'image/jpeg',
      'image/gif',
      'image/webp',
      'video/mp4',
      'video/webm',
    ] as const
    const type = types.find((t) => t === file.type)
    if (!type) return setError(`${file.name} is not an image or a video.`)
    const up = await write('uploads.create', {
      body: { filename: file.name, content_type: type, size: file.size },
    })
    if (up.error) return setError(up.error.message)
    const sent = await fetch(up.data.upload_url ?? '', {
      method: 'PUT',
      headers: { 'content-type': file.type },
      body: file,
    })
    if (!sent.ok) return setError(`${file.name} did not upload.`)
    const r = await write('issue_evidence.create', {
      ...at,
      body: {
        upload: up.data.id,
        kind: file.type.startsWith('video/') ? 'recording' : 'image',
        caption: text.trim().slice(0, 300) || file.name,
      },
    })
    if (r.error) setError(r.error.message)
  }

  async function run(go: () => Promise<{ error: { message: string } | null }>) {
    setBusy(true)
    setError('')
    const r = await go()
    setBusy(false)
    if (r.error) setError(r.error.message)
    return !r.error
  }

  const viewers = usePresence(
    'issue',
    { owner: repo.owner, repo: repo.name, number: String(n) },
    null,
    Boolean(me),
  )

  const thread = [
    {
      id: 'body',
      who: issue.author.handle,
      when: issue.created_at,
      text: issue.body,
    },
    ...comments.map((c) => ({
      id: c.id,
      who: c.author.handle,
      when: c.created_at,
      text: c.body,
    })),
  ].filter((c) => c.id !== 'body' || c.text)

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_260px]">
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">
              {issue.title}{' '}
              <span className="font-normal text-muted-foreground">
                #{issue.number}
              </span>
            </h2>
            <div className="mt-2 flex items-center gap-3 text-sm text-muted-foreground">
              <Chip
                tone={
                  issue.state === 'open'
                    ? 'success'
                    : issue.closed_as === 'completed' || !issue.closed_as
                      ? 'merged'
                      : 'muted'
                }
              >
                {issue.state === 'open'
                  ? 'Open'
                  : issue.closed_as === 'not_planned'
                    ? 'Closed as not planned'
                    : issue.closed_as === 'duplicate'
                      ? 'Closed as duplicate'
                      : 'Closed'}
              </Chip>
              {shownHandle(issue.author.handle)} opened this{' '}
              {timeAgo(issue.created_at)}
            </div>
            <div className="mt-2">
              <Viewers viewers={viewers} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            {issue.state === 'open' && (
              <HandOff
                repo={slugOf(repo)}
                subject={{
                  kind: 'issue',
                  ref: `#${issue.number}`,
                  title: issue.title,
                }}
              />
            )}
            <WatchButton
              owner={repo.owner}
              repo={repo.name}
              subject={`issue:${issue.number}`}
              size="sm"
              iconOnly
            />
            <LockButton
              at={{ owner: repo.owner, repo: repo.name }}
              kind="issue"
              number={issue.number}
              locked={issue.locked !== null}
            />
          </div>
        </div>
        <LockedBanner locked={issue.locked} />
        {!issue.body && (
          <ReactionBar
            at={{ owner: repo.owner, repo: repo.name }}
            subject={`issue:${issue.number}`}
          />
        )}
        {thread.map((c) => (
          <Panel key={c.id} className="overflow-hidden">
            <div className="flex items-center gap-2 border-b bg-muted/40 px-4 py-2 text-sm">
              <Tile name={c.who} round className="size-6 text-xs" />
              <b className="font-medium">{c.who}</b>
              <span className="text-muted-foreground">{timeAgo(c.when)}</span>
            </div>
            <div className="space-y-3 px-4 py-3">
              <MarkdownBody source={c.text} compact />
              <ReactionBar
                at={{ owner: repo.owner, repo: repo.name }}
                subject={
                  c.id === 'body'
                    ? `issue:${issue.number}`
                    : `issue:${issue.number}/comment:${c.id}`
                }
              />
            </div>
          </Panel>
        ))}
        <EvidenceSection title="What people saw" items={toMedia(evidence)} />
        <IssueHistory repo={repo} n={n} />
        {me ? (
          <Panel className="space-y-3 p-4">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              placeholder="Leave a comment"
              aria-label="Comment"
              className={cn(field, 'py-2')}
            />
            {error && <p className="text-sm text-danger">{error}</p>}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <label className="mr-auto inline-flex cursor-pointer items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
                <ImageIcon className="size-4" />
                {attaching || 'Attach an image or recording'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm"
                  aria-label="Attach an image or recording"
                  className="sr-only"
                  disabled={!!attaching}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (!file) return
                    setAttaching(`Uploading ${file.name}…`)
                    void attach(file).finally(() => setAttaching(''))
                  }}
                />
              </label>
              {canClose && (
                <CloseButtons
                  at={at}
                  issue={issue}
                  busy={busy}
                  run={(go) => void run(go)}
                />
              )}
              <Button
                variant="brand"
                disabled={!text.trim() || busy}
                onClick={() =>
                  void run(() =>
                    write('comments.create', {
                      ...at,
                      body: { body: text.trim() },
                    }),
                  ).then((ok) => ok && setText(''))
                }
              >
                Comment
              </Button>
            </div>
          </Panel>
        ) : (
          <Panel className="p-4 text-sm text-muted-foreground">
            <Link to="/sign-in" className="text-foreground underline">
              Sign in
            </Link>{' '}
            to comment.
          </Panel>
        )}
        <Link
          to="/$handle/$repo/$tab"
          params={{ handle: repo.owner, repo: repo.name, tab: 'issues' }}
          className="text-sm text-muted-foreground hover:underline"
        >
          Back to issues
        </Link>
      </div>
      <aside className="space-y-5 text-sm">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <SectionLabel>Labels</SectionLabel>
            {canClose && <LabelsEditor at={at} issue={issue} labels={labels} />}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {issue.labels.length ? (
              <Labels labels={issue.labels} colors={colors} />
            ) : (
              <span className="text-muted-foreground">None yet</span>
            )}
          </div>
        </div>
        <div className="space-y-2 border-t pt-4">
          <div className="flex items-center justify-between">
            <SectionLabel>Assignees</SectionLabel>
            {canClose && (
              <React.Suspense fallback={null}>
                <AssigneesEditor repo={repo} at={at} issue={issue} />
              </React.Suspense>
            )}
          </div>
          {issue.assignees.length ? (
            issue.assignees.map((a) => (
              <div key={a.id} className="flex items-center gap-2">
                <Tile name={a.handle} round className="size-6 text-xs" />
                {a.handle}
              </div>
            ))
          ) : (
            <span className="text-muted-foreground">No one yet</span>
          )}
        </div>
        <div className="space-y-2 border-t pt-4">
          <div className="flex items-center justify-between">
            <SectionLabel>Milestone</SectionLabel>
            {canClose && (
              <MilestoneEditor at={at} issue={issue} milestones={milestones} />
            )}
          </div>
          {milestone ? (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <FlagIcon className="size-3.5 text-muted-foreground" />
                {milestone.title}
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                {milestone.closed_issues} of{' '}
                {milestone.open_issues + milestone.closed_issues} closed
              </p>
            </div>
          ) : (
            <span className="text-muted-foreground">None</span>
          )}
        </div>
        <SubIssuesSection at={at} issue={issue} canWrite={canClose} />
      </aside>
    </div>
  )
}

export function InsightsPage({ repo }: { repo: Repo }) {
  const at = { owner: repo.owner, repo: repo.name }
  const ins = useOp('repos.insights', at)
  const people = useOp('repos.contributors', at).data.slice(0, 8)
  const release = latestStable(repo)
  const topCommits = Math.max(1, ...people.map((c) => c.commits))
  // Both series end today, oldest first: name each point by its date.
  const day = (back: number) =>
    new Date(Date.now() - back * 86_400_000).toLocaleDateString('en', {
      month: 'short',
      day: 'numeric',
    })
  const daily = ins.downloads.daily.map((value, i, all) => ({
    label: day(all.length - 1 - i),
    value,
  }))
  const weekly = ins.commits.by_week.map((value, i, all) => ({
    // Rolling 7-day windows that end now: named by the day each ends.
    label: day((all.length - 1 - i) * 7),
    value,
  }))
  const quiet = (xs: Array<{ value: number }>) => xs.every((x) => x.value === 0)
  const byModel = ins.commits.by_model.map((m) => ({
    name: m.model ?? 'No model declared',
    value: m.count,
  }))
  return (
    <>
      <div className="space-y-10">
        <dl className="grid grid-cols-2 gap-6 lg:grid-cols-4">
          {[
            ['Stars', compact(ins.stars.total), `+${ins.stars.today} today`],
            [
              'Downloads',
              compact(ins.downloads.total),
              `${compact(ins.downloads.daily.reduce((a, b) => a + b, 0))} in 30 days`,
            ],
            [
              'Contributors',
              String(ins.contributors),
              `${ins.commits.total} commits`,
            ],
            [
              'Open issues',
              String(ins.issues.open),
              `${ins.changes.open} ${ins.changes.open === 1 ? 'change' : 'changes'} open`,
            ],
          ].map(([k, v, sub]) => (
            <div key={k}>
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="text-2xl font-semibold tracking-tight tabular-nums">
                {v}
              </dd>
              <dd className="text-xs text-muted-foreground">{sub}</dd>
            </div>
          ))}
        </dl>

        <section className="space-y-3">
          <h2 className="text-sm font-medium">Downloads per day</h2>
          {quiet(daily) ? (
            <p className="text-sm text-muted-foreground">
              No downloads in the last 30 days.
            </p>
          ) : (
            <Panel className="h-56 p-3">
              <TrendChart
                data={daily}
                unit="Downloads"
                whole
                className="h-full"
              />
            </Panel>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-medium">
            Commits per week, and the models they were written with
          </h2>
          <p className="text-xs text-muted-foreground">
            Each point is the 7 days up to its date.
          </p>
          {quiet(weekly) ? (
            <p className="text-sm text-muted-foreground">
              No commits in the last 26 weeks.
            </p>
          ) : (
            <Panel className="h-56 p-3">
              <TrendChart
                data={weekly}
                unit="Commits"
                whole
                className="h-full"
              />
            </Panel>
          )}
          <ShareBar className="max-w-md" data={byModel} />
        </section>

        <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
          <section className="space-y-3">
            <h2 className="text-sm font-medium">Downloads by platform</h2>
            {release ? (
              <ShareBar
                data={release.assets.map((a) => ({
                  name: `${a.platform} ${a.arch}`,
                  value: a.downloads,
                }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                Publish a release to see platform data.
              </p>
            )}
          </section>
          <section className="space-y-3">
            <h2 className="text-sm font-medium">Contributors</h2>
            <ul className="space-y-3">
              {people.map((c) => (
                <li key={c.email} className="flex items-center gap-3 text-sm">
                  <Tile name={c.name} round className="size-7 text-xs" />
                  <span className="w-28 truncate font-medium">{c.name}</span>
                  <span
                    className="h-1.5 rounded-full bg-foreground/70"
                    style={{ width: `${(c.commits / topCommits) * 55}%` }}
                  />
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                    {c.commits}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  )
}

export { SwitchRow as Toggle } from '~/components/ui/switch'
