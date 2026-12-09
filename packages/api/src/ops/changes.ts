import { settleRunsOn } from '../runs-on'
import { CATEGORIES, readSarif } from '../sarif'
import { CHECK_KINDS, PROOF_TOOLS, qualityOfReport } from '../quality'
import { assertGitRequirements } from '../push-protection'
import { noteSignedLanding } from '../signatures'
import { advanceQueue, tryAutoLand } from '../auto-land'
import { Effect } from 'effect'
import { z } from 'zod'
import { bodies } from '../bodies'
import { Domain, defineOp, reply } from '../registry'
import type { Reply } from '../registry'
import * as S from '../schemas'
import { changeMarkdown } from '../markdown'
import {
  afterOf,
  changeParams,
  expandSchema,
  fp,
  listOf,
  mayInteract,
  pageShape,
  repoParams,
  repoTopic,
} from './common'
import { ApiError, apiError } from '../problem'
import { refreshCodeowners } from '../codeowners-read'
import type { DomainPort } from '../domain/port'
import type { Principal } from '../auth'

const write = {
  auth: 'required' as const,
  pool: 'write' as const,
  safety: 'write' as const,
  dryRun: true,
  idempotent: false,
}
const read = {
  auth: 'optional' as const,
  scopes: ['pulls:read' as const],
  pool: 'read' as const,
  safety: 'read' as const,
  idempotent: true,
}

const expandChange = ['repo', 'findings', 'check_runs']
const states = ['draft', 'open', 'landed', 'abandoned', 'all']
const list = <T extends z.ZodType>(item: T) => S.listOf(item)

export const listChanges = defineOp({
  ...read,
  id: 'changes.list',
  summary: 'Changes in a repository',
  description:
    'Open and draft changes by default, most recently updated first. Each change carries its checks and policy rollups, so one request is enough to show a list with CI and policy state.',
  tags: ['changes'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes',
  params: repoParams,
  query: z.strictObject({
    ...pageShape,
    state: z
      .string()
      .optional()
      .refine((v) => !v || v.split(',').every((s) => states.includes(s)), {
        message: `Use a comma list of: ${states.join(', ')}.`,
      })
      .describe('Comma list. Default: open,draft'),
    author: z.string().optional().describe('Handle of the author'),
    label: z.string().optional().describe('A label name'),
    branch: z
      .string()
      .optional()
      .describe('The branch the change was made from'),
    sort: z
      .enum(['-updated_at', 'updated_at', '-number', 'number'])
      .default('-updated_at'),
    expand: expandSchema(expandChange),
  }),
  response: list(S.Change),
  errors: ['not_found', 'moved', 'cursor_mismatch'],
  shapeable: true,
  waitOn: (p, _q, d) => repoTopic(p, d),
  probe: (ctx, d) =>
    d.changeListVersion(ctx.params.owner, ctx.params.repo, ctx.principal),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const q = ctx.query
      const f = fp(
        'changes.list',
        ctx.params.owner,
        ctx.params.repo,
        q.state,
        q.author,
        q.label,
        q.branch,
        q.sort,
        q.expand,
      )
      const sort = q.sort.replace('-', '') as 'updated_at' | 'number'
      const page = yield* run((d) =>
        d.listChanges(ctx.params.owner, ctx.params.repo, ctx.principal, {
          state: q.state,
          author: q.author,
          label: q.label,
          branch: q.branch,
          sort,
          desc: q.sort.startsWith('-'),
          after: afterOf(q.cursor, f),
          limit: q.limit,
          expand: q.expand ? q.expand.split(',') : [],
        }),
      )
      return listOf(
        page.items as unknown as Array<z.infer<typeof S.Change>>,
        page.next,
        f,
      )
    }),
})

export const getChange = defineOp({
  ...read,
  id: 'changes.get',
  summary: 'One change',
  description:
    'A change is addressed by its number or its id. The object says what you may do next in `actions`. Send If-None-Match to get 304 when nothing changed, and add ?wait=20 to hold the request until it does.',
  tags: ['changes'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes/{number}',
  params: changeParams,
  query: z.strictObject({ expand: expandSchema(expandChange) }),
  response: S.Change,
  errors: ['not_found', 'moved'],
  shapeable: true,
  markdown: changeMarkdown,
  waitOn: (p, _q, d) => repoTopic(p, d),
  probe: (ctx, d) =>
    d.changeVersion(
      ctx.params.owner,
      ctx.params.repo,
      ctx.params.number,
      ctx.principal,
      ctx.query.expand?.split(',') ?? [],
    ),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.getChange(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          ctx.query.expand?.split(',') ?? [],
        ),
      )
    }),
})

/**
 * Where a change from a fork lives in this repository: its commits are copied
 * here, to a branch named after the fork, so reviews, checks and landing work
 * as for any change. The fork's own branch is never touched.
 */
