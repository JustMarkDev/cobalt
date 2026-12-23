// Outside collaborators of a repository, and the invitations that make
// them; the rules are in @cobaltforge/api/repo-invites.
import { v } from 'convex/values'
import { newId } from '@cobaltforge/api/ids'
import {
  MAX_PENDING_INVITES,
  inviteExpired,
  presentCollaborator,
} from '@cobaltforge/api/repo-invites'
import type { RepoInviteRec } from '@cobaltforge/api/repo-invites'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { signedIn } from '../lib/actor'
import { accountByHandle, assertAdmin, isMember, resolve } from '../lib/access'
import { bumpAccess } from '../lib/acl'
import { fail, finish, out } from '../lib/errors'
import { notify } from './notifications'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

const rec = (repo: Doc<'repos'>, d: Doc<'repoInvites'>): RepoInviteRec => ({
  id: d.publicId,
  repo: `${repo.owner}/${repo.name}`,
  login: d.login,
  by: d.by,
  created: d.created,
})

const invitesOf = (ctx: QueryCtx, repo: Doc<'repos'>) =>
  ctx.db
    .query('repoInvites')
    .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
    .take(200)

export const list = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const now = Date.now()
    const invites = (await invitesOf(ctx, repo))
      .map((d) => rec(repo, d))
      .filter((i) => !inviteExpired(i, now))
    return out([
      ...[...repo.collaborators]
        .filter((h) => h !== repo.owner)
        .sort()
        .map((h) =>
          presentCollaborator(h, 'active', {
            maintainer: repo.maintainers.includes(h),
          }),
        ),
      ...invites.map((i) =>
        presentCollaborator(i.login, 'invited', { invite: i }),
      ),
    ])
  },
})

export const invite = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    login: v.string(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    await assertAdmin(ctx, repo, p)
    const h = a.login.toLowerCase()
    const who = await accountByHandle(ctx, h)
    if (!who || who.kind !== 'person')
      fail('not_found', `There is no person ${a.login}.`)
    if (await isMember(ctx, repo.owner, h))
      fail(
        'invalid_state',
        `${h} is already in ${repo.owner}: give them access with a team instead.`,
      )
    if (repo.collaborators.includes(h))
      return out(
        presentCollaborator(h, 'active', {
          maintainer: repo.maintainers.includes(h),
        }),
      )
    const now = Date.now()
    const all = await invitesOf(ctx, repo)
    for (const d of all)
      if (inviteExpired(rec(repo, d), now))
        await ctx.db.delete('repoInvites', d._id)
    const live = all.filter((d) => !inviteExpired(rec(repo, d), now))
    const had = live.find((d) => d.login === h)
    if (had)
      return out(presentCollaborator(h, 'invited', { invite: rec(repo, had) }))
    if (live.length >= MAX_PENDING_INVITES)
      fail(
        'limit_reached',
        `A repository has at most ${MAX_PENDING_INVITES} invitations waiting.`,
      )
    const row = {
      repoId: repo._id,
      publicId: newId('repoInvite', now),
      login: h,
      by: p.handle,
      created: now,
    }
    const id = await ctx.db.insert('repoInvites', row)
    const full = `${repo.owner}/${repo.name}`
    await notify(ctx, h, {
      kind: 'mention',
      title: `${p.handle} invited you to write to ${full}`,
      repo: full,
      path: '/work',
    })
    return finish(
      a.dry,
      presentCollaborator(h, 'invited', {
        invite: rec(repo, { ...row, _id: id, _creationTime: now }),
      }),
    )
  },
})

export const remove = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    login: v.string(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    await assertAdmin(ctx, repo, p)
    const h = a.login.toLowerCase()
    if (repo.maintainers.includes(h))
      fail(
        'invalid_state',
        `${h} is a maintainer: take them off the maintainers first.`,
      )
    const invites = (await invitesOf(ctx, repo)).filter((d) => d.login === h)
    if (!repo.collaborators.includes(h) && !invites.length)
      fail('not_found', `${h} is not a collaborator here.`)
    for (const d of invites) await ctx.db.delete('repoInvites', d._id)
    if (repo.collaborators.includes(h)) {
      await ctx.db.patch('repos', repo._id, {
        collaborators: repo.collaborators.filter((x) => x !== h),
      })
      await bumpAccess(ctx)
    }
    return finish(a.dry, null)
  },
})

export const mine = query({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const p = await signedIn(ctx)
    const now = Date.now()
    const out_: Array<RepoInviteRec> = []
    for (const d of await ctx.db
      .query('repoInvites')
      .withIndex('by_login', (q) => q.eq('login', p.handle.toLowerCase()))
      .take(100)) {
      const repo = await ctx.db.get('repos', d.repoId)
      if (!repo) continue
      const i = rec(repo, d)
      if (!inviteExpired(i, now)) out_.push(i)
    }
    return out(out_)
  },
})

export const answer = mutation({
  args: { id: v.string(), accept: v.boolean(), dry: v.optional(v.boolean()) },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const me = p.handle.toLowerCase()
    const d = await ctx.db
      .query('repoInvites')
      .withIndex('by_publicId', (q) => q.eq('publicId', a.id))
      .unique()
    const repo = d ? await ctx.db.get('repos', d.repoId) : null
    if (
      !d ||
      !repo ||
      d.login !== me ||
      inviteExpired(rec(repo, d), Date.now())
    )
      fail('not_found', `No invitation ${a.id} for you.`)
    await ctx.db.delete('repoInvites', d._id)
    if (a.accept && !repo.collaborators.includes(me)) {
      await ctx.db.patch('repos', repo._id, {
        collaborators: [...repo.collaborators, me],
      })
      await bumpAccess(ctx)
    }
    return finish(a.dry, null)
  },
})
