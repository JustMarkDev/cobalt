import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/$handle/$repo/changes/$n')({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: '/$handle/$repo/$tab',
      params: { handle: params.handle, repo: params.repo, tab: 'changes' },
      search: { n: Number(params.n) },
      statusCode: 301,
    })
  },
})
