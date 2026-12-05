import type { Change, CheckRun } from '@cobaltforge/sdk'
import { Chip, Panel } from './bits'
import { StateIcon } from './status-card'
import { useOpMaybe } from '~/lib/forge'

type At = { owner: string; repo: string; number: string }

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

/**
 * Can this change be trusted? What stands behind its newest tree: checks by
 * kind, findings by kind, secrets, dependencies, signatures, and who wrote it.
 */
export function TrustCard({ at, api }: { at: At; api: Change }) {
  const l = useOpMaybe('changes.landability', at)
  const tree = api.head.tree
  // The newest run of each check on the tree that lands.
  const latest = new Map<string, CheckRun>()
  for (const k of api.check_runs ?? [])
    if (k.tree === tree) {
      const had = latest.get(k.key)
      if (!had || had.updated_at < k.updated_at) latest.set(k.key, k)
    }
  const checks = [...latest.values()].filter((k) => k.kind)
  const open = (api.findings ?? []).filter((f) => f.state === 'open')
  const security = open.filter((f) => f.category === 'security')
  const req = (id: string) => l?.requirements.find((r) => r.id === id)
  const rows = [
    req('secrets'),
    req('trust:vulnerabilities'),
    req('trust:signed'),
  ].filter((r): r is NonNullable<typeof r> => !!r)
  const model = api.head.via?.model
  return (
    <Panel className="space-y-3 p-4 text-sm">
      <div className="flex items-center gap-2">
        <span className="font-medium">Trust</span>
        <span className="ml-auto text-xs text-muted-foreground">
          tree {tree}
        </span>
      </div>
      <ul className="space-y-2">
        {checks.length === 0 ? (
          <li className="text-xs text-muted-foreground">
            No lint, type, test, coverage or proof checks on this tree yet.
          </li>
        ) : (
          checks.map((k) => (
            <li key={k.key} className="flex items-center gap-2">
              <StateIcon state={state(k.state)} />
              <span className="font-medium">{KIND_LABEL[k.kind!]}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {k.name}
                {k.coverage !== null && ` · ${k.coverage}%`}
                {k.proof &&
                  ` · ${k.proof.tool}${k.proof.properties !== null ? `, ${k.proof.proved ?? k.proof.properties}/${k.proof.properties} proved` : ''}`}
              </span>
            </li>
          ))
        )}
        <li className="flex items-center gap-2">
          <StateIcon
            state={
              open.some((f) => f.severity === 'high')
                ? 'fail'
                : open.length
                  ? 'pending'
                  : 'pass'
            }
          />
          <span className="font-medium">Findings</span>
          <span className="flex-1 text-xs text-muted-foreground">
            {open.length ? `${open.length} open` : 'None open'}
          </span>
          {security.length > 0 && (
            <Chip tone="danger">{security.length} security</Chip>
          )}
        </li>
        {rows.map((r) => (
          <li key={r.id} className="flex gap-2">
            <StateIcon state={state(r.state)} />
            <div className="min-w-0">
              <p className="font-medium">{r.rule}</p>
              <p className="text-xs break-words text-muted-foreground">
                {r.detail}
              </p>
            </div>
          </li>
        ))}
        <li className="flex items-center gap-2">
          <StateIcon state="na" />
          <span className="font-medium">Written by</span>
          <span className="text-xs text-muted-foreground">
            {model
              ? `Patch set ${api.head.patch_set} with ${model} (declared)`
              : `Patch set ${api.head.patch_set}, no agent declared`}
          </span>
        </li>
      </ul>
    </Panel>
  )
}
