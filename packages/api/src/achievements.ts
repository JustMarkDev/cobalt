/**
 * Achievements: a small set of badges, each earned from facts that are on
 * record. No points, no levels, no leaderboard. Shared by both stores: a
 * store turns what happened into facts, and `earned` reads the badges off
 * them. Running it again on the same facts gives the same badges and dates.
 */

export const BADGES = [
  {
    id: 'first_land',
    title: 'First land',
    how: 'Landed a first change.',
  },
  {
    id: 'stack_builder',
    title: 'Stack builder',
    how: 'Landed three or more changes of one stack.',
  },
  {
    id: 'reviewer',
    title: 'Reviewer',
    how: 'Wrote ten reviews with comments.',
  },
  {
    id: 'maintainer',
    title: 'Maintainer',
    how: 'Ten changes landed on a repository they own.',
  },
  {
    id: 'verified',
    title: 'Verified',
    how: 'Landed a change whose commits carry a verified signature.',
    // Signatures are not checked yet, so nobody can earn it: not shown.
    waits: true,
  },
  {
    id: 'agent_assisted',
    title: 'Agent-assisted',
    how: 'Landed a change with its agent declared.',
  },
  {
    id: 'secret_hunter',
    title: 'Secret hunter',
    how: 'A secret found and removed.',
    // Secrets are not scanned yet, so nobody can earn it: not shown.
    waits: true,
  },
  {
    id: 'fork_bridge',
    title: 'Fork bridge',
    how: 'A change from their fork landed upstream.',
  },
] as const
export type BadgeId = (typeof BADGES)[number]['id']
export const BADGE_IDS = BADGES.map((b) => b.id) as [BadgeId, ...Array<BadgeId>]
/** The badges someone can earn today, in catalogue order. */
const SHOWN = BADGES.filter((b) => !('waits' in b && b.waits))

export const REVIEWS_FOR_REVIEWER = 10
export const LANDS_FOR_MAINTAINER = 10
export const STACK_FOR_BUILDER = 3

/**
 * One thing that happened, about one person. `key` makes it unique, so
 * recording it twice is recording it once.
 */
export type Fact =
  | {
      kind: 'land'
      handle: string
      key: string
      at: number
      agent: boolean
      fromFork: boolean
      stack: string | null
      verified: boolean
    }
  | { kind: 'review'; handle: string; key: string; at: number }
  | {
      kind: 'owned_land'
      handle: string
      key: string
      at: number
      repo: string
    }
  | { kind: 'secret_removed'; handle: string; key: string; at: number }

/** The smallest shape of a change both stores keep. */
export type ChangeLike = {
  id: string
  state: string
  landed: number | null
  author: { handle: string }
  headRepo?: string
  stackId: string | null
  patchSets: ReadonlyArray<{ via?: { model?: string | null } | null }>
  reviews: ReadonlyArray<{
    id: string
    actor: { handle: string }
    body: string
    created: number
  }>
  comments?: ReadonlyArray<{
    author: { handle: string }
    patchSet: number
    created: number
  }>
}

/**
 * The facts in one change. `owner` is the person who owns its repository,
 * or null when an organization does.
 */
export function factsOfChange(
  c: ChangeLike,
  repo: { key: string; owner: string | null },
): Array<Fact> {
  const out: Array<Fact> = []
  if (c.state === 'landed' && c.landed !== null) {
    out.push({
      kind: 'land',
      handle: c.author.handle,
      key: c.id,
      at: c.landed,
      agent: !!c.patchSets.at(-1)?.via?.model,
      fromFork: !!c.headRepo,
      stack: c.stackId,
      // Commit signatures are not checked yet; nothing is claimed.
      verified: false,
    })
    if (repo.owner)
      out.push({
        kind: 'owned_land',
        handle: repo.owner,
        key: c.id,
        at: c.landed,
        repo: repo.key,
      })
  }
  for (const r of c.reviews) {
    const wrote =
      r.body.trim() !== '' ||
      (c.comments ?? []).some((m) => m.author.handle === r.actor.handle)
    if (wrote && r.actor.handle !== c.author.handle)
      out.push({
        kind: 'review',
        handle: r.actor.handle,
        key: r.id,
        at: r.created,
      })
  }
  return out
}

/** The nth smallest time, or null when there are fewer. */
const nth = (times: Array<number>, n: number) =>
  times.length >= n ? [...times].sort((a, b) => a - b)[n - 1] : null

const first = (times: Array<number>) => nth(times, 1)

/** Every badge one person's facts earn, with when each was earned. */
export function earned(facts: ReadonlyArray<Fact>): Map<BadgeId, number> {
  const lands = facts.filter((f) => f.kind === 'land')
  const out = new Map<BadgeId, number>()
  const put = (b: BadgeId, at: number | null) => {
    if (at !== null) out.set(b, at)
  }
  put('first_land', first(lands.map((f) => f.at)))
  put('agent_assisted', first(lands.filter((f) => f.agent).map((f) => f.at)))
  put('fork_bridge', first(lands.filter((f) => f.fromFork).map((f) => f.at)))
  put('verified', first(lands.filter((f) => f.verified).map((f) => f.at)))

  const stacks = new Map<string, Array<number>>()
  for (const f of lands)
    if (f.stack) stacks.set(f.stack, [...(stacks.get(f.stack) ?? []), f.at])
  const stackAt = [...stacks.values()]
    .map((t) => nth(t, STACK_FOR_BUILDER))
    .filter((t): t is number => t !== null)
  put('stack_builder', first(stackAt))

  put(
    'reviewer',
    nth(
      facts.filter((f) => f.kind === 'review').map((f) => f.at),
      REVIEWS_FOR_REVIEWER,
    ),
  )

  const owned = new Map<string, Array<number>>()
  for (const f of facts)
    if (f.kind === 'owned_land')
      owned.set(f.repo, [...(owned.get(f.repo) ?? []), f.at])
  const ownedAt = [...owned.values()]
    .map((t) => nth(t, LANDS_FOR_MAINTAINER))
    .filter((t): t is number => t !== null)
  put('maintainer', first(ownedAt))

  put(
    'secret_hunter',
    first(facts.filter((f) => f.kind === 'secret_removed').map((f) => f.at)),
  )
  return out
}

/** Earned badges as the API shows them, in the catalogue's order. */
export function presentAchievements(
  handle: string,
  got: Map<BadgeId, number>,
  o: { hidden: boolean; self: boolean },
) {
  return {
    object: 'achievements' as const,
    handle,
    hidden: o.hidden,
    data:
      o.hidden && !o.self
        ? []
        : SHOWN.filter((b) => got.has(b.id)).map((b) => ({
            object: 'achievement' as const,
            id: b.id,
            title: b.title,
            how: b.how,
            earned_at: new Date(got.get(b.id)!).toISOString(),
          })),
  }
}
