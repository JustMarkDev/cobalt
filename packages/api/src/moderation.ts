/** Minimal moderation, shared by both stores: blocks, limits, reports. */

export const LIMIT_LEVELS = [
  'existing_users',
  'contributors',
  'collaborators',
] as const
export type LimitLevel = (typeof LIMIT_LEVELS)[number]

export const LIMIT_DURATIONS = {
  one_day: 86_400_000,
  three_days: 3 * 86_400_000,
  one_week: 7 * 86_400_000,
  one_month: 30 * 86_400_000,
  six_months: 182 * 86_400_000,
} as const
export type LimitDuration = keyof typeof LIMIT_DURATIONS

export type LimitRec = { level: LimitLevel; expires: number; by: string }

export const REPORT_REASONS = ['spam', 'abuse', 'off-topic', 'other'] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

/** How old an account must be to count as an existing user. */
export const NEW_ACCOUNT_MS = 86_400_000

/**
 * Why someone may not open, comment or react here, or null. People with
 * write access are never limited or blocked here.
 */
export function interactionRefusal(f: {
  repo: string
  owner: string
  canWrite: boolean
  blocked: boolean
  limit: LimitRec | null | undefined
  now: number
  accountCreated: number | null
  contributed: boolean
}): string | null {
  if (f.canWrite) return null
  if (f.blocked)
    return `${f.owner} has blocked you: you cannot open, comment or react in its repositories.`
  const l = f.limit
  if (!l || l.expires <= f.now) return null
  const until = new Date(l.expires).toISOString().slice(0, 10)
  if (l.level === 'collaborators')
    return `${f.repo} takes comments only from collaborators until ${until}.`
  if (l.level === 'contributors' && !f.contributed)
    return `${f.repo} takes comments only from people who have contributed to it until ${until}.`
  if (
    l.level === 'existing_users' &&
    (f.accountCreated === null || f.now - f.accountCreated < NEW_ACCOUNT_MS)
  )
    return `${f.repo} takes no comments from accounts newer than a day until ${until}.`
  return null
}

export const presentLimit = (l: LimitRec | null | undefined, now: number) =>
  l && l.expires > now
    ? {
        level: l.level,
        expires_at: new Date(l.expires).toISOString(),
        by: l.by,
      }
    : null
