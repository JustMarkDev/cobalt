import { v } from 'convex/values'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { signedIn } from '../lib/actor'
import {
  accountByHandle,
  assertAdmin,
  canWrite,
  resolve,
  roleIn,
} from '../lib/access'
import { fail, finish, out } from '../lib/errors'
import { audit } from '../lib/audit'
import { presentRepo } from '../lib/present'
import { notify } from './notifications'
import { subjectOf } from './reactions'
import { newId } from '@cobaltforge/api/ids'
import {
  LIMIT_DURATIONS,
  interactionRefusal,
} from '@cobaltforge/api/moderation'
import type { LimitDuration, LimitRec } from '@cobaltforge/api/moderation'
import type { Actor } from '../lib/actor'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

export const refusal = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const [acct, me, blocked, landed] = await Promise.all([
      ctx.db.get('accounts', repo.ownerId),
      accountByHandle(ctx, p.handle),
      ctx.db
        .query('blocks')
        .withIndex('by_accountId_and_handle', (q) =>
          q.eq('accountId', repo.ownerId).eq('handle', p.handle.toLowerCase()),
        )
        .first(),
      ctx.db
        .query('landers')
        .withIndex('by_repoId_and_handle', (q) =>
          q.eq('repoId', repo._id).eq('handle', p.handle),
        )
        .first(),
    ])
    return out(
      interactionRefusal({
        repo: `${repo.owner}/${repo.name}`,
        owner: acct?.handle ?? repo.owner,
        canWrite: await canWrite(ctx, repo, p),
        blocked: blocked !== null,
        limit: repo.interactionLimit as LimitRec | undefined,
        now: Date.now(),
        accountCreated: me?.created ?? null,
        contributed: landed !== null,
      }),
    )
  },
})

export const setLimit = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    level: v.union(v.null(), v.string()),
    duration: v.union(v.null(), v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    await assertAdmin(ctx, repo, p)
    const at = Date.now()
    const next =
      a.level && a.duration
        ? {
            level: a.level,
            expires: at + LIMIT_DURATIONS[a.duration as LimitDuration],
            by: p.handle,
          }
        : undefined
    if (a.dry)
      return finish(
        true,
        await presentRepo(ctx, repo, at, { interactionLimit: next }),
      )
    await ctx.db.patch('repos', repo._id, {
      interactionLimit: next,
      version: repo.version + 1,
    })
    await audit(
      ctx,
      repo.ownerId,
      p,
      next ? 'interactions.limited' : 'interactions.unlimited',
      `${repo.owner}/${repo.name}`,
      next
        ? { level: next.level, until: new Date(next.expires).toISOString() }
        : {},
    )
    return out(
      await presentRepo(ctx, (await ctx.db.get('repos', repo._id))!, at),
    )
  },
})

/** The account whose blocks `p` may manage: their own, or one they administer. */
async function blockingAccount(ctx: QueryCtx, account: string, p: Actor) {
  const a = await accountByHandle(ctx, account)
  if (!a) return fail('not_found', `No account ${account}.`)
  const role = a.handle === p.handle ? 'owner' : await roleIn(ctx, a, p.handle)
  if (role !== 'owner' && role !== 'admin')
    fail(
      'forbidden',
      `Only ${account} or its owners and admins manage its blocks.`,
    )
  return a
}

const presentBlock = (a: Doc<'accounts'>, b: Doc<'blocks'>) => ({
  object: 'block' as const,
  account: a.handle,
  handle: b.handle,
  by: b.by,
  created_at: new Date(b.at).toISOString(),
})

export const listBlocks = query({
  args: { account: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const acct = await blockingAccount(ctx, a.account, p)
    const rows = await ctx.db
      .query('blocks')
      .withIndex('by_accountId_and_handle', (q) => q.eq('accountId', acct._id))
      .take(1000)
    return out(rows.map((b) => presentBlock(acct, b)))
  },
})

