import * as React from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { cn } from 'cn'
import { File } from '@pierre/diffs/react'
import { FileTree, useFileTree } from '@pierre/trees/react'
import {
  ArrowUpIcon,
  CaretRightIcon,
  ClockIcon,
  CopyIcon,
  DownloadSimpleIcon,
  FileIcon,
  FileTextIcon,
  FolderIcon,
  LinkSimpleIcon,
  LockIcon,
  PencilSimpleIcon,
  PlusIcon,
  SealCheckIcon,
  XCircleIcon,
} from '@phosphor-icons/react'
import { AboutPanel } from './repo-about'
import { Who } from './repo-history'
import { MarkdownBody, ReadmeCard } from './markdown'
import { BlameView, LineProvenance } from './line-provenance'
import { DeleteFileButton, useCanWrite } from './file-editor'
import type { RepoDoc } from './markdown'
import type { Repo } from '~/lib/model/data'
import { codeTheme, reachableCode, useCodeOverflow } from '~/lib/highlight'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { Segmented } from '~/components/ui/tabs'
import { useOp, useOpMaybe } from '~/lib/forge'
import { committerOf, timeAgo } from '~/lib/repo'
import { useIsDark } from '~/lib/theme'

type Entry = { name: string; kind: 'dir' | 'file'; path: string }

function entriesIn(paths: Array<string>, dir: string): Array<Entry> {
  const prefix = dir ? `${dir}/` : ''
  const found = new Map<string, Entry['kind']>()
  for (const p of paths) {
    if (!p.startsWith(prefix)) continue
    const rest = p.slice(prefix.length)
    found.set(rest.split('/')[0], rest.includes('/') ? 'dir' : 'file')
  }
  return [...found.entries()]
    .map(([name, kind]) => ({ name, kind, path: `${prefix}${name}` }))
    .sort((a, b) =>
      a.kind === b.kind
        ? a.name.localeCompare(b.name)
        : a.kind === 'dir'
          ? -1
          : 1,
    )
}

function iconFor(e: Entry) {
  if (e.kind === 'dir') return FolderIcon
  if (e.name.endsWith('.md')) return FileTextIcon
  if (e.path.includes('secrets') || e.name.endsWith('.env')) return LockIcon
  return FileIcon
}

function Crumbs({
  repo,
  path,
  gitRef,
}: {
  repo: Repo
  path: string
  gitRef?: string
}) {
  const parts = path ? path.split('/') : []
  return (
    <nav
      aria-label="Path"
      className="flex flex-wrap items-center gap-1 text-sm"
    >
      <Link
        to="/$handle/$repo/$tab"
        params={{ handle: repo.owner, repo: repo.name, tab: 'code' }}
        search={{ ref: gitRef }}
        className={
          parts.length
            ? 'text-muted-foreground hover:text-foreground'
            : 'font-medium'
        }
      >
        {repo.name}
      </Link>
      {parts.map((part, i) => {
        const to = parts.slice(0, i + 1).join('/')
        const last = i === parts.length - 1
        return (
          <React.Fragment key={to}>
            <CaretRightIcon className="size-3.5 text-muted-foreground/60" />
            {last ? (
              <span className="font-medium">{part}</span>
            ) : (
              <Link
                to="/$handle/$repo/$tab"
                params={{ handle: repo.owner, repo: repo.name, tab: 'code' }}
                search={{ path: to, ref: gitRef }}
                className="text-muted-foreground hover:text-foreground"
              >
                {part}
              </Link>
            )}
          </React.Fragment>
        )
      })}
    </nav>
  )
}

function FilesPanel({
  repo,
  paths,
  gitRef,
  onClose,
}: {
  repo: Repo
  paths: Array<string>
  gitRef?: string
  onClose: () => void
}) {
  const navigate = useNavigate()
  const { model } = useFileTree({
    paths,
    search: true,
    initialExpansion: 1,
    onSelectionChange: ([p]) => {
      if (p && paths.includes(p)) {
        onClose()
        void navigate({
          to: '/$handle/$repo/$tab',
          params: { handle: repo.owner, repo: repo.name, tab: 'code' },
          search: { path: p, ref: gitRef },
        })
      }
    },
  })
  return (
    <div className="pierre">
      <FileTree model={model} className="block h-96" />
    </div>
  )
}