async function forkBranch(
  d: DomainPort,
  at: { owner: string; repo: string },
  p: Principal | null,
  headRepo: string,
  branch: string,
  dry: boolean,
) {
  const [fo = '', fn = ''] = headRepo.split('/')
  const [base, fork] = await Promise.all([
    d.getRepo(at.owner, at.repo, p),
    d.getRepo(fo, fn, p),
  ])
  if (fork.id === base.id)
    throw apiError(
      'invalid_request',
      'head_repo is this repository; leave it out.',
      {
        errors: [
          {
            pointer: '/body/head_repo',
            code: 'same_repo',
            message: 'Leave it out for a branch here.',
          },
        ],
      },
    )
  const [mine, theirs] = await Promise.all([
    d.networkOf(fo, fn, p),
    d.networkOf(at.owner, at.repo, p),
  ])
  if (mine !== theirs)
    throw apiError(
      'invalid_request',
      `${fork.full_name} is not a fork of ${base.full_name}.`,
      {
        errors: [
          {
            pointer: '/body/head_repo',
            code: 'not_a_fork',
            message: 'Name a fork in the same network.',
          },
        ],
      },
    )
  // Only someone who can push to the fork proposes its branches.
  await d.repoAccess(fo, fn, p, 'write')
  const git = d.svc.git
  if (!git.head || !git.syncBranch)
    throw apiError(
      'backend_unavailable',
      'Changes from forks need git storage, which is not set up here.',
    )
  const sha = await git.head(fork.full_name, branch).catch(() => null)
  if (!sha)
    throw apiError('not_found', `${fork.full_name} has no branch ${branch}.`)
  const mirror = `fork/${fork.id}/${branch}`
  if (!dry) {
    const old = await git.head(base.full_name, mirror).catch(() => null)
    await git.syncBranch(fork.full_name, base.full_name, mirror, old, sha)
  }
  return { fork: fork.full_name, mirror, sha }
}

export const createChange = defineOp({
  ...write,
  id: 'changes.create',
  summary: 'Create a change from a branch',
  description:
    'Naturally idempotent: asking again for a branch that already has an open change adds a patch set, or returns the same change when the branch did not move. `Cb-Outcome` says which: created, patch_set_added or unchanged. With `head_repo`, the branch is in a fork: its commits are copied here, reading this repository is enough, and the fork\u2019s branch is never changed or deleted. Pipeline jobs are never given secret values, so a change from a fork cannot reach this repository\u2019s secrets.',
  tags: ['changes'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes',
  params: repoParams,
  scopes: ['pulls:write'],
  idempotent: true,
  body: z.strictObject({
    branch: z.string().min(1),
    head_repo: z
      .string()
      .regex(/^[^/\s]+\/[^/\s]+$/)
      .optional()
      .describe(
        'A fork of this repository (`owner/name`) that `branch` is in. You need to be able to push to the fork, and to read this repository',
      ),
    base: z.string().optional(),
    title: z.string().max(300).optional(),
    description: z.string().max(65536).optional(),
    draft: z.boolean().optional(),
    sha: z
      .string()
      .regex(/^[0-9a-f]{7,40}$/)
      .optional(),
    message: z
      .string()
      .max(65536)
      .optional()
      .describe(
        "The head commit's message. A `Run-Id:` trailer in it names the run that made the commit, when the token is not that run's own",
      ),
    addresses: z
      .array(
        z.strictObject({
          comment: z.string().describe('The `cmt_` id that starts a thread'),
          note: z.string().max(2000).optional(),
        }),
      )
      .max(100)
      .optional()
      .describe(
        'When this adds a patch set: the review threads it answers, marked in the same write',
      ),
  }),
  response: S.Change,
  status: 201,
  errors: ['not_found', 'forbidden', 'invalid_request', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        mayInteract(d, ctx.params.owner, ctx.params.repo, ctx.principal),
      )
      const { head_repo, ...body } = ctx.body
      if (body.branch.startsWith('cobalt/queue/'))
        return yield* Effect.fail(
          apiError(
            'invalid_request',
            `${body.branch} is where the merge queue tests changes together; open a change from your own branch.`,
          ),
        )
      const r = yield* run(async (d) => {
        // Its owners are asked from CODEOWNERS as the default branch has it.
        await refreshCodeowners(
          d,
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
        ).catch(() => null)
        if (!head_repo)
          return d.createChange(
            ctx.params.owner,
            ctx.params.repo,
            ctx.principal,
            {
              ...body,
              dry_run: ctx.dryRun,
            },
          )
        const from = await forkBranch(
          d,
          ctx.params,
          ctx.principal,
          head_repo,
          body.branch,
          ctx.dryRun,
        )
        return d.createChange(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          {
            ...body,
            branch: from.mirror,
            sha: from.sha,
            fromFork: { repo: from.fork, branch: body.branch },
            dry_run: ctx.dryRun,
          },
        )
      })
      return reply(r.change, {
        status: r.outcome === 'created' ? 201 : 200,
        headers: {
          'cb-outcome': r.outcome,
          ...(r.outcome === 'created' ? { location: r.change.url } : {}),
        },
      })
    }),
})

