import * as React from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { convexQuery } from '@convex-dev/react-query'
import {
  AirplaneLandingIcon,
  ChatCircleTextIcon,
  GitCommitIcon,
  GitForkIcon,
  GitMergeIcon,
  KeyIcon,
  LinkSimpleIcon,
  MagnifyingGlassIcon,
  RobotIcon,
  RocketLaunchIcon,
  SealCheckIcon,
  StackIcon,
  WrenchIcon,
} from '@phosphor-icons/react'
import { api } from '../../../../../convex/_generated/api'
import { useSignInGate } from './auth'
import { CopyAddress, EmptyState, LangDot, Tile } from './bits'
import { RepoCard, RepoRow } from './repo-card'
import { ContributionGraph } from './repo-shell'
import { MarkdownBody } from './markdown'
import { profileTabs } from './profile-tabs'
import type { LinkProps } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { Repo } from '~/lib/model/data'
import type { ProfileTab } from './profile-tabs'
import {
  GroupedBars,
  RankedBars,
  ShareBar,
  TrendChart,
} from '~/components/charts'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { LinkTabs } from '~/components/ui/tabs'
import { compact } from '~/lib/model/data'
import { Stagger } from '~/components/motion'
import { authClient } from '~/lib/auth/client'
import { timeAgo, toRepo } from '~/lib/repo'
import { useOpMaybe, useWrite } from '~/lib/forge'

export type { ProfileTab }

type FeedItem = {
  kind: 'release' | 'push' | 'review' | 'agent'
  title: string
  repo: string
  when: string
  month: string
}

const feedIcon = {
  release: RocketLaunchIcon,
  push: GitCommitIcon,
  review: GitMergeIcon,
  agent: GitMergeIcon,
} as const

const seedOf = (handle: string) =>
  Array.from(handle).reduce((n, c) => n + c.charCodeAt(0), 0)

const monthName = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleString('en', {
    month: 'short',
    timeZone: 'UTC',
  })

function Block({
  title,
  note,
  children,
  className,
}: {
  title: string
  note?: string
  children: ReactNode
  className?: string
}) {
  return (
    <section className={className}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium">{title}</h2>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      {children}
    </section>
  )
}