export function CodeBrowser({
  repo,
  path = '',
  gitRef,
  finding,
  onFinding,
}: {
  repo: Repo
  path?: string
  gitRef?: string
  finding: boolean
  onFinding: (open: boolean) => void
}) {
  const dark = useIsDark()
  const overflow = useCodeOverflow()
  const at = { owner: repo.owner, repo: repo.name }
  const atRef = { ...at, ...(gitRef ? { ref: gitRef } : {}) }
  const tree = useOp('git.tree', { ...atRef, recursive: 'true' })
  const canWrite = useCanWrite(repo)
  const paths = React.useMemo(() => tree.entries.map((e) => e.path), [tree])
  const [copied, setCopied] = React.useState(false)
  const [doc, setDoc] = React.useState<RepoDoc>('readme')
  const [why, setWhy] = React.useState<number | null>(null)

  const isFile = paths.includes(path)
  const isDir = !isFile && paths.some((p) => p.startsWith(`${path}/`))
  const dir = isDir
    ? path
    : isFile
      ? path.split('/').slice(0, -1).join('/')
      : ''
  const listing = useOpMaybe(
    'git.tree',
    { ...atRef, path: dir, last_commit: 'true' },
    !isFile,
  )
  const lastOf = React.useMemo(
    () => new Map(listing?.entries.map((e) => [e.path, e.last_commit]) ?? []),
    [listing],
  )
  const [latest] = useOp('git.commits', { ...atRef, limit: 1 }).data
  const total = useOp('repos.contributors', at).data.reduce(
    (n, c) => n + c.commits,
    0,
  )
  const blob = useOpMaybe('git.blob', { ...at, path, ref: tree.ref }, isFile)
  const contents =
    blob?.encoding === 'utf-8'
      ? blob.content
      : blob
        ? `Binary file, ${blob.size.toLocaleString('en')} bytes.`
        : ''
  const preview = blob ? previewOf(path, blob) : null
  const [show, setShow] = React.useState<'preview' | 'code' | 'blame'>(
    'preview',
  )
  const lines = blob?.size === 0 ? 0 : contents.split('\n').length

  return (
    <div className="space-y-4">
      {(isFile || isDir) && <Crumbs repo={repo} path={path} gitRef={gitRef} />}

      {!isFile && (
        <>
          <div
            className={cn(
              'grid grid-cols-1 gap-8',
              !dir && 'lg:grid-cols-[minmax(0,1fr)_300px]',
            )}
          >
            <div className="surface flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/40 px-5 py-3 text-sm">
                <Who who={committerOf(latest)} className="size-6 text-xs" />
                <b className="font-medium">{committerOf(latest).name}</b>
                <Link
                  to="/$handle/$repo/commit/$sha"
                  params={{
                    handle: repo.owner,
                    repo: repo.name,
                    sha: latest.sha,
                  }}
                  className="min-w-0 flex-1 py-0.5 text-muted-foreground hover:text-foreground hover:underline max-sm:basis-full sm:truncate"
                >
                  {latest.message.split('\n')[0]}
                </Link>
                {latest.checks === 'pass' ? (
                  <span className="inline-flex items-center gap-1 text-success">
                    <SealCheckIcon className="size-4" /> checks passed
                  </span>
                ) : latest.checks === 'fail' ? (
                  <span className="inline-flex items-center gap-1 text-danger">
                    <XCircleIcon className="size-4" /> checks failed
                  </span>
                ) : null}
                <span className="font-mono text-xs text-muted-foreground">
                  {latest.sha.slice(0, 7)}
                </span>
                {canWrite && (
                  <Link
                    to="/$handle/$repo/$tab"
                    params={{
                      handle: repo.owner,
                      repo: repo.name,
                      tab: 'code',
                    }}
                    search={{
                      view: 'new',
                      path: dir || undefined,
                      ref: gitRef,
                    }}
                    className="inline-flex items-center gap-1.5 py-0.5 font-medium hover:underline"
                  >
                    <PlusIcon className="size-4 text-muted-foreground" />
                    Add file
                  </Link>
                )}
                <Link
                  to="/$handle/$repo/$tab"
                  params={{ handle: repo.owner, repo: repo.name, tab: 'code' }}
                  search={{ view: 'history', ref: gitRef }}
                  className="inline-flex items-center gap-1.5 py-0.5 font-medium hover:underline"
                >
                  <ClockIcon className="size-4 text-muted-foreground" />
                  {total.toLocaleString('en')}
                  {total >= 1000 ? '+' : ''} commits
                </Link>
              </div>
              <ul className="flex flex-1 flex-col divide-y">
                {dir && (
                  <li>
                    <Link
                      to="/$handle/$repo/$tab"
                      params={{
                        handle: repo.owner,
                        repo: repo.name,
                        tab: 'code',
                      }}
                      search={{
                        path:
                          dir.split('/').slice(0, -1).join('/') || undefined,
                        ref: gitRef,
                      }}
                      className="flex items-center gap-3 px-5 py-2.5 text-sm text-muted-foreground focus-ring-inset hover:bg-muted/50"
                    >
                      <ArrowUpIcon className="size-4" /> Up one folder
                    </Link>
                  </li>
                )}
                {entriesIn(paths, dir).map((e) => {
                  const Icon = iconFor(e)
                  const last = lastOf.get(e.path)
                  return (
                    <li key={e.path} className="flex-1">
                      <Link
                        to="/$handle/$repo/$tab"
                        params={{
                          handle: repo.owner,
                          repo: repo.name,
                          tab: 'code',
                        }}
                        search={{ path: e.path, ref: gitRef }}
                        className="flex h-full items-center gap-3 px-5 py-2.5 text-sm focus-ring-inset hover:bg-muted/50"
                      >
                        <Icon
                          className={
                            e.kind === 'dir'
                              ? 'size-4 shrink-0 text-info'
                              : 'size-4 shrink-0 text-muted-foreground'
                          }
                        />
                        <span className="w-44 shrink-0 truncate font-medium">
                          {e.name}
                        </span>
                        <span className="hidden min-w-0 flex-1 truncate text-muted-foreground md:block">
                          {last?.message}
                        </span>
                        <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">
                          {last && timeAgo(last.date)}
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>

            {!dir && (
              <AboutPanel repo={repo} onOpenLicense={() => setDoc('license')} />
            )}
          </div>

          {!dir && <ReadmeCard repo={repo} doc={doc} onDoc={setDoc} />}
        </>
      )}

      {isFile && (
        <div className="pierre surface overflow-hidden rounded-2xl border bg-card">
          <div className="flex flex-wrap items-center gap-3 border-b px-5 py-3 text-sm">
            <span className="min-w-0 flex-1 truncate font-medium">
              {path.split('/').at(-1)}
            </span>
            {(!preview || preview.code) &&
              blob?.encoding === 'utf-8' &&
              blob.size > 0 && (
                <Segmented
                  label="Show"
                  value={preview ? show : show === 'blame' ? 'blame' : 'code'}
                  onChange={setShow}
                  options={
                    preview
                      ? [
                          ['preview', 'Preview'],
                          ['code', 'Code'],
                          ['blame', 'Blame'],
                        ]
                      : [
                          ['code', 'Code'],
                          ['blame', 'Blame'],
                        ]
                  }
                />
              )}
            <span className="text-xs text-muted-foreground">
              {blob?.size === 0
                ? 'Empty file'
                : preview && (!preview.code || show === 'preview')
                  ? `${blob!.size.toLocaleString('en')} bytes`
                  : show === 'blame'
                    ? `${lines} ${lines === 1 ? 'line' : 'lines'} · click a line to see its change and receipt`
                    : `${lines} ${lines === 1 ? 'line' : 'lines'} · click a line number to see why it is here`}
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void navigator.clipboard.writeText(path)
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              }}
            >
              <CopyIcon /> {copied ? 'Copied' : 'Copy path'}
            </Button>
            {canWrite && blob?.encoding === 'utf-8' && (
              <Button
                size="sm"
                variant="outline"
                nativeButton={false}
                render={
                  <Link
                    to="/$handle/$repo/$tab"
                    params={{
                      handle: repo.owner,
                      repo: repo.name,
                      tab: 'code',
                    }}
                    search={{ view: 'edit', path, ref: gitRef }}
                  />
                }
              >
                <PencilSimpleIcon /> Edit
              </Button>
            )}
            {canWrite && (
              <DeleteFileButton
                repo={repo}
                path={path}
                gitRef={gitRef}
                base={tree.ref}
              />
            )}
            {blob && (
              <FileTools
                repo={repo}
                path={path}
                sha={tree.ref}
                gitRef={gitRef}
                blob={blob}
              />
            )}
          </div>
          {preview && (!preview.code || show === 'preview') ? (
            preview.kind === 'image' ? (
              <div className="flex max-h-[36rem] justify-center overflow-auto bg-[repeating-conic-gradient(var(--muted)_0%_25%,transparent_0%_50%)] bg-[length:16px_16px] p-6">
                <img
                  src={preview.src}
                  alt={path.split('/').at(-1)}
                  className="max-w-full object-contain"
                />
              </div>
            ) : (
              <div className="max-h-[48rem] overflow-auto px-6 py-5">
                <MarkdownBody source={contents} />
              </div>
            )
          ) : show === 'blame' ? (
            <React.Suspense
              fallback={
                <p className="px-5 py-6 text-sm text-muted-foreground">
                  Reading who wrote each line…
                </p>
              }
            >
              <BlameView
                repo={repo}
                path={path}
                sha={tree.ref}
                contents={contents}
                onLine={setWhy}
              />
            </React.Suspense>
          ) : (
            <div className="max-h-[36rem] overflow-auto">
              <File
                key={path}
                file={{ name: path, contents }}
                options={{
                  onPostRender: reachableCode,
                  theme: codeTheme(dark),
                  overflow,
                  disableFileHeader: true,
                  onLineNumberClick: ({ lineNumber }) => setWhy(lineNumber),
                }}
              />
            </div>
          )}
          <LineProvenance
            repo={repo}
            path={path}
            line={why}
            gitRef={tree.ref}
            onClose={() => setWhy(null)}
          />
        </div>
      )}

      <Modal
        open={finding}
        onClose={() => onFinding(false)}
        title="Go to file"
        description="Type to filter, or search the code of this repository."
      >
        <CodeSearchForm repo={repo} onDone={() => onFinding(false)} />
        <FilesPanel
          repo={repo}
          paths={paths}
          gitRef={gitRef}
          onClose={() => onFinding(false)}
        />
      </Modal>
    </div>
  )
}

/** Search this repository's code: the Code tab of /search, narrowed to it. */
function CodeSearchForm({ repo, onDone }: { repo: Repo; onDone: () => void }) {
  const navigate = useNavigate()
  const [text, setText] = React.useState('')
  return (
    <form
      role="search"
      className="mb-3 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        onDone()
        void navigate({
          to: '/search',
          search: {
            q: `${text.trim()} repo:${repo.owner}/${repo.name}`,
            type: 'code',
          },
        })
      }}
    >
      <input
        aria-label="Search the code of this repository"
        placeholder="Search code in this repository"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-3 text-sm focus-ring"
      />
      <Button type="submit" size="sm" variant="outline" disabled={!text.trim()}>
        Search
      </Button>
    </form>
  )
}

