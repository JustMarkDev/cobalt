import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/$handle/$repo/')({
  beforeLoad: ({ params, search }) => {
    const { path, activity } = search as { path?: unknown; activity?: unknown }
    throw redirect({
      to: '/$handle/$repo/$tab',
      params: { ...params, tab: 'code' },
      search: {
        ...(typeof path === 'string' && path ? { path } : {}),
        ...(activity === true || activity === 'true' || activity === 1
          ? { activity: true as const }
          : {}),
      },
    })
  },
})
