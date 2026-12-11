import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp } from '../registry'
import * as S from '../schemas'
import { WATCH_SUBJECT, effectiveLevel, watchLevels } from '../watching'
import { repoParams } from './common'

const subject = z
  .string()
  .regex(WATCH_SUBJECT)
  .optional()
  .describe('`issue:N` or `change:N`; leave out for the repository')

const shape = (
  subj: string,
  w: {
    repo: (typeof watchLevels)[number] | null
    subject: (typeof watchLevels)[number] | null
  },
) => ({
  object: 'watch' as const,
  subject: subj || null,
  level: subj ? w.subject : w.repo,
  repository_level: w.repo,
  effective: effectiveLevel(w.repo, subj ? w.subject : null),
})

export const getWatch = defineOp({
  id: 'watches.get',
  summary: 'How closely you follow a repository, issue or change',
  description:
    '`all`: everything new in it reaches you. `participating` (the default): only what is about you. `none`: nothing but @mentions. An issue or change level wins over the repository level.',
  tags: ['notifications'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/watch',
  params: repoParams,
  auth: 'required',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  query: z.strictObject({ subject }),
  response: S.Watch,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const subj = ctx.query.subject ?? ''
      const w = yield* run((d) =>
        d.getWatch(ctx.params.owner, ctx.params.repo, ctx.principal, subj),
      )
      return shape(subj, w)
    }),
})

export const setWatch = defineOp({
  id: 'watches.set',
  summary: 'Follow a repository, issue or change at a level',
  description:
    'Set `level` to `all`, `participating` or `none`, or to null to go back to what the repository (or the default) says. Takes effect for what happens next.',
  tags: ['notifications'],
  method: 'PUT',
  path: '/repos/{owner}/{repo}/watch',
  params: repoParams,
  auth: 'required',
  scopes: ['account:write' as const],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  body: z.strictObject({
    subject,
    level: z.enum(watchLevels).nullable(),
  }),
  response: S.Watch,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const subj = ctx.body.subject ?? ''
      const w = yield* run((d) =>
        d.setWatch(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          subj,
          ctx.body.level,
          ctx.dryRun,
        ),
      )
      return shape(subj, w)
    }),
})

export const watchOps = [getWatch, setWatch]
