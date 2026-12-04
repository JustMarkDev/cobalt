import type { Usage } from '@cobaltforge/api/plans'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

import { monthOf } from './time'

type Ctx = Pick<QueryCtx, 'db'>

export async function usageOf(
  ctx: Ctx,
  accountId: Id<'accounts'>,
  now: number = Date.now(),
): Promise<Usage> {
  const repos = await ctx.db
    .query('repos')
    .withIndex('by_ownerId_and_name', (q) => q.eq('ownerId', accountId))
    .take(500)
  let storageBytes = 0
  for (const r of repos) {
    const size = await ctx.db
      .query('repoSizes')
      .withIndex('by_repoId', (q) => q.eq('repoId', r._id))
      .unique()
    const lfs = await ctx.db
      .query('repoLfs')
      .withIndex('by_repoId', (q) => q.eq('repoId', r._id))
      .unique()
    storageBytes += (size?.bytes ?? 0) + (lfs?.bytes ?? 0)
  }
  const month = await ctx.db
    .query('accountUsage')
    .withIndex('by_accountId_and_month', (q) =>
      q.eq('accountId', accountId).eq('month', monthOf(now)),
    )
    .unique()
  return {
    storageBytes,
    transferBytes: month?.transferBytes ?? 0,
    pushBytes: month?.pushBytes ?? 0,
  }
}

export async function markStale(ctx: MutationCtx, repo: Doc<'repos'>) {
  const row = await ctx.db
    .query('repoSizes')
    .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
    .unique()
  if (row) {
    if (!row.stale) await ctx.db.patch('repoSizes', row._id, { stale: true })
    return
  }
  await ctx.db.insert('repoSizes', {
    repoId: repo._id,
    storeId: repo.storeId,
    bytes: 0,
    measured: 0,
    stale: true,
  })
}

export async function addUsage(
  ctx: MutationCtx,
  accountId: Id<'accounts'>,
  add: { transferBytes?: number; pushBytes?: number },
  now: number = Date.now(),
) {
  const month = monthOf(now)
  const row = await ctx.db
    .query('accountUsage')
    .withIndex('by_accountId_and_month', (q) =>
      q.eq('accountId', accountId).eq('month', month),
    )
    .unique()
  if (row)
    await ctx.db.patch('accountUsage', row._id, {
      transferBytes: row.transferBytes + (add.transferBytes ?? 0),
      pushBytes: row.pushBytes + (add.pushBytes ?? 0),
    })
  else
    await ctx.db.insert('accountUsage', {
      accountId,
      month,
      transferBytes: add.transferBytes ?? 0,
      pushBytes: add.pushBytes ?? 0,
    })
}
