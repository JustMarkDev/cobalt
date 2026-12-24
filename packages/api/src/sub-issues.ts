export const MAX_SUB_ISSUES = 100

type Fail = (
  code: 'invalid_request',
  detail: string,
  more?: Record<string, unknown>,
) => never

const pointer = (message: string) => ({
  errors: [{ pointer: '/body/parent', code: 'invalid', message }],
})

export function assertParent(
  fail: Fail,
  child: { number: number; hasChildren: boolean },
  parent: { number: number; parent: number | null; children: number } | null,
  n: number,
) {
  if (!parent)
    fail('invalid_request', `No issue #${n} here.`, pointer(`No issue #${n}.`))
  if (parent.number === child.number)
    fail(
      'invalid_request',
      'An issue cannot be its own parent.',
      pointer('Name another issue.'),
    )
  if (parent.parent !== null)
    fail(
      'invalid_request',
      `#${n} is itself a sub-issue of #${parent.parent}; sub-issues go one level deep.`,
      pointer('Name an issue that has no parent.'),
    )
  if (child.hasChildren)
    fail(
      'invalid_request',
      `#${child.number} has sub-issues, so it cannot be one.`,
      pointer('Move its sub-issues first.'),
    )
  if (parent.children >= MAX_SUB_ISSUES)
    fail(
      'invalid_request',
      `#${n} already has ${MAX_SUB_ISSUES} sub-issues.`,
      pointer(`At most ${MAX_SUB_ISSUES}.`),
    )
}

export const presentSubIssues = (total: number, closed: number) =>
  total ? { total, closed } : null

export function triageRefusal(
  repo: string,
  canWrite: boolean,
  who: { repos?: ReadonlyArray<string> | null; runnerId?: string | null },
  body: {
    labels?: ReadonlyArray<string>
    assignees?: ReadonlyArray<string>
    milestone?: number | null
    parent?: number | null
  },
): string | null {
  if (canWrite) return null
  if (who.repos && !who.repos.includes(repo.toLowerCase()))
    return `This token is limited to ${who.repos.join(', ')}; it cannot open issues in ${repo}.`
  if (who.runnerId) return `A runner cannot open issues in ${repo}.`
  const set = [
    body.labels?.length ? 'labels' : null,
    body.assignees?.length ? 'assignees' : null,
    body.milestone ? 'milestone' : null,
    body.parent ? 'parent' : null,
  ].filter((x): x is string => x !== null)
  if (!set.length) return null
  return `Only people who can write to ${repo} set ${set.join(', ')}. Open the issue without them; a maintainer sorts it.`
}
