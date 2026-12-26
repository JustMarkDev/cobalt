import * as React from 'react'
import { Link } from '@tanstack/react-router'
import {
  CheckIcon,
  CloudIcon,
  PaperPlaneTiltIcon,
  QuestionIcon,
  RobotIcon,
  TerminalIcon,
  WarningIcon,
} from '@phosphor-icons/react'
import { cn } from 'cn'
import { CopyField } from './repo-shell'
import { Modal } from './bits'
import { Button } from '~/components/ui/button'
import { Tip } from '~/components/ui/tooltip'
import { useWrite } from '~/lib/forge'

export type Sent =
  | { state: 'idle' }
  | { state: 'sending' }
  | { state: 'sent'; agent: boolean; run: number | null }
  | { state: 'failed'; message: string }

type Subject = {
  kind: 'issue' | 'change' | 'run'
  ref: string
  title: string
}

const targets = [
  {
    id: 't3',
    logo: '/logos/t3code.png',
    name: 'T3 Code',
    tip: 'Your machine, a new worktree',
  },
  {
    id: 'boat',
    logo: null,
    name: 'boat.dev',
    tip: 'A fresh cloud machine',
  },
] as const

export function HandOff({
  subject,
  repo,
  label = 'Assign to agent',
}: {
  subject: Subject
  repo: string
  label?: string
}) {
  const [open, setOpen] = React.useState(false)
  const [target, setTarget] =
    React.useState<(typeof targets)[number]['id']>('t3')
  const command = `cb handoff ${subject.ref.replace(/^#/, '')} -R ${repo} --to ${target}`
  const write = useWrite()
  const [sent, setSent] = React.useState<Sent>({ state: 'idle' })
  const [owner, name] = repo.split('/')
  const send = () => {
    setSent({ state: 'sending' })
    void write('handoffs.start', {
      owner,
      repo: name,
      body: { subject: subject.ref.replace(/^#/, ''), to: 't3' },
    }).then((r) =>
      r.error
        ? setSent({ state: 'failed', message: r.error.message })
        : setSent({ state: 'sent', agent: r.data.agent, run: r.data.run }),
    )
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <RobotIcon className="size-4" />
        {label}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={label}
        description={`${subject.ref} ${subject.title}`}
      >
        <div className="grid grid-cols-2 gap-2">
          {targets.map((t) => (
            <Tip key={t.id} label={t.tip}>
              <button
                type="button"
                aria-pressed={target === t.id}
                onClick={() => setTarget(t.id)}
                className={cn(
                  'flex items-center gap-2 rounded-lg border p-3 text-left text-sm font-medium focus-ring',
                  target === t.id
                    ? 'raised border-foreground/60 bg-card'
                    : 'hover:bg-muted',
                )}
              >
                {t.logo ? (
                  <img src={t.logo} alt="" className="size-5 rounded-xs" />
                ) : (
                  <CloudIcon className="size-5" />
                )}
                {t.name}
              </button>
            </Tip>
          ))}
        </div>

        {target === 't3' ? (
          <div className="space-y-3">
            {sent.state === 'sent' && !sent.agent && (
              <div className="space-y-2 text-sm">
                <p className="flex items-center gap-1.5 text-warning">
                  <WarningIcon className="size-4" />
                  No agent online
                </p>
                <CopyField
                  value="cb runner register my-mac --labels t3,reviewer && cb runner start"
                  prefix="$"
                />
              </div>
            )}
            {sent.state === 'failed' && (
              <p className="text-sm text-danger">{sent.message}</p>
            )}
            <div className="flex items-center gap-2">
              <Button
                variant="brand"
                disabled={sent.state === 'sending' || sent.state === 'sent'}
                onClick={send}
              >
                {sent.state === 'sent' ? (
                  <CheckIcon className="size-4" />
                ) : (
                  <PaperPlaneTiltIcon className="size-4" />
                )}
                {sent.state === 'sent' ? 'Sent' : 'Send'}
              </Button>
              {sent.state === 'sent' && sent.run !== null && (
                <span className="font-mono text-xs text-muted-foreground">
                  run #{sent.run}
                </span>
              )}
              <span className="flex-1" />
              <Tip label="How hand-off works">
                <Link
                  to="/docs/$"
                  params={{ _splat: 'cli/agents' }}
                  aria-label="How hand-off works"
                  className="text-muted-foreground hover:text-foreground"
                >
                  <QuestionIcon className="size-4" />
                </Link>
              </Tip>
            </div>
            <details className="text-xs text-muted-foreground">
              <summary className="inline-flex cursor-pointer items-center gap-1.5">
                <TerminalIcon className="size-3.5" />
                CLI
              </summary>
              <div className="mt-2">
                <CopyField value={`${command} --start`} prefix="$" />
              </div>
            </details>
          </div>
        ) : (
          <CopyField value={command} prefix="$" />
        )}
      </Modal>
    </>
  )
}
