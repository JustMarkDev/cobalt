import { isForkBranch } from '../forks'
import { verificationOf } from '../signatures'
import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, Raw, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { apiError } from '../problem'
import { pageSorted } from '../cursor'
import { afterOf, fp, listOf, pageShape, repoParams } from './common'
import type { GitCommit, GitData } from '../git'
import { branchHidden, pathHidden } from '../access-rules'
import { visibleRef } from '../visible'
import type { DomainPort } from '../domain'

async function readable<T extends string | undefined = undefined>(
  d: DomainPort,
  owner: string,
  name: string,
  p: Parameters<DomainPort['repoAccess']>[2],
  ref?: T,
) {
  const full = await d.repoAccess(owner, name, p, 'read')
  const { hidden } = await d.accessView(owner, name, p)
  return {
    full,
    ref: await visibleRef(
      d.svc.git,
      full,
      hidden,
      ref as T,
      async () => (await d.getRepo(owner, name, p)).default_branch,
    ),
    hides: (path: string) => pathHidden(hidden, path),
  }
}

const base = {
  auth: 'optional' as const,
  scopes: ['repo:read' as const],
  pool: 'read' as const,
  safety: 'read' as const,
  idempotent: true,
  tags: ['git'],
}

const isFullSha = (ref: string | undefined) =>
  !!ref && /^[0-9a-f]{40}$/.test(ref)
const immutable = () => 'private, max-age=31536000, immutable'

const BLOB_MAX = 1 << 20
const TREE_MAX = 2000
const PATCH_MAX = 64 * 1024

const refQuery = z
  .string()
  .max(200)
  .optional()
  .describe('A branch, or a commit id. Default: the default branch')

type Facts = Pick<z.infer<typeof S.GitCommit>, 'actor' | 'change' | 'checks'>

const present = (
  d: { urls: { api: string } },
  full: string,
  c: GitCommit,
  facts: Facts,
): z.infer<typeof S.GitCommit> => ({
  object: 'commit',
  sha: c.sha,
  url: `${d.urls.api}/repos/${full}/git/commits/${c.sha}`,
  parents: c.parents,
  message: c.message,
  author: c.author,
  committer: c.committer,
  date: c.date,
  ...facts,
})

const presentAll = async (
  d: Parameters<typeof present>[0] & {
    commitFacts: (
      full: string,
      commits: ReadonlyArray<GitCommit>,
    ) => Promise<Array<Facts>>
  },
  full: string,
  commits: ReadonlyArray<GitCommit>,
) => {
  const facts = await d.commitFacts(full, commits)
  return commits.map((c, i) => present(d, full, c, facts[i]))
}

const LAST_COMMIT_DEPTH = 200

