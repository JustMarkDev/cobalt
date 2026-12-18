import * as React from 'react'
import {
  BellIcon,
  BellSimpleRingingIcon,
  BellSlashIcon,
  CheckIcon,
} from '@phosphor-icons/react'
import type { Watch } from '@cobaltforge/sdk'
import { useSignInGate } from './auth'
import { Button } from '~/components/ui/button'
import { Dropdown, MenuItem, MenuSeparator } from '~/components/ui/menu'
import { authClient } from '~/lib/auth/client'
import { useOpMaybe, useWrite } from '~/lib/forge'

type Level = Watch['effective']

const levels: Array<{ id: Level; label: string; hint: string }> = [
  {
    id: 'all',
    label: 'All activity',
    hint: 'Every new issue, change, comment, review, landing and close.',
  },
  {
    id: 'participating',
    label: 'Participating',
    hint: 'Only what is about you: your work, assignments, threads, mentions.',
  },
  {
    id: 'none',
    label: 'Ignore',
    hint: 'Nothing, except when someone @mentions you.',
  },
]

const icons = {
  all: BellSimpleRingingIcon,
  participating: BellIcon,
  none: BellSlashIcon,
} satisfies Record<Level, React.ComponentType>

const short: Record<Level, string> = {
  all: 'Watching',
  participating: 'Watch',
  none: 'Ignoring',
}

/**
 * How much of a repository, issue or change reaches you. Without a subject
 * it is the repository's level; with one, that issue's or change's, which
 * wins over the repository's until reset.
 */
export function WatchButton({
  owner,
  repo,
  subject,
  size,
  iconOnly = false,
}: {
  owner: string
  repo: string
  subject?: `issue:${number}` | `change:${number}`
  size?: 'sm'
  iconOnly?: boolean
}) {
  const { data: session } = authClient.useSession()
  const gate = useSignInGate()
  const at = { owner, repo, ...(subject ? { subject } : {}) }
  const watch = useOpMaybe('watches.get', at, Boolean(session))
  const write = useWrite()
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const effective: Level = watch?.effective ?? 'participating'
  const Icon = icons[effective]
  const set = async (level: Level | null) => {
    setBusy(true)
    setError(null)
    const r = await write('watches.set', {
      owner,
      repo,
      body: { ...(subject ? { subject } : {}), level },
    })
    setBusy(false)
    if (r.error) setError(r.error.message)
  }
  const what = subject ? subject.split(':')[0] : 'repository'
  const label = `Notifications for this ${what}: ${levels.find((l) => l.id === effective)?.label}`
  const button = (
    <Button
      size={iconOnly ? (size === 'sm' ? 'icon-sm' : 'icon') : size}
      disabled={busy || (Boolean(session) && !watch)}
      aria-label={label}
      title={error ?? (iconOnly ? label : undefined)}
    >
      <Icon /> {!iconOnly && short[effective]}
    </Button>
  )
  if (!session) return React.cloneElement(button, { onClick: () => gate() })
  return (
    <Dropdown trigger={button} className="w-72">
      {levels.map((l) => (
        <MenuItem
          key={l.id}
          onClick={() => void set(l.id)}
          className="items-start"
        >
          <span className="mt-0.5 size-4 shrink-0">
            {effective === l.id && <CheckIcon />}
          </span>
          <span className="min-w-0">
            <span className="block font-medium">{l.label}</span>
            <span className="block text-xs text-muted-foreground">
              {l.hint}
            </span>
          </span>
        </MenuItem>
      ))}
      {watch?.level && (
        <>
          <MenuSeparator />
          <MenuItem onClick={() => void set(null)}>
            <span className="size-4 shrink-0" />
            {subject
              ? `Use the repository's level (${levels.find((l) => l.id === (watch.repository_level ?? 'participating'))?.label})`
              : 'Back to the default (Participating)'}
          </MenuItem>
        </>
      )}
      {error && (
        <p role="alert" className="px-2 py-1.5 text-xs text-danger">
          {error}
        </p>
      )}
    </Dropdown>
  )
}
