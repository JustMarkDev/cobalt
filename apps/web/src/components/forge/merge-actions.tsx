import * as React from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowCounterClockwiseIcon,
  GitMergeIcon,
  QueueIcon,
  RobotIcon,
  WarningIcon,
} from '@phosphor-icons/react'
import { File, UnresolvedFile } from '@pierre/diffs/react'
import { cn } from 'cn'
import type { Change, ChangeConflicts, MergeQueue } from '@cobaltforge/sdk'
import { Chip } from './bits'
import { EditingProvider, useEditorFactory } from './diff-editing'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { op, useOpMaybe, useWrite } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'
import { codeTheme, reachableCode, useCodeOverflow } from '~/lib/highlight'
import { useIsDark } from '~/lib/theme'
import { blocks, problemsOf, resolveAll, resolveBlock } from '~/lib/conflicts'
import type { Problem, Side } from '~/lib/conflicts'

type At = { owner: string; repo: string; number: string }

/**
 * What lands this change besides the Land button: by itself once it can,
 * in turn in its base's queue, or not at all until conflicts are resolved.
 * A landed change can be reverted from here.
 */
export function MergeActions({
  at,
  api,
  canWrite,
  conflicted,
}: {
  at: At
  api: Change
  canWrite: boolean
  /** The landability says it does not merge into its base. */
  conflicted: boolean
}) {
  const write = useWrite()
  const navigate = useNavigate()
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [resolving, setResolving] = React.useState(false)
  const am = api.auto_merge
  const open = api.state === 'open'
  const stacked = api.stack !== null

  const act = async (
    run: () => Promise<{ error: { message: string } | null }>,
  ) => {
    setBusy(true)
    setError('')
    const r = await run()
    setBusy(false)
    if (r.error) setError(r.error.message)
  }
  const setMode = (mode: 'auto' | 'queue') =>
    act(() =>
      write(
        mode === 'auto' ? 'changes.auto_merge.set' : 'changes.queue.join',
        at,
      ),
    )
  const stop = () =>
    act(() =>
      write(
        am?.mode === 'queue'
          ? 'changes.queue.leave'
          : 'changes.auto_merge.cancel',
        at,
      ),
    )
  const revert = async () => {
    setBusy(true)
    setError('')
    const r = await write('changes.revert', { ...at, body: {} })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    void navigate({
      to: '/$handle/$repo/changes/$n',
      params: {
        handle: at.owner,
        repo: at.repo,
        n: String(r.data.number),
      },
    })
  }

  if (api.state === 'landed')
    return canWrite ? (
      <div className="space-y-2">
        <Button variant="outline" disabled={busy} onClick={() => void revert()}>
          <ArrowCounterClockwiseIcon className="size-4" />
          Revert
        </Button>
        <p className="text-xs text-muted-foreground">
          Opens a change that puts back what this one replaced, merged with what
          moved since. It goes through the policy like any other.
        </p>
        {error && <p className="text-sm text-danger">{error}</p>}
      </div>
    ) : null

  if (api.state !== 'open' && api.state !== 'draft') return null

  return (
    <div className="space-y-3">
      {api.land_failed && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
        >
          <WarningIcon className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            Marked landed {timeAgo(api.land_failed.at)}, but it could not be
            merged: {api.land_failed.reason}
          </span>
        </p>
      )}

      {api.left_queue && !am && (
        <p
          role="status"
          className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm"
        >
          <WarningIcon className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            Taken out of the queue {timeAgo(api.left_queue.at)}:{' '}
            {api.left_queue.reason}
          </span>
        </p>
      )}

      {conflicted && (
        <ConflictBox
          at={at}
          api={api}
          canWrite={canWrite}
          onResolve={() => setResolving(true)}
        />
      )}

      {am ? <AutoMergeState at={at} api={api} /> : null}

      {canWrite && open && !stacked && (
        <div className="-ml-3 flex flex-wrap gap-1">
          {am ? (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void stop()}
            >
              {am.mode === 'queue'
                ? 'Leave the queue'
                : 'Stop landing by itself'}
            </Button>
          ) : (
            <>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void setMode('auto')}
              >
                <GitMergeIcon className="size-4" />
                Land when ready
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                title={`${api.base} queue`}
                onClick={() => void setMode('queue')}
              >
                <QueueIcon className="size-4" />
                Add to queue
              </Button>
            </>
          )}
        </div>
      )}
      {canWrite && api.state === 'draft' && (
        <p className="text-xs text-muted-foreground">
          A draft cannot land by itself or join the queue: mark it ready first.
        </p>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}

      {resolving && (
        <ConflictEditor
          at={at}
          base={api.base}
          branch={api.branch}
          onClose={() => setResolving(false)}
        />
      )}
    </div>
  )
}

