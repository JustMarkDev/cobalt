import { z } from 'zod'
import { apiError } from '../problem'
import type { DomainPort } from '../domain/port'
import type { Principal } from '../auth'
import { decodeCursor, encodeCursor, fingerprint } from '../cursor'
import { PAGE } from '../pipeline'
import { reply } from '../registry'
import type { CursorPosition } from '../cursor'

export const repoParams = z.object({
  owner: z
    .string()
    .describe(
      'Account handle. A repository `rep_` id can stand in for owner and repo.',
    ),
  repo: z.string().describe('Repository name'),
})
export const changeParams = repoParams.extend({
  number: z.string().describe('The change number, or its `chg_` id'),
})

export const pageShape = {
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGE.max)
    .default(PAGE.default)
    .describe(`Items per page, 1 to ${PAGE.max}. Larger values are clamped.`),
  cursor: z
    .string()
    .optional()
    .describe('`next_cursor` from the previous page, exactly as returned'),
}

export function afterOf(
  cursor: string | undefined,
  fp: string,
): CursorPosition | null {
  return cursor ? decodeCursor(cursor, fp) : null
}

export const fp = (...parts: Array<string | undefined>) =>
  fingerprint(parts.map((p) => p ?? ''))

export function listOf<T>(
  items: Array<T>,
  next: CursorPosition | null,
  fingerprintOf: string,
) {
  return {
    object: 'list' as const,
    data: items,
    has_more: next !== null,
    next_cursor: next ? encodeCursor(next, fingerprintOf) : null,
  }
}

export function createdRepo<T extends { url: string }>(r: {
  repo: T
  created: boolean
}) {
  return reply(r.repo, {
    status: r.created ? 201 : 200,
    headers: {
      'cb-outcome': r.created ? 'created' : 'unchanged',
      ...(r.created ? { location: r.repo.url } : {}),
    },
  })
}

export function many<T>(data: Array<T>) {
  return {
    object: 'list' as const,
    data,
    has_more: false as const,
    next_cursor: null,
  }
}

export function list<T extends z.ZodType>(item: T) {
  return z.strictObject({
    object: z.literal('list'),
    data: z.array(item),
    has_more: z.literal(false),
    next_cursor: z.null(),
  })
}

export const expandSchema = (allowed: ReadonlyArray<string>) =>
  z
    .string()
    .optional()
    .refine(
      (v) =>
        !v ||
        v
          .split(',')
          .map((s) => s.trim())
          .every((s) => allowed.includes(s)),
      { message: `Use a comma list of: ${allowed.join(', ')}.` },
    )

export const repoTopic = async (
  p: { owner: string; repo: string },
  d?: {
    repoIdForHistory?: (full: string) => string | null | Promise<string | null>
  },
) => {
  const id = await d?.repoIdForHistory?.(`${p.owner}/${p.repo}`)
  if (id) return `repo-id:${id}`
  const owner = p.owner.toLowerCase()
  return owner.startsWith('rep_')
    ? `repo-id:${owner}`
    : `repo:${owner}/${p.repo.toLowerCase()}`
}

export async function mayInteract(
  d: DomainPort,
  owner: string,
  repo: string,
  p: Principal | null,
) {
  if (!p) return
  const why = await d.interactionRefusal(owner, repo, p)
  if (why) throw apiError('forbidden', why)
}
