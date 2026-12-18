import { cn } from 'cn'
import { CpuIcon, MagnifyingGlassIcon, RobotIcon } from '@phosphor-icons/react'
import { Tile, receiptText } from './bits'
import type { Via } from './bits'
import type { BrandIcon } from '~/components/brand-icons'
import { siClaude, siCursor } from '~/components/brand-icons'
import { siCodex, siGooglegemini, siOpencode } from '~/components/agent-icons'
import { readableOn } from '~/components/brand'
import { Tip } from '~/components/ui/tooltip'
import { shownHandle } from '~/lib/shown-handle'

export type ActorKind = 'human' | 'agent' | 'bot' | 'reviewer'

const kindOf = (name: string, kind: ActorKind): ActorKind =>
  kind === 'human' && /(\[bot\]|-bot)(@[\w.-]+)?$/.test(name) ? 'bot' : kind

const tools: Array<[RegExp, BrandIcon]> = [
  [/claude/i, siClaude],
  [/codex|openai|gpt/i, siCodex],
  [/gemini/i, siGooglegemini],
  [/opencode/i, siOpencode],
  [/cursor/i, siCursor],
]

export const toolIcon = (tool: string | null | undefined) =>
  tool ? (tools.find(([re]) => re.test(tool))?.[1] ?? null) : null

function Mark({ icon }: { icon: BrandIcon }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-[60%] fill-current text-(--mark-light) dark:text-(--mark-dark)"
      style={
        {
          '--mark-light': readableOn(icon.hex, 0.98, 4),
          '--mark-dark': readableOn(icon.hex, 0.012, 4.5),
        } as React.CSSProperties
      }
    >
      <path d={icon.path} />
    </svg>
  )
}

export function actorLabel(
  name: string,
  kind: ActorKind,
  via?: Via | null,
): string {
  const receipt = receiptText(via)
  const k = kindOf(name, kind)
  return [shownHandle(name), k === 'human' ? '' : k, receipt]
    .filter(Boolean)
    .join(' · ')
}

export function ActorMark({
  name,
  kind,
  via,
  className,
  tip = true,
}: {
  name: string
  kind: ActorKind
  via?: Via | null
  className?: string
  tip?: boolean
}) {
  kind = kindOf(name, kind)
  const icon = kind === 'human' ? null : toolIcon(via?.tool ?? name)
  const mark =
    kind === 'human' && !icon ? (
      <Tile name={name} round className={cn('size-6 text-xs', className)} />
    ) : (
      <span
        aria-label={actorLabel(name, kind, via)}
        className={cn(
          'inline-flex size-6 shrink-0 items-center justify-center rounded-full border bg-card text-muted-foreground',
          className,
        )}
      >
        {icon ? (
          <Mark icon={icon} />
        ) : kind === 'bot' ? (
          <RobotIcon className="size-[60%]" />
        ) : kind === 'reviewer' ? (
          <MagnifyingGlassIcon className="size-[60%]" />
        ) : (
          <CpuIcon className="size-[60%]" />
        )}
      </span>
    )
  return tip ? (
    <Tip label={actorLabel(name, kind, via)}>
      <span className="inline-flex shrink-0">{mark}</span>
    </Tip>
  ) : (
    mark
  )
}

export function Actor({
  name,
  kind,
  via,
  className,
}: {
  name: string
  kind: ActorKind
  via?: Via | null
  className?: string
}) {
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <ActorMark name={name} kind={kind} via={via} className="size-5" />
      <span>{shownHandle(name)}</span>
    </span>
  )
}
