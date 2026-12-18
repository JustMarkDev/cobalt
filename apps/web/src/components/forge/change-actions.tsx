import * as React from 'react'
import { useNavigate } from '@tanstack/react-router'
import {
  ArrowCounterClockwiseIcon,
  CheckIcon,
  DotsThreeIcon,
  LockSimpleIcon,
  LockSimpleOpenIcon,
  NotePencilIcon,
  XCircleIcon,
} from '@phosphor-icons/react'
import { cn } from 'cn'
import { Panel } from './bits'
import type { Change } from '@cobaltforge/sdk'
import type { Repo } from '~/lib/model/data'
import { Button } from '~/components/ui/button'
import { Dropdown, MenuItem, MenuSeparator } from '~/components/ui/menu'
import { Field, Input, Textarea } from '~/components/ui/input'
import { Select, SelectItem } from '~/components/ui/select'
import { manages, useAccounts, useMe } from '~/lib/auth/accounts'
import { useOp, useOpMaybe, useWrite } from '~/lib/forge'

type At = { owner: string; repo: string; number: string }

function ErrorLine({ error }: { error: string | null }) {
  if (!error) return null
  return (
    <p role="alert" className="text-sm text-danger">
      {error}
    </p>
  )
}

/** Open a change from a branch that is already pushed. */
export function NewChangeForm({
  repo,
  onCancel,
}: {
  repo: Repo
  onCancel: () => void
}) {
  const here = `${repo.owner}/${repo.name}`
  const { accounts } = useAccounts()
  const mine = new Set(accounts.filter((a) => manages(a)).map((a) => a.handle))
  const forks = useOp('repos.forks.list', {
    owner: repo.owner,
    repo: repo.name,
    limit: 100,
  }).data.filter((f) => mine.has(f.owner))
  const [source, setSource] = React.useState(here)
  const sources = [here, ...forks.map((f) => f.full_name)]
  return (
    <ChangeFormFrom
      key={source}
      repo={repo}
      source={source}
      sources={sources}
      onSource={setSource}
      onCancel={onCancel}
    />
  )
}

function ChangeFormFrom({
  repo,
  source,
  sources,
  onSource,
  onCancel,
}: {
  repo: Repo
  source: string
  sources: Array<string>
  onSource: (s: string) => void
  onCancel: () => void
}) {
  const write = useWrite()
  const navigate = useNavigate()
  const here = `${repo.owner}/${repo.name}`
  const fromFork = source !== here
  const [so = '', sn = ''] = source.split('/')
  const meta = useOp('repos.get', { owner: repo.owner, repo: repo.name })
  const targets = useOp('git.refs', {
    owner: repo.owner,
    repo: repo.name,
    kind: 'branch',
    limit: 200,
  }).data
  const theirs = useOp('git.refs', {
    owner: so,
    repo: sn,
    kind: 'branch',
    limit: 200,
  }).data
  const others = fromFork
    ? theirs
    : theirs.filter((b) => b.name !== meta.default_branch)
  const [branch, setBranch] = React.useState(others[0]?.name ?? '')
  const [base, setBase] = React.useState(meta.default_branch)
  const [title, setTitle] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [draft, setDraft] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const sourcePicker = sources.length > 1 && (
    <Field
      label="From repository"
      hint="This one, or a fork of it you can push to."
    >
      <Select
        aria-label="From repository"
        value={source}
        onValueChange={onSource}
      >
        {sources.map((s) => (
          <SelectItem key={s} value={s}>
            {s}
          </SelectItem>
        ))}
      </Select>
    </Field>
  )
  if (others.length === 0)
    return (
      <Panel className="space-y-3 p-4">
        <h3 className="text-sm font-medium">New change</h3>
        {sourcePicker}
        <p className="text-sm text-muted-foreground">
          A change starts from a branch, and {source} has{' '}
          {fromFork ? (
            'none'
          ) : (
            <>
              only{' '}
              <code className="font-mono text-xs">{meta.default_branch}</code>
            </>
          )}
          . Push a branch, or edit a file in the code tab and commit it to a new
          branch, then come back.
        </p>
        <Button variant="outline" size="sm" onClick={onCancel}>
          Close
        </Button>
      </Panel>
    )
  return (
    <Panel className="p-4">
      <form
        aria-label="New change"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (busy) return
          if (!fromFork && branch === base) {
            setError('Pick a branch other than the one it lands on.')
            return
          }
          setBusy(true)
          setError(null)
          void write('changes.create', {
            owner: repo.owner,
            repo: repo.name,
            body: {
              branch,
              base,
              ...(fromFork ? { head_repo: source } : {}),
              ...(title.trim() ? { title: title.trim() } : {}),
              ...(description.trim() ? { description } : {}),
              draft,
            },
          }).then((r) => {
            setBusy(false)
            if (r.error) return setError(r.error.message)
            void navigate({
              to: '/$handle/$repo/$tab',
              params: { handle: repo.owner, repo: repo.name, tab: 'changes' },
              search: { n: r.data.number },
            })
          })
        }}
      >
        <h3 className="text-sm font-medium">New change</h3>
        {sourcePicker}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={fromFork ? `Branch of ${source}` : 'From branch'}>
            <Select
              aria-label="From branch"
              value={branch}
              onValueChange={setBranch}
            >
              {others.map((b) => (
                <SelectItem key={b.name} value={b.name}>
                  {b.name}
                </SelectItem>
              ))}
            </Select>
          </Field>
          <Field label={`Lands on, in ${here}`}>
            <Select aria-label="Lands on" value={base} onValueChange={setBase}>
              {targets.map((b) => (
                <SelectItem key={b.name} value={b.name}>
                  {b.name}
                </SelectItem>
              ))}
            </Select>
          </Field>
        </div>
        <Field
          label="Title"
          hint="Leave it empty to use the last commit's subject."
        >
          <Input
            value={title}
            maxLength={300}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="Description" hint="Markdown.">
          <Textarea
            value={description}
            rows={6}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft}
            onChange={(e) => setDraft(e.target.checked)}
            className="size-4 accent-brand"
          />
          Open as a draft
        </label>
        <ErrorLine error={error} />
        <div className="flex gap-2">
          <Button type="submit" variant="brand" disabled={busy || !branch}>
            {busy ? 'Opening…' : 'Open change'}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Panel>
  )
}

