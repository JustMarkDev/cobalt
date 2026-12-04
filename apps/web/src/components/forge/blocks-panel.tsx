import * as React from 'react'
import { SectionLabel } from './bits'
import { Button } from '~/components/ui/button'
import { Input } from '~/components/ui/input'
import { useOp, useWrite } from '~/lib/forge'
import { timeAgo } from '~/lib/repo'

/** People an account has blocked, and blocking one more. */
export function BlocksPanel({
  account,
  who,
}: {
  account: string
  /** "you" or the organization's name, for the explanation */
  who: string
}) {
  const list = useOp('blocks.list', { account }).data
  const write = useWrite()
  const [handle, setHandle] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)
  const done = (r: { error: { message: string } | null }) => {
    setError(r.error?.message ?? null)
    if (!r.error) setHandle('')
  }
  return (
    <section className="space-y-3">
      <SectionLabel>Blocked people</SectionLabel>
      <p className="text-sm text-muted-foreground">
        Someone blocked by {who} cannot open issues or changes, comment, review
        or react in {who === 'you' ? 'your' : 'its'} repositories. They can
        still read public ones.
      </p>
      <form
        className="flex max-w-md gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const h = handle.trim().replace(/^@/, '')
          if (h) void write('blocks.add', { account, handle: h }).then(done)
        }}
      >
        <Input
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          placeholder="handle"
          aria-label="Handle to block"
          className="font-mono"
        />
        <Button type="submit" variant="danger" disabled={!handle.trim()}>
          Block
        </Button>
      </form>
      {error && <p className="text-sm text-danger">{error}</p>}
      {list.length > 0 && (
        <ul className="divide-y rounded-xl border text-sm">
          {list.map((b) => (
            <li key={b.handle} className="flex items-center gap-3 px-3 py-2">
              <span className="font-mono font-medium">{b.handle}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                by {b.by} · {timeAgo(b.created_at)}
              </span>
              <Button
                size="sm"
                onClick={() =>
                  void write('blocks.remove', {
                    account,
                    handle: b.handle,
                  }).then(done)
                }
              >
                Unblock
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
