import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp } from '../registry'
import * as S from '../schemas'
import { apiError } from '../problem'
import { branchHidden, pathHidden } from '../access-rules'
import { indexPending } from '../code-index'
import {
  CODE_MAX_BYTES,
  codeDocOf,
  hasPhrases,
  hasRegex,
  indexablePath,
  matchingLines,
  parseCodeQuery,
  passes,
  rankHits,
  regexProblem,
  scoreOf,
} from '../code-search'
import { repoParams } from './common'
import type { CodeHit, CodeIndexState, CodeQuery } from '../code-search'
import type { DomainPort } from '../domain'
import type { Viewer } from '../domain/records'

/** Files read on another branch at most: it has no index. */
const SCAN_MAX = 300
/** Files a regular expression reads at most, and for how long. */
const REGEX_FILES_MAX = 2000
const REGEX_MS = 8000

const iso = (t: number | null) =>
  t === null ? null : new Date(t).toISOString()

const presentIndex = (full: string, s: CodeIndexState) => ({
  object: 'code_index' as const,
  repo: full,
  branch: s.branch,
  sha: s.sha,
  files: s.files,
  updated_at: iso(s.updated),
  pending: s.wanted || s.sha === null,
})

/**
 * Read a branch's files directly, up to a limit: a branch other than the
 * default has no index, and a regular expression is matched file by file.
 */
async function scanBranch(
  d: DomainPort,
  q: CodeQuery,
  p: Viewer,
  branch: string,
  max = SCAN_MAX,
): Promise<{ hits: Array<CodeHit>; partial: boolean }> {
  const [key] = q.repo
  const [owner = '', name = ''] = key.split('/')
  const full = await d.repoAccess(owner, name, p, 'read')
  const sha = (await d.svc.git.commits(full, 1, { ref: branch }))[0]?.sha
  if (!sha) throw apiError('not_found', `The ref ${branch} was not found.`)
  const listed = await d.svc.git.files(full, sha)
  const paths = listed.paths.filter(
    (path) =>
      indexablePath(path) &&
      (!q.path.length || q.path.some((x) => path.startsWith(x))),
  )
  const hits: Array<CodeHit> = []
  const until = Date.now() + REGEX_MS
  let partial = paths.length > max
  for (const path of paths.slice(0, max)) {
    if (q.regex && Date.now() > until) {
      partial = true
      break
    }
    const bytes = await d.svc.git.blob(full, path, sha).catch(() => null)
    if (!bytes || bytes.length > CODE_MAX_BYTES) continue
    const doc = codeDocOf(path, bytes)
    if (!doc || !passes(q, full, doc)) continue
    if (q.regex && !hasRegex(new TextDecoder().decode(bytes), q)) continue
    hits.push({
      repo: full,
      sha,
      branch,
      doc: { ...doc, tokens: '', grams: undefined },
      score: scoreOf(q, doc),
      updated: 0,
    })
  }
  return { hits: rankHits(hits), partial }
}

