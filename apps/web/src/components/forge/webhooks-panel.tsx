import * as React from 'react'
import { CaretDownIcon, PlusIcon } from '@phosphor-icons/react'
import { cn } from 'cn'
import type { Webhook } from '@cobaltforge/sdk'
import { Chip, Panel } from './bits'
import { CopyField } from './repo-shell'
import type { Repo } from '~/lib/model/data'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { field } from '~/components/ui/input'
import { useOp, useOpMaybe, useWrite } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

/** The event families a webhook can follow, as patterns. */
const FAMILIES: Array<[string, string]> = [
  ['change.*', 'Changes'],
  ['issue.*', 'Issues'],
  ['check.*', 'Checks'],
  ['finding.*', 'Findings'],
  ['run.*', 'Pipeline runs'],
  ['ci.*', 'CI failures'],
  ['release.*', 'Releases'],
  ['repo.*', 'Repository'],
  ['operation.*', 'Long operations'],
]

function EventPicker({
  value,
  onChange,
}: {
  value: Array<string>
  onChange: (next: Array<string>) => void
}) {
  const all = value.includes('*')
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Events</legend>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={all}
          onChange={(e) => onChange(e.target.checked ? ['*'] : [])}
        />
        Everything
      </label>
      <div className="grid grid-cols-2 gap-1.5 pl-1 sm:grid-cols-3">
        {FAMILIES.map(([p, label]) => (
          <label
            key={p}
            className={cn(
              'flex items-center gap-2 text-sm',
              all && 'opacity-50',
            )}
          >
            <input
              type="checkbox"
              disabled={all}
              checked={all || value.includes(p)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...value.filter((x) => x !== p), p]
                    : value.filter((x) => x !== p),
                )
              }
            />
            {label}
          </label>
        ))}
      </div>
      {value
        .filter((v) => v !== '*' && !FAMILIES.some(([p]) => p === v))
        .map((v) => (
          <p key={v} className="text-xs text-muted-foreground">
            Also <code className="font-mono">{v}</code>, set through the API.
          </p>
        ))}
    </fieldset>
  )
}

/**
 * The repository's webhooks: where events are sent, signed with a secret
 * shown once, with each delivery and a way to send it again.
 */
export function WebhooksPanel({ repo }: { repo: Repo }) {
  const at = { owner: repo.owner, repo: repo.name }
  const hooks = useOp('webhooks.list', at).data
  const [adding, setAdding] = React.useState(false)
  const [secret, setSecret] = React.useState<{
    hook: string
    value: string
  } | null>(null)
  return (
    <div className="max-w-3xl space-y-4">
      {secret && (
        <Panel className="space-y-2 border-warning/40 p-4">
          <p className="text-sm">
            <b className="font-medium">The signing secret, shown this once.</b>{' '}
            Keep it where {secret.hook} is handled to check each delivery&apos;s
            signature.
          </p>
          <CopyField value={secret.value} />
          <Button size="sm" variant="ghost" onClick={() => setSecret(null)}>
            I have kept it
          </Button>
        </Panel>
      )}
      {hooks.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No webhooks. Add one to have events posted to your server as they
          happen.
        </p>
      ) : (
        <Panel className="divide-y overflow-hidden">
          {hooks.map((h) => (
            <HookRow
              key={h.id}
              repo={repo}
              hook={h}
              onSecret={(value) => setSecret({ hook: h.endpoint, value })}
            />
          ))}
        </Panel>
      )}
      {hooks.length < 10 && (
        <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
          <PlusIcon className="size-4" />
          Add a webhook
        </Button>
      )}
      {adding && (
        <AddHook
          repo={repo}
          onClose={() => setAdding(false)}
          onMade={(endpoint, value) => {
            setAdding(false)
            setSecret({ hook: endpoint, value })
          }}
        />
      )}
    </div>
  )
}

function AddHook({
  repo,
  onClose,
  onMade,
}: {
  repo: Repo
  onClose: () => void
  onMade: (endpoint: string, secret: string) => void
}) {
  const write = useWrite()
  const [endpoint, setEndpoint] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [events, setEvents] = React.useState<Array<string>>(['change.*'])
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const save = async () => {
    setBusy(true)
    const r = await write('webhooks.create', {
      owner: repo.owner,
      repo: repo.name,
      body: {
        endpoint: endpoint.trim(),
        events,
        ...(description.trim() ? { description: description.trim() } : {}),
      },
    })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    onMade(r.data.endpoint, r.data.secret ?? '')
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Add a webhook"
      description="Each event is posted as JSON and signed (Standard Webhooks). A delivery that fails is tried up to eight times over about 28 hours."
    >
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Endpoint</span>
          <input
            className={`${field} h-9`}
            type="url"
            placeholder="https://hooks.example.com/cobalt"
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value)}
            required
          />
        </label>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Description</span>
          <input
            className={`${field} h-9`}
            value={description}
            maxLength={200}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <EventPicker value={events} onChange={setEvents} />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="brand"
            disabled={busy || !endpoint.trim() || events.length === 0}
          >
            Add
          </Button>
        </div>
      </form>
    </Modal>
  )
}

