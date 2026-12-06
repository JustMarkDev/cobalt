import * as React from 'react'
import { useNavigate } from '@tanstack/react-router'
import {
  DownloadSimpleIcon,
  PlayIcon,
  ShieldCheckIcon,
} from '@phosphor-icons/react'
import type { PipelineRun, Workflow } from '@cobaltforge/sdk'
import { Chip, Panel } from './bits'
import type { Repo } from '~/lib/model/data'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { Select, SelectItem } from '~/components/ui/select'
import { field } from '~/components/ui/input'
import { useMe } from '~/lib/auth/accounts'
import { useOpMaybe, useWrite } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

const size = (n: number) =>
  n < 1024
    ? `${n} B`
    : n < 1 << 20
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / (1 << 20)).toFixed(1)} MB`

/**
 * Start a workflow by hand: pick it and the branch, fill in its inputs as
 * the file declares them.
 */
export function RunWorkflow({ repo }: { repo: Repo }) {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <PlayIcon className="size-4" />
        Run workflow
      </Button>
      {open && <DispatchDialog repo={repo} onClose={() => setOpen(false)} />}
    </>
  )
}

function DispatchDialog({
  repo,
  onClose,
}: {
  repo: Repo
  onClose: () => void
}) {
  const at = { owner: repo.owner, repo: repo.name }
  const workflows = useOpMaybe('workflows.list', at)?.data
  const write = useWrite()
  const navigate = useNavigate()
  const [file, setFile] = React.useState('')
  const [branch, setBranch] = React.useState(repo.defaultBranch)
  const [values, setValues] = React.useState<Record<string, string>>({})
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const chosen: Workflow | undefined =
    workflows?.find((w) => w.file === file) ?? workflows?.[0]
  const inputs = chosen?.dispatch?.inputs ?? []

  const start = async () => {
    if (!chosen) return
    setBusy(true)
    setError('')
    const given = Object.fromEntries(
      Object.entries(values).filter(([k]) => inputs.some((i) => i.name === k)),
    )
    const r = await write('pipelines.start', {
      ...at,
      body: {
        workflow: chosen.name,
        branch,
        ...(Object.keys(given).length ? { inputs: given } : {}),
      },
    })
    setBusy(false)
    if (r.error) return setError(r.error.message)
    onClose()
    void navigate({
      to: '/$handle/$repo/$tab',
      params: { handle: repo.owner, repo: repo.name, tab: 'pipelines' },
      search: { n: r.data.number },
    })
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Run a workflow"
      description="Planned from its file on the branch you pick, as it is now."
    >
      {!workflows && (
        <p className="text-sm text-muted-foreground">Reading the workflows…</p>
      )}
      {workflows?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No workflow files in{' '}
          <code className="font-mono text-xs">.github/workflows</code> on{' '}
          {repo.defaultBranch}.
        </p>
      )}
      {chosen && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            void start()
          }}
        >
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Workflow</span>
            <Select
              aria-label="Workflow"
              value={chosen.file}
              onValueChange={(v) => {
                setFile(String(v))
                setValues({})
              }}
            >
              {workflows!.map((w) => (
                <SelectItem key={w.file} value={w.file}>
                  {w.name}
                </SelectItem>
              ))}
            </Select>
            <span className="block text-xs text-muted-foreground">
              {chosen.file}
              {chosen.dispatch
                ? ''
                : ' · has no workflow_dispatch: it runs as if pushed'}
            </span>
          </label>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Branch</span>
            <input
              className={`${field} h-9`}
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              required
            />
          </label>
          {inputs.map((i) => {
            const v = (values[i.name] as string | undefined) ?? i.default ?? ''
            const set = (x: string) => setValues((o) => ({ ...o, [i.name]: x }))
            return (
              <label key={i.name} className="block space-y-1 text-sm">
                <span className="font-medium">
                  {i.name}
                  {i.required && <span className="text-danger"> *</span>}
                </span>
                {i.type === 'boolean' ? (
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={v === 'true'}
                      onChange={(e) => set(String(e.target.checked))}
                    />
                    <span className="text-muted-foreground">
                      {i.description || 'On'}
                    </span>
                  </span>
                ) : i.options.length ? (
                  <Select
                    aria-label={i.name}
                    value={v}
                    onValueChange={(x) => set(String(x))}
                  >
                    <SelectItem value="" disabled>
                      Choose
                    </SelectItem>
                    {i.options.map((o) => (
                      <SelectItem key={o} value={o}>
                        {o}
                      </SelectItem>
                    ))}
                  </Select>
                ) : (
                  <input
                    className={`${field} h-9`}
                    type={i.type === 'number' ? 'number' : 'text'}
                    value={v}
                    required={i.required}
                    onChange={(e) => set(e.target.value)}
                  />
                )}
                {i.type !== 'boolean' && i.description && (
                  <span className="block text-xs text-muted-foreground">
                    {i.description}
                  </span>
                )}
              </label>
            )
          })}
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={busy}>
              {busy ? 'Starting' : 'Run'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}

/**
 * What a run deploys and keeps: jobs waiting for an environment's
 * reviewer (who can answer here), and the files its jobs kept.
 */
export function RunDeploy({ repo, run }: { repo: Repo; run: PipelineRun }) {
  const me = useMe()
  const at = { owner: repo.owner, repo: repo.name }
  const envs = useOpMaybe('environments.list', at)?.data
  const write = useWrite()
  const [busy, setBusy] = React.useState<number | null>(null)
  const [error, setError] = React.useState('')
  const [comment, setComment] = React.useState('')
  const deploying = (run.jobs ?? [])
    .map((j, i) => ({ j, n: i + 1 }))
    .filter(({ j }) => j.environment)
  if (!deploying.length && !run.artifacts.length && !run.inputs) return null

  const decide = async (job: number, state: 'approved' | 'rejected') => {
    setBusy(job)
    setError('')
    const r = await write('pipelines.approve', {
      ...at,
      run: run.number,
      job,
      body: { state, ...(comment.trim() ? { comment: comment.trim() } : {}) },
    })
    setBusy(null)
    if (r.error) setError(r.error.message)
    else setComment('')
  }

  return (
    <Panel className="mb-4 space-y-3 p-4">
      {run.inputs && Object.keys(run.inputs).length > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Started with</span>
          {Object.entries(run.inputs).map(([k, v]) => (
            <code
              key={k}
              className="rounded-md border bg-muted/40 px-1.5 py-0.5 font-mono text-xs"
            >
              {k}={v || '""'}
            </code>
          ))}
        </p>
      )}
      {deploying.map(({ j, n }) => {
        const env = j.environment!
        const reviewers =
          envs?.find((e) => e.name === env.name)?.reviewers ?? []
        const mine =
          me &&
          reviewers.some((h) => h.toLowerCase() === me.handle.toLowerCase())
        const a = env.approval
        return (
          <div key={n} className="space-y-2">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <ShieldCheckIcon className="size-4 text-muted-foreground" />
              <span className="font-medium">{j.name}</span>
              <span className="text-muted-foreground">deploys to</span>
              <Chip tone={env.name === 'production' ? 'warning' : 'info'}>
                {env.name}
              </Chip>
              {a?.state === 'approved' && (
                <span className="text-muted-foreground">
                  approved by {a.by} {a.at ? timeAgo(a.at) : ''}
                  {a.comment ? `: ${a.comment}` : ''}
                </span>
              )}
              {a?.state === 'rejected' && (
                <span className="text-danger">
                  rejected by {a.by}
                  {a.comment ? `: ${a.comment}` : ''}
                </span>
              )}
              {a?.state === 'pending' && (
                <span className="text-muted-foreground">
                  waits for{' '}
                  {reviewers.length ? reviewers.join(', ') : 'a reviewer'}
                </span>
              )}
            </p>
            {a?.state === 'pending' && mine && (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <input
                  aria-label="Comment"
                  className={`${field} h-8 max-w-xs`}
                  placeholder="Comment (optional)"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
                <Button
                  size="sm"
                  variant="brand"
                  disabled={busy !== null}
                  onClick={() => void decide(n, 'approved')}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => void decide(n, 'rejected')}
                >
                  Reject
                </Button>
              </div>
            )}
          </div>
        )
      })}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      {run.artifacts.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-sm font-medium">Artifacts</h3>
          <ul className="space-y-1">
            {run.artifacts.map((x) => (
              <li
                key={x.name}
                className="flex flex-wrap items-center gap-2 text-sm"
              >
                {x.expired ? (
                  <span className="text-muted-foreground line-through">
                    {x.filename}
                  </span>
                ) : (
                  <a
                    href={x.download_url}
                    className="inline-flex items-center gap-1.5 underline-offset-4 hover:underline"
                    download={x.filename}
                  >
                    <DownloadSimpleIcon className="size-4" />
                    {x.name}
                  </a>
                )}
                <span className="text-xs text-muted-foreground">
                  {size(x.size)} ·{' '}
                  {x.expired
                    ? 'expired'
                    : `kept until ${new Date(x.expires_at).toLocaleDateString()}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  )
}
