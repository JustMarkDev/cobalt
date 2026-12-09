import { describe, expect, test } from 'bun:test'
import { statusRows } from './change-status'

const req = (id: string, state: string, detail = '', rule = id) => ({
  id,
  rule,
  state: state as 'pass',
  detail,
  needs: null,
  blocking: [],
})

describe('status rows', () => {
  test('a rule in dry run does not stand in the way', () => {
    const rows = statusRows(
      {
        requirements: [
          req('ci-evidence', 'pass', 'ci/test passed.'),
          req(
            'reviewed',
            'na',
            'Dry run, would block: greptile asked for changes.',
          ),
        ],
      },
      [],
    )
    expect(rows.map((r) => [r.label, r.state])).toEqual([
      ['Checks passed', 'pass'],
      ['Review not required', 'pass'],
    ])
  })

  test("a first-time contributor's checks wait for approval", () => {
    const rows = statusRows(
      {
        requirements: [
          req('ci-evidence', 'pending', 'No ci/test result for tree abc yet.'),
          req('fork-first-time', 'pending', 'Runs wait for a maintainer.'),
        ],
      },
      [],
    )
    expect(rows[0]).toMatchObject({
      label: 'Checks wait for approval',
      detail: 'Runs wait for a maintainer.',
      state: 'pending',
    })
  })

  test('other rules show as the API words them', () => {
    const rows = statusRows(
      {
        requirements: [
          req('codeowners', 'pending', 'Needs @dana.', 'Code owners approve'),
          req('skipped', 'na'),
        ],
      },
      [],
    )
    expect(rows).toEqual([
      {
        id: 'codeowners',
        label: 'Code owners approve',
        detail: 'Needs @dana.',
        state: 'pending',
      },
    ])
  })
})
