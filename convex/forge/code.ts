import { v } from 'convex/values'
import {
  CODE_INDEX_VERSION,
  gramsToSearch,
  passes,
  scoreOf,
} from '@cobaltforge/api/code-search'
import type { CodeDoc, CodeQuery } from '@cobaltforge/api/code-search'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { actorOf, signedIn, system } from '../lib/actor'
import { canRead, repoByKey, resolve } from '../lib/access'
import { out } from '../lib/errors'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

/** How far the repository's code is indexed, as the API shows it. */
async function stateOf(ctx: QueryCtx, repo: Doc<'repos'>) {
  const s = await ctx.db
    .query('codeIndexes')
    .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
    .unique()
  return {
    branch: s?.branch ?? repo.defaultBranch,
    sha: s?.sha ?? null,
    files: s?.files ?? 0,
    updated: s?.updated ?? null,
    wanted: s ? s.wanted || (s.version ?? 1) < CODE_INDEX_VERSION : true,
  }
}

/** Mark a repository's index for a full pass: its owner or visibility moved. */
export async function wantCodeIndex(ctx: MutationCtx, repoId: Id<'repos'>) {
  const s = await ctx.db
    .query('codeIndexes')
    .withIndex('by_repoId', (q) => q.eq('repoId', repoId))
    .unique()
  if (s && !s.wanted) await ctx.db.patch('codeIndexes', s._id, { wanted: true })
}

export const state = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const sys = await system(ctx)
    const repo = await resolve(ctx, a.owner, a.name, sys)
    return out(await stateOf(ctx, repo))
  },
})

/** Settings that background work reads: dependency lookups, branch deletion. */
export const settings = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const sys = await system(ctx)
    const repo = await resolve(ctx, a.owner, a.name, sys)
    return out({
      dependencyLookups: repo.dependencyLookups !== false,
      deleteBranchOnLand: !!repo.deleteBranchOnLand,
    })
  },
})

export const get = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'read')
    return out(await stateOf(ctx, repo))
  },
})

/** Ask for a full pass. Someone who can write to the repository. */
export const want = mutation({
  args: { owner: v.string(), name: v.string(), dry: v.optional(v.boolean()) },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const s = await ctx.db
      .query('codeIndexes')
      .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
      .unique()
    if (!a.dry) {
      if (s) await ctx.db.patch('codeIndexes', s._id, { wanted: true })
      else
        await ctx.db.insert('codeIndexes', {
          repoId: repo._id,
          branch: repo.defaultBranch,
          sha: null,
          files: 0,
          updated: Date.now(),
          wanted: true,
        })
    }
    return out({ ...(await stateOf(ctx, repo)), wanted: true })
  },
})

/** Paths indexed for a repository, a page at a time. */
export const paths = query({
  args: {
    owner: v.string(),
    name: v.string(),
    after: v.union(v.null(), v.string()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const sys = await system(ctx)
    const repo = await resolve(ctx, a.owner, a.name, sys)
    const page = await ctx.db
      .query('codeFiles')
      .withIndex('by_repoId_and_path', (q) =>
        a.after === null
          ? q.eq('repoId', repo._id)
          : q.eq('repoId', repo._id).gt('path', a.after),
      )
      .take(1000)
    return out({
      paths: page.map((f) => f.path),
      next: page.length === 1000 ? page.at(-1)!.path : null,
    })
  },
})

/**
 * Write part of a pass: files read and files gone. The last part (`done`)
 * records the commit indexed.
 */
export const put = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    docs: v.string(),
    removed: v.array(v.string()),
    done: v.union(
      v.null(),
      v.object({ sha: v.string(), branch: v.string(), files: v.number() }),
    ),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const sys = await system(ctx)
    const repo = await resolve(ctx, a.owner, a.name, sys)
    const at = (path: string) =>
      ctx.db
        .query('codeFiles')
        .withIndex('by_repoId_and_path', (q) =>
          q.eq('repoId', repo._id).eq('path', path),
        )
        .unique()
    for (const path of a.removed) {
      const f = await at(path)
      if (f) await ctx.db.delete('codeFiles', f._id)
    }
    const stamp = {
      repoId: repo._id,
      owner: repo.owner.toLowerCase(),
      visibility: repo.visibility,
    }
    for (const d of JSON.parse(a.docs) as Array<CodeDoc>) {
      const f = await at(d.path)
      const row = { ...stamp, ...d }
      if (f) await ctx.db.replace('codeFiles', f._id, row)
      else await ctx.db.insert('codeFiles', row)
    }
    if (a.done) {
      const s = await ctx.db
        .query('codeIndexes')
        .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
        .unique()
      const row = {
        repoId: repo._id,
        branch: a.done.branch,
        sha: a.done.sha,
        files: a.done.files,
        updated: Date.now(),
        wanted: false,
        version: CODE_INDEX_VERSION,
      }
      if (s) await ctx.db.replace('codeIndexes', s._id, row)
      else await ctx.db.insert('codeIndexes', row)
    }
    return out(null)
  },
})