/** Whether the viewer may edit the change: the API says so in `actions`. */
export function canEditChange(api: Change) {
  const a = api.actions
  if (!a) return false
  return ![a.abandon, a.restore, a.mark_ready].every((x) =>
    x.reasons.some((r) => r === 'sign_in' || r === 'scope:pulls:write'),
  )
}

/** Title and description, edited in place. */
export function EditChange({
  at,
  api,
  onDone,
}: {
  at: At
  api: Change
  onDone: () => void
}) {
  const write = useWrite()
  const [title, setTitle] = React.useState(api.title)
  const [description, setDescription] = React.useState(api.description)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  return (
    <form
      aria-label="Edit the change"
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (!title.trim()) return setError('A change needs a title.')
        setBusy(true)
        setError(null)
        void write('changes.update', {
          ...at,
          body: { title: title.trim(), description },
        }).then((r) => {
          setBusy(false)
          if (r.error) return setError(r.error.message)
          onDone()
        })
      }}
    >
      <Field label="Title">
        <Input
          value={title}
          maxLength={300}
          onChange={(e) => setTitle(e.target.value)}
          autoFocus
        />
      </Field>
      <Field label="Description" hint="Markdown.">
        <Textarea
          value={description}
          rows={8}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <ErrorLine error={error} />
      <div className="flex gap-2">
        <Button type="submit" variant="brand" size="sm" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** Mark ready, abandon and restore, each shown only when the API allows it. */
const LOCK_REASONS = ['off-topic', 'too heated', 'resolved', 'spam'] as const

export function LifecycleButtons({
  at,
  api,
  onEdit,
}: {
  at: At
  api: Change
  onEdit: (() => void) | null
}) {
  const write = useWrite()
  const perm = useOpMaybe('repos.permission', {
    owner: at.owner,
    repo: at.repo,
  })
  const [busy, setBusy] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const a = api.actions
  const done = (r: { error: { message: string } | null }) => {
    setBusy(null)
    setError(r.error?.message ?? null)
  }
  const go = (
    id: 'changes.mark_ready' | 'changes.abandon' | 'changes.restore',
    confirm?: string,
  ) => {
    if (confirm && !window.confirm(confirm)) return
    setBusy(id)
    setError(null)
    void write(id, at).then(done)
  }
  const admin = Boolean(perm?.admin)
  const locked = api.locked !== null
  const any = onEdit || admin || a?.abandon.allowed || a?.restore.allowed
  return (
    <div className="flex flex-col items-end gap-1.5">
      <div className="flex flex-wrap justify-end gap-2">
        {a?.mark_ready.allowed && (
          <Button
            size="sm"
            variant="brand"
            disabled={busy !== null}
            onClick={() => go('changes.mark_ready')}
          >
            <CheckIcon /> Mark ready
          </Button>
        )}
        {any && (
          <Dropdown
            trigger={
              <Button
                size="icon-sm"
                aria-label="More actions"
                title="More actions"
                disabled={busy !== null}
              >
                <DotsThreeIcon weight="bold" />
              </Button>
            }
          >
            {onEdit && (
              <MenuItem onClick={onEdit}>
                <NotePencilIcon /> Edit
              </MenuItem>
            )}
            {admin &&
              (locked ? (
                <MenuItem
                  onClick={() => void write('changes.unlock', at).then(done)}
                >
                  <LockSimpleOpenIcon /> Unlock
                </MenuItem>
              ) : (
                LOCK_REASONS.map((reason) => (
                  <MenuItem
                    key={reason}
                    onClick={() =>
                      void write('changes.lock', {
                        ...at,
                        body: { reason },
                      }).then(done)
                    }
                  >
                    <LockSimpleIcon /> Lock as {reason}
                  </MenuItem>
                ))
              ))}
            {(a?.abandon.allowed || a?.restore.allowed) &&
              (onEdit || admin) && <MenuSeparator />}
            {a?.abandon.allowed && (
              <MenuItem
                className="text-danger [&_svg]:text-danger"
                onClick={() =>
                  go(
                    'changes.abandon',
                    `Close #${api.number} without landing it? You can restore it later.`,
                  )
                }
              >
                <XCircleIcon /> Close change
              </MenuItem>
            )}
            {a?.restore.allowed && (
              <MenuItem onClick={() => go('changes.restore')}>
                <ArrowCounterClockwiseIcon /> Reopen
              </MenuItem>
            )}
          </Dropdown>
        )}
      </div>
      <ErrorLine error={error} />
    </div>
  )
}

