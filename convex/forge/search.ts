import { v } from 'convex/values'
import { query } from '../_generated/server'
import { repoByKey } from '../lib/access'
import { system } from '../lib/actor'
import { out } from '../lib/errors'
import { repoUrl } from '../lib/present'
import {
  changeSearchDoc,
  issueSearchDoc,
  repoSearchDoc,
} from '@cobaltforge/api/search'

export const docs = query({
  args: { after: v.union(v.null(), v.string()), repos: v.number() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const page = await ctx.db
      .query('repos')
      .withIndex('by_publicId', (q) =>
        a.after ? q.gt('publicId', a.after) : q,
      )
      .take(a.repos)
    const found = []
    for (const r of page) {
      const full = `${r.owner}/${r.name}`
      const url = repoUrl(r)
      found.push(repoSearchDoc({ ...r, id: r.publicId }, url))
      for await (const c of ctx.db
        .query('changes')
        .withIndex('by_repoId_and_number', (q) => q.eq('repoId', r._id)))
        found.push(changeSearchDoc(full, url, { ...c, id: c.publicId }))
      for await (const i of ctx.db
        .query('issues')
        .withIndex('by_repoId_and_number', (q) => q.eq('repoId', r._id)))
        found.push(issueSearchDoc(full, url, { ...i, id: i.publicId }))
    }
    return out({
      docs: found,
      next: page.length === a.repos ? page.at(-1)!.publicId : null,
    })
  },
})

export const item = query({
  args: { repo: v.string(), number: v.number() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const r = await repoByKey(ctx, a.repo)
    if (!r) return out(null)
    const full = `${r.owner}/${r.name}`
    const url = repoUrl(r)
    const c = await ctx.db
      .query('changes')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', r._id).eq('number', a.number),
      )
      .unique()
    if (c) return out(changeSearchDoc(full, url, { ...c, id: c.publicId }))
    const i = await ctx.db
      .query('issues')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', r._id).eq('number', a.number),
      )
      .unique()
    return out(i ? issueSearchDoc(full, url, { ...i, id: i.publicId }) : null)
  },
})
