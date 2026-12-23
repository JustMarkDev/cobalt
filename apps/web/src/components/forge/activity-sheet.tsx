import * as React from 'react'
import {
  CatchBoundary,
  Link,
  useNavigate,
  useSearch,
} from '@tanstack/react-router'
import { ChartLineIcon } from '@phosphor-icons/react'
import type { Repo } from '~/lib/model/data'
import { buttonVariants } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'

const InsightsPage = React.lazy(() =>
  import('./repo-pages').then((m) => ({ default: m.InsightsPage })),
)

/**
 * A repository's activity: commits, who made them, downloads. A sheet over
 * whatever tab is open, opened by `?activity=1`, so it can be linked to.
 */
export function ActivitySheet({ repo }: { repo: Repo }) {
  const search: { activity?: true } = useSearch({ strict: false })
  const navigate = useNavigate()
  const open = search.activity === true
  return (
    <>
      <Link
        to="."
        search={(s: Record<string, unknown>) => ({
          ...s,
          activity: true as const,
        })}
        className={buttonVariants({ variant: 'outline', size: 'icon' })}
        aria-haspopup="dialog"
        aria-label="Activity"
        title="Activity"
      >
        <ChartLineIcon />
      </Link>
      <Modal
        open={open}
        onClose={() =>
          void navigate({
            to: '.',
            search: (s: Record<string, unknown>) => ({
              ...s,
              activity: undefined,
            }),
            replace: true,
          })
        }
        title="Activity"
        description={`Commits, contributors and downloads of ${repo.owner}/${repo.name}.`}
        wide
      >
        {open && (
          <CatchBoundary
            getResetKey={() => `${repo.owner}/${repo.name}`}
            errorComponent={({ error }) => (
              <p role="alert" className="text-sm text-danger">
                Activity did not load.{' '}
                {error instanceof Error ? error.message : ''}
              </p>
            )}
          >
            <React.Suspense
              fallback={
                <p className="text-sm text-muted-foreground">Loading…</p>
              }
            >
              <InsightsPage repo={repo} />
            </React.Suspense>
          </CatchBoundary>
        )}
      </Modal>
    </>
  )
}
