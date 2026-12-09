import { v } from 'convex/values'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { signedIn } from '../lib/actor'
import { canRead, resolve } from '../lib/access'
import { finish, out } from '../lib/errors'
import { watchLevel } from './notifications'

const level = v.union(
  v.literal('all'),
  v.literal('participating'),
  v.literal('none'),
)

export const get = query({
  args: { owner: v.string(), name: v.string(), subject: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    return out({
      repo: await watchLevel(ctx, repo, p.handle, ''),
      subject: a.subject
        ? await watchLevel(ctx, repo, p.handle, a.subject)
        : null,
    })
  },
})

export const set = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    subject: v.string(),
    level: v.union(v.null(), level),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const row = await ctx.db
      .query('watches')
      .withIndex('by_handle_and_repoId_and_subject', (q) =>
        q
          .eq('handle', p.handle)
          .eq('repoId', repo._id)
          .eq('subject', a.subject),
      )
      .unique()
    if (a.level === null) {
      if (row) await ctx.db.delete('watches', row._id)
    } else if (row) await ctx.db.patch('watches', row._id, { level: a.level })
    else
      await ctx.db.insert('watches', {
        repoId: repo._id,
        handle: p.handle,
        subject: a.subject,
        level: a.level,
      })
    return finish(a.dry, {
      repo: await watchLevel(ctx, repo, p.handle, ''),
      subject: a.subject
        ? await watchLevel(ctx, repo, p.handle, a.subject)
        : null,
    })
  },
})

export const mine = query({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const p = await signedIn(ctx)
    const rows = await ctx.db
      .query('watches')
      .withIndex('by_handle_and_repoId_and_subject', (q) =>
        q.eq('handle', p.handle),
      )
      .take(5000)
    const found = []
    for (const w of rows) {
      const repo = await ctx.db.get('repos', w.repoId)
      if (!repo || !(await canRead(ctx, repo, p))) continue
      found.push({
        repo: `${repo.owner}/${repo.name}`,
        subject: w.subject,
        level: w.level,
      })
    }
    return out(found)
  },
})
