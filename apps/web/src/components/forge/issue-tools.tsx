import * as React from 'react'
import { Popover } from '@base-ui/react/popover'
import {
  CheckIcon,
  FlagIcon,
  GearSixIcon,
  PlusIcon,
  TagIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import { cn } from 'cn'
import { EmptyState, Panel, SectionLabel, Tile } from './bits'
import { Link } from '@tanstack/react-router'
import type { Issue, Label, Milestone } from '@cobaltforge/sdk'
import type { Repo } from '~/lib/model/data'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { Field, Input, Textarea, field } from '~/components/ui/input'
import { useMe } from '~/lib/auth/accounts'
import { useOp, useWrite } from '~/lib/forge'

type LabelColor = Label['color']

export const labelTone: Record<LabelColor, string> = {
  gray: 'bg-muted text-muted-foreground',
  red: 'bg-danger/15 text-danger',
  orange: 'bg-brand/30 text-foreground',
  yellow: 'bg-warning/15 text-warning',
  green: 'bg-success/15 text-success',
  blue: 'bg-info/15 text-info',
  purple: 'bg-merged/15 text-merged',
}

const colors = Object.keys(labelTone) as Array<LabelColor>

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="text-sm text-danger">
      {error}
    </p>
  ) : null
}

/** A popover with a checklist, for labels, assignees or a milestone. */
function Picker({
  label,
  icon: Icon,
  children,
}: {
  label: string
  icon: typeof TagIcon
  children: (close: () => void) => React.ReactNode
}) {
  const [open, setOpen] = React.useState(false)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={label}
        title={label}
        className="flex size-7 items-center justify-center rounded-md text-muted-foreground focus-ring hover:bg-muted hover:text-foreground"
      >
        <Icon className="size-4" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" sideOffset={6} className="z-50">
          <Popover.Popup className="overlay-popup max-h-80 w-64 overflow-y-auto rounded-xl border bg-popover p-1 text-sm floating outline-none">
            {children(() => setOpen(false))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

function Option({
  on,
  onClick,
  children,
}: {
  on: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left focus-ring-inset hover:bg-muted"
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        {on && <CheckIcon className="size-4 text-brand" />}
      </span>
      {children}
    </button>
  )
}

type At = { owner: string; repo: string; number: number }

function useIssueWrite(at: At) {
  const write = useWrite()
  const [error, setError] = React.useState<string | null>(null)
  const send = async (body: Record<string, unknown>) => {
    setError(null)
    const r = await write('issues.update', { ...at, body })
    if (r.error) setError(r.error.message)
  }
  return { send, error }
}

export function LabelsEditor({
  at,
  issue,
  labels,
}: {
  at: At
  issue: Issue
  labels: Array<Label>
}) {
  const { send, error } = useIssueWrite(at)
  const has = new Set(issue.labels)
  return (
    <>
      <Picker label="Edit labels" icon={GearSixIcon}>
        {() =>
          labels.length === 0 ? (
            <p className="px-2 py-3 text-muted-foreground">
              No labels yet. Make some under Labels on the issues page.
            </p>
          ) : (
            labels.map((l) => (
              <Option
                key={l.id}
                on={has.has(l.name)}
                onClick={() =>
                  void send({
                    labels: has.has(l.name)
                      ? issue.labels.filter((x) => x !== l.name)
                      : [...issue.labels, l.name],
                  })
                }
              >
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-xs font-medium',
                    labelTone[l.color],
                  )}
                >
                  {l.name}
                </span>
              </Option>
            ))
          )
        }
      </Picker>
      <ErrorLine error={error} />
    </>
  )
}

/**
 * Who can be assigned: people who wrote code here, whoever is assigned now,
 * and you. Anyone else is typed by handle; the API checks they can read it.
 */
