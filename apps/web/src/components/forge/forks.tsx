import * as React from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useInfiniteQuery } from '@tanstack/react-query'
import { GitForkIcon } from '@phosphor-icons/react'
import { useSignInGate } from './auth'
import { Avatar, EmptyState } from './bits'
import type { Repo } from '~/lib/model/data'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { Field, Input } from '~/components/ui/input'
import { Select, SelectItem } from '~/components/ui/select'
import { authClient } from '~/lib/auth/client'
import { manages, useAccounts } from '~/lib/auth/accounts'
import { op, useOp, useWrite } from '~/lib/forge'
import { compact } from '~/lib/model/data'
import { timeAgo } from '~/lib/repo'

/** The Fork button: a dialog that makes the fork in an account you manage. */
export function ForkButton({ repo }: { repo: Repo }) {
  const { data: session } = authClient.useSession()
  const gate = useSignInGate()
  const [open, setOpen] = React.useState(false)
  const [list, setList] = React.useState(false)
  return (
    <>
      <span className="inline-flex">
        <Button
          onClick={() => gate(() => setOpen(true))}
          aria-haspopup="dialog"
          className="rounded-r-none"
        >
          <GitForkIcon /> Fork
        </Button>
        <Button
          onClick={() => setList(true)}
          aria-haspopup="dialog"
          aria-label={`${repo.forks} ${repo.forks === 1 ? 'fork' : 'forks'}: see them`}
          className="-ml-px rounded-l-none px-2.5 tabular-nums text-muted-foreground"
        >
          {compact(repo.forks)}
        </Button>
      </span>
      <ForksSheet repo={repo} open={list} onClose={() => setList(false)} />
      {session && (
        <Modal
          open={open}
          onClose={() => setOpen(false)}
          title={`Fork ${repo.owner}/${repo.name}`}
          description="A copy of every branch and tag, with its history. It is yours: the original cannot delete it."
        >
          {open && <ForkForm repo={repo} onDone={() => setOpen(false)} />}
        </Modal>
      )}
    </>
  )
}

function ForkForm({ repo, onDone }: { repo: Repo; onDone: () => void }) {
  const { me, accounts } = useAccounts()
  const owners = accounts.filter((a) => me && manages(a))
  const [owner, setOwner] = React.useState(
    owners.find((a) => a.handle !== repo.owner)?.handle ??
      owners.at(0)?.handle ??
      '',
  )
  const [name, setName] = React.useState(repo.name)
  const [visibility, setVisibility] = React.useState<'public' | 'private'>(
    repo.visibility ?? 'public',
  )
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const write = useWrite()
  const navigate = useNavigate()
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const r = await write('repos.fork', {
      owner: repo.owner,
      repo: repo.name,
      body: { owner, name: name.trim(), visibility },
    })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    onDone()
    void navigate({
      to: '/$handle/$repo/$tab',
      params: { handle: r.data.owner, repo: r.data.name, tab: 'code' },
    })
  }
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Owner">
        <Select value={owner} onValueChange={setOwner}>
          {owners.map((a) => (
            <SelectItem key={a.handle} value={a.handle}>
              {a.kind === 'organization'
                ? `${a.name} (organization)`
                : `${a.name} (you)`}
            </SelectItem>
          ))}
        </Select>
      </Field>
      <Field label="Name">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={100}
          disabled={busy}
        />
      </Field>
      <Field
        label="Visibility"
        hint={
          repo.visibility === 'private'
            ? 'A private repository can only be forked as private.'
            : undefined
        }
      >
        <Select
          value={visibility}
          onValueChange={(v) =>
            setVisibility(v === 'private' ? 'private' : 'public')
          }
        >
          {repo.visibility === 'public' && (
            <SelectItem value="public">Public</SelectItem>
          )}
          <SelectItem value="private">Private</SelectItem>
        </Select>
      </Field>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="brand"
          disabled={busy || !owner || !name.trim()}
        >
          {busy ? 'Forking…' : 'Fork'}
        </Button>
      </div>
    </form>
  )
}

/** "Forked from …" under the repository name, with sync and detach. */
export function ForkedFrom({ repo }: { repo: Repo }) {
  const [open, setOpen] = React.useState(false)
  if (!repo.fork) return null
  const [pOwner = '', pName = ''] = (repo.parent ?? '').split('/')
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
      <GitForkIcon className="size-4" />
      {repo.parent ? (
        <>
          Forked from{' '}
          <Link
            to="/$handle/$repo/$tab"
            params={{ handle: pOwner, repo: pName, tab: 'code' }}
            className="font-medium text-foreground hover:underline"
          >
            {repo.parent}
          </Link>
        </>
      ) : (
        'A fork of a private repository'
      )}
      <button
        type="button"
        className="underline decoration-border underline-offset-4 hover:text-foreground"
        onClick={() => setOpen(true)}
      >
        Sync or detach
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="This fork"
        description={`Bring ${repo.defaultBranch} up to its parent's, or stop being a fork.`}
      >
        {open && <ForkActions repo={repo} />}
      </Modal>
    </p>
  )
}

