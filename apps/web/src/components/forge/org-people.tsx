import * as React from 'react'
import {
  PlusIcon,
  ShieldCheckIcon,
  UsersThreeIcon,
} from '@phosphor-icons/react'
import type { Team } from '@cobaltforge/sdk'
import { Chip, Panel } from './bits'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { Select, SelectItem } from '~/components/ui/select'
import { field } from '~/components/ui/input'
import { useOp, useOpMaybe, useWrite } from '~/lib/forge'

type Role = 'owner' | 'admin' | 'member'

/**
 * Whether members must sign in with a second factor, and who does not yet.
 * Owners keep access either way, so they can always change it.
 */
export function TwoFactorRule({
  handle,
  role,
}: {
  handle: string
  role: Role
}) {
  const sec = useOpMaybe('org_security.get', { handle })
  const write = useWrite()
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  if (!sec) return null
  const flip = async () => {
    setBusy(true)
    setError('')
    const r = await write('org_security.update', {
      handle,
      body: { require_two_factor: !sec.require_two_factor },
    })
    setBusy(false)
    if (r.error) setError(r.error.message)
  }
  const missing = sec.without_two_factor ?? []
  return (
    <Panel className="space-y-3 p-4">
      <div className="flex flex-wrap items-start gap-3">
        <ShieldCheckIcon className="mt-0.5 size-5 text-muted-foreground" />
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="font-medium">
            {sec.require_two_factor
              ? 'A second factor is required'
              : 'A second factor is optional'}
          </h3>
          <p className="text-sm text-muted-foreground">
            Required, admins and members who sign in with only a password are
            left out of the organization (its repositories, teams and settings)
            until they turn one on in Settings → Security. They stay members.
            Owners keep access, and need a second factor themselves to require
            it.
          </p>
        </div>
        {role === 'owner' && (
          <Button
            size="sm"
            variant={sec.require_two_factor ? 'outline' : 'brand'}
            disabled={busy}
            onClick={() => void flip()}
          >
            {sec.require_two_factor ? 'Stop requiring it' : 'Require it'}
          </Button>
        )}
      </div>
      {sec.without_two_factor && (
        <p className="text-sm">
          {missing.length === 0 ? (
            <span className="text-muted-foreground">
              Everyone here signs in with a second factor.
            </span>
          ) : (
            <>
              <span className="text-muted-foreground">Without one: </span>
              {missing.map((m, i) => (
                <span key={m.handle}>
                  {i ? ', ' : ''}
                  <b className="font-medium">{m.handle}</b>
                  {sec.require_two_factor && m.role !== 'owner'
                    ? ' (left out)'
                    : ''}
                </span>
              ))}
            </>
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </Panel>
  )
}

/**
 * Teams of the organization, on the same screen as its people: who is in
 * each, and which repositories it reads or writes.
 */
export function TeamsPanel({
  handle,
  people,
  canManage,
}: {
  handle: string
  people: Array<string>
  canManage: boolean
}) {
  const teams = useOp('teams.list', { handle }).data
  const repos =
    useOpMaybe('repos.list', { owner: handle, limit: 100 })?.data ?? []
  const [adding, setAdding] = React.useState(false)
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <UsersThreeIcon className="size-5" />
          Teams
        </h2>
        {canManage && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <PlusIcon className="size-4" />
            New team
          </Button>
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        A named group of people, given repositories to read or write. Flat: a
        team has no sub-teams.
      </p>
      {teams.length === 0 ? (
        <p className="text-sm text-muted-foreground">No teams yet.</p>
      ) : (
        <div className="space-y-3">
          {teams.map((t) => (
            <TeamCard
              key={t.slug}
              handle={handle}
              team={t}
              people={people}
              repos={repos.map((r) => r.full_name)}
              canManage={canManage}
            />
          ))}
        </div>
      )}
      {adding && <NewTeam handle={handle} onClose={() => setAdding(false)} />}
    </section>
  )
}

function NewTeam({ handle, onClose }: { handle: string; onClose: () => void }) {
  const write = useWrite()
  const [name, setName] = React.useState('')
  const [error, setError] = React.useState('')
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const save = async () => {
    const r = await write('teams.create', {
      handle,
      body: { slug, name: name.trim() },
    })
    if (r.error) return setError(r.error.message)
    onClose()
  }
  return (
    <Modal open onClose={onClose} title="New team">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Name</span>
          <input
            className={`${field} h-9`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Platform"
            required
          />
          {slug && (
            <span className="block text-xs text-muted-foreground">
              Its slug: <code className="font-mono">{slug}</code>
            </span>
          )}
        </label>
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="brand" disabled={!slug}>
            Create
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function TeamCard({
  handle,
  team,
  people,
  repos,
  canManage,
}: {
  handle: string
  team: Team
  people: Array<string>
  repos: Array<string>
  canManage: boolean
}) {
  const write = useWrite()
  const at = { handle, slug: team.slug }
  const [person, setPerson] = React.useState('')
  const [repo, setRepo] = React.useState('')
  const [level, setLevel] = React.useState<'read' | 'write'>('write')
  const [deleting, setDeleting] = React.useState(false)
  const [error, setError] = React.useState('')
  const done = (r: { error: { message: string } | null }) =>
    setError(r.error?.message ?? '')
  const addable = people.filter((p) => !team.members.includes(p))
  const grantable = repos.filter(
    (r) => !team.repos.some((x) => x.full_name === r),
  )
  return (
    <Panel className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{team.name}</h3>
        <code className="font-mono text-xs text-muted-foreground">
          {team.slug}
        </code>
        {canManage && (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => setDeleting(true)}
          >
            Delete
          </Button>
        )}
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          People
        </p>
        <ul className="flex flex-wrap gap-1.5">
          {team.members.map((m) => (
            <li
              key={m}
              className="inline-flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-3 text-sm"
            >
              {m}
              {canManage && (
                <button
                  type="button"
                  aria-label={`Take ${m} off ${team.name}`}
                  className="rounded-full px-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-ring"
                  onClick={() =>
                    void write('teams.members.remove', {
                      ...at,
                      login: m,
                    }).then(done)
                  }
                >
                  ×
                </button>
              )}
            </li>
          ))}
          {team.members.length === 0 && (
            <li className="text-sm text-muted-foreground">Nobody yet.</li>
          )}
        </ul>
        {canManage && addable.length > 0 && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (person)
                void write('teams.members.add', { ...at, login: person }).then(
                  (r) => {
                    done(r)
                    setPerson('')
                  },
                )
            }}
          >
            <Select
              aria-label="Person"
              value={person}
              onValueChange={(v) => setPerson(String(v))}
            >
              <SelectItem value="" disabled>
                Add someone
              </SelectItem>
              {addable.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </Select>
            <Button
              size="sm"
              type="submit"
              variant="outline"
              disabled={!person}
            >
              Add
            </Button>
          </form>
        )}
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Repositories
        </p>
        <ul className="space-y-1">
          {team.repos.map((r) => (
            <li key={r.full_name} className="flex items-center gap-2 text-sm">
              <span className="font-mono">{r.full_name}</span>
              <Chip tone={r.permission === 'write' ? 'info' : 'muted'}>
                {r.permission}
              </Chip>
              {canManage && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => {
                    const [owner, name] = r.full_name.split('/')
                    void write('teams.repos.remove', {
                      ...at,
                      owner,
                      repo: name,
                    }).then(done)
                  }}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
          {team.repos.length === 0 && (
            <li className="text-sm text-muted-foreground">None yet.</li>
          )}
        </ul>
        {canManage && grantable.length > 0 && (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!repo) return
              const [owner, name] = repo.split('/')
              void write('teams.repos.set', {
                ...at,
                owner,
                repo: name,
                body: { permission: level },
              }).then((r) => {
                done(r)
                setRepo('')
              })
            }}
          >
            <Select
              aria-label="Repository"
              value={repo}
              onValueChange={(v) => setRepo(String(v))}
            >
              <SelectItem value="" disabled>
                Give a repository
              </SelectItem>
              {grantable.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </Select>
            <Select
              aria-label="Permission"
              value={level}
              onValueChange={(v) => setLevel(v as 'read' | 'write')}
            >
              <SelectItem value="write">Write</SelectItem>
              <SelectItem value="read">Read</SelectItem>
            </Select>
            <Button size="sm" type="submit" variant="outline" disabled={!repo}>
              Give
            </Button>
          </form>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Modal
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete ${team.name}?`}
        description="Its people keep their membership; what the team gave them goes."
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleting(false)}>
            Cancel
          </Button>
          <Button
            variant="brand"
            onClick={() =>
              void write('teams.delete', at).then((r) => {
                done(r)
                if (!r.error) setDeleting(false)
              })
            }
          >
            Delete
          </Button>
        </div>
      </Modal>
    </Panel>
  )
}
