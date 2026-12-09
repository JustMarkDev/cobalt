export type PaidPlanId = 'solo' | 'team' | 'business'
export type PlanId = 'free' | PaidPlanId

export const planOrder: ReadonlyArray<PlanId> = [
  'free',
  'solo',
  'team',
  'business',
]

export const GB = 1_000_000_000

// What an account may hold or move in a month. Team 5x and Team 10x are sold
// by the seat: an account has the plan's base pool plus one seat's pool for
// every seat, shared by every member.
export type Pool = {
  storageGb: number
  transferGb: number
  pushGb: number
}

export type PlanLimits = Pool & {
  /** The largest repository's Git history. LFS has its own limits below. */
  repoGb: number
  /** The largest single Git object in a push. */
  objectMb: number
  /** LFS storage in one repository. */
  lfsGb: number
  /** The largest single LFS file. */
  lfsFileMb: number
  /** How many times the base API rate limits this login gets. */
  apiRate: number
}

// Sizes are decimal: 1 GB is a billion bytes, 1 MB a million.
//
// The stored ids are older than the plans they name: `team` is Team 5x and
// `business` is Team 10x. Renaming them would mean migrating subscriptions
// and the webhook's metadata for no gain.
export const planLimits: Record<PlanId, PlanLimits> = {
  free: {
    storageGb: 0.5,
    transferGb: 2,
    pushGb: 0.5,
    repoGb: 0.5,
    objectMb: 50,
    lfsGb: 0.5,
    lfsFileMb: 256,
    apiRate: 1,
  },
  solo: {
    storageGb: 15,
    transferGb: 60,
    pushGb: 15,
    repoGb: 5,
    objectMb: 100,
    lfsGb: 10,
    lfsFileMb: 2_000,
    apiRate: 2,
  },
  team: {
    storageGb: 20,
    transferGb: 60,
    pushGb: 20,
    repoGb: 10,
    objectMb: 100,
    lfsGb: 25,
    lfsFileMb: 5_000,
    apiRate: 5,
  },
  business: {
    storageGb: 40,
    transferGb: 120,
    pushGb: 40,
    repoGb: 25,
    objectMb: 250,
    lfsGb: 100,
    lfsFileMb: 5_000,
    apiRate: 10,
  },
}

const noSeat: Pool = { storageGb: 0, transferGb: 0, pushGb: 0 }

// Added once for every seat, on the plans sold by the seat.
export const seatPool: Record<PlanId, Pool> = {
  free: noSeat,
  solo: noSeat,
  team: { storageGb: 10, transferGb: 25, pushGb: 10 },
  business: { storageGb: 20, transferGb: 40, pushGb: 20 },
}

export const planNames: Record<PlanId, string> = {
  free: 'Free',
  solo: 'Pro',
  team: 'Team 5×',
  business: 'Team 10×',
}

export const perSeat = (plan: PlanId): boolean =>
  plan === 'team' || plan === 'business'

export function limitsFor(plan: PlanId, seats = 1): PlanLimits {
  const l = planLimits[plan]
  const s = seatPool[plan]
  const n = perSeat(plan) ? Math.max(1, Math.floor(seats)) : 0
  return {
    ...l,
    storageGb: l.storageGb + s.storageGb * n,
    transferGb: l.transferGb + s.transferGb * n,
    pushGb: l.pushGb + s.pushGb * n,
  }
}

// The limits that apply to one push or one file, in bytes. They are the
// same whatever the seats. An account with no limits at all has none (null).
export type Caps = {
  /** The most Git history a repository may hold. */
  repoBytes: number
  /** The largest single Git object in a push. */
  objectBytes: number
  /** The most LFS storage one repository may hold. */
  lfsRepoBytes: number
  /** The largest single LFS file. */
  lfsFileBytes: number
}

export const MB = 1_000_000

export const capsOf = (plan: PlanId): Caps => {
  const l = planLimits[plan]
  return {
    repoBytes: l.repoGb * GB,
    objectBytes: l.objectMb * MB,
    lfsRepoBytes: l.lfsGb * GB,
    lfsFileBytes: l.lfsFileMb * MB,
  }
}

