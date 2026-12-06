import { v } from 'convex/values'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { signedIn } from '../lib/actor'
import { fail, finish, out } from '../lib/errors'
import { newId } from '@cobaltforge/api/ids'
import { MAX_VIEWS } from '@cobaltforge/api/saved-views'
import type { ViewRec } from '@cobaltforge/api/saved-views'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

const scope = v.union(v.literal('issues'), v.literal('work'))

async function accountOf(ctx: QueryCtx, handle: string) {
  const a = await ctx.db
    .query('accounts')
    .withIndex('by_handle', (q) => q.eq('handle', handle))
    .unique()
  if (!a) fail('not_found', `No account ${handle}.`)
  return a
}

const rec = (d: Doc<'savedViews'>): ViewRec => ({
  id: d.publicId,
  scope: d.scope,
  repo: d.repo,
  name: d.name,
  query: JSON.parse(d.query) as Record<string, string>,
  created: d.created,
  updated: d.updated,
})

async function mine(ctx: QueryCtx, handle: string) {
  const a = await accountOf(ctx, handle)
  return ctx.db
    .query('savedViews')
    .withIndex('by_accountId', (q) => q.eq('accountId', a._id))
    .take(MAX_VIEWS)
}

export const list = query({
  args: { scope: v.optional(scope), repo: v.optional(v.string()) },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const rows = (await mine(ctx, p.handle)).filter(
      (d) =>
        (!a.scope || d.scope === a.scope) &&
        (!a.repo || d.repo?.toLowerCase() === a.repo.toLowerCase()),
    )
    return out(rows.map(rec))
  },
})

export const create = mutation({
  args: {
    scope,
    repo: v.union(v.null(), v.string()),
    name: v.string(),
    query: v.string(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const acc = await accountOf(ctx, p.handle)
    if ((await mine(ctx, p.handle)).length >= MAX_VIEWS)
      fail('limit_reached', `An account keeps at most ${MAX_VIEWS} views.`)
    const at = Date.now()
    const id = await ctx.db.insert('savedViews', {
      accountId: acc._id,
      publicId: newId('savedView', at),
      scope: a.scope,
      repo: a.repo,
      name: a.name,
      query: a.query,
      created: at,
      updated: at,
    })
    return finish(a.dry, rec((await ctx.db.get('savedViews', id))!))
  },
})

async function findMine(ctx: QueryCtx, handle: string, id: string) {
  const row = (await mine(ctx, handle)).find((d) => d.publicId === id)
  if (!row) fail('not_found', `No saved view ${id}.`)
  return row
}

export const update = mutation({
  args: {
    id: v.string(),
    name: v.optional(v.string()),
    query: v.optional(v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const row = await findMine(ctx, p.handle, a.id)
    await ctx.db.patch('savedViews', row._id, {
      ...(a.name !== undefined ? { name: a.name } : {}),
      ...(a.query !== undefined ? { query: a.query } : {}),
      updated: Date.now(),
    })
    return finish(a.dry, rec((await ctx.db.get('savedViews', row._id))!))
  },
})

export const remove = mutation({
  args: { id: v.string(), dry: v.optional(v.boolean()) },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const row = await findMine(ctx, p.handle, a.id)
    await ctx.db.delete('savedViews', row._id)
    return finish(a.dry, null)
  },
})
