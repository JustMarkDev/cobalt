import * as React from 'react'
import { PlusIcon } from '@phosphor-icons/react'
import type { OAuthApp } from '@cobaltforge/sdk'
import { Panel, SectionLabel } from './bits'
import { CopyField } from './repo-shell'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { Textarea, field } from '~/components/ui/input'
import { useOp, useWrite } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

const lines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)

/**
 * OAuth applications you registered, so people can sign in to them with
 * their account here. Public clients with PKCE: an id, no secret.
 */
export function AppsPanel() {
  const apps = useOp('apps.list', {}).data
  const [editing, setEditing] = React.useState<OAuthApp | 'new' | null>(null)
  return (
    <section className="space-y-3">
      <SectionLabel>Your OAuth applications</SectionLabel>
      <p className="max-w-prose text-sm text-muted-foreground">
        For a service of yours that people sign in to with their account here.
        It sends them to the address below with its client id and PKCE; they
        approve the scopes it asks for, under your name.
      </p>
      {apps.length > 0 && (
        <Panel as="div" className="divide-y">
          {apps.map((a) => (
            <div key={a.id} className="space-y-2 px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{a.name}</span>
                {a.homepage && (
                  <a
                    href={a.homepage}
                    className="text-xs text-muted-foreground underline-offset-4 hover:underline"
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {a.homepage}
                  </a>
                )}
                <span className="ml-auto text-xs text-muted-foreground">
                  registered {timeAgo(a.created_at)}
                </span>
                <Button size="sm" variant="ghost" onClick={() => setEditing(a)}>
                  Edit
                </Button>
              </div>
              <CopyField prefix="client_id" value={a.client_id} />
              <p className="text-xs text-muted-foreground">
                Sends people back to {a.redirect_uris.join(', ')}. Approve at{' '}
                <code className="font-mono">{a.authorize_url}</code>.
              </p>
            </div>
          ))}
        </Panel>
      )}
      <Button size="sm" variant="outline" onClick={() => setEditing('new')}>
        <PlusIcon className="size-4" />
        Register an application
      </Button>
      {editing && (
        <AppForm
          app={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}

function AppForm({
  app,
  onClose,
}: {
  app: OAuthApp | null
  onClose: () => void
}) {
  const write = useWrite()
  const [name, setName] = React.useState(app?.name ?? '')
  const [uris, setUris] = React.useState(app?.redirect_uris.join('\n') ?? '')
  const [homepage, setHomepage] = React.useState(app?.homepage ?? '')
  const [description, setDescription] = React.useState(app?.description ?? '')
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)
  const body = {
    name: name.trim(),
    redirect_uris: lines(uris),
    homepage: homepage.trim() || null,
    description: description.trim(),
  }
  const save = async () => {
    setBusy(true)
    const r = app
      ? await write('apps.update', { id: app.id, body })
      : await write('apps.create', { body })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    onClose()
  }
  const remove = async () => {
    if (!app) return
    setBusy(true)
    const r = await write('apps.delete', { id: app.id })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={app ? `Edit ${app.name}` : 'Register an application'}
      description="People see its name, your account and its home page when they approve it."
    >
      <form
        className="space-y-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label className="block space-y-1">
          <span className="font-medium">Name</span>
          <input
            className={`${field} h-9`}
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>
        <label className="block space-y-1">
          <span className="font-medium">Redirect addresses, one per line</span>
          <Textarea
            rows={2}
            value={uris}
            onChange={(e) => setUris(e.target.value)}
            placeholder="https://tides.example.com/auth/callback"
          />
          <span className="block text-xs text-muted-foreground">
            https, or http on 127.0.0.1, [::1] or localhost. Up to five.
          </span>
        </label>
        <label className="block space-y-1">
          <span className="font-medium">Home page</span>
          <input
            className={`${field} h-9`}
            type="url"
            value={homepage}
            onChange={(e) => setHomepage(e.target.value)}
            placeholder="https://tides.example.com"
          />
        </label>
        <label className="block space-y-1">
          <span className="font-medium">Description</span>
          <input
            className={`${field} h-9`}
            value={description}
            maxLength={300}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <div className="flex items-center gap-2">
          {app &&
            (deleting ? (
              <span className="flex items-center gap-2">
                <span className="text-muted-foreground">Delete it?</span>
                <Button
                  size="sm"
                  type="button"
                  variant="outline"
                  onClick={() => void remove()}
                >
                  Yes, delete
                </Button>
              </span>
            ) : (
              <Button
                size="sm"
                type="button"
                variant="ghost"
                onClick={() => setDeleting(true)}
              >
                Delete
              </Button>
            ))}
          <span className="ml-auto flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="brand"
              disabled={busy || !body.name || body.redirect_uris.length === 0}
            >
              {app ? 'Save' : 'Register'}
            </Button>
          </span>
        </div>
        {app && deleting && (
          <p className="text-xs text-muted-foreground">
            Nobody can approve it again, and people who did are signed out of it
            within an hour.
          </p>
        )}
      </form>
    </Modal>
  )
}
