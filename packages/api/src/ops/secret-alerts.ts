import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { apiError } from '../problem'
import { RESOLUTIONS } from '../secret-alerts'
import { scanText } from '../secret-scan'
import { repoParams } from './common'

const tags = ['security']
const alertParams = repoParams.extend({
  id: z.string().describe('The `sal_` id of the alert'),
})

export const listSecretAlerts = defineOp({
  id: 'secret_alerts.list',
  summary: 'Secrets found in a repository',
  description:
    'Newest first, at most 500. `open`: in the code, waiting to be dealt with. `blocked`: push protection stopped a push that had it, so it never got in. `resolved`: removed, revoked or not a real secret. Each names the file, line and kind of credential; the value is never kept or shown. Someone who can write to the repository.',
  tags,
  method: 'GET',
  path: '/repos/{owner}/{repo}/secret-alerts',
  params: repoParams,
  query: z.strictObject({
    state: z.enum(['open', 'resolved', 'blocked']).optional(),
  }),
  auth: 'required',
  scopes: ['repo:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.listOf(S.SecretAlert),
  errors: ['not_found', 'forbidden'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run((d) =>
        d.listSecretAlerts(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          ctx.query.state ?? null,
        ),
      )
      return {
        object: 'list' as const,
        data,
        has_more: false,
        next_cursor: null,
      }
    }),
})

export const resolveSecretAlert = defineOp({
  id: 'secret_alerts.resolve',
  summary: 'Resolve a secret alert',
  description:
    '`removed`: it is no longer in the file at the tip of the default branch, which is checked. `revoked`: it still is, but no longer works. `false_positive` and `used_in_tests` also let the same secret through push protection from then on. Rewrite history too if the repository is public: a removed secret is still in old commits. Written to the audit log.',
  tags,
  method: 'POST',
  path: '/repos/{owner}/{repo}/secret-alerts/{id}/resolve',
  params: alertParams,
  body: z.strictObject({
    resolution: z.enum(RESOLUTIONS),
    note: z.string().max(1000).optional(),
  }),
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: false,
  dryRun: true,
  response: S.SecretAlert,
  errors: ['not_found', 'forbidden', 'invalid_state'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const { owner, repo, id } = ctx.params
        if (ctx.body.resolution === 'removed') {
          const a = await d.getSecretAlert(owner, repo, id, ctx.principal)
          const full = await d.repoAccess(owner, repo, ctx.principal, 'write')
          const st = await d.codeIndexState(full)
          const bytes = await d.svc.git
            .blob(full, a.path, st.branch)
            .catch(() => null)
          const still =
            bytes !== null &&
            scanText(a.path, new TextDecoder().decode(bytes)).some(
              (h) => h.fingerprint === a.fingerprint,
            )
          if (still)
            throw apiError(
              'invalid_state',
              `It is still in ${a.path} on ${st.branch}. Remove it there first, or resolve it as revoked.`,
            )
        }
        return d.resolveSecretAlert(
          owner,
          repo,
          id,
          ctx.principal!,
          {
            resolution: ctx.body.resolution,
            note: ctx.body.note ?? null,
          },
          ctx.dryRun,
        )
      })
    }),
})

export const createSecretBypass = defineOp({
  id: 'secret_bypasses.create',
  summary: 'Let one secret through push protection',
  description:
    'For one secret, by its fingerprint (from the refused push or the alert), for an hour: a push or a commit that adds it goes through, and an open alert records who let it through and why. Someone who can write to the repository. Written to the audit log.',
  tags,
  method: 'POST',
  path: '/repos/{owner}/{repo}/secret-bypasses',
  params: repoParams,
  body: z.strictObject({
    fingerprint: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .describe('The sha256 fingerprint the refusal or the alert names'),
    reason: z.string().trim().min(10).max(500).describe('Why it may go in'),
  }),
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: false,
  dryRun: true,
  status: 201,
  response: S.SecretBypass,
  errors: ['not_found', 'forbidden', 'invalid_request'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const b = yield* run((d) =>
        d.createSecretBypass(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal!,
          ctx.body,
          ctx.dryRun,
        ),
      )
      return reply(b, { status: ctx.dryRun ? 200 : 201 })
    }),
})

export const secretOps = [
  listSecretAlerts,
  resolveSecretAlert,
  createSecretBypass,
]
