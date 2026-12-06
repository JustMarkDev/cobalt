import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { afterOf, fp, listOf, pageShape, repoParams } from './common'
import { apiError } from '../problem'
import { notesFromChanges } from '../release-rules'
import type { CursorPosition } from '../cursor'

const channel = z.enum(['stable', 'beta', 'nightly'])
const tagParams = repoParams.extend({
  tag: z.string().min(1).max(100).describe('The release tag, such as v2.4.1'),
})
const notes = z.strictObject({
  added: z.array(z.string().max(500)).max(100).optional(),
  changed: z.array(z.string().max(500)).max(100).optional(),
  fixed: z.array(z.string().max(500)).max(100).optional(),
})
const readOp = {
  tags: ['releases'],
  auth: 'optional' as const,
  scopes: ['repo:read' as const],
  pool: 'read' as const,
  safety: 'read' as const,
  idempotent: true,
}
const writeOp = {
  tags: ['releases'],
  auth: 'required' as const,
  scopes: ['repo:write' as const],
  pool: 'write' as const,
  safety: 'write' as const,
}

export const listReleases = defineOp({
  ...readOp,
  id: 'releases.list',
  summary: 'Releases of a repository',
  description:
    'Newest first, withdrawn ones included so their pages can say why.',
  method: 'GET',
  path: '/repos/{owner}/{repo}/releases',
  params: repoParams,
  query: z.strictObject({ ...pageShape, channel: channel.optional() }),
  response: S.listOf(S.Release),
  errors: ['not_found', 'moved', 'cursor_mismatch'],
  probe: (ctx, d) =>
    d.releasesVersion(ctx.params.owner, ctx.params.repo, ctx.principal),
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const f = fp(
        'releases.list',
        ctx.params.owner,
        ctx.params.repo,
        ctx.query.channel,
      )
      const page = yield* run((d) =>
        d.listReleases(ctx.params.owner, ctx.params.repo, ctx.principal, {
          channel: ctx.query.channel,
          after: afterOf(ctx.query.cursor, f),
          limit: ctx.query.limit,
        }),
      )
      return listOf(page.items, page.next, f)
    }),
})

export const getRelease = defineOp({
  ...readOp,
  id: 'releases.get',
  summary: 'One release',
  method: 'GET',
  path: '/repos/{owner}/{repo}/releases/{tag}',
  params: tagParams,
  response: S.Release,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.getRelease(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.tag,
          ctx.principal,
        ),
      )
    }),
})

export const createRelease = defineOp({
  ...writeOp,
  id: 'releases.create',
  summary: 'Publish a release',
  description:
    'Naturally idempotent by tag: publishing one that exists returns it with `Cb-Outcome: unchanged`. A stable release tells the people who starred the repository.',
  method: 'POST',
  path: '/repos/{owner}/{repo}/releases',
  idempotent: true,
  dryRun: true,
  params: repoParams,
  body: z.strictObject({
    tag: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._+-]{0,99}$/),
    channel: channel.default('stable'),
    title: z.string().min(1).max(200),
    notes: notes.optional(),
    signed: z.boolean().optional(),
    commit: z
      .string()
      .regex(/^[0-9a-f]{7,40}$/)
      .optional(),
    draft: z
      .boolean()
      .optional()
      .describe('Keep it unpublished: only people who can write see it'),
    prerelease: z
      .boolean()
      .optional()
      .describe(
        'Mark it not for everyone yet; by default any channel but stable is',
      ),
    assets: z
      .array(
        z.strictObject({
          name: z.string().min(1).max(200),
          platform: z.enum(['macos', 'windows', 'linux']),
          arch: z.string().max(20),
          size: z
            .number()
            .int()
            .min(0)
            .optional()
            .describe('Bytes; taken from `upload` when that is given'),
          sha256: z
            .string()
            .regex(/^[0-9a-f]{64}$/)
            .optional()
            .describe('Taken from `upload` when that is given'),
          upload: z
            .string()
            .optional()
            .describe(
              'An `upl_` id of yours with purpose `release`, uploaded and not attached yet; the file is then served here',
            ),
        }),
      )
      .max(50)
      .optional(),
  }),
  response: S.Release,
  status: 201,
  errors: [
    'not_found',
    'forbidden',
    'moved',
    'invalid_request',
    'upload_incomplete',
  ],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const r = yield* run((d) =>
        d.createRelease(
          ctx.params.owner,
          ctx.params.repo,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
      return reply(r.release, {
        status: r.outcome === 'created' ? 201 : 200,
        headers: { 'cb-outcome': r.outcome },
      })
    }),
})