const gitTree = defineOp({
  ...base,
  id: 'git.tree',
  summary: 'List a directory',
  description: `The files and directories directly under \`path\`, directories first. With \`recursive=true\`, every file under \`path\` at any depth, by path, and no directories. Up to ${TREE_MAX} entries.`,
  method: 'GET',
  path: '/repos/{owner}/{repo}/git/tree',
  params: repoParams,
  query: z.strictObject({
    ref: refQuery,
    path: z
      .string()
      .max(1000)
      .default('')
      .describe(
        'A directory, without a leading or trailing slash. Default: the root',
      ),
    last_commit: z
      .enum(['true', 'false'])
      .default('false')
      .describe(
        `Name the newest commit that touched each entry, from the newest ${LAST_COMMIT_DEPTH}`,
      ),
    recursive: z
      .enum(['true', 'false'])
      .default('false')
      .describe(
        'List every file under the directory, not only its direct children',
      ),
  }),
  response: S.GitTree,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const out = yield* run(async (d) => {
        const {
          full,
          hides,
          ref: at,
        } = await readable(
          d,
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          ctx.query.ref,
        )
        const { ref, paths: all } = await d.svc.git.files(full, at)
        const paths = all.filter((p) => !hides(p))
        const dir = ctx.query.path.replace(/^\/+|\/+$/g, '')
        const prefix = dir ? `${dir}/` : ''
        const deep = ctx.query.recursive === 'true'
        const seen = new Map<string, 'tree' | 'blob'>()
        for (const p of paths) {
          if (!p.startsWith(prefix)) continue
          const rest = p.slice(prefix.length)
          const slash = rest.indexOf('/')
          if (deep || slash === -1) seen.set(rest, 'blob')
          else seen.set(rest.slice(0, slash), 'tree')
        }
        if (dir && seen.size === 0)
          throw apiError(
            'not_found',
            `No directory ${dir} at ${ref.slice(0, 7)}.`,
          )
        const entries = [...seen]
          .sort((a, b) =>
            a[1] === b[1] ? (a[0] < b[0] ? -1 : 1) : a[1] === 'tree' ? -1 : 1,
          )
          .map(([name, type]) => ({
            name,
            path: `${prefix}${name}`,
            type,
            last_commit: null as {
              sha: string
              message: string
              date: string
            } | null,
          }))
        if (ctx.query.last_commit === 'true') {
          const open = new Set(entries.map((e) => e.path))
          const commits = await d.svc.git.commits(
            full,
            LAST_COMMIT_DEPTH,
            at ? { ref: at } : undefined,
          )
          for (const c of commits) {
            if (open.size === 0) break
            const diff = await d.svc.git.diff(full, c.sha)
            for (const f of diff.files)
              for (const e of entries)
                if (
                  open.has(e.path) &&
                  (f.path === e.path || f.path.startsWith(`${e.path}/`))
                ) {
                  e.last_commit = {
                    sha: c.sha,
                    message: c.message.split('\n')[0],
                    date: c.date,
                  }
                  open.delete(e.path)
                }
          }
        }
        return {
          object: 'tree' as const,
          ref,
          path: dir,
          entries: entries.slice(0, TREE_MAX),
          has_more: entries.length > TREE_MAX,
          fixed: isFullSha(ctx.query.ref),
        }
      })
      const { fixed, ...body } = out
      return reply(
        body,
        fixed ? { headers: { 'cache-control': immutable() } } : {},
      )
    }),
})

const gitBlob = defineOp({
  ...base,
  id: 'git.blob',
  summary: 'Read a file',
  description: `The contents as text, or base64 when the file is not valid UTF-8. Files over 1 MiB answer \`413\`; use \`git.raw\` for those.`,
  method: 'GET',
  path: '/repos/{owner}/{repo}/git/blob',
  params: repoParams,
  query: z.strictObject({ ref: refQuery, path: z.string().min(1).max(1000) }),
  response: S.GitBlob,
  errors: ['not_found', 'payload_too_large', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const out = yield* run(async (d) => {
        const {
          full,
          hides,
          ref: at,
        } = await readable(
          d,
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          ctx.query.ref,
        )
        const bytes = hides(ctx.query.path)
          ? null
          : await d.svc.git.blob(full, ctx.query.path, at)
        if (!bytes) throw apiError('not_found', `No file ${ctx.query.path}.`)
        if (bytes.byteLength > BLOB_MAX)
          throw apiError(
            'payload_too_large',
            `${ctx.query.path} is ${bytes.byteLength} bytes; this endpoint returns up to ${BLOB_MAX}.`,
            {
              hint: 'Read it with git.raw instead.',
            },
          )
        let text: string | null = null
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
        } catch {
          text = null
        }
        return {
          object: 'blob' as const,
          path: ctx.query.path,
          ref: ctx.query.ref ?? 'default',
          size: bytes.byteLength,
          encoding: text === null ? ('base64' as const) : ('utf-8' as const),
          content: text ?? Buffer.from(bytes).toString('base64'),
        }
      })
      return reply(
        out,
        isFullSha(ctx.query.ref)
          ? { headers: { 'cache-control': immutable() } }
          : {},
      )
    }),
})