export const approveRuns = defineOp({
  ...write,
  id: 'changes.approve_runs',
  summary: "Let a first-time contributor's change run its pipelines",
  description:
    "A change from a fork by someone with no write access and no landed change here waits before its pipelines run, under the `fork-first-time` rule (on by default; turn it off in the repository's rules). Someone with write access approves once; the runs that waited start, and later patch sets run without asking. Written to the audit log.",
  tags: ['changes'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/runs/approve',
  params: changeParams,
  scopes: ['pulls:write'],
  idempotent: true,
  response: S.Change,
  errors: ['not_found', 'forbidden', 'invalid_state', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.approveRuns(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal!,
          ctx.dryRun,
        ),
      )
    }),
})

export const updateChange = defineOp({
  ...write,
  id: 'changes.update',
  summary: 'Edit title, description or labels',
  description:
    'Send If-Match with the ETag you read to avoid overwriting someone else’s edit.',
  tags: ['changes'],
  method: 'PATCH',
  path: '/repos/{owner}/{repo}/changes/{number}',
  params: changeParams,
  scopes: ['pulls:write'],
  idempotent: true,
  ifMatch: true,
  body: z.strictObject({
    title: z.string().min(1).max(300).optional(),
    description: z.string().max(65536).optional(),
    labels: z.array(z.string().max(50)).max(50).optional(),
  }),
  response: S.Change,
  errors: ['not_found', 'forbidden', 'version_mismatch', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const out = await d.updateChange(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          ctx.body,
          ctx.ifMatch,
          ctx.dryRun,
        )
        if (!ctx.dryRun)
          await tryAutoLand(
            d,
            ctx.params.owner,
            ctx.params.repo,
            ctx.params.number,
          )
        return out
      })
    }),
})

export const listPatchSets = defineOp({
  ...read,
  id: 'patch_sets.list',
  summary: 'Patch sets of a change, oldest first',
  tags: ['changes'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes/{number}/patch-sets',
  params: changeParams,
  response: S.listOf(S.PatchSet),
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run((d) =>
        d.listPatchSets(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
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

export const getPatchSet = defineOp({
  ...read,
  id: 'patch_sets.get',
  summary: 'One patch set',
  tags: ['changes'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes/{number}/patch-sets/{patchSet}',
  params: changeParams.extend({
    patchSet: z.coerce.number().int().min(1).describe('Patch set number'),
  }),
  response: S.PatchSet,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.getPatchSet(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.params.patchSet,
          ctx.principal,
        ),
      )
    }),
})

export const createPatchSet = defineOp({
  ...write,
  id: 'patch_sets.create',
  summary: 'Add a patch set',
  description:
    '`kind: rebase` says the code did not change, so approvals and evidence carry over. `kind: update` says it did, so earlier approvals stop counting for the new head.',
  tags: ['changes'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/patch-sets',
  params: changeParams,
  scopes: ['pulls:write'],
  body: z.strictObject({
    sha: z
      .string()
      .regex(/^[0-9a-f]{7,40}$/)
      .optional()
      .describe('The commit. Required unless `files` is sent'),
    kind: z.enum(['update', 'rebase']).default('update'),
    note: z.string().max(500).optional(),
    files: z
      .record(z.string().max(500), z.string().max(1_000_000).nullable())
      .optional()
      .describe(
        'Edited files, whole, by path; null deletes. Only files the change already touches. The patch set is the head with these on top, and its commit id is a hash of the result',
      ),
    addresses: z
      .array(
        z.strictObject({
          comment: z.string().describe('The `cmt_` id that starts a thread'),
          note: z.string().max(2000).optional().describe('What changed'),
        }),
      )
      .max(100)
      .optional()
      .describe(
        'Review threads this patch set answers. They are marked addressed in the same write and their authors are told; they stay open until someone resolves them',
      ),
  }),
  response: S.PatchSet,
  status: 201,
  errors: [
    'not_found',
    'forbidden',
    'invalid_state',
    'moved',
    'invalid_request',
  ],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const ps = yield* run(async (d) => {
        const out = await d.addPatchSet(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        )
        if (!ctx.dryRun)
          await tryAutoLand(
            d,
            ctx.params.owner,
            ctx.params.repo,
            ctx.params.number,
          )
        return out
      })
      return reply(ps, { status: 201, headers: { location: ps.url } })
    }),
})

export const patchSetFiles = defineOp({
  ...read,
  id: 'patch_sets.files',
  summary: 'The files of a patch set, whole',
  description:
    'Every file the change touches, on the base and at this patch set, to draw a diff from or edit. `available` is false when the change came without its files.',
  tags: ['changes'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes/{number}/patch-sets/{patchSet}/files',
  params: changeParams.extend({
    patchSet: z.coerce.number().int().min(1).describe('Patch set number'),
  }),
  pool: 'heavy',
  response: S.PatchSetFiles,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.getPatchSetFiles(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.params.patchSet,
          ctx.principal,
        ),
      )
    }),
})

