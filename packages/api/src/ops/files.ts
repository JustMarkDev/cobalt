import { Effect } from 'effect'
import { z } from 'zod'
import { branchHidden, pathHidden } from '../access-rules'
import { assertNoSecrets } from '../push-protection'
import { apiError } from '../problem'
import { Domain, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { repoParams } from './common'

/** A file this big is edited with git, not in the browser. */
export const FILE_PUT_MAX = 1 << 20

const SHA = /^[0-9a-f]{40}$/

/**
 * A repository path as git stores it: relative, `/`-separated, no empty,
 * `.` or `..` segment, nothing under `.git`, no control characters.
 * Null when the path is not one.
 */
export function cleanPath(raw: string): string | null {
  if (!raw || raw.length > 1000) return null
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return null
  if (raw.startsWith('/') || raw.endsWith('/')) return null
  const parts = raw.split('/')
  for (const p of parts)
    if (!p || p === '.' || p === '..' || p.toLowerCase() === '.git') return null
  return parts.join('/')
}

const branchName = z
  .string()
  .min(1)
  .max(200)
  .refine(
    (b) =>
      !/[\s~^:?*[\\]|\.\.|@\{|\/\/|^\/|\/$|\.lock$|^-|\.$/.test(b) &&
      // eslint-disable-next-line no-control-regex
      !/[\u0000-\u001f\u007f]/.test(b),
    { message: 'Not a valid branch name.' },
  )

export const putFile = defineOp({
  id: 'files.put',
  summary: 'Create, update or delete one file with a commit',
  description: `One commit, from the browser or an agent without a clone. \`base_sha\` is the commit you read the file at; when the branch has moved since, the answer is \`stale_base\` and nothing is written. \`content: null\` deletes the file. To commit to a new branch, name it in \`branch\` and the branch it starts from in \`from\`. \`open_change\` then opens a change from \`branch\` into \`from\`. Paths that an access rule hides from you, and paths under \`.git\`, are refused. Files over ${FILE_PUT_MAX / 1024} KB are edited with git.`,
  tags: ['git'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/files',
  params: repoParams,
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: false,
  dryRun: true,
  body: z.strictObject({
    path: z
      .string()
      .min(1)
      .max(1000)
      .describe('The file, relative to the root, without a leading slash'),
    content: z
      .string()
      .max(FILE_PUT_MAX)
      .nullable()
      .describe('The whole new content as UTF-8 text; null deletes the file'),
    message: z.string().min(1).max(65536).describe('The commit message'),
    branch: branchName.describe('The branch the commit goes on'),
    from: branchName
      .optional()
      .describe(
        'When `branch` does not exist yet: the branch it starts from. Default: `branch` itself',
      ),
    base_sha: z
      .string()
      .regex(SHA)
      .describe(
        'The commit you read the file at: the head of `branch`, or of `from` for a new branch',
      ),
    open_change: z
      .strictObject({
        title: z.string().min(1).max(300).optional(),
        description: z.string().max(65536).optional(),
        draft: z.boolean().optional(),
      })
      .optional()
      .describe(
        'Open a change from `branch` into `from` in the same call. Needs `from` and a `branch` that differs from it',
      ),
  }),
  response: S.FileCommit,
  status: 201,
  errors: [
    'not_found',
    'forbidden',
    'invalid_request',
    'invalid_state',
    'stale_base',
    'secret_detected',
    'moved',
  ],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const b = ctx.body
      const { owner, repo } = ctx.params
      const out = yield* run(async (d) => {
        const path = cleanPath(b.path)
        if (!path)
          throw apiError('invalid_request', 'That is not a file path.', {
            errors: [
              {
                pointer: '/body/path',
                code: 'invalid_path',
                message:
                  'Use a relative path with / between folders, no . or .. parts and nothing under .git.',
              },
            ],
          })
        const from = b.from ?? b.branch
        if (b.open_change && from === b.branch)
          throw apiError(
            'invalid_request',
            'A change needs a branch to come from and another to land on.',
            {
              errors: [
                {
                  pointer: '/body/from',
                  code: 'same_branch',
                  message: 'Commit to a new branch and name the base in from.',
                },
              ],
            },
          )
        const full = await d.repoAccess(owner, repo, ctx.principal, 'write')
        const { hidden } = await d.accessView(owner, repo, ctx.principal)
        if (
          branchHidden(hidden, b.branch) ||
          branchHidden(hidden, from) ||
          pathHidden(hidden, path)
        )
          throw apiError('not_found', `The file ${path} was not found.`)
        const git = d.svc.git
        if (!git.head || !git.commitFiles)
          throw apiError(
            'invalid_state',
            'This repository cannot take commits from the web yet.',
          )
        const target = await git.head(full, b.branch).catch(() => null)
        const start = target ?? (await git.head(full, from).catch(() => null))
        if (!start)
          throw apiError('not_found', `The branch ${from} was not found.`)
        if (start !== b.base_sha)
          throw apiError(
            'stale_base',
            `${target ? b.branch : from} is at ${start.slice(0, 7)} now, not ${b.base_sha.slice(0, 7)}.`,
            { extra: { current: { sha: start } } },
          )
        const before = await git.blob(full, path, start).catch(() => null)
        if (b.content === null && before === null)
          throw apiError('not_found', `The file ${path} was not found.`)
        if (b.content !== null && before !== null) {
          const same = new TextDecoder().decode(before) === b.content
          if (same)
            throw apiError(
              'invalid_state',
              `${path} already has this content; there is nothing to commit.`,
            )
        }
        // Push protection: a new secret is refused unless someone let it through.
        const bypassed =
          b.content === null
            ? []
            : await assertNoSecrets(
                d,
                full,
                path,
                b.content,
                before === null ? null : new TextDecoder().decode(before),
              )
        if (ctx.dryRun)
          return {
            object: 'file_commit' as const,
            path,
            branch: b.branch,
            sha: null,
            parent: start,
            change: null,
          }
        await d.svc.providers?.beforeGit(full, true)
        const sha = await git.commitFiles(full, {
          branch: b.branch,
          base: target ? b.branch : from,
          files: [{ path, content: b.content }],
          message: b.message,
          author: {
            name: ctx.principal!.handle,
            email: `${ctx.principal!.handle}@users.cobaltforge.dev`,
          },
        })
        await d.recordPushes?.(
          {
            full,
            storeId: git.storeOf?.(full) ?? '',
            by: ctx.principal!.handle,
          },
          [
            {
              ref: `refs/heads/${b.branch}`,
              before: target ?? '0'.repeat(40),
              after: sha,
            },
          ],
        )
        for (const x of bypassed)
          await d.recordSecretAlerts(full, [x.hit], {
            sha,
            ref: `refs/heads/${b.branch}`,
            by: ctx.principal!.handle,
            state: 'open',
            bypass: x.by,
          })
        const change = b.open_change
          ? (
              await d.createChange(owner, repo, ctx.principal, {
                branch: b.branch,
                base: from,
                sha,
                message: b.message,
                title: b.open_change.title ?? b.message.split('\n')[0],
                ...(b.open_change.description === undefined
                  ? {}
                  : { description: b.open_change.description }),
                ...(b.open_change.draft === undefined
                  ? {}
                  : { draft: b.open_change.draft }),
              })
            ).change
          : null
        return {
          object: 'file_commit' as const,
          path,
          branch: b.branch,
          sha,
          parent: start,
          change,
        }
      })
      return reply(out, { status: ctx.dryRun ? 200 : 201 })
    }),
})

export const fileOps = [putFile]