/** The multiple of the base API rate limits a plan gets. */
export const apiRateOf = (plan: PlanId): number => planLimits[plan].apiRate

export const isPlanId = (x: unknown): x is PlanId =>
  typeof x === 'string' && (planOrder as ReadonlyArray<string>).includes(x)

export type AccountKind = 'person' | 'organization'

// Private repositories on a person's Free plan are free while cobalt is in
// its public beta. Turn this off when the beta ends and a person needs Pro for
// them, as an organization already needs Team 5x or Team 10x.
export const FREE_PRIVATE_BETA = true

// A person may keep private repositories on Free, inside its allowance, for as
// long as the beta lasts. An organization needs Team 5x or Team 10x for them.
export const allowsPrivate = (plan: PlanId, kind: AccountKind): boolean =>
  (kind === 'person' && FREE_PRIVATE_BETA) || plan !== 'free'

export const hasBusiness = (plan: PlanId): boolean => plan === 'business'

export const AUDIT_KEEP_MS = 366 * 86_400_000

const DAY = 86_400_000

export const DELETION_GRACE_MS = 30 * DAY

export const LAPSED_KEEP_MS = 90 * DAY

export const GRANT_MAX_MS = 366 * DAY

export type Subscription = {
  plan: PaidPlanId
  status: 'active' | 'lapsed'
  lapsedAt?: number | null
}

export type Grant = {
  plan: PaidPlanId
  expires?: number | null
  revoked?: number | null
}

export type Effective = {
  plan: PlanId
  source: 'subscription' | 'grant' | 'free'
  until: number | null
  lapsedAt: number | null
  unlimited: boolean
}

export const grantIsLive = (g: Grant, now: number): boolean =>
  !g.revoked && (g.expires == null || g.expires > now)

export function effectivePlan(
  subscription: Subscription | null,
  grants: ReadonlyArray<Grant>,
  now: number,
): Effective {
  let best: Effective = {
    plan: 'free',
    source: 'free',
    until: null,
    lapsedAt:
      subscription?.status === 'lapsed' ? (subscription.lapsedAt ?? now) : null,
    unlimited: false,
  }
  const rank = (p: PlanId) => planOrder.indexOf(p)
  if (subscription?.status === 'active')
    best = {
      plan: subscription.plan,
      source: 'subscription',
      until: null,
      lapsedAt: null,
      unlimited: false,
    }
  for (const g of grants) {
    if (!grantIsLive(g, now)) continue
    if (g.expires == null)
      return {
        plan: 'business',
        source: 'grant',
        until: null,
        lapsedAt: null,
        unlimited: true,
      }
    if (rank(g.plan) > rank(best.plan))
      best = {
        plan: g.plan,
        source: 'grant',
        until: g.expires,
        lapsedAt: null,
        unlimited: false,
      }
  }
  return best
}

export type Usage = {
  storageBytes: number
  transferBytes: number
  pushBytes: number
}

export type Quota = 'storage' | 'transfer' | 'push'

export function overQuota(plan: PlanId, usage: Usage): Quota | null {
  if (plan !== 'free') return null
  const l = planLimits.free
  if (usage.storageBytes > l.storageGb * GB) return 'storage'
  if (usage.transferBytes > l.transferGb * GB) return 'transfer'
  if (usage.pushBytes > l.pushGb * GB) return 'push'
  return null
}

export function repoState(
  plan: PlanId,
  visibility: 'public' | 'private',
  pendingDeletion: boolean,
  kind: AccountKind,
  quota: Quota | null = null,
):
  | { writable: true }
  | { writable: false; why: 'plan' | 'deletion' | 'quota' } {
  if (pendingDeletion) return { writable: false, why: 'deletion' }
  if (visibility === 'private' && !allowsPrivate(plan, kind))
    return { writable: false, why: 'plan' }
  if (quota) return { writable: false, why: 'quota' }
  return { writable: true }
}
