import { earned, factsOfChange } from '@cobaltforge/api/achievements'
import type { ChangeLike, Fact } from '@cobaltforge/api/achievements'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

export async function factsOf(ctx: QueryCtx, handle: string) {
  const rows = await ctx.db
    .query('achievementFacts')
    .withIndex('by_handle_and_kind_and_key', (q) => q.eq('handle', handle))
    .take(5000)
  return rows.map((r): Fact => {
    if (r.kind === 'land')
      return {
        kind: 'land',
        handle,
        key: r.key,
        at: r.at,
        agent: r.agent ?? false,
        fromFork: r.fromFork ?? false,
        stack: r.stack ?? null,
        verified: r.verified ?? false,
      }
    if (r.kind === 'owned_land')
      return { kind: r.kind, handle, key: r.key, at: r.at, repo: r.repo ?? '' }
    return { kind: r.kind, handle, key: r.key, at: r.at }
  })
}

async function record(ctx: MutationCtx, facts: Array<Fact>) {
  const moved = new Set<string>()
  for (const f of facts) {
    const had = await ctx.db
      .query('achievementFacts')
      .withIndex('by_handle_and_kind_and_key', (q) =>
        q.eq('handle', f.handle).eq('kind', f.kind).eq('key', f.key),
      )
      .unique()
    if (had) {
      if (f.kind === 'land' && f.verified && !had.verified) {
        await ctx.db.patch('achievementFacts', had._id, { verified: true })
        moved.add(f.handle)
      }
      continue
    }
    const { handle, kind, key, at } = f
    await ctx.db.insert('achievementFacts', {
      handle,
      kind,
      key,
      at,
      ...(f.kind === 'land'
        ? {
            agent: f.agent,
            fromFork: f.fromFork,
            stack: f.stack,
            verified: f.verified,
          }
        : {}),
      ...(f.kind === 'owned_land' ? { repo: f.repo } : {}),
    })
    moved.add(handle)
  }
  return moved
}

export async function award(ctx: MutationCtx, handle: string) {
  const got = earned(await factsOf(ctx, handle))
  for (const [badge, at] of got) {
    const row = await ctx.db
      .query('achievements')
      .withIndex('by_handle_and_badge', (q) =>
        q.eq('handle', handle).eq('badge', badge),
      )
      .unique()
    if (!row) await ctx.db.insert('achievements', { handle, badge, at })
    else if (row.at !== at) await ctx.db.patch('achievements', row._id, { at })
  }
}

async function personOwner(ctx: QueryCtx, repo: Doc<'repos'>) {
  const a = await ctx.db.get('accounts', repo.ownerId)
  return a?.kind === 'person' ? a.handle : null
}

export async function noteChange(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  c: ChangeLike,
) {
  if (c.state !== 'landed' && c.reviews.length === 0) return
  const facts = factsOfChange(c, {
    key: repo.key,
    owner: await personOwner(ctx, repo),
  })
  if (!facts.length) return
  for (const handle of await record(ctx, facts)) await award(ctx, handle)
}

export async function noteFacts(ctx: MutationCtx, facts: Array<Fact>) {
  for (const handle of await record(ctx, facts)) await award(ctx, handle)
}
