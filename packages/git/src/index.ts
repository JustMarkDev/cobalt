import { createReadCache } from './cached'
import { guarded } from './guarded'
import { pierreFromEnv, pierreRepo } from './pierre'
import { sharedTierFromEnv } from './redis-tier'
import type { GitRepo } from './types'

export type { CommitFilesOptions, GitRepo, MergeOptions, Refs } from './types'

export const readCache = createReadCache({ shared: sharedTierFromEnv() })

export function getGitRepo(id: string): GitRepo {
  return readCache.wrap(id, guarded(pierreRepo(pierreFromEnv(), id)))
}
