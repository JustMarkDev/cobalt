import { PROOF_TOOLS } from './quality'
import { MAX_TOPICS, TOPIC } from './topics'
import { z } from 'zod'
import { repoCategories } from './schemas'

const mode = z.enum(['enforce', 'dry-run', 'off'])

const webAddress = z
  .string()
  .max(300)
  .regex(/^https?:\/\/[^\s<>"']+$/, 'An http or https address')

export const bodies = {
  'repos.update': z.strictObject({
    name: z
      .string()
      .regex(
        /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/,
        'Letters, digits, dot, dash and underscore; up to 100',
      )
      .optional(),
    description: z.string().max(500).optional(),
    visibility: z.enum(['public', 'private']).optional(),
    default_branch: z.string().min(1).max(200).optional(),
    maintainers: z
      .array(z.string())
      .max(50)
      .optional()
      .describe(
        'People who can approve core-path changes. A maintainer also has repository write access: adding one grants it, and removing one revokes the write access that maintainer list granted unless the person has another grant.',
      ),
    category: z.enum(repoCategories).nullable().optional(),
    topics: z
      .array(
        z
          .string()
          .trim()
          .toLowerCase()
          .regex(TOPIC, 'Lowercase letters, digits and dashes; up to 35'),
      )
      .max(MAX_TOPICS)
      .optional()
      .describe(
        `What the project is about, for Discover. At most ${MAX_TOPICS}`,
      ),
    website: webAddress.nullable().optional(),
    docs_url: webAddress.nullable().optional(),
    install: z.string().min(1).max(1000).nullable().optional(),
    declined_models: z
      .array(z.string().min(1).max(80))
      .max(50)
      .optional()
      .describe(
        'Declared models to take no changes from, compared without case. Replaces the list',
      ),
    auto_land: z
      .boolean()
      .optional()
      .describe(
        'Land a change by itself once it can. You answer for what lands this way',
      ),
    dependency_lookups: z
      .boolean()
      .optional()
      .describe(
        'Look up the public packages of its lockfiles on osv.dev. Off, dependencies are still listed, with no advisories',
      ),
    queue_speculation: z
      .boolean()
      .optional()
      .describe(
        'Test each queued change merged with base and every change ahead of it, before landing it. CI must run on pushes to cobalt/queue/** and report on the change with that commit as `tree`',
      ),
    immutable_releases: z
      .boolean()
      .optional()
      .describe(
        'Make releases published from now on immutable. Ones already published stay as they are',
      ),
    delete_branch_on_land: z
      .boolean()
      .optional()
      .describe(
        "Delete a change's branch once it lands. Never a fork's branch, and never one another open change builds on",
      ),
    github_bot_writes: z
      .boolean()
      .optional()
      .describe(
        'On a repository mirrored to GitHub, let people without a linked GitHub account write: the cobalt app posts for them, naming them',
      ),
    vouched: z
      .array(z.string().regex(/^[a-z0-9][a-z0-9-]{0,38}$/i))
      .max(1000)
      .optional()
      .describe(
        'Accounts you trust; their changes come first. Replaces the list',
      ),
    denounced: z
      .array(
        z.strictObject({
          handle: z.string().regex(/^[a-z0-9][a-z0-9-]{0,38}$/i),
          reason: z.string().min(1).max(300),
        }),
      )
      .max(1000)
      .optional()
      .describe(
        'Accounts that may not open changes or issues here. Replaces the list',
      ),
  }),
  'issues.create': z.strictObject({
    title: z.string().min(1).max(300),
    body: z.string().max(65536).optional(),
    labels: z.array(z.string().max(50)).max(50).optional(),
    assignees: z
      .array(z.string().max(39))
      .max(10)
      .optional()
      .describe('Handles of people or agents who can read the repository'),
    milestone: z
      .number()
      .int()
      .min(1)
      .nullable()
      .optional()
      .describe('The number of an open milestone'),
    parent: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('Open it as a sub-issue of this issue'),
  }),
  'issues.update': z.strictObject({
    title: z.string().min(1).max(300).optional(),
    body: z.string().max(65536).optional(),
    labels: z.array(z.string().max(50)).max(50).optional(),
    state: z.enum(['open', 'closed']).optional(),
    assignees: z
      .array(z.string().max(39))
      .max(10)
      .optional()
      .describe('Replaces who is assigned. `[]` unassigns everyone'),
    closed_as: z
      .enum(['completed', 'not_planned'])
      .optional()
      .describe(
        'Why it is closed: done, or not going to be done. With `state: closed`, or on a closed issue',
      ),
    milestone: z
      .number()
      .int()
      .min(1)
      .nullable()
      .optional()
      .describe(
        'The number of a milestone; null takes it out of its milestone',
      ),
    parent: z
      .number()
      .int()
      .min(1)
      .nullable()
      .optional()
      .describe(
        'Make it a sub-issue of this issue, or null to make it stand alone. One level: the parent has no parent, and an issue with sub-issues cannot become one',
      ),
  }),
  'milestones.create': z.strictObject({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(65536).optional(),
    due_on: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional()
      .describe('`YYYY-MM-DD`'),
  }),
  'milestones.update': z.strictObject({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(65536).optional(),
    due_on: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    state: z.enum(['open', 'closed']).optional(),
  }),
  'comments.create': z.strictObject({
    body: z.string().trim().min(1).max(65536),
  }),
  'change_comments.create': z.strictObject({
    body: z.string().trim().min(1).max(65536),
    file: z.string().min(1).max(1000).optional(),
    line: z.number().int().min(1).optional(),
    patch_set: z.number().int().min(1).optional(),
    reply_to: z
      .string()
      .optional()
      .describe(
        'A comment to answer; `file`, `line` and `patch_set` follow it',
      ),
    quote: z
      .string()
      .min(1)
      .max(4000)
      .optional()
      .describe(
        'The text the comment is about, starting on `line`. Without it, the line itself. The comment follows this text into newer patch sets',
      ),
  }),
  'changes.guide.put': z.strictObject({
    summary: z.string().trim().min(1).max(4000),
    order: z
      .array(
        z.strictObject({
          path: z.string().min(1).max(1000),
          why: z.string().max(1000).default(''),
          risk: z.enum(['low', 'medium', 'high']).default('low'),
        }),
      )
      .min(1)
      .max(500)
      .describe('Files of the newest patch set, each once, in reading order'),
    patch_set: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('The patch set it is for. Default: the newest'),
  }),
  'presence.put': z.strictObject({
    session: z
      .string()
      .min(8)
      .max(128)
      .describe(
        'One per open tab or agent process, so two of yours count once and leaving one leaves only it',
      ),
    path: z
      .string()
      .min(1)
      .max(1000)
      .nullable()
      .default(null)
      .describe('The file you have open'),
    leave: z
      .boolean()
      .default(false)
      .describe('Leave now instead of once the heartbeats stop'),
  }),
  'changes.seen.put': z.strictObject({
    paths: z.array(z.string().min(1).max(1000)).min(1).max(500),
    seen: z
      .boolean()
      .default(true)
      .describe('False takes the mark off, so the files read as unseen'),
  }),
  'change_comments.update': z.strictObject({
    body: z.string().trim().min(1).max(65536).optional(),
    resolved: z.boolean().optional(),
  }),
  'findings.dismiss': z.strictObject({ reason: z.string().min(1).max(1000) }),
  'links.set': z.strictObject({
    login: z.string().min(1).max(100),
    instance: z.url().optional(),
  }),
  'integrations.set': z.strictObject({ enabled: z.boolean() }),
  'integrations.connect': z.strictObject({
    key: z.string().min(3).max(500).optional(),
  }),
  'policy.update_rule': z.strictObject({ mode }),
  'policy.create_rule': z.strictObject({
    id: z
      .string()
      .regex(
        /^[a-z0-9][a-z0-9-]{1,39}$/,
        'Lowercase letters, digits and dashes',
      ),
    name: z.string().trim().min(1).max(100),
    kind: z.enum([
      'required_check',
      'path_approval',
      'max_lines',
      'allowed_paths',
    ]),
    check: z.string().min(1).max(100).optional(),
    paths: z.array(z.string().min(1).max(200)).min(1).max(20).optional(),
    approvals: z.number().int().min(1).max(5).optional(),
    from: z.array(z.string()).max(20).optional(),
    max_lines: z.number().int().min(1).max(100000).optional(),
    mode: mode.optional(),
  }),
  'policy.proposals.create': z.strictObject({
    edits: z
      .array(
        z.discriminatedUnion('op', [
          z.strictObject({
            op: z.literal('set_mode'),
            rule: z.string(),
            mode,
          }),
          z.strictObject({
            op: z.literal('create_rule'),
            id: z
              .string()
              .regex(
                /^[a-z0-9][a-z0-9-]{1,39}$/,
                'Lowercase letters, digits and dashes',
              ),
            name: z.string().trim().min(1).max(100),
            kind: z.enum([
              'required_check',
              'path_approval',
              'max_lines',
              'allowed_paths',
            ]),
            check: z.string().min(1).max(100).optional(),
            paths: z
              .array(z.string().min(1).max(200))
              .min(1)
              .max(20)
              .optional(),
            approvals: z.number().int().min(1).max(5).optional(),
            from: z.array(z.string()).max(20).optional(),
            max_lines: z.number().int().min(1).max(100000).optional(),
            mode: mode.optional(),
          }),
          z.strictObject({ op: z.literal('delete_rule'), rule: z.string() }),
          z.strictObject({
            op: z.literal('add_exception'),
            rule: z.string(),
            who: z.string(),
            reason: z.string().min(1).max(500),
            expires_at: z.iso.datetime(),
          }),
          z.strictObject({
            op: z.literal('remove_exception'),
            exception: z.string(),
          }),
          z.strictObject({
            op: z.literal('set_landing'),
            strategy: z.enum(['squash', 'rebase', 'merge']).optional(),
            fresh_approvals: z.boolean().optional(),
            resolve: z.enum(['author', 'any_reviewer']).optional(),
            verify: z.enum(['before', 'after']).optional(),
            steps: z
              .array(
                z.union([
                  z.strictObject({
                    wait_checks: z.array(z.string().min(1).max(100)).min(1),
                  }),
                  z.strictObject({ run_pipeline: z.string().min(1).max(100) }),
                  z.strictObject({ webhook: z.url().startsWith('https://') }),
                ]),
              )
              .max(20)
              .optional(),
            trust: z
              .strictObject({
                tests: z.boolean().optional(),
                lint: z.boolean().optional(),
                typecheck: z.boolean().optional(),
                coverage: z.number().min(0).max(100).optional(),
                proof: z
                  .union([z.boolean(), z.array(z.enum(PROOF_TOOLS)).min(1)])
                  .optional(),
                vulnerabilities: z.enum(['high', 'any']).optional(),
                signed: z.boolean().optional(),
              })
              .optional()
              .describe(
                '`trust.require`: what a change must show on the tree that lands. Replaces the whole set; `{}` asks for nothing',
              ),
          }),
        ]),
      )
      .min(1)
      .max(50),
  }),
  'policy.add_exception': z.strictObject({
    rule: z.string(),
    who: z.string(),
    reason: z.string().min(1).max(500),
    expires_at: z.iso.datetime(),
  }),
  'notifications.update_preferences': z.strictObject({
    handoff: z.boolean().optional(),
    review: z.boolean().optional(),
    mention: z.boolean().optional(),
    release: z.boolean().optional(),
    ci: z.boolean().optional(),
    issue: z.boolean().optional(),
    import: z.boolean().optional(),
    digest: z.boolean().optional(),
  }),
  'invitations.create': z.strictObject({
    email: z.email().max(254),
    role: z.enum(['owner', 'admin', 'member']),
  }),
}

export type BodyOf<Id extends keyof typeof bodies> = z.output<
  (typeof bodies)[Id]
>

export function checkBody<Id extends keyof typeof bodies>(
  id: Id,
  value: unknown,
):
  | { ok: true; body: BodyOf<Id> }
  | {
      ok: false
      detail: string
      errors: Array<{ pointer: string; code: string; message: string }>
    } {
  const r = bodies[id].safeParse(value)
  if (r.success) return { ok: true, body: r.data as BodyOf<Id> }
  const errors = r.error.issues.map((i) => ({
    pointer: `/body${i.path.map((p) => `/${String(p)}`).join('')}`,
    code: i.code,
    message: i.message,
  }))
  return {
    ok: false,
    detail: `${errors.length} problem${errors.length === 1 ? '' : 's'} with the request.`,
    errors,
  }
}
