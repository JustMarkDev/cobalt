import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { z } from 'zod'
import { parse } from 'yaml'
import { Domain, Raw, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { apiError } from '../problem'
import { iso } from '../domain/records'
import { isWorkflowFile, workflowName } from '../actions'
import {
  ARTIFACT_RETENTION_DAYS,
  ARTIFACT_RETENTION_MAX_DAYS,
  ARTIFACT_TYPES,
  DEPLOY_ENVIRONMENTS,
  MAX_ARTIFACTS,
  dispatchInputs,
} from '../deployments'
import { many, repoParams } from './common'
import type { DomainPort } from '../domain/port'
import type { EnvSettings } from '../deployments'
import { pathHidden } from '../access-rules'
import { visibleRef } from '../visible'

const runParams = repoParams.extend({
  run: z.coerce.number().int().min(1).describe('The run number'),
})
const jobParams = runParams.extend({
  job: z.coerce.number().int().min(1).describe('The job, counted from 1'),
})
const environment = z.enum(DEPLOY_ENVIRONMENTS)
export async function workflowFiles(d: DomainPort, full: string, ref?: string) {
  const sha = (
    await d.svc.git.commits(full, 1, ref ? { ref } : undefined).catch(() => [])
  )[0]?.sha
  if (!sha) return null
  const tree = await d.svc.git.files(full, sha).catch(() => null)
  if (!tree) return null
  const files: Record<string, string> = {}
  for (const path of tree.paths.filter(isWorkflowFile)) {
    const b = await d.svc.git.blob(full, path, sha).catch(() => null)
    if (b) files[path] = new TextDecoder().decode(b)
  }
  return { sha, files }
}

const listWorkflows = defineOp({
  id: 'workflows.list',
  summary: 'The workflows of a repository',
  description:
    'Every workflow file in `.github/workflows` at the newest commit of `ref` (the default branch if left out), and which can be started by hand with which inputs.',
  tags: ['pipelines'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/workflows',
  params: repoParams,
  query: z.strictObject({
    ref: z.string().min(1).max(200).optional(),
  }),
  auth: 'optional',
  scopes: ['repo:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.listOf(S.Workflow),
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const full = await d.repoAccess(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          'read',
        )
        const { owner, repo } = ctx.params
        const { hidden } = await d.accessView(owner, repo, ctx.principal)
        const ref = await visibleRef(
          d.svc.git,
          full,
          hidden,
          ctx.query.ref,
          async () =>
            (await d.getRepo(owner, repo, ctx.principal)).default_branch,
        )
        const read = await workflowFiles(d, full, ref)
        const data = Object.entries(read?.files ?? {})
          .filter(([file]) => !pathHidden(hidden, file))
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([file, text]) => {
            let doc: unknown = null
            try {
              doc = parse(text)
            } catch {
              doc = null
            }
            const inputs = dispatchInputs(text)
            return {
              object: 'workflow' as const,
              name: workflowName(
                file,
                doc && typeof doc === 'object'
                  ? (doc as Record<string, unknown>)
                  : {},
              ),
              file,
              dispatch: inputs ? { inputs } : null,
            }
          })
        return many(data)
      })
    }),
})

const presentEnvs = (s: EnvSettings) =>
  DEPLOY_ENVIRONMENTS.map((name) => {
    const p = s[name] ?? { reviewers: [], branches: [] }
    return {
      object: 'environment' as const,
      name,
      reviewers: p.reviewers,
      branches: p.branches,
      values: name !== 'production' || p.reviewers.length > 0,
    }
  })

const listEnvironments = defineOp({
  id: 'environments.list',
  summary: 'Where pipeline jobs deploy',
  description:
    "The three environments values already have (development, preview, production), as a job's `environment:` meets them: who approves a job before a runner takes it, and which branches it may run from.",
  tags: ['pipelines'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/environments',
  params: repoParams,
  auth: 'optional',
  scopes: ['repo:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.listOf(S.EnvironmentProtection),
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) =>
        many(
          presentEnvs(
            await d.environments(
              ctx.params.owner,
              ctx.params.repo,
              ctx.principal,
            ),
          ),
        ),
      )
    }),
})