export const setBlock = mutation({
  args: {
    account: v.string(),
    handle: v.string(),
    on: v.boolean(),
    dry: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const acct = await blockingAccount(ctx, a.account, p)
    const h = a.handle.toLowerCase()
    if (a.on && (await accountByHandle(ctx, h))?.kind !== 'person')
      fail('not_found', `No person ${a.handle}.`)
    if (a.on && (h === acct.handle || (await roleIn(ctx, acct, h))))
      fail(
        'invalid_request',
        `${a.handle} belongs to ${acct.handle}; they cannot be blocked from it.`,
      )
    if (a.dry) return null
    const had = await ctx.db
      .query('blocks')
      .withIndex('by_accountId_and_handle', (q) =>
        q.eq('accountId', acct._id).eq('handle', h),
      )
      .first()
    if (a.on && !had)
      await ctx.db.insert('blocks', {
        accountId: acct._id,
        handle: h,
        by: p.handle,
        at: Date.now(),
      })
    if (!a.on && had) await ctx.db.delete('blocks', had._id)
    if (a.on !== Boolean(had))
      await audit(ctx, acct._id, p, a.on ? 'user.blocked' : 'user.unblocked', h)
    return null
  },
})

const presentReport = (repo: Doc<'repos'>, r: Doc<'reports'>) => ({
  object: 'report' as const,
  id: r.publicId,
  repo: `${repo.owner}/${repo.name}`,
  subject: r.subject,
  reason: r.reason,
  note: r.note,
  by: r.by,
  state: r.state,
  resolved_by: r.resolvedBy,
  created_at: new Date(r.at).toISOString(),
})

export const createReport = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    subject: v.string(),
    reason: v.string(),
    note: v.string(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    await subjectOf(ctx, repo, a.subject, p)
    const at = Date.now()
    const row = {
      repoId: repo._id,
      publicId: newId('report', at),
      subject: a.subject,
      reason: a.reason,
      note: a.note,
      by: p.handle,
      state: 'open' as const,
      resolvedBy: null,
      at,
    }
    if (a.dry)
      return finish(
        true,
        presentReport(repo, { ...row, _id: '' as never, _creationTime: at }),
      )
    const id = await ctx.db.insert('reports', row)
    const full = `${repo.owner}/${repo.name}`
    for (const h of repo.maintainers)
      if (h !== p.handle)
        await notify(ctx, h, {
          kind: 'mention',
          title: `${p.handle} reported ${a.subject} in ${full} as ${a.reason}`,
          repo: full,
          path: `/${full}/settings?section=moderation`,
        })
    await audit(ctx, repo.ownerId, p, 'report.filed', `${full} ${a.subject}`, {
      reason: a.reason,
    })
    return out(presentReport(repo, (await ctx.db.get('reports', id))!))
  },
})

export const listReports = query({
  args: { owner: v.string(), name: v.string(), state: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    await assertAdmin(ctx, repo, p)
    const rows = await ctx.db
      .query('reports')
      .withIndex('by_repoId_and_at', (q) => q.eq('repoId', repo._id))
      .order('desc')
      .take(500)
    return out(
      rows
        .filter((r) => a.state === 'all' || r.state === a.state)
        .map((r) => presentReport(repo, r)),
    )
  },
})

export const resolveReport = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    id: v.string(),
    state: v.union(v.literal('resolved'), v.literal('dismissed')),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    await assertAdmin(ctx, repo, p)
    const r = await ctx.db
      .query('reports')
      .withIndex('by_publicId', (q) => q.eq('publicId', a.id))
      .unique()
    if (!r || r.repoId !== repo._id)
      return fail('not_found', `No report ${a.id}.`)
    if (a.dry)
      return finish(
        true,
        presentReport(repo, { ...r, state: a.state, resolvedBy: p.handle }),
      )
    await ctx.db.patch('reports', r._id, {
      state: a.state,
      resolvedBy: p.handle,
    })
    await audit(
      ctx,
      repo.ownerId,
      p,
      'report.resolved',
      `${repo.owner}/${repo.name} ${r.subject}`,
      {
        state: a.state,
      },
    )
    return out(presentReport(repo, (await ctx.db.get('reports', r._id))!))
  },
})
