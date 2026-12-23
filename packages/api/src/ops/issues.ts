import { Effect } from 'effect'
import { pathHidden } from '../access-rules'
import {
  TEMPLATES_MAX,
  TEMPLATE_MAX,
  isTemplatePath,
  parseTemplate,
} from '../issue-templates'
import { z } from 'zod'
import { bodies } from '../bodies'
import { Domain, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { issueMarkdown } from '../markdown'
import {
  afterOf,
  fp,
  listOf,
  mayInteract,
  pageShape,
  repoParams,
  repoTopic,
} from './common'

const issueParams = repoParams.extend({
  number: z.coerce.number().int().min(1).describe('The issue number'),
})

export const listIssues = defineOp({
  id: 'issues.list',
  summary: 'Issues in a repository',
  description: 'Open by default, newest number first.',
  tags: ['issues'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/issues',
  auth: 'optional',
  scopes: ['issues:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  params: repoParams,
  query: z.strictObject({
    ...pageShape,
    state: z.enum(['open', 'closed', 'all']).default('open'),
    label: z.string().optional().describe('A label name'),
    author: z.string().optional().describe('Handle of the author'),
    assignee: z
      .string()
      .max(39)
      .optional()
      .describe('Handle of someone assigned'),
    milestone: z
      .union([z.literal('none'), z.coerce.number().int().min(1)])
      .optional()
      .describe('A milestone number, or `none` for issues in no milestone'),
    parent: z.coerce
      .number()
      .int()
      .min(1)
      .optional()
      .describe('Only the sub-issues of this issue'),
    sort: z
      .enum(['newest', 'oldest'])
      .default('newest')
      .describe('By number: newest or oldest first'),
  }),
  response: S.listOf(S.Issue),
  errors: ['not_found', 'moved', 'cursor_mismatch'],
  shapeable: true,
  waitOn: (p, _q, d) => repoTopic(p, d),
  probe: (ctx, d) =>
    d.issueListVersion(ctx.params.owner, ctx.params.repo, ctx.principal),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const q = ctx.query
      const f = fp(
        'issues.list',
        ctx.params.owner,
        ctx.params.repo,
        q.state,
        q.label,
        q.author,
        q.assignee,
        q.milestone === undefined ? undefined : String(q.milestone),
        q.sort === 'newest' ? undefined : q.sort,
        q.parent === undefined ? undefined : `p${q.parent}`,
      )
      const page = yield* run((d) =>
        d.listIssues(ctx.params.owner, ctx.params.repo, ctx.principal, {
          state: q.state,
          label: q.label,
          author: q.author,
          ...(q.assignee ? { assignee: q.assignee } : {}),
          ...(q.milestone === undefined ? {} : { milestone: q.milestone }),
          ...(q.parent === undefined ? {} : { parent: q.parent }),
          ...(q.sort === 'oldest' ? { sort: 'oldest' as const } : {}),
          after: afterOf(q.cursor, f),
          limit: q.limit,
        }),
      )
      return listOf(
        page.items as unknown as Array<z.infer<typeof S.Issue>>,
        page.next,
        f,
      )
    }),
})

export const getIssue = defineOp({
  id: 'issues.get',
  summary: 'One issue',
  tags: ['issues'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/issues/{number}',
  auth: 'optional',
  scopes: ['issues:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  params: issueParams,
  response: S.Issue,
  errors: ['not_found', 'moved'],
  shapeable: true,
  markdown: issueMarkdown,
  waitOn: (p, _q, d) => repoTopic(p, d),
  probe: (ctx, d) =>
    d.issueVersion(
      ctx.params.owner,
      ctx.params.repo,
      ctx.params.number,
      ctx.principal,
    ),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.getIssue(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
        ),
      )
    }),
})

