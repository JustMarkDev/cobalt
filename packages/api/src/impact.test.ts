import { describe, expect, test } from 'bun:test'
import { areasOf, expectsOf, impactOf, mergeExpects } from './impact'
import type { Expects } from './impact'
import { harness } from './testing'

const R = '/repos/dana/gitfs'

const over = (
  files: Array<string>,
  expects?: Expects,
  checks: Array<any> = [],
) =>
  impactOf({
    ...(expects ? { expects } : {}),
    checks,
    head: { tree: 't1', files: Object.fromEntries(files.map((f) => [f, {}])) },
  })

describe('what a change affects', () => {
  test('comes from the paths it touches', () => {
    expect(
      areasOf([
        'src/a.ts',
        'apps/web/package.json',
        '.github/workflows/ci.yml',
        'db/migrations/1.sql',
        '.env.schema',
      ]).map((a) => a.area),
    ).toEqual(['ci', 'dependencies', 'environment', 'database'])
    expect(areasOf(['src/env.ts', 'docs/packages.md'])).toEqual([])
  })

  test('reads as a sentence', () => {
    expect(over(['src/a.ts']).summary).toBe('Changes code only')
    expect(over(['package.json', 'a.sql', 'Dockerfile']).summary).toBe(
      'Changes dependencies, database and infrastructure',
    )
  })

  test('is unexpected only when someone said what to expect', () => {
    expect(over(['src/a.ts']).state).toBe('none')
    expect(over(['package.json']).state).toBe('unconfirmed')
    expect(over(['package.json'], { checks: ['test'] }).state).toBe(
      'unconfirmed',
    )
    expect(over(['package.json'], { areas: ['dependencies'] }).state).toBe(
      'expected',
    )
    expect(
      over(['package.json', 'a.sql'], { areas: ['database'] }),
    ).toMatchObject({ state: 'unexpected', unexpected: ['dependencies'] })
  })

  test('a check counts only on the head tree', () => {
    const check = (tree: string, state: string, updated = 1) => ({
      key: 'ci/test',
      name: 'ci/test',
      tree,
      state,
      updated,
    })
    const state = (checks: Array<unknown>) =>
      over(['a.ts'], { checks: ['test'] }, checks).checks[0].state
    expect(state([])).toBe('pending')
    expect(state([check('t0', 'pass')])).toBe('pending')
    expect(state([check('t1', 'pass')])).toBe('pass')
    expect(state([check('t1', 'pass'), check('t1', 'fail', 2)])).toBe('fail')
  })
})

test('expectations keep the part that was not sent, and null forgets them', () => {
  const had: Expects = { areas: ['ci'], checks: ['test'] }
  expect(mergeExpects(had, { areas: [] })).toEqual({
    areas: [],
    checks: ['test'],
  })
  expect(mergeExpects(had, { checks: [] })).toEqual({ areas: ['ci'] })
  expect(mergeExpects(had, null)).toBeUndefined()
  expect(expectsOf({ areas: ['nope', 'ci'] })).toEqual({ areas: ['ci'] })
})

describe('over the API', () => {
  const rule = async (h: ReturnType<typeof harness>) =>
    (await h.call('GET', `${R}/changes/215/policy`)).json.requirements.find(
      (r: { id: string }) => r.id === 'impact',
    )

  test('enforced, the refusal carries the request that settles it', async () => {
    const h = harness()
    const before = (await h.call('GET', `${R}/changes/215`)).json
    expect(before.impact.state).toBe('unconfirmed')
    expect((await rule(h)).state).toBe('na')
    await h.call('PATCH', `${R}/policy/rules/impact`, {
      body: { mode: 'enforce' },
    })
    const refused = await rule(h)
    expect(refused).toMatchObject({
      state: 'fail',
      needs: { confirm: ['dependencies'] },
    })
    const settled = await h.call('PATCH', `${R}/changes/215`, {
      body: refused.needs.body,
    })
    expect(settled.status).toBe(200)
    expect(settled.json.impact.state).toBe('expected')
    expect(settled.json.description).toBe(before.description)
    expect((await rule(h)).state).toBe('pass')
  })

  test('a new change says what to expect, and only known areas are taken', async () => {
    const h = harness()
    const make = (expects: unknown) =>
      h.call('POST', `${R}/changes`, {
        body: { branch: 'expects', title: 't', expects },
      })
    expect((await make({ areas: ['network'] })).status).toBe(400)
    const made = await make({ areas: [], checks: ['proof'] })
    expect(made.status).toBe(201)
    expect(made.json.impact.checks).toEqual([
      { kind: 'proof', state: 'pending' },
    ])
  })
})
