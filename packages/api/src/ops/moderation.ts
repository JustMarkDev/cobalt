import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { LIMIT_DURATIONS, LIMIT_LEVELS, REPORT_REASONS } from '../moderation'
import { SUBJECT } from '../reactions'
import { repoParams } from './common'

const many = <T>(data: Array<T>) => ({
  object: 'list' as const,
  data,
  has_more: false as const,
  next_cursor: null,
})
const list = <T extends z.ZodType>(item: T) =>
  z.strictObject({
    object: z.literal('list'),
    data: z.array(item),
    has_more: z.literal(false),
    next_cursor: z.null(),
  })

const admin = {
  auth: 'required' as const,
  scopes: ['repo:write' as const],
  pool: 'write' as const,
  idempotent: true,
  dryRun: true,
  params: repoParams,
  tags: ['repositories'],
  errors: ['not_found', 'forbidden', 'moved'] as Array<
    'not_found' | 'forbidden' | 'moved'
  >,
}

export const limitInteractions = defineOp({
  ...admin,
  id: 'repos.interaction_limit.set',
  summary: 'Limit who can interact, for a while',
  description: `Until it expires, people without write access are held to the level: \`existing_users\` turns away accounts newer than a day, \`contributors\` everyone who has not landed a change here, \`collaborators\` everyone without write access. Applies to opening issues and changes, comments, reviews and reactions. Owners and admins only. Written to the audit log.`,
  method: 'PUT',
  path: '/repos/{owner}/{repo}/interaction-limit',
  safety: 'write',
  body: z.strictObject({
    level: z.enum(LIMIT_LEVELS),
    duration: z
      .enum(
        Object.keys(LIMIT_DURATIONS) as [
          keyof typeof LIMIT_DURATIONS,
          ...Array<keyof typeof LIMIT_DURATIONS>,
        ],
      )
      .describe('How long, from now'),
  }),
  response: S.Repo,
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.setInteractionLimit(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal!,
          ctx.body,
          ctx.dryRun,
        ),
      )
    }),
})

export const unlimitInteractions = defineOp({
  ...admin,
  id: 'repos.interaction_limit.remove',
  summary: 'Lift an interaction limit',
  method: 'DELETE',
  path: '/repos/{owner}/{repo}/interaction-limit',
  safety: 'write',
  response: S.Repo,
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.setInteractionLimit(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal!,
          null,
          ctx.dryRun,
        ),
      )
    }),
})

const accountParams = z.object({
  account: z.string().describe('You, or an organization you own or administer'),
})

export const listBlocks = defineOp({
  id: 'blocks.list',
  summary: 'People an account has blocked',
  tags: ['accounts'],
  method: 'GET',
  path: '/accounts/{account}/blocks',
  auth: 'required',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  params: accountParams,
  response: list(S.Block),
  errors: ['not_found', 'forbidden'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return many(
        yield* run((d) => d.listBlocks(ctx.params.account, ctx.principal!)),
      )
    }),
})

const blockParams = accountParams.extend({
  handle: z.string().describe('The person'),
})

export const block = defineOp({
  id: 'blocks.add',
  summary: 'Block someone',
  description:
    "They can no longer open issues or changes, comment, review or react in the account's repositories. Members of the account cannot be blocked from it. Written to the audit log.",
  tags: ['accounts'],
  method: 'PUT',
  path: '/accounts/{account}/blocks/{handle}',
  auth: 'required',
  scopes: ['account:write' as const],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  params: blockParams,
  response: z.null(),
  status: 204,
  errors: ['not_found', 'forbidden', 'invalid_request'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        d.setBlock(
          ctx.params.account,
          ctx.params.handle,
          ctx.principal!,
          true,
          ctx.dryRun,
        ),
      )
      return reply(null, { status: 204 })
    }),
})

export const unblock = defineOp({
  id: 'blocks.remove',
  summary: 'Unblock someone',
  tags: ['accounts'],
  method: 'DELETE',
  path: '/accounts/{account}/blocks/{handle}',
  auth: 'required',
  scopes: ['account:write' as const],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  params: blockParams,
  response: z.null(),
  status: 204,
  errors: ['not_found', 'forbidden'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        d.setBlock(
          ctx.params.account,
          ctx.params.handle,
          ctx.principal!,
          false,
          ctx.dryRun,
        ),
      )
      return reply(null, { status: 204 })
    }),
})

export const createReport = defineOp({
  id: 'reports.create',
  summary: 'Report an issue, a change or a comment',
  description:
    "Goes to the repository's owners and admins, who are notified. Anyone who can read the repository can report.",
  tags: ['issues'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/reports',
  params: repoParams,
  auth: 'required',
  scopes: ['account:write' as const],
  pool: 'write',
  safety: 'write',
  idempotent: false,
  dryRun: true,
  status: 201,
  body: z.strictObject({
    subject: z
      .string()
      .regex(
        SUBJECT,
        'issue:N, change:N, or issue:N/comment:ID or change:N/comment:ID',
      )
      .describe('`issue:N`, `change:N`, or a comment on one'),
    reason: z.enum(REPORT_REASONS),
    note: z
      .string()
      .max(2000)
      .default('')
      .describe('What is wrong, for the maintainers'),
  }),
  response: S.Report,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const r = yield* run((d) =>
        d.createReport(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal!,
          ctx.body,
          ctx.dryRun,
        ),
      )
      return reply(r, { status: 201 })
    }),
})

export const listReports = defineOp({
  id: 'reports.list',
  summary: 'Reports filed in a repository',
  description: 'Newest first, at most 500. Owners and admins only.',
  tags: ['issues'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/reports',
  params: repoParams,
  auth: 'required',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  query: z.strictObject({
    state: z.enum(['open', 'resolved', 'dismissed', 'all']).default('open'),
  }),
  response: list(S.Report),
  errors: ['not_found', 'forbidden', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return many(
        yield* run((d) =>
          d.listReports(
            ctx.params.owner,
            ctx.params.repo,
            ctx.principal!,
            ctx.query.state,
          ),
        ),
      )
    }),
})

export const resolveReport = defineOp({
  id: 'reports.resolve',
  summary: 'Close a report',
  description:
    '`resolved` when you acted on it, `dismissed` when there was nothing to do. Owners and admins only. Written to the audit log.',
  tags: ['issues'],
  method: 'PATCH',
  path: '/repos/{owner}/{repo}/reports/{id}',
  params: repoParams.extend({ id: z.string().describe('The `rpt_` id') }),
  auth: 'required',
  scopes: ['account:write' as const],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  body: z.strictObject({ state: z.enum(['resolved', 'dismissed']) }),
  response: S.Report,
  errors: ['not_found', 'forbidden', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.resolveReport(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.id,
          ctx.principal!,
          ctx.body.state,
          ctx.dryRun,
        ),
      )
    }),
})

export const moderationOps = [
  limitInteractions,
  unlimitInteractions,
  listBlocks,
  block,
  unblock,
  createReport,
  listReports,
  resolveReport,
]