export const updateRelease = defineOp({
  ...writeOp,
  id: 'releases.update',
  summary: 'Edit or withdraw a release',
  description:
    'A reason in `withdrawn` pulls it: it stays listed with the reason, and its files stop downloading. `null` puts it back. `draft: false` publishes a draft: it is dated now and the people who starred the repository are told. An immutable release takes only `withdrawn`; anything else is `invalid_state`.',
  method: 'PATCH',
  path: '/repos/{owner}/{repo}/releases/{tag}',
  idempotent: true,
  dryRun: true,
  params: tagParams,
  body: z.strictObject({
    title: z.string().min(1).max(200).optional(),
    notes: notes.optional(),
    withdrawn: z.string().min(1).max(500).nullable().optional(),
    draft: z.literal(false).optional().describe('Publish a draft'),
    prerelease: z.boolean().optional(),
  }),
  response: S.Release,
  errors: ['not_found', 'forbidden', 'invalid_state', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.updateRelease(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.tag,
          ctx.principal,
          ctx.body,
          ctx.dryRun,
        ),
      )
    }),
})

export const deleteRelease = defineOp({
  ...writeOp,
  id: 'releases.delete',
  summary: 'Delete a release',
  description:
    'A draft, or a release that is not immutable, goes with its files and their counts. An immutable release cannot be deleted: withdraw it instead. The tag stays in git.',
  method: 'DELETE',
  path: '/repos/{owner}/{repo}/releases/{tag}',
  idempotent: true,
  dryRun: true,
  params: tagParams,
  response: z.null(),
  status: 204,
  errors: ['not_found', 'forbidden', 'invalid_state', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      yield* run((d) =>
        d.deleteRelease(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.tag,
          ctx.principal,
          ctx.dryRun,
        ),
      )
      return reply(null, { status: 204 })
    }),
})

export const generateNotes = defineOp({
  tags: ['releases'],
  auth: 'optional',
  scopes: ['repo:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  id: 'releases.notes',
  summary: 'Notes from what landed since the last release',
  description:
    'What a release would say, written from the changes that landed after the newest published release (or `since`, a tag): a title starting with feat or add, or a feature label, is added; fix or a bug label is fixed; the rest changed. Each line names its change. Nothing is published; send them with `releases.create` as they are or edited.',
  method: 'GET',
  path: '/repos/{owner}/{repo}/release-notes',
  params: repoParams,
  query: z.strictObject({
    since: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe('Start after this release'),
  }),
  response: S.ReleaseNotesDraft,
  errors: ['not_found', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const { owner, repo } = ctx.params
        const releases = await d.listReleases(owner, repo, ctx.principal, {
          after: null,
          limit: 200,
        })
        const published = releases.items.filter((r) => !r.draft)
        const prev = ctx.query.since
          ? published.find((r) => r.tag === ctx.query.since)
          : published[0]
        if (ctx.query.since && !prev)
          throw apiError('not_found', `No release ${ctx.query.since}.`)
        const since = prev ? Date.parse(prev.published_at) : null
        const landed: Array<Parameters<typeof notesFromChanges>[0][number]> = []
        let after: CursorPosition | null = null
        for (let i = 0; i < 10; i++) {
          const page = await d.listChanges(owner, repo, ctx.principal, {
            state: 'landed',
            sort: 'updated_at',
            desc: true,
            expand: [],
            after,
            limit: 100,
          })
          // List items are serialized lazily: read them as JSON.
          landed.push(
            ...(JSON.parse(JSON.stringify(page.items)) as Array<
              Parameters<typeof notesFromChanges>[0][number]
            >),
          )
          if (!page.next) break
          after = page.next
        }
        const made = notesFromChanges(landed, since)
        return {
          object: 'release_notes' as const,
          since: prev?.tag ?? null,
          notes: made.notes,
          changes: made.changes,
        }
      })
    }),
})

export const downloadAsset = defineOp({
  tags: ['releases'],
  auth: 'optional',
  scopes: ['repo:read'],
  pool: 'write',
  safety: 'write',
  idempotent: false,
  id: 'releases.download',
  summary: 'Download a file of a release',
  description:
    'Counts the download and answers with where the file is and its checksum. A withdrawn release refuses.',
  method: 'POST',
  path: '/repos/{owner}/{repo}/releases/{tag}/assets/{asset}/download',
  params: tagParams.extend({ asset: z.string().min(1).max(200) }),
  response: S.Download,
  errors: ['not_found', 'moved', 'invalid_state'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.downloadAsset(
          ctx.params.owner,
          ctx.params.repo,
          ctx.params.tag,
          ctx.params.asset,
          ctx.principal,
        ),
      )
    }),
})

export const releaseOps = [
  listReleases,
  getRelease,
  createRelease,
  updateRelease,
  deleteRelease,
  generateNotes,
  downloadAsset,
]