export function AssigneesEditor({
  repo,
  at,
  issue,
}: {
  repo: Repo
  at: At
  issue: Issue
}) {
  const { send, error } = useIssueWrite(at)
  const me = useMe()
  const people = useOp('repos.contributors', {
    owner: repo.owner,
    repo: repo.name,
  }).data
  const [typed, setTyped] = React.useState('')
  const now = issue.assignees.map((a) => a.handle)
  const choices = [
    ...new Set([
      ...(me ? [me.handle] : []),
      ...now,
      ...people.flatMap((p) => (p.handle ? [p.handle] : [])),
    ]),
  ]
  const toggle = (h: string) =>
    void send({
      assignees: now.includes(h) ? now.filter((x) => x !== h) : [...now, h],
    })
  return (
    <>
      <Picker label="Edit assignees" icon={GearSixIcon}>
        {() => (
          <>
            {choices.map((h) => (
              <Option key={h} on={now.includes(h)} onClick={() => toggle(h)}>
                <Tile name={h} round className="size-5 text-[10px]" />
                {h}
                {h === me?.handle && (
                  <span className="text-xs text-muted-foreground">you</span>
                )}
              </Option>
            ))}
            <form
              className="flex gap-1 border-t p-1"
              onSubmit={(e) => {
                e.preventDefault()
                const h = typed.trim().replace(/^@/, '')
                if (!h || now.includes(h)) return
                toggle(h)
                setTyped('')
              }}
            >
              <Input
                aria-label="Assign by handle"
                placeholder="handle"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                className="h-8"
              />
              <Button size="sm" type="submit" variant="outline">
                Add
              </Button>
            </form>
          </>
        )}
      </Picker>
      <ErrorLine error={error} />
    </>
  )
}

export function MilestoneEditor({
  at,
  issue,
  milestones,
}: {
  at: At
  issue: Issue
  milestones: Array<Milestone>
}) {
  const { send, error } = useIssueWrite(at)
  const open = milestones.filter(
    (m) => m.state === 'open' || m.number === issue.milestone,
  )
  return (
    <>
      <Picker label="Set milestone" icon={GearSixIcon}>
        {(close) =>
          open.length === 0 ? (
            <p className="px-2 py-3 text-muted-foreground">
              No open milestones. Make one under Milestones.
            </p>
          ) : (
            <>
              {open.map((m) => (
                <Option
                  key={m.id}
                  on={issue.milestone === m.number}
                  onClick={() => {
                    close()
                    void send({
                      milestone: issue.milestone === m.number ? null : m.number,
                    })
                  }}
                >
                  <span className="truncate">{m.title}</span>
                  {m.state === 'closed' && (
                    <span className="text-xs text-muted-foreground">
                      closed
                    </span>
                  )}
                </Option>
              ))}
            </>
          )
        }
      </Picker>
      <ErrorLine error={error} />
    </>
  )
}

/** Close as completed or as not planned, or reopen. */
export function CloseButtons({
  at,
  issue,
  busy,
  run,
}: {
  at: At
  issue: Issue
  busy: boolean
  run: (go: () => Promise<{ error: { message: string } | null }>) => void
}) {
  const write = useWrite()
  if (issue.state === 'closed')
    return (
      <Button
        variant="outline"
        disabled={busy}
        onClick={() =>
          run(() => write('issues.update', { ...at, body: { state: 'open' } }))
        }
      >
        Reopen issue
      </Button>
    )
  return (
    <>
      <Button
        variant="outline"
        disabled={busy}
        onClick={() =>
          run(() =>
            write('issues.update', {
              ...at,
              body: { state: 'closed', closed_as: 'completed' },
            }),
          )
        }
      >
        <CheckIcon /> Close as completed
      </Button>
      <Button
        variant="ghost"
        disabled={busy}
        onClick={() =>
          run(() =>
            write('issues.update', {
              ...at,
              body: { state: 'closed', closed_as: 'not_planned' },
            }),
          )
        }
      >
        Close as not planned
      </Button>
    </>
  )
}

