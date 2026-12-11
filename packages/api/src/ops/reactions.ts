import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp } from '../registry'
import * as S from '../schemas'
import { LOCK_REASONS, REACTIONS, SUBJECT } from '../reactions'
import { mayInteract, repoParams } from './common'

const subject = z
  .string()
  .regex(
    SUBJECT,
    'issue:N, change:N, or issue:N/comment:ID or change:N/comment:ID',
  )
  .describe('`issue:N`, `change:N`, or a comment on one: `issue:N/comment:ID`')

export const listReactions = defineOp({
  id: 'reactions.list',
  summary: 'Reactions to an issue, a change or a comment',
  tags: ['issues'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/reactions',
  params: repoParams,
  query: z.strictObject({ subject }),
  auth: 'optional',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.Reactions,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.listReactions(
          ctx.params.owner,
          ctx.params.repo,
          ctx.query.subject,
          ctx.principal,
        ),
      )
    }),
})

const write = {
  tags: ['issues'],
  params: repoParams,
  auth: 'required' as const,
  scopes: ['issues:comment' as const],
  pool: 'write' as const,
  safety: 'write' as const,
  idempotent: true,
  dryRun: true,
  response: S.Reactions,
  errors: ['not_found', 'forbidden', 'invalid_state', 'moved'] as Array<
    'not_found' | 'forbidden' | 'invalid_state' | 'moved'
  >,
}

export const addReaction = defineOp({
  ...write,
  id: 'reactions.add',
  summary: 'React',
  description: `One of a fixed set: ${REACTIONS.map((r) => `\`${r}\``).join(', ')}. Reacting the same way twice changes nothing. A locked conversation takes reactions only from people with write access.`,
  method: 'PUT',
  path: '/repos/{owner}/{repo}/reactions',
  body: z.strictObject({ subject, reaction: z.enum(REACTIONS) }),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        mayInteract(d, ctx.params.owner, ctx.params.repo, ctx.principal),
      )
      return yield* run((d) =>
        d.react(
          ctx.params.owner,
          ctx.params.repo,
          ctx.body.subject,
          ctx.body.reaction,
          true,
          ctx.principal!,
          ctx.dryRun,
        ),
      )
    }),
})

export const removeReaction = defineOp({
  ...write,
  id: 'reactions.remove',
  summary: 'Take a reaction back',
  method: 'DELETE',
  path: '/repos/{owner}/{repo}/reactions',
  query: z.strictObject({ subject, reaction: z.enum(REACTIONS) }),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.react(
          ctx.params.owner,
          ctx.params.repo,
          ctx.query.subject,
          ctx.query.reaction,
          false,
          ctx.principal!,
          ctx.dryRun,
        ),
      )
    }),
})

const lockBody = z.strictObject({
  reason: z.enum(LOCK_REASONS).describe('Shown on the conversation'),
})

const issueParams = repoParams.extend({
  number: z.coerce.number().int().min(1).describe('The issue number'),
})
const changeParams = repoParams.extend({
  number: z.string().describe('The change number'),
})

const lockOp = {
  auth: 'required' as const,
  pool: 'write' as const,
  safety: 'write' as const,
  idempotent: true,
  dryRun: true,
  errors: ['not_found', 'forbidden', 'moved'] as Array<
    'not_found' | 'forbidden' | 'moved'
  >,
}

const LOCK_TEXT =
  'Only people with write access comment or react until it is unlocked; the reason is shown on it. Owners and admins only. Written to the audit log.'

export const lockIssue = defineOp({
  ...lockOp,
  id: 'issues.lock',
  summary: "Lock an issue's conversation",
  description: LOCK_TEXT,
  tags: ['issues'],
  method: 'PUT',
  path: '/repos/{owner}/{repo}/issues/{number}/lock',
  params: issueParams,
  scopes: ['issues:write'],
  body: lockBody,
  response: S.Issue,
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const { owner, repo, number } = ctx.params
      return yield* run(async (d) => {
        await d.setLock(
          owner,
          repo,
          'issue',
          number,
          ctx.principal!,
          ctx.body.reason,
          ctx.dryRun,
        )
        return d.getIssue(owner, repo, number, ctx.principal)
      })
    }),
})

export const unlockIssue = defineOp({
  ...lockOp,
  id: 'issues.unlock',
  summary: "Unlock an issue's conversation",
  tags: ['issues'],
  method: 'DELETE',
  path: '/repos/{owner}/{repo}/issues/{number}/lock',
  params: issueParams,
  scopes: ['issues:write'],
  response: S.Issue,
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const { owner, repo, number } = ctx.params
      return yield* run(async (d) => {
        await d.setLock(
          owner,
          repo,
          'issue',
          number,
          ctx.principal!,
          null,
          ctx.dryRun,
        )
        return d.getIssue(owner, repo, number, ctx.principal)
      })
    }),
})

export const lockChange = defineOp({
  ...lockOp,
  id: 'changes.lock',
  summary: "Lock a change's conversation",
  description: LOCK_TEXT,
  tags: ['changes'],
  method: 'PUT',
  path: '/repos/{owner}/{repo}/changes/{number}/lock',
  params: changeParams,
  scopes: ['pulls:write'],
  body: lockBody,
  response: S.Change,
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const { owner, repo, number } = ctx.params
      return yield* run(async (d) => {
        await d.setLock(
          owner,
          repo,
          'change',
          Number(number),
          ctx.principal!,
          ctx.body.reason,
          ctx.dryRun,
        )
        return d.getChange(owner, repo, number, ctx.principal)
      })
    }),
})

export const unlockChange = defineOp({
  ...lockOp,
  id: 'changes.unlock',
  summary: "Unlock a change's conversation",
  tags: ['changes'],
  method: 'DELETE',
  path: '/repos/{owner}/{repo}/changes/{number}/lock',
  params: changeParams,
  scopes: ['pulls:write'],
  response: S.Change,
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const { owner, repo, number } = ctx.params
      return yield* run(async (d) => {
        await d.setLock(
          owner,
          repo,
          'change',
          Number(number),
          ctx.principal!,
          null,
          ctx.dryRun,
        )
        return d.getChange(owner, repo, number, ctx.principal)
      })
    }),
})

export const reactionOps = [
  listReactions,
  addReaction,
  removeReaction,
  lockIssue,
  unlockIssue,
  lockChange,
  unlockChange,
]
