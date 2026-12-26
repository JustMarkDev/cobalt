import { describe, expect, test } from 'bun:test'
import { lookupable, readLockfile } from './deps'
import { repoScan } from './dependency-scan'
import { advisoryOf, osvClient, severityOf } from './osv'
import { gitWith, harness } from './testing'
import type { Osv, Vuln } from './osv'
import type { DomainPort } from './domain'

const R = '/repos/dana/gitfs'
type H = ReturnType<typeof harness>
let sent = 0
const idem = () => ({
  'idempotency-key': `00000000-0000-4000-a000-${String(++sent).padStart(12, '0')}`,
})

describe('lockfiles', () => {
  test('a package from another registry, git or a path is marked, so it is never sent', () => {
    const priv = (path: string, text: string) =>
      readLockfile(path, text).map((d) => [d.name, !lookupable(d)])
    expect(
      priv(
        'package-lock.json',
        JSON.stringify({
          packages: {
            'node_modules/lodash': {
              version: '4.17.21',
              resolved:
                'https://registry.npmjs.org/lodash/-/lodash-4.17.21.tgz',
            },
            'node_modules/@acme/core': {
              version: '1.0.0',
              resolved: 'https://npm.acme.internal/@acme/core/-/core-1.0.0.tgz',
            },
          },
        }),
      ),
    ).toEqual([
      ['lodash', false],
      ['@acme/core', true],
    ])
    expect(
      priv(
        'bun.lock',
        '{"packages": {"zod": ["zod@4.1.0", "", {}, "s"], "@acme/ui": ["@acme/ui@2.0.0", "https://npm.acme.internal/", {}, "s"]}}',
      ),
    ).toEqual([
      ['zod', false],
      ['@acme/ui', true],
    ])
    expect(
      priv(
        'Cargo.lock',
        '[[package]]\nname = "serde"\nversion = "1.0.0"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n\n[[package]]\nname = "acme"\nversion = "0.1.0"\nsource = "git+https://git.acme.internal/acme#abc"\n',
      ),
    ).toEqual([
      ['serde', false],
      ['acme', true],
    ])
    expect(
      priv(
        'requirements.txt',
        '--extra-index-url https://pypi.acme.internal/simple\nrequests==2.31.0\n',
      ),
    ).toEqual([['requests', true]])
    expect(
      priv(
        'Gemfile.lock',
        'GIT\n  remote: https://git.acme.internal/acme.git\n  specs:\n    acme (1.0.0)\n\nGEM\n  remote: https://rubygems.org/\n  specs:\n    rack (3.0.0)\n',
      ),
    ).toEqual([
      ['acme', true],
      ['rack', false],
    ])
  })

  test('each names the exact versions, as OSV names ecosystems', () => {
    const npm = readLockfile(
      'package-lock.json',
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': { name: 'app' },
          'node_modules/lodash': { version: '4.17.20' },
          'node_modules/a/node_modules/@scope/b': { version: '1.0.0' },
          'packages/local': { link: true },
        },
      }),
    )
    expect(npm.map((d) => [d.name, d.version, d.transitive])).toEqual([
      ['lodash', '4.17.20', false],
      ['@scope/b', '1.0.0', true],
    ])
    expect(
      readLockfile(
        'bun.lock',
        '{\n  "lockfileVersion": 1,\n  "packages": {\n    "zod": ["zod@4.1.0", "", {}, "sha"],\n    "a/ms": ["ms@2.0.0", "", {}, "sha"],\n    "app": ["app@workspace:apps/app"],\n  },\n}\n',
      ).map((d) => [d.name, d.version, d.transitive]),
    ).toEqual([
      ['zod', '4.1.0', false],
      ['ms', '2.0.0', true],
    ])
    expect(
      readLockfile(
        'Cargo.lock',
        '[[package]]\nname = "app"\nversion = "0.1.0"\n\n[[package]]\nname = "serde"\nversion = "1.0.200"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n',
      ).map((d) => `${d.ecosystem} ${d.name} ${d.version}`),
    ).toEqual(['crates.io serde 1.0.200'])
    expect(
      readLockfile(
        'go.mod',
        'module x\n\nrequire (\n\tgolang.org/x/net v0.17.0\n\tgithub.com/a/b v1.2.3 // indirect\n)\nrequire github.com/c/d v0.1.0\n',
      ).map((d) => [d.name, d.version, d.transitive]),
    ).toEqual([
      ['golang.org/x/net', 'v0.17.0', false],
      ['github.com/a/b', 'v1.2.3', true],
      ['github.com/c/d', 'v0.1.0', false],
    ])
    expect(
      readLockfile(
        'requirements.txt',
        'django==4.2.1\nrequests>=2\nflask[async]==3.0.0 ; python_version>"3"\n',
      ).map((d) => `${d.name}@${d.version}`),
    ).toEqual(['django@4.2.1', 'flask@3.0.0'])
    expect(
      readLockfile(
        'yarn.lock',
        '# yarn\n\n"lodash@^4.17.0", lodash@^4.17.20:\n  version "4.17.21"\n  resolved "x"\n',
      ).map((d) => `${d.name}@${d.version}`),
    ).toEqual(['lodash@4.17.21'])
    expect(
      readLockfile(
        'Gemfile.lock',
        'GEM\n  remote: https://rubygems.org/\n  specs:\n    rack (2.2.3)\n      x (>= 1)\n',
      ).map((d) => `${d.ecosystem} ${d.name}@${d.version}`),
    ).toEqual(['RubyGems rack@2.2.3'])
    expect(readLockfile('package-lock.json', 'not json')).toEqual([])
  })
})

