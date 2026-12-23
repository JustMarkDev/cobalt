import type { Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

export const IN_FLIGHT_MS = 15 * 60_000

const row = (ctx: QueryCtx, repoId: Id<'repos'>, base: string) =>
  ctx.db
    .query('baseLandings')
    .withIndex('by_repoId_and_base', (q) =>
      q.eq('repoId', repoId).eq('base', base),
    )
    .unique()

export async function landingState(
  ctx: QueryCtx,
  repoId: Id<'repos'>,
  base: string,
  now: number,
) {
  const r = await row(ctx, repoId, base)
  return {
    seq: r?.seq ?? 0,
    inFlight: (r?.pending ?? [])
      .filter((p) => now - p.at < IN_FLIGHT_MS)
      .map((p) => p.number),
  }
}

export async function recordLanding(
  ctx: MutationCtx,
  repoId: Id<'repos'>,
  base: string,
  number: number,
) {
  const r = await row(ctx, repoId, base)
  const at = Date.now()
  if (!r) {
    await ctx.db.insert('baseLandings', {
      repoId,
      base,
      seq: 1,
      pending: [{ number, at }],
    })
    return
  }
  await ctx.db.patch('baseLandings', r._id, {
    seq: r.seq + 1,
    pending: [
      ...r.pending.filter(
        (p) => p.number !== number && at - p.at < IN_FLIGHT_MS,
      ),
      { number, at },
    ],
  })
}

export async function settleLanding(
  ctx: MutationCtx,
  repoId: Id<'repos'>,
  base: string,
  number: number,
) {
  const r = await row(ctx, repoId, base)
  if (!r) return
  await ctx.db.patch('baseLandings', r._id, {
    pending: r.pending.filter((p) => p.number !== number),
  })
}
