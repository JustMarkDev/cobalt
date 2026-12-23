import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { repoScan, worst } from '../dependency-scan'
import { repoParams } from './common'

const tags = ['security']
const SEVERITY = ['unknown', 'low', 'medium', 'high', 'critical'] as const

export const listDependencies = defineOp({
  id: 'dependencies.list',
  summary: "A repository's dependencies with known advisories",
  description:
    'Read from the lockfiles at the tip of the default branch (package-lock.json, bun.lock, pnpm-lock.yaml, yarn.lock, Cargo.lock, go.mod, poetry.lock, pinned requirements.txt, Gemfile.lock) and asked of OSV (osv.dev), which is sent only the names and versions of packages from the public registries: one from another registry, git or a path is never sent, and is counted in `not_looked_up`. A repository can turn lookups off (`dependency_lookups` on the repository); `lookups` says so. Each vulnerable version with its advisories, worst first, and the version that fixes each when OSV knows it. Read again when the branch moves. `osv: unavailable` when OSV is off here or did not answer: nothing is known then, which is not the same as nothing found.',
  tags,
  method: 'GET',
  path: '/repos/{owner}/{repo}/dependencies',
  params: repoParams,
  auth: 'optional',
  scopes: ['repo:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.DependencyReport,
  errors: ['not_found'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const { owner, repo } = ctx.params
        const full = await d.repoAccess(owner, repo, ctx.principal, 'read')
        const scan = await repoScan(d, full)
        return {
          object: 'dependency_report' as const,
          repo: full,
          branch: scan?.branch ?? null,
          sha: scan?.sha ?? null,
          scanned_at: scan ? new Date(scan.scanned).toISOString() : null,
          lockfiles: scan?.lockfiles ?? [],
          dependencies: scan?.dependencies ?? 0,
          osv: scan?.osv ?? ('ok' as const),
          lookups: scan?.lookups ?? true,
          not_looked_up: scan?.notLookedUp ?? 0,
          vulnerable: (scan?.vulnerable ?? []).map((v) => ({
            ecosystem: v.dep.ecosystem,
            name: v.dep.name,
            version: v.dep.version,
            file: v.dep.file,
            transitive: v.dep.transitive,
            severity: SEVERITY[worst(v)],
            advisories: v.advisories,
          })),
        }
      })
    }),
})

export const updateDependency = defineOp({
  id: 'dependencies.update',
  summary: 'Have your agent update a dependency',
  description:
    "Queues the update for your own agent, a runner labelled `t3`, like a hand-off: it updates the dependency with the package manager, so the lockfile and the manifest agree, runs the tests and opens a draft change. Nothing lands by itself: the change goes through the repository's policy like any other. `agent` says whether such a runner exists; without one the job waits for it.",
  tags,
  method: 'POST',
  path: '/repos/{owner}/{repo}/dependencies/update',
  params: repoParams,
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  body: z.strictObject({
    ecosystem: z.enum(['npm', 'crates.io', 'PyPI', 'Go', 'RubyGems']),
    name: z.string().min(1).max(214).regex(/^\S+$/),
  }),
  response: S.DependencyUpdate,
  status: 202,
  errors: ['not_found', 'forbidden'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const subject = `dep:${ctx.body.ecosystem}:${ctx.body.name}`
      const r = yield* run((d) =>
        d.startHandoff(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal!,
          subject,
        ),
      )
      return reply(
        {
          object: 'dependency_update' as const,
          ecosystem: ctx.body.ecosystem,
          name: ctx.body.name,
          run: r.run,
          agent: r.agent,
        },
        { status: 202 },
      )
    }),
})

export const dependencyOps = [listDependencies, updateDependency]