export const createIssue = defineOp({
  id: 'issues.create',
  summary: 'Open an issue',
  description:
    'Anyone who can read the repository opens issues; `labels`, `assignees`, `milestone` and `parent` need write access. Naturally idempotent: an open issue with the same title is returned instead of a second one. `Cb-Outcome` is created or unchanged.',
  tags: ['issues'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/issues',
  auth: 'required',
  scopes: ['issues:write'],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  params: repoParams,
  body: bodies['issues.create'],
  response: S.Issue,
  status: 201,
  errors: ['not_found', 'forbidden', 'moved', 'invalid_request'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        mayInteract(d, ctx.params.owner, ctx.params.repo, ctx.principal),
      )
      const r = yield* run((d) =>
        d.createIssue(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
      return reply(r.issue, {
        status: r.outcome === 'created' ? 201 : 200,
        headers: {
          'cb-outcome': r.outcome,
          ...(r.outcome === 'created' ? { location: r.issue.url } : {}),
        },
      })
    }),
})

export const updateIssue = defineOp({
  id: 'issues.update',
  summary: 'Edit an issue, or close or reopen it',
  description:
    'Send If-Match with the ETag you read. `state: closed` closes, as `completed` unless `closed_as` says `not_planned`; reopening clears the reason. `milestone` moves it into an open milestone, or out with null. In a repository linked to GitHub the edit, the close reason and the milestone (matched by title, made on GitHub when it has none) are made on GitHub first and read back; assignees stay here.',
  tags: ['issues'],
  method: 'PATCH',
  path: '/repos/{owner}/{repo}/issues/{number}',
  auth: 'required',
  scopes: ['issues:write'],
  pool: 'write',
  safety: 'write',
  ifMatch: true,
  idempotent: true,
  dryRun: true,
  params: issueParams,
  body: bodies['issues.update'],
  response: S.Issue,
  errors: [
    'not_found',
    'forbidden',
    'version_mismatch',
    'moved',
    'invalid_request',
  ],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.updateIssue(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          ctx.body,
          ctx.ifMatch,
          ctx.dryRun,
        ),
      )
    }),
})

const labelParams = repoParams.extend({
  label: z.string().min(1).max(50).describe('The label name'),
})
const commentParams = repoParams.extend({
  comment: z.string().describe('The comment id'),
})
const labelColor = z.enum(S.labelColors)

export const listLabels = defineOp({
  id: 'labels.list',
  summary: 'Labels in a repository',
  description:
    'Every label, by name, with how many open issues carry it. A repository starts with six.',
  tags: ['issues'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/labels',
  auth: 'optional',
  scopes: ['issues:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  params: repoParams,
  response: z.strictObject({
    object: z.literal('list'),
    data: z.array(S.Label),
    has_more: z.literal(false),
    next_cursor: z.null(),
  }),
  errors: ['not_found', 'moved'],
  waitOn: (p, _q, d) => repoTopic(p, d),
  probe: (ctx, d) =>
    d.labelsVersion(ctx.params.owner, ctx.params.repo, ctx.principal),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run((d) =>
        d.listLabels(ctx.params.owner, ctx.params.repo, ctx.principal),
      )
      return {
        object: 'list' as const,
        data,
        has_more: false as const,
        next_cursor: null,
      }
    }),
})

export const createLabel = defineOp({
  id: 'labels.create',
  summary: 'Add a label',
  description:
    'Naturally idempotent: a label with the same name, in any case, is returned instead. `Cb-Outcome` is created or unchanged.',
  tags: ['issues'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/labels',
  auth: 'required',
  scopes: ['issues:write'],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  params: repoParams,
  body: z.strictObject({
    name: z.string().trim().min(1).max(50),
    color: labelColor.optional().describe('Gray when left out'),
    description: z.string().max(200).optional(),
  }),
  response: S.Label,
  status: 201,
  errors: ['not_found', 'forbidden', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const r = yield* run((d) =>
        d.createLabel(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
      return reply(r.label, {
        status: r.outcome === 'created' ? 201 : 200,
        headers: { 'cb-outcome': r.outcome },
      })
    }),
})

export const updateLabel = defineOp({
  id: 'labels.update',
  summary: 'Rename or recolour a label',
  description: 'A new name follows the label onto every issue that has it.',
  tags: ['issues'],
  method: 'PATCH',
  path: '/repos/{owner}/{repo}/labels/{label}',
  auth: 'required',
  scopes: ['issues:write'],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  params: labelParams,
  body: z.strictObject({
    name: z.string().trim().min(1).max(50).optional(),
    color: labelColor.optional(),
    description: z.string().max(200).optional(),
  }),
  response: S.Label,
  errors: ['not_found', 'forbidden', 'moved', 'invalid_request'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.updateLabel(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.label,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
    }),
})

export const deleteLabel = defineOp({
  id: 'labels.delete',
  summary: 'Delete a label',
  description: 'It comes off every issue that has it.',
  tags: ['issues'],
  method: 'DELETE',
  path: '/repos/{owner}/{repo}/labels/{label}',
  auth: 'required',
  scopes: ['issues:write'],
  pool: 'write',
  safety: 'destructive',
  idempotent: true,
  dryRun: true,
  params: labelParams,
  response: z.null(),
  status: 204,
  errors: ['not_found', 'forbidden', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        d.deleteLabel(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.label,
          ctx.principal,
          ctx.dryRun,
        ),
      )
      return reply(null, { status: 204 })
    }),
})