function ForkActions({ repo }: { repo: Repo }) {
  const write = useWrite()
  const [busy, setBusy] = React.useState<'sync' | 'detach' | null>(null)
  const [note, setNote] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const at = { owner: repo.owner, repo: repo.name }
  const sync = async () => {
    setBusy('sync')
    setError(null)
    setNote(null)
    const r = await write('repos.forks.sync', { ...at, body: {} })
    setBusy(null)
    if (r.error) return setError(r.error.message)
    setNote(
      r.data.outcome === 'unchanged'
        ? `${r.data.branch} already matches ${r.data.parent}.`
        : `${r.data.branch} now matches ${r.data.parent} at ${r.data.after?.slice(0, 7)}.`,
    )
  }
  const detach = async () => {
    if (
      !window.confirm(
        `${repo.owner}/${repo.name} will stop being a fork. Its history stays. Continue?`,
      )
    )
      return
    setBusy('detach')
    setError(null)
    const r = await write('repos.detach', at)
    setBusy(null)
    if (r.error) setError(r.error.message)
  }
  return (
    <div className="space-y-4 text-sm">
      <div className="space-y-2">
        <p className="font-medium">Sync {repo.defaultBranch}</p>
        <p className="text-muted-foreground">
          Moves it forward to where the parent is. When the fork has commits of
          its own, sync is refused: bring them in with a change first.
        </p>
        <Button onClick={() => void sync()} disabled={busy !== null}>
          {busy === 'sync' ? 'Syncing…' : 'Sync now'}
        </Button>
      </div>
      <div className="space-y-2 border-t pt-4">
        <p className="font-medium">Detach</p>
        <p className="text-muted-foreground">
          The repository stands alone: no parent, and forks made from it start
          their own network. Admins only.
        </p>
        <Button
          variant="danger"
          onClick={() => void detach()}
          disabled={busy !== null}
        >
          {busy === 'detach' ? 'Detaching…' : 'Detach'}
        </Button>
      </div>
      {note && (
        <p role="status" className="text-success">
          {note}
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

/** The Forks sheet: who forked this repository. */
export function ForksSheet({
  repo,
  open,
  onClose,
}: {
  repo: Repo
  open: boolean
  onClose: () => void
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Forks"
      description={`Copies of ${repo.owner}/${repo.name} people made to work on.`}
      wide
    >
      {open && (
        <React.Suspense
          fallback={<p className="text-sm text-muted-foreground">Loading…</p>}
        >
          <ForksList repo={repo} onDone={onClose} />
        </React.Suspense>
      )}
    </Modal>
  )
}

function ForksList({ repo, onDone }: { repo: Repo; onDone: () => void }) {
  const at = { owner: repo.owner, repo: repo.name }
  const first = useOp('repos.forks.list', { ...at, limit: 20 })
  const pages = useInfiniteQuery({
    queryKey: ['cb', 'repos.forks.list', at, 'pages'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      pageParam === undefined
        ? Promise.resolve(first)
        : op('repos.forks.list', { ...at, limit: 20, cursor: pageParam }),
    getNextPageParam: (p) => p.next_cursor ?? undefined,
    initialData: { pages: [first], pageParams: [undefined] },
  })
  const all = pages.data.pages.flatMap((p) => p.data)
  if (all.length === 0)
    return (
      <EmptyState title="No forks yet">
        Fork it to work on a copy of your own and propose changes back.
      </EmptyState>
    )
  return (
    <div className="space-y-3">
      <ul className="divide-y rounded-xl border">
        {all.map((f) => (
          <li key={f.id}>
            <Link
              to="/$handle/$repo/$tab"
              params={{ handle: f.owner, repo: f.name, tab: 'code' }}
              onClick={onDone}
              className="flex items-center gap-3 px-4 py-3 text-sm focus-ring-inset hover:bg-muted/50"
            >
              <Avatar handle={f.owner} className="size-7 text-xs" />
              <span className="min-w-0 flex-1 truncate font-medium">
                {f.full_name}
              </span>
              <span className="text-xs text-muted-foreground">
                {f.visibility === 'private' ? 'Private · ' : ''}forked{' '}
                {timeAgo(f.created_at)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {pages.hasNextPage && (
        <Button
          size="sm"
          disabled={pages.isFetchingNextPage}
          onClick={() => void pages.fetchNextPage()}
        >
          {pages.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </Button>
      )}
    </div>
  )
}