describe('OSV', () => {
  test("an advisory's severity and the version that fixes it", () => {
    const v: Vuln = {
      id: 'GHSA-35jh-r3h4-6jhm',
      aliases: ['CVE-2021-23337'],
      summary: 'Command Injection in lodash',
      database_specific: { severity: 'HIGH' },
      affected: [
        {
          package: { ecosystem: 'npm', name: 'lodash' },
          ranges: [
            {
              type: 'SEMVER',
              events: [{ introduced: '0' }, { fixed: '4.17.21' }],
            },
          ],
        },
      ],
    }
    expect(advisoryOf(v, { ecosystem: 'npm', name: 'lodash' })).toEqual({
      id: 'GHSA-35jh-r3h4-6jhm',
      aliases: ['CVE-2021-23337'],
      summary: 'Command Injection in lodash',
      severity: 'high',
      fixed: '4.17.21',
      url: 'https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm',
    })
    expect(
      severityOf({ id: 'x', database_specific: { severity: 'MODERATE' } }),
    ).toBe('medium')
    expect(
      severityOf({
        id: 'y',
        severity: [
          {
            type: 'CVSS_V3',
            score: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
          },
        ],
      }),
    ).toBe('critical')
    expect(severityOf({ id: 'z' })).toBe('unknown')
  })
})

const LODASH = {
  ecosystem: 'npm',
  name: 'lodash',
  version: '4.17.20',
  file: 'package-lock.json',
  transitive: false,
} as const

const highVuln = (id: string): Vuln => ({
  id,
  summary: `Invented ${id}`,
  database_specific: { severity: 'HIGH' },
})

function fakeOsv(
  ids: Array<string>,
  detail: (id: string) => Response | Promise<Response>,
) {
  const asked: Array<string> = []
  const state = { detail }
  const fetcher = (async (url: string, init?: RequestInit) => {
    if (url.endsWith('/querybatch')) {
      const { queries } = JSON.parse(init!.body as string) as {
        queries: Array<{ package: { name: string }; version: string }>
      }
      return Response.json({
        results: queries.map((q) =>
          q.package.name === 'lodash' && q.version === '4.17.20'
            ? { vulns: ids.map((id) => ({ id })) }
            : {},
        ),
      })
    }
    const id = decodeURIComponent(url.split('/vulns/')[1])
    asked.push(id)
    return state.detail(id)
  }) as unknown as typeof fetch
  return { osv: osvClient(fetcher), asked, state }
}

const found = (id: string) => Response.json(highVuln(id))

describe('advisory details', () => {
  const failures: Array<[string, () => Response | Promise<Response>]> = [
    ['a 500', () => new Response('down', { status: 500 })],
    ['a 429', () => new Response('slow down', { status: 429 })],
    ['a network error', () => Promise.reject(new TypeError('fetch failed'))],
    ['bad JSON', () => new Response('<html>')],
  ]
  test.each(failures)(
    '%s rejects, and the next query asks for that one again',
    async (_, fail) => {
      const { osv, asked, state } = fakeOsv(['TEST-1', 'TEST-2'], (id) =>
        id === 'TEST-2' ? fail() : found(id),
      )
      await expect(osv.query([LODASH])).rejects.toThrow()
      await expect(osv.query([LODASH])).rejects.toThrow()
      expect(asked).toEqual(['TEST-1', 'TEST-2', 'TEST-2'])

      state.detail = found
      const [advisories] = await osv.query([LODASH])
      expect(advisories.map((a) => a.id)).toEqual(['TEST-1', 'TEST-2'])
      await osv.query([LODASH])
      expect(asked).toEqual(['TEST-1', 'TEST-2', 'TEST-2', 'TEST-2'])
    },
  )

  test('a missing record is skipped, and the others are kept', async () => {
    const { osv, asked } = fakeOsv(['TEST-1', 'TEST-2'], (id) =>
      id === 'TEST-1' ? new Response('', { status: 404 }) : found(id),
    )
    for (let i = 0; i < 2; i++) {
      const [advisories] = await osv.query([LODASH])
      expect(advisories.map((a) => a.id)).toEqual(['TEST-2'])
    }
    expect(asked).toEqual(['TEST-1', 'TEST-2'])
  })
})

