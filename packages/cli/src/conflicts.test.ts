import { describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { forgetConflicts, readResolution, writeConflicts } from './conflicts'
import { conflictsPrompt } from './commands/handoff'
import type { ConflictsRead } from './commands/handoff'

const read: ConflictsRead = {
  head_sha: 'a'.repeat(40),
  base: 'main',
  mergeable: false,
  resolvable: true,
  merged_cleanly: 1,
  files: [
    {
      path: 'docs/tides.md',
      kind: 'content',
      base: 'high\n',
      change: 'low\n',
      merged: '<<<<<<< main\nhigh\n=======\nlow\n>>>>>>> neap\n',
    },
    {
      path: 'old.txt',
      kind: 'delete',
      base: 'kept\n',
      change: null,
      merged: null,
    },
    {
      path: 'logo.png',
      kind: 'binary',
      base: null,
      change: null,
      merged: null,
    },
  ],
}

const clone = () => {
  const root = mkdtempSync(join(tmpdir(), 'cb-conflicts-'))
  mkdirSync(join(root, '.git'))
  return root
}

describe('conflicts in a clone', () => {
  test('written with markers, refused until fixed, then read back', () => {
    const root = clone()
    try {
      expect(writeConflicts(root, 7, read)).toEqual([
        'docs/tides.md',
        'old.txt',
      ])
      expect(readFileSync(join(root, 'docs/tides.md'), 'utf8')).toContain(
        '<<<<<<< main',
      )
      expect(() => readResolution(root, 7)).toThrow('docs/tides.md')
      writeFileSync(join(root, 'docs/tides.md'), 'high and low\n')
      rmSync(join(root, 'old.txt'))
      expect(readResolution(root, 7)).toEqual({
        head: read.head_sha,
        files: { 'docs/tides.md': 'high and low\n', 'old.txt': null },
      })
      forgetConflicts(root, 7)
      expect(existsSync(join(root, '.git', 'cobalt-conflicts-7.json'))).toBe(
        false,
      )
      expect(() => readResolution(root, 7)).toThrow('No conflicts of #7')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('a path that leaves the clone is refused', () => {
    const root = clone()
    try {
      const bad = {
        ...read,
        files: [{ ...read.files[0], path: '../outside.md' }],
      }
      expect(() => writeConflicts(root, 8, bad)).toThrow('not a path inside')
      const git = {
        ...read,
        files: [{ ...read.files[0], path: '.git/hooks/pre-commit' }],
      }
      expect(() => writeConflicts(root, 8, git)).toThrow('not a path inside')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('the agent prompt names the files and the two commands', () => {
    const p = conflictsPrompt(
      'dana/tidewater',
      7,
      { title: 'Neap tides', branch: 'neap', base: 'main' },
      read,
    )
    expect(p).toContain('3 files conflict')
    expect(p).toContain('- docs/tides.md: both sides changed the same lines')
    expect(p).toContain('- old.txt: the change deletes it')
    expect(p).toContain('cb change conflicts 7 --write')
    expect(p).toContain('cb change resolve 7')
    expect(p).toContain('A binary file cannot be merged')
  })
})
