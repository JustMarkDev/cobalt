import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { apiError } from '../problem'
import {
  VIEW_KEYS,
  VIEW_SCOPES,
  presentView,
  viewProblem,
} from '../saved-views'

const tags = ['accounts']
const query = z
  .record(z.string(), z.string().max(200))
  .refine((q) => Object.keys(q).length <= 10, 'At most ten filters')

const viewParams = z.strictObject({
  id: z.string().describe('The `svw_` id of the view'),
})

export const listViews = defineOp({
  id: 'views.list',
  summary: 'Your saved views',
  description:
    "Filters you named and kept: for one repository's issues, or for the Work queue. Oldest first. Only you see yours.",
  tags,
  method: 'GET',
  path: '/user/views',
  query: z.strictObject({
    scope: z.enum(VIEW_SCOPES).optional().describe('Only issues or Work views'),
    repo: z
      .string()
      .regex(/^[^/\s]+\/[^/\s]+$/)
      .optional()
      .describe('Only the views of this repository, `owner/name`'),
  }),
  auth: 'required',
  scopes: [],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.listOf(S.SavedView),
  errors: [],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const views = await d.listViews(
          ctx.principal,
          ctx.query.scope,
          ctx.query.repo,
        )
        return {
          object: 'list' as const,
          data: views.map(presentView),
          has_more: false,
          next_cursor: null,
        }
      })
    }),
})

export const createView = defineOp({
  id: 'views.create',
  summary: 'Save a view',
  description: `Name a set of filters to open again. An issues view belongs to one repository you can read and filters by ${VIEW_KEYS.issues.join(', ')}; a Work view filters by ${VIEW_KEYS.work.join(', ')}. Values are kept as given and applied when the view is opened. At most 50 per account.`,
  tags,
  method: 'POST',
  path: '/user/views',
  body: z.strictObject({
    scope: z.enum(VIEW_SCOPES),
    repo: z
      .string()
      .regex(/^[^/\s]+\/[^/\s]+$/)
      .optional()
      .describe('For an issues view: `owner/name`'),
    name: z.string().trim().min(1).max(80),
    query,
  }),
  auth: 'required',
  scopes: ['account:write' as const],
  pool: 'write',
  safety: 'write',
  idempotent: false,
  dryRun: true,
  status: 201,
  response: S.SavedView,
  errors: ['invalid_request', 'not_found', 'limit_reached'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const v = yield* run(async (d) => {
        const b = ctx.body
        const problem = viewProblem(b.scope, b.repo, b.query)
        if (problem)
          throw apiError('invalid_request', problem.message, {
            errors: [{ ...problem, code: 'invalid_view' }],
          })
        let repo: string | null = null
        if (b.repo) {
          const [o = '', n = ''] = b.repo.split('/')
          repo = await d.repoAccess(o, n, ctx.principal, 'read')
        }
        return presentView(
          await d.createView(
            ctx.principal,
            { scope: b.scope, repo, name: b.name, query: b.query },
            ctx.dryRun,
          ),
        )
      })
      return reply(v, { status: 201 })
    }),
})

export const updateView = defineOp({
  id: 'views.update',
  summary: 'Rename a view or change its filters',
  description:
    'Send `name`, `query` or both; `query` replaces the filters whole.',
  tags,
  method: 'PATCH',
  path: '/user/views/{id}',
  params: viewParams,
  body: z.strictObject({
    name: z.string().trim().min(1).max(80).optional(),
    query: query.optional(),
  }),
  auth: 'required',
  scopes: ['account:write' as const],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  response: S.SavedView,
  errors: ['invalid_request', 'not_found'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        if (ctx.body.query) {
          const had = (
            await d.listViews(ctx.principal, undefined, undefined)
          ).find((v) => v.id === ctx.params.id)
          if (!had)
            throw apiError('not_found', `No saved view ${ctx.params.id}.`)
          const problem = viewProblem(had.scope, had.repo, ctx.body.query)
          if (problem)
            throw apiError('invalid_request', problem.message, {
              errors: [{ ...problem, code: 'invalid_view' }],
            })
        }
        return presentView(
          await d.updateView(
            ctx.principal,
            ctx.params.id,
            ctx.body,
            ctx.dryRun,
          ),
        )
      })
    }),
})

export const deleteView = defineOp({
  id: 'views.delete',
  summary: 'Delete a saved view',
  description: 'Only the view goes; what it showed stays as it is.',
  tags,
  method: 'DELETE',
  path: '/user/views/{id}',
  params: viewParams,
  auth: 'required',
  scopes: ['account:write' as const],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  response: z.null(),
  status: 204,
  errors: ['not_found'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) => d.deleteView(ctx.principal, ctx.params.id, ctx.dryRun))
      return reply(null, { status: 204 })
    }),
})

export const viewOps = [listViews, createView, updateView, deleteView]