const lodashOsv: Osv = {
  query: (deps) =>
    Promise.resolve(
      deps.map((d) =>
        d.name === 'lodash' && d.version < '4.17.21'
          ? [
              {
                id: 'GHSA-35jh-r3h4-6jhm',
                aliases: ['CVE-2021-23337'],
                summary: 'Command Injection in lodash',
                severity: 'high' as const,
                fixed: '4.17.21',
                url: 'https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm',
              },
            ]
          : [],
      ),
    ),
}

const lock = (version: string) =>
  JSON.stringify({
    lockfileVersion: 3,
    packages: { '': {}, 'node_modules/lodash': { version } },
  })

async function commit(h: H, branch: string, version: string) {
  const d = (h.api as unknown as { port: DomainPort }).port
  return d.svc.git.commitFiles!('dana/gitfs', {
    branch,
    base: 'main',
    files: [{ path: 'package-lock.json', content: lock(version) }],
    message: `lodash ${version} on ${branch}`,
    author: { name: 'dana', email: 'dana@example.test' },
  })
}

function withOsv(osv: Osv | null) {
  const h = harness({ git: gitWith({}) })
  ;(h.api as unknown as { port: DomainPort }).port.svc.osv = osv
  return h
}

async function holdVulnerable(h: H) {
  const made = await h.call('POST', `${R}/policy/proposals`, {
    body: {
      edits: [{ op: 'set_landing', trust: { vulnerabilities: 'high' } }],
    },
    headers: idem(),
  })
  const p = made.json.change as number
  await h.call('POST', `${R}/changes/${p}/reviews`, {
    token: h.tokens.hollis,
    body: { state: 'approved' },
  })
  const pl = (await h.call('GET', `${R}/changes/${p}/landability`)).json
  await h.call('POST', `${R}/changes/${p}/checks`, {
    body: { key: 'ci/test', state: 'pass', tree: pl.tree },
  })
  expect(
    (
      await h.call('POST', `${R}/changes/${p}/land`, {
        body: { expected_tree: pl.tree },
      })
    ).status,
  ).toBe(200)
}

async function openChange(h: H, branch: string, version: string) {
  await commit(h, branch, version)
  const c = await h.call('POST', `${R}/changes`, {
    body: { branch },
  })
  const n = c.json.number as number
  const tree = c.json.head.tree as string
  await h.call('POST', `${R}/changes/${n}/reviews`, {
    token: h.tokens.hollis,
    body: { state: 'approved' },
  })
  await h.call('POST', `${R}/changes/${n}/checks`, {
    body: { key: 'ci/test', state: 'pass', tree },
  })
  return { n, tree }
}