export const comparePatchSets = defineOp({
  ...read,
  id: 'patch_sets.compare',
  summary: 'What changed between two patch sets',
  description:
    'The files that differ between patch sets, so a reviewer who read patch set 2 reads only what is new in 3. Unchanged files are counted, not listed.',
  tags: ['changes'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes/{number}/compare',
  params: changeParams,
  pool: 'heavy',
  cost: 2,
  query: z.strictObject({
    from: z.coerce
      .number()
      .int()
      .min(1)
      .describe('Patch set number to compare from'),
    to: z.coerce
      .number()
      .int()
      .min(1)
      .describe('Patch set number to compare to'),
  }),
  response: S.PatchSetComparison,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.comparePatchSets(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.query.from,
          ctx.query.to,
          ctx.principal,
        ),
      )
    }),
})

export const createReview = defineOp({
  ...write,
  id: 'reviews.create',
  summary: 'Approve, comment or ask for changes',
  description:
    'An approval is tied to a patch set and says whether it still holds for the head. Approving your own change is refused with forbidden, whatever tool sends it.',
  tags: ['changes'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/reviews',
  params: changeParams,
  scopes: ['pulls:comment'],
  body: z.strictObject({
    state: z.enum(['approved', 'commented', 'changes']),
    body: z.string().max(65536).optional(),
    patch_set: z.number().int().min(1).optional(),
  }),
  response: S.Review,
  status: 201,
  errors: ['not_found', 'forbidden', 'invalid_state', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        mayInteract(d, ctx.params.owner, ctx.params.repo, ctx.principal),
      )
      const r = yield* run(async (d) => {
        const out = await d.review(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        )
        if (!ctx.dryRun)
          await tryAutoLand(
            d,
            ctx.params.owner,
            ctx.params.repo,
            ctx.params.number,
          )
        return out
      })
      return reply(r, { status: 201 })
    }),
})

