/** Fork rules shared by both stores. */

/**
 * Where a change from a fork keeps its commits in the repository it is
 * proposed to: `fork/<fork id>/<branch>`. Hidden from branch lists.
 */
export const FORK_BRANCH_PREFIX = 'fork/rep_'

export const isForkBranch = (name: string) =>
  name.startsWith(FORK_BRANCH_PREFIX) || name.startsWith('cobalt/queue/')

type Fail = (code: string, detail: string, more?: object) => never

/** A private repository forks only as private; a public one either way. */
export function assertForkVisibility(
  parent: 'public' | 'private',
  fork: 'public' | 'private',
  fail: Fail,
) {
  if (parent === 'private' && fork === 'public')
    fail(
      'invalid_request',
      'A private repository can only be forked as private.',
      {
        errors: [
          {
            pointer: '/body/visibility',
            code: 'private_parent',
            message: 'Use private: the repository you fork is private.',
          },
        ],
      },
    )
}
