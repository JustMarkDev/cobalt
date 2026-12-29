import { expect, test } from 'bun:test'
import { TEAM_READER } from '@cobaltforge/api/access-rules'
import {
  audienceOf,
  keepsPrivate,
  readersOf,
  stepsBetween,
  withDefaultPrivate,
  withReaders,
} from './visibility'
import type { Step, VisibilityRule } from './visibility'

const team = [TEAM_READER]
const all = ['main', 'a', 'b', 'c']
const seen = (rules: Array<VisibilityRule>) =>
  all.map((b) => audienceOf(rules, b)).join(' ')

const play = (rules: Array<VisibilityRule>, steps: Array<Step>) => {
  const states = [rules]
  for (const s of steps) {
    const now = states[states.length - 1]
    const id = s.op === 'put' ? s.rule.id : s.id
    states.push([
      ...now.filter((r) => r.id !== id),
      ...(s.op === 'put' ? [s.rule] : []),
    ])
  }
  return states
}

test('one branch goes private and back, leaving no rule behind', () => {
  const hidden = withReaders([], 'a', team)
  expect(seen(hidden)).toBe('public team public public')
  expect(withReaders(hidden, 'a', null)).toEqual([])
})

test('branches with the same readers share a rule', () => {
  const rules = withReaders(withReaders([], 'a', ['ines']), 'b', ['ines'])
  expect(rules).toHaveLength(1)
  expect(readersOf(rules, 'b')).toEqual(['ines'])
  expect(seen(rules)).toBe('public people people public')
})

test('a pattern rule spares the one branch made public', () => {
  const rules: Array<VisibilityRule> = [
    {
      id: 'x',
      kind: 'branch',
      patterns: ['deal/*'],
      except: [],
      readers: team,
    },
  ]
  const next = withReaders(rules, 'deal/one', null)
  expect(audienceOf(next, 'deal/one')).toBe('public')
  expect(audienceOf(next, 'deal/two')).toBe('team')
  expect(withReaders(next, 'deal/one', team)).toEqual(rules)
})

test('private by default keeps what is public and hides what comes next', () => {
  const on = withDefaultPrivate([], true, all, 'main')
  expect(keepsPrivate(on)).toBe(true)
  expect(seen(on)).toBe('public public public public')
  expect(audienceOf(on, 'later')).toBe('team')
})

test('named readers are not shut out by private by default', () => {
  const on = withDefaultPrivate(
    withReaders([], 'a', ['ines']),
    true,
    all,
    'main',
  )
  expect(readersOf(on, 'a')).toEqual(['ines'])
  const only = on.filter((r) => r.id === 'unpublished')
  expect(audienceOf(only, 'a')).toBe('public')
})

test('turning private by default off publishes nothing', () => {
  const on = withReaders(withDefaultPrivate([], true, all, 'main'), 'b', team)
  const off = withDefaultPrivate(on, false, all, 'main')
  expect(keepsPrivate(off)).toBe(false)
  expect(seen(off)).toBe('public public team public')
  expect(audienceOf(off, 'later')).toBe('public')
})

test('no step on the way shows a branch that stays private', () => {
  const on = withReaders(withDefaultPrivate([], true, all, 'main'), 'b', team)
  const moves = [
    withDefaultPrivate(on, false, all, 'main'),
    withReaders(on, 'b', ['ines']),
  ]
  for (const to of moves)
    for (const state of play(on, stepsBetween(on, to)))
      expect(audienceOf(state, 'b')).not.toBe('public')
  const people = moves[1]
  for (const state of play(people, stepsBetween(people, on)))
    expect(audienceOf(state, 'b')).not.toBe('public')
})

test('nothing to do is no step', () => {
  const rules = withReaders([], 'a', team)
  expect(stepsBetween(rules, withReaders(rules, 'a', team))).toEqual([])
})
