import { describe, expect, test } from 'bun:test'
import { harness } from './testing'
import { DEFAULT_LANDING, parsePolicy, policyYaml } from './policy-file'
import { kindOf, trustRequirements } from './quality'

const R = '/repos/dana/gitfs'
type H = ReturnType<typeof harness>
let sent = 0
const idem = () => ({
  'idempotency-key': `00000000-0000-4000-9000-${String(++sent).padStart(12, '0')}`,
})

describe('checks by kind', () => {
  test('a kind is read from the key and name when not said', () => {
    const k = (key: string, name = key) => kindOf({ key, name })
    expect(k('ci/eslint')).toBe('lint')
    expect(k('ci/tsc')).toBe('typecheck')
    expect(k('ci/test')).toBe('test')
    expect(k('codecov/project')).toBe('coverage')
    expect(k('proofs', 'TLC model check')).toBe('proof')
    expect(k('ci/deploy')).toBeNull()
    expect(kindOf({ key: 'x', name: 'x', quality: { kind: 'lint' } })).toBe(
      'lint',
    )
  })

  test('what trust.require asks, on the tree that lands', () => {
    const check = (
      key: string,
      state: 'pass' | 'fail' | 'pending',
      more = {},
    ) => ({
      id: `chk_${key}`,
      key,
      name: key,
      state,
      tree: 'T',
      updated: 1,
      ...more,
    })
    const reqs = trustRequirements(
      {
        tests: true,
        lint: true,
        typecheck: true,
        coverage: 80,
        proof: ['tla'],
      },
      [
        check('ci/test', 'pass'),
        check('ci/eslint', 'fail'),
        check('cov', 'pass', { quality: { kind: 'coverage', coverage: 72.5 } }),
        check('spec', 'pass', {
          quality: {
            kind: 'proof',
            proof: { tool: 'tla', properties: 4, proved: 4 },
          },
        }),
        check('ci/tsc', 'pass', { tree: 'OTHER' }),
      ],
      'T',
    )
    expect(reqs.map((r) => [r.id, r.state])).toEqual([
      ['trust:tests', 'pass'],
      ['trust:lint', 'fail'],
      ['trust:typecheck', 'pending'],
      ['trust:coverage', 'fail'],
      ['trust:proof', 'pass'],
    ])
    expect(reqs[3].detail).toBe(
      'cov reports 72.5% on tree T; the policy wants 80%.',
    )
    expect(reqs[4].detail).toBe('spec: 4 of 4 properties proved on tree T.')
    // A proof by another prover does not count when the policy names one.
    expect(
      trustRequirements(
        { proof: ['lean'] },
        [
          check('spec', 'pass', {
            quality: { kind: 'proof', proof: { tool: 'tla' } },
          }),
        ],
        'T',
      )[0].state,
    ).toBe('pending')
  })

  test('the policy file reads and writes trust', () => {
    const read = parsePolicy(
      'rules: []\ntrust:\n  require:\n    tests: true\n    coverage: 80\n    proof: [tla, dafny]\n',
      [],
    )
    expect(read.errors).toEqual([])
    expect(read.content!.landing.trust).toEqual({
      tests: true,
      coverage: 80,
      proof: ['tla', 'dafny'],
    })
    const written = policyYaml(read.content!, [], 0)
    expect(written).toContain(
      'trust:\n  require:\n    tests: true\n    coverage: 80\n',
    )
    expect(parsePolicy(written, []).content!.landing.trust).toEqual(
      read.content!.landing.trust,
    )
    const bad = parsePolicy(
      'rules: []\ntrust:\n  require:\n    coverage: 120\n    proof: [z3]\n    speed: fast\n',
      [],
    )
    expect(bad.errors.map((e) => e.path)).toEqual([
      'trust.require.coverage',
      'trust.require.proof',
      'trust.require.speed',
    ])
    expect(DEFAULT_LANDING.trust).toBeUndefined()
  })
})

describe('through the API', () => {
  /** Land a proposal that sets trust.require, as the policy owners would. */
  async function requireTrust(h: H, trust: object) {
    const made = await h.call('POST', `${R}/policy/proposals`, {
      body: { edits: [{ op: 'set_landing', trust }] },
      headers: idem(),
    })
    expect(made.status, made.text).toBe(202)
    const n = made.json.change as number
    await h.call('POST', `${R}/changes/${n}/reviews`, {
      token: h.tokens.hollis,
      body: { state: 'approved' },
    })
    const l = (await h.call('GET', `${R}/changes/${n}/landability`)).json
    await h.call('POST', `${R}/changes/${n}/checks`, {
      body: { key: 'ci/test', state: 'pass', tree: l.tree },
    })
    const ready = (await h.call('GET', `${R}/changes/${n}/landability`)).json
    const landed = await h.call('POST', `${R}/changes/${n}/land`, {
      body: { expected_tree: ready.tree },
    })
    expect(landed.status, landed.text).toBe(200)
  }

  test('a change lands once its lint, coverage and proof show what the policy asks', async () => {
    const h = harness()
    await requireTrust(h, { lint: true, coverage: 80, proof: true })
    const c = await h.call('POST', `${R}/changes`, { body: { branch: 'q1' } })
    const n = c.json.number as number
    const tree = c.json.head.tree as string
    await h.call('POST', `${R}/changes/${n}/reviews`, {
      token: h.tokens.hollis,
      body: { state: 'approved' },
    })
    await h.call('POST', `${R}/changes/${n}/checks`, {
      body: { key: 'ci/test', state: 'pass', tree },
    })
    const ids = async () =>
      (await h.call('GET', `${R}/changes/${n}/landability`)).json.blockers.map(
        (b: { id: string }) => b.id,
      )
    expect(await ids()).toEqual(['trust:lint', 'trust:coverage', 'trust:proof'])

    await h.call('POST', `${R}/changes/${n}/checks`, {
      body: { key: 'ci/oxlint', state: 'pass', tree },
    })
    const cov = await h.call('POST', `${R}/changes/${n}/checks`, {
      body: { key: 'ci/coverage', state: 'pass', tree, coverage: 81.2 },
    })
    expect(cov.json).toMatchObject({ kind: 'coverage', coverage: 81.2 })
    const proof = await h.call('POST', `${R}/changes/${n}/checks`, {
      body: {
        key: 'ci/apalache',
        name: 'Apalache: the lock protocol',
        state: 'pass',
        tree,
        kind: 'proof',
        proof: { tool: 'tla', properties: 3, proved: 3 },
      },
    })
    expect(proof.json).toMatchObject({
      kind: 'proof',
      proof: { tool: 'tla', properties: 3, proved: 3, evidence: null },
    })
    expect(await ids()).toEqual([])
  })
})
