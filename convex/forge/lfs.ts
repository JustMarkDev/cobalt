import { v } from 'convex/values'
import { GB, capsOf } from '@cobaltforge/api/plans'
import { judgeLfs } from '@cobaltforge/api/lfs-rules'
import { mutation } from '../lib/functions'
import { signedIn } from '../lib/actor'
import { resolve } from '../lib/access'
import { out } from '../lib/errors'
import { assertPushAllowed, limitsOf, planOf } from '../lib/plan'
import { addUsage, usageOf } from '../lib/usage'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

// Git LFS keeps big files outside the Git history. The HTTP side lives in
// packages/api; these are the records it asks for: what a repository has, what
// it may still take, and what a transfer costs the account.

const MAX_OBJECTS = 1000

async function lfsRow(ctx: MutationCtx, repo: Doc<'repos'>, oid: string) {
  return ctx.db
    .query('lfsObjects')
    .withIndex('by_repoId_and_oid', (q) =>
      q.eq('repoId', repo._id).eq('oid', oid),
    )
    .unique()
}

async function heldBytes(ctx: MutationCtx, repo: Doc<'repos'>) {
  const row = await ctx.db
    .query('repoLfs')
    .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
    .unique()
  return { row, bytes: row?.bytes ?? 0 }
}

export const batch = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    operation: v.union(v.literal('upload'), v.literal('download')),
    objects: v.array(v.object({ oid: v.string(), size: v.number() })),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const upload = a.operation === 'upload'
    const repo = await resolve(
      ctx,
      a.owner,
      a.name,
      p,
      upload ? 'write' : 'read',
    )
    if (upload) await assertPushAllowed(ctx, repo)
    const objects = a.objects.slice(0, MAX_OBJECTS)
    const stored = new Map<string, { size: number; ready: boolean }>()
    for (const o of objects) {
      if (!/^[0-9a-f]{64}$/.test(o.oid) || stored.has(o.oid)) continue
      const row = await lfsRow(ctx, repo, o.oid)
      if (row) stored.set(o.oid, { size: row.size, ready: row.ready })
    }
    const effective = await planOf(ctx, repo.ownerId)
    const caps = capsOf(effective.plan)
    const limits = await limitsOf(ctx, repo.ownerId, effective)
    const usage = await usageOf(ctx, repo.ownerId)
    const verdicts = judgeLfs({
      operation: a.operation,
      objects,
      stored,
      caps: { fileBytes: caps.lfsFileBytes, repoBytes: caps.lfsRepoBytes },
      repoBytes: (await heldBytes(ctx, repo)).bytes,
      roomBytes: limits.storageGb * GB - usage.storageBytes,
    })
    if (upload)
      for (const d of verdicts) {
        if (!('act' in d) || d.act !== 'upload') continue
        const row = await lfsRow(ctx, repo, d.oid)
        if (!row)
          await ctx.db.insert('lfsObjects', {
            repoId: repo._id,
            oid: d.oid,
            size: d.size,
            ready: false,
            created: Date.now(),
          })
        else if (!row.ready && row.size !== d.size)
          await ctx.db.patch('lfsObjects', row._id, { size: d.size })
      }
    return out({ storeId: repo.storeId, verdicts })
  },
})

// One file, about to move. A download is counted against the account's
// transfer the moment it starts; an upload only has to be expected.
export const object = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    oid: v.string(),
    operation: v.union(v.literal('upload'), v.literal('download')),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const upload = a.operation === 'upload'
    const repo = await resolve(
      ctx,
      a.owner,
      a.name,
      p,
      upload ? 'write' : 'read',
    )
    if (upload) await assertPushAllowed(ctx, repo)
    const row = await lfsRow(ctx, repo, a.oid)
    if (!row || (!upload && !row.ready))
      return out({ storeId: repo.storeId, found: false, size: 0, ready: false })
    if (!upload) await addUsage(ctx, repo.ownerId, { transferBytes: row.size })
    return out({
      storeId: repo.storeId,
      found: true,
      size: row.size,
      ready: row.ready,
    })
  },
})

// The bytes arrived and hash to the id. They count now, unless the repository
// or the account filled up while they were on their way.
export const stored = mutation({
  args: { owner: v.string(), name: v.string(), oid: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const row = await lfsRow(ctx, repo, a.oid)
    if (!row)
      return out({ ok: false, message: 'This upload was not asked for.' })
    if (row.ready) return out({ ok: true, message: '' })
    const effective = await planOf(ctx, repo.ownerId)
    const caps = capsOf(effective.plan)
    const limits = await limitsOf(ctx, repo.ownerId, effective)
    const usage = await usageOf(ctx, repo.ownerId)
    const held = await heldBytes(ctx, repo)
    if (
      held.bytes + row.size > caps.lfsRepoBytes ||
      usage.storageBytes + row.size > limits.storageGb * GB
    ) {
      await ctx.db.delete('lfsObjects', row._id)
      return out({
        ok: false,
        message: 'There is no longer room for this file.',
      })
    }
    await ctx.db.patch('lfsObjects', row._id, { ready: true })
    if (held.row)
      await ctx.db.patch('repoLfs', held.row._id, {
        bytes: held.bytes + row.size,
      })
    else await ctx.db.insert('repoLfs', { repoId: repo._id, bytes: row.size })
    await addUsage(ctx, repo.ownerId, { pushBytes: row.size })
    return out({ ok: true, message: '' })
  },
})
