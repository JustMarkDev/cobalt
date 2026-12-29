import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  filterAdvertisement,
  filterListing,
  readUploadRequest,
  visibleTips,
} from './filter'
import { concat, pkt } from './transfer'

const enc = new TextEncoder()
const dec = new TextDecoder()
const work = mkdtempSync(join(tmpdir(), 'git-filter-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))

const git = (args: Array<string>, stdin?: Uint8Array, version = '0') => {
  const r = Bun.spawnSync(['git', ...args], {
    cwd: join(work, 'repo'),
    stdin,
    env: {
      PATH: process.env.PATH ?? '',
      GIT_PROTOCOL: `version=${version}`,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Dana',
      GIT_AUTHOR_EMAIL: 'dana@example.com',
      GIT_COMMITTER_NAME: 'Dana',
      GIT_COMMITTER_EMAIL: 'dana@example.com',
    },
  })
  if (r.exitCode !== 0) throw new Error(r.stderr.toString())
  return new Uint8Array(r.stdout)
}
const said = (args: Array<string>) => dec.decode(git(args)).trim()
const sees = (ref: string) => !ref.startsWith('refs/heads/deal/')

beforeAll(() => {
  mkdirSync(join(work, 'repo'))
  git(['init', '-q', '-b', 'main'])
  writeFileSync(join(work, 'repo', 'a.txt'), 'open\n')
  git(['add', '-A'])
  git(['commit', '-qm', 'open'])
  git(['tag', '-am', 'one', 'v1'])
  git(['checkout', '-qb', 'deal/acme'])
  writeFileSync(join(work, 'repo', 'b.txt'), 'closed\n')
  git(['add', '-A'])
  git(['commit', '-qm', 'closed'])
  git(['checkout', '-q', 'main'])
})

for (const service of ['upload-pack', 'receive-pack'])
  for (const version of ['0', '1'])
    test(`${service} v${version} leaves a hidden branch out of the refs`, () => {
      const raw = git(
        [service, '--http-backend-info-refs', '.'],
        undefined,
        version,
      )
      expect(dec.decode(raw)).toContain('refs/heads/deal/acme')
      const text = dec.decode(filterAdvertisement(raw, sees)!)
      expect(text).not.toContain('deal/acme')
      expect(text).not.toContain(said(['rev-parse', 'deal/acme']))
      expect(text).toContain('refs/heads/main')
      expect(text.match(/\0/g)).toHaveLength(1)
      expect(text.endsWith('0000')).toBe(true)
    })

test('the capabilities survive when every ref is hidden', () => {
  const sha = 'a'.repeat(40)
  const raw = concat([
    pkt(`${sha} refs/heads/deal/x\0report-status allow-tip-sha1-in-want\n`),
    enc.encode('0000'),
  ])
  const text = dec.decode(filterAdvertisement(raw, sees)!)
  expect(text).toContain(`${'0'.repeat(40)} capabilities^{}\0report-status\n`)
  expect(text).not.toContain('allow-tip')
})

test('v2 offers no way to name an object that was not listed', () => {
  const raw = concat([
    pkt('version 2\n'),
    pkt('agent=git/2\n'),
    pkt('ls-refs=unborn\n'),
    pkt('fetch=shallow wait-for-done filter ref-in-want\n'),
    pkt('object-info\n'),
    pkt('bundle-uri\n'),
    enc.encode('0000'),
  ])
  const text = dec.decode(filterAdvertisement(raw, sees)!)
  expect(text).toContain('fetch=shallow wait-for-done\n')
  expect(text).not.toMatch(/filter|ref-in-want|object-info|bundle-uri/)
})

test('v2 ls-refs drops hidden branches', () => {
  const ask = concat([
    pkt('command=ls-refs\n'),
    enc.encode('0001'),
    pkt('peel\n'),
    pkt('symrefs\n'),
    enc.encode('0000'),
  ])
  expect(readUploadRequest(ask)).toEqual({ kind: 'refs' })
  const raw = git(['upload-pack', '--stateless-rpc', '.'], ask, '2')
  expect(dec.decode(raw)).toContain('refs/heads/deal/acme')
  const text = dec.decode(filterListing(raw, sees)!)
  expect(text).not.toContain('deal/acme')
  expect(text).toContain('refs/tags/v1')
  expect(text).toContain('HEAD')
})

test('only the tips someone sees may be asked for', () => {
  const tips = visibleTips(
    git(['upload-pack', '--http-backend-info-refs', '.']),
    sees,
  )!
  expect(tips.has(said(['rev-parse', 'main']))).toBe(true)
  expect(tips.has(said(['rev-parse', 'v1']))).toBe(true)
  expect(tips.has(said(['rev-parse', 'deal/acme']))).toBe(false)
})

test('requests that could reach past the listing are refused', () => {
  const want = `want ${'a'.repeat(40)}`
  const ask = (...lines: Array<string>) =>
    readUploadRequest(concat([...lines.map((l) => pkt(l)), enc.encode('0000')]))
  expect(ask(`${want} multi_ack side-band-64k\n`, `${want}\n`)).toEqual({
    kind: 'fetch',
    wants: ['a'.repeat(40), 'a'.repeat(40)],
  })
  expect(ask('command=fetch', `${want}\n`)).toMatchObject({ kind: 'fetch' })
  for (const lines of [
    ['command=object-info', 'size'],
    ['command=fetch', 'want-ref refs/heads/deal/acme\n'],
    ['command=fetch', 'filter blob:none\n', `${want}\n`],
    ['command=ls-refs', 'command=fetch'],
    ['want deal/acme\n'],
  ])
    expect(ask(...lines)).toEqual({ kind: 'refused' })
  expect(readUploadRequest(enc.encode('not a packet'))).toEqual({
    kind: 'refused',
  })
})