/**
 * The change does not merge into its base: resolve it here, or let your
 * agent do it (a hand-off: it reads the conflicts and sends the files).
 */
function ConflictBox({
  at,
  api,
  canWrite,
  onResolve,
}: {
  at: At
  api: Change
  canWrite: boolean
  onResolve: () => void
}) {
  const write = useWrite()
  const [sent, setSent] = React.useState<
    | { state: 'idle' | 'sending' }
    | { state: 'sent'; agent: boolean }
    | { state: 'failed'; message: string }
  >({ state: 'idle' })
  const handOff = () => {
    setSent({ state: 'sending' })
    void write('handoffs.start', {
      owner: at.owner,
      repo: at.repo,
      body: { subject: `conflicts:${api.number}`, to: 't3' },
    }).then((r) =>
      setSent(
        r.error
          ? { state: 'failed', message: r.error.message }
          : { state: 'sent', agent: r.data.agent },
      ),
    )
  }
  return (
    <div className="space-y-2 rounded-xl border border-warning/40 bg-warning/5 px-3 py-2.5">
      <p className="flex items-center gap-2 text-sm">
        <WarningIcon className="size-4 shrink-0 text-warning" />
        This change conflicts with {api.base}.
      </p>
      {api.head_repo ? (
        <p className="text-sm text-muted-foreground">
          Resolve them in {api.head_repo} and push.
        </p>
      ) : canWrite ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={onResolve}>
              Resolve
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={sent.state === 'sending' || sent.state === 'sent'}
              onClick={handOff}
            >
              <RobotIcon className="size-4" />
              {sent.state === 'sent'
                ? 'Handed to your agent'
                : 'Let your agent resolve it'}
            </Button>
          </div>
          {sent.state === 'sent' &&
            (sent.agent ? (
              <p className="text-xs text-muted-foreground">
                Your agent reads the conflicts, fixes the files and sends them
                back as the next patch set.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Queued, but no agent takes hand-offs yet. Once, on the machine
                with T3 Code:{' '}
                <code className="font-mono">
                  cb runner register my-mac --labels t3
                </code>
                , then <code className="font-mono">cb runner start</code>.
              </p>
            ))}
          {sent.state === 'failed' && (
            <p className="text-xs text-danger">{sent.message}</p>
          )}
          {sent.state === 'idle' && api.auto_merge && (
            <p className="text-xs text-muted-foreground">
              Set to land: if {api.auto_merge.by} has an agent, it gets these
              conflicts by itself.
            </p>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Someone who can write here resolves them.
        </p>
      )}
    </div>
  )
}

function AutoMergeState({ at, api }: { at: At; api: Change }) {
  const am = api.auto_merge!
  const queue = useOpMaybe(
    'queues.get',
    { owner: at.owner, repo: at.repo, base: api.base },
    am.mode === 'queue',
  )
  const entries = queue?.data ?? []
  const place = entries.findIndex((e) => e.change === api.number)
  const t = place >= 0 ? entries[place].together : null
  return (
    <>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Chip tone="info">
          {am.mode === 'queue' ? 'In the queue' : 'Lands when ready'}
        </Chip>
        <span className="text-muted-foreground">
          {am.mode === 'queue'
            ? place >= 0
              ? place === 0
                ? `First on ${api.base}: it lands as soon as everything holds.`
                : `${place + 1} of ${entries.length} on ${api.base}: it lands after #${entries[place - 1].change}.`
              : `Waiting on ${api.base}.`
            : 'It lands by itself as soon as everything above holds.'}{' '}
          Set by {am.by} {timeAgo(am.since)}; it lands under their account.
        </span>
      </p>
      {t && <TogetherLine t={t} base={api.base} />}
    </>
  )
}

type Together = NonNullable<MergeQueue['data'][number]['together']>

function TogetherLine({ t, base }: { t: Together; base: string }) {
  const onto = t.ahead.length
    ? `${base} with ${t.ahead.map((n) => `#${n}`).join(', ')}`
    : base
  const text =
    t.state === 'conflict' || t.state === 'untestable'
      ? (t.reason ?? `It cannot be merged onto ${onto}.`)
      : t.state === 'pass'
        ? `Its checks passed merged onto ${onto}.`
        : t.state === 'fail'
          ? `${t.failed.join(', ')} failed merged onto ${onto}.`
          : `Testing merged onto ${onto}${t.waiting.length ? `: waiting for ${t.waiting.join(', ')}` : ''}.`
  return (
    <p className="text-sm text-muted-foreground">
      {text}{' '}
      {t.sha && (
        <span className="font-mono text-xs">
          {t.branch} @ {t.sha.slice(0, 7)}
        </span>
      )}
    </p>
  )
}

/** The text a file starts from in the editor: git's merge, or the side that kept it. */
const startOf = (f: ChangeConflicts['files'][number]) =>
  f.kind === 'content' ? f.merged : (f.change ?? f.base)

/**
 * The conflicts of a change, file by file, highlighted: each conflict
 * offers its two sides, or both; a resolved file can be edited by hand.
 * Problems (markers left, broken syntax) are marked on their lines.
 */
function ConflictEditor({
  at,
  base,
  branch,
  onClose,
}: {
  at: At
  base: string
  branch: string
  onClose: () => void
}) {
  const write = useWrite()
  const found = useQuery({
    queryKey: ['cb', 'changes.conflicts.get', at],
    queryFn: () => op('changes.conflicts.get', at),
    retry: false,
  })
  const [files, setFiles] = React.useState<Record<string, string | null>>({})
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const data: ChangeConflicts | undefined = found.data
  React.useEffect(() => {
    if (!data) return
    setFiles(Object.fromEntries(data.files.map((f) => [f.path, startOf(f)])))
  }, [data])
  const set = (path: string, text: string | null) =>
    setFiles((x) => ({ ...x, [path]: text }))

  const textual = data?.files.filter((f) => f.kind !== 'binary') ?? []
  const problems = Object.fromEntries(
    textual.map((f) => {
      const v = files[f.path] as string | null | undefined
      return [f.path, typeof v === 'string' ? problemsOf(f.path, v) : []]
    }),
  )
  const unresolved = textual.filter((f) =>
    problems[f.path].some((p) => p.level === 'error'),
  )
  const binary = data?.files.some((f) => f.kind === 'binary') ?? false
  const everywhere = (side: Side) =>
    setFiles((x) => {
      const out = { ...x }
      for (const f of textual) {
        const v = out[f.path]
        if (typeof v === 'string') out[f.path] = resolveAll(v, side)
      }
      return out
    })
  const save = async () => {
    if (!data) return
    setBusy(true)
    setError('')
    const r = await write('changes.conflicts.resolve', {
      ...at,
      body: { expected_head: data.head_sha, files },
    })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Resolve conflicts"
      description={`Pick a side for each conflict, or edit by hand. The result is one commit on top of ${base}: the next patch set.`}
      wide
    >
      {found.isPending && (
        <p className="text-sm text-muted-foreground">Merging…</p>
      )}
      {found.isError && (
        <p role="alert" className="text-sm text-danger">
          {found.error.message}
        </p>
      )}
      {data && data.files.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Nothing conflicts any more.
        </p>
      )}
      {data && data.files.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto text-sm text-muted-foreground">
              {unresolved.length === 0
                ? 'Every file is resolved.'
                : `${unresolved.length} of ${data.files.length} file${data.files.length === 1 ? '' : 's'} still to resolve.`}
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => everywhere('base')}
            >
              Keep {base} everywhere
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => everywhere('change')}
            >
              Keep this change everywhere
            </Button>
          </div>
          {data.files.map((f) => (
            <ConflictFile
              key={f.path}
              f={f}
              base={base}
              branch={branch}
              text={files[f.path] as string | null | undefined}
              problems={problems[f.path] ?? []}
              onChange={(t) => set(f.path, t)}
            />
          ))}
          {data.merged_cleanly > 0 && (
            <p className="text-xs text-muted-foreground">
              {data.merged_cleanly} other file
              {data.merged_cleanly === 1 ? '' : 's'} changed on both sides merge
              {data.merged_cleanly === 1 ? 's' : ''} by{' '}
              {data.merged_cleanly === 1 ? 'itself' : 'themselves'}.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="brand"
              disabled={busy || unresolved.length > 0 || binary}
              onClick={() => void save()}
            >
              {busy ? 'Committing' : 'Commit the resolution'}
            </Button>
            {binary && (
              <span className="text-sm text-muted-foreground">
                A binary file changed on both sides: rebase and push instead.
              </span>
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}

function ConflictFile({
  f,
  base,
  branch,
  text,
  problems,
  onChange,
}: {
  f: ChangeConflicts['files'][number]
  base: string
  branch: string
  text: string | null | undefined
  problems: Array<Problem>
  onChange: (text: string | null) => void
}) {
  const dark = useIsDark()
  const overflow = useCodeOverflow()
  const [editing, setEditing] = React.useState(false)
  const factory = useEditorFactory(editing)
  const left = typeof text === 'string' ? blocks(text).length : 0
  const errors = problems.filter((p) => p.level === 'error').length
  const options = {
    theme: codeTheme(dark),
    overflow,
    disableFileHeader: true,
    onPostRender: reachableCode,
  }

  let body: React.ReactNode
  if (f.kind === 'binary')
    body = (
      <p className="px-4 py-3 text-sm text-muted-foreground">
        A binary file changed on both sides; it cannot be merged here.
      </p>
    )
  else if (text === null)
    body = (
      <p className="px-4 py-3 text-sm text-muted-foreground">
        Deleted in the result.
      </p>
    )
  else if (text === undefined) body = null
  else if (left > 0 && !editing)
    body = (
      <UnresolvedFile
        key={text}
        file={{ name: f.path, contents: text }}
        options={{ ...options, mergeConflictActionsType: 'none' }}
        renderMergeConflictUtility={(action) => (
          <span className="flex flex-wrap gap-1 px-2 py-1">
            {(
              [
                ['base', `Keep ${base}`],
                ['change', 'Keep this change'],
                ['both', 'Keep both'],
              ] as const
            ).map(([side, label]) => (
              <button
                key={side}
                type="button"
                onClick={() =>
                  onChange(resolveBlock(text, action.conflictIndex, side))
                }
                className="rounded-md border bg-card px-2 py-0.5 font-sans text-xs hover:bg-muted focus-ring"
              >
                {label}
              </button>
            ))}
          </span>
        )}
      />
    )
  else
    body = (
      <EditingProvider factory={factory}>
        <File
          file={{
            name: f.path,
            contents: text,
            cacheKey: `${f.path}:${text.length}:${hashOf(text)}`,
          }}
          options={options}
          lineAnnotations={problems.map((p) => ({
            lineNumber: p.line,
            metadata: p,
          }))}
          renderAnnotation={(a) => (
            <p
              className={cn(
                'flex items-center gap-2 px-3 py-1 font-sans text-xs',
                a.metadata.level === 'error'
                  ? 'bg-danger/10 text-danger'
                  : 'bg-warning/10 text-warning',
              )}
            >
              <WarningIcon className="size-3.5 shrink-0" />
              {a.metadata.message}
            </p>
          )}
          edit={editing && Boolean(factory)}
          editStateKey={`conflict:${f.path}`}
          onEditComplete={(e) => {
            if (e.file.contents !== text) onChange(e.file.contents)
            return 'accept'
          }}
        />
      </EditingProvider>
    )

  return (
    <section className="pierre surface overflow-hidden rounded-2xl border bg-card">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <h4 className="mr-auto font-mono text-sm">{f.path}</h4>
        {f.kind !== 'binary' && (
          <Chip tone={errors ? 'warning' : 'success'}>
            {text === null
              ? 'deleted'
              : left > 0
                ? `${left} conflict${left === 1 ? '' : 's'}`
                : errors
                  ? `${errors} problem${errors === 1 ? '' : 's'}`
                  : 'resolved'}
          </Chip>
        )}
        {f.kind === 'delete' && (
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onChange(f.base ?? f.change)}
            >
              Keep the file
            </Button>
            <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
              Delete it
            </Button>
          </>
        )}
        {typeof text === 'string' && (
          <Button
            size="sm"
            variant={editing ? 'outline' : 'ghost'}
            onClick={() => setEditing((e) => !e)}
          >
            {editing ? 'Done editing' : 'Edit by hand'}
          </Button>
        )}
        {f.kind === 'content' && text !== startOf(f) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setEditing(false)
              onChange(startOf(f))
            }}
          >
            Start over
          </Button>
        )}
      </header>
      {f.kind === 'delete' && (
        <p className="border-b px-4 py-1.5 text-xs text-muted-foreground">
          {f.base === null
            ? `${base} deleted it; ${branch} edited it.`
            : `${branch} deletes it; ${base} edited it.`}
        </p>
      )}
      {body}
    </section>
  )
}

/** A short fingerprint, so the viewer re-renders when the text changes. */
function hashOf(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++)
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}
