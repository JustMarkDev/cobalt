import { v } from 'convex/values'
import { DEFAULT_LANDING } from '@cobaltforge/api/policy-file'
import { specBranch } from '@cobaltforge/api/speculation-names'
import type { SpecEntry, SpecInputs } from '@cobaltforge/api/speculation'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { system } from '../lib/actor'
import { repoByKey } from '../lib/access'
import { out } from '../lib/errors'
import { counters, emit } from '../lib/events'
import { dispatchTriggers } from './triggers'
import { hydrate } from '../lib/changes'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

const specRow = (ctx: QueryCtx, repoId: Id<'repos'>, base: string) =>
  ctx.db
    .query('queueSpecs')
    .withIndex('by_repoId_and_base', (q) =>
      q.eq('repoId', repoId).eq('base', base),
    )
    .unique()

async function landingOf(ctx: QueryCtx, repo: Doc<'repos'>) {
  const row = await ctx.db
    .query('repoPolicy')
    .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
    .unique()
  return row?.landing
    ? ({
        ...DEFAULT_LANDING,
        ...JSON.parse(row.landing),
      } as typeof DEFAULT_LANDING)
    : DEFAULT_LANDING
}

export const inputs = query({
  args: { owner: v.string(), name: v.string(), base: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await repoByKey(ctx, `${a.owner}/${a.name}`)
    if (!repo) return out(null)
    const docs = (
      await ctx.db
        .query('changes')
        .withIndex('by_repoId_and_queueBase_and_queueAt', (q) =>
          q.eq('repoId', repo._id).eq('queueBase', a.base),
        )
        .take(20)
    ).filter((d) => d.state === 'open')
    const queue: SpecInputs['queue'] = []
    for (const doc of docs) {
      const c = (await hydrate(ctx, doc)).rec
      const head = c.patchSets[c.patchSets.length - 1]
      queue.push({
        number: c.number,
        branch: c.branch,
        sha: head.sha,
        tree: head.tree,
        checks: c.checks.map((k) => ({
          ...(k.key ? { key: k.key } : {}),
          name: k.name,
          tree: k.tree,
          state: k.state,
          updated: k.updated,
        })),
      })
    }
    const landing = await landingOf(ctx, repo)
    const result: SpecInputs = {
      enabled: !!repo.queueSpeculation,
      queue,
      waitChecks:
        landing.verify === 'after'
          ? []
          : landing.steps.flatMap((s) =>
              'wait_checks' in s ? s.wait_checks : [],
            ),
    }
    return out(result)
  },
})

export const get = query({
  args: { owner: v.string(), name: v.string(), base: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await repoByKey(ctx, `${a.owner}/${a.name}`)
    const row = repo ? await specRow(ctx, repo._id, a.base) : null
    return out({
      version: row?.version ?? 0,
      entries: row ? (JSON.parse(row.entries) as Array<SpecEntry>) : [],
    })
  },
})

export const save = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    base: v.string(),
    entries: v.string(),
    version: v.number(),
    fresh: v.string(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await repoByKey(ctx, `${a.owner}/${a.name}`)
    if (!repo) return out(false)
    const row = await specRow(ctx, repo._id, a.base)
    if ((row?.version ?? 0) !== a.version) return out(false)
    if (row)
      await ctx.db.patch('queueSpecs', row._id, {
        version: a.version + 1,
        entries: a.entries,
      })
    else
      await ctx.db.insert('queueSpecs', {
        repoId: repo._id,
        base: a.base,
        version: a.version + 1,
        entries: a.entries,
      })
    for (const e of JSON.parse(a.fresh) as Array<SpecEntry>) {
      if (e.state !== 'built') continue
      const c = await ctx.db
        .query('changes')
        .withIndex('by_repoId_and_number', (q) =>
          q.eq('repoId', repo._id).eq('number', e.number),
        )
        .unique()
      if (!c) continue
      const data = {
        base: a.base,
        branch: specBranch(e.number),
        sha: e.commit,
        ahead: e.ahead,
      }
      await emit(
        ctx,
        repo,
        'change.speculated',
        { id: 'acc_cobaltqueue000000', handle: 'cobalt' },
        { object: 'change', id: c.publicId, number: c.number },
        ['queue'],
        data,
      )
      await dispatchTriggers(ctx, repo, (await hydrate(ctx, c)).rec, {
        type: 'change.speculated',
        actor: 'cobalt',
        model: null,
        sequence: (await counters(ctx, repo)).rev,
        data,
      })
    }
    return out(true)
  },
})
