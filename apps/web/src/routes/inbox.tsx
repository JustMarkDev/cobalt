import { createFileRoute, redirect } from '@tanstack/react-router'

/** The inbox is the top of the work queue. Old links land there. */
export const Route = createFileRoute('/inbox')({
  beforeLoad: () => {
    throw redirect({ to: '/work', search: { unread: true }, replace: true })
  },
})
