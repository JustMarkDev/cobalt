/**
 * Saved views: a named set of filters, kept per account, for the issues of
 * one repository or for the Work queue. Only the filters are kept; what they
 * show is read again each time.
 */

export const VIEW_SCOPES = ['issues', 'work'] as const
export type ViewScope = (typeof VIEW_SCOPES)[number]

/** The filters each kind of view can hold, as the list it opens takes them. */
export const VIEW_KEYS: Record<ViewScope, ReadonlyArray<string>> = {
  issues: ['state', 'label', 'assignee', 'author', 'milestone', 'sort'],
  work: ['repo', 'type', 'state', 'author', 'label'],
}

export const MAX_VIEWS = 50

export type ViewRec = {
  id: string
  scope: ViewScope
  /** `owner/name` for an issues view; null for Work. */
  repo: string | null
  name: string
  query: Record<string, string>
  created: number
  updated: number
}

/** Why a view's filters are refused, or null. */
export function viewProblem(
  scope: ViewScope,
  repo: string | null | undefined,
  query: Record<string, string>,
): { pointer: string; message: string } | null {
  if (scope === 'issues' && !repo)
    return {
      pointer: '/body/repo',
      message: 'An issues view belongs to one repository: send repo.',
    }
  if (scope === 'work' && repo)
    return {
      pointer: '/body/repo',
      message:
        'A Work view spans repositories; put repo in query to narrow it.',
    }
  for (const k of Object.keys(query))
    if (!VIEW_KEYS[scope].includes(k))
      return {
        pointer: `/body/query/${k}`,
        message: `A ${scope} view filters by ${VIEW_KEYS[scope].join(', ')}.`,
      }
  return null
}

const iso = (t: number) => new Date(t).toISOString()

export const presentView = (v: ViewRec) => ({
  object: 'saved_view' as const,
  id: v.id,
  scope: v.scope,
  repo: v.repo,
  name: v.name,
  query: v.query,
  created_at: iso(v.created),
  updated_at: iso(v.updated),
})
