import * as React from 'react'
import { useNavigate } from '@tanstack/react-router'
import { TrashIcon } from '@phosphor-icons/react'
import { cn } from 'cn'
import { MarkdownBody } from './markdown'
import type { Repo } from '~/lib/model/data'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { Field, Input, Textarea } from '~/components/ui/input'
import { Segmented } from '~/components/ui/tabs'
import { useMe } from '~/lib/auth/accounts'
import { useOp, useOpMaybe, useWrite } from '~/lib/forge'

const isMarkdown = (path: string) => /\.(md|markdown|mdx)$/i.test(path)

/** Whether the signed-in person may commit here; false while it loads. */
export function useCanWrite(repo: Repo) {
  return (
    useOpMaybe('repos.permission', { owner: repo.owner, repo: repo.name })
      ?.write ?? false
  )
}

function suggestBranch(handle: string | undefined) {
  const stamp = Date.now().toString(36).slice(-4)
  return `${handle ?? 'web'}/edit-${stamp}`
}

type Target =
  | { mode: 'direct' }
  | { mode: 'branch'; name: string; change: boolean }

/** Where the commit goes: straight onto the branch, or onto a new one. */
function TargetPicker({
  branch,
  target,
  onChange,
}: {
  branch: string
  target: Target
  onChange: (t: Target) => void
}) {
  const me = useMe()
  const [name, setName] = React.useState(
    target.mode === 'branch' ? target.name : suggestBranch(me?.handle),
  )
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-medium">Where it goes</legend>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="radio"
          name="target"
          checked={target.mode === 'direct'}
          onChange={() => onChange({ mode: 'direct' })}
          className="mt-0.5 size-4 accent-brand"
        />
        <span>
          Commit directly to <code className="font-mono text-xs">{branch}</code>
        </span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="radio"
          name="target"
          checked={target.mode === 'branch'}
          onChange={() => onChange({ mode: 'branch', name, change: true })}
          className="mt-0.5 size-4 accent-brand"
        />
        <span>Commit to a new branch</span>
      </label>
      {target.mode === 'branch' && (
        <div className="ml-6 space-y-2">
          <Input
            aria-label="New branch name"
            value={name}
            maxLength={200}
            onChange={(e) => {
              setName(e.target.value)
              onChange({ ...target, name: e.target.value })
            }}
            className="font-mono text-xs"
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={target.change}
              onChange={(e) =>
                onChange({ ...target, change: e.target.checked })
              }
              className="size-4 accent-brand"
            />
            Open a change into{' '}
            <code className="font-mono text-xs">{branch}</code>
          </label>
        </div>
      )}
    </fieldset>
  )
}

function useCommit(repo: Repo, branch: string) {
  const write = useWrite()
  const navigate = useNavigate()
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const commit = async (a: {
    path: string
    content: string | null
    message: string
    base: string
    target: Target
  }) => {
    setBusy(true)
    setError(null)
    const onBranch = a.target.mode === 'branch' ? a.target.name.trim() : branch
    const r = await write('files.put', {
      owner: repo.owner,
      repo: repo.name,
      body: {
        path: a.path,
        content: a.content,
        message: a.message,
        branch: onBranch,
        base_sha: a.base,
        ...(a.target.mode === 'branch'
          ? {
              from: branch,
              ...(a.target.change ? { open_change: {} } : {}),
            }
          : {}),
      },
    })
    setBusy(false)
    if (r.error) {
      setError(
        r.error.code === 'stale_base'
          ? `${r.error.message} Someone committed to it after you opened this file. Copy your text, reload the file and apply it again.`
          : r.error.message,
      )
      return false
    }
    const params = { handle: repo.owner, repo: repo.name }
    if (r.data.change)
      void navigate({
        to: '/$handle/$repo/$tab',
        params: { ...params, tab: 'changes' },
        search: { n: r.data.change.number },
      })
    else
      void navigate({
        to: '/$handle/$repo/$tab',
        params: { ...params, tab: 'code' },
        search: {
          path:
            a.content === null
              ? a.path.split('/').slice(0, -1).join('/') || undefined
              : a.path,
          ref: onBranch === repo.defaultBranch ? undefined : onBranch,
        },
      })
    return true
  }
  return { commit, busy, error }
}

/**
 * Edit a file, or write a new one, in the browser. The commit is made on
 * top of the commit the file was read at; if the branch moved meanwhile the
 * API refuses it and says so.
 */
