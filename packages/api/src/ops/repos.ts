import { refreshCodeowners } from '../codeowners-read'
import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { bodies } from '../bodies'
import { contextMarkdown } from '../markdown'
import { ApiError, apiError } from '../problem'
import { afterOf, fp, listOf, pageShape, repoParams, repoTopic } from './common'
import { groupAuthors, loginsOf, mergeByHandle } from '../contributors'

const common = {
  auth: 'optional' as const,
  pool: 'read' as const,
  safety: 'read' as const,
  idempotent: true,
}

export const listAccounts = defineOp({
  ...common,
  id: 'accounts.list',
  summary: 'Every account you can act as',
  description:
    'Yourself and each organization you belong to, with your role in each. Send Cb-Account to act as one of them.',
  tags: ['accounts'],
  method: 'GET',
  path: '/accounts',
  auth: 'required',
  response: z.strictObject({
    object: z.literal('list'),
    data: z.array(S.Account),
    has_more: z.literal(false),
    next_cursor: z.null(),
  }),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run((d) => d.listAccounts(ctx.principal!))
      return {
        object: 'list' as const,
        data,
        has_more: false as const,
        next_cursor: null,
      }
    }),
})

export const getAccount = defineOp({
  ...common,
  id: 'accounts.get',
  summary: 'One account',
  tags: ['accounts'],
  method: 'GET',
  path: '/accounts/{handle}',
  params: z.object({ handle: z.string().describe('Account handle') }),
  response: S.Account,
  errors: ['not_found'],
  shapeable: true,
  probe: (ctx, d) => d.accountVersion(ctx.params.handle),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) => d.getAccount(ctx.params.handle, ctx.principal))
    }),
})

export const listRepos = defineOp({
  ...common,
  id: 'repos.list',
  summary: 'Repositories you can see',
  scopes: ['repo:read'],
  tags: ['repositories'],
  method: 'GET',
  path: '/repos',
  query: z.strictObject({
    ...pageShape,
    owner: z.string().optional().describe('Only repositories of this account'),
  }),
  response: S.listOf(S.Repo),
  errors: ['cursor_mismatch'],
  shapeable: true,
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const f = fp('repos.list', ctx.query.owner)
      const page = yield* run((d) =>
        d.listRepos(ctx.principal, {
          owner: ctx.query.owner,
          after: afterOf(ctx.query.cursor, f),
          limit: ctx.query.limit,
        }),
      )
      return listOf(page.items, page.next, f)
    }),
})

export const getRepo = defineOp({
  ...common,
  id: 'repos.get',
  summary: 'One repository',
  scopes: ['repo:read'],
  tags: ['repositories'],
  method: 'GET',
  path: '/repos/{owner}/{repo}',
  params: repoParams,
  response: S.Repo,
  errors: ['not_found', 'moved'],
  shapeable: true,
  waitOn: (p, _q, d) => repoTopic(p, d),
  probe: (ctx, d) =>
    d.repoVersion(ctx.params.owner, ctx.params.repo, ctx.principal),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.getRepo(ctx.params.owner, ctx.params.repo, ctx.principal),
      )
    }),
})

export const repoContext = defineOp({
  ...common,
  id: 'repos.context',
  summary: 'Everything needed to start work, in one request',
  scopes: ['repo:read'],
  description:
    'Open changes and what blocks each, open issues, a policy summary and the env schema (names and kinds only, never values). This is what `cb context` calls. The cursor is a position in the event log to continue from with /sync.',
  tags: ['repositories', 'agents'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/context',
  params: repoParams,
  response: S.Context,
  errors: ['not_found', 'moved'],
  shapeable: true,
  markdown: contextMarkdown,
  waitOn: (p, _q, d) => repoTopic(p, d),
  probe: (ctx, d) =>
    d.repoVersion(ctx.params.owner, ctx.params.repo, ctx.principal),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.context(ctx.params.owner, ctx.params.repo, ctx.principal),
      )
    }),
})

export const numberRef = defineOp({
  ...common,
  id: 'repos.number',
  summary: 'Resolve #n to a change or an issue',
  scopes: ['repo:read'],
  description:
    'Changes and issues share one counter per repository, so a number is never ambiguous. Answers 200 with the type and its address.',
  tags: ['repositories'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/numbers/{number}',
  params: repoParams.extend({
    number: z.coerce.number().int().min(1).describe('A change or issue number'),
  }),
  response: S.NumberRef,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.numberRef(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.number,
          ctx.principal,
        ),
      )
    }),
})

