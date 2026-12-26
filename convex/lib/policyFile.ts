import { POLICY_FILE, parsePolicy } from '@cobaltforge/api/policy-file'
import { counters, emit } from './events'
import { loadPolicy, savePolicy } from './changes'
import { policyRules } from '@cobaltforge/api/policy-builtins'
import type { ActorRef } from './events'
import type { ChangeRec } from './changeTypes'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'

export async function readLandedPolicy(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  c: ChangeRec,
  by: ActorRef,
) {
  const head = c.patchSets[c.patchSets.length - 1]
  await readPolicySource(ctx, repo, head, by)
}

export async function readPolicySource(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  head: { sha: string; contents?: Record<string, string | null> },
  by: ActorRef,
) {
  const text = head.contents?.[POLICY_FILE]
  if (typeof text !== 'string') return
  const pol = await loadPolicy(ctx, repo)
  if (pol.file?.text === text) return
  const { content, errors } = parsePolicy(text, policyRules)
  pol.file = { text, sha: head.sha, errors }
  if (content) {
    const had = new Map(pol.customRules.map((r) => [r.id, r]))
    pol.ruleModes = new Map(Object.entries(content.modes))
    pol.customRules = content.custom.map((r) => ({
      ...r,
      createdBy: had.get(r.id)?.createdBy ?? by.handle,
      created: had.get(r.id)?.created ?? Date.now(),
    }))
    pol.exceptions = content.exceptions
    pol.landing = content.landing
  }
  await savePolicy(ctx, repo, pol)
  await policyBumped(
    ctx,
    repo,
    by,
    [errors.length ? 'source.errors' : 'source'],
    { take: 5000 },
  )
}

export async function policyBumped(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  by: ActorRef,
  detail: Array<string>,
  opts: { take: number; policyRev?: boolean },
) {
  for (const x of await ctx.db
    .query('changes')
    .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id))
    .take(opts.take))
    await ctx.db.patch('changes', x._id, { version: x.version + 1 })
  const n = await counters(ctx, repo)
  await ctx.db.patch(
    'repoCounters',
    n._id,
    opts.policyRev
      ? { policyRev: n.policyRev + 1, changeRev: n.changeRev + 1 }
      : { changeRev: n.changeRev + 1 },
  )
  await emit(
    ctx,
    repo,
    'repo.policy_changed',
    by,
    { object: 'repo', id: repo.publicId, number: null },
    detail,
    null,
  )
}
