import * as React from 'react'
import { createFileRoute, notFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { DocsLayout } from 'fumadocs-ui/layouts/docs'
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from 'fumadocs-ui/layouts/docs/page'
import { useFumadocsLoader } from 'fumadocs-core/source/client'
import { docs, source } from '~/lib/source'
import { baseOptions } from '~/lib/layout.shared'
import { useMDXComponents } from '~/components/mdx'

const DAY = 24 * 60 * 60 * 1000

export const Route = createFileRoute('/docs/$')({
  head: () => ({ meta: [{ title: 'Docs · cobalt' }] }),
  component: Page,
  staleTime: DAY,
  preloadStaleTime: DAY,
  gcTime: DAY,
  loader: async ({ params }) => {
    const slugs = params._splat?.split('/').filter(Boolean) ?? []
    const [path, pageTree] = await Promise.all([resolvePath(slugs), loadTree()])
    await docs.getPage(path)?.preload()
    return { path, pageTree }
  },
})

const pathFn = createServerFn({ method: 'GET' })
  .validator((slugs: Array<string>) => slugs)
  .handler(({ data: slugs }) => {
    const page = source.getPage(slugs)
    if (!page) throw notFound()
    return page.path
  })

const treeFn = createServerFn({ method: 'GET' }).handler(async () =>
  source.serializePageTree(source.getPageTree()),
)

const paths = new Map<string, Promise<string>>()
let tree: ReturnType<typeof treeFn> | null = null

function resolvePath(slugs: Array<string>) {
  const key = slugs.join('/')
  let hit = paths.get(key)
  if (!hit) {
    hit = pathFn({ data: slugs })
    paths.set(key, hit)
    hit.catch(() => paths.delete(key))
  }
  return hit
}

function loadTree() {
  tree ??= treeFn()
  tree.catch(() => (tree = null))
  return tree
}

function DocsSkeleton() {
  return (
    <DocsPage>
      <div aria-hidden="true" className="flex flex-col gap-4">
        <div className="h-9 w-2/5 rounded-md bg-muted" />
        <div className="h-5 w-3/4 rounded-md bg-muted/60" />
        <div className="mt-6 h-40 rounded-md bg-muted/40" />
      </div>
    </DocsPage>
  )
}

function useDocsLandmarks(path: string) {
  React.useEffect(() => {
    document.getElementById('nd-toc')?.setAttribute('role', 'complementary')
    document
      .getElementById('nd-toc')
      ?.setAttribute('aria-label', 'On this page')
    document
      .querySelectorAll('#nd-sidebar header')
      .forEach((h) => h.setAttribute('role', 'none'))
    document
      .querySelectorAll('figure [role="region"]:not([aria-label])')
      .forEach((el, i) => el.setAttribute('aria-label', `Code sample ${i + 1}`))
  }, [path])
}

function Content({ path }: { path: string }) {
  useDocsLandmarks(path)
  const page = docs.getPage(path)
  if (!page) throw new Error(`unknown page: ${path}`)
  const { toc } = React.use(page.load())
  const MDX = page.body
  return (
    <DocsPage toc={toc}>
      <DocsTitle>{page.title}</DocsTitle>
      <DocsDescription>{page.description}</DocsDescription>
      <DocsBody>
        <MDX components={useMDXComponents()} />
      </DocsBody>
    </DocsPage>
  )
}

function Page() {
  const data = useFumadocsLoader(Route.useLoaderData())
  return (
    <DocsLayout {...baseOptions()} tree={data.pageTree}>
      <React.Suspense fallback={<DocsSkeleton />}>
        <Content path={data.path} />
      </React.Suspense>
    </DocsLayout>
  )
}
