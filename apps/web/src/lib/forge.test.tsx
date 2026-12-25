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

const at = { owner: 'dana', repo: 'gitfs' }

async function setup() {
  let reads = 0
  let writes = 0
  const queries = new QueryClient()
  const convex = {
    mutation: () => {
      writes++
      return Promise.resolve('null')
    },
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
  const stop = new QueryObserver(queries, {
    queryKey: ['cb', 'changes.get', at],
    queryFn: () => ++reads,
    staleTime: Infinity,
  }).subscribe(() => {})
  await queries.refetchQueries()
  reads = 0
  return {
    write: write!,
    reads: () => reads,
    writes: () => writes,
    stop: () => {
      stop()
      queries.clear()
    },
  }
}

const body = { session: 'web-1', path: null, leave: false }

test('presence heartbeats do not refetch the page', async () => {
  const page = await setup()
  await page.write('changes.presence.put', { ...at, number: '1', body })
  await page.write('issues.presence.put', { ...at, number: 1, body })
  expect(page.writes()).toBe(2)
  expect(page.reads()).toBe(0)
  page.stop()
})

test('every other write refetches the page', async () => {
  const page = await setup()
  await page.write('changes.seen.put', {
    ...at,
    number: '1',
    body: { paths: ['a.ts'] },
  })
  expect(page.writes()).toBe(1)
  expect(page.reads()).toBe(1)
  page.stop()
})
