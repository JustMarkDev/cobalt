import { createFileRoute } from '@tanstack/react-router'
import { serveSsh } from '~/lib/api/ssh-route'

export const Route = createFileRoute('/api/ssh/$')({
  server: { handlers: { GET: serveSsh, POST: serveSsh } },
})
