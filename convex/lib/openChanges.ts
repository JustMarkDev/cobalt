import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

export type ChangeState = Doc<'changes'>['state']

export const CHANGE_STATES: ReadonlyArray<ChangeState> = [
  'draft',
  'open',
  'landed',
  'abandoned',
]

export async function* mergeOrdered<T>(
  sources: Array<AsyncIterable<T>>,
  compare: (a: T, b: T) => number,
): AsyncGenerator<T> {
  const heads: Array<{ at: AsyncIterator<T>; value: T }> = []
  for (const s of sources) {
    const at = s[Symbol.asyncIterator]()
    const first = await at.next()
    if (!first.done) heads.push({ at, value: first.value })
  }
  while (heads.length) {
    let best = 0
    for (let i = 1; i < heads.length; i++)
      if (compare(heads[i].value, heads[best].value) < 0) best = i
    yield heads[best].value
    const next = await heads[best].at.next()
    if (next.done) heads.splice(best, 1)
    else heads[best].value = next.value
  }
}

export async function changesIn(
  ctx: QueryCtx,
  repoId: Id<'repos'>,
  states: ReadonlyArray<ChangeState>,
  max = 5000,
) {
  const found = await Promise.all(
    states.map((state) =>
      ctx.db
        .query('changes')
        .withIndex('by_repoId_and_state_and_number', (q) =>
          q.eq('repoId', repoId).eq('state', state),
        )
        .take(max),
    ),
  )
  return found
    .flat()
    .sort((a, b) => a.number - b.number)
    .slice(0, max)
}