const stateTone = {
  succeeded: 'success',
  failed: 'danger',
  pending: 'muted',
} as const

function HookRow({
  repo,
  hook,
  onSecret,
}: {
  repo: Repo
  hook: Webhook
  onSecret: (secret: string) => void
}) {
  const write = useWrite()
  const at = { owner: repo.owner, repo: repo.name, webhook: hook.id }
  const [open, setOpen] = React.useState(false)
  const [editing, setEditing] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)
  const [events, setEvents] = React.useState(hook.events)
  const [note, setNote] = React.useState('')
  const [error, setError] = React.useState('')
  const act = async (
    run: () => Promise<{ error: { message: string } | null }>,
    done?: string,
  ) => {
    setError('')
    setNote('')
    const r = await run()
    if (r.error) setError(r.error.message)
    else if (done) setNote(done)
    return !r.error
  }
  return (
    <div className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono text-sm">
          {hook.endpoint}
        </span>
        {hook.active ? (
          <Chip tone="success">Active</Chip>
        ) : (
          <Chip tone="danger">Off</Chip>
        )}
        {hook.last_delivery && (
          <span className="text-xs text-muted-foreground">
            last {hook.last_delivery.state} {timeAgo(hook.last_delivery.at)}
          </span>
        )}
      </div>
      {hook.description && (
        <p className="text-sm text-muted-foreground">{hook.description}</p>
      )}
      {hook.disabled_reason && (
        <p className="text-sm text-danger">{hook.disabled_reason}</p>
      )}
      <p className="flex flex-wrap gap-1">
        {hook.events.map((e) => (
          <code
            key={e}
            className="rounded-md border px-1.5 py-0.5 font-mono text-[11px]"
          >
            {e}
          </code>
        ))}
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant="outline"
          onClick={() =>
            void act(
              () => write('webhooks.ping', at),
              'A ping was sent; see it in deliveries.',
            )
          }
        >
          Send a ping
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setEditing((x) => !x)}>
          Edit
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            void act(() =>
              write('webhooks.update', {
                ...at,
                body: { active: !hook.active },
              }),
            )
          }
        >
          {hook.active ? 'Turn off' : 'Turn on'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            void write('webhooks.rotate_secret', at).then((r) =>
              r.error
                ? setError(r.error.message)
                : onSecret(r.data.secret ?? ''),
            )
          }
        >
          New secret
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDeleting(true)}>
          Delete
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen((x) => !x)}>
          Deliveries
          <CaretDownIcon
            className={cn(
              'size-3.5 transition-transform',
              open && 'rotate-180',
            )}
          />
        </Button>
      </div>
      {editing && (
        <form
          className="space-y-3 rounded-xl border p-3"
          onSubmit={(e) => {
            e.preventDefault()
            void act(() =>
              write('webhooks.update', { ...at, body: { events } }),
            ).then((ok) => ok && setEditing(false))
          }}
        >
          <EventPicker value={events} onChange={setEvents} />
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={events.length === 0}>
              Save
            </Button>
            <Button
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {open && <Deliveries at={at} />}
      <Modal
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Delete this webhook?"
        description={`Nothing more is sent to ${hook.endpoint}, and its deliveries go with it.`}
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleting(false)}>
            Cancel
          </Button>
          <Button
            variant="brand"
            onClick={() =>
              void act(() => write('webhooks.delete', at)).then(
                (ok) => ok && setDeleting(false),
              )
            }
          >
            Delete
          </Button>
        </div>
      </Modal>
    </div>
  )
}

function Deliveries({
  at,
}: {
  at: { owner: string; repo: string; webhook: string }
}) {
  const write = useWrite()
  const list = useOpMaybe('webhooks.deliveries.list', {
    ...at,
    limit: 20,
  })?.data
  const [error, setError] = React.useState('')
  if (!list)
    return <p className="text-sm text-muted-foreground">Reading deliveries…</p>
  if (!list.length)
    return (
      <p className="text-sm text-muted-foreground">Nothing was sent yet.</p>
    )
  return (
    <div className="space-y-1">
      <ul className="divide-y rounded-xl border">
        {list.map((d) => (
          <li
            key={d.id}
            className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm"
          >
            <Chip tone={stateTone[d.state]}>{d.state}</Chip>
            <code className="font-mono text-xs">{d.event.type}</code>
            <span className="text-xs text-muted-foreground">
              {timeAgo(d.created_at)} · {d.attempt_count} attempt
              {d.attempt_count === 1 ? '' : 's'}
              {d.redelivery_of ? ' · sent again' : ''}
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() =>
                void write('webhooks.deliveries.redeliver', {
                  ...at,
                  delivery: d.id,
                }).then((r) => setError(r.error?.message ?? ''))
              }
            >
              Send again
            </Button>
          </li>
        ))}
      </ul>
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  )
}
