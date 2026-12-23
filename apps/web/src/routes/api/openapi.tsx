import { createFileRoute } from '@tanstack/react-router'
import { ApiReference, preloadApiReference } from '~/components/api-reference'

export const Route = createFileRoute('/api/openapi')({
  head: () => ({
    meta: [
      { title: 'API reference · cobalt' },
      {
        name: 'description',
        content:
          'Every cobalt API operation, generated from the OpenAPI document the server runs. Search, read the schemas and send a request with your token.',
      },
    ],
  }),
  component: ApiReferencePage,
  preloadStaleTime: 10 * 60_000,
  loader: () => {
    preloadApiReference()
  },
})

function ApiReferencePage() {
  return (
    <div className="w-full">
      <ApiReference />
    </div>
  )
}
