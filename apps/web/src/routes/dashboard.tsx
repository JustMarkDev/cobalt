import { createFileRoute, redirect } from '@tanstack/react-router'

/** The dashboard became the work queue. Old links land there. */
export const Route = createFileRoute('/dashboard')({
  beforeLoad: () => {
    throw redirect({ to: '/work', replace: true })
  },
})
