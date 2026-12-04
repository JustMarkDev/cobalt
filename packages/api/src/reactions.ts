/** Reactions and locks, shared by both stores. */

export const REACTIONS = [
  '+1',
  '-1',
  'laugh',
  'hooray',
  'confused',
  'heart',
  'rocket',
  'eyes',
] as const
export type Reaction = (typeof REACTIONS)[number]

export const LOCK_REASONS = [
  'off-topic',
  'too heated',
  'resolved',
  'spam',
] as const
export type LockReason = (typeof LOCK_REASONS)[number]

export type LockRec = { reason: LockReason; by: string; at: number }

/** `issue:N`, `change:N`, or a comment on one: `issue:N/comment:ID`. */
export const SUBJECT =
  /^(issue|change):([1-9]\d{0,9})(?:\/comment:([A-Za-z0-9_-]{1,64}))?$/

export type Subject = {
  kind: 'issue' | 'change'
  number: number
  comment: string | null
}

export function parseSubject(s: string): Subject | null {
  const m = SUBJECT.exec(s)
  if (!m) return null
  const [, kind, n, comment] = m as unknown as [
    string,
    'issue' | 'change',
    string,
    string | undefined,
  ]
  return { kind, number: Number(n), comment: comment ?? null }
}

/** Counts by reaction, in the fixed order, and which are yours. */
export function presentReactions(
  subject: string,
  rows: ReadonlyArray<{ reaction: string; handle: string }>,
  me: string | null,
) {
  return {
    object: 'reactions' as const,
    subject,
    counts: REACTIONS.map((r) => ({
      reaction: r,
      count: rows.filter((x) => x.reaction === r).length,
      mine:
        me !== null && rows.some((x) => x.reaction === r && x.handle === me),
    })).filter((x) => x.count > 0),
  }
}

export const presentLock = (l: LockRec | null | undefined) =>
  l ? { reason: l.reason, by: l.by, at: new Date(l.at).toISOString() } : null

type Fail = (
  code: 'invalid_state',
  detail: string,
  more?: Record<string, unknown>,
) => never

/** A locked conversation takes comments only from people who can write. */
export function assertUnlocked(
  fail: Fail,
  lock: LockRec | null | undefined,
  canWrite: boolean,
  what: string,
) {
  if (lock && !canWrite)
    fail(
      'invalid_state',
      `${what} is locked (${lock.reason}): only people with write access comment.`,
      {
        hint: 'An owner or admin of the repository can unlock it.',
      },
    )
}
