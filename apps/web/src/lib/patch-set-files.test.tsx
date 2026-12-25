import { expect, test } from 'bun:test'
import {
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from '@tanstack/react-query'
import { ConvexProvider } from 'convex/react'
import { renderToString } from 'react-dom/server'
import type { ConvexReactClient } from 'convex/react'
import { useWrite } from './forge'
import { invalidateMoved } from './live'
import { refetchOnNewBase } from './patch-set-files'

const repo = { owner: 'dana', repo: 'gitfs' }
const at = { ...repo, number: '1' }

async function setup() {
  const reads: Record<string, number> = {}
  const queries = new QueryClient()
  const convex = {
    mutation: () => Promise.resolve('null'),
  } as unknown as ConvexReactClient
  let write: ReturnType<typeof useWrite> | undefined
  function Page() {
    write = useWrite()
    return null
  }
  renderToString(
    <ConvexProvider client={convex}>
      <QueryClientProvider client={queries}>
        <Page />
      </QueryClientProvider>
    </ConvexProvider>,
  )
  const watch = (name: string, queryKey: Array<unknown>, data: unknown) =>
    new QueryObserver(queries, {
      queryKey,
      queryFn: () => {
        reads[name] = (reads[name] ?? 0) + 1
        return data
      },
      staleTime: Infinity,
    }).subscribe(() => {})
  const files = (patchSet: number, number = '1') => [
    'cb',
    'patch_sets.files',
    { ...at, number, patchSet },
  ]
  const stops = [
    watch('kept', files(1), { available: true }),
    watch('unavailable', files(2), { available: false }),
    watch('missing', [...files(3), 'or-null'], null),
    watch('otherChange', files(1, '2'), { available: true }),
    watch('evidence', ['cb', 'evidence.list', at], { data: [] }),
  ]
  await settled(queries)
  for (const name of Object.keys(reads)) reads[name] = 0
  return {
    queries,
    reads,
    write: write!,
    stop: () => {
      for (const stop of stops) stop()
      queries.clear()
    },
  }
}

async function settled(queries: QueryClient) {
  do await Bun.sleep(1)
  while (queries.isFetching())
}

const onlyAvailableKept = {
  kept: 0,
  unavailable: 1,
  missing: 1,
  otherChange: 0,
  evidence: 1,
}

test('a write keeps available files and refetches the rest', async () => {
  const page = await setup()
  await page.write('changes.seen.put', { ...at, body: { paths: ['a.ts'] } })
  await settled(page.queries)
  expect(page.reads).toEqual(onlyAvailableKept)
  page.stop()
})

test('a moved repository keeps available files and refetches the rest', async () => {
  const page = await setup()
  const rev = (n: number) => ({
    repos: { 'dana/gitfs': n },
    accounts: {},
    me: '',
  })
  invalidateMoved(page.queries, rev(1), rev(2))
  await settled(page.queries)
  expect(page.reads).toEqual(onlyAvailableKept)
  page.stop()
})

test('a new base refetches every file query of that change only', async () => {
  const page = await setup()
  refetchOnNewBase(page.queries, at, 'main', 'next')
  await settled(page.queries)
  expect(page.reads).toEqual({
    kept: 1,
    unavailable: 1,
    missing: 1,
    otherChange: 0,
    evidence: 0,
  })
  page.stop()
})

test('the first render and an unchanged base refetch nothing', async () => {
  const page = await setup()
  refetchOnNewBase(page.queries, at, undefined, 'main')
  refetchOnNewBase(page.queries, at, 'main', 'main')
  await settled(page.queries)
  expect(Object.values(page.reads)).toEqual([0, 0, 0, 0, 0])
  page.stop()
})