const gitRaw = defineOp({
  ...base,
  id: 'git.raw',
  summary: 'Download a file as it is',
  description:
    'The bytes, with no JSON around them. Served as an attachment with `nosniff` and a sandboxing Content-Security-Policy, so a file in a repository cannot run in the page that opens it.',
  method: 'GET',
  path: '/repos/{owner}/{repo}/git/raw',
  params: repoParams,
  query: z.strictObject({ ref: refQuery, path: z.string().min(1).max(1000) }),
  response: z.string(),
  responseContentType: 'application/octet-stream',
  conditional: false,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const found = yield* run(async (d) => {
        const {
          full,
          hides,
          ref: at,
        } = await readable(
          d,
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          ctx.query.ref,
        )
        const bytes = hides(ctx.query.path)
          ? null
          : await d.svc.git.blob(full, ctx.query.path, at)
        if (!bytes) throw apiError('not_found', `No file ${ctx.query.path}.`)
        return bytes
      })
      const name = ctx.query.path
        .split('/')
        .pop()!
        .replace(/[^\w.\- ]+/g, '_')
      return new Raw(
        new Response(found as BodyInit, {
          headers: {
            'content-type': 'application/octet-stream',
            'content-disposition': `attachment; filename="${name}"`,
            'x-content-type-options': 'nosniff',
            'content-security-policy': "sandbox; default-src 'none'",
            'cache-control': isFullSha(ctx.query.ref)
              ? immutable()
              : 'private, no-cache',
          },
        }),
      )
    }),
})

const gitCommits = defineOp({
  ...base,
  id: 'git.commits',
  summary: 'The history of a branch, newest first',
  description:
    'Follows a cursor through the newest 1,000 commits of `ref` (default: the default branch). With `path`, only the commits that changed that file or directory.',
  method: 'GET',
  path: '/repos/{owner}/{repo}/git/commits',
  params: repoParams,
  query: z.strictObject({
    ...pageShape,
    ref: refQuery,
    path: z
      .string()
      .min(1)
      .max(1000)
      .optional()
      .describe(
        'Only commits that changed this file or directory, without a leading slash',
      ),
  }),
  response: S.listOf(S.GitCommit),
  errors: ['not_found', 'moved', 'cursor_mismatch'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const path = ctx.query.path?.replace(/^\/+|\/+$/g, '')
      const f = fp(
        'git.commits',
        ctx.params.owner,
        ctx.params.repo,
        ctx.query.ref,
        path,
      )
      const after = afterOf(ctx.query.cursor, f)
      const page = yield* run(async (d) => {
        const {
          full,
          hides,
          ref: at,
        } = await readable(
          d,
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          ctx.query.ref,
        )
        if (path && hides(path)) throw apiError('not_found', `No file ${path}.`)
        const all = await d.svc.git.commits(full, 1000, {
          ref: at,
          path,
        })
        let start = 0
        if (after) {
          const found = all.findIndex((c) => c.sha === after.id)
          start = found === -1 ? all.length : found + 1
        }
        const items = await presentAll(
          d,
          full,
          all.slice(start, start + ctx.query.limit),
        )
        const last = items.at(-1)
        return {
          items,
          next:
            start + ctx.query.limit < all.length && last
              ? { key: start + ctx.query.limit, id: last.sha }
              : null,
        }
      })
      return listOf(page.items, page.next, f)
    }),
})

const gitCommit = defineOp({
  ...base,
  id: 'git.commit',
  summary: 'One commit',
  method: 'GET',
  path: '/repos/{owner}/{repo}/git/commits/{sha}',
  params: repoParams.extend({
    sha: z
      .string()
      .regex(/^[0-9a-f]{4,40}$/)
      .describe('A commit id, or its first characters'),
  }),
  response: S.GitCommit,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const c = yield* run(async (d) => {
        const { full, ref: sha } = await readable(
          d,
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          ctx.params.sha,
        )
        const commit = await d.svc.git.commit(full, sha)
        const [one] = await presentAll(d, full, [commit])
        return {
          ...one,
          verification: await verificationOf(d, full, commit.sha),
        }
      })
      return reply(c, {
        headers: {
          'cache-control': isFullSha(ctx.params.sha)
            ? immutable()
            : 'private, no-cache',
        },
      })
    }),
})

