import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/uploads/$id')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const { rawAsCaller } = await import('~/lib/effect/services/forge')
        const match = request.headers.get('if-none-match')
        return rawAsCaller(
          request,
          `/uploads/${encodeURIComponent(params.id)}/content`,
          match ? { headers: { 'if-none-match': match } } : {},
        )
      },
    },
  },
})