const updateEnvironment = defineOp({
  id: 'environments.update',
  summary: 'Protect an environment',
  description:
    'Name who approves its jobs and the branches they may run from; both replace what was there, and empty lists remove the protection. Production values reach a job only once production has reviewers. An owner or admin of the repository.',
  tags: ['pipelines'],
  method: 'PUT',
  path: '/repos/{owner}/{repo}/environments/{environment}',
  params: repoParams.extend({ environment }),
  body: z.strictObject({
    reviewers: z.array(z.string()).max(20),
    branches: z.array(z.string().max(200)).max(20).default([]),
  }),
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  response: S.EnvironmentProtection,
  errors: ['not_found', 'forbidden', 'invalid_request', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const s = await d.setEnvironment(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          ctx.params.environment,
          ctx.body,
          ctx.dryRun,
        )
        return presentEnvs(s).find((e) => e.name === ctx.params.environment)!
      })
    }),
})

const decideJob = defineOp({
  id: 'pipelines.approve',
  summary: 'Approve or reject a job for its environment',
  description:
    'A job whose environment has reviewers waits for one of them before a runner takes it. Approved, it is queued; rejected, it fails with your comment and the jobs that need it are skipped.',
  tags: ['pipelines'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/pipelines/{run}/jobs/{job}/approval',
  params: jobParams,
  body: z.strictObject({
    state: z.enum(['approved', 'rejected']),
    comment: z.string().max(2000).optional(),
  }),
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: false,
  dryRun: true,
  response: S.PipelineRun,
  errors: ['not_found', 'forbidden', 'invalid_state', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.decidePipelineJob(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.run,
          ctx.params.job,
          ctx.principal,
          ctx.body.state,
          ctx.body.comment ?? null,
          ctx.dryRun,
        ),
      )
    }),
})

const jobValues = defineOp({
  id: 'pipelines.env',
  summary: "A running job's environment values, for its runner",
  description:
    "The runner holding a job with an `environment:` reads that environment's values here, once: the job must be running on it, approved when the environment has reviewers (production always needs them), and not part of a run for a change. Every read is in the secrets audit log. The runner scrubs the values from what it reports.",
  tags: ['pipelines', 'secrets'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/pipelines/{run}/jobs/{job}/env',
  params: jobParams,
  auth: 'required',
  scopes: ['runners:claim'],
  conditional: false,
  secretResponse: true,
  pool: 'write',
  safety: 'read',
  idempotent: false,
  response: S.EnvValues,
  errors: [
    'not_found',
    'forbidden',
    'invalid_state',
    'secrets_unavailable',
    'moved',
  ],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const out = yield* run(async (d) => {
        const { owner, repo } = ctx.params
        const { environment: env } = await d.pipelineJobEnvironment(
          owner,
          repo,
          ctx.params.run,
          ctx.params.job,
          ctx.principal,
        )
        const box = await d.svc.secrets
        if (!box)
          throw apiError(
            'secrets_unavailable',
            'This server keeps no secret values: it has no secrets key.',
          )
        const access = await d.secretsAccess(owner, repo, ctx.principal)
        const x = await d.svc.extras.open(access.full)
        const values: Record<string, string> = {}
        const secrets: Array<string> = []
        for (const v of x.sealedFor(env)) {
          const value = await box.open(
            { repoId: access.repoId, environment: env, name: v.name },
            v.sealed,
          )
          if (value === null) continue
          values[v.name] = value
          if (v.secret) secrets.push(v.name)
        }
        x.note(
          `runner of ${owner} for run ${ctx.params.run} job ${ctx.params.job}`,
          `read ${Object.keys(values).length} variable${Object.keys(values).length === 1 ? '' : 's'} (${env})`,
          { target: env, kind: 'read' },
        )
        await d.svc.extras.flush?.()
        return {
          object: 'env_values' as const,
          environment: env,
          values,
          secrets,
          confirmation: null,
        }
      })
      return reply(out, { headers: { 'cache-control': 'no-store' } })
    }),
})

const blobKey = (repoId: string, run: number, name: string) =>
  `art_${createHash('sha256').update(`${repoId}\0${run}\0${name}`).digest('hex').slice(0, 40)}`

