import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp } from '../registry'
import * as S from '../schemas'

const params = z.strictObject({
  handle: z.string().describe('The organization'),
})

export const getOrgSecurity = defineOp({
  id: 'org_security.get',
  summary: "An organization's sign-in rule",
  description:
    'Whether members must sign in with a second factor, and, for owners and admins, who does not yet. Members only.',
  tags: ['accounts'],
  method: 'GET',
  path: '/accounts/{handle}/security',
  params,
  auth: 'required',
  scopes: [],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.OrgSecurity,
  errors: ['not_found'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) => d.orgSecurity(ctx.params.handle, ctx.principal))
    }),
})

export const updateOrgSecurity = defineOp({
  id: 'org_security.update',
  summary: 'Require a second factor in an organization',
  description:
    "On, admins and members who sign in without a second factor are left out of the organization (its repositories, teams and settings) until they turn one on; they stay members and can still leave. Owners keep access so they can always change it, and must have a second factor themselves to turn it on. Owners only. Written to the organization's audit log.",
  tags: ['accounts'],
  method: 'PATCH',
  path: '/accounts/{handle}/security',
  params,
  body: z.strictObject({ require_two_factor: z.boolean() }),
  auth: 'required',
  scopes: ['account:write' as const],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  response: S.OrgSecurity,
  errors: ['not_found', 'forbidden', 'invalid_state'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.setOrgSecurity(
          ctx.params.handle,
          ctx.principal,
          ctx.body.require_two_factor,
          ctx.dryRun,
        ),
      )
    }),
})

export const orgSecurityOps = [getOrgSecurity, updateOrgSecurity]
