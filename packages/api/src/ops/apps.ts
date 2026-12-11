import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { apiError } from '../problem'
import { appProblem, presentApp } from '../oauth-apps'
import type { DomainPort } from '../domain/port'

const tags = ['accounts']
const idParams = z.strictObject({
  id: z.string().describe('The `cla_` client id of the application'),
})
const fields = {
  name: z.string().trim().min(1).max(100),
  redirect_uris: z
    .array(z.string().max(2000))
    .min(1)
    .max(5)
    .describe(
      'Where people are sent back after approving: https, or http on a loopback address',
    ),
  homepage: z.string().max(500).nullable().optional(),
  description: z.string().max(300).optional(),
}

const authorizeUrl = (d: DomainPort) => `${d.urls.api}/oauth/authorize`

function check(body: {
  redirect_uris?: Array<string>
  homepage?: string | null
}) {
  const problem = appProblem(body)
  if (problem)
    throw apiError('invalid_request', problem.message, {
      errors: [{ ...problem, code: 'invalid' }],
    })
}

export const listApps = defineOp({
  id: 'apps.list',
  summary: 'Your OAuth applications',
  description:
    'Applications you registered so people can sign in to them with their account here. Oldest first.',
  tags,
  method: 'GET',
  path: '/user/apps',
  auth: 'required',
  scopes: [],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.listOf(S.OAuthApp),
  errors: [],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => ({
        object: 'list' as const,
        data: (await d.listApps(ctx.principal)).map((a) =>
          presentApp(a, authorizeUrl(d)),
        ),
        has_more: false,
        next_cursor: null,
      }))
    }),
})

export const createApp = defineOp({
  id: 'apps.create',
  summary: 'Register an OAuth application',
  description:
    'A public client: it signs people in with the authorization code flow and PKCE (or the device flow), and has no secret to keep. The consent page names you as its owner, with its home page. At most 20 per account.',
  tags,
  method: 'POST',
  path: '/user/apps',
  body: z.strictObject(fields),
  auth: 'required',
  scopes: ['account:write' as const],
  pool: 'write',
  safety: 'write',
  idempotent: false,
  dryRun: true,
  status: 201,
  response: S.OAuthApp,
  errors: ['invalid_request', 'limit_reached'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const a = yield* run(async (d) => {
        check(ctx.body)
        return presentApp(
          await d.createApp(
            ctx.principal,
            {
              name: ctx.body.name,
              redirectUris: ctx.body.redirect_uris,
              homepage: ctx.body.homepage ?? null,
              description: ctx.body.description ?? '',
            },
            ctx.dryRun,
          ),
          authorizeUrl(d),
        )
      })
      return reply(a, { status: 201 })
    }),
})

export const updateApp = defineOp({
  id: 'apps.update',
  summary: 'Change an OAuth application',
  description:
    'Its name, redirect addresses, home page or description. Fields you leave out stay; `redirect_uris` replaces the list whole.',
  tags,
  method: 'PATCH',
  path: '/user/apps/{id}',
  params: idParams,
  body: z.strictObject({
    name: fields.name.optional(),
    redirect_uris: fields.redirect_uris.optional(),
    homepage: fields.homepage,
    description: fields.description,
  }),
  auth: 'required',
  scopes: ['account:write' as const],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  response: S.OAuthApp,
  errors: ['invalid_request', 'not_found'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        check(ctx.body)
        const b = ctx.body
        return presentApp(
          await d.updateApp(
            ctx.principal,
            ctx.params.id,
            {
              ...(b.name !== undefined ? { name: b.name } : {}),
              ...(b.redirect_uris !== undefined
                ? { redirectUris: b.redirect_uris }
                : {}),
              ...(b.homepage !== undefined ? { homepage: b.homepage } : {}),
              ...(b.description !== undefined
                ? { description: b.description }
                : {}),
            },
            ctx.dryRun,
          ),
          authorizeUrl(d),
        )
      })
    }),
})

export const deleteApp = defineOp({
  id: 'apps.delete',
  summary: 'Delete an OAuth application',
  description:
    'Nobody can approve it again, and the people who did are signed out of it when its access token next needs refreshing, within an hour.',
  tags,
  method: 'DELETE',
  path: '/user/apps/{id}',
  params: idParams,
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
      yield* run((d) => d.deleteApp(ctx.principal, ctx.params.id, ctx.dryRun))
      return reply(null, { status: 204 })
    }),
})

export const appOps = [listApps, createApp, updateApp, deleteApp]
