import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp } from '../registry'
import * as S from '../schemas'
import { apiError } from '../problem'
import { assertForkable } from '../forks'
import { refVisible } from '../visible'
import {
  afterOf,
  createdRepo,
  fp,
  listOf,
  pageShape,
  repoParams,
} from './common'

const forkRepo = defineOp({
  id: 'repos.fork',
  summary: 'Fork a repository',
  description:
    'A copy of every branch and tag you can read, its history and its default branch, in an account you manage. A private repository forks only as private; a public one either way. The fork is yours: its parent cannot delete it, and its storage counts against your account. Asking again for the same fork returns it with `Cb-Outcome: unchanged`.',
  tags: ['repositories'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/forks',
  params: repoParams,
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  body: z.strictObject({
    owner: z
      .string()
      .optional()
      .describe('Account handle. Default: the account you act as'),
    name: S.repoName.optional().describe("Default: the parent's name"),
    visibility: z
      .enum(['public', 'private'])
      .optional()
      .describe("Default: the parent's"),
  }),
  response: S.Repo,
  status: 201,
  errors: [
    'not_found',
    'forbidden',
    'invalid_request',
    'invalid_state',
    'plan_required',
    'moved',
  ],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const r = yield* run(async (d) => {
        const parent = await d.getRepo(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
        )
        return d.createRepo(
          ctx.principal!,
          {
            ...(ctx.body.owner ? { owner: ctx.body.owner } : {}),
            name: ctx.body.name ?? parent.name,
            visibility: ctx.body.visibility ?? parent.visibility,
            forkOf: parent.full_name,
          },
          ctx.dryRun,
        )
      })
      return createdRepo(r)
    }),
})

const listForks = defineOp({
  id: 'repos.forks.list',
  summary: 'Forks of a repository',
  description: 'Newest first. Only forks you can read are listed.',
  tags: ['repositories'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/forks',
  params: repoParams,
  auth: 'optional',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  query: z.strictObject({ ...pageShape }),
  response: S.listOf(S.Repo),
  errors: ['not_found', 'cursor_mismatch', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const f = fp('repos.forks.list', ctx.params.owner, ctx.params.repo)
      const page = yield* run((d) =>
        d.listForks(ctx.params.owner, ctx.params.repo, ctx.principal, {
          after: afterOf(ctx.query.cursor, f),
          limit: ctx.query.limit,
        }),
      )
      return listOf(page.items, page.next, f)
    }),
})

const syncFork = defineOp({
  id: 'repos.forks.sync',
  summary: "Bring a fork's branch up to its parent's",
  description:
    "Moves the fork's branch to where the parent's branch of the same name is, when that is a fast-forward. Default: the parent's default branch. A fork with commits its parent does not have is refused with `invalid_state`: bring them into the parent with a change, or reset the branch.",
  tags: ['repositories'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/fork/sync',
  params: repoParams,
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  body: z.strictObject({
    branch: z.string().min(1).max(250).optional(),
  }),
  response: S.ForkSync,
  errors: ['not_found', 'forbidden', 'invalid_state', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const { owner, repo } = ctx.params
        const p = ctx.principal!
        const parent = await d.forkParent(owner, repo, p)
        if (!parent)
          throw apiError(
            'invalid_state',
            `${owner}/${repo} is not a fork, or its parent is gone.`,
          )
        const fork = (await d.getRepo(owner, repo, p)).full_name
        const branch = ctx.body.branch ?? parent.defaultBranch
        const [parentOwner = '', parentName = ''] = parent.full.split('/')
        const closed = (await d.accessView(parentOwner, parentName, p)).private
        assertForkable(parent.full, closed)
        if (!refVisible(closed, `refs/heads/${branch}`))
          throw apiError('not_found', `${parent.full} has no branch ${branch}.`)
        const git = d.svc.git
        if (!git.head || !git.syncBranch)
          throw apiError(
            'backend_unavailable',
            'Syncing needs git storage, which is not set up here.',
          )
        const [theirs, mine] = await Promise.all([
          git.head(parent.full, branch).catch(() => null),
          git.head(fork, branch).catch(() => null),
        ])
        if (!theirs)
          throw apiError('not_found', `${parent.full} has no branch ${branch}.`)
        const shown = (outcome: 'updated' | 'unchanged') => ({
          object: 'fork_sync' as const,
          branch,
          parent: parent.full,
          before: mine,
          after: outcome === 'updated' ? theirs : mine,
          outcome,
        })
        if (mine === theirs) return shown('unchanged')
        if (mine) {
          const base = await git
            .compare(parent.full, mine, theirs)
            .then((c) => c.mergeBase)
            .catch(() => null)
          if (base !== mine)
            throw apiError(
              'invalid_state',
              `${fork}'s ${branch} has commits ${parent.full} does not.`,
              {
                hint: 'Open a change with them into the parent, or reset the branch to the parent before syncing.',
              },
            )
        }
        if (ctx.dryRun) return shown('updated')
        await git.syncBranch(parent.full, fork, branch, mine, theirs)
        await d.recordPushes?.(
          { full: fork, storeId: git.storeOf?.(fork) ?? '', by: p.handle },
          [
            {
              ref: `refs/heads/${branch}`,
              before: mine ?? '0'.repeat(40),
              after: theirs,
            },
          ],
        )
        return shown('updated')
      })
    }),
})

const detachFork = defineOp({
  id: 'repos.detach',
  summary: 'Stop being a fork',
  description:
    'The repository keeps its history and stands alone: it no longer has a parent, and forks made from it now start their own network with it at the root. Admins only.',
  tags: ['repositories'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/fork/detach',
  params: repoParams,
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'destructive',
  idempotent: false,
  dryRun: true,
  response: S.Repo,
  errors: ['not_found', 'forbidden', 'invalid_state', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.detachFork(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal!,
          ctx.dryRun,
        ),
      )
    }),
})

export const forkOps = [forkRepo, listForks, syncFork, detachFork]
