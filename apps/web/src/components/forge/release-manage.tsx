import * as React from 'react'
import {
  ArrowCounterClockwiseIcon,
  DotsThreeIcon,
  LockSimpleIcon,
  NotePencilIcon,
  ProhibitIcon,
  TagIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import { Chip, Panel } from './bits'
import { PublishRelease } from './release-publish'
import type { Release, Repo } from '~/lib/model/data'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { Dropdown, MenuItem, MenuSeparator } from '~/components/ui/menu'
import { Textarea, field } from '~/components/ui/input'
import { useOpMaybe, useWrite } from '~/lib/forge'

const lines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)

/**
 * What someone who can write does with a release: publish a draft, edit
 * it, withdraw or restore it, delete it. An immutable one can only be
 * withdrawn, and says so.
 */
export function ReleaseControls({
  repo,
  release,
}: {
  repo: Repo
  release: Release
}) {
  const write = useWrite()
  const at = { owner: repo.owner, repo: repo.name, tag: release.version }
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [editing, setEditing] = React.useState(false)
  const [withdrawing, setWithdrawing] = React.useState(false)
  const [deleting, setDeleting] = React.useState(false)
  const [reason, setReason] = React.useState('')

  const act = async (
    run: () => Promise<{ error: { message: string } | null }>,
  ) => {
    setBusy(true)
    setError('')
    const r = await run()
    setBusy(false)
    if (r.error) setError(r.error.message)
    return !r.error
  }

  return (
    <>
      <div className="flex items-center gap-2 text-sm">
        {release.draft && <Chip tone="warning">Draft</Chip>}
        {release.immutable && !release.draft && (
          <span
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
            title="Its notes and files never change. It can only be withdrawn."
          >
            <LockSimpleIcon className="size-4" />
            Immutable
          </span>
        )}
        {release.draft && (
          <Button
            size="sm"
            variant="brand"
            disabled={busy}
            onClick={() =>
              void act(() =>
                write('releases.update', { ...at, body: { draft: false } }),
              )
            }
          >
            Publish
          </Button>
        )}
        <Dropdown
          trigger={
            <Button
              size="icon-sm"
              aria-label={`Manage ${release.version}`}
              title={`Manage ${release.version}`}
              disabled={busy}
            >
              <DotsThreeIcon weight="bold" />
            </Button>
          }
        >
          {!release.immutable && (
            <MenuItem onClick={() => setEditing(true)}>
              <NotePencilIcon /> Edit
            </MenuItem>
          )}
          {!release.draft &&
            (release.withdrawn ? (
              <MenuItem
                onClick={() =>
                  void act(() =>
                    write('releases.update', {
                      ...at,
                      body: { withdrawn: null },
                    }),
                  )
                }
              >
                <ArrowCounterClockwiseIcon /> Put it back
              </MenuItem>
            ) : (
              <MenuItem onClick={() => setWithdrawing(true)}>
                <ProhibitIcon /> Withdraw
              </MenuItem>
            ))}
          {!release.immutable && (
            <>
              <MenuSeparator />
              <MenuItem
                className="text-danger [&_svg]:text-danger"
                onClick={() => setDeleting(true)}
              >
                <TrashIcon /> Delete
              </MenuItem>
            </>
          )}
        </Dropdown>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}

      {editing && (
        <EditRelease
          repo={repo}
          release={release}
          onClose={() => setEditing(false)}
        />
      )}
      <Modal
        open={withdrawing}
        onClose={() => setWithdrawing(false)}
        title={`Withdraw ${release.version}`}
        description="It stays listed with your reason, and its files stop downloading. You can put it back."
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void act(() =>
              write('releases.update', {
                ...at,
                body: { withdrawn: reason.trim() },
              }),
            ).then((ok) => ok && setWithdrawing(false))
          }}
        >
          <input
            aria-label="Why"
            className={`${field} h-9`}
            placeholder="Built from the wrong commit. Use v1.2.1."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setWithdrawing(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="brand"
              disabled={!reason.trim() || busy}
            >
              Withdraw
            </Button>
          </div>
        </form>
      </Modal>
      <Modal
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete ${release.version}?`}
        description="The release goes with its files and their download counts. The tag stays in git."
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleting(false)}>
            Cancel
          </Button>
          <Button
            variant="brand"
            disabled={busy}
            onClick={() =>
              void act(() => write('releases.delete', at)).then(
                (ok) => ok && setDeleting(false),
              )
            }
          >
            Delete
          </Button>
        </div>
      </Modal>
    </>
  )
}

function EditRelease({
  repo,
  release,
  onClose,
}: {
  repo: Repo
  release: Release
  onClose: () => void
}) {
  const write = useWrite()
  const [title, setTitle] = React.useState(release.title)
  const [added, setAdded] = React.useState(release.notes.added.join('\n'))
  const [changed, setChanged] = React.useState(release.notes.changed.join('\n'))
  const [fixed, setFixed] = React.useState(release.notes.fixed.join('\n'))
  const [prerelease, setPrerelease] = React.useState(!!release.prerelease)
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const save = async () => {
    setBusy(true)
    const r = await write('releases.update', {
      owner: repo.owner,
      repo: repo.name,
      tag: release.version,
      body: {
        title: title.trim(),
        notes: {
          added: lines(added),
          changed: lines(changed),
          fixed: lines(fixed),
        },
        prerelease,
      },
    })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    onClose()
  }
  return (
    <Modal open onClose={onClose} title={`Edit ${release.version}`} wide>
      <form
        className="space-y-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label className="block space-y-2">
          <span className="text-muted-foreground">Title</span>
          <input
            className={`${field} h-9`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </label>
        {(
          [
            ['Added', added, setAdded],
            ['Changed', changed, setChanged],
            ['Fixed', fixed, setFixed],
          ] as const
        ).map(([label, value, set]) => (
          <label key={label} className="block space-y-2">
            <span className="text-muted-foreground">{label}, one per line</span>
            <Textarea
              value={value}
              rows={3}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        ))}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={prerelease}
            onChange={(e) => setPrerelease(e.target.checked)}
          />
          Prerelease
        </label>
        {error && <p className="text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="brand"
            disabled={busy || !title.trim()}
          >
            Save
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** Tags in git, and which have no release yet: one can be drafted from each. */
export function TagsPanel({
  repo,
  canPublish,
}: {
  repo: Repo
  canPublish: boolean
}) {
  const tags =
    useOpMaybe('git.refs', {
      owner: repo.owner,
      repo: repo.name,
      kind: 'tag',
      limit: 100,
    })?.data ?? []
  if (!tags.length)
    return (
      <section id="tags" className="scroll-mt-header space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Tags</h2>
        <p className="text-sm text-muted-foreground">
          No tags yet. Push one (
          <code className="font-mono text-xs">
            git tag v1.0.0 && git push --tags
          </code>
          ) and it shows here, ready to be released.
        </p>
      </section>
    )
  const released = new Set(repo.releases.map((r) => r.version))
  return (
    <section id="tags" className="scroll-mt-header space-y-3">
      <h2 className="text-lg font-semibold tracking-tight">Tags</h2>
      <Panel className="divide-y overflow-hidden">
        {tags.map((t) => (
          <div
            key={t.name}
            className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm"
          >
            <TagIcon className="size-4 text-muted-foreground" />
            <span className="font-mono">{t.name}</span>
            <span className="font-mono text-xs text-muted-foreground">
              {t.sha.slice(0, 7)}
            </span>
            <span className="ml-auto">
              {released.has(t.name) ? (
                <span className="text-xs text-muted-foreground">Released</span>
              ) : canPublish ? (
                <PublishRelease
                  repo={repo}
                  tag={t.name}
                  label="Release this tag"
                />
              ) : (
                <span className="text-xs text-muted-foreground">
                  No release
                </span>
              )}
            </span>
          </div>
        ))}
      </Panel>
    </section>
  )
}
