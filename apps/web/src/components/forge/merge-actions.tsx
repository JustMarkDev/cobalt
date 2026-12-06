import * as React from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowCounterClockwiseIcon,
  GitMergeIcon,
  QueueIcon,
  WarningIcon,
} from '@phosphor-icons/react'
import type { Change, ChangeConflicts } from '@cobaltforge/sdk'
import { Chip } from './bits'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { op, useOpMaybe, useWrite } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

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
        <div className="flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2">
          <span className="text-sm">
            This change conflicts with {api.base}.
          </span>
          {canWrite && !api.head_repo ? (
            <Button size="sm" onClick={() => setResolving(true)}>
              Resolve conflicts
            </Button>
          ) : (
            <span className="text-sm text-muted-foreground">
              {api.head_repo
                ? `Resolve them in ${api.head_repo} and push.`
                : 'Someone who can write here resolves them.'}
            </span>
          )}
        </div>
      )}

      {am ? <AutoMergeState at={at} api={api} /> : null}

      {canWrite && open && !stacked && (
        <div className="flex flex-wrap gap-2">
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
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void setMode('auto')}
              >
                <GitMergeIcon className="size-4" />
                Land when ready
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void setMode('queue')}
              >
                <QueueIcon className="size-4" />
                Add to the {api.base} queue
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
          onClose={() => setResolving(false)}
        />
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
  return (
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
  )
}

const OURS = /^<{7} [^\n]*\n([\s\S]*?)^={7}\n([\s\S]*?)^>{7} [^\n]*\n/gm

/** One side of every conflict block, the rest kept as merged. */
const take = (merged: string, side: 'base' | 'change') =>
  merged.replace(OURS, (_, base: string, change: string) =>
    side === 'base' ? base : change,
  )

const markers = (text: string) => /^<{7} |^={7}$|^>{7} /m.test(text)

/**
 * The conflicts of a change, file by file: start from git's merge with its
 * markers, take a side, or edit by hand; every file is sent together.
 */
function ConflictEditor({
  at,
  base,
  onClose,
}: {
  at: At
  base: string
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
    setFiles(
      Object.fromEntries(
        data.files.map((f) => [
          f.path,
          f.kind === 'content' ? f.merged : (f.change ?? f.base),
        ]),
      ),
    )
  }, [data])

  const left = data
    ? data.files.filter((f) => {
        const v = files[f.path] as string | null | undefined
        return typeof v === 'string' && markers(v)
      })
    : []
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
      description={`Each file both this change and ${base} edited. The result is one commit on top of ${base}, the next patch set; approvals do not carry over.`}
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
        <div className="space-y-5">
          {data.merged_cleanly > 0 && (
            <p className="text-xs text-muted-foreground">
              {data.merged_cleanly} other file
              {data.merged_cleanly === 1 ? '' : 's'} edited on both sides merge
              by themselves.
            </p>
          )}
          {data.files.map((f) => (
            <section key={f.path} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-mono text-sm">{f.path}</h4>
                <div className="flex gap-1">
                  {f.kind === 'content' && f.merged !== null ? (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setFiles((x) => ({
                            ...x,
                            [f.path]: take(f.merged!, 'base'),
                          }))
                        }
                      >
                        Take {base}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setFiles((x) => ({
                            ...x,
                            [f.path]: take(f.merged!, 'change'),
                          }))
                        }
                      >
                        Take this change
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setFiles((x) => ({ ...x, [f.path]: f.merged }))
                        }
                      >
                        Start over
                      </Button>
                    </>
                  ) : null}
                  {f.kind === 'delete' && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setFiles((x) => ({
                            ...x,
                            [f.path]: f.base ?? f.change,
                          }))
                        }
                      >
                        Keep the file
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setFiles((x) => ({ ...x, [f.path]: null }))
                        }
                      >
                        Delete it
                      </Button>
                    </>
                  )}
                </div>
              </div>
              {f.kind === 'binary' ? (
                <p className="text-sm text-muted-foreground">
                  A binary file changed on both sides: rebase and push instead.
                </p>
              ) : files[f.path] === null ? (
                <p className="rounded-xl border border-dashed px-3 py-2 text-sm text-muted-foreground">
                  Deleted in the result.
                </p>
              ) : (
                <textarea
                  aria-label={`Resolved ${f.path}`}
                  value={files[f.path] ?? ''}
                  onChange={(e) =>
                    setFiles((x) => ({ ...x, [f.path]: e.target.value }))
                  }
                  spellCheck={false}
                  rows={Math.min(
                    24,
                    (files[f.path] ?? '').split('\n').length + 1,
                  )}
                  className="w-full rounded-xl border bg-background p-3 font-mono text-xs leading-relaxed focus-ring"
                />
              )}
              {f.kind === 'delete' && (
                <p className="text-xs text-muted-foreground">
                  {f.base === null
                    ? `${base} deleted it; this change edited it.`
                    : `This change deletes it; ${base} edited it.`}
                </p>
              )}
            </section>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              disabled={
                busy ||
                left.length > 0 ||
                data.files.some((f) => f.kind === 'binary')
              }
              onClick={() => void save()}
            >
              Commit the resolution
            </Button>
            {left.length > 0 && (
              <span className="text-sm text-muted-foreground">
                Conflict markers are still in{' '}
                {left.map((f) => f.path).join(', ')}.
              </span>
            )}
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
        </div>
      )}
    </Modal>
  )
}