export const listComments = defineOp({
  id: 'comments.list',
  summary: 'Comments on an issue',
  description: 'Oldest first.',
  tags: ['issues'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/issues/{number}/comments',
  auth: 'optional',
  scopes: ['issues:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  params: issueParams,
  query: z.strictObject({ ...pageShape }),
  response: S.listOf(S.IssueComment),
  errors: ['not_found', 'moved', 'cursor_mismatch'],
  waitOn: (p, _q, d) => repoTopic(p, d),
  probe: (ctx, d) =>
    d.commentsVersion(
      ctx.params.owner,
      ctx.params.repo,
      ctx.params.number,
      ctx.principal,
    ),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const f = fp(
        'comments.list',
        ctx.params.owner,
        ctx.params.repo,
        String(ctx.params.number),
      )
      const page = yield* run((d) =>
        d.listComments(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          { after: afterOf(ctx.query.cursor, f), limit: ctx.query.limit },
        ),
      )
      return listOf(page.items, page.next, f)
    }),
})

export const createComment = defineOp({
  id: 'comments.create',
  summary: 'Comment on an issue',
  description:
    'Anyone who can read the repository may comment. Not idempotent by nature: send an `Idempotency-Key` to retry safely.',
  tags: ['issues'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/issues/{number}/comments',
  auth: 'required',
  scopes: ['issues:write'],
  pool: 'write',
  safety: 'write',
  idempotent: false,
  dryRun: true,
  params: issueParams,
  body: bodies['comments.create'],
  response: S.IssueComment,
  status: 201,
  errors: ['forbidden', 'not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        mayInteract(d, ctx.params.owner, ctx.params.repo, ctx.principal),
      )
      const c = yield* run((d) =>
        d.createComment(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
      return reply(c, { status: ctx.dryRun ? 200 : 201 })
    }),
})

export const updateComment = defineOp({
  id: 'comments.update',
  summary: 'Edit a comment',
  description: 'Its author only. Send If-Match with the ETag you read.',
  tags: ['issues'],
  method: 'PATCH',
  path: '/repos/{owner}/{repo}/issues/comments/{comment}',
  auth: 'required',
  scopes: ['issues:write'],
  pool: 'write',
  safety: 'write',
  ifMatch: true,
  idempotent: true,
  dryRun: true,
  params: commentParams,
  body: z.strictObject({ body: z.string().trim().min(1).max(65536) }),
  response: S.IssueComment,
  errors: ['not_found', 'forbidden', 'version_mismatch', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.updateComment(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.comment,
          ctx.principal,
          ctx.body,
          ctx.ifMatch,
          ctx.dryRun,
        ),
      )
    }),
})

export const deleteComment = defineOp({
  id: 'comments.delete',
  summary: 'Delete a comment',
  description: 'Its author, or anyone who can change the repository.',
  tags: ['issues'],
  method: 'DELETE',
  path: '/repos/{owner}/{repo}/issues/comments/{comment}',
  auth: 'required',
  scopes: ['issues:write'],
  pool: 'write',
  safety: 'destructive',
  idempotent: true,
  dryRun: true,
  params: commentParams,
  response: z.null(),
  status: 204,
  errors: ['not_found', 'forbidden', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        d.deleteComment(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.comment,
          ctx.principal,
          ctx.dryRun,
        ),
      )
      return reply(null, { status: 204 })
    }),
})

const milestoneParams = repoParams.extend({
  milestone: z.coerce.number().int().min(1).describe('The milestone number'),
})
const milestoneBase = {
  tags: ['issues'],
  auth: 'optional' as const,
  scopes: ['issues:read' as const],
  pool: 'read' as const,
  safety: 'read' as const,
  idempotent: true,
}
const milestoneWrite = {
  tags: ['issues'],
  auth: 'required' as const,
  scopes: ['issues:write' as const],
  pool: 'write' as const,
  dryRun: true,
}

export const listMilestones = defineOp({
  ...milestoneBase,
  id: 'milestones.list',
  summary: 'Milestones in a repository',
  description:
    'Soonest due first, then those with no due day, each with how many of its issues are open and closed.',
  method: 'GET',
  path: '/repos/{owner}/{repo}/milestones',
  params: repoParams,
  query: z.strictObject({
    state: z.enum(['open', 'closed', 'all']).default('open'),
  }),
  response: z.strictObject({
    object: z.literal('list'),
    data: z.array(S.Milestone),
    has_more: z.literal(false),
    next_cursor: z.null(),
  }),
  errors: ['not_found', 'moved'],
  waitOn: (p, _q, d) => repoTopic(p, d),
  probe: (ctx, d) =>
    d.milestonesVersion(ctx.params.owner, ctx.params.repo, ctx.principal),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run((d) =>
        d.listMilestones(ctx.params.owner, ctx.params.repo, ctx.principal, {
          state: ctx.query.state,
        }),
      )
      return {
        object: 'list' as const,
        data,
        has_more: false as const,
        next_cursor: null,
      }
    }),
})