export const listFindings = defineOp({
  ...read,
  id: 'findings.list',
  summary: 'Findings left by reviewers',
  tags: ['changes'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes/{number}/findings',
  params: changeParams,
  query: z.strictObject({
    state: z.enum(['open', 'resolved', 'dismissed', 'all']).default('all'),
  }),
  response: S.listOf(S.Finding),
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run((d) =>
        d.listFindings(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          ctx.query.state,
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

export const importSarif = defineOp({
  ...write,
  id: 'findings.import_sarif',
  summary: "Turn a scanner's SARIF into findings",
  description:
    'Any scanner that writes SARIF 2.1.0 (CodeQL, Semgrep, Bandit, gosec, ESLint, Trivy and more), run in a pipeline or anywhere: each result in a file the change touches becomes a finding on its newest patch set, with the tool, the rule (a CWE when the rule names one), a severity (`security-severity` 7 and up, or level `error`, is high; 4 and up, or `warning`, medium; the rest low) and the fix the scanner describes as a prompt. Security rules get the category `security`. A result already open on the same file, line and rule is not raised again. An open high finding holds the change back, like any other. At most 200 results.',
  tags: ['changes'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/findings/sarif',
  params: changeParams,
  scopes: ['pulls:comment'],
  idempotent: false,
  body: z.strictObject({
    sarif: z
      .record(z.string(), z.unknown())
      .describe('The SARIF log, as the scanner wrote it'),
  }),
  response: S.SarifImport,
  status: 201,
  errors: [
    'not_found',
    'forbidden',
    'invalid_state',
    'invalid_request',
    'moved',
  ],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const out = yield* run(async (d) => {
        const { owner, repo, number } = ctx.params
        const scan = readSarif(ctx.body.sarif)
        const skipped = scan.skipped.map((reason) => ({
          file: null as string | null,
          line: null as number | null,
          reason,
        }))
        const open = (
          await d.listFindings(owner, repo, number, ctx.principal, 'open')
        ).map((f) => `${f.file}\u0000${f.line}\u0000${f.rule ?? f.title}`)
        const seen = new Set(open)
        const raised = []
        for (const f of scan.findings.slice(0, 200)) {
          const key = `${f.file}\u0000${f.line}\u0000${f.rule ?? f.title}`
          if (seen.has(key)) {
            skipped.push({
              file: f.file,
              line: f.line,
              reason: 'Already open.',
            })
            continue
          }
          try {
            raised.push(
              await d.raiseFinding(
                owner,
                repo,
                number,
                ctx.principal,
                {
                  severity: f.severity,
                  file: f.file,
                  line: f.line,
                  title: f.title,
                  body: f.body,
                  ...(f.prompt ? { prompt: f.prompt } : {}),
                  category: f.category,
                  ...(f.rule ? { rule: f.rule } : {}),
                  tool: f.tool,
                },
                ctx.dryRun,
              ),
            )
            seen.add(key)
          } catch (e) {
            const code = (e as { code?: string }).code
            if (code !== 'invalid_request') throw e
            skipped.push({
              file: f.file,
              line: f.line,
              reason: 'Not a file this change touches.',
            })
          }
        }
        return {
          object: 'sarif_import' as const,
          raised,
          skipped: [
            ...skipped,
            ...(scan.findings.length > 200
              ? [
                  {
                    file: null,
                    line: null,
                    reason: `${scan.findings.length - 200} more results were not read: at most 200.`,
                  },
                ]
              : []),
          ],
        }
      })
      return reply(out, { status: ctx.dryRun ? 200 : 201 })
    }),
})

const findingParams = changeParams.extend({
  finding: z
    .string()
    .describe('The finding `fnd_` id, or its label such as F-2'),
})

export const raiseFinding = defineOp({
  ...write,
  id: 'findings.create',
  summary: 'Raise a finding on a line',
  description:
    'For a reviewer, person or bot: a problem on a line of the newest patch set, with an optional suggestion to apply in one step and the same fix as a prompt for an agent. It gets the next label (F-1, F-2, …). An open high finding holds the change back. Automations listening for `finding.raised` wake up. Send an `Idempotency-Key` to retry safely.',
  tags: ['changes'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/findings',
  params: changeParams,
  scopes: ['pulls:comment'],
  body: z.strictObject({
    severity: z.enum(['high', 'medium', 'low']),
    file: z.string().min(1).max(1000),
    line: z.number().int().min(1),
    title: z.string().trim().min(1).max(200),
    body: z.string().max(65536).optional(),
    suggestion: z
      .strictObject({
        summary: z.string().max(200),
        file: z.string(),
        replace: z.array(z.string()).max(500),
        after: z.string().nullable().default(null),
        lines: z.array(z.string()).max(500),
      })
      .optional(),
    prompt: z.string().max(10000).optional(),
    category: z.enum(CATEGORIES).optional(),
    rule: z.string().trim().min(1).max(200).optional(),
    tool: z.string().trim().min(1).max(100).optional(),
  }),
  response: S.Finding,
  status: 201,
  errors: ['not_found', 'forbidden', 'invalid_state', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const f = yield* run((d) =>
        d.raiseFinding(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
      return reply(f, { status: ctx.dryRun ? 200 : 201 })
    }),
})

export const resolveFinding = defineOp({
  ...write,
  id: 'findings.resolve',
  summary: 'Mark a finding resolved',
  tags: ['changes'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/findings/{finding}/resolve',
  params: findingParams,
  scopes: ['pulls:comment'],
  idempotent: true,
  response: S.Finding,
  errors: ['not_found', 'forbidden', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const out = await d.setFinding(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.params.finding,
          ctx.principal,
          'resolved',
          null,
          ctx.dryRun,
        )
        if (!ctx.dryRun)
          await tryAutoLand(
            d,
            ctx.params.owner,
            ctx.params.repo,
            ctx.params.number,
          )
        return out
      })
    }),
})

export const dismissFinding = defineOp({
  ...write,
  id: 'findings.dismiss',
  summary: 'Dismiss a finding with a reason',
  tags: ['changes'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/findings/{finding}/dismiss',
  params: findingParams,
  scopes: ['pulls:comment'],
  idempotent: true,
  body: bodies['findings.dismiss'],
  response: S.Finding,
  errors: ['not_found', 'forbidden', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const out = await d.setFinding(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.params.finding,
          ctx.principal,
          'dismissed',
          ctx.body.reason,
          ctx.dryRun,
        )
        if (!ctx.dryRun)
          await tryAutoLand(
            d,
            ctx.params.owner,
            ctx.params.repo,
            ctx.params.number,
          )
        return out
      })
    }),
})

export const listChecks = defineOp({
  ...read,
  id: 'checks.list',
  summary: 'Check runs reported on a change',
  tags: ['changes', 'ci'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes/{number}/checks',
  params: changeParams,
  response: S.listOf(S.CheckRun),
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run((d) =>
        d.listChecks(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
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

export const reportCheck = defineOp({
  ...write,
  id: 'checks.report',
  summary: 'Report a check run',
  description:
    'CI and runners report here with the `tree` they ran on. The same `key` on the same tree updates one run; `Cb-Outcome` says created, updated or unchanged. A result for an older tree is stored but does not count for the head.',
  tags: ['changes', 'ci'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/checks',
  params: changeParams,
  scopes: ['pulls:write'],
  idempotent: true,
  body: z.strictObject({
    key: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/),
    state: z.enum(['pending', 'pass', 'fail']),
    tree: z.string().regex(/^[0-9a-f]{7,40}$/),
    name: z.string().max(200).optional(),
    details_url: z
      .url()
      .refine((v) => /^https?:\/\//i.test(v), {
        message: 'Use an http or https URL.',
      })
      .optional(),
    cases: z
      .array(S.TestCase)
      .max(5000)
      .optional()
      .describe('Test results case by case, to show beside the check'),
    kind: z
      .enum(CHECK_KINDS)
      .optional()
      .describe(
        'What it checks. Left out, it is read from the key and name. `trust.require` in the policy file counts checks by kind',
      ),
    coverage: z
      .number()
      .min(0)
      .max(100)
      .optional()
      .describe('Percent of lines covered (kind coverage)'),
    proof: z
      .strictObject({
        tool: z.enum(PROOF_TOOLS),
        properties: z.number().int().min(0).optional(),
        proved: z.number().int().min(0).optional(),
        evidence: z
          .string()
          .regex(/^upl_[0-9a-z]+$/)
          .optional()
          .describe('An evidence upload with the proof log or certificate'),
      })
      .optional()
      .describe(
        'For kind proof: the prover and what it proved. No proof is checked here; the prover ran in your pipeline',
      ),
  }),
  response: S.CheckRun,
  status: 201,
  errors: ['not_found', 'forbidden', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const r = yield* run(async (d) => {
        const { kind, coverage, proof, ...rest } = ctx.body
        const quality = qualityOfReport({ kind, coverage, proof })
        const out = await d.reportCheck(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          { ...rest, ...(quality ? { quality } : {}) },
          ctx.dryRun,
        )
        if (!ctx.dryRun)
          await tryAutoLand(
            d,
            ctx.params.owner,
            ctx.params.repo,
            ctx.params.number,
          )
        return out
      })
      return reply(r.check, {
        status: r.outcome === 'created' ? 201 : 200,
        headers: { 'cb-outcome': r.outcome },
      })
    }),
})

export const getPolicy = defineOp({
  ...read,
  id: 'policy.get',
  summary: 'Each policy requirement for a change',
  description:
    'Every requirement, its state, and what would satisfy it. The same answer as `cb policy explain`.',
  tags: ['policy'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes/{number}/policy',
  params: changeParams,
  response: S.PolicyEvaluation,
  errors: ['not_found', 'moved'],
  waitOn: (p, _q, d) => repoTopic(p, d),
  probe: (ctx, d) =>
    d.changeVersion(
      ctx.params.owner,
      ctx.params.repo,
      String(ctx.params.number),
      ctx.principal,
    ),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.policy(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
        ),
      )
    }),
})

export const simulatePolicy = defineOp({
  ...read,
  id: 'policy.simulate',
  summary: 'Ask what policy would say if something were true',
  description:
    'Plan before acting: “if hollis approves and ci/test passes, can this land?” Nothing is written. `assumed` in the answer repeats what was assumed.',
  tags: ['policy', 'agents'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/policy/simulate',
  params: changeParams,
  auth: 'required',
  scopes: ['pulls:read'],
  body: z.strictObject({
    approve: z.array(z.string()).max(20).optional(),
    checks: z
      .record(z.string(), z.enum(['pending', 'pass', 'fail']))
      .optional(),
    resolve: z.array(z.string()).max(100).optional(),
  }),
  response: S.PolicyEvaluation,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.policy(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          ctx.body,
        ),
      )
    }),
})

export const landChange = defineOp({
  ...write,
  id: 'changes.land',
  summary: 'Land a change',
  description:
    'Lands exactly the tree you name. If the change moved, it is stale_head. If policy blocks, it is policy_blocked with every requirement; `retryable` is true only when nothing has failed and the rest is waiting. When the policy file has landing steps after the change lands, it answers `202` with the operation that lands it and runs them.',
  tags: ['changes'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/land',
  params: changeParams,
  scopes: ['pulls:merge'],
  safety: 'destructive',
  body: z.strictObject({ expected_tree: z.string().regex(/^[0-9a-f]{7,40}$/) }),
  response: S.Change,
  accepted: {
    response: S.Operation,
    description:
      'When the policy file has landing steps after the change lands (`run_pipeline`, `webhook`): the operation that lands it and runs them, one step at a time. Poll its `url`',
  },
  errors: [
    'not_found',
    'forbidden',
    'stale_head',
    'stale_base',
    'policy_blocked',
    'parent_not_landed',
    'invalid_state',
    'moved',
  ],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const out = yield* run(async (d) => {
        const attempt = async () => {
          const seq = await assertGitRequirements(
            d,
            ctx.params.owner,
            ctx.params.repo,
            ctx.params.number,
            ctx.principal,
          )
          return d.land(
            ctx.params.owner,
            ctx.params.repo,
            ctx.params.number,
            ctx.principal,
            ctx.body,
            ctx.dryRun,
            seq,
          )
        }
        return attempt().catch((e: unknown) => {
          if (e instanceof ApiError && e.code === 'stale_base') return attempt()
          throw e
        })
      })
      if (!ctx.dryRun && !('operation' in out))
        yield* run((d) =>
          noteSignedLanding(d, `${ctx.params.owner}/${ctx.params.repo}`, {
            number: out.number,
            base: out.base,
            sha: out.head.sha,
          }),
        )
      if (!ctx.dryRun) yield* run((d) => settleRunsOn(d))
      // Landed by hand: the queue of its base moves on.
      if (!ctx.dryRun && !('operation' in out))
        yield* run((d) =>
          advanceQueue(d, ctx.params.owner, ctx.params.repo, ctx.params.number),
        )
      if (!('operation' in out)) return out
      return reply(out.operation, {
        status: 202,
        headers: { location: out.operation.url },
      }) as unknown as Reply<never>
    }),
})

