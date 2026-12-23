import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp } from '../registry'
import * as S from '../schemas'
import {
  IMAGE_HOSTS,
  MAX_LINKS,
  MAX_PINNED,
  PROFILE_MAX_BYTES,
} from '../profile-md'

const params = z.object({
  handle: z.string().describe('A person or organization'),
})
const tags = ['accounts']

export const getProfileDocument = defineOp({
  id: 'profile_md.get',
  summary: "An account's profile.md",
  description:
    'The file and what it says. Until the account writes one, a file made from its name and bio, at version 0. Pinned repositories you cannot see are left out.',
  tags,
  method: 'GET',
  path: '/accounts/{handle}/profile.md',
  params,
  auth: 'optional',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.ProfileDocument,
  errors: ['not_found'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.getProfileDocument(ctx.params.handle, ctx.principal),
      )
    }),
})

export const putProfileDocument = defineOp({
  id: 'profile_md.put',
  summary: 'Write your profile.md',
  description: `YAML frontmatter (\`name\`, \`bio\`, \`status\`, \`links\`, \`pinned\`, \`show_achievements\`) and a markdown body. At most ${PROFILE_MAX_BYTES / 1024} KB, ${MAX_PINNED} pinned public repositories and ${MAX_LINKS} links (https or mailto). No HTML; images only from your uploads or ${IMAGE_HOSTS.join(', ')}. A file with problems is refused with one entry per problem in \`errors\`, each with a pointer: \`/frontmatter/links/2/url\`, \`/markdown\` (the message names the line) or \`/source\`. The account's name and bio follow the file. Every write is kept; \`profile_md.versions\` lists them. Your own, or an organization you own or administer.`,
  tags,
  method: 'PUT',
  path: '/accounts/{handle}/profile.md',
  params,
  auth: 'required',
  scopes: ['account:write' as const],
  pool: 'write',
  safety: 'write',
  idempotent: true,
  dryRun: true,
  body: z.strictObject({
    source: z.string().describe('The whole file'),
    base_version: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe(
        'The version you edited. If someone wrote since, the write is refused with version_mismatch',
      ),
  }),
  response: S.ProfileDocument,
  errors: ['not_found', 'forbidden', 'invalid_request', 'version_mismatch'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.putProfileDocument(
          ctx.params.handle,
          ctx.principal!,
          ctx.body.source,
          ctx.body.base_version,
          ctx.dryRun,
        ),
      )
    }),
})

export const listProfileVersions = defineOp({
  id: 'profile_md.versions',
  summary: 'Every profile.md written',
  description: 'Newest first, at most 100. Only to whoever can write it.',
  tags,
  method: 'GET',
  path: '/accounts/{handle}/profile.md/versions',
  params,
  auth: 'required',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: z.strictObject({
    object: z.literal('list'),
    data: z.array(S.ProfileVersion),
    has_more: z.literal(false),
    next_cursor: z.null(),
  }),
  errors: ['not_found', 'forbidden'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const data = yield* run((d) =>
        d.listProfileVersions(ctx.params.handle, ctx.principal!),
      )
      return {
        object: 'list' as const,
        data,
        has_more: false as const,
        next_cursor: null,
      }
    }),
})

export const getAchievements = defineOp({
  id: 'achievements.list',
  summary: "A person's achievements",
  description:
    'Badges earned from what they did, in catalogue order: first_land, stack_builder (three changes of one stack landed), reviewer (ten reviews with comments), maintainer (ten changes landed on a repository they own), verified (landed a change whose commits are all signed with their SSH key), agent_assisted (a landed change with its agent declared), secret_hunter (resolved a secret alert by removing the secret) and fork_bridge (a change from their fork landed upstream). No points or ranks. Someone who hides them in profile.md gets `hidden: true`, and others an empty list.',
  tags,
  method: 'GET',
  path: '/accounts/{handle}/achievements',
  params,
  auth: 'optional',
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.Achievements,
  errors: ['not_found'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run((d) =>
        d.getAchievements(ctx.params.handle, ctx.principal),
      )
    }),
})

export const profileOps = [
  getAchievements,
  getProfileDocument,
  putProfileDocument,
  listProfileVersions,
]
