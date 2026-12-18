import { afterEach, expect, test } from 'bun:test'
import { t3Output } from './agent'
import {
  agentChoice,
  handoffBranch,
  t3Flags,
  t3Links,
} from './commands/handoff'

const saved = { ...process.env }
afterEach(() => {
  process.env = { ...saved }
})

test('a T3 Code structured reply becomes findings and its thread', () => {
  const r = t3Output(
    JSON.stringify({
      threadId: 'mcp:1',
      status: 'completed',
      output: {
        summary: 'One problem.',
        findings: [
          {
            severity: 'high',
            category: 'security',
            cwe: 'CWE-89',
            file: 'src/a.ts',
            line: 7,
            title: 'SQL injection',
            body: '',
          },
          { severity: 'urgent', file: 'a.ts', line: 1, title: 'bad' },
        ],
      },
    }),
  )
  expect(r.thread).toBe('mcp:1')
  expect(r.summary).toBe('One problem.')
  expect(r.findings).toEqual([
    {
      severity: 'high',
      category: 'security',
      cwe: 'CWE-89',
      file: 'src/a.ts',
      line: 7,
      title: 'SQL injection',
    },
  ])
})

test('plain text from T3 Code still reads findings tags', () => {
  const r = t3Output(
    'ok <findings>[{"severity":"low","file":"a.ts","line":2,"title":"t"}]</findings>',
  )
  expect(r.thread).toBeNull()
  expect(r.findings).toHaveLength(1)
})

test('the agent for a hand-off comes from flags, then config', () => {
  process.env.CB_HANDOFF_PROVIDER = 'codex'
  process.env.CB_HANDOFF_MODEL = 'gpt-5.5'
  process.env.CB_HANDOFF_EFFORT = 'high'
  expect(t3Flags(agentChoice({ branch: 'cobalt/4-x' }))).toEqual([
    '--provider',
    'codex',
    '--model',
    'gpt-5.5',
    '--option',
    'reasoningEffort=high',
    '--branch',
    'cobalt/4-x',
  ])
  expect(
    t3Flags(agentChoice({ provider: 'claudeAgent', model: 'claude-opus-5-5' })),
  ).toEqual([
    '--provider',
    'claudeAgent',
    '--model',
    'claude-opus-5-5',
    '--option',
    'effort=high',
  ])
})

test('no provider means the project default', () => {
  delete process.env.CB_HANDOFF_PROVIDER
  delete process.env.CB_HANDOFF_MODEL
  process.env.CB_CONFIG_DIR = '/nonexistent-cb-config'
  expect(t3Flags(agentChoice({}))).toEqual([])
  expect(() => agentChoice({ provider: 'codex' })).toThrow()
})

test('a hand-off branch names its subject', () => {
  expect(handoffBranch('#42')).toMatch(/^cobalt\/42-[a-z0-9]+$/)
  expect(handoffBranch('run:7')).toMatch(/^cobalt\/run-7-[a-z0-9]+$/)
})

test('a hand-off tells the T3 Code agent how to link its thread', () => {
  const issue = t3Links(
    'dana/app',
    'issues',
    4,
    'https://cobaltforge.dev/dana/app/issues/4',
  )
  expect(issue).toContain(
    'link_issue with url https://cobaltforge.dev/dana/app/issues/4 and key dana/app#4',
  )
  expect(issue).toContain(
    'url https://cobaltforge.dev/dana/app/changes/<number>, repository dana/app, number <number>, host cobaltforge.dev',
  )
  expect(
    t3Links(
      'dana/app',
      'changes',
      9,
      'http://localhost:3000/dana/app/changes/9',
    ),
  ).toContain('number 9, host localhost:3000')
})