export const updateRepo = defineOp({
  id: 'repos.update',
  summary:
    'Rename a repository, change its description, visibility, default branch, maintainers or links',
  description:
    'Owners of the account and admins of the organization only. Send `If-Match` with the ETag you read. A rename keeps working at the old address: it answers `308` with the new one, and webhooks, mirrors and variables move with the repository. Making a repository private hides it from everyone who could only see it because it was public. Maintainers must be people; changing them re-checks policy.',
  tags: ['repositories'],
  method: 'PATCH',
  ifMatch: true,
  path: '/repos/{owner}/{repo}',
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  params: repoParams,
  body: bodies['repos.update'],
  response: S.Repo,
  errors: [
    'not_found',
    'forbidden',
    'version_mismatch',
    'invalid_state',
    'moved',
    'plan_required',
  ],
  handler: (ctx) =>
    Effect.gen(function* () {
      if (ctx.body.auto_land && !ctx.principal!.scopes.has('pulls:merge'))
        return yield* Effect.fail(
          apiError(
            'insufficient_scope',
            'Turning on auto-land needs the pulls:merge scope: changes will land under this login.',
            {
              extra: {
                required_scopes: ['pulls:merge'],
                token_scopes: [...ctx.principal!.scopes],
              },
            },
          ),
        )
      const { run } = yield* Domain
      return yield* run((d) =>
        d.updateRepo(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal!,
          ctx.body,
          ctx.ifMatch,
          ctx.dryRun,
        ),
      )
    }),
})

export const transferRepo = defineOp({
  id: 'repos.transfer',
  summary: 'Give a repository to another account',
  description:
    'Owners and admins of the repository, into an account where they are an owner or admin. Send `confirm` with the current `owner/name`. The old address answers `308` with the new one. Within the same account it is a rename and everything stays. To another account, only the code, its history and its changes and issues go: secret values, production confirmations, the secrets audit log, webhooks, mirrors, integrations, collaborators, maintainers, team grants, auto-land, declined models, vouched and denounced accounts stay behind, and tokens limited to it stop reaching it. Variable names stay; the new owner sets values.',
  tags: ['repositories'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/transfer',
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  params: repoParams,
  body: z.strictObject({
    owner: z.string().min(1).max(39).describe('The account it goes to'),
    name: z
      .string()
      .regex(
        /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/,
        'Letters, digits, dot, dash and underscore; up to 100',
      )
      .optional()
      .describe('A new name, if it should not keep its own'),
    confirm: z.string().describe('The current `owner/name`'),
  }),
  response: S.Repo,
  errors: ['not_found', 'forbidden', 'invalid_state', 'moved', 'plan_required'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.transferRepo(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal!,
          ctx.body,
          ctx.dryRun,
        ),
      )
    }),
})

export const deleteRepo = defineOp({
  id: 'repos.delete',
  summary: 'Delete a repository',
  description:
    'Permanent. Owners of the account and admins of the organization only. You must repeat the full name as `?confirm=owner/name`, so a mistyped path cannot delete the wrong thing. Its changes, issues, webhooks, mirrors and variables go with it; events already written stay in the log.',
  tags: ['repositories'],
  method: 'DELETE',
  path: '/repos/{owner}/{repo}',
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'destructive',
  idempotent: false,
  dryRun: true,
  params: repoParams,
  query: z.strictObject({
    confirm: z.string().optional().describe('`owner/name`, to confirm'),
  }),
  response: z.null(),
  status: 204,
  errors: ['not_found', 'forbidden', 'invalid_request', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        d.deleteRepo(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal!,
          ctx.query.confirm,
          ctx.dryRun,
        ),
      )
      return reply(null, { status: 204 })
    }),
})

const star = {
  tags: ['repositories'],
  path: '/repos/{owner}/{repo}/star',
  params: repoParams,
  response: S.Star,
}

export const getStar = defineOp({
  ...common,
  ...star,
  id: 'stars.get',
  summary: 'Whether you starred a repository',
  description: 'Also how many people did. Without a token `starred` is false.',
  scopes: ['repo:read'],
  method: 'GET',
  errors: ['not_found', 'moved'],
  probe: (ctx, d) =>
    d
      .repoVersion(ctx.params.owner, ctx.params.repo, ctx.principal)
      .then((v) => `${v}.${ctx.principal?.handle ?? ''}`),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.getStar(ctx.params.owner, ctx.params.repo, ctx.principal),
      )
    }),
})

const starWrite = {
  ...star,
  auth: 'required' as const,
  scopes: ['repo:read' as const],
  pool: 'write' as const,
  safety: 'write' as const,
  idempotent: true,
  dryRun: true,
  errors: ['not_found', 'forbidden', 'moved'] as const,
}

const setStar = (on: boolean) =>
  defineOp({
    ...starWrite,
    errors: [...starWrite.errors],
    id: on ? 'stars.add' : 'stars.remove',
    summary: on ? 'Star a repository' : 'Remove your star',
    description: on
      ? 'Any repository you can read. Only people give stars: an agent or a bot answers `forbidden`. Starring twice changes nothing (`Cb-Outcome: unchanged`).'
      : 'Removing a star you did not give changes nothing (`Cb-Outcome: unchanged`).',
    method: on ? 'PUT' : 'DELETE',
    handler: (ctx) =>
      Effect.gen(function* () {
        const { run } = yield* Domain
        const r = yield* run((d) =>
          d.setStar(
            ctx.params.owner,
            ctx.params.repo,
            ctx.principal!,
            on,
            ctx.dryRun,
          ),
        )
        return reply(r.star, {
          headers: { 'cb-outcome': r.changed ? 'updated' : 'unchanged' },
        })
      }),
  })

