// OAuth applications an account registered; the rules are in
// @cobaltforge/api/oauth-apps and checked before these run.
import { v } from 'convex/values'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { signedIn, system } from '../lib/actor'
import { fail, finish, out } from '../lib/errors'
import type { AppRec } from '@cobaltforge/api/oauth-apps'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

async function accountOf(ctx: QueryCtx, handle: string) {
  const a = await ctx.db
    .query('accounts')
    .withIndex('by_handle', (q) => q.eq('handle', handle))
    .unique()
  if (!a) fail('not_found', `No account ${handle}.`)
  return a
}

const rec = (d: Doc<'oauthApps'>): AppRec => ({
  id: d.clientId,
  owner: d.owner,
  name: d.name,
  redirectUris: d.redirectUris,
  homepage: d.homepage,
  description: d.description,
  created: d.created,
  updated: d.updated,
})

const byClient = (ctx: QueryCtx, clientId: string) =>
  ctx.db
    .query('oauthApps')
    .withIndex('by_clientId', (q) => q.eq('clientId', clientId))
    .unique()

async function mineOne(ctx: QueryCtx, handle: string, id: string) {
  const d = await byClient(ctx, id)
  if (!d || d.owner !== handle.toLowerCase())
    fail('not_found', `No application ${id}.`)
  return d
}

export const list = query({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const p = await signedIn(ctx)
    const a = await accountOf(ctx, p.handle)
    const rows = await ctx.db
      .query('oauthApps')
      .withIndex('by_accountId', (q) => q.eq('accountId', a._id))
      .take(100)
    return out(rows.map(rec).sort((x, y) => x.created - y.created))
  },
})

export const create = mutation({
  args: {
    clientId: v.string(),
    name: v.string(),
    redirectUris: v.array(v.string()),
    homepage: v.union(v.null(), v.string()),
    description: v.string(),
    max: v.number(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const acc = await accountOf(ctx, p.handle)
    const have = await ctx.db
      .query('oauthApps')
      .withIndex('by_accountId', (q) => q.eq('accountId', acc._id))
      .take(a.max)
    if (have.length >= a.max)
      fail(
        'limit_reached',
        `An account registers at most ${a.max} applications.`,
      )
    const at = Date.now()
    const row = {
      accountId: acc._id,
      clientId: a.clientId,
      owner: p.handle.toLowerCase(),
      name: a.name,
      redirectUris: a.redirectUris,
      homepage: a.homepage,
      description: a.description,
      created: at,
      updated: at,
    }
    const id = await ctx.db.insert('oauthApps', row)
    return finish(a.dry, rec({ ...row, _id: id, _creationTime: at }))
  },
})

export const update = mutation({
  args: {
    id: v.string(),
    name: v.optional(v.string()),
    redirectUris: v.optional(v.array(v.string())),
    homepage: v.optional(v.union(v.null(), v.string())),
    description: v.optional(v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const d = await mineOne(ctx, p.handle, a.id)
    const patch = {
      ...(a.name !== undefined ? { name: a.name } : {}),
      ...(a.redirectUris !== undefined ? { redirectUris: a.redirectUris } : {}),
      ...(a.homepage !== undefined ? { homepage: a.homepage } : {}),
      ...(a.description !== undefined ? { description: a.description } : {}),
      updated: Date.now(),
    }
    await ctx.db.patch('oauthApps', d._id, patch)
    return finish(a.dry, rec({ ...d, ...patch }))
  },
})

export const remove = mutation({
  args: { id: v.string(), dry: v.optional(v.boolean()) },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const d = await mineOne(ctx, p.handle, a.id)
    await ctx.db.delete('oauthApps', d._id)
    return finish(a.dry, null)
  },
})

export const client = query({
  args: { clientId: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const d = await byClient(ctx, a.clientId)
    return out(d ? rec(d) : null)
  },
})
