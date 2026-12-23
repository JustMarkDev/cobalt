import { v } from 'convex/values'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { actorOf, signedIn } from '../lib/actor'
import { assertAdmin, canWrite, resolve } from '../lib/access'
import { fail, finish, out } from '../lib/errors'
import { actorFor, counters, emit } from '../lib/events'
import { audit } from '../lib/audit'
import { hydrate, loadChange } from '../lib/changes'
import {
  assertUnlocked,
  parseSubject,
  presentReactions,
} from '@cobaltforge/api/reactions'
import type { LockRec } from '@cobaltforge/api/reactions'
import type { Actor } from '../lib/actor'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

const missing = (subject: string): never =>
  fail('not_found', `Nothing here is ${subject}.`, {
    hint: 'Name issue:N, change:N, or issue:N/comment:ID or change:N/comment:ID.',
  })

/** What a subject names here, and the lock on its conversation. */
export async function subjectOf(
  ctx: QueryCtx,
  repo: Doc<'repos'>,
  subject: string,
  p: Actor | null,
): Promise<{ lock: LockRec | undefined }> {
  const s = parseSubject(subject)
  if (!s) return missing(subject)
  if (s.kind === 'issue') {
    const i = await ctx.db
      .query('issues')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', repo._id).eq('number', s.number),
      )
      .unique()
    if (!i) return missing(subject)
    if (s.comment) {
      const c = await ctx.db
        .query('issueComments')
        .withIndex('by_repoId_and_publicId', (q) =>
          q.eq('repoId', repo._id).eq('publicId', s.comment!),
        )
        .unique()
      if (!c || c.issueId !== i._id) return missing(subject)
    }
    return { lock: i.locked as LockRec | undefined }
  }
  const l = await loadChange(ctx, repo, String(s.number), p).catch(() =>
    missing(subject),
  )
  if (s.comment && !(l.rec.comments ?? []).some((x) => x.id === s.comment))
    return missing(subject)
  return { lock: l.rec.locked }
}

async function rowsOf(ctx: QueryCtx, repo: Doc<'repos'>, subject: string) {
  return await ctx.db
    .query('reactions')
    .withIndex('by_repoId_and_subject_and_reaction_and_handle', (q) =>
      q.eq('repoId', repo._id).eq('subject', subject),
    )
    .take(5000)
}

export const list = query({
  args: { owner: v.string(), name: v.string(), subject: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    await subjectOf(ctx, repo, a.subject, p)
    return out(
      presentReactions(
        a.subject,
        await rowsOf(ctx, repo, a.subject),
        p?.handle ?? null,
      ),
    )
  },
})

export const set = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    subject: v.string(),
    reaction: v.string(),
    on: v.boolean(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const { lock } = await subjectOf(ctx, repo, a.subject, p)
    assertUnlocked(
      (code, detail, more) => fail(code, detail, more),
      lock,
      await canWrite(ctx, repo, p),
      a.subject,
    )
    const had = await ctx.db
      .query('reactions')
      .withIndex('by_repoId_and_subject_and_reaction_and_handle', (q) =>
        q
          .eq('repoId', repo._id)
          .eq('subject', a.subject)
          .eq('reaction', a.reaction)
          .eq('handle', p.handle),
      )
      .unique()
    if (a.on && !had)
      await ctx.db.insert('reactions', {
        repoId: repo._id,
        subject: a.subject,
        reaction: a.reaction,
        handle: p.handle,
      })
    if (!a.on && had) await ctx.db.delete('reactions', had._id)
    return finish(
      a.dry,
      presentReactions(a.subject, await rowsOf(ctx, repo, a.subject), p.handle),
    )
  },
})

export const setLock = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    kind: v.union(v.literal('issue'), v.literal('change')),
    number: v.number(),
    reason: v.union(v.null(), v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    await assertAdmin(ctx, repo, p)
    const at = Date.now()
    const locked = a.reason ? { reason: a.reason, by: p.handle, at } : undefined
    let id = ''
    if (a.kind === 'issue') {
      const i = await ctx.db
        .query('issues')
        .withIndex('by_repoId_and_number', (q) =>
          q.eq('repoId', repo._id).eq('number', a.number),
        )
        .unique()
      if (!i) return fail('not_found', `No issue #${a.number} here.`)
      if ((i.locked?.reason ?? null) === a.reason) return out(null)
      if (a.dry) return finish(true, null)
      await ctx.db.patch('issues', i._id, { locked, version: i.version + 1 })
      id = i.publicId
      const c = await counters(ctx, repo)
      await ctx.db.patch('repoCounters', c._id, { issueRev: c.issueRev + 1 })
    } else {
      const doc = await ctx.db
        .query('changes')
        .withIndex('by_repoId_and_number', (q) =>
          q.eq('repoId', repo._id).eq('number', a.number),
        )
        .unique()
      if (!doc) return fail('not_found', `No change #${a.number} here.`)
      const l = await hydrate(ctx, doc)
      if ((l.rec.locked?.reason ?? null) === a.reason) return out(null)
      if (a.dry) return finish(true, null)
      await ctx.db.patch('changes', doc._id, {
        locked,
        version: doc.version + 1,
      })
      id = doc.publicId
      const c = await counters(ctx, repo)
      await ctx.db.patch('repoCounters', c._id, { changeRev: c.changeRev + 1 })
    }
    await emit(
      ctx,
      repo,
      `${a.kind}.${a.reason ? 'locked' : 'unlocked'}`,
      await actorFor(ctx, p.handle),
      { object: a.kind, id, number: a.number },
      ['locked'],
      a.reason ? { reason: a.reason } : null,
    )
    await audit(
      ctx,
      repo.ownerId,
      p,
      a.reason ? 'conversation.locked' : 'conversation.unlocked',
      `${repo.owner}/${repo.name}#${a.number}`,
      a.reason ? { reason: a.reason } : {},
    )
    return out(null)
  },
})
