import * as React from 'react'
import { FlagIcon, LockSimpleIcon, SmileyIcon } from '@phosphor-icons/react'
import { cn } from 'cn'
import { useSignInGate } from './auth'
import { Button } from '~/components/ui/button'
import { Modal } from '~/components/ui/dialog'
import { Field, Textarea } from '~/components/ui/input'
import { Select, SelectItem } from '~/components/ui/select'
import { Dropdown, MenuItem } from '~/components/ui/menu'
import { authClient } from '~/lib/auth/client'
import { useOpMaybe, useWrite } from '~/lib/forge'

const EMOJI = {
  '+1': '👍',
  '-1': '👎',
  laugh: '😄',
  hooray: '🎉',
  confused: '😕',
  heart: '❤️',
  rocket: '🚀',
  eyes: '👀',
} as const
type Reaction = keyof typeof EMOJI

type At = { owner: string; repo: string }

/** Reactions to one subject: counts to toggle, and a picker for the rest. */
export function ReactionBar({ at, subject }: { at: At; subject: string }) {
  const { data: session } = authClient.useSession()
  const gate = useSignInGate()
  const r = useOpMaybe('reactions.list', { ...at, subject })
  const write = useWrite()
  const [error, setError] = React.useState<string | null>(null)
  const toggle = (reaction: Reaction, mine: boolean) =>
    gate(() => {
      setError(null)
      void (
        mine
          ? write('reactions.remove', { ...at, subject, reaction })
          : write('reactions.add', { ...at, body: { subject, reaction } })
      ).then((x) => setError(x.error?.message ?? null))
    })
  const counts = r?.counts ?? []
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {counts.map((c) => (
        <button
          key={c.reaction}
          type="button"
          aria-pressed={c.mine}
          aria-label={`${c.reaction}: ${c.count}`}
          onClick={() => toggle(c.reaction, c.mine)}
          className={cn(
            'inline-flex h-7 items-center gap-1 rounded-full border px-2 text-xs tabular-nums focus-ring hover:bg-muted',
            c.mine && 'border-brand/50 bg-brand/10',
          )}
        >
          <span aria-hidden>{EMOJI[c.reaction]}</span>
          {c.count}
        </button>
      ))}
      <Dropdown
        align="start"
        className="min-w-0"
        trigger={
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label="Add a reaction"
            onClick={session ? undefined : () => gate()}
          >
            <SmileyIcon />
          </Button>
        }
      >
        <div className="flex gap-0.5">
          {(Object.keys(EMOJI) as Array<Reaction>).map((k) => {
            const mine = counts.some((c) => c.reaction === k && c.mine)
            return (
              <MenuItem
                key={k}
                aria-label={k}
                onClick={() => toggle(k, mine)}
                className={cn('px-1.5 text-base', mine && 'bg-brand/10')}
              >
                {EMOJI[k]}
              </MenuItem>
            )
          })}
        </div>
      </Dropdown>
      {session && <ReportButton at={at} subject={subject} />}
      {error && <span className="text-xs text-danger">{error}</span>}
    </div>
  )
}

const REPORT_REASONS = [
  ['spam', 'Spam'],
  ['abuse', 'Abuse or harassment'],
  ['off-topic', 'Off-topic'],
  ['other', 'Something else'],
] as const
type ReportReason = (typeof REPORT_REASONS)[number][0]

/** Tell the maintainers something here is wrong. */
export function ReportButton({ at, subject }: { at: At; subject: string }) {
  const [open, setOpen] = React.useState(false)
  const [reason, setReason] = React.useState<ReportReason>('spam')
  const [note, setNote] = React.useState('')
  const [state, setState] = React.useState('idle')
  const write = useWrite()
  return (
    <>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label="Report"
        title="Report"
        onClick={() => {
          setOpen(true)
          setState('idle')
        }}
      >
        <FlagIcon />
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Report"
        description="The owners and admins of this repository see it. They are told who sent it."
      >
        {state === 'sent' ? (
          <div className="space-y-4 text-sm">
            <p>Sent. Thanks for telling them.</p>
            <div className="flex justify-end">
              <Button onClick={() => setOpen(false)}>Close</Button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              void write('reports.create', {
                ...at,
                body: { subject, reason, note },
              }).then((r) => setState(r.error ? r.error.message : 'sent'))
            }}
          >
            <Field label="Why">
              <Select
                value={reason}
                onValueChange={(v) =>
                  setReason(
                    REPORT_REASONS.find(([k]) => k === v)?.[0] ?? 'other',
                  )
                }
              >
                {REPORT_REASONS.map(([k, label]) => (
                  <SelectItem key={k} value={k}>
                    {label}
                  </SelectItem>
                ))}
              </Select>
            </Field>
            <Field label="Note" hint="Optional. What should they look at?">
              <Textarea
                value={note}
                rows={3}
                maxLength={2000}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <div className="flex items-center justify-end gap-3">
              {state !== 'idle' && (
                <span className="mr-auto text-sm text-danger">{state}</span>
              )}
              <Button
                type="button"
                variant="ghost"
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="brand">
                Send report
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  )
}

const REASONS = ['off-topic', 'too heated', 'resolved', 'spam'] as const

/** The banner on a locked conversation. */
export function LockedBanner({
  locked,
}: {
  locked: { reason: string; by: string; at: string } | null
}) {
  if (!locked) return null
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-xl border bg-muted/40 px-4 py-2.5 text-sm"
    >
      <LockSimpleIcon className="size-4 text-muted-foreground" />
      <span>
        Locked as <b className="font-medium">{locked.reason}</b> by {locked.by}.
        Only people with write access comment.
      </span>
    </div>
  )
}

/** Lock or unlock, for owners and admins. */
export function LockButton({
  at,
  kind,
  number,
  locked,
}: {
  at: At
  kind: 'issue' | 'change'
  number: number
  locked: boolean
}) {
  const perm = useOpMaybe('repos.permission', at)
  const write = useWrite()
  const [error, setError] = React.useState<string | null>(null)
  if (!perm?.admin) return null
  const done = (r: { error: { message: string } | null }) =>
    setError(r.error?.message ?? null)
  const target = { ...at, number: String(number) }
  if (locked)
    return (
      <Button
        size="sm"
        onClick={() =>
          void (
            kind === 'issue'
              ? write('issues.unlock', { ...at, number })
              : write('changes.unlock', target)
          ).then(done)
        }
        title={error ?? undefined}
      >
        <LockSimpleIcon /> Unlock
      </Button>
    )
  return (
    <Dropdown
      trigger={
        <Button size="sm" title={error ?? undefined}>
          <LockSimpleIcon /> Lock
        </Button>
      }
    >
      {REASONS.map((reason) => (
        <MenuItem
          key={reason}
          onClick={() =>
            void (
              kind === 'issue'
                ? write('issues.lock', { ...at, number, body: { reason } })
                : write('changes.lock', { ...target, body: { reason } })
            ).then(done)
          }
        >
          Lock as {reason}
        </MenuItem>
      ))}
    </Dropdown>
  )
}
