/** How each store refuses: the API throws ApiError, Convex a ConvexError. */
export type Fail = (
  code: 'invalid_request' | 'invalid_state' | 'not_found',
  detail: string,
  more?: {
    hint?: string
    errors?: ReadonlyArray<{ pointer: string; code: string; message: string }>
  },
) => never

/**
 * What the two stores share about milestones and the close reason, so they
 * answer alike. A milestone counts the issues in it; one with issues in it
 * cannot be deleted, only closed.
 */

export type MilestoneFacts = {
  id: string
  number: number
  title: string
  description: string
  due: string | null
  state: 'open' | 'closed'
  created: number
  updated: number
  closed: number | null
  version: number
}

const iso = (ms: number) => new Date(ms).toISOString()

export function presentMilestone(
  m: MilestoneFacts,
  counts: { open: number; closed: number },
) {
  return {
    object: 'milestone' as const,
    id: m.id,
    number: m.number,
    title: m.title,
    description: m.description,
    state: m.state,
    due_on: m.due,
    open_issues: counts.open,
    closed_issues: counts.closed,
    created_at: iso(m.created),
    updated_at: iso(m.updated),
    closed_at: m.closed === null ? null : iso(m.closed),
    version: m.version,
  }
}

/** A real calendar day, `YYYY-MM-DD`, or a 400. */
export function dueOn(
  fail: Fail,
  v: string | null | undefined,
): string | null | undefined {
  if (v === undefined || v === null) return v
  const d = new Date(`${v}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v)
    fail('invalid_request', `${v} is not a day.`, {
      errors: [
        {
          pointer: '/body/due_on',
          code: 'invalid_date',
          message: 'Give a real day as YYYY-MM-DD.',
        },
      ],
    })
  return v
}

/** Why an issue is closed after an update, or a 400 when it makes no sense. */
export function closedAsAfter(
  fail: Fail,
  was: {
    state: 'open' | 'closed'
    closedAs?: 'completed' | 'not_planned' | 'duplicate' | null
  },
  body: { state?: 'open' | 'closed'; closed_as?: 'completed' | 'not_planned' },
): 'completed' | 'not_planned' | 'duplicate' | null {
  const state = body.state ?? was.state
  if (state === 'open') {
    if (body.closed_as)
      fail('invalid_request', 'An open issue has no close reason.', {
        errors: [
          {
            pointer: '/body/closed_as',
            code: 'not_closed',
            message: 'Send it with state: closed.',
          },
        ],
      })
    return null
  }
  if (body.closed_as) return body.closed_as
  return was.state === 'closed' ? (was.closedAs ?? null) : 'completed'
}

export function milestoneMissing(
  fail: Fail,
  owner: string,
  name: string,
  n: number,
): never {
  return fail('not_found', `No milestone ${n} in ${owner}/${name}.`)
}

export function milestoneClosed(fail: Fail, n: number): never {
  return fail('invalid_request', `Milestone ${n} is closed.`, {
    errors: [
      {
        pointer: '/body/milestone',
        code: 'milestone_closed',
        message: 'Put issues only in an open milestone. Reopen it first.',
      },
    ],
  })
}

export function milestoneInUse(fail: Fail, n: number, issues: number): never {
  return fail(
    'invalid_state',
    `Milestone ${n} still has ${issues} issue${issues === 1 ? '' : 's'}.`,
    {
      hint: 'Move its issues to another milestone, or close it instead of deleting it.',
    },
  )
}
