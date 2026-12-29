import type { Change, CheckRun } from '@cobaltforge/sdk'
import { Chip, Panel } from './bits'
import { ActorMark } from './actor'
import { StateIcon } from './status-card'

const KIND_LABEL: Record<NonNullable<CheckRun['kind']>, string> = {
  test: 'Tests',
  lint: 'Lint',
  typecheck: 'Types',
  coverage: 'Coverage',
  proof: 'Proof',
  build: 'Build',
  scan: 'Scan',
}

const state = (s: string) =>
  s === 'pass' ? 'pass' : s === 'fail' ? 'fail' : s === 'na' ? 'na' : 'pending'

export function TrustCard({ api }: { api: Change }) {
  const tree = api.head.tree
  const latest = new Map<string, CheckRun>()
  for (const k of api.check_runs ?? [])
    if (k.tree === tree) {
      const had = latest.get(k.key)
      if (!had || had.updated_at < k.updated_at) latest.set(k.key, k)
    }
  const checks = [...latest.values()].filter((k) => k.kind)
  const open = (api.findings ?? []).filter((f) => f.state === 'open')
  const security = open.filter((f) => f.category === 'security')
  const model = api.head.via?.model
  const waiting = api.impact.checks.filter(
    (x) => !checks.some((k) => k.kind === x.kind),
  )
  if (!checks.length && !waiting.length && !security.length && !model)
    return null
  return (
    <Panel className="space-y-3 p-4 text-sm">
      <p className="font-medium">Checks</p>
      <ul className="space-y-2">
        {checks.map((k) => (
          <li key={k.key} className="flex items-center gap-2">
            <StateIcon state={state(k.state)} />
            <span className="font-medium">{KIND_LABEL[k.kind!]}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {k.name}
              {k.coverage !== null && ` ${k.coverage}%`}
              {k.proof &&
                ` · ${k.proof.tool}${k.proof.properties !== null ? `, ${k.proof.proved ?? k.proof.properties}/${k.proof.properties} proved` : ''}`}
            </span>
          </li>
        ))}
        {waiting.map((x) => (
          <li key={x.kind} className="flex items-center gap-2">
            <StateIcon state="pending" />
            <span className="font-medium">{KIND_LABEL[x.kind]}</span>
          </li>
        ))}
        {security.length > 0 && (
          <li className="flex items-center gap-2">
            <StateIcon state="fail" />
            <span className="font-medium">Security</span>
            <Chip tone="danger">{security.length}</Chip>
          </li>
        )}
        {model && (
          <li className="flex items-center gap-2">
            <ActorMark
              name={model}
              kind="agent"
              via={api.head.via}
              className="size-4"
            />
            <span className="font-medium">Written by</span>
            <span className="text-xs text-muted-foreground">{model}</span>
          </li>
        )}
      </ul>
    </Panel>
  )
}
