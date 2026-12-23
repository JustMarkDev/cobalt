import { describe, expect, test } from 'bun:test'
import { addedLines, fingerprintOf, scanDiff, scanText } from './secret-scan'
import { guardPush, scanPush } from './push-protection'
import { asPerson, gitWith, harness } from './testing'
import type { DomainPort } from './domain'

const R = '/repos/dana/gitfs'
type H = ReturnType<typeof harness>

// Built from parts so this file does not look like it holds a key.
const AWS = ['AKIA', 'Z7QW4XKRN2TPLM3V'].join('')
const GH = ['ghp_', 'a'.repeat(18), 'B'.repeat(18)].join('')

const port = (h: H) => (h.api as unknown as { port: DomainPort }).port

async function tip(h: H, ref = 'main') {
  return (await h.call('GET', `${R}/git/commits?ref=${ref}&limit=1`)).json
    .data[0].sha as string
}

async function put(
  h: H,
  path: string,
  content: string,
  branch = 'main',
  from?: string,
) {
  return h.call('POST', `${R}/files`, {
    body: {
      path,
      content,
      message: `Edit ${path}`,
      branch,
      ...(from ? { from } : {}),
      base_sha: await tip(h, from ?? branch),
    },
  })
}

describe('the scanner', () => {
  test('names the kind, file and line, never the value', () => {
    const hits = scanText('config/ci.env', `A=1\nAWS_KEY=${AWS}\nT=${GH}\n`)
    expect(hits.map((h) => [h.rule, h.line])).toEqual([
      ['aws_access_key', 2],
      ['github_token', 3],
    ])
    expect(hits[0].hint).toBe('AKIA…')
    expect(hits[0].fingerprint).toBe(fingerprintOf(AWS))
    expect(JSON.stringify(hits)).not.toContain(AWS)
  })

  test('only the lines a diff adds, numbered as in the new file', () => {
    const patch = `@@ -1,2 +1,3 @@\n a\n-old ${GH}\n+key = "${AWS}"\n b\n`
    expect([...addedLines(patch).keys()]).toEqual([2])
    const hits = scanDiff([{ path: 'x.ts', state: 'modified', patch }])
    expect(hits.map((h) => [h.rule, h.line])).toEqual([['aws_access_key', 2]])
  })
})

describe('push protection on writes through the API', () => {
  test('a file that adds a secret is refused; a bypass lets that one through, recorded', async () => {
    const h = harness({ git: gitWith({}) })
    const r = await put(h, 'deploy.env', `KEY=${AWS}\n`)
    expect(r.status).toBe(422)
    expect(r.json.code).toBe('secret_detected')
    expect(r.json.secrets[0]).toMatchObject({
      rule: 'aws_access_key',
      path: 'deploy.env',
      line: 1,
      fingerprint: fingerprintOf(AWS),
    })
    expect(r.text).not.toContain(AWS)

    expect(
      (
        await asPerson(h, 'stranger', 'POST', `${R}/secret-bypasses`, {
          fingerprint: fingerprintOf(AWS),
          reason: 'It is a test key',
        })
      ).status,
    ).toBe(403)
    const b = await h.call('POST', `${R}/secret-bypasses`, {
      body: {
        fingerprint: fingerprintOf(AWS),
        reason: 'A dead key kept for the docs',
      },
    })
    expect(b.status).toBe(201)
    expect(b.json).toMatchObject({ object: 'secret_bypass', by: 'dana' })
    expect((await put(h, 'deploy.env', `KEY=${AWS}\n`)).status).toBe(201)
    const alerts = (await h.call('GET', `${R}/secret-alerts`)).json.data
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({
      state: 'open',
      path: 'deploy.env',
      bypass: { by: 'dana', reason: 'A dead key kept for the docs' },
    })
  })
})

