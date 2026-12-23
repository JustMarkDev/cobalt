import { describe, expect, test } from 'bun:test'
import { readSarif } from './sarif'
import { asPerson, gitWith, harness } from './testing'
import type { DomainPort } from './domain'

const R = '/repos/dana/gitfs'

const log = (results: Array<unknown>) => ({
  version: '2.1.0',
  runs: [
    {
      tool: {
        driver: {
          name: 'semgrep',
          rules: [
            {
              id: 'python.sqli',
              shortDescription: { text: 'SQL built from user input' },
              help: { text: 'Use parameters.' },
              properties: {
                tags: ['security', 'external/cwe/cwe-89'],
                'security-severity': '8.1',
              },
            },
            {
              id: 'unused-var',
              shortDescription: { text: 'Unused variable' },
              properties: { tags: ['maintainability'] },
            },
          ],
        },
      },
      originalUriBaseIds: { SRCROOT: { uri: 'file:///work/' } },
      results,
    },
  ],
})

const result = (
  ruleId: string,
  uri: string,
  line: number,
  level = 'warning',
) => ({
  ruleId,
  level,
  message: { text: `Found ${ruleId}` },
  locations: [
    {
      physicalLocation: {
        artifactLocation: { uri },
        region: { startLine: line },
      },
    },
  ],
  fixes: [{ description: { text: 'Pass the id as a parameter.' } }],
})

describe('SARIF', () => {
  test('results become normal findings: severity, category, CWE, the fix', () => {
    const { findings, skipped } = readSarif(
      log([
        result('python.sqli', 'file:///work/app/db.py', 12),
        result('unused-var', 'app/x.py', 3, 'note'),
        { ruleId: 'x', message: { text: 'nowhere' } },
      ]),
    )
    expect(findings).toEqual([
      {
        severity: 'high',
        category: 'security',
        rule: 'CWE-89',
        tool: 'semgrep',
        file: 'app/db.py',
        line: 12,
        title: 'SQL built from user input',
        body: 'Found python.sqli\n\nUse parameters.\n\nRule python.sqli.',
        prompt: 'Fix app/db.py line 12: Pass the id as a parameter.',
      },
      expect.objectContaining({
        severity: 'low',
        category: 'quality',
        rule: 'unused-var',
        file: 'app/x.py',
      }),
    ])
    expect(skipped).toEqual(['semgrep x: no file named.'])
    expect(readSarif({}).skipped[0]).toContain('no runs')
  })

  test('a scan of a change raises findings once, on files it touches', async () => {
    const h = harness({ git: gitWith({}) })
    const d = (h.api as unknown as { port: DomainPort }).port
    await d.svc.git.commitFiles!('dana/gitfs', {
      branch: 'scan',
      base: 'main',
      files: [{ path: 'app/db.py', content: 'q = "select " + id\n' }],
      message: 'Query by id',
      author: { name: 'dana', email: 'dana@example.test' },
    })
    const n = (
      await h.call('POST', `${R}/changes`, { body: { branch: 'scan' } })
    ).json.number
    const sarif = log([
      result('python.sqli', 'app/db.py', 1),
      result('unused-var', 'elsewhere.py', 3),
    ])
    const r = await h.call('POST', `${R}/changes/${n}/findings/sarif`, {
      body: { sarif },
    })
    expect(r.status).toBe(201)
    expect(r.json.raised).toHaveLength(1)
    expect(r.json.raised[0]).toMatchObject({
      severity: 'high',
      category: 'security',
      rule: 'CWE-89',
      tool: 'semgrep',
      file: 'app/db.py',
      prompt: 'Fix app/db.py line 1: Pass the id as a parameter.',
    })
    expect(r.json.skipped).toEqual([
      {
        file: 'elsewhere.py',
        line: 3,
        reason: 'Not a file this change touches.',
      },
    ])
    // Sent again: nothing new.
    const again = await h.call('POST', `${R}/changes/${n}/findings/sarif`, {
      body: { sarif },
    })
    expect(again.json.raised).toEqual([])
    expect(again.json.skipped[0].reason).toBe('Already open.')
    // A high security finding holds the change back.
    const l = (await h.call('GET', `${R}/changes/${n}/landability`)).json
    expect(
      l.requirements.find((x: { id: string }) => x.id === 'findings').state,
    ).toBe('fail')
    expect(
      (
        await asPerson(
          h,
          'stranger',
          'POST',
          `${R}/changes/${n}/findings/sarif`,
          {
            sarif,
          },
        )
      ).status,
    ).toBe(403)
  })
})