/** Create, recolour, rename and delete labels. */
export function LabelsManager({ repo }: { repo: Repo }) {
  const at = { owner: repo.owner, repo: repo.name }
  const labels = useOp('labels.list', at).data
  const write = useWrite()
  const [error, setError] = React.useState<string | null>(null)
  const [draft, setDraft] = React.useState({
    name: '',
    color: 'blue' as LabelColor,
    description: '',
  })
  const [editing, setEditing] = React.useState<string | null>(null)
  const done = (r: { error: { message: string } | null }) => {
    setError(r.error ? r.error.message : null)
    return !r.error
  }
  return (
    <div className="space-y-4">
      <form
        className="space-y-3"
        aria-label="New label"
        onSubmit={(e) => {
          e.preventDefault()
          if (!draft.name.trim()) return
          void write('labels.create', {
            ...at,
            body: {
              name: draft.name.trim(),
              color: draft.color,
              description: draft.description,
            },
          }).then(
            (r) =>
              done(r) && setDraft({ name: '', color: 'blue', description: '' }),
          )
        }}
      >
        <div className="flex gap-2">
          <Input
            aria-label="Label name"
            placeholder="New label"
            value={draft.name}
            maxLength={50}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
          <Button type="submit" variant="brand" disabled={!draft.name.trim()}>
            <PlusIcon /> Add
          </Button>
        </div>
        <ColorPicker
          value={draft.color}
          onChange={(c) => setDraft({ ...draft, color: c })}
        />
        <Input
          aria-label="Label description"
          placeholder="What it is for (optional)"
          value={draft.description}
          onChange={(e) => setDraft({ ...draft, description: e.target.value })}
        />
      </form>
      <ErrorLine error={error} />
      <ul className="divide-y rounded-xl border">
        {labels.map((l) =>
          editing === l.name ? (
            <li key={l.id} className="p-3">
              <LabelEdit
                label={l}
                onSave={(body) =>
                  void write('labels.update', {
                    ...at,
                    label: l.name,
                    body,
                  }).then((r) => done(r) && setEditing(null))
                }
                onCancel={() => setEditing(null)}
              />
            </li>
          ) : (
            <li key={l.id} className="flex items-center gap-2 px-3 py-2">
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-xs font-medium',
                  labelTone[l.color],
                )}
              >
                {l.name}
              </span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {l.description}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {l.issues} open
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setEditing(l.name)}
              >
                Edit
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Delete ${l.name}`}
                onClick={() => {
                  if (
                    !window.confirm(
                      `Delete ${l.name}? It comes off every issue that has it.`,
                    )
                  )
                    return
                  void write('labels.delete', { ...at, label: l.name }).then(
                    done,
                  )
                }}
              >
                <TrashIcon />
              </Button>
            </li>
          ),
        )}
      </ul>
    </div>
  )
}

function ColorPicker({
  value,
  onChange,
}: {
  value: LabelColor
  onChange: (c: LabelColor) => void
}) {
  return (
    <fieldset className="flex flex-wrap gap-1.5">
      <legend className="sr-only">Colour</legend>
      {colors.map((c) => (
        <label
          key={c}
          className={cn(
            'cursor-pointer rounded-full px-2 py-0.5 text-xs font-medium has-checked:ring-2 has-checked:ring-ring has-focus-visible:ring-2 has-focus-visible:ring-ring',
            labelTone[c],
          )}
        >
          <input
            type="radio"
            name="label-colour"
            value={c}
            checked={value === c}
            onChange={() => onChange(c)}
            className="sr-only"
          />
          {c}
        </label>
      ))}
    </fieldset>
  )
}

function LabelEdit({
  label,
  onSave,
  onCancel,
}: {
  label: Label
  onSave: (body: {
    name: string
    color: LabelColor
    description: string
  }) => void
  onCancel: () => void
}) {
  const [v, setV] = React.useState({
    name: label.name,
    color: label.color,
    description: label.description,
  })
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (v.name.trim()) onSave({ ...v, name: v.name.trim() })
      }}
    >
      <Input
        aria-label="Name"
        value={v.name}
        maxLength={50}
        onChange={(e) => setV({ ...v, name: e.target.value })}
      />
      <ColorPicker value={v.color} onChange={(c) => setV({ ...v, color: c })} />
      <Input
        aria-label="Description"
        value={v.description}
        onChange={(e) => setV({ ...v, description: e.target.value })}
      />
      <div className="flex gap-2">
        <Button size="sm" type="submit" variant="brand">
          Save
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export function LabelsButton({ repo }: { repo: Repo }) {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <TagIcon /> Labels
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Labels"
        description="Colour and describe them; filter issues by them."
        wide
      >
        <React.Suspense fallback={null}>
          <LabelsManager repo={repo} />
        </React.Suspense>
      </Modal>
    </>
  )
}

function Progress({ m }: { m: Milestone }) {
  const total = m.open_issues + m.closed_issues
  const done = total ? Math.round((m.closed_issues / total) * 100) : 0
  return (
    <div className="space-y-1">
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={done}
        aria-label={`${m.title}: ${done}% done`}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full bg-success" style={{ width: `${done}%` }} />
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        {done}% done · {m.open_issues} open · {m.closed_issues} closed
      </p>
    </div>
  )
}

/** Every milestone with its progress; writers create, edit, close and delete. */
export function MilestonesView({
  repo,
  canWrite,
  onOpen,
}: {
  repo: Repo
  canWrite: boolean
  onOpen: (n: number) => void
}) {
  const at = { owner: repo.owner, repo: repo.name }
  const [state, setState] = React.useState<'open' | 'closed'>('open')
  const list = useOp('milestones.list', { ...at, state }).data
  const write = useWrite()
  const [error, setError] = React.useState<string | null>(null)
  const [form, setForm] = React.useState<Milestone | 'new' | null>(null)
  const done = (r: { error: { message: string } | null }) => {
    setError(r.error ? r.error.message : null)
    return !r.error
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="State" className="flex gap-1">
          {(['open', 'closed'] as const).map((s) => (
            <Button
              key={s}
              size="sm"
              variant={state === s ? 'outline' : 'ghost'}
              aria-pressed={state === s}
              onClick={() => setState(s)}
            >
              {s === 'open' ? 'Open' : 'Closed'}
            </Button>
          ))}
        </div>
        {canWrite && (
          <Button
            className="ml-auto"
            variant="brand"
            onClick={() => setForm('new')}
          >
            <FlagIcon /> New milestone
          </Button>
        )}
      </div>
      <ErrorLine error={error} />
      {form && (
        <Panel className="p-4">
          <MilestoneForm
            initial={form === 'new' ? null : form}
            onCancel={() => setForm(null)}
            onSave={(body) =>
              void (
                form === 'new'
                  ? write('milestones.create', { ...at, body })
                  : write('milestones.update', {
                      ...at,
                      milestone: form.number,
                      body,
                    })
              ).then((r) => done(r) && setForm(null))
            }
          />
        </Panel>
      )}
      {list.length === 0 ? (
        <EmptyState
          title={
            state === 'open' ? 'No open milestones' : 'No closed milestones'
          }
        >
          A milestone groups issues toward a goal and shows how far along it is.
        </EmptyState>
      ) : (
        <Panel className="divide-y overflow-hidden">
          {list.map((m) => (
            <div key={m.id} className="space-y-2 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpen(m.number)}
                  className="font-medium hover:underline focus-ring"
                >
                  {m.title}
                </button>
                {m.due_on && (
                  <span className="text-xs text-muted-foreground">
                    due {m.due_on}
                  </span>
                )}
                {canWrite && (
                  <span className="ml-auto flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setForm(m)}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void write('milestones.update', {
                          ...at,
                          milestone: m.number,
                          body: {
                            state: m.state === 'open' ? 'closed' : 'open',
                          },
                        }).then(done)
                      }
                    >
                      {m.state === 'open' ? 'Close' : 'Reopen'}
                    </Button>
                    {m.open_issues + m.closed_issues === 0 && (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Delete ${m.title}`}
                        onClick={() =>
                          window.confirm(`Delete the milestone ${m.title}?`) &&
                          void write('milestones.delete', {
                            ...at,
                            milestone: m.number,
                          }).then(done)
                        }
                      >
                        <TrashIcon />
                      </Button>
                    )}
                  </span>
                )}
              </div>
              {m.description && (
                <p className="text-sm text-muted-foreground">{m.description}</p>
              )}
              <Progress m={m} />
            </div>
          ))}
        </Panel>
      )}
    </div>
  )
}