/** Repositories whose code was never indexed or was asked for again. */
export const pending = query({
  args: { limit: v.number(), wanted: v.optional(v.boolean()) },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const found: Array<string> = []
    for (const s of await ctx.db
      .query('codeIndexes')
      .withIndex('by_wanted', (q) => q.eq('wanted', true))
      .take(a.limit)) {
      const r = await ctx.db.get('repos', s.repoId)
      if (r) found.push(`${r.owner}/${r.name}`)
    }
    if (a.wanted) return out(found)
    // Indexed before the entries held what they hold now.
    if (found.length < a.limit)
      for (const s of await ctx.db.query('codeIndexes').take(500)) {
        if (found.length >= a.limit) break
        if (s.wanted || (s.version ?? 1) >= CODE_INDEX_VERSION) continue
        const r = await ctx.db.get('repos', s.repoId)
        if (r) found.push(`${r.owner}/${r.name}`)
      }
    if (found.length < a.limit)
      for (const r of await ctx.db.query('repos').take(500)) {
        if (found.length >= a.limit) break
        const s = await ctx.db
          .query('codeIndexes')
          .withIndex('by_repoId', (q) => q.eq('repoId', r._id))
          .unique()
        if (!s) found.push(`${r.owner}/${r.name}`)
      }
    return out(found)
  },
})

type Hit = {
  repo: string
  sha: string | null
  branch: string
  doc: CodeDoc
  score: number
  updated: number
}

/**
 * Files that match, from repositories the caller can read. Each repository
 * group is a query of its own: public code, then each owner the caller acts
 * for, then repositories a team gives them; a last unfiltered pass catches
 * what they read as a collaborator. Ranked: name and path, then symbols,
 * then the repository's last push.
 */
export const search = query({
  args: { q: v.string(), limit: v.number() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const q = JSON.parse(a.q) as CodeQuery
    // Words go through the token index; quoted text alone, through trigrams.
    const byTokens = q.terms.length > 0
    const text = byTokens ? q.terms.join(' ') : gramsToSearch(q).join(' ')
    if (!text) return out([])
    type Filter = {
      repoId?: Id<'repos'>
      owner?: string
      visibility?: 'public'
    }
    const filters: Array<Filter> = []
    if (q.repo.length) {
      for (const key of q.repo.slice(0, 10)) {
        const r = await repoByKey(ctx, key)
        if (r) filters.push({ repoId: r._id })
      }
    } else if (q.org.length) {
      for (const o of q.org.slice(0, 10)) filters.push({ owner: o })
    } else {
      filters.push({ visibility: 'public' })
      if (p) {
        const owners = new Set<string>([p.handle.toLowerCase()])
        const me = await ctx.db
          .query('accounts')
          .withIndex('by_handle', (x) => x.eq('handle', p.handle))
          .unique()
        if (me)
          for (const m of await ctx.db
            .query('memberships')
            .withIndex('by_personId', (x) => x.eq('personId', me._id))
            .take(20)) {
            const org = await ctx.db.get('accounts', m.organizationId)
            if (org) owners.add(org.handle.toLowerCase())
          }
        for (const o of owners) filters.push({ owner: o })
        for (const t of await ctx.db
          .query('teamMembers')
          .withIndex('by_handle', (x) => x.eq('handle', p.handle))
          .take(20))
          for (const g of await ctx.db
            .query('teamRepos')
            .withIndex('by_teamId_and_repoId', (x) => x.eq('teamId', t.teamId))
            .take(30))
            filters.push({ repoId: g.repoId })
        filters.push({})
      }
    }
    const repos = new Map<Id<'repos'>, Doc<'repos'> | null>()
    const readable = new Map<Id<'repos'>, boolean>()
    const indexes = new Map<Id<'repos'>, Awaited<ReturnType<typeof stateOf>>>()
    const seen = new Set<Id<'codeFiles'>>()
    const hits: Array<Hit> = []
    for (const f of filters) {
      const rows = byTokens
        ? await ctx.db
            .query('codeFiles')
            .withSearchIndex('search_tokens', (x) => {
              let s = x.search('tokens', text)
              if (f.repoId) s = s.eq('repoId', f.repoId)
              if (f.owner) s = s.eq('owner', f.owner)
              if (f.visibility) s = s.eq('visibility', f.visibility)
              return s
            })
            .take(256)
        : await ctx.db
            .query('codeFiles')
            .withSearchIndex('search_grams', (x) => {
              let s = x.search('grams', text)
              if (f.repoId) s = s.eq('repoId', f.repoId)
              if (f.owner) s = s.eq('owner', f.owner)
              if (f.visibility) s = s.eq('visibility', f.visibility)
              return s
            })
            .take(256)
      for (const row of rows) {
        if (seen.has(row._id)) continue
        seen.add(row._id)
        if (!repos.has(row.repoId)) {
          const r = await ctx.db.get('repos', row.repoId)
          repos.set(row.repoId, r)
          readable.set(row.repoId, !!r && (await canRead(ctx, r, p)))
          if (r) indexes.set(row.repoId, await stateOf(ctx, r))
        }
        const r = repos.get(row.repoId)
        if (!r || !readable.get(row.repoId)) continue
        const full = `${r.owner}/${r.name}`
        const doc: CodeDoc = {
          path: row.path,
          lang: row.lang,
          size: row.size,
          tokens: row.tokens,
          grams: row.grams,
          symbols: row.symbols,
        }
        if (!passes(q, full, doc)) continue
        const ix = indexes.get(row.repoId)!
        hits.push({
          repo: full,
          sha: ix.sha,
          branch: ix.branch,
          doc: { ...doc, tokens: '', grams: undefined },
          score: scoreOf(q, doc),
          updated: r.updated,
        })
      }
    }
    hits.sort(
      (x, y) =>
        y.score - x.score ||
        y.updated - x.updated ||
        (x.repo + x.doc.path < y.repo + y.doc.path ? -1 : 1),
    )
    return out(hits.slice(0, a.limit))
  },
})
