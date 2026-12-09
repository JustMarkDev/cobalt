import type {
  Release as ApiRelease,
  Repo as ApiRepo,
  GitCommit,
} from '@cobaltforge/sdk'
import type { Release, Repo, Source } from '~/lib/model/data'

export function timeAgo(iso: string, now = Date.now()): string {
  const h = (now - Date.parse(iso)) / 3_600_000
  if (h < 1) return 'just now'
  if (h < 24) {
    const n = Math.round(h)
    return `${n} hour${n === 1 ? '' : 's'} ago`
  }
  const d = Math.round(h / 24)
  if (d === 1) return 'yesterday'
  if (d < 14) return `${d} days ago`
  if (d < 60) return `${Math.round(d / 7)} weeks ago`
  return `${Math.round(d / 30)} months ago`
}

export const dayOf = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })

const sourceOf = (r: ApiRepo): Source => r.upstream?.host ?? 'native'

export function toRepo(r: ApiRepo, releases?: Array<Release>): Repo {
  return {
    owner: r.owner,
    name: r.name,
    description: r.description,
    visibility: r.visibility,
    defaultBranch: r.default_branch,
    category: r.category ?? 'Developer tools',
    language: r.language ?? '',
    languages: r.languages.map((l) => [l.name, l.percent]),
    stars: r.stars,
    starsToday: r.stars_today,
    forks: r.forks,
    fork: r.fork,
    parent: r.parent,
    license: r.license ?? '',
    updated: timeAgo(r.updated_at),
    source: sourceOf(r),
    upstream: r.upstream
      ? `${
          {
            github: 'github.com',
            gitlab: 'gitlab.com',
            codeberg: 'codeberg.org',
            gitea: 'gitea.com',
          }[r.upstream.host]
        }/${r.upstream.slug}`
      : undefined,
    releases: releases ?? [],
    install: r.install ?? undefined,
    website: r.website ?? undefined,
    docs: r.docs_url ?? undefined,
    topics: r.topics,
    interactionLimit: r.interaction_limit
      ? {
          level: r.interaction_limit.level,
          expiresAt: r.interaction_limit.expires_at,
          by: r.interaction_limit.by,
        }
      : null,
  }
}

const sizeOf = (bytes: number) =>
  bytes > 0 ? `${(bytes / 1048576).toFixed(1)} MB` : '—'

export function toRelease(r: ApiRelease): Release {
  return {
    version: r.tag,
    channel: r.channel,
    date: dayOf(r.published_at),
    signed: r.signed,
    title: r.title,
    notes: r.notes,
    body: r.body ?? undefined,
    assets: r.assets.map((a) => ({
      platform: a.platform,
      arch: a.arch,
      file: a.name,
      size: sizeOf(a.size),
      downloads: a.downloads,
      sha: a.sha256,
      // Served by the download route: from here, or from the provider.
      stored: a.content_url !== null || (a.source_url ?? null) !== null,
    })),
    commit: r.commit ?? undefined,
    withdrawn: r.withdrawn?.reason,
    draft: r.draft,
    prerelease: r.prerelease,
    immutable: r.immutable,
  }
}

export type Committer = { name: string; kind: 'human' | 'agent' | 'bot' }

export function committerOf(c: GitCommit): Committer {
  if (!c.actor) return { name: c.author.name, kind: 'human' }
  return { name: c.actor.handle, kind: 'human' }
}
