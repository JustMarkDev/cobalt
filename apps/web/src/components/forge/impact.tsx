import * as React from 'react'
import {
  CheckIcon,
  CloudIcon,
  DatabaseIcon,
  FileCodeIcon,
  GearSixIcon,
  KeyIcon,
  PackageIcon,
  PlugsConnectedIcon,
  ShieldCheckIcon,
  WarningIcon,
} from '@phosphor-icons/react'
import { cn } from 'cn'
import { AREAS } from '@cobaltforge/api/impact'
import type { Change, ChangeImpact } from '@cobaltforge/sdk'
import { ErrorLine } from './bits'
import { badgeVariants } from '~/components/ui/badge'
import { Dropdown, MenuItem, MenuSeparator } from '~/components/ui/menu'
import { useWrite } from '~/lib/forge'

export type AreaName = ChangeImpact['areas'][number]['area']

export const areaLook: Record<
  AreaName,
  { label: string; Icon: typeof PackageIcon }
> = {
  rules: { label: 'Rules', Icon: ShieldCheckIcon },
  ci: { label: 'CI', Icon: GearSixIcon },
  dependencies: { label: 'Dependencies', Icon: PackageIcon },
  environment: { label: 'Environment', Icon: KeyIcon },
  database: { label: 'Database', Icon: DatabaseIcon },
  api: { label: 'API', Icon: PlugsConnectedIcon },
  infrastructure: { label: 'Infrastructure', Icon: CloudIcon },
}

function AreaText({ area }: { area: ChangeImpact['areas'][number] }) {
  const { label, Icon } = areaLook[area.area]
  const odd = area.expected === false
  return (
    <>
      {odd ? <WarningIcon /> : <Icon />}
      {label}
      {odd && <span className="sr-only">unexpected</span>}
    </>
  )
}

export function AreaTags({ impact }: { impact: ChangeImpact }) {
  return impact.areas.map((a) => (
    <span
      key={a.area}
      title={a.expected === false ? 'Unexpected' : undefined}
      className={badgeVariants({
        tone: a.expected === false ? 'warning' : 'outline',
      })}
    >
      <AreaText area={a} />
    </span>
  ))
}

export function ImpactRow({
  at,
  api,
  canEdit,
  onFiles,
}: {
  at: { owner: string; repo: string; number: string }
  api: Change
  canEdit: boolean
  onFiles: () => void
}) {
  const { areas, unexpected } = api.impact
  const write = useWrite()
  const [error, setError] = React.useState<string | null>(null)
  if (!areas.length) return null
  const editable = canEdit && (api.state === 'open' || api.state === 'draft')
  const confirm = (area: AreaName) => {
    const settled = areas
      .filter((a) => a.expected || a.area === area)
      .map((a) => a.area)
    void write('changes.update', {
      ...at,
      body: { expects: { areas: AREAS.filter((a) => settled.includes(a)) } },
    }).then((r) => setError(r.error?.message ?? null))
  }
  return (
    <div className="space-y-2">
      <ul aria-label="Affects" className="flex flex-wrap gap-1.5">
        {areas.map((a) => (
          <li key={a.area}>
            <Dropdown
              align="start"
              className="max-w-80"
              trigger={
                <button
                  type="button"
                  className={cn(
                    badgeVariants({
                      tone: a.expected === false ? 'warning' : 'muted',
                    }),
                    'h-7 gap-1.5 rounded-md px-2.5 text-[13px] focus-ring hover:text-foreground aria-expanded:text-foreground [&_svg]:size-4',
                  )}
                >
                  <AreaText area={a} />
                </button>
              }
            >
              {a.paths.map((p) => (
                <MenuItem key={p} onClick={onFiles}>
                  <FileCodeIcon className="shrink-0" />
                  <span className="truncate font-mono text-xs">{p}</span>
                </MenuItem>
              ))}
              {a.files > a.paths.length && (
                <MenuItem onClick={onFiles}>
                  {a.files - a.paths.length} more
                </MenuItem>
              )}
              {editable && unexpected.includes(a.area) && (
                <>
                  <MenuSeparator />
                  <MenuItem onClick={() => confirm(a.area)}>
                    <CheckIcon /> Expected
                  </MenuItem>
                </>
              )}
            </Dropdown>
          </li>
        ))}
      </ul>
      <ErrorLine error={error} />
    </div>
  )
}