export const getMilestone = defineOp({
  ...milestoneBase,
  id: 'milestones.get',
  summary: 'One milestone, with its progress',
  method: 'GET',
  path: '/repos/{owner}/{repo}/milestones/{milestone}',
  params: milestoneParams,
  response: S.Milestone,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.getMilestone(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.milestone,
          ctx.principal,
        ),
      )
    }),
})

export const createMilestone = defineOp({
  ...milestoneWrite,
  id: 'milestones.create',
  summary: 'Create a milestone',
  description: 'Numbered from 1 in each repository. It starts open.',
  method: 'POST',
  path: '/repos/{owner}/{repo}/milestones',
  params: repoParams,
  safety: 'write',
  idempotent: false,
  body: bodies['milestones.create'],
  response: S.Milestone,
  status: 201,
  errors: ['not_found', 'forbidden', 'moved', 'invalid_request'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const m = yield* run((d) =>
        d.createMilestone(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
      return reply(m, { status: ctx.dryRun ? 200 : 201 })
    }),
})

export const updateMilestone = defineOp({
  ...milestoneWrite,
  id: 'milestones.update',
  summary: 'Rename, describe, date, close or reopen a milestone',
  description:
    'A closed milestone keeps its issues; no issue can be moved into it until it is reopened.',
  method: 'PATCH',
  path: '/repos/{owner}/{repo}/milestones/{milestone}',
  params: milestoneParams,
  safety: 'write',
  idempotent: true,
  body: bodies['milestones.update'],
  response: S.Milestone,
  errors: ['not_found', 'forbidden', 'moved', 'invalid_request'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.updateMilestone(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.milestone,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
    }),
})

export const deleteMilestone = defineOp({
  ...milestoneWrite,
  id: 'milestones.delete',
  summary: 'Delete an empty milestone',
  description:
    'Only a milestone with no issues, open or closed, can be deleted; otherwise the answer is `invalid_state`. Close it instead to keep its record.',
  method: 'DELETE',
  path: '/repos/{owner}/{repo}/milestones/{milestone}',
  params: milestoneParams,
  safety: 'destructive',
  idempotent: true,
  response: z.null(),
  status: 204,
  errors: ['not_found', 'forbidden', 'moved', 'invalid_state'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        d.deleteMilestone(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.milestone,
          ctx.principal,
          ctx.dryRun,
        ),
      )
      return reply(null, { status: 204 })
    }),
})

export const listIssueTemplates = defineOp({
  ...milestoneBase,
  id: 'issues.templates',
  summary: 'Issue templates on the default branch',
  description: `Markdown files in \`.cobalt/ISSUE_TEMPLATE/\` and \`.github/ISSUE_TEMPLATE/\`, by name: front matter (name, about, title, labels, assignees) and the body a new issue starts with. Issue forms in YAML are not read. Files over ${TEMPLATE_MAX / 1024} KB, and paths an access rule hides from you, are left out.`,
  method: 'GET',
  path: '/repos/{owner}/{repo}/issue-templates',
  params: repoParams,
  response: z.strictObject({
    object: z.literal('list'),
    data: z.array(S.IssueTemplate),
    has_more: z.literal(false),
    next_cursor: z.null(),
  }),
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run(async (d) => {
        const { owner, repo } = ctx.params
        const full = await d.repoAccess(owner, repo, ctx.principal, 'read')
        const { hidden } = await d.accessView(owner, repo, ctx.principal)
        const listing = await d.svc.git.files(full).catch(() => null)
        if (!listing) return []
        const paths = listing.paths
          .filter((p) => isTemplatePath(p) && !pathHidden(hidden, p))
          .slice(0, TEMPLATES_MAX)
        const out: Array<z.infer<typeof S.IssueTemplate>> = []
        for (const p of paths) {
          const bytes = await d.svc.git
            .blob(full, p, listing.ref)
            .catch(() => null)
          if (!bytes || bytes.length > TEMPLATE_MAX) continue
          out.push({
            object: 'issue_template',
            ...parseTemplate(p, new TextDecoder().decode(bytes)),
          })
        }
        return out.sort((a, b) => a.name.localeCompare(b.name))
      })
      return {
        object: 'list' as const,
        data,
        has_more: false as const,
        next_cursor: null,
      }
    }),
})

export const issueOps = [
  listIssueTemplates,
  listMilestones,
  getMilestone,
  createMilestone,
  updateMilestone,
  deleteMilestone,
  listIssues,
  getIssue,
  createIssue,
  updateIssue,
  listLabels,
  createLabel,
  updateLabel,
  deleteLabel,
  listComments,
  createComment,
  updateComment,
  deleteComment,
]
