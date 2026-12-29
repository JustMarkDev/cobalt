import { expect, test } from 'bun:test'
import { AREAS } from './impact'
import type { Expects } from './impact'
import { CHECK_KINDS } from './quality'
import { fromHost, toHost } from './translate'

test('a pull request reads as plain words', () => {
  const body = toHost({
    description: 'Why.',
    expects: { areas: ['dependencies', 'database'], checks: ['test'] },
  })
  expect(body.replace(/<!--.*?-->\n?/g, '').trim()).toBe(
    'Why.\n\nChanges dependencies and database. Lands after: tests.',
  )
})

test('nothing said adds nothing', () => {
  expect(toHost({ description: 'Why.\n' })).toBe('Why.\n')
  expect(fromHost('Why.\n')).toEqual({ description: 'Why.\n' })
})

test('what goes out comes back the same', () => {
  const all: Array<Expects> = [
    { areas: [] },
    { areas: [...AREAS] },
    { checks: [...CHECK_KINDS] },
    { areas: ['ci'], checks: ['proof'] },
  ]
  for (const expects of all)
    for (const description of ['', 'Why.', 'One.\n\n<!-- note -->\n\nTwo.'])
      expect(fromHost(toHost({ description, expects }))).toEqual({
        description,
        expects,
      })
})

test('text added on the host after the block survives', () => {
  const body = `${toHost({ description: 'Why.', expects: { areas: [] } })}\n\n<sub>By dana</sub>`
  expect(fromHost(body)).toEqual({
    description: 'Why.\n\n<sub>By dana</sub>',
    expects: { areas: [] },
  })
})

test('line endings changed by the host still read', () => {
  const body = toHost({ description: 'Why.', expects: { areas: ['ci'] } })
  expect(fromHost(body.replaceAll('\n', '\r\n'))).toEqual({
    description: 'Why.',
    expects: { areas: ['ci'] },
  })
})

test('names cobalt does not know are ignored', () => {
  expect(
    fromHost('<!-- cobalt areas=ci,network -->\nx\n<!-- /cobalt -->'),
  ).toEqual({ description: '', expects: { areas: ['ci'] } })
})

test('sending a body twice does not repeat the block', () => {
  const c = { description: 'Why.', expects: { areas: ['ci'] } as Expects }
  expect(toHost({ ...c, description: toHost(c) })).toBe(toHost(c))
})
