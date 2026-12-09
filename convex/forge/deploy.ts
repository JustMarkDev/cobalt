// Environments a pipeline job deploys to, the approvals they ask for, and
// the artifacts jobs keep. The rules are in @cobaltforge/api/deployments.
import { v } from 'convex/values'
import {
  decideApproval,
  gateJobs,
  jobEnvironmentRefusal,
  protectionProblem,
  readEnvSettings,
} from '@cobaltforge/api/deployments'
import type { ArtifactRec, EnvSettings } from '@cobaltforge/api/deployments'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { actorOf, signedIn } from '../lib/actor'
import { resolve } from '../lib/access'
import { fail, finish, out } from '../lib/errors'
import { load, present, runOf, runnersOf, save } from './pipelines'

const environment = v.union(
  v.literal('development'),
  v.literal('preview'),
  v.literal('production'),
)

export const environments = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const repo = await resolve(ctx, a.owner, a.name, await actorOf(ctx))
    return out(readEnvSettings(repo.deployEnvs))
  },
})

export const setEnvironment = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    environment,
    reviewers: v.array(v.string()),
    branches: v.array(v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'manage')
    const reviewers = [...new Set(a.reviewers)]
    const problem = protectionProblem({ reviewers, branches: a.branches })
    if (problem) fail('invalid_request', problem)
    for (const h of reviewers) {
      const acc =
        (await ctx.db
          .query('accounts')
          .withIndex('by_handle', (q) => q.eq('handle', h))
          .unique()) ??
        (await ctx.db
          .query('accounts')
          .withIndex('by_handle', (q) => q.eq('handle', h.toLowerCase()))
          .unique())
      if (!acc) fail('invalid_request', `There is no account ${h}.`)
    }
    const settings: EnvSettings = readEnvSettings(repo.deployEnvs)
    if (reviewers.length || a.branches.length)
      settings[a.environment] = { reviewers, branches: a.branches }
    else delete settings[a.environment]
    if (!a.dry)
      await ctx.db.patch('repos', repo._id, {
        deployEnvs: JSON.stringify(settings),
      })
    return finish(a.dry, settings)
  },
})

export const decide = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    n: v.number(),
    job: v.number(),
    state: v.union(v.literal('approved'), v.literal('rejected')),
    comment: v.optional(v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const doc = await runOf(ctx, repo, a.n)
    const r = await load(ctx, doc)
    gateJobs(r, readEnvSettings(repo.deployEnvs))
    const refused = decideApproval(
      r,
      a.job,
      readEnvSettings(repo.deployEnvs),
      p.handle,
      a.state,
      a.comment ?? null,
      Date.now(),
    )
    if (refused) fail(refused.code, refused.detail)
    r.version++
    if (!a.dry) await save(ctx, repo, doc, r)
    return finish(
      a.dry,
      present(repo, r, true, undefined, await runnersOf(ctx, repo.owner)),
    )
  },
})

/** For the runner holding the job: which environment's values it may read. */
export const jobEnvironment = query({
  args: { owner: v.string(), name: v.string(), n: v.number(), job: v.number() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const r = await load(ctx, await runOf(ctx, repo, a.n))
    const x = jobEnvironmentRefusal(
      r,
      a.job,
      p.runnerId,
      readEnvSettings(repo.deployEnvs),
    )
    if ('code' in x) fail(x.code, x.detail)
    return out({ environment: x.environment, run: r.number, job: a.job })
  },
})

export const addArtifact = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    n: v.number(),
    artifact: v.string(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const doc = await runOf(ctx, repo, a.n)
    const r = await load(ctx, doc)
    const rec = JSON.parse(a.artifact) as ArtifactRec
    const j = r.jobs.at(rec.job - 1)
    if (
      !j ||
      !p.runnerId ||
      j.runnerId !== p.runnerId ||
      j.status !== 'running'
    )
      fail(
        'forbidden',
        `Job ${rec.job} of run ${r.number} is not running on this runner.`,
      )
    const list = (r.artifacts ??= [])
    const at = list.findIndex((x) => x.name === rec.name)
    if (at >= 0) list.splice(at, 1, rec)
    else list.push(rec)
    r.version++
    await save(ctx, repo, doc, r)
    return out(null)
  },
})

export const artifact = query({
  args: {
    owner: v.string(),
    name: v.string(),
    n: v.number(),
    artifact: v.string(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const repo = await resolve(ctx, a.owner, a.name, await actorOf(ctx))
    const r = await load(ctx, await runOf(ctx, repo, a.n))
    const x = (r.artifacts ?? []).find((y) => y.name === a.artifact)
    if (!x) fail('not_found', `Run ${r.number} kept no artifact ${a.artifact}.`)
    return out(x)
  },
})
