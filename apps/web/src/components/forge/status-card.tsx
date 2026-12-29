import {
  CheckCircleIcon,
  DotsThreeCircleIcon,
  GitMergeIcon,
  MinusIcon,
  XCircleIcon,
} from '@phosphor-icons/react'
import { Panel } from './bits'
import { Button } from '~/components/ui/button'

export function StateIcon({
  state,
}: {
  state: 'pass' | 'fail' | 'pending' | 'na'
}) {
  if (state === 'pass')
    return <CheckCircleIcon className="size-4 text-success" />
  if (state === 'fail') return <XCircleIcon className="size-4 text-danger" />
  if (state === 'pending')
    return <DotsThreeCircleIcon className="size-4 text-warning" />
  return <MinusIcon className="size-4 text-muted-foreground" />
}

export type StatusItem = {
  id: string
  label: string
  detail: string
  state: 'pass' | 'fail' | 'pending'
  goto?: 'code' | 'timeline'
}

export function StatusCard({
  items,
  landing,
  canLand,
  changeId,
  draft,
  onLand,
  onGoto,
  landedText = 'Landed',
}: {
  items: Array<StatusItem>
  landing: 'idle' | 'landing' | 'landed'
  canLand: boolean
  changeId: string
  draft?: boolean
  onLand: () => void
  onGoto?: (tab: 'code' | 'timeline') => void
  landedText?: string
}) {
  return (
    <Panel className="overflow-hidden p-2">
      <ul className="empty:hidden">
        {items.map((i) =>
          i.id === 'loading' && i.label === 'Rules' ? (
            <li key={i.id} aria-label="Loading" className="space-y-2 p-2">
              <div className="h-7 animate-pulse rounded-md bg-muted" />
              <div className="h-7 w-2/3 animate-pulse rounded-md bg-muted" />
            </li>
          ) : (
            <li key={i.id}>
              <button
                type="button"
                disabled={!i.goto || !onGoto}
                onClick={() => i.goto && onGoto?.(i.goto)}
                title={(i.state === 'pass' && i.detail) || undefined}
                className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left enabled:hover:bg-muted/60"
              >
                <span className="mt-0.5">
                  <StateIcon state={i.state} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{i.label}</span>
                  {i.state !== 'pass' && i.detail && (
                    <span className="block text-sm text-muted-foreground">
                      {i.detail}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ),
        )}
      </ul>
      <div className="space-y-2 pt-3">
        {landing === 'landed' ? (
          <div className="flex items-center gap-2 rounded-lg bg-merged/10 px-4 py-3 font-medium text-merged">
            <GitMergeIcon className="size-4" />
            {landedText}
          </div>
        ) : (
          <Button
            variant={canLand ? 'brand' : 'outline'}
            size="lg"
            className="w-full"
            disabled={!canLand || landing === 'landing'}
            onClick={onLand}
          >
            <GitMergeIcon />
            {landing === 'landing'
              ? 'Landing'
              : draft
                ? 'Draft'
                : `Land #${changeId}`}
          </Button>
        )}
      </div>
    </Panel>
  )
}