export function FileEditor({
  repo,
  path,
  gitRef,
  mode,
}: {
  repo: Repo
  path: string
  gitRef?: string
  mode: 'edit' | 'new'
}) {
  const at = { owner: repo.owner, repo: repo.name }
  const branch = gitRef ?? repo.defaultBranch
  const head = useOp('git.commits', { ...at, ref: branch, limit: 1 }).data.at(0)
  const blob = useOpMaybe(
    'git.blob',
    { ...at, path, ref: head?.sha ?? branch },
    mode === 'edit' && !!head,
  )
  const navigate = useNavigate()
  const canWrite = useCanWrite(repo)
  const [name, setName] = React.useState(
    mode === 'new' && path ? `${path}/` : '',
  )
  const file = mode === 'edit' ? path : name.trim()
  const original =
    mode === 'edit' && blob?.encoding === 'utf-8' ? blob.content : ''
  const [text, setText] = React.useState<string | null>(null)
  const content = text ?? original
  const [show, setShow] = React.useState<'write' | 'preview'>('write')
  const [message, setMessage] = React.useState('')
  const [target, setTarget] = React.useState<Target>({ mode: 'direct' })
  const { commit, busy, error } = useCommit(repo, branch)
  const back = () =>
    void navigate({
      to: '/$handle/$repo/$tab',
      params: { handle: repo.owner, repo: repo.name, tab: 'code' },
      search: { path: path || undefined, ref: gitRef },
    })

  if (!head)
    return (
      <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        The branch {branch} has no commits to edit on.
      </p>
    )
  if (mode === 'edit' && blob === undefined)
    return <p className="py-10 text-sm text-muted-foreground">Loading…</p>
  if (mode === 'edit' && (!blob || blob.encoding !== 'utf-8'))
    return (
      <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        {!blob
          ? `There is no ${path} on ${branch}.`
          : 'This is a binary file. Edit it with git.'}
      </p>
    )
  if (!canWrite)
    return (
      <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        You can read this repository but not commit to it.
      </p>
    )
  const verb = mode === 'edit' ? 'Update' : 'Create'
  const fallback = `${verb} ${file.split('/').at(-1) || 'file'}`
  const unchanged = mode === 'edit' && content === original
  return (
    <form
      aria-label={mode === 'edit' ? `Edit ${path}` : 'New file'}
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!file || file.endsWith('/')) return
        if (target.mode === 'branch' && !target.name.trim()) return
        void commit({
          path: file,
          content,
          message: message.trim() || fallback,
          base: head.sha,
          target,
        })
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">
          {mode === 'edit' ? (
            <>
              Edit <span className="font-mono text-base">{path}</span>
            </>
          ) : (
            'New file'
          )}
        </h1>
        <span className="text-sm text-muted-foreground">
          on <code className="font-mono text-xs">{branch}</code> at{' '}
          <code className="font-mono text-xs">{head.sha.slice(0, 7)}</code>
        </span>
      </div>
      {mode === 'new' && (
        <Field
          label="File path"
          hint="Folders are made as needed: docs/guide/intro.md"
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="docs/intro.md"
            className="font-mono text-sm"
            autoFocus
            required
          />
        </Field>
      )}
      <div className="surface overflow-hidden rounded-2xl border bg-card">
        <div className="flex items-center justify-between gap-3 border-b px-3 py-2">
          {isMarkdown(file) ? (
            <Segmented
              label="Mode"
              value={show}
              onChange={setShow}
              options={[
                ['write', 'Write'],
                ['preview', 'Preview'],
              ]}
            />
          ) : (
            <span className="text-sm text-muted-foreground">Plain text</span>
          )}
          <span className="text-xs text-muted-foreground tabular-nums">
            {content.split('\n').length} lines
          </span>
        </div>
        {show === 'preview' && isMarkdown(file) ? (
          <div className="min-h-80 px-6 py-5">
            <MarkdownBody source={content} />
          </div>
        ) : (
          <textarea
            aria-label="File contents"
            value={content}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            className={cn(
              'block min-h-[28rem] w-full resize-y bg-transparent p-4 font-mono text-[13px] leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
            )}
            onKeyDown={(e) => {
              if (e.key !== 'Tab' || e.shiftKey) return
              e.preventDefault()
              const el = e.currentTarget
              const { selectionStart: s, selectionEnd: t } = el
              const next = `${content.slice(0, s)}  ${content.slice(t)}`
              setText(next)
              requestAnimationFrame(() => {
                el.selectionStart = el.selectionEnd = s + 2
              })
            }}
          />
        )}
      </div>
      <div className="surface space-y-4 rounded-2xl border bg-card p-4">
        <Field label="Commit message">
          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={fallback}
            rows={2}
          />
        </Field>
        <TargetPicker branch={branch} target={target} onChange={setTarget} />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            variant="brand"
            disabled={busy || unchanged || !file || file.endsWith('/')}
          >
            {busy ? 'Committing…' : 'Commit'}
          </Button>
          <Button type="button" variant="ghost" onClick={back}>
            Cancel
          </Button>
          {unchanged && (
            <span className="self-center text-sm text-muted-foreground">
              Nothing changed yet.
            </span>
          )}
        </div>
      </div>
    </form>
  )
}

/** Delete a file, with the same choice of where the commit goes. */
export function DeleteFileButton({
  repo,
  path,
  gitRef,
  base,
}: {
  repo: Repo
  path: string
  gitRef?: string
  base: string
}) {
  const branch = gitRef ?? repo.defaultBranch
  const [open, setOpen] = React.useState(false)
  const [message, setMessage] = React.useState('')
  const [target, setTarget] = React.useState<Target>({ mode: 'direct' })
  const { commit, busy, error } = useCommit(repo, branch)
  const fallback = `Delete ${path.split('/').at(-1) ?? path}`
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <TrashIcon /> Delete
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Delete ${path}`}
        description="The file goes in a new commit. Its history stays."
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (target.mode === 'branch' && !target.name.trim()) return
            void commit({
              path,
              content: null,
              message: message.trim() || fallback,
              base,
              target,
            }).then((ok) => ok && setOpen(false))
          }}
        >
          <Field label="Commit message">
            <Input
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={fallback}
            />
          </Field>
          <TargetPicker branch={branch} target={target} onChange={setTarget} />
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button type="submit" variant="danger" disabled={busy}>
            {busy ? 'Deleting…' : 'Delete the file'}
          </Button>
        </form>
      </Modal>
    </>
  )
}