const gitDiff = defineOp({
  ...base,
  id: 'git.diff',
  summary: 'What a commit changed',
  description: `Per file: state, counts and the unified diff, each cut at ${PATCH_MAX / 1024} KB (\`truncated\` says so; read the file with \`git.raw\` for the rest).`,
  method: 'GET',
  path: '/repos/{owner}/{repo}/git/commits/{sha}/diff',
  params: repoParams.extend({
    sha: z
      .string()
      .regex(/^[0-9a-f]{4,40}$/)
      .describe('A commit id, or its first characters'),
  }),
  pool: 'heavy',
  cost: 2,
  response: S.GitCommitDiff,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const out = yield* run(async (d) => {
        const {
          full,
          ref: sha,
          hides,
        } = await readable(
          d,
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          ctx.params.sha,
        )
        const diff = await d.svc.git.diff(full, sha)
        return {
          object: 'commit_diff' as const,
          sha: diff.sha,
          base_sha: diff.base,
          ...cut(diff.files, hides),
        }
      })
      return reply(out, {
        headers: {
          'cache-control': isFullSha(ctx.params.sha)
            ? immutable()
            : 'private, no-cache',
        },
      })
    }),
})

const cut = (
  files: Array<{
    path: string
    state: 'added' | 'modified' | 'deleted'
    additions: number
    deletions: number
    patch: string
  }>,
  hides: (path: string) => boolean,
) => {
  const shown = files
    .filter((f) => !hides(f.path))
    .map((f) => ({
      path: f.path,
      state: f.state,
      additions: f.additions,
      deletions: f.deletions,
      patch: f.patch.length > PATCH_MAX ? f.patch.slice(0, PATCH_MAX) : f.patch,
      truncated: f.patch.length > PATCH_MAX,
    }))
  return {
    stats: {
      files: shown.length,
      additions: shown.reduce((n, f) => n + f.additions, 0),
      deletions: shown.reduce((n, f) => n + f.deletions, 0),
    },
    files: shown,
  }
}

const gitCompare = defineOp({
  ...base,
  id: 'git.compare',
  summary: 'What a branch or commit changed since it split from another',
  description: `As \`git diff base...head\`: the changes on \`head\` after it split from \`base\`, from their merge base. \`merge_base\` names that commit, so the answer doubles as "how are these two related": it equals \`head\` when \`head\` is already in \`base\`. Per file the unified diff is cut at ${PATCH_MAX / 1024} KB (\`truncated\` says so). With full commit ids on both sides the answer never changes and is cacheable for good.`,
  method: 'GET',
  path: '/repos/{owner}/{repo}/git/compare',
  params: repoParams,
  query: z.strictObject({
    base: z.string().min(1).max(200).describe('A branch or a commit id'),
    head: z.string().min(1).max(200).describe('A branch or a commit id'),
    path: z
      .string()
      .min(1)
      .max(1000)
      .optional()
      .describe('Only this file or directory, without a leading slash'),
  }),
  pool: 'heavy',
  cost: 2,
  response: S.GitCompare,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const q = ctx.query
      const out = yield* run(async (d) => {
        const { owner, repo } = ctx.params
        const { ref: from } = await readable(
          d,
          owner,
          repo,
          ctx.principal,
          q.base,
        )
        const {
          full,
          hides,
          ref: to,
        } = await readable(d, owner, repo, ctx.principal, q.head)
        const path = q.path?.replace(/^\/+|\/+$/g, '')
        const c = await d.svc.git.compare(full, from, to, path)
        return {
          object: 'comparison' as const,
          base: c.base ?? q.base,
          head: c.sha,
          merge_base: c.mergeBase,
          ...cut(c.files, hides),
        }
      })
      return reply(out, {
        headers: {
          'cache-control':
            isFullSha(q.base) && isFullSha(q.head)
              ? immutable()
              : 'private, no-cache',
        },
      })
    }),
})