export const searchCode = defineOp({
  id: 'search.code',
  summary: 'Search code',
  description: `Files in every repository you can read, at the tip of its default branch. Words must all match, as whole identifiers or their parts (\`parseQuery\` matches parse and query); the last may be the start of one. \`"Quoted text"\` matches exactly, ignoring case, anywhere: inside a word too (\`"seQuer"\` finds parseQuery). \`/regular expression/\` (or \`/…/i\` to ignore case) is matched line by line, in one \`repo:\` only, reading at most ${REGEX_FILES_MAX} files for ${REGEX_MS / 1000} seconds; repeats nested in a repeated group and back-references are refused. Qualifiers: \`repo:owner/name\` \`org:owner\` \`path:src/lib\` \`lang:rust\`, and \`branch:name\` with one \`repo:\` to read another branch directly (at most ${SCAN_MAX} files; \`partial\` says when it stopped). Ranked by the file's name and path, then the names it defines, then the newest repository. Files over 1 MB, binaries, lockfiles and vendored folders are not searched. Paths and branches an access rule hides from you are left out. A repository is searched once it has been indexed: after its first push here, or soon after it was made.`,
  tags: ['search'],
  method: 'GET',
  path: '/search/code',
  auth: 'optional',
  scopes: ['repo:read'],
  pool: 'search',
  cost: 2,
  safety: 'read',
  idempotent: true,
  query: z.strictObject({
    q: z.string().min(1).max(256).describe('The query'),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(50)
      .default(20)
      .describe('Files at most'),
  }),
  response: S.CodeResults,
  errors: ['invalid_request', 'not_found'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const q = parseCodeQuery(ctx.query.q)
        if (!q.terms.length && !q.grams.length && !q.regex)
          throw apiError('invalid_request', 'The query has no words.', {
            errors: [
              {
                pointer: '/query/q',
                code: 'empty_query',
                message:
                  'Give a word, a "phrase" or a /regular expression/; qualifiers alone narrow a search, they do not make one.',
              },
            ],
          })
        if (q.regex) {
          const problem = regexProblem(q.regex)
          if (problem)
            throw apiError('invalid_request', problem, {
              errors: [
                { pointer: '/query/q', code: 'bad_regex', message: problem },
              ],
            })
          if (q.repo.length !== 1)
            throw apiError(
              'invalid_request',
              'A regular expression reads one repository: add one repo:owner/name.',
              {
                errors: [
                  {
                    pointer: '/query/q',
                    code: 'regex_needs_repo',
                    message:
                      'Add one repo:owner/name to search with a regular expression.',
                  },
                ],
              },
            )
        }
        if (q.branch !== null && q.repo.length !== 1)
          throw apiError(
            'invalid_request',
            'branch: reads one repository: add one repo:owner/name.',
            {
              errors: [
                {
                  pointer: '/query/q',
                  code: 'branch_needs_repo',
                  message: 'Add one repo:owner/name to search another branch.',
                },
              ],
            },
          )
        if (d.codeIndexOnSearch) await indexPending(d, 1000)
        let partial = false
        let hits: Array<CodeHit>
        if (q.regex) {
          const [o = '', n = ''] = q.repo[0].split('/')
          const st = await d.getCodeIndex(o, n, ctx.principal)
          const scanned = await scanBranch(
            d,
            q,
            ctx.principal,
            q.branch ?? st.branch,
            REGEX_FILES_MAX,
          )
          hits = scanned.hits
          partial = scanned.partial
        } else if (q.branch !== null) {
          const [o = '', n = ''] = q.repo[0].split('/')
          const st = await d.getCodeIndex(o, n, ctx.principal)
          if (q.branch === st.branch && st.sha !== null)
            hits = await d.searchCode(
              { ...q, branch: null },
              ctx.principal,
              200,
            )
          else {
            const scanned = await scanBranch(d, q, ctx.principal, q.branch)
            hits = scanned.hits
            partial = scanned.partial
          }
        } else hits = await d.searchCode(q, ctx.principal, 200)

        // What an access rule hides, per repository.
        const views = new Map<
          string,
          Awaited<ReturnType<DomainPort['accessView']>>['hidden']
        >()
        const hiddenOf = async (full: string) => {
          if (!views.has(full)) {
            const [o = '', n = ''] = full.split('/')
            views.set(full, (await d.accessView(o, n, ctx.principal)).hidden)
          }
          return views.get(full)!
        }
        const data = []
        let more = false
        let read = 0
        for (const h of hits) {
          const hidden = await hiddenOf(h.repo)
          if (branchHidden(hidden, h.branch) || pathHidden(hidden, h.doc.path))
            continue
          if (data.length >= ctx.query.limit) {
            more = true
            break
          }
          if (read >= ctx.query.limit * 3) {
            more = true
            break
          }
          read++
          const bytes = h.sha
            ? await d.svc.git.blob(h.repo, h.doc.path, h.sha).catch(() => null)
            : null
          const text = bytes ? new TextDecoder().decode(bytes) : ''
          if (q.phrases.length && !hasPhrases(text, q)) continue
          if (!hasRegex(text, q)) continue
          const at = h.sha ?? h.branch
          data.push({
            object: 'code_match' as const,
            repo: h.repo,
            path: h.doc.path,
            language: h.doc.lang,
            size: h.doc.size,
            branch: h.branch,
            sha: h.sha,
            matches: matchingLines(text, q),
            url: `${d.urls.html}/${h.repo}/code?path=${encodeURIComponent(h.doc.path)}&ref=${at}`,
          })
        }
        return {
          object: 'list' as const,
          data,
          has_more: more,
          next_cursor: null,
          partial,
        }
      })
    }),
})

export const getCodeIndex = defineOp({
  id: 'repos.code_index.get',
  summary: "How far a repository's code is indexed",
  description:
    'The commit of the default branch that code search reads, and how many files. `pending` while a pass is due or running.',
  tags: ['search'],
  method: 'GET',
  path: '/repos/{owner}/{repo}/code-index',
  params: repoParams,
  auth: 'optional',
  scopes: ['repo:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.CodeIndex,
  errors: ['not_found'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const { owner, repo } = ctx.params
        const full = await d.repoAccess(owner, repo, ctx.principal, 'read')
        return presentIndex(
          full,
          await d.getCodeIndex(owner, repo, ctx.principal),
        )
      })
    }),
})

export const reindexCode = defineOp({
  id: 'repos.code_index.reindex',
  summary: "Index a repository's code again",
  description:
    'Every file of the default branch is read again in the background; until then search keeps what it has. Someone who can write to the repository.',
  tags: ['search'],
  method: 'POST',
  path: '/repos/{owner}/{repo}/code-index',
  params: repoParams,
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  status: 202,
  response: S.CodeIndex,
  errors: ['not_found', 'forbidden'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const { owner, repo } = ctx.params
        const full = await d.repoAccess(owner, repo, ctx.principal, 'write')
        return presentIndex(
          full,
          await d.wantCodeIndex(owner, repo, ctx.principal, ctx.dryRun),
        )
      })
    }),
})

export const codeOps = [searchCode, getCodeIndex, reindexCode]
