import { apiError } from './problem'

export type CursorPosition = { key: string | number; id: string }

export function fingerprint(parts: ReadonlyArray<string>): string {
  let h = 5381
  const text = parts.join('\u0000')
  for (let i = 0; i < text.length; i++) h = (h * 33) ^ text.charCodeAt(i)
  return (h >>> 0).toString(36)
}

export function matchesVersion(
  ifMatch: string | null | undefined,
  version: string,
): boolean {
  if (ifMatch === null || ifMatch === undefined) return true
  const tags = ifMatch
    .split(',')
    .map((t) => t.trim().replace(/^W\//, '').replace(/"/g, ''))
  return (
    tags.includes('*') ||
    tags.some(
      (t) =>
        t === version ||
        t.startsWith(`${version}-`) ||
        t.startsWith(`${version}.`),
    )
  )
}

export function assertVersionMatches(
  ifMatch: string | null,
  version: string,
  current: () => unknown,
) {
  if (!matchesVersion(ifMatch, version))
    throw apiError(
      'version_mismatch',
      'The object changed since you read it.',
      {
        extra: { current: current() },
      },
    )
}

export function shortHash(s: string): string {
  let h = 0
  for (let i = 0; i < s.length; i++)
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

export function sliceAfter<T>(
  all: ReadonlyArray<T>,
  after: CursorPosition | null,
  limit: number,
  idOf: (item: T) => string,
  fallback?: (after: CursorPosition) => number,
): { items: Array<T>; next: CursorPosition | null } {
  let start = 0
  if (after) {
    const k = all.findIndex((x) => idOf(x) === after.id)
    start = k >= 0 ? k + 1 : fallback ? fallback(after) : all.length
  }
  const items = all.slice(start, start + limit)
  const last = items.at(-1)
  return {
    items,
    next:
      start + limit < all.length && last !== undefined
        ? { key: start + limit, id: idOf(last) }
        : null,
  }
}

export function encodeCursor(position: CursorPosition, fp: string): string {
  const json = JSON.stringify([position.key, position.id, fp])
  return `c_${Buffer.from(json).toString('base64url')}`
}

export function decodeCursor(cursor: string, fp: string): CursorPosition {
  try {
    if (!cursor.startsWith('c_')) throw new Error('prefix')
    const [key, id, was] = JSON.parse(
      Buffer.from(cursor.slice(2), 'base64url').toString(),
    ) as [string | number, string, string]
    if (typeof id !== 'string' || typeof was !== 'string') throw new Error('x')
    if (was !== fp)
      throw apiError(
        'cursor_mismatch',
        'This cursor was made for a different filter or sort.',
      )
    return { key, id }
  } catch (e) {
    if (e instanceof Error && e.name === 'ApiError') throw e
    throw apiError('invalid_request', 'The cursor is not valid.', {
      errors: [
        {
          pointer: '/query/cursor',
          code: 'invalid_cursor',
          message: 'Use next_cursor exactly as returned.',
        },
      ],
    })
  }
}

export type Page<T> = { items: Array<T>; next: CursorPosition | null }

export function pageSorted<T>(
  arr: ReadonlyArray<T>,
  key: (item: T) => string | number,
  id: (item: T) => string,
  options: {
    limit: number
    after: CursorPosition | null
    desc: boolean
    stored?: 'asc' | 'desc'
    match?: (item: T) => boolean
  },
): Page<T> {
  const stored = options.stored ?? (options.desc ? 'desc' : 'asc')
  const forward = (stored === 'desc') === options.desc
  const sign = options.desc ? -1 : 1
  const n = arr.length
  const after = options.after
  const isAfter = (t: T) => {
    const k = key(t)
    const c =
      k < after!.key
        ? -1
        : k > after!.key
          ? 1
          : id(t) < after!.id
            ? -1
            : id(t) > after!.id
              ? 1
              : 0
    return sign * c > 0
  }
  let start = forward ? 0 : n - 1
  if (after) {
    let lo = 0
    let hi = n
    if (forward) {
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (isAfter(arr[mid])) hi = mid
        else lo = mid + 1
      }
      start = lo
    } else {
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (isAfter(arr[mid])) lo = mid + 1
        else hi = mid
      }
      start = lo - 1
    }
  }
  const step = forward ? 1 : -1
  const items: Array<T> = []
  let more = false
  for (let i = start; i >= 0 && i < n; i += step) {
    const item = arr[i]
    if (options.match && !options.match(item)) continue
    if (items.length === options.limit) {
      more = true
      break
    }
    items.push(item)
  }
  const last = items.at(-1)
  return { items, next: more && last ? { key: key(last), id: id(last) } : null }
}
