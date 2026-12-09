/**
 * Runs for a first-time contributor's change from a fork wait until a
 * maintainer approves them. Shared by both stores.
 *
 * First-time: when the change was opened, its author could not write to the
 * repository and had no change land in it.
 */

export const FIRST_TIME_RULE = 'fork-first-time'

type Facts = {
  headRepoName?: string
  firstTime?: boolean
  runsApprovedBy?: string
}

/** Whether this change's runs wait, under the rule's mode. */
export function runsWait(mode: string, c: Facts): boolean {
  return (
    mode === 'enforce' &&
    !!c.headRepoName &&
    c.firstTime === true &&
    !c.runsApprovedBy
  )
}

/** The requirement shown on such a change; null for every other change. */
export function firstTimeRequirement(c: Facts) {
  if (!c.headRepoName || !c.firstTime) return null
  return {
    id: FIRST_TIME_RULE,
    rule: 'Runs for a first-time contributor are approved',
    state: c.runsApprovedBy ? ('pass' as const) : ('pending' as const),
    detail: c.runsApprovedBy
      ? `${c.runsApprovedBy} approved runs for this change from ${c.headRepoName}.`
      : `This is a first change here from its author, from ${c.headRepoName}. Its runs wait until a maintainer approves them.`,
    needs: null,
    blocking: [],
  }
}