const IMAGES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
}

/**
 * How to show a file other than as text: images as images (an SVG in an
 * <img>, where its scripts cannot run), Markdown rendered. `code` says the
 * source can be shown too.
 */
function previewOf(
  path: string,
  blob: { encoding: string; content: string; size: number },
):
  | { kind: 'image'; src: string; code: boolean }
  | { kind: 'markdown'; code: true }
  | null {
  const ext = /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase() ?? ''
  const type = IMAGES[ext]
  if (type && blob.size > 0)
    return blob.encoding === 'base64'
      ? {
          kind: 'image',
          src: `data:${type};base64,${blob.content}`,
          code: false,
        }
      : {
          kind: 'image',
          src: `data:${type};charset=utf-8,${encodeURIComponent(blob.content)}`,
          code: true,
        }
  if (/^(md|markdown|mdx)$/.test(ext) && blob.encoding === 'utf-8')
    return { kind: 'markdown', code: true }
  return null
}

function bytesOf(blob: { encoding: string; content: string }) {
  if (blob.encoding !== 'base64') return new TextEncoder().encode(blob.content)
  const bin = atob(blob.content)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/**
 * Raw, download and a permanent link for the file at the commit shown. The
 * bytes come from the blob already read, so private files work the same.
 */
function FileTools({
  repo,
  path,
  sha,
  gitRef,
  blob,
}: {
  repo: Repo
  path: string
  sha: string
  gitRef?: string
  blob: { encoding: string; content: string }
}) {
  const [linked, setLinked] = React.useState(false)
  const name = path.split('/').at(-1) ?? 'file'
  const open = (download: boolean) => {
    const url = URL.createObjectURL(
      new Blob([bytesOf(blob)], {
        type: download
          ? 'application/octet-stream'
          : 'text/plain;charset=utf-8',
      }),
    )
    const a = document.createElement('a')
    a.href = url
    if (download) a.download = name
    else a.target = '_blank'
    a.rel = 'noopener'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        nativeButton={false}
        render={
          <Link
            to="/$handle/$repo/$tab"
            params={{ handle: repo.owner, repo: repo.name, tab: 'code' }}
            search={{ view: 'history', path, ref: gitRef }}
          />
        }
      >
        <ClockIcon /> History
      </Button>
      <Button size="sm" variant="ghost" onClick={() => open(false)}>
        Raw
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => open(true)}
        aria-label={`Download ${name}`}
      >
        <DownloadSimpleIcon /> Download
      </Button>
      <Button
        size="sm"
        variant="ghost"
        title="Copy a link to this file at this commit"
        onClick={() => {
          const u = new URL(window.location.href)
          u.searchParams.set('ref', sha)
          u.searchParams.set('path', path)
          void navigator.clipboard.writeText(u.toString())
          setLinked(true)
          setTimeout(() => setLinked(false), 1500)
        }}
      >
        <LinkSimpleIcon /> {linked ? 'Copied' : 'Permalink'}
      </Button>
    </>
  )
}
