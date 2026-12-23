import type { Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

/** The latest profile.md an account wrote, or null. */
export const lastProfile = (ctx: QueryCtx, accountId: Id<'accounts'>) =>
  ctx.db
    .query('profileVersions')
    .withIndex('by_accountId_and_version', (q) => q.eq('accountId', accountId))
    .order('desc')
    .first()
