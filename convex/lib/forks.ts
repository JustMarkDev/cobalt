import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

/** `repo` stops being a fork; it becomes the root of what was forked from it. */
export async function unlinkFork(ctx: MutationCtx, repo: Doc<'repos'>) {
  const oldRoot = repo.networkRoot
  await ctx.db.patch('repos', repo._id, {
    forkedFrom: undefined,
    networkRoot: undefined,
    version: repo.version + 1,
  })
  if (!oldRoot) return
  const network = await ctx.db
    .query('repos')
    .withIndex('by_networkRoot', (q) => q.eq('networkRoot', oldRoot))
    .take(5000)
  const byId = new Map(network.map((r) => [r._id, r]))
  for (const r of network) {
    let x: Doc<'repos'> | undefined = r
    for (let i = 0; x && i < 100; i++) {
      if (x.forkedFrom === repo._id) {
        await ctx.db.patch('repos', r._id, { networkRoot: repo._id })
        break
      }
      x = x.forkedFrom ? byId.get(x.forkedFrom) : undefined
    }
  }
}

/**
 * Before a repository is deleted: its forks are their owners', so they stay
 * and stand alone, and its parent counts one fork less.
 */
export async function forgetForkLinks(ctx: MutationCtx, repo: Doc<'repos'>) {
  for (const f of await ctx.db
    .query('repos')
    .withIndex('by_forkedFrom_and_created', (q) => q.eq('forkedFrom', repo._id))
    .take(1000))
    await unlinkFork(ctx, f)
  const parent = repo.forkedFrom
    ? await ctx.db.get('repos', repo.forkedFrom)
    : null
  if (parent)
    await ctx.db.patch('repos', parent._id, {
      forks: Math.max(0, parent.forks - 1),
      version: parent.version + 1,
    })
}
