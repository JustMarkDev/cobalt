import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { presentRepoInvite } from '../repo-invites'
import { repoParams } from './common'

const tags = ['repositories']
const loginParams = repoParams.extend({
  login: z.string().min(1).max(39).describe('The handle of the person'),
})

export const listCollaborators = defineOp({
  id: 'collaborators.list',
  summary: 'Outside collaborators of a repository',
  description:
    'People outside the account who can write here, and the ones invited who have not answered yet. Members and teams of the account are not listed: their access comes from the account. Someone who can write here.',
  tags,
  method: 'GET',
  path: '/repos/{owner}/{repo}/collaborators',
  params: repoParams,
  auth: 'required',
  scopes: ['repo:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.listOf(S.Collaborator),
  errors: ['not_found', 'forbidden', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => ({
        object: 'list' as const,
        data: await d.listCollaborators(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
        ),
        has_more: false,
        next_cursor: null,
      }))
    }),
})

export const inviteCollaborator = defineOp({
  id: 'collaborators.invite',
  summary: 'Invite someone to write to one repository',
  description:
    'They are told in their inbox and can write here once they accept, within a week. Someone already in the account gets access with a team instead. Owners and admins.',
  tags,
  method: 'PUT',
  path: '/repos/{owner}/{repo}/collaborators/{login}',
  params: loginParams,
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  response: S.Collaborator,
  errors: ['not_found', 'forbidden', 'invalid_state', 'limit_reached', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.inviteCollaborator(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.login,
          ctx.principal,
          ctx.dryRun,
        ),
      )
    }),
})

export const removeCollaborator = defineOp({
  id: 'collaborators.remove',
  summary: 'Take away an outside collaborator, or an invitation',
  description:
    'They can no longer write here; an invitation they have not answered is withdrawn. A maintainer is taken off the maintainers first. Owners and admins.',
  tags,
  method: 'DELETE',
  path: '/repos/{owner}/{repo}/collaborators/{login}',
  params: loginParams,
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  response: z.null(),
  status: 204,
  errors: ['not_found', 'forbidden', 'invalid_state', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        d.removeCollaborator(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.login,
          ctx.principal,
          ctx.dryRun,
        ),
      )
      return reply(null, { status: 204 })
    }),
})

const inviteParams = z.strictObject({
  id: z.string().describe('The `rin_` id of the invitation'),
})

export const listRepoInvites = defineOp({
  id: 'repository_invitations.list',
  summary: 'Repositories you are invited to',
  description: 'Invitations to write to a repository, waiting for your answer.',
  tags,
  method: 'GET',
  path: '/user/repository-invitations',
  auth: 'required',
  scopes: [],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.listOf(S.RepositoryInvitation),
  errors: [],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => ({
        object: 'list' as const,
        data: (await d.myRepoInvites(ctx.principal)).map((i) =>
          presentRepoInvite(i, d.urls.html),
        ),
        has_more: false,
        next_cursor: null,
      }))
    }),
})

export const acceptRepoInvite = defineOp({
  id: 'repository_invitations.accept',
  summary: 'Accept an invitation to a repository',
  description: 'You can write to it from now on.',
  tags,
  method: 'POST',
  path: '/user/repository-invitations/{id}/accept',
  params: inviteParams,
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
      yield* run((d) =>
        d.answerRepoInvite(ctx.principal, ctx.params.id, true, ctx.dryRun),
      )
      return reply(null, { status: 204 })
    }),
})

export const declineRepoInvite = defineOp({
  id: 'repository_invitations.decline',
  summary: 'Decline an invitation to a repository',
  description: 'It goes; nothing changes for you.',
  tags,
  method: 'DELETE',
  path: '/user/repository-invitations/{id}',
  params: inviteParams,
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
      yield* run((d) =>
        d.answerRepoInvite(ctx.principal, ctx.params.id, false, ctx.dryRun),
      )
      return reply(null, { status: 204 })
    }),
})

export const collaboratorOps = [
  listCollaborators,
  inviteCollaborator,
  removeCollaborator,
  listRepoInvites,
  acceptRepoInvite,
  declineRepoInvite,
]
