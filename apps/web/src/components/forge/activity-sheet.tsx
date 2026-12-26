import * as React from 'react'
import { ChartLineIcon } from '@phosphor-icons/react'
import type { Repo } from '~/lib/model/data'
import { Sheet } from '~/components/ui/dialog'

const InsightsPage = React.lazy(() =>
  import('./repo-pages').then((m) => ({ default: m.InsightsPage })),
)

export function ActivitySheet({ repo }: { repo: Repo }) {
  return (
    <Sheet
      param="activity"
      label="Activity"
      description={`Commits, contributors and downloads of ${repo.owner}/${repo.name}.`}
      icon={<ChartLineIcon />}
    >
      <InsightsPage repo={repo} />
    </Sheet>
  )
}