describe('push protection on git pushes', () => {
  test('a branch that adds a secret goes back where it was; a clean one stays', async () => {
    const h = harness({ git: gitWith({}) })
    const d = port(h)
    const before = await tip(h)
    // As if the store had just taken a push of these commits.
    const bad = await d.svc.git.commitFiles!('dana/gitfs', {
      branch: 'main',
      base: 'main',
      files: [{ path: 'keys.txt', content: `token ${GH}\n` }],
      message: 'Add keys',
      author: { name: 'dana', email: 'dana@example.test' },
    })
    const refused = await guardPush(
      d,
      { full: 'dana/gitfs', by: 'dana', defaultBranch: 'main' },
      [{ ref: 'refs/heads/main', before, after: bad }],
    )
    expect([...refused.keys()]).toEqual(['refs/heads/main'])
    expect(refused.get('refs/heads/main')![0]).toContain(
      'GitHub token in keys.txt line 1',
    )
    expect(await tip(h)).toBe(before)
    const blocked = (await h.call('GET', `${R}/secret-alerts?state=blocked`))
      .json.data
    expect(blocked).toHaveLength(1)
    expect(blocked[0]).toMatchObject({
      rule: 'github_token',
      pushed_by: 'dana',
    })

    const fine = await d.svc.git.commitFiles!('dana/gitfs', {
      branch: 'main',
      base: 'main',
      files: [{ path: 'notes.txt', content: 'nothing secret\n' }],
      message: 'Add notes',
      author: { name: 'dana', email: 'dana@example.test' },
    })
    expect(
      (
        await guardPush(
          d,
          { full: 'dana/gitfs', by: 'dana', defaultBranch: 'main' },
          [{ ref: 'refs/heads/main', before, after: fine }],
        )
      ).size,
    ).toBe(0)
    expect(await tip(h)).toBe(fine)
  })

  test('a push that came another way is scanned after, into an open alert', async () => {
    const h = harness({ git: gitWith({}) })
    const d = port(h)
    const before = await tip(h)
    const sha = await d.svc.git.commitFiles!('dana/gitfs', {
      branch: 'main',
      base: 'main',
      files: [{ path: 'src/aws.rs', content: `const K: &str = "${AWS}";\n` }],
      message: 'Add aws',
      author: { name: 'dana', email: 'dana@example.test' },
    })
    const n = await scanPush(
      d,
      { full: 'dana/gitfs', by: 'dana', defaultBranch: 'main' },
      { ref: 'refs/heads/main', before, after: sha },
    )
    expect(n).toBe(1)
    const open = (await h.call('GET', `${R}/secret-alerts?state=open`)).json
      .data
    expect(open[0]).toMatchObject({
      path: 'src/aws.rs',
      line: 1,
      state: 'open',
    })

    // Removed means gone from the default branch, which is checked.
    const early = await h.call(
      'POST',
      `${R}/secret-alerts/${open[0].id}/resolve`,
      { body: { resolution: 'removed' } },
    )
    expect(early.status).toBe(409)
    await d.svc.git.commitFiles!('dana/gitfs', {
      branch: 'main',
      base: 'main',
      files: [
        { path: 'src/aws.rs', content: 'const K: &str = env!("KEY");\n' },
      ],
      message: 'Read it from the environment',
      author: { name: 'dana', email: 'dana@example.test' },
    })
    const done = await h.call(
      'POST',
      `${R}/secret-alerts/${open[0].id}/resolve`,
      { body: { resolution: 'removed', note: 'Rotated too' } },
    )
    expect(done.status).toBe(200)
    expect(done.json).toMatchObject({
      state: 'resolved',
      resolution: 'removed',
      resolved_by: 'dana',
    })
    const badges = (await h.call('GET', '/accounts/dana/achievements')).json
      .data
    expect(badges.map((b: { id: string }) => b.id)).toContain('secret_hunter')
  })

  test('a secret resolved as a false positive is not stopped again', async () => {
    const h = harness({ git: gitWith({}) })
    const d = port(h)
    const before = await tip(h)
    const sha = await d.svc.git.commitFiles!('dana/gitfs', {
      branch: 'main',
      base: 'main',
      files: [{ path: 'docs/example.md', content: `Example: ${AWS}\n` }],
      message: 'Docs',
      author: { name: 'dana', email: 'dana@example.test' },
    })
    await scanPush(
      d,
      { full: 'dana/gitfs', by: 'dana', defaultBranch: 'main' },
      { ref: 'refs/heads/main', before, after: sha },
    )
    const [a] = (await h.call('GET', `${R}/secret-alerts`)).json.data
    await h.call('POST', `${R}/secret-alerts/${a.id}/resolve`, {
      body: { resolution: 'false_positive' },
    })
    expect((await put(h, 'docs/other.md', `Again: ${AWS}\n`)).status).toBe(201)
  })
})