const transitionOp = (
  action: 'ready' | 'abandon' | 'restore',
  summary: string,
  safety: 'write' | 'destructive',
) =>
  defineOp({
    ...write,
    id: `changes.${action === 'ready' ? 'mark_ready' : action}`,
    summary,
    tags: ['changes'],
    method: 'POST',
    path: `/repos/{owner}/{repo}/changes/{number}/${action === 'ready' ? 'ready' : action}`,
    params: changeParams,
    scopes: ['pulls:write'],
    safety,
    idempotent: false,
    response: S.Change,
    errors: ['not_found', 'forbidden', 'invalid_state', 'moved'],
    handler: (ctx) =>
      Effect.gen(function* () {
        const { run } = yield* Domain
        return yield* run(async (d) => {
          const out = await d.transition(
            ctx.params.owner,
            ctx.params.repo,
            ctx.params.number,
            ctx.principal,
            action,
            ctx.dryRun,
          )
          if (!ctx.dryRun)
            await tryAutoLand(
              d,
              ctx.params.owner,
              ctx.params.repo,
              ctx.params.number,
            )
          return out
        })
      }),
  })

export const markReady = transitionOp(
  'ready',
  'Take a draft out of draft',
  'write',
)
export const abandonChange = transitionOp(
  'abandon',
  'Abandon a change',
  'destructive',
)
export const restoreChange = transitionOp(
  'restore',
  'Reopen an abandoned change',
  'write',
)

