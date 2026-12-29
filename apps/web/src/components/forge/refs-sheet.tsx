import * as React from 'react'
import { useNavigate } from '@tanstack/react-router'
import {
  CaretDownIcon,
  CheckIcon,
  GitBranchIcon,
  GitDiffIcon,
  LockSimpleIcon,
  MagnifyingGlassIcon,
  TagIcon,
} from '@phosphor-icons/react'
import { cn } from 'cn'
import type { Repo } from '~/lib/model/data'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { Input } from '~/components/ui/input'
import { Segmented } from '~/components/ui/tabs'
import { useOp, useOpMaybe } from '~/lib/forge'
import { audienceOf } from '~/lib/visibility'

const short = (ref: string) =>
  /^[0-9a-f]{40}$/.test(ref) ? ref.slice(0, 7) : ref

export function RefsButton({
  repo,
  gitRef,
  path,
}: {
  repo: Repo
  gitRef: string | undefined
  path: string | undefined
}) {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <Button
        variant="outline"
        aria-haspopup="dialog"
        aria-label={`Branch or tag: ${gitRef ?? 'default branch'}. Change`}
        onClick={() => setOpen(true)}
        className="max-w-56"
      >
        <GitBranchIcon />
        <span className="truncate">
          {gitRef ? short(gitRef) : repo.defaultBranch}
        </span>
        <CaretDownIcon className="text-muted-foreground" />
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Branches and tags"
        wide
      >
        <React.Suspense
          fallback={<p className="text-sm text-muted-foreground">Loading…</p>}
        >
          <RefsList
            repo={repo}
            gitRef={gitRef}
            path={path}
            onDone={() => setOpen(false)}
          />
        </React.Suspense>
      </Modal>
    </>
  )
}

function RefsList({
  repo,
  gitRef,
  path,
  onDone,
}: {
  repo: Repo
  gitRef: string | undefined
  path: string | undefined
  onDone: () => void
}) {
  const navigate = useNavigate()
  const [kind, setKind] = React.useState<'branch' | 'tag'>('branch')
  const [q, setQ] = React.useState('')
  const refs = useOp('git.refs', {
    owner: repo.owner,
    repo: repo.name,
    limit: 200,
  }).data
  const rules =
    useOpMaybe('access_rules.list', { owner: repo.owner, repo: repo.name })
      ?.data ?? []
  const def = refs.find((r) => r.is_default)?.name ?? repo.defaultBranch
  const current = gitRef ?? def
  const needle = q.trim().toLowerCase()
  const shown = refs.filter(
    (r) =>
      r.kind === kind && (!needle || r.name.toLowerCase().includes(needle)),
  )
  const counts = {
    branch: refs.filter((r) => r.kind === 'branch').length,
    tag: refs.filter((r) => r.kind === 'tag').length,
  }
  const go = (search: Record<string, string | undefined>) => {
    onDone()
    void navigate({
      to: '/$handle/$repo/$tab',
      params: { handle: repo.owner, repo: repo.name, tab: 'code' },
      search,
    })
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="Kind"
          value={kind}
          onChange={setKind}
          options={[
            ['branch', `Branches ${counts.branch}`],
            ['tag', `Tags ${counts.tag}`],
          ]}
        />
        <div className="relative min-w-40 flex-1">
          <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={kind === 'branch' ? 'Find a branch' : 'Find a tag'}
            aria-label={kind === 'branch' ? 'Find a branch' : 'Find a tag'}
            className="pl-8"
            autoFocus
          />
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          {needle
            ? `No ${kind === 'branch' ? 'branch' : 'tag'} matches “${q.trim()}”.`
            : kind === 'branch'
              ? 'No branches.'
              : 'No tags yet. A release makes one.'}
        </p>
      ) : (
        <ul className="max-h-80 divide-y overflow-y-auto rounded-xl border">
          {shown.map((r) => {
            const on = r.name === current
            const closed =
              r.kind === 'branch' && audienceOf(rules, r.name) !== 'public'
            const Icon =
              r.kind === 'tag'
                ? TagIcon
                : closed
                  ? LockSimpleIcon
                  : GitBranchIcon
            return (
              <li
                key={`${r.kind}:${r.name}`}
                className="flex items-center gap-2 px-2 py-1"
              >
                <button
                  type="button"
                  onClick={() =>
                    go({
                      ref: r.is_default ? undefined : r.name,
                      path,
                    })
                  }
                  aria-current={on ? 'true' : undefined}
                  className={cn(
                    'flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm focus-ring-inset hover:bg-muted',
                    on && 'font-medium',
                  )}
                >
                  <Icon
                    aria-label={closed ? 'Private' : undefined}
                    className={cn(
                      'size-4 shrink-0 text-muted-foreground',
                      closed && 'text-warning',
                    )}
                  />
                  <span className="truncate">{r.name}</span>
                  {r.is_default && (
                    <span className="rounded-full border px-1.5 text-[11px] text-muted-foreground">
                      default
                    </span>
                  )}
                  <span className="ml-auto font-mono text-xs text-muted-foreground">
                    {r.sha.slice(0, 7)}
                  </span>
                  {on && <CheckIcon className="size-4 shrink-0 text-brand" />}
                </button>
                {r.kind === 'branch' && !r.is_default && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      go({ view: 'compare', ref: r.name, base: def })
                    }
                    aria-label={`Compare ${r.name} with ${def}`}
                  >
                    <GitDiffIcon /> Compare
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