const putArtifact = defineOp({
  id: 'pipelines.artifacts.put',
  summary: 'Keep a file from a job, as its runner',
  description: `The runner holding the job sends the bytes as the body (at most 50 MB) with a Content-Type of ${ARTIFACT_TYPES.join(', ')}. Kept ${ARTIFACT_RETENTION_DAYS} days unless \`retention_days\` says otherwise (at most ${ARTIFACT_RETENTION_MAX_DAYS}); a run keeps at most ${MAX_ARTIFACTS}. The same name again replaces it.`,
  tags: ['pipelines'],
  method: 'PUT',
  path: '/repos/{owner}/{repo}/pipelines/{run}/jobs/{job}/artifacts/{name}',
  params: jobParams.extend({
    name: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[\w.\- ]+$/)
      .describe('Letters, digits, spaces, dots, dashes and underscores'),
  }),
  query: z.strictObject({
    filename: z.string().min(1).max(200).optional(),
    retention_days: z.coerce
      .number()
      .int()
      .min(1)
      .max(ARTIFACT_RETENTION_MAX_DAYS)
      .optional(),
  }),
  rawBody: { maxBytes: 50 << 20 },
  auth: 'required',
  scopes: ['runners:report'],
  pool: 'write',
  cost: 2,
  safety: 'write',
  idempotent: true,
  response: S.Artifact,
  errors: [
    'not_found',
    'forbidden',
    'limit_reached',
    'unsupported_media_type',
    'moved',
  ],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const { owner, repo, name } = ctx.params
        const type = (ctx.header('content-type') ?? '')
          .split(';')[0]
          .trim()
          .toLowerCase()
        if (!(ARTIFACT_TYPES as ReadonlyArray<string>).includes(type))
          throw apiError(
            'unsupported_media_type',
            `Send one of ${ARTIFACT_TYPES.join(', ')}.`,
          )
        const bytes = ctx.bytes ?? new Uint8Array()
        const access = await d.secretsAccess(owner, repo, ctx.principal)
        const existing = await d.getPipelineRun(
          owner,
          repo,
          ctx.params.run,
          ctx.principal,
        )
        if (
          existing.artifacts.length >= MAX_ARTIFACTS &&
          !existing.artifacts.some((a) => a.name === name)
        )
          throw apiError(
            'limit_reached',
            `A run keeps at most ${MAX_ARTIFACTS} artifacts.`,
          )
        const now = ctx.now()
        const days = ctx.query.retention_days ?? ARTIFACT_RETENTION_DAYS
        const rec = {
          name,
          upload: blobKey(access.repoId, ctx.params.run, name),
          job: ctx.params.job,
          filename: (ctx.query.filename ?? name).replace(/[^\w.\- ]+/g, '_'),
          contentType: type,
          size: bytes.byteLength,
          created: now,
          expires: now + days * 86_400_000,
        }
        const blobs = d.svc.uploads.blobs
        if (
          blobs.capacity !== undefined &&
          blobs.bytes + bytes.byteLength > blobs.capacity
        )
          throw apiError('limit_reached', 'Storage is full. Try again later.')
        await blobs.put(rec.upload, bytes)
        await d.addPipelineArtifact(
          owner,
          repo,
          ctx.params.run,
          ctx.principal,
          rec,
        )
        return {
          object: 'artifact' as const,
          name: rec.name,
          job: rec.job,
          filename: rec.filename,
          content_type: rec.contentType,
          size: rec.size,
          created_at: iso(rec.created),
          expires_at: iso(rec.expires),
          expired: false,
          download_url: `${d.urls.api}/repos/${owner}/${repo}/pipelines/${ctx.params.run}/artifacts/${encodeURIComponent(name)}`,
        }
      })
    }),
})

const getArtifact = defineOp({
  id: 'pipelines.artifacts.get',
  summary: 'Download an artifact',
  description:
    'The file a job kept, to anyone who can read the repository, until it expires; then it is deleted and this answers `not_found`.',
  tags: ['pipelines'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/pipelines/{run}/artifacts/{name}',
  params: runParams.extend({ name: z.string().min(1).max(100) }),
  auth: 'optional',
  scopes: ['repo:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: z.string(),
  responseContentType: '*/*',
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const { owner, repo } = ctx.params
        const a = await d.pipelineArtifact(
          owner,
          repo,
          ctx.params.run,
          ctx.params.name,
          ctx.principal,
        )
        const blobs = d.svc.uploads.blobs
        if (a.expires <= ctx.now()) {
          await blobs.delete?.(a.upload)
          throw apiError(
            'not_found',
            `${a.name} expired ${iso(a.expires)} and was deleted.`,
          )
        }
        const bytes = await blobs.get(a.upload)
        if (!bytes)
          throw apiError('not_found', `${a.name} is not kept here any more.`)
        return new Raw(
          new Response(bytes as BodyInit, {
            headers: {
              'content-type': a.contentType,
              'content-disposition': `attachment; filename="${a.filename}"`,
              'x-content-type-options': 'nosniff',
              'cache-control': 'private, no-store',
            },
          }),
        )
      })
    }),
})

export const deployOps = [
  listWorkflows,
  listEnvironments,
  updateEnvironment,
  decideJob,
  jobValues,
  putArtifact,
  getArtifact,
]
