import type { Landability } from '@cobaltforge/sdk'

export type StatusRow = {
  id: string
  label: string
  detail: string
  state: 'pass' | 'fail' | 'pending'
  goto?: 'code' | 'timeline'
}

/**
 * The rows of a change's status card, from what the API says can land. A
 * rule in dry run never stands in the way; a first-time contributor's checks
 * wait for approval rather than run.
 */
export function statusRows(
  l: Pick<Landability, 'requirements'>,
  approvedBy: Array<string>,
): Array<StatusRow> {
  const req = new Map(l.requirements.map((r) => [r.id, r]))
  const rows: Array<StatusRow> = []
  const shown = (s: string): StatusRow['state'] =>
    s === 'pass' || s === 'na' ? 'pass' : s === 'fail' ? 'fail' : 'pending'

  const ci = req.get('ci-evidence')
  const first = req.get('fork-first-time')
  const waiting = !!first && first.state !== 'pass' && first.state !== 'na'
  if (ci)
    rows.push({
      id: 'checks',
      label:
        ci.state === 'pass'
          ? 'Checks passed'
          : ci.state === 'fail'
            ? 'Checks failed'
            : waiting
              ? 'Checks wait for approval'
              : /running/.test(ci.detail)
                ? 'Checks are running'
                : 'Checks have not started',
      detail: waiting && ci.state === 'pending' ? first.detail : ci.detail,
      state: shown(ci.state),
    })

  const reviewed = req.get('reviewed')
  if (reviewed)
    rows.push({
      id: 'approval',
      label:
        reviewed.state === 'na'
          ? 'Review not required'
          : approvedBy.length
            ? `Approved by ${approvedBy.join(', ')}`
            : reviewed.state === 'fail'
              ? 'Changes requested'
              : 'Needs an approval',
      detail: reviewed.detail,
      state: shown(reviewed.state),
    })

  // Every other rule that applies, as the API words it.
  for (const r of l.requirements) {
    if (
      ['ci-evidence', 'reviewed', 'findings', 'fork-first-time'].includes(r.id)
    )
      continue
    if (r.state === 'na') continue
    rows.push({
      id: r.id,
      label: r.rule,
      detail: r.detail,
      state: shown(r.state),
    })
  }
  return rows
}
