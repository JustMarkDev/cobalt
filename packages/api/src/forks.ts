import { apiError } from './problem'

export function assertForkable(
  full: string,
  rules: ReadonlyArray<{ kind: 'branch' | 'path' }>,
) {
  if (rules.some((r) => r.kind === 'path'))
    throw apiError(
      'forbidden',
      `${full} has private paths, and a fork would carry them.`,
      { hint: 'An admin can remove the rule under Settings, Visibility.' },
    )
}

const FORK_BRANCH_PREFIX = 'fork/rep_'

export const isForkBranch = (name: string) =>
  name.startsWith(FORK_BRANCH_PREFIX) || name.startsWith('cobalt/queue/')

type Fail = (code: string, detail: string, more?: object) => never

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
