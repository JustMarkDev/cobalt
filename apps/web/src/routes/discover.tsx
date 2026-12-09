import { createFileRoute } from '@tanstack/react-router'
import { MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react'
import { cn } from 'cn'
import type { Category } from '~/lib/model/data'
import { Stagger } from '~/components/motion'
import { DeveloperRow, RepoRow } from '~/components/forge/repo-card'
import { LangDot } from '~/components/forge/bits'
import { Input } from '~/components/ui/input'
import { StateTabs } from '~/components/ui/tabs'
import { Select, SelectItem } from '~/components/ui/select'
import { categories, hoursAgo } from '~/lib/model/data'
import { useOp, useOpMaybe } from '~/lib/forge'
import { toRepo } from '~/lib/repo'

type View = 'projects' | 'people'
type Sort = 'trending' | 'stars' | 'updated'

type Search = {
  q?: string
  category?: Category
  lang?: string
  topic?: string
  sort?: Sort
  view?: View
}

export const Route = createFileRoute('/discover')({
  head: () => ({ meta: [{ title: 'Discover · cobalt' }] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    q: typeof s.q === 'string' && s.q ? s.q : undefined,
    category: categories.find((c) => c === s.category),
    lang: typeof s.lang === 'string' && s.lang ? s.lang : undefined,
    topic: typeof s.topic === 'string' && s.topic ? s.topic : undefined,
    sort: (['trending', 'stars', 'updated'] as const).find((x) => x === s.sort),
    view: s.view === 'people' ? 'people' : undefined,
  }),
  component: Discover,
})

function FilterList<T extends string>({
  title,
  value,
  options,
  onChange,
  render,
}: {
  title: string
  value: T | undefined
  options: ReadonlyArray<T>
  onChange: (v: T | undefined) => void
  render?: (v: T) => React.ReactNode
}) {
  return (
    <div className="space-y-1">
      <h2 className="px-2 pb-1 text-xs font-medium text-muted-foreground">
        {title}
      </h2>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          onClick={() => onChange(value === o ? undefined : o)}
          className={cn(
            'flex w-full items-center rounded-lg px-2 py-1.5 text-left text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
            value === o && 'bg-muted font-medium text-foreground',
          )}
        >
          {render ? render(o) : o}
        </button>
      ))}
    </div>
  )
}