describe('through the API', () => {
  test("the default branch's vulnerable dependencies, worst first, with the fix", async () => {
    const h = withOsv(lodashOsv)
    await commit(h, 'main', '4.17.20')
    const r = await h.call('GET', `${R}/dependencies`)
    expect(r.status).toBe(200)
    expect(r.json).toMatchObject({
      object: 'dependency_report',
      branch: 'main',
      lockfiles: ['package-lock.json'],
      dependencies: 1,
      osv: 'ok',
      vulnerable: [
        {
          ecosystem: 'npm',
          name: 'lodash',
          version: '4.17.20',
          file: 'package-lock.json',
          severity: 'high',
          advisories: [{ id: 'GHSA-35jh-r3h4-6jhm', fixed: '4.17.21' }],
        },
      ],
    })
    await commit(h, 'main', '4.17.21')
    expect((await h.call('GET', `${R}/dependencies`)).json.vulnerable).toEqual(
      [],
    )
  })

  test('without OSV nothing is known, and it says so', async () => {
    const h = withOsv(null)
    await commit(h, 'main', '4.17.20')
    const r = (await h.call('GET', `${R}/dependencies`)).json
    expect(r.osv).toBe('unavailable')
    expect(r.vulnerable).toEqual([])
  })

  test('only public packages are sent, and a repository can turn lookups off', async () => {
    const asked: Array<string> = []
    const h = withOsv({
      query: (deps) => {
        asked.push(...deps.map((d) => d.name))
        return lodashOsv.query(deps)
      },
    })
    const d = (h.api as unknown as { port: DomainPort }).port
    await d.svc.git.commitFiles!('dana/gitfs', {
      branch: 'main',
      base: 'main',
      files: [
        {
          path: 'package-lock.json',
          content: JSON.stringify({
            packages: {
              'node_modules/lodash': { version: '4.17.20' },
              'node_modules/@acme/core': {
                version: '1.0.0',
                resolved: 'https://npm.acme.internal/core.tgz',
              },
            },
          }),
        },
      ],
      message: 'deps',
      author: { name: 'dana', email: 'dana@example.test' },
    })
    const on = (await h.call('GET', `${R}/dependencies`)).json
    expect(on).toMatchObject({
      dependencies: 2,
      not_looked_up: 1,
      lookups: true,
      osv: 'ok',
    })
    expect(asked).toEqual(['lodash'])

    const repo = await h.call('GET', R)
    expect(repo.json.dependency_lookups).toBe(true)
    const off = await h.call('PATCH', R, {
      body: { dependency_lookups: false },
      headers: { 'if-match': repo.headers.get('etag')! },
    })
    expect(off.status).toBe(200)
    expect(off.json.dependency_lookups).toBe(false)
    asked.length = 0
    const r = (await h.call('GET', `${R}/dependencies`)).json
    expect(r).toMatchObject({
      lookups: false,
      osv: 'unavailable',
      vulnerable: [],
    })
    expect(asked).toEqual([])
  })

  test('the policy can hold back a change that brings a vulnerable version', async () => {
    const h = withOsv(lodashOsv)
    await holdVulnerable(h)
    const { n, tree } = await openChange(h, 'old-lodash', '4.17.20')
    const l = (await h.call('GET', `${R}/changes/${n}/landability`)).json
    const req = l.requirements.find(
      (x: { id: string }) => x.id === 'trust:vulnerabilities',
    )
    expect(req).toMatchObject({ state: 'fail' })
    expect(req.detail).toContain(
      'lodash 4.17.20 (GHSA-35jh-r3h4-6jhm; fixed in 4.17.21)',
    )
    const refused = await h.call('POST', `${R}/changes/${n}/land`, {
      body: { expected_tree: tree },
    })
    expect(refused.status).toBe(409)
  })

  test('landing waits while OSV fails, then follows what it answers', async () => {
    const ids = Array.from({ length: 40 }, (_, i) => `TEST-${i}`)
    const { osv, state } = fakeOsv(
      ids,
      () => new Response('down', { status: 503 }),
    )
    const h = withOsv(osv)
    await holdVulnerable(h)
    const bad = await openChange(h, 'held-lodash', '4.17.20')
    const good = await openChange(h, 'free-lodash', '4.17.21')
    const requirement = async (n: number) =>
      (
        await h.call('GET', `${R}/changes/${n}/landability`)
      ).json.requirements.find(
        (x: { id: string }) => x.id === 'trust:vulnerabilities',
      )
    const land = (c: { n: number; tree: string }) =>
      h.call('POST', `${R}/changes/${c.n}/land`, {
        body: { expected_tree: c.tree },
      })

    for (let i = 0; i < 2; i++)
      expect(await requirement(bad.n)).toMatchObject({ state: 'pending' })
    expect((await land(bad)).status).toBe(409)

    state.detail = found
    const req = await requirement(bad.n)
    expect(req.state).toBe('fail')
    for (const id of ids) expect(req.detail).toContain(id)
    expect((await land(bad)).status).toBe(409)
    expect(await requirement(good.n)).toMatchObject({ state: 'pass' })
    expect((await land(good)).status).toBe(200)
  })

  test('a saved scan without an answer from OSV is made again', async () => {
    const ids = Array.from({ length: 40 }, (_, i) => `TEST-${i}`)
    const down = fakeOsv(ids, () => new Response('down', { status: 503 }))
    const h = withOsv(down.osv)
    const d = (h.api as unknown as { port: DomainPort }).port
    await commit(h, 'main', '4.17.20')
    expect(await repoScan(d, 'dana/gitfs')).toMatchObject({
      osv: 'unavailable',
      vulnerable: [],
    })
    expect(await d.getDependencyScan('dana/gitfs')).toMatchObject({
      osv: 'unavailable',
    })

    d.svc.osv = fakeOsv(ids, found).osv
    const r = (await h.call('GET', `${R}/dependencies`)).json
    expect(r.osv).toBe('ok')
    expect(r.vulnerable[0].advisories).toHaveLength(40)
    expect(
      (await d.getDependencyScan('dana/gitfs'))!.vulnerable[0].advisories,
    ).toHaveLength(40)
  })

  test('Update hands the work to your agent', async () => {
    const h = withOsv(lodashOsv)
    const r = await h.call('POST', `${R}/dependencies/update`, {
      body: { ecosystem: 'npm', name: 'lodash' },
    })
    expect(r.status).toBe(202)
    expect(r.json).toMatchObject({
      object: 'dependency_update',
      name: 'lodash',
      agent: false,
    })
  })
})