export const addStar = setStar(true)
export const removeStar = setStar(false)

const CONTRIBUTORS_MAX = 100

export const listContributors = defineOp({
  ...common,
  id: 'repos.contributors',
  summary: 'Who wrote the code',
  description: `People who wrote the newest 1,000 commits on the default branch, most commits first. One person's addresses count once: a GitHub no-reply address and a commit signed with that login are one contributor, and so are identities a cobalt account proved its own (\`handle\`). Bots are left out. Up to ${CONTRIBUTORS_MAX}. A repository with no history answers an empty list.`,
  scopes: ['repo:read'],
  tags: ['repositories'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/contributors',
  params: repoParams,
  response: z.strictObject({
    object: z.literal('list'),
    data: z.array(S.Contributor),
    has_more: z.literal(false),
    next_cursor: z.null(),
  }),
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run(async (d) => {
        const full = await d.repoAccess(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          'read',
        )
        const commits = await d.svc.git.commits(full, 1000).catch((e) => {
          if (e instanceof ApiError && e.code === 'not_found') return []
          throw e
        })
        const groups = groupAuthors(
          commits.map((c) => ({ ...c.author, date: c.date })),
        )
        const handles = await d.handlesOfLogins(
          'github',
          groups.flatMap(loginsOf),
        )
        return mergeByHandle(groups, (g) => {
          for (const l of loginsOf(g)) {
            const h = handles[l.toLowerCase()]
            if (h) return h
          }
          return null
        })
          .slice(0, CONTRIBUTORS_MAX)
          .map((g): z.infer<typeof S.Contributor> => ({
            object: 'contributor',
            name: g.name,
            email: g.email,
            handle: g.handle,
            commits: g.commits,
            last_commit_at: g.last,
          }))
      })
      return {
        object: 'list' as const,
        data,
        has_more: false as const,
        next_cursor: null,
      }
    }),
})

export const repoPermission = defineOp({
  ...common,
  id: 'repos.permission',
  summary: 'What you may do in a repository',
  description:
    '`write` says whether you may push, commit files and open, review and close changes and issues; `admin` whether you may change settings. A token without the scope for it answers false. Signed out, both are false.',
  tags: ['repositories'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/permission',
  params: repoParams,
  scopes: ['repo:read'],
  response: S.RepoPermission,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const { owner, repo } = ctx.params
      return yield* run(async (d) => {
        await d.repoAccess(owner, repo, ctx.principal, 'read')
        const p = ctx.principal
        const may = async (need: 'write') => {
          if (!p) return false
          try {
            await d.repoAccess(owner, repo, p, need)
            return true
          } catch (e) {
            if (e instanceof ApiError && e.code === 'forbidden') return false
            throw e
          }
        }
        const write = (await may('write')) && !!p?.scopes.has('repo:write')
        const admin =
          write &&
          p !== null &&
          (await d
            .updateRepo(owner, repo, p, {}, null, true)
            .then(() => true)
            .catch((e: unknown) => {
              if (e instanceof ApiError && e.code === 'forbidden') return false
              throw e
            }))
        return {
          object: 'repo_permission' as const,
          read: true,
          write,
          admin,
        }
      })
    }),
})

export const getCodeowners = defineOp({
  id: 'codeowners.get',
  summary: 'The CODEOWNERS file, read',
  description:
    'Read from the default branch at its newest commit: `.github/CODEOWNERS`, then `CODEOWNERS`, then `docs/CODEOWNERS`. The last rule that matches a file names its owners. A change touching owned files asks those owners to review it, and the `codeowners` policy rule (dry run by default) waits for one approval from the owners of each file. Errors say the line: email owners, negated patterns, character ranges, and people or teams that cannot be found.',
  tags: ['repositories'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/codeowners',
  params: repoParams,
  auth: 'optional',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.Codeowners,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const c = yield* run((d) =>
        refreshCodeowners(d, ctx.params.owner, ctx.params.repo, ctx.principal),
      )
      return {
        object: 'codeowners' as const,
        path: c?.path ?? null,
        sha: c?.sha ?? null,
        rules: (c?.rules ?? []).map((r) => ({
          line: r.line,
          pattern: r.pattern,
          owners: r.owners.map((o) => `@${o}`),
        })),
        errors: c?.errors ?? [],
      }
    }),
})

export const repoOps = [
  getCodeowners,
  repoPermission,
  listAccounts,
  getAccount,
  listRepos,
  getRepo,
  repoContext,
  numberRef,
  updateRepo,
  transferRepo,
  deleteRepo,
  getStar,
  addStar,
  removeStar,
  listContributors,
]
