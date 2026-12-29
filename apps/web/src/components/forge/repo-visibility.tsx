import * as React from 'react'
import {
  EyeIcon,
  FolderLockIcon,
  LockSimpleIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  UsersIcon,
  XIcon,
} from '@phosphor-icons/react'
import { cn } from 'cn'
import { TEAM_READER } from '@cobaltforge/api/access-rules'
import { ErrorLine, Panel } from './bits'
import type { Audience, VisibilityRule } from '~/lib/visibility'
import type { Repo } from '~/lib/model/data'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { Segmented } from '~/components/ui/tabs'
import { Switch } from '~/components/ui/switch'
import { Tip } from '~/components/ui/tooltip'
import { useOp, useOpMaybe, useWrite } from '~/lib/forge'
import {
  audienceOf,
  keepsPrivate,
  readersOf,
  stepsBetween,
  tooMany,
  withDefaultPrivate,
  withReaders,
} from '~/lib/visibility'

const words = (s: string) => s.split(/[\s,]+/).filter(Boolean)

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30)

const look = {
  public: { Icon: EyeIcon, label: 'Public' },
  team: { Icon: LockSimpleIcon, label: 'Team' },
  people: { Icon: UsersIcon, label: 'People' },
} as const

const readerLabel = (r: string) =>
  r === TEAM_READER ? 'Team' : r.replace(/^team:/, '')

export function VisibilityPage({ repo }: { repo: Repo }) {
  const at = { owner: repo.owner, repo: repo.name }
  const rules: Array<VisibilityRule> = useOp('access_rules.list', at).data
  const refs = useOp('git.refs', { ...at, kind: 'branch', limit: 200 }).data
  const main = refs.find((r) => r.is_default)?.name ?? repo.defaultBranch
  const branches = refs.map((r) => r.name)
  const admin = useOpMaybe('repos.permission', at)?.admin ?? false
  const write = useWrite()
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [naming, setNaming] = React.useState<string | null>(null)
  const [q, setQ] = React.useState('')
  const open = repo.visibility === 'private' ? 'Readers' : 'Public'

  const apply = async (next: Array<VisibilityRule>) => {
    if (busy) return false
    if (tooMany(next)) {
      setError('Too many rules')
      return false
    }
    setBusy(true)
    setError(null)
    let failed: string | null = null
    for (const s of stepsBetween(rules, next)) {
      const r =
        s.op === 'delete'
          ? await write('access_rules.delete', { ...at, rule: s.id })
          : await write('access_rules.put', {
              ...at,
              rule: s.rule.id,
              body: {
                kind: s.rule.kind,
                patterns: s.rule.patterns,
                except: s.rule.except,
                readers: s.rule.readers,
              },
            })
      if (r.error) {
        failed = r.error.message
        break
      }
    }
    setBusy(false)
    setError(failed)
    return !failed
  }
  const pick = (branch: string, to: Audience) => {
    if (to === 'people') return setNaming(branch)
    setNaming(null)
    void apply(withReaders(rules, branch, to === 'team' ? [TEAM_READER] : null))
  }

  const needle = q.trim().toLowerCase()
  const listed = [main, ...branches.filter((b) => b !== main)].filter(
    (b) => !needle || b.toLowerCase().includes(needle),
  )

  return (
    <div className="space-y-10">
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold tracking-tight">Branches</h2>
          <label className="flex items-center gap-3 text-sm">
            Private by default
            <Switch
              checked={keepsPrivate(rules)}
              disabled={!admin || busy}
              onCheckedChange={(on) =>
                void apply(withDefaultPrivate(rules, on, branches, main))
              }
            />
          </label>
        </div>
        <ErrorLine error={error} />
        {branches.length > 8 && (
          <div className="relative">
            <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              aria-label="Find a branch"
              placeholder="Find a branch"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-8"
            />
          </div>
        )}
        <Panel as="div" className="overflow-hidden">
          <ul className="divide-y">
            {listed.map((b) => {
              const now = audienceOf(rules, b)
              const { Icon } = look[now]
              const readers = now === 'people' ? readersOf(rules, b) : null
              return (
                <li key={b} className="space-y-3 px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Icon
                      aria-hidden
                      className={cn(
                        'size-4 shrink-0',
                        now === 'public'
                          ? 'text-muted-foreground'
                          : 'text-warning',
                      )}
                    />
                    <span className="min-w-0 flex-1 basis-[calc(100%-2.5rem)] truncate sm:basis-0 font-mono text-sm">
                      {b}
                    </span>
                    {readers && naming !== b && (
                      <span className="truncate text-xs text-muted-foreground">
                        {readers.map(readerLabel).join(', ')}
                      </span>
                    )}
                    {b === main || !admin ? (
                      <span className="text-sm text-muted-foreground">
                        {now === 'public' ? open : look[now].label}
                      </span>
                    ) : (
                      <Segmented
                        label={b}
                        value={naming === b ? 'people' : now}
                        onChange={(v) => pick(b, v)}
                        options={[
                          ['public', open],
                          ['team', 'Team'],
                          ['people', 'People'],
                        ]}
                      />
                    )}
                  </div>
                  {naming === b && (
                    <People
                      initial={readers ?? []}
                      busy={busy}
                      onCancel={() => setNaming(null)}
                      onSave={(names) =>
                        void apply(withReaders(rules, b, names)).then(
                          (ok) => ok && setNaming(null),
                        )
                      }
                    />
                  )}
                </li>
              )
            })}
          </ul>
        </Panel>
      </section>
      <PrivatePaths rules={rules} admin={admin} busy={busy} onChange={apply} />
    </div>
  )
}