function MilestoneForm({
  initial,
  onSave,
  onCancel,
}: {
  initial: Milestone | null
  onSave: (body: {
    title: string
    description: string
    due_on: string | null
  }) => void
  onCancel: () => void
}) {
  const [title, setTitle] = React.useState(initial?.title ?? '')
  const [description, setDescription] = React.useState(
    initial?.description ?? '',
  )
  const [due, setDue] = React.useState(initial?.due_on ?? '')
  return (
    <form
      aria-label={initial ? `Edit ${initial.title}` : 'New milestone'}
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (title.trim())
          onSave({ title: title.trim(), description, due_on: due || null })
      }}
    >
      <Field label="Title">
        <Input
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
          autoFocus
        />
      </Field>
      <Field label="Due">
        <Input
          type="date"
          value={due}
          onChange={(e) => setDue(e.target.value)}
        />
      </Field>
      <Field label="Description">
        <Textarea
          value={description}
          rows={3}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" variant="brand" size="sm">
          {initial ? 'Save' : 'Create milestone'}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/**
 * Sub-issues, one level: on a sub-issue, its parent; on any other issue,
 * its sub-issues with their progress, a way to add one, and to make this one
 * a sub-issue of another.
 */
export function SubIssuesSection({
  at,
  issue,
  canWrite,
}: {
  at: At
  issue: Issue
  canWrite: boolean
}) {
  const repo = { owner: at.owner, repo: at.repo }
  const children = useOp('issues.list', {
    ...repo,
    parent: issue.number,
    state: 'all',
    limit: 100,
  }).data
  const write = useWrite()
  const { send, error } = useIssueWrite(at)
  const [title, setTitle] = React.useState('')
  const [parent, setParent] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [problem, setProblem] = React.useState<string | null>(null)
  const link = (n: number) => ({
    to: '/$handle/$repo/$tab' as const,
    params: { handle: at.owner, repo: at.repo, tab: 'issues' },
    search: { n },
  })
  if (issue.parent)
    return (
      <div className="space-y-2">
        <SectionLabel>Parent</SectionLabel>
        <Link {...link(issue.parent)} className="block text-sm hover:underline">
          #{issue.parent}
        </Link>
        {canWrite && (
          <button
            type="button"
            className="text-xs text-muted-foreground underline decoration-border underline-offset-4 hover:text-foreground"
            onClick={() => void send({ parent: null })}
          >
            Stop being a sub-issue
          </button>
        )}
        <ErrorLine error={error} />
      </div>
    )
  const done = issue.sub_issues?.closed ?? 0
  const total = issue.sub_issues?.total ?? 0
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <SectionLabel>Sub-issues</SectionLabel>
        {total > 0 && (
          <span className="text-xs text-muted-foreground tabular-nums">
            {done} of {total} closed
          </span>
        )}
      </div>
      {total > 0 && (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full bg-success"
            style={{ width: `${(done / total) * 100}%` }}
          />
        </div>
      )}
      {children.length > 0 ? (
        <ul className="space-y-1 text-sm">
          {children.map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              <span
                aria-label={c.state}
                className={cn(
                  'size-2 shrink-0 rounded-full',
                  c.state === 'open' ? 'bg-success' : 'bg-muted-foreground/50',
                )}
              />
              <Link
                {...link(c.number)}
                className="min-w-0 flex-1 truncate hover:underline"
              >
                #{c.number} {c.title}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">None</p>
      )}
      {canWrite && (
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (!title.trim()) return
            setBusy(true)
            setProblem(null)
            void write('issues.create', {
              ...repo,
              body: { title: title.trim(), parent: issue.number },
            }).then((r) => {
              setBusy(false)
              if (r.error) return setProblem(r.error.message)
              setTitle('')
            })
          }}
        >
          <input
            aria-label="New sub-issue title"
            placeholder="Add a sub-issue"
            value={title}
            maxLength={300}
            onChange={(e) => setTitle(e.target.value)}
            className={cn(field, 'h-8 min-w-0 flex-1 text-sm')}
            disabled={busy}
          />
          <Button type="submit" size="sm" disabled={busy || !title.trim()}>
            Add
          </Button>
        </form>
      )}
      {canWrite && total === 0 && (
        <form
          className="flex gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            const n = Number(parent.replace(/^#/, ''))
            if (!Number.isInteger(n) || n < 1) return
            void send({ parent: n }).then(() => setParent(''))
          }}
        >
          <input
            aria-label="Make this a sub-issue of"
            placeholder="Sub-issue of #"
            value={parent}
            inputMode="numeric"
            onChange={(e) => setParent(e.target.value)}
            className={cn(field, 'h-8 min-w-0 flex-1 text-sm')}
          />
          <Button type="submit" size="sm" disabled={!parent.trim()}>
            Set
          </Button>
        </form>
      )}
      <ErrorLine error={problem ?? error} />
    </div>
  )
}
