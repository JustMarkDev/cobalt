import { v } from 'convex/values'
import { defaultProfile, parseProfile } from '@cobaltforge/api/profile-md'
import type { ProfileProblem } from '@cobaltforge/api/profile-md'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { actorOf, signedIn } from '../lib/actor'
import { accountByHandle, canRead, repoByKey } from '../lib/access'
import { fail, finish, out } from '../lib/errors'
import { lastProfile } from '../lib/profiles'
import { editable } from './accounts'
import type { Actor } from '../lib/actor'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

type Version = { version: number; source: string; by: string; at: number }

async function present(
  ctx: QueryCtx,
  a: Doc<'accounts'>,
  last: Version | null,
  p: Actor | null,
) {
  const source = last?.source ?? defaultProfile(a)
  const r = parseProfile(source)
  const f = r.ok ? r.profile : null
  const pinned: Array<string> = []
  for (const full of f?.pinned ?? []) {
    const repo = await repoByKey(ctx, full)
    if (repo && (await canRead(ctx, repo, p)))
      pinned.push(`${repo.owner}/${repo.name}`)
  }
  return {
    object: 'profile_document' as const,
    handle: a.handle,
    version: last?.version ?? 0,
    source,
    name: a.name,
    bio: a.bio,
    status: f?.status ?? null,
    links: f?.links ?? [],
    pinned,
    show_achievements: f?.show_achievements ?? true,
    markdown: f?.markdown ?? '',
    updated_at: last ? new Date(last.at).toISOString() : null,
    updated_by: last?.by ?? null,
  }
}

export const get = query({
  args: { handle: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const acct = await accountByHandle(ctx, a.handle)
    if (!acct) return fail('not_found', `No account ${a.handle}.`)
    return out(await present(ctx, acct, await lastProfile(ctx, acct._id), p))
  },
})

export const put = mutation({
  args: {
    handle: v.string(),
    source: v.string(),
    base: v.optional(v.number()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const acct = await editable(ctx, a.handle, p)
    const last = await lastProfile(ctx, acct._id)
    const version = last?.version ?? 0
    if (a.base !== undefined && a.base !== version)
      fail(
        'version_mismatch',
        `profile.md is at version ${version}, not ${a.base}. Read it again and redo your edit.`,
      )
    const r = parseProfile(a.source)
    const errors: Array<ProfileProblem> = r.ok ? [] : r.errors
    if (r.ok)
      for (const [i, full] of r.profile.pinned.entries()) {
        const repo = await repoByKey(ctx, full)
        if (!repo || repo.visibility === 'private')
          errors.push({
            pointer: `/frontmatter/pinned/${i}`,
            code: 'not_found',
            message: `No public repository ${full}.`,
          })
      }
    if (!r.ok || errors.length)
      return fail(
        'invalid_request',
        `profile.md has ${errors.length} problem${errors.length === 1 ? '' : 's'}: ${errors[0].message}`,
        { errors },
      )
    const name = r.profile.name ?? acct.name
    const bio = r.profile.bio ?? ''
    const at = Date.now()
    const entry = { version: version + 1, source: a.source, by: p.handle, at }
    if (a.dry)
      return finish(true, await present(ctx, { ...acct, name, bio }, entry, p))
    if (last?.source === a.source) return out(await present(ctx, acct, last, p))
    await ctx.db.insert('profileVersions', { accountId: acct._id, ...entry })
    await ctx.db.patch('accounts', acct._id, {
      name,
      bio,
      updated: at,
      version: acct.version + 1,
    })
    const after = (await ctx.db.get('accounts', acct._id))!
    return out(await present(ctx, after, entry, p))
  },
})

export const versions = query({
  args: { handle: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const acct = await editable(ctx, a.handle, p)
    const rows = await ctx.db
      .query('profileVersions')
      .withIndex('by_accountId_and_version', (q) => q.eq('accountId', acct._id))
      .order('desc')
      .take(100)
    return out(
      rows.map((r) => ({
        object: 'profile_version' as const,
        version: r.version,
        source: r.source,
        by: r.by,
        created_at: new Date(r.at).toISOString(),
      })),
    )
  },
})
