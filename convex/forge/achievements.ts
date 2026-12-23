import { v } from 'convex/values'
import { paginationOptsValidator } from 'convex/server'
import { parseProfile } from '@cobaltforge/api/profile-md'
import { presentAchievements } from '@cobaltforge/api/achievements'
import type { BadgeId } from '@cobaltforge/api/achievements'
import { internal } from '../_generated/api'
import { internalMutation, query } from '../_generated/server'
import { actorOf } from '../lib/actor'
import { accountByHandle } from '../lib/access'
import { fail, out } from '../lib/errors'
import { hydrate } from '../lib/changes'
import { lastProfile } from '../lib/profiles'
import { noteChange } from '../lib/achievements'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

export const list = query({
  args: { handle: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const acct = await accountByHandle(ctx, a.handle)
    if (!acct || acct.kind !== 'person')
      return fail('not_found', `No person ${a.handle}.`)
    const last = await lastProfile(ctx, acct._id)
    const parsed = last ? parseProfile(last.source) : null
    const hidden = parsed?.ok ? !parsed.profile.show_achievements : false
    const rows = await ctx.db
      .query('achievements')
      .withIndex('by_handle_and_badge', (q) => q.eq('handle', acct.handle))
      .take(50)
    const got = new Map(rows.map((r) => [r.badge as BadgeId, r.at]))
    return out(
      presentAchievements(acct.handle, got, {
        hidden,
        self: p?.handle === acct.handle,
      }),
    )
  },
})

async function noteDoc(ctx: MutationCtx, doc: Doc<'changes'>) {
  // Facts come from landings and reviews: skip the rest without reading it.
  if (doc.state !== 'landed') {
    const review = await ctx.db
      .query('changeParts')
      .withIndex('by_changeId_and_kind_and_seq', (q) =>
        q.eq('changeId', doc._id).eq('kind', 'review'),
      )
      .first()
    if (!review) return
  }
  const repo = await ctx.db.get('repos', doc.repoId)
  if (!repo) return
  await noteChange(ctx, repo, (await hydrate(ctx, doc)).rec)
}

/**
 * Read every change once and award what it shows, a page at a time, for a
 * deployment that had changes before achievements. Safe to run again.
 */
export const backfill = internalMutation({
  args: { paginationOpts: paginationOptsValidator },
  returns: v.null(),
  handler: async (ctx, a) => {
    const page = await ctx.db.query('changes').paginate(a.paginationOpts)
    for (const doc of page.page) await noteDoc(ctx, doc)
    if (!page.isDone)
      await ctx.scheduler.runAfter(0, internal.forge.achievements.backfill, {
        paginationOpts: {
          numItems: a.paginationOpts.numItems,
          cursor: page.continueCursor,
        },
      })
    return null
  },
})