describe('secrets in a change', () => {
  test('a change that adds one cannot land until it is gone or let through', async () => {
    const h = harness({ git: gitWith({}) })
    const d = port(h)
    await d.svc.git.commitFiles!('dana/gitfs', {
      branch: 'leak',
      base: 'main',
      files: [{ path: 'app.env', content: `TOKEN=${GH}\n` }],
      message: 'Configure the app',
      author: { name: 'dana', email: 'dana@example.test' },
    })
    const c = await h.call('POST', `${R}/changes`, { body: { branch: 'leak' } })
    expect(c.status).toBe(201)
    const n = c.json.number
    const tree = c.json.head.tree as string
    await h.call('POST', `${R}/changes/${n}/checks`, {
      body: { key: 'ci/test', name: 'ci/test', state: 'pass', tree },
    })
    const l = (await h.call('GET', `${R}/changes/${n}/landability`)).json
    const req = l.requirements.find((r: { id: string }) => r.id === 'secrets')
    expect(req).toMatchObject({ state: 'fail', rule: 'No secrets in the diff' })
    expect(req.detail).toContain('GitHub token in app.env line 1')
    expect(l.landable).toBe(false)
    const refused = await h.call('POST', `${R}/changes/${n}/land`, {
      body: { expected_tree: tree },
    })
    expect(refused.status).toBe(409)
    expect(refused.json.code).toBe('policy_blocked')

    await h.call('POST', `${R}/secret-bypasses`, {
      body: {
        fingerprint: fingerprintOf(GH),
        reason: 'Revoked already, harmless',
      },
    })
    const again = (await h.call('GET', `${R}/changes/${n}/landability`)).json
    expect(
      again.requirements.find((r: { id: string }) => r.id === 'secrets').state,
    ).toBe('pass')
    expect(
      (
        await h.call('POST', `${R}/changes/${n}/land`, {
          body: { expected_tree: tree },
        })
      ).status,
    ).toBe(200)
  })
})

describe('secrets as work', () => {
  test('an open alert waits on whoever can write, in Work', async () => {
    const h = harness({ git: gitWith({}) })
    const d = port(h)
    const before = await tip(h)
    const sha = await d.svc.git.commitFiles!('dana/gitfs', {
      branch: 'main',
      base: 'main',
      files: [{ path: 'ops/key.txt', content: `${AWS}\n` }],
      message: 'Ops key',
      author: { name: 'dana', email: 'dana@example.test' },
    })
    await scanPush(
      d,
      { full: 'dana/gitfs', by: 'dana', defaultBranch: 'main' },
      { ref: 'refs/heads/main', before, after: sha },
    )
    const work = (await h.call('GET', '/work?section=needs')).json.data
    const item = work.find((x: { kind: string }) => x.kind === 'secret_found')
    expect(item).toMatchObject({
      type: 'secret',
      repo: 'dana/gitfs',
      title: '1 secret in the code',
      path: '/dana/gitfs?trust=1',
    })
  })
})