const gitRefs = defineOp({
  ...base,
  id: 'git.refs',
  summary: 'Branches and tags',
  description:
    'The default branch first, then branches by name, then tags by name. Each names the commit it points at. A branch an access rule hides from you is left out, and so are the `fork/` branches that hold changes from forks. `q` keeps the refs whose name contains it.',
  method: 'GET',
  path: '/repos/{owner}/{repo}/git/refs',
  params: repoParams,
  query: z.strictObject({
    ...pageShape,
    kind: z
      .enum(['branch', 'tag'])
      .optional()
      .describe('Only branches, or only tags'),
    q: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe('Only refs whose name contains this, ignoring case'),
  }),
  response: S.listOf(S.GitRef),
  errors: ['not_found', 'moved', 'cursor_mismatch'],
  shapeable: true,
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const q = ctx.query
      const { owner, repo } = ctx.params
      const f = fp('git.refs', owner, repo, q.kind, q.q)
      const page = yield* run(async (d) => {
        const { full } = await readable(d, owner, repo, ctx.principal)
        const { hidden } = await d.accessView(owner, repo, ctx.principal)
        const def = (await d.getRepo(owner, repo, ctx.principal)).default_branch
        const refs = d.svc.git.refs
          ? await d.svc.git.refs(full)
          : { branches: [], tags: [] }
        const needle = q.q?.toLowerCase()
        const all: Array<z.infer<typeof S.GitRef>> = [
          ...refs.branches
            .filter(
              (b) => !branchHidden(hidden, b.name) && !isForkBranch(b.name),
            )
            .map((b) => ({
              object: 'ref' as const,
              kind: 'branch' as const,
              name: b.name,
              sha: b.sha,
              is_default: b.name === def,
            })),
          ...refs.tags.map((t) => ({
            object: 'ref' as const,
            kind: 'tag' as const,
            name: t.name,
            sha: t.sha,
            is_default: false,
          })),
        ].filter(
          (r) =>
            (!q.kind || r.kind === q.kind) &&
            (!needle || r.name.toLowerCase().includes(needle)),
        )
        const key = (r: z.infer<typeof S.GitRef>) =>
          `${r.kind === 'branch' ? (r.is_default ? 0 : 1) : 2}:${r.name}`
        all.sort((a, b) => (key(a) < key(b) ? -1 : 1))
        return pageSorted(all, key, (r) => r.name, {
          limit: q.limit,
          after: afterOf(q.cursor, f),
          desc: false,
        })
      })
      return listOf(page.items, page.next, f)
    }),
})

const BLAME_MAX = 5000

const gitBlame = defineOp({
  ...base,
  id: 'git.blame',
  summary: 'Who last wrote each line of a file',
  description: `Per line, from the store's own blame (it follows the file across renames): the commit that last wrote it, its author and date. \`from\` and \`to\` pick a range of lines; at most ${BLAME_MAX} come back and \`has_more\` says when more follow. To go from a line to the change and agent run behind it, use \`repos.provenance\`. With a full commit id as \`ref\` the answer never changes and is cacheable for good.`,
  method: 'GET',
  path: '/repos/{owner}/{repo}/git/blame',
  params: repoParams,
  query: z.strictObject({
    path: z
      .string()
      .min(1)
      .max(1000)
      .describe('A file, without a leading slash'),
    ref: refQuery,
    from: z.coerce
      .number()
      .int()
      .min(1)
      .optional()
      .describe('First line, 1-based. Default: 1'),
    to: z.coerce
      .number()
      .int()
      .min(1)
      .optional()
      .describe('Last line, inclusive. Default: the end of the file'),
  }),
  pool: 'heavy',
  cost: 2,
  response: S.GitBlame,
  errors: ['not_found', 'moved', 'invalid_request'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const q = ctx.query
      const out = yield* run(async (d) => {
        const path = q.path.replace(/^\/+/, '')
        const {
          full,
          hides,
          ref: at,
        } = await readable(
          d,
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          q.ref,
        )
        if (hides(path)) throw apiError('not_found', `No file ${path}.`)
        const b = await d.svc.git.blame(full, path, at)
        const from = q.from ?? 1
        if (q.to !== undefined && q.to < from)
          throw apiError('invalid_request', '`to` is before `from`.', {
            errors: [
              {
                pointer: '/query/to',
                code: 'out_of_range',
                message: 'Give a line at or after `from`.',
              },
            ],
          })
        const wanted = b.lines.filter(
          (l) => l.line >= from && (q.to === undefined || l.line <= q.to),
        )
        return {
          object: 'blame' as const,
          path,
          ref: b.ref,
          lines: wanted.slice(0, BLAME_MAX).map((l) => ({
            line: l.line,
            sha: l.sha,
            author: l.author,
            date: l.date,
            summary: l.summary,
            original_path: l.originalPath,
            original_line: l.originalLine,
          })),
          has_more: wanted.length > BLAME_MAX,
        }
      })
      return reply(out, {
        headers: {
          'cache-control': isFullSha(q.ref) ? immutable() : 'private, no-cache',
        },
      })
    }),
})

