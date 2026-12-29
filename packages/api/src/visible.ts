import { branchHidden } from './access-rules'
import type { Hiding } from './access-rules'
import { isForkBranch } from './forks'
import type { GitData } from './git'
import { apiError } from './problem'
import { SPEC_PREFIX } from './speculation-names'

const HEADS = 'refs/heads/'

export function refVisible(hidden: ReadonlyArray<Hiding>, ref: string) {
  if (!ref.startsWith(HEADS)) return true
  const branch = ref.slice(HEADS.length)
  return !isForkBranch(branch) && !branchHidden(hidden, branch)
}

export const runVisible = (hidden: ReadonlyArray<Hiding>, branch: string) =>
  !hidden.length ||
  (!branch.startsWith(SPEC_PREFIX) && !branchHidden(hidden, branch))

const SHA = /^[0-9a-f]{4,64}$/
const DEPTH = 1000
const BRANCHES = 20

const missing = (ref: string) =>
  apiError('not_found', `The ref ${ref} was not found.`)

export async function visibleRef<T extends string | undefined>(
  git: GitData,
  full: string,
  hidden: ReadonlyArray<Hiding>,
  ref: T,
  defaultBranch: () => Promise<string>,
): Promise<T | string> {
  if (!ref || !hidden.some((r) => r.kind === 'branch')) return ref
  const listed = await git.refs?.(full)
  if (!listed) throw missing(ref)
  const open = listed.branches.filter((b) =>
    refVisible(hidden, `${HEADS}${b.name}`),
  )
  if ([...open, ...listed.tags].some((r) => r.name === ref || r.sha === ref))
    return ref
  if (listed.branches.some((b) => b.name === ref) || !SHA.test(ref))
    throw missing(ref)
  const main = await defaultBranch()
  const order = [
    ...open.filter((b) => b.name === main),
    ...open.filter((b) => b.name !== main),
  ].slice(0, BRANCHES)
  for (const b of order) {
    const commits = await git
      .commits(full, DEPTH, { ref: b.name })
      .catch(() => [])
    const hit = commits.find((c) => c.sha.startsWith(ref))
    if (hit) return hit.sha
  }
  throw missing(ref)
}
