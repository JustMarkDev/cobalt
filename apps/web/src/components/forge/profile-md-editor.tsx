import * as React from 'react'
import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import { SectionLabel } from './bits'
import { MarkdownBody } from './markdown'
import type { ProfileDocument } from '@cobaltforge/sdk'
import type { FieldProblem } from '~/lib/forge'
import { Button } from '~/components/ui/button'
import { field } from '~/components/ui/input'
import { Segmented } from '~/components/ui/tabs'
import { useOp, useOpMaybe, useWrite } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

/** Where a problem is, in words: the field, or the line of the body. */
const where = (p: FieldProblem) =>
  p.pointer === '/markdown'
    ? 'body'
    : p.pointer === '/source'
      ? 'file'
      : p.pointer.replace(/^\/frontmatter\/?/, '').replace(/\//g, '.') ||
        'frontmatter'

/** profile.md, written by hand: checked as you type, saved as a new version. */
export function ProfileMdEditor({ handle }: { handle: string }) {
  const doc = useOp('profile_md.get', { handle })
  const write = useWrite()
  const [source, setSource] = React.useState(doc.source)
  const [base, setBase] = React.useState(doc.version)
  const [view, setView] = React.useState<'edit' | 'preview'>('edit')
  const [checked, setChecked] = React.useState<{
    for: string
    preview: ProfileDocument | null
    problems: ReadonlyArray<FieldProblem>
    message: string | null
  } | null>(null)
  const [saving, setSaving] = React.useState(false)
  const [saved, setSaved] = React.useState<number | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  // Check the file a moment after typing stops: a dry run of the save.
  React.useEffect(() => {
    let live = true
    const t = setTimeout(() => {
      void write(
        'profile_md.put',
        { handle, body: { source } },
        { dryRun: true },
      ).then((r) => {
        if (!live) return
        setChecked({
          for: source,
          preview: r.data,
          problems: r.error?.errors ?? [],
          message: r.error && !r.error.errors?.length ? r.error.message : null,
        })
      })
    }, 400)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [source, handle, write])

  const current = checked?.for === source ? checked : null
  const problems = current?.problems ?? []
  const changed = source !== doc.source || base !== doc.version
  const save = async () => {
    setSaving(true)
    setError(null)
    const r = await write('profile_md.put', {
      handle,
      body: { source, base_version: base },
    })
    setSaving(false)
    if (r.error) {
      if (r.error.errors?.length)
        setChecked({
          for: source,
          preview: null,
          problems: r.error.errors,
          message: null,
        })
      else setError(r.error.message)
      return
    }
    setBase(r.data.version)
    setSaved(r.data.version)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <SectionLabel>profile.md</SectionLabel>
          <p className="text-sm text-muted-foreground">
            Your public page, as a file: frontmatter for name, bio, status,
            links, pinned and show_achievements; markdown for the rest. Also{' '}
            <code className="font-mono text-xs">cb profile edit</code>.
          </p>
        </div>
        <Segmented
          label="profile.md view"
          value={view}
          onChange={(v) => setView(v === 'preview' ? 'preview' : 'edit')}
          options={[
            ['edit', 'Edit'],
            ['preview', 'Preview'],
          ]}
        />
      </div>

      {view === 'edit' ? (
        <textarea
          aria-label="profile.md"
          value={source}
          spellCheck={false}
          rows={18}
          onChange={(e) => {
            setSource(e.target.value)
            setSaved(null)
          }}
          className={cn(
            field,
            'block w-full resize-y py-3 font-mono text-[13px] leading-relaxed',
            problems.length > 0 && 'border-danger/60',
          )}
        />
      ) : (
        <Preview doc={current?.preview ?? null} />
      )}

      <div aria-live="polite" className="min-h-5 text-sm">
        {problems.length > 0 ? (
          <ul className="space-y-1 rounded-xl border border-danger/40 bg-danger/5 p-3">
            {problems.map((p, i) => (
              <li key={i} className="flex gap-2">
                <code className="shrink-0 font-mono text-xs text-danger">
                  {where(p)}
                </code>
                <span>{p.message}</span>
              </li>
            ))}
          </ul>
        ) : current?.message ? (
          <p className="text-danger">{current.message}</p>
        ) : current ? (
          <p className="text-muted-foreground">
            {new TextEncoder().encode(source).length.toLocaleString('en')} of
            16,384 bytes. No problems.
          </p>
        ) : (
          <p className="text-muted-foreground">Checking…</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="brand"
          disabled={!changed || saving || problems.length > 0}
          onClick={() => void save()}
        >
          {saving ? 'Saving…' : 'Save'}
        </Button>
        {changed && (
          <Button
            variant="ghost"
            onClick={() => {
              setSource(doc.source)
              setBase(doc.version)
            }}
          >
            Discard
          </Button>
        )}
        {saved !== null && (
          <span className="text-sm text-success">Saved as version {saved}</span>
        )}
        {error && <span className="text-sm text-danger">{error}</span>}
        <Link
          to="/$handle"
          params={{ handle }}
          className="ml-auto text-sm underline decoration-border underline-offset-4 hover:text-foreground"
        >
          See your page
        </Link>
      </div>

      <History
        handle={handle}
        onUse={(s) => {
          setSource(s)
          setView('edit')
          setSaved(null)
        }}
      />
    </div>
  )
}

function Preview({ doc }: { doc: ProfileDocument | null }) {
  if (!doc)
    return (
      <p className="rounded-xl border px-4 py-10 text-center text-sm text-muted-foreground">
        Fix the problems below to see it.
      </p>
    )
  return (
    <div className="space-y-4 rounded-xl border p-5">
      <div>
        <p className="text-lg font-semibold">{doc.name}</p>
        {doc.bio && <p className="text-sm">{doc.bio}</p>}
        {doc.status && (
          <p className="mt-2 inline-block rounded-lg border bg-muted/40 px-3 py-1.5 text-sm">
            {doc.status}
          </p>
        )}
      </div>
      {doc.links.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {doc.links.map((l) => (
            <li key={l.url}>
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="underline underline-offset-4"
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      )}
      {doc.pinned.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Pinned: {doc.pinned.join(', ')}
        </p>
      )}
      {doc.markdown && <MarkdownBody source={doc.markdown} html={false} />}
      <p className="text-xs text-muted-foreground">
        Achievements {doc.show_achievements ? 'shown' : 'hidden'}.
      </p>
    </div>
  )
}

function History({
  handle,
  onUse,
}: {
  handle: string
  onUse: (source: string) => void
}) {
  const list = useOpMaybe('profile_md.versions', { handle })?.data ?? []
  if (list.length === 0) return null
  return (
    <details className="rounded-xl border text-sm">
      <summary className="cursor-pointer px-4 py-2.5 text-muted-foreground hover:text-foreground">
        History: {list.length} version{list.length === 1 ? '' : 's'}
      </summary>
      <ul className="divide-y border-t">
        {list.map((v) => (
          <li key={v.version} className="flex items-center gap-3 px-4 py-2">
            <span className="w-10 font-mono tabular-nums">v{v.version}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {v.by} · {timeAgo(v.created_at)}
            </span>
            <Button size="sm" variant="ghost" onClick={() => onUse(v.source)}>
              Edit from this
            </Button>
          </li>
        ))}
      </ul>
    </details>
  )
}