function People({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial: Array<string>
  busy: boolean
  onSave: (names: Array<string>) => void
  onCancel: () => void
}) {
  const [text, setText] = React.useState(initial.join(', '))
  return (
    <form
      className="flex flex-wrap gap-2 sm:pl-7"
      onSubmit={(e) => {
        e.preventDefault()
        onSave(words(text))
      }}
    >
      <Input
        autoFocus
        aria-label="People"
        placeholder="dana, team:legal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="min-w-48 flex-1"
      />
      <Button
        type="submit"
        variant="brand"
        disabled={busy || !words(text).length}
      >
        Save
      </Button>
      <Button type="button" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </form>
  )
}

function PrivatePaths({
  rules,
  admin,
  busy,
  onChange,
}: {
  rules: Array<VisibilityRule>
  admin: boolean
  busy: boolean
  onChange: (next: Array<VisibilityRule>) => Promise<boolean>
}) {
  const paths = rules.filter((r) => r.kind === 'path')
  const [adding, setAdding] = React.useState(false)
  const [patterns, setPatterns] = React.useState('')
  const [readers, setReaders] = React.useState('')
  const add = (e: React.FormEvent) => {
    e.preventDefault()
    const taken = new Set(rules.map((r) => r.id))
    const base = slug(words(patterns)[0]) || 'path'
    let id = base
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`
    void onChange([
      ...rules,
      {
        id,
        kind: 'path',
        patterns: words(patterns),
        except: [],
        readers: words(readers).length ? words(readers) : [TEAM_READER],
      },
    ]).then((ok) => {
      if (!ok) return
      setAdding(false)
      setPatterns('')
      setReaders('')
    })
  }
  if (!admin && !paths.length) return null
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Private paths</h2>
        {admin && !adding && (
          <Button size="sm" onClick={() => setAdding(true)}>
            <PlusIcon /> Add
          </Button>
        )}
      </div>
      {adding && (
        <form
          aria-label="Private path"
          onSubmit={add}
          className="flex flex-wrap gap-2"
        >
          <Input
            autoFocus
            required
            aria-label="Paths"
            placeholder="finance/**, *.key"
            value={patterns}
            onChange={(e) => setPatterns(e.target.value)}
            className="min-w-48 flex-1 font-mono"
          />
          <Input
            aria-label="People"
            placeholder="Team"
            value={readers}
            onChange={(e) => setReaders(e.target.value)}
            className="min-w-40 flex-1"
          />
          <Button type="submit" variant="brand" disabled={busy}>
            Save
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setAdding(false)}
          >
            Cancel
          </Button>
        </form>
      )}
      {paths.length > 0 && (
        <Panel as="div" className="overflow-hidden">
          <ul className="divide-y">
            {paths.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                <FolderLockIcon className="size-4 shrink-0 text-warning" />
                <span className="min-w-0 flex-1 truncate font-mono text-sm">
                  {r.patterns.join(', ')}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {r.readers.map(readerLabel).join(', ')}
                </span>
                {admin && (
                  <Tip label="Make public">
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Make ${r.patterns.join(', ')} public`}
                      disabled={busy}
                      onClick={() =>
                        void onChange(rules.filter((x) => x.id !== r.id))
                      }
                    >
                      <XIcon />
                    </Button>
                  </Tip>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </section>
  )
}