async function blame(
  git: GitData,
  full: string,
  path: string,
  line: number,
  ref: string | undefined,
): Promise<{ at: string; commit: GitCommit }> {
  const b = await git.blame(full, path, ref)
  const hit = b.lines.find((l) => l.line === line)
  if (!hit)
    throw apiError(
      'invalid_request',
      `${path} has ${b.lines.length} lines at ${b.ref.slice(0, 7)}.`,
      {
        errors: [
          {
            pointer: '/query/line',
            code: 'out_of_range',
            message: `Lines run from 1 to ${b.lines.length}.`,
          },
        ],
      },
    )
  return { at: b.ref, commit: await git.commit(full, hit.sha) }
}

const provenance = defineOp({
  ...base,
  tags: ['git', 'runs'],
  id: 'repos.provenance',
  summary: 'Where a line of code came from',
  description: `Follows a line to the conversation that produced it: the commit that wrote it (by the store's blame), the change it landed through, the patch set, and the agent run that pushed that patch set, with its task, summary, links and transcript. With \`change\`, the line is read in that change's newest patch set instead, and the answer is the patch set of the change that wrote it; a line that was on the base already is followed there.`,
  method: 'GET',
  path: '/repos/{owner}/{repo}/provenance',
  params: repoParams,
  query: z.strictObject({
    path: z
      .string()
      .min(1)
      .max(1000)
      .describe('A file, without a leading slash'),
    line: z.coerce.number().int().min(1).describe('1-based'),
    ref: refQuery,
    change: z.coerce
      .number()
      .int()
      .min(1)
      .optional()
      .describe("Read the line in this change's newest patch set"),
  }),
  response: S.Provenance,
  errors: ['not_found', 'invalid_request', 'invalid_state', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const { owner, repo } = ctx.params
        const q = ctx.query
        const path = q.path.replace(/^\/+/, '')
        const {
          full,
          hides,
          ref: at,
        } = await readable(d, owner, repo, ctx.principal, q.ref)
        if (hides(path)) throw apiError('not_found', `No file ${path}.`)
        let ref: string | undefined = at
        if (q.change !== undefined) {
          const f = await d.provenance(owner, repo, ctx.principal, {
            path,
            line: q.line,
            change: q.change,
          })
          if (!f.on_base)
            return {
              object: 'provenance' as const,
              path,
              line: q.line,
              ref: `change ${q.change}`,
              commit: null,
              change: f.change,
              patch_set: f.patch_set,
              via: f.via,
            }
          ref = f.on_base
        }
        const b = await blame(d.svc.git, full, path, q.line, ref)
        const f = await d.provenance(owner, repo, ctx.principal, {
          path,
          line: q.line,
          sha: b.commit.sha,
        })
        return {
          object: 'provenance' as const,
          path,
          line: q.line,
          ref: b.at,
          commit: {
            sha: b.commit.sha,
            message: b.commit.message,
            author: b.commit.author,
            date: b.commit.date,
          },
          change: f.change,
          patch_set: f.patch_set,
          via: f.via,
        }
      })
    }),
})

export const gitOps = [
  gitTree,
  gitBlob,
  gitRaw,
  gitCommits,
  gitCommit,
  gitDiff,
  gitCompare,
  gitBlame,
  gitRefs,
  provenance,
]