export function ProfileView({
  handle,
  tab,
  tabLink,
  embedded = false,
}: {
  embedded?: boolean
  handle: string
  tab: ProfileTab
  tabLink: (tab: ProfileTab) => LinkProps
}) {
  const { data } = useQuery(convexQuery(api.profiles.get, { handle }))
  const profile = useOpMaybe('accounts.profile', { handle })
  const doc = useOpMaybe('profile_md.get', { handle })
  const badges = useOpMaybe('achievements.list', { handle })
  const write = useWrite()
  const Name = embedded ? 'h2' : 'h1'
  const { data: session } = authClient.useSession()
  const gate = useSignInGate()
  const isMe = session?.user.handle === handle
  const following = profile?.viewer_follows ?? false

  const name =
    data?.account.name ?? profile?.name ?? (isMe ? session.user.name : handle)
  const bio = data?.account.bio ?? profile?.bio ?? ''
  const now = data?.account.now
  const followers = profile?.followers ?? 0
  const contributions = profile?.contributions.total ?? 0

  const listed = useOpMaybe('repos.list', { owner: handle, limit: 100 })
  const projects: Array<Repo> = React.useMemo(
    () =>
      (listed?.data ?? [])
        .map((r) => toRepo(r))
        .sort((a, b) => b.stars - a.stars),
    [listed],
  )

  const seed = seedOf(handle)
  const charts = React.useMemo(() => {
    const year = (profile?.contributions.by_month ?? []).map((m) => ({
      label: monthName(m.month),
      value: m.count,
    }))
    const week = (profile?.contributions.by_weekday ?? []).map((d) => ({
      label: d.day,
      commits: d.commits,
      reviews: d.reviews,
    }))
    const shape = (profile?.work ?? []).map((w) => ({
      label: w.axis,
      value: w.value,
    }))
    const langs = (profile?.languages ?? []).slice(0, 4).map((l) => ({
      name: l.name,
      value: l.percent,
    }))
    return { year, week, shape, langs }
  }, [profile])

  const downloads = profile?.downloads ?? 0
  const releases = profile?.releases ?? 0

  const feed: Array<FeedItem> = React.useMemo(() => {
    const done: Array<FeedItem> = (profile?.activity ?? []).map((e) => ({
      kind: e.kind === 'change' || e.kind === 'issue' ? 'review' : e.kind,
      title: e.title,
      repo: e.repo,
      when: timeAgo(e.at),
      month: new Date(e.at).toLocaleString('en', {
        month: 'long',
        year: 'numeric',
      }),
    }))
    return done
  }, [profile])

  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="space-y-5 lg:sticky lg:top-header lg:self-start">
        <Tile name={name} hue={seed % 360} round className="size-20 text-2xl" />
        <div>
          <Name className="text-xl font-semibold tracking-tight">{name}</Name>
          <CopyAddress handle={handle} />
        </div>
        {doc?.status && (
          <p className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
            {doc.status}
          </p>
        )}
        {bio && <p className="text-sm">{bio}</p>}
        {now && <p className="text-sm text-muted-foreground">Now: {now}</p>}
        {!!doc?.links.length && (
          <ul className="space-y-1.5 text-sm">
            {doc.links.map((l) => (
              <li key={l.url} className="flex items-center gap-2">
                <LinkSimpleIcon className="size-4 shrink-0 text-muted-foreground" />
                <a
                  href={l.url}
                  rel="me noopener noreferrer nofollow"
                  target="_blank"
                  className="truncate hover:underline"
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        )}
        {isMe ? (
          <Button
            className="w-full"
            render={
              <Link to="/settings/$section" params={{ section: 'profile' }} />
            }
            nativeButton={false}
          >
            Edit profile
          </Button>
        ) : (
          <Button
            className="w-full"
            variant={following ? 'outline' : 'default'}
            aria-pressed={following}
            onClick={() =>
              gate(
                () =>
                  void write(following ? 'follows.remove' : 'follows.add', {
                    handle,
                  }),
              )
            }
          >
            {following ? 'Following' : 'Follow'}
          </Button>
        )}
        <p className="text-sm text-muted-foreground">
          <b className="font-semibold text-foreground">{compact(followers)}</b>{' '}
          {followers === 1 ? 'follower' : 'followers'} ·{' '}
          <b className="font-semibold text-foreground">
            {compact(profile?.following ?? 0)}
          </b>{' '}
          following
        </p>
        {charts.langs.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
            {charts.langs.map((l) => (
              <LangDot key={l.name} language={l.name} />
            ))}
          </div>
        )}
      </aside>

      <div className="min-w-0 space-y-8">
        <LinkTabs
          label="Profile"
          tabs={profileTabs.map(([id, label]) => ({
            label,
            active: id === tab,
            count: id === 'repositories' ? projects.length : undefined,
            link: tabLink(id),
          }))}
        />

        {tab === 'overview' && (
          <div className="space-y-10">
            {doc?.markdown && (
              <section
                aria-label="profile.md"
                className="surface rounded-2xl border bg-card p-5"
              >
                <MarkdownBody
                  source={doc.markdown}
                  html={false}
                  className="[&>:first-child]:mt-0 [&>:last-child]:mb-0"
                />
              </section>
            )}
            {!!badges?.data.length && (
              <Block
                title="Achievements"
                note={
                  badges.hidden
                    ? 'Only you see these: show_achievements is false in your profile.md'
                    : undefined
                }
              >
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {badges.data.map((b) => {
                    const Icon = BADGE_ICONS[b.id]
                    return (
                      <li
                        key={b.id}
                        title={b.how}
                        className="flex items-center gap-3 rounded-xl border bg-card p-3"
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand/10 text-brand">
                          <Icon className="size-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">
                            {b.title}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {new Date(b.earned_at).toLocaleDateString('en', {
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </Block>
            )}
            {!!doc?.pinned.length && (
              <Block title="Pinned">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {doc.pinned.map((full) => (
                    <PinnedRepo key={full} full={full} />
                  ))}
                </div>
              </Block>
            )}
            <dl className="grid grid-cols-2 gap-6 sm:grid-cols-4">
              {[
                [
                  'Contributions',
                  contributions.toLocaleString('en'),
                  'past year',
                ],
                ['Releases', String(releases), 'shipped'],
                ['Downloads', compact(downloads), 'all time'],
                [
                  'With agents',
                  profile?.agent_share === null ||
                  profile?.agent_share === undefined
                    ? 'n/a'
                    : `${profile.agent_share}%`,
                  'of changes reviewed',
                ],
              ].map(([k, v, h]) => (
                <div key={k}>
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="text-2xl font-semibold tracking-tight tabular-nums">
                    {v}
                  </dd>
                  <dd className="text-xs text-muted-foreground">{h}</dd>
                </div>
              ))}
            </dl>

            <Block
              title="Contributions"
              note={
                profile?.contributions.private
                  ? `Past year, ${profile.contributions.private} of them in private repositories`
                  : 'Past year: commits, reviews, changes, issues and releases'
              }
            >
              <div className="h-52 surface rounded-2xl border bg-card p-3">
                <TrendChart
                  data={charts.year}
                  unit="Contributions"
                  className="h-full"
                />
              </div>
            </Block>

            <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
              <Block title="What they work on">
                <RankedBars data={charts.shape} />
              </Block>
              <Block title="Languages">
                <ShareBar data={charts.langs} />
              </Block>
              <Block title="Week by week">
                <div className="h-48">
                  <GroupedBars
                    data={charts.week}
                    series={[
                      { key: 'commits', label: 'Commits' },
                      { key: 'reviews', label: 'Reviews' },
                    ]}
                  />
                </div>
              </Block>
            </div>

            {projects.length > 0 && (
              <Block title="Popular projects">
                <Stagger className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {projects.slice(0, 4).map((r) => (
                    <RepoCard key={r.name} repo={r} />
                  ))}
                </Stagger>
              </Block>
            )}
          </div>
        )}

        {tab === 'repositories' && <Repositories projects={projects} />}

        {tab === 'activity' && (
          <div className="space-y-10">
            <Block title="Daily activity" note="Past 26 weeks">
              <div className="surface rounded-2xl border bg-card p-4">
                {profile?.activity_hidden ? (
                  <p className="text-sm text-muted-foreground">
                    {name} keeps their activity private.
                  </p>
                ) : (
                  <ContributionGraph
                    seed={seed}
                    counts={profile?.contributions.by_day}
                    weeks={26}
                  />
                )}
              </div>
            </Block>
            <Feed items={feed} handle={handle} />
          </div>
        )}
      </div>
    </div>
  )
}

const BADGE_ICONS = {
  first_land: AirplaneLandingIcon,
  stack_builder: StackIcon,
  reviewer: ChatCircleTextIcon,
  maintainer: WrenchIcon,
  verified: SealCheckIcon,
  agent_assisted: RobotIcon,
  secret_hunter: KeyIcon,
  fork_bridge: GitForkIcon,
} as const

/** A repository pinned in profile.md; it may belong to anyone. */
function PinnedRepo({ full }: { full: string }) {
  const [owner, repo] = full.split('/')
  const r = useOpMaybe('repos.get', { owner, repo })
  if (!r) return null
  return <RepoCard repo={toRepo(r)} />
}

function Repositories({ projects }: { projects: Array<Repo> }) {
  const [q, setQ] = React.useState('')
  const shown = projects.filter((r) =>
    `${r.name} ${r.description}`.toLowerCase().includes(q.toLowerCase()),
  )
  return (
    <div className="space-y-4">
      <div className="relative max-w-sm">
        <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a repository"
          aria-label="Find a repository"
          className="pl-8"
        />
      </div>
      {shown.length === 0 ? (
        <EmptyState title="No repositories match" />
      ) : (
        <div className="divide-y overflow-hidden surface rounded-2xl border bg-card">
          {shown.map((r) => (
            <RepoRow key={r.name} repo={r} />
          ))}
        </div>
      )}
    </div>
  )
}

function Feed({ items, handle }: { items: Array<FeedItem>; handle: string }) {
  if (!items.length) return <EmptyState title="Nothing yet" />
  const groups = [...new Set(items.map((i) => i.month))]
  return (
    <div className="space-y-6">
      {groups.map((m) => (
        <Block key={m} title={m}>
          <ul className="space-y-3">
            {items
              .filter((i) => i.month === m)
              .map((e, idx) => {
                const Icon = feedIcon[e.kind]
                return (
                  <li key={idx} className="flex items-start gap-3 text-sm">
                    <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      {e.title}
                      {e.repo && (
                        <Link
                          to="/$handle/$repo/$tab"
                          params={{ handle, repo: e.repo, tab: 'code' }}
                          className="ml-1.5 font-mono text-muted-foreground hover:underline"
                        >
                          {e.repo}
                        </Link>
                      )}
                      {e.kind === 'agent' && (
                        <Badge className="ml-2">agent session</Badge>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {e.when}
                    </span>
                  </li>
                )
              })}
          </ul>
        </Block>
      ))}
    </div>
  )
}
