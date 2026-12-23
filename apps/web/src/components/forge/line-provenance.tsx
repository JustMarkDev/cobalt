import * as React from 'react'
import { Link } from '@tanstack/react-router'
import { receiptText } from './bits'
import type { Repo } from '~/lib/model/data'
import { Modal } from '~/components/ui/dialog'
import { useOp, useOpMaybe } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

type BlameLine = {
  line: number
  sha: string
  author: { name: string; email: string }
  date: string
  summary: string
}

/** Consecutive lines last written by the same commit. */
function hunksOf(lines: Array<BlameLine>) {
  const out: Array<{ first: BlameLine; lines: Array<BlameLine> }> = []
  for (const l of lines) {
    const last = out.at(-1)
    if (last && last.first.sha === l.sha) last.lines.push(l)
    else out.push({ first: l, lines: [l] })
  }
  return out
}

/**
 * Who last wrote each line, from git blame, grouped by commit. A line opens
 * the line panel: its change, patch set and receipt.
 */
export function BlameView({
  repo,
  path,
  sha,
  contents,
  onLine,
}: {
  repo: Repo
  path: string
  sha: string
  contents: string
  onLine: (line: number) => void
}) {
  const blame = useOp('git.blame', {
    owner: repo.owner,
    repo: repo.name,
    path,
    ref: sha,
  })
  const text = contents.split('\n')
  const hunks = React.useMemo(() => hunksOf(blame.lines), [blame.lines])
  return (
    <div className="max-h-[36rem] overflow-auto">
      <table className="w-full border-collapse font-mono text-[12.5px] leading-5">
        <caption className="sr-only">
          Blame for {path}: the commit that last wrote each line
        </caption>
        <tbody>
          {hunks.map((h) =>
            h.lines.map((l, i) => (
              <tr
                key={l.line}
                className={i === 0 ? 'border-t first:border-t-0' : undefined}
              >
                {i === 0 && (
                  <td
                    rowSpan={h.lines.length}
                    className="w-72 max-w-72 border-r bg-muted/30 px-3 py-1 align-top font-sans text-xs"
                  >
                    <Link
                      to="/$handle/$repo/commit/$sha"
                      params={{
                        handle: repo.owner,
                        repo: repo.name,
                        sha: h.first.sha,
                      }}
                      className="block truncate font-medium text-foreground hover:underline"
                      title={h.first.summary}
                    >
                      {h.first.summary}
                    </Link>
                    <span className="block truncate text-muted-foreground">
                      {h.first.author.name}, {timeAgo(h.first.date)} ·{' '}
                      <span className="font-mono">
                        {h.first.sha.slice(0, 7)}
                      </span>
                    </span>
                  </td>
                )}
                <td className="w-12 pr-2 text-right align-top text-muted-foreground select-none">
                  <button
                    type="button"
                    onClick={() => onLine(l.line)}
                    aria-label={`Line ${l.line}: why is it here?`}
                    className="w-full rounded-sm text-right focus-ring-inset hover:text-foreground"
                  >
                    {l.line}
                  </button>
                </td>
                <td className="px-3 align-top whitespace-pre">
                  {text[l.line - 1] ?? ''}
                </td>
              </tr>
            )),
          )}
        </tbody>
      </table>
      {blame.has_more && (
        <p className="border-t px-4 py-2 font-sans text-xs text-muted-foreground">
          Blame stops at the first 5,000 lines.
        </p>
      )}
    </div>
  )
}

export function LineProvenance({
  repo,
  path,
  line,
  gitRef,
  change,
  onClose,
}: {
  repo: Repo
  path: string
  line: number | null
  gitRef?: string
  change?: number
  onClose: () => void
}) {
  const open = line !== null
  const p = useOpMaybe(
    'repos.provenance',
    {
      owner: repo.owner,
      repo: repo.name,
      path,
      line: line ?? 1,
      ...(change ? { change } : gitRef ? { ref: gitRef } : {}),
    },
    open,
  )
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Line ${line ?? ''}: who, when and why`}
      description={path}
      wide
    >
      {p === undefined ? (
        <p className="text-sm text-muted-foreground">Following the line…</p>
      ) : p === null ? (
        <p className="text-sm text-muted-foreground">
          This line could not be followed back.
        </p>
      ) : (
        <dl className="space-y-4 text-sm">
          {p.commit && (
            <Row label="Commit">
              <Link
                to="/$handle/$repo/commit/$sha"
                params={{
                  handle: repo.owner,
                  repo: repo.name,
                  sha: p.commit.sha,
                }}
                className="font-medium hover:underline"
              >
                {p.commit.message.split('\n')[0]}
              </Link>
              <p className="text-xs text-muted-foreground">
                <span className="font-mono">{p.commit.sha.slice(0, 7)}</span> by{' '}
                {p.commit.author.name}, {timeAgo(p.commit.date)}
              </p>
            </Row>
          )}
          <Row label="Change">
            {p.change ? (
              <Link
                to="/$handle/$repo/$tab"
                params={{ handle: repo.owner, repo: repo.name, tab: 'changes' }}
                search={{ n: p.change.number }}
                className="font-medium hover:underline"
              >
                #{p.change.number} {p.change.title}
              </Link>
            ) : (
              <span className="text-muted-foreground">
                No change here brought this line in.
              </span>
            )}
            {p.patch_set !== null && (
              <p className="text-xs text-muted-foreground">
                Written in patch set {p.patch_set}
              </p>
            )}
          </Row>
          <Row label="Receipt">
            {receiptText(p.via) ? (
              <p>{receiptText(p.via)}</p>
            ) : (
              <span className="text-muted-foreground">
                Nothing was declared for it.
              </span>
            )}
            {p.via?.model && (
              <p className="text-xs text-muted-foreground">
                The model is what the tool declared; it is not verified.
              </p>
            )}
          </Row>
        </dl>
      )}
    </Modal>
  )
}

function Row({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3">
      <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="min-w-0 space-y-1">{children}</dd>
    </div>
  )
}
