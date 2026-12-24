import { v } from 'convex/values'
import { apiRateOf } from '@cobaltforge/api/plans'
import { query } from '../_generated/server'
import { actorOf } from '../lib/actor'
import { accountByHandle } from '../lib/access'
import { planOf } from '../lib/plan'

export const apiRate = query({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const who = await actorOf(ctx)
    if (!who) return 1
    const account = await accountByHandle(ctx, who.handle)
    if (!account) return 1
    let best = apiRateOf((await planOf(ctx, account._id)).plan)
    const mine = await ctx.db
      .query('memberships')
      .withIndex('by_personId', (q) => q.eq('personId', account._id))
      .take(200)
    for (const m of mine)
      best = Math.max(
        best,
        apiRateOf((await planOf(ctx, m.organizationId)).plan),
      )
    return best
  },
})