const verdicts = [
  ['commented', 'Comment'],
  ['approved', 'Approve'],
  ['changes', 'Request changes'],
] as const

/** Approve, ask for changes or comment on the newest patch set. */
export function ReviewForm({ at, api }: { at: At; api: Change }) {
  const me = useMe()
  const write = useWrite()
  const own = me?.handle === api.author.handle
  const [state, setState] =
    React.useState<(typeof verdicts)[number][0]>('commented')
  const [body, setBody] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [sent, setSent] = React.useState<string | null>(null)
  if (!me || (api.state !== 'open' && api.state !== 'draft')) return null
  return (
    <Panel className="p-4">
      <form
        aria-label="Review"
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (state !== 'approved' && !body.trim())
            return setError('Say what you think: a comment needs words.')
          setBusy(true)
          setError(null)
          void write('reviews.create', {
            ...at,
            body: {
              state,
              ...(body.trim() ? { body } : {}),
              patch_set: api.head.patch_set,
            },
          }).then((r) => {
            setBusy(false)
            if (r.error) return setError(r.error.message)
            setBody('')
            setSent(
              state === 'approved'
                ? 'Approved.'
                : state === 'changes'
                  ? 'Changes requested.'
                  : 'Comment sent.',
            )
          })
        }}
      >
        <h3 className="text-sm font-medium">Review</h3>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">Verdict</legend>
          {verdicts.map(([id, label]) => {
            const off = id === 'approved' && own
            return (
              <label
                key={id}
                title={off ? 'You cannot approve your own change.' : undefined}
                className={cn(
                  'flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm has-checked:border-foreground/40 has-checked:bg-muted has-focus-visible:ring-2 has-focus-visible:ring-ring',
                  off && 'cursor-not-allowed opacity-50',
                )}
              >
                <input
                  type="radio"
                  name="verdict"
                  value={id}
                  checked={state === id}
                  disabled={off}
                  onChange={() => setState(id)}
                  className="sr-only"
                />
                {label}
              </label>
            )
          })}
        </fieldset>
        <Textarea
          aria-label="Review comment"
          placeholder={
            state === 'approved'
              ? 'Optional: anything to add'
              : 'What should change, or what you noticed'
          }
          value={body}
          rows={4}
          onChange={(e) => {
            setBody(e.target.value)
            setSent(null)
          }}
        />
        <ErrorLine error={error} />
        {sent && (
          <p role="status" className="text-sm text-success">
            {sent}
          </p>
        )}
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? 'Sending…' : 'Submit review'}
        </Button>
      </form>
    </Panel>
  )
}

/**
 * A first-time contributor's change from a fork: its runs wait. Someone who
 * can write approves them here.
 */
export function FirstTimeBanner({ at }: { at: At }) {
  const l = useOpMaybe('changes.landability', at)
  const perm = useOpMaybe('repos.permission', {
    owner: at.owner,
    repo: at.repo,
  })
  const write = useWrite()
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const req = l?.requirements.find((r) => r.id === 'fork-first-time')
  if (!req || req.state === 'pass') return null
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/8 px-4 py-3 text-sm"
    >
      <p className="min-w-0 flex-1">
        <span className="font-medium">First-time contributor.</span>{' '}
        {req.detail}
      </p>
      {perm?.write ? (
        <Button
          size="sm"
          variant="brand"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            setError(null)
            void write('changes.approve_runs', at).then((r) => {
              setBusy(false)
              if (r.error) setError(r.error.message)
            })
          }}
        >
          {busy ? 'Approving…' : 'Approve runs'}
        </Button>
      ) : (
        <span className="text-xs text-muted-foreground">
          A maintainer approves them.
        </span>
      )}
      <ErrorLine error={error} />
    </div>
  )
}