function Discover() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const {
    q = '',
    category,
    lang,
    topic,
    sort = 'trending',
    view = 'projects',
  } = search
  const set = (patch: Partial<Search>) =>
    void navigate({ search: (prev) => ({ ...prev, ...patch }) })

  const repos = useOp('repos.list', { limit: 200 })
    .data.filter((r) => r.visibility === 'public')
    .map((r) => toRepo(r))
  const languages = Array.from(
    new Set(repos.map((r) => r.language).filter(Boolean)),
  ).sort()
  const topicCounts = new Map<string, number>()
  for (const r of repos)
    for (const t of r.topics ?? [])
      topicCounts.set(t, (topicCounts.get(t) ?? 0) + 1)
  const topics = [...topicCounts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .map(([t]) => t)
  if (topic && !topics.includes(topic)) topics.unshift(topic)
  const query = q.trim().toLowerCase()
  const projects = repos
    .filter(
      (r) =>
        (!query ||
          `${r.owner}/${r.name} ${r.description} ${(r.topics ?? []).join(' ')}`
            .toLowerCase()
            .includes(query)) &&
        (!category || r.category === category) &&
        (!lang || r.language === lang) &&
        (!topic || (r.topics ?? []).includes(topic)),
    )
    .sort((a, b) =>
      sort === 'stars'
        ? b.stars - a.stars
        : sort === 'updated'
          ? hoursAgo(a.updated) - hoursAgo(b.updated)
          : b.starsToday - a.starsToday,
    )
  const people =
    useOpMaybe('people.list', { limit: 200, ...(query ? { q: query } : {}) })
      ?.data ?? []
  const filtered = !!(q || category || lang || topic)

  return (
    <div className="space-y-6">
      <header className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Discover</h1>
        <div className="relative max-w-xl">
          <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => set({ q: e.target.value || undefined })}
            placeholder="Search projects and people"
            aria-label="Search projects and people"
            className="pl-9"
          />
        </div>
      </header>

      <StateTabs
        label="What to browse"
        value={view}
        onChange={(v) => set({ view: v === 'people' ? 'people' : undefined })}
        options={[
          { id: 'projects', label: 'Projects', count: projects.length },
          { id: 'people', label: 'People', count: people.length },
        ]}
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[200px_minmax(0,1fr)]">
        {view === 'projects' && (
          <aside className="hidden space-y-6 lg:sticky lg:top-header lg:block lg:self-start">
            <FilterList
              title="Category"
              value={category}
              options={categories}
              onChange={(v) => set({ category: v })}
            />
            <FilterList
              title="Language"
              value={lang}
              options={languages}
              onChange={(v) => set({ lang: v })}
              render={(l) => <LangDot language={l} />}
            />
            {topics.length > 0 && (
              <FilterList
                title="Topic"
                value={topic}
                options={topics}
                onChange={(v) => set({ topic: v })}
              />
            )}
          </aside>
        )}

        <section
          className={cn(
            'min-w-0 space-y-3',
            view === 'people' && 'lg:col-span-2',
          )}
        >
          {view === 'projects' && (
            <div className="grid grid-cols-2 gap-2 lg:hidden">
              <Select
                value={category ?? ''}
                onValueChange={(v) =>
                  set({ category: categories.find((c) => c === v) })
                }
                aria-label="Category"
              >
                <SelectItem value="">All categories</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </Select>
              <Select
                value={lang ?? ''}
                onValueChange={(v) => set({ lang: v || undefined })}
                aria-label="Language"
              >
                <SelectItem value="">All languages</SelectItem>
                {languages.map((l) => (
                  <SelectItem key={l} value={l}>
                    {l}
                  </SelectItem>
                ))}
              </Select>
            </div>
          )}
          {view === 'projects' && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                {filtered
                  ? `${projects.length} result${projects.length === 1 ? '' : 's'}`
                  : 'Popular this week'}
                {topic && (
                  <span className="ml-3 inline-flex h-6 items-center rounded-full bg-brand/10 px-2.5 text-xs font-medium text-brand">
                    {topic}
                  </span>
                )}
                {(category || lang || topic) && (
                  <button
                    type="button"
                    onClick={() =>
                      set({
                        category: undefined,
                        lang: undefined,
                        topic: undefined,
                      })
                    }
                    className="ml-3 inline-flex items-center gap-1 text-foreground hover:underline"
                  >
                    <XIcon className="size-3.5" /> Clear filters
                  </button>
                )}
              </p>
              <Select
                value={sort}
                onValueChange={(v) =>
                  set({
                    sort: v === 'stars' || v === 'updated' ? v : undefined,
                  })
                }
                aria-label="Sort"
                className="w-44"
              >
                <SelectItem value="trending">Trending</SelectItem>
                <SelectItem value="stars">Most stars</SelectItem>
                <SelectItem value="updated">Recently updated</SelectItem>
              </Select>
            </div>
          )}

          <h2 className="sr-only">
            {view === 'projects' ? 'Projects' : 'People'}
          </h2>
          <Stagger className="divide-y overflow-hidden surface rounded-2xl border bg-card">
            {view === 'projects' &&
              projects.map((r) => (
                <RepoRow
                  key={`${r.owner}/${r.name}`}
                  repo={r}
                  showToday={sort === 'trending'}
                />
              ))}
            {view === 'people' &&
              people.map((d) => <DeveloperRow key={d.handle} dev={d} />)}
            {((view === 'projects' && projects.length === 0) ||
              (view === 'people' && people.length === 0)) && (
              <p className="p-10 text-center text-sm text-muted-foreground">
                Nothing matches. Try fewer words or clear the filters.
              </p>
            )}
          </Stagger>
        </section>
      </div>
    </div>
  )
}
