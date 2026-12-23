import { expect, test } from 'bun:test'
import { EventLog } from './events'
import { SearchIndex, parseQuery, repoSearchDoc } from './search'
import type { SearchDoc } from './search'

const repo = (full: string, visibility = 'public') => {
  const [owner, name] = full.split('/')
  return repoSearchDoc(
    { id: 'rep_1', owner, name, description: 'Tools', visibility, updated: 1 },
    `https://api.test/repos/${full}`,
  )
}

const issue = (full: string): SearchDoc => ({
  key: 'issue:iss_1',
  type: 'issue',
  id: 'iss_1',
  repo: full,
  number: 4,
  title: 'Blurry print',
  text: 'It is blurry.',
  state: 'open',
  author: 'dana',
  labels: [],
  updated: 1,
  url: `https://api.test/repos/${full}/issues/4`,
})

const index = () => {
  const s = new SearchIndex(
    () => [repo('dana/zine'), issue('dana/zine')],
    new EventLog(Date.now),
  )
  s.ensure()
  return s
}
const find = (s: SearchIndex, q: string) =>
  s.search(parseQuery(q), () => true, '*').map((h) => h.doc)

test('a renamed repository takes its items along', () => {
  const s = index()
  expect(find(s, 'repo:dana/zine blurry')).toHaveLength(1)
  s.putRepo('dana/zine', repo('hollis/mag', 'private'))
  expect(find(s, 'repo:dana/zine blurry')).toHaveLength(0)
  expect(find(s, 'repo:hollis/mag blurry')).toMatchObject([
    { url: 'https://api.test/repos/hollis/mag/issues/4' },
  ])
  expect(find(s, 'type:repo mag')).toMatchObject([{ state: 'private' }])
  expect(s.size).toBe(2)
})

test('a deleted repository leaves with its items', () => {
  const s = index()
  expect(find(s, 'blurry')).toHaveLength(1)
  s.dropRepo('dana/zine')
  expect(find(s, 'blurry')).toHaveLength(0)
  expect(find(s, 'zine')).toHaveLength(0)
  expect(s.size).toBe(0)
})