export const landStack = defineOp({
  ...write,
  id: 'stacks.land',
  summary: 'Land a stack, bottom first',
  description:
    'Returns 202 and an operation. Children are rebased onto what landed and keep their approvals because their trees do not change. Send the tree you expect for each change, by number.',
  tags: ['changes'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/stacks/{stack}/land',
  params: repoParams.extend({
    stack: z
      .string()
      .describe('The stack `stk_` id, from the `stack` member of a change'),
  }),
  scopes: ['pulls:merge'],
  safety: 'destructive',
  mayBeAsync: true,
  body: z.strictObject({ expected_trees: z.record(z.string(), z.string()) }),
  response: S.Operation,
  status: 202,
  errors: [
    'not_found',
    'forbidden',
    'stale_head',
    'parent_not_landed',
    'policy_blocked',
    'invalid_state',
    'invalid_request',
    'moved',
  ],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run(async (d) => {
        for (const n of Object.keys(ctx.body.expected_trees))
          await assertGitRequirements(
            d,
            ctx.params.owner,
            ctx.params.repo,
            n,
            ctx.principal,
          )
      })
      const op = yield* run((d) =>
        d.landStack(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.stack,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
      return reply(op, {
        status: 202,
        headers: { location: op.url, 'retry-after': '1' },
      })
    }),
})

const reviewCommentParams = changeParams.extend({
  comment: z.string().describe('The comment `cmt_` id'),
})

export const listReviewComments = defineOp({
  ...read,
  id: 'change_comments.list',
  summary: 'Review comments on a change',
  description:
    'Oldest first: comments on a line, on a file and on the whole change, with replies after the comment that starts their thread. `unresolved=true` keeps the threads still open.',
  tags: ['changes'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes/{number}/comments',
  params: changeParams,
  query: z.strictObject({
    file: z.string().optional().describe('Only comments on this file'),
    unresolved: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional()
      .describe('Only threads that are still open'),
  }),
  response: S.listOf(S.ChangeComment),
  errors: ['not_found', 'moved'],
  waitOn: (p, _q, d) => repoTopic(p, d),
  probe: (ctx, d) =>
    d.reviewCommentsVersion(
      ctx.params.owner,
      ctx.params.repo,
      ctx.params.number,
      ctx.principal,
    ),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run((d) =>
        d.listReviewComments(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          ctx.query,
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

export const createReviewComment = defineOp({
  ...write,
  id: 'change_comments.create',
  summary: 'Comment on a line, a file or a change',
  description:
    'Give `file` and `line` for a line, `file` alone for a file, neither for the whole change; it is written against `patch_set`, the newest by default. `reply_to` answers a comment in its thread and takes its place, and reopens the thread if it was settled. Anyone who can read the repository may comment. Not idempotent by nature: send an `Idempotency-Key` to retry safely.',
  tags: ['changes'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/comments',
  scopes: ['pulls:write'],
  params: changeParams,
  body: bodies['change_comments.create'],
  response: S.ChangeComment,
  status: 201,
  errors: ['forbidden', 'not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        mayInteract(d, ctx.params.owner, ctx.params.repo, ctx.principal),
      )
      const c = yield* run((d) =>
        d.createReviewComment(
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

export const addressReviewComment = defineOp({
  ...write,
  idempotent: true,
  id: 'change_comments.address',
  summary: 'Say which patch set answers a review thread',
  description:
    "Links a fix to the comment it answers. The thread's author is told, and the change page can show what changed in that comment's file between the patch set it was written on and the fix. It does not resolve the thread. Send `addresses` with a new patch set to push a fix and mark its threads in one write.",
  tags: ['changes'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/comments/{comment}/address',
  scopes: ['pulls:write'],
  params: reviewCommentParams,
  body: z.strictObject({
    patch_set: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe('The patch set with the fix. Default: the newest'),
    note: z.string().max(2000).optional().describe('What changed'),
  }),
  response: S.ChangeComment,
  errors: ['not_found', 'forbidden', 'invalid_request', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.addressReviewComment(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.params.comment,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
    }),
})

export const updateReviewComment = defineOp({
  ...write,
  idempotent: true,
  id: 'change_comments.update',
  summary: 'Edit a review comment, or settle its thread',
  description:
    "`body` is its author's to change. `resolved` goes on the comment that starts a thread, from the person who started it, the change's author or anyone who can change the repository.",
  tags: ['changes'],
  method: 'PATCH',
  path: '/repos/{owner}/{repo}/changes/{number}/comments/{comment}',
  scopes: ['pulls:write'],
  params: reviewCommentParams,
  body: bodies['change_comments.update'],
  response: S.ChangeComment,
  errors: ['not_found', 'forbidden', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.updateReviewComment(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.params.comment,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
    }),
})

export const deleteReviewComment = defineOp({
  ...write,
  idempotent: true,
  safety: 'destructive',
  id: 'change_comments.delete',
  summary: 'Delete a review comment',
  description:
    'Its author, or anyone who can change the repository. Deleting the comment that starts a thread deletes its replies.',
  tags: ['changes'],
  method: 'DELETE',
  path: '/repos/{owner}/{repo}/changes/{number}/comments/{comment}',
  scopes: ['pulls:write'],
  params: reviewCommentParams,
  response: z.null(),
  status: 204,
  errors: ['not_found', 'forbidden', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        d.deleteReviewComment(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.params.comment,
          ctx.principal,
          ctx.dryRun,
        ),
      )
      return reply(null, { status: 204 })
    }),
})

export const getGuide = defineOp({
  ...read,
  id: 'changes.guide.get',
  summary: "A change's guide",
  description:
    'What the change does and the order to read its files in, each with why and how risky. `current` is false when it was written for an older patch set.',
  tags: ['changes'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes/{number}/guide',
  params: changeParams,
  response: S.ChangeGuide,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.getGuide(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
        ),
      )
    }),
})

export const putGuide = defineOp({
  ...write,
  idempotent: true,
  id: 'changes.guide.put',
  summary: 'Write the guide for a change',
  description:
    "For the agent or person who knows the change best: a summary and every file worth reading, in order, with why and how risky. It replaces the guide there was, and says which run wrote it when a run token wrote it. The change page's files follow its order.",
  tags: ['changes'],
  method: 'PUT',
  path: '/repos/{owner}/{repo}/changes/{number}/guide',
  scopes: ['pulls:write'],
  params: changeParams,
  body: bodies['changes.guide.put'],
  response: S.ChangeGuide,
  errors: ['not_found', 'forbidden', 'invalid_request', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.putGuide(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
    }),
})

const seenBase = {
  auth: 'required' as const,
  scopes: ['pulls:read' as const],
  tags: ['changes'],
  params: changeParams,
  response: S.ChangeSeen,
}

export const getSeen = defineOp({
  ...seenBase,
  id: 'changes.seen.get',
  summary: 'Which files of a change you have seen',
  description:
    'Yours alone. A file counts as seen while it is the same as when you marked it; a newer patch set that changes it says `changed_since` instead.',
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes/{number}/seen',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const out = yield* run((d) =>
        d.changeSeen(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal!,
        ),
      )
      return reply(out, { headers: { 'cache-control': 'private, no-store' } })
    }),
})

export const putSeen = defineOp({
  ...seenBase,
  id: 'changes.seen.put',
  summary: 'Mark files of a change as seen',
  description:
    'For a reviewer working through a change file by file, and for an agent or the CLI keeping track the same way. The mark is yours alone and changes nothing anyone else sees. It holds for the files as they are at the newest patch set.',
  method: 'PUT',
  path: '/repos/{owner}/{repo}/changes/{number}/seen',
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  body: bodies['changes.seen.put'],
  errors: ['not_found', 'invalid_request', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.setSeen(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal!,
          ctx.body,
          ctx.dryRun,
        ),
      )
    }),
})

export const changeOps = [
  approveRuns,
  getGuide,
  putGuide,
  getSeen,
  putSeen,
  patchSetFiles,
  listChanges,
  getChange,
  createChange,
  updateChange,
  listPatchSets,
  getPatchSet,
  createPatchSet,
  comparePatchSets,
  createReview,
  listReviewComments,
  createReviewComment,
  addressReviewComment,
  updateReviewComment,
  deleteReviewComment,
  listFindings,
  raiseFinding,
  importSarif,
  resolveFinding,
  dismissFinding,
  listChecks,
  reportCheck,
  getPolicy,
  simulatePolicy,
  landChange,
  markReady,
  abandonChange,
  restoreChange,
  landStack,
]
