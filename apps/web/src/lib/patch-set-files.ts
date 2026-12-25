import * as React from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Query, QueryClient } from '@tanstack/react-query'

type At = { owner: string; repo: string; number: string }

export const refetchAfterWrite = (q: Pick<Query, 'queryKey' | 'state'>) => {
  const [root, id] = q.queryKey
  if (root !== 'cb') return false
  if (id !== 'patch_sets.files') return true
  const data = q.state.data as { available?: boolean } | null | undefined
  return data?.available !== true
}

export function refetchOnNewBase(
  queries: QueryClient,
  at: At,
  before: string | undefined,
  base: string,
) {
  if (before === undefined || before === base) return
  void queries.invalidateQueries({ queryKey: ['cb', 'patch_sets.files', at] })
}

export function useFilesFollowBase(at: At, base: string) {
  const queries = useQueryClient()
  const seen = React.useRef<string | undefined>(undefined)
  const { owner, repo, number } = at
  React.useEffect(() => {
    const before = seen.current
    seen.current = base
    refetchOnNewBase(queries, { owner, repo, number }, before, base)
  }, [queries, owner, repo, number, base])
}
