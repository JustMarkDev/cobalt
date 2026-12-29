import { expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterContextProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import {
  ConvexReactClient as Convex,
  ConvexProviderWithAuth,
} from 'convex/react'
import * as React from 'react'
import { renderToString } from 'react-dom/server'
import { createSampleApi } from '@cobaltforge/api'
import { ChangesPage, CodeTab, DiscussionTab } from './repo-changes'
import type { Repo } from '~/lib/model/data'
import { opQuery } from '~/lib/forge'

const at = { owner: 'dana', repo: 'gitfs', number: '216' }
const patchSets = [1, 2, 3].map((n) => ({ n, when: '', note: '', tree: '' }))

const sample = createSampleApi({
  mount: '/v1',
  base: 'http://localhost/v1',
  htmlBase: 'http://localhost',
  ephemeralSecrets: true,
})
const read = async (path: string) =>
  (await sample.fetch(new Request(`http://localhost/v1${path}`))).json()

const convex = new Convex('https://example.convex.cloud')
const noAuth = () => ({
  isLoading: false,
  isAuthenticated: false,
  fetchAccessToken: () => Promise.resolve(null),
})

function filesAskedBy(
  page: React.ReactNode,
  fill: (queries: QueryClient) => void = () => {},
) {
  const queries = new QueryClient({
    defaultOptions: { queries: { retry: false, queryFn: () => null } },
  })
  fill(queries)
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory(),
  })
  const html = renderToString(
    <ConvexProviderWithAuth client={convex} useAuth={noAuth}>
      <QueryClientProvider client={queries}>
        <RouterContextProvider router={router}>
          <React.Suspense fallback="waiting">{page}</React.Suspense>
        </RouterContextProvider>
      </QueryClientProvider>
    </ConvexProviderWithAuth>,
  )
  const asked = queries
    .getQueryCache()
    .findAll({ queryKey: ['cb', 'patch_sets.files'] })
    .map((q) => (q.queryKey[2] as { patchSet: number }).patchSet)
  queries.clear()
  return { asked, html }
}

test('Summary asks for no patch set files', async () => {
  const path = '/repos/dana/gitfs/changes/216'
  const [change, sets, evidence] = await Promise.all([
    read(`${path}?expand=findings,check_runs`),
    read(`${path}/patch-sets`),
    read(`${path}/evidence`),
  ])
  const { asked, html } = filesAskedBy(
    <ChangesPage repo={{ owner: at.owner, name: at.repo } as Repo} n={216} />,
    (queries) => {
      const expanded = { ...at, expand: 'findings,check_runs' }
      queries.setQueryData<unknown>(
        opQuery('changes.get', expanded).queryKey,
        JSON.stringify(change),
      )
      queries.setQueryData<unknown>(
        opQuery('patch_sets.list', at).queryKey,
        JSON.stringify(sets.data),
      )
      queries.setQueryData<unknown>(
        opQuery('evidence.list', at).queryKey,
        evidence,
      )
    },
  )
  expect(sets.data).toHaveLength(3)
  expect(html).toContain('Cache negative ref lookups')
  expect(html).toContain('Remembers lookups for refs')
  expect(asked).toEqual([])
})

test('Discussion asks for the latest patch set only', () => {
  const { asked } = filesAskedBy(
    <DiscussionTab at={at} patchSets={patchSets} />,
  )
  expect(asked).toEqual([3])
})

test('Code asks for every patch set and shows nothing before they arrive', () => {
  const props = { at, patchSets, list: [], draft: {} }
  const { asked, html } = filesAskedBy(
    <CodeTab {...(props as unknown as React.ComponentProps<typeof CodeTab>)} />,
  )
  expect(asked).toEqual([1, 2, 3])
  expect(html).toContain('waiting')
})
