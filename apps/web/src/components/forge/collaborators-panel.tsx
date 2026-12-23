import * as React from 'react'
import { Link } from '@tanstack/react-router'
import { Chip, Panel } from './bits'
import type { Repo } from '~/lib/model/data'
import { Button } from '~/components/ui/button'
import { field } from '~/components/ui/input'
import { useMe } from '~/lib/auth/accounts'
import { useOp, useOpMaybe, useWrite } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

/**
 * People outside the account who can write to this repository, and the
 * ones invited who have not answered. Owners and admins invite and remove.
 */
export function CollaboratorsPanel({ repo }: { repo: Repo }) {
  const at = { owner: repo.owner, repo: repo.name }
  const list = useOp('collaborators.list', at).data
  const write = useWrite()
  const [login, setLogin] = React.useState('')
  const [error, setError] = React.useState('')
  const [note, setNote] = React.useState('')
  const invite = async () => {
    setError('')
    setNote('')
    const r = await write('collaborators.invite', {
      ...at,
      login: login.trim(),
    })
    if (r.error) return setError(r.error.message)
    setNote(
      r.data.state === 'active'
        ? `${r.data.login} can already write here.`
        : `${r.data.login} is invited and was told in their inbox.`,
    )
    setLogin('')
  }
  return (
    <section className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold tracking-tight">
          Outside collaborators
        </h2>
        <p className="max-w-[60ch] text-sm text-muted-foreground">
          People who are not in {repo.owner} and can write to this repository,
          once they accept an invitation. People in an organization get access
          through its teams instead.
        </p>
      </div>
      {list.length > 0 && (
        <Panel className="divide-y overflow-hidden">
          {list.map((c) => (
            <div
              key={c.login}
              className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm"
            >
              <span className="font-medium">{c.login}</span>
              {c.state === 'invited' ? (
                <Chip tone="warning">Invited</Chip>
              ) : (
                <Chip tone="success">Can write</Chip>
              )}
              {c.maintainer && <Chip>Maintainer</Chip>}
              {c.invited_by && c.invited_at && (
                <span className="text-xs text-muted-foreground">
                  by {c.invited_by} {timeAgo(c.invited_at)}
                </span>
              )}
              {!c.maintainer && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() =>
                    void write('collaborators.remove', {
                      ...at,
                      login: c.login,
                    }).then((r) => setError(r.error?.message ?? ''))
                  }
                >
                  {c.state === 'invited' ? 'Withdraw' : 'Remove'}
                </Button>
              )}
            </div>
          ))}
        </Panel>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (login.trim()) void invite()
        }}
      >
        <input
          aria-label="Handle to invite"
          className={`${field} h-9 max-w-xs`}
          placeholder="handle"
          value={login}
          onChange={(e) => setLogin(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={!login.trim()}>
          Invite
        </Button>
      </form>
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  )
}

/** Repositories someone invited you to write to, waiting for an answer. */
export function RepoInvitations() {
  const me = useMe()
  const list =
    useOpMaybe('repository_invitations.list', {}, Boolean(me))?.data ?? []
  const write = useWrite()
  const [error, setError] = React.useState('')
  if (!list.length) return null
  const answer = (id: string, accept: boolean) =>
    void write(
      accept
        ? 'repository_invitations.accept'
        : 'repository_invitations.decline',
      { id },
    ).then((r) => setError(r.error?.message ?? ''))
  return (
    <Panel className="mb-6 space-y-2 p-4">
      <h2 className="text-sm font-semibold">Invitations</h2>
      <ul className="space-y-2">
        {list.map((i) => {
          const [owner, name] = i.repo.split('/')
          return (
            <li
              key={i.id}
              className="flex flex-wrap items-center gap-2 text-sm"
            >
              <span>
                {i.invited_by} invited you to write to{' '}
                <Link
                  to="/$handle/$repo"
                  params={{ handle: owner, repo: name }}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {i.repo}
                </Link>
                .
              </span>
              <span className="text-xs text-muted-foreground">
                Until {new Date(i.expires_at).toLocaleDateString()}
              </span>
              <span className="ml-auto flex gap-1.5">
                <Button
                  size="sm"
                  variant="brand"
                  onClick={() => answer(i.id, true)}
                >
                  Accept
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => answer(i.id, false)}
                >
                  Decline
                </Button>
              </span>
            </li>
          )
        })}
      </ul>
      {error && <p className="text-sm text-danger">{error}</p>}
    </Panel>
  )
}
