import { describe, expect, test } from 'bun:test'
import { asPerson, gitWith, harness } from './testing'
import { parseTriggerFiles } from './trigger-file'
import type { MemoryDomain } from './domain'

const R = '/repos/dana/gitfs'

const TRIGGERS = `triggers:
  - id: on-open
    on: [change.opened]
    run: build
`

async function headOf(
  h: ReturnType<typeof harness>,
  repo: string,
  ref = 'main',
) {
  return (await h.call('GET', `/repos/${repo}/git/commits?ref=${ref}&limit=1`))
    .json.data[0].sha as string
}

async function commit(
  h: ReturnType<typeof harness>,
  as: string,
  repo: string,
  path: string,
  content: string,
  branch: string,
  from?: string,
) {
  const r = await asPerson(h, as, 'POST', `/repos/${repo}/files`, {
    path,
    content,
    message: `Add ${path}`,
    branch,
    ...(from ? { from } : {}),
    base_sha: await headOf(h, repo, from ?? branch),
  })
  expect(r.status).toBe(201)
}

function seedTriggers(d: MemoryDomain) {
  const repo = d.repos.get('dana/gitfs')!
  const files = { '.source/triggers/ci.yml': TRIGGERS }
  repo.triggers = {
    files,
    sha: 'f'.repeat(40),
    set: parseTriggerFiles(files).triggers ?? [],
    errors: [],
    rev: 1,
  }
}

/**
 * dana/gitfs runs `build` when a change opens. stranger, who can only read
 * it, forks it and opens a change from a branch of the fork.
 */
async function setup() {
  const h = harness({ git: gitWith({}), seed: seedTriggers })
  const triggers = (await h.call('GET', `${R}/triggers`)).json
  expect(triggers.triggers.map((t: { id: string }) => t.id)).toEqual([
    'on-open',
  ])
  expect((await asPerson(h, 'stranger', 'POST', `${R}/forks`, {})).status).toBe(
    201,
  )
  await commit(
    h,
    'stranger',
    'stranger/gitfs',
    'docs/faq.md',
    '# FAQ\n',
    'faq',
    'main',
  )
  const c = await asPerson(h, 'stranger', 'POST', `${R}/changes`, {
    branch: 'faq',
    head_repo: 'stranger/gitfs',
  })
  expect(c.status).toBe(201)
  return { h, n: c.json.number as number }
}

async function firstTime(h: ReturnType<typeof harness>, n: number) {
  const l = (await h.call('GET', `${R}/changes/${n}/landability`)).json
  return (l.requirements as Array<{ id: string; state: string }>).find(
    (r) => r.id === 'fork-first-time',
  )
}

describe('first-time contributors', () => {
  test('their runs wait until someone who can write approves them', async () => {
    const { h, n } = await setup()
    let set = (await h.call('GET', `${R}/triggers`)).json
    expect(set.recent[0]).toMatchObject({
      trigger: 'on-open',
      state: 'waiting',
      run: null,
    })
    expect(await firstTime(h, n)).toMatchObject({ state: 'pending' })

    const theirs = await asPerson(
      h,
      'stranger',
      'POST',
      `${R}/changes/${n}/runs/approve`,
    )
    expect([403, 404]).toContain(theirs.status)

    const ok = await h.call('POST', `${R}/changes/${n}/runs/approve`)
    expect(ok.status).toBe(200)
    expect(await firstTime(h, n)).toMatchObject({ state: 'pass' })
    set = (await h.call('GET', `${R}/triggers`)).json
    expect(set.recent[0]).toMatchObject({
      trigger: 'on-open',
      state: 'started',
    })
    expect(set.recent[0].run).not.toBeNull()
    // It runs the change's commits where they are, so it is a check on it.
    const change = (await h.call('GET', `${R}/changes/${n}`)).json
    const run = (await h.call('GET', `${R}/pipelines/${set.recent[0].run}`))
      .json
    expect(run.branch).not.toBe('main')
    expect(run.sha).toBe(change.head.sha)
  })

  test('the rule can be turned off for a repository', async () => {
    const { h, n } = await setup()
    const off = await h.call('PATCH', `${R}/policy/rules/fork-first-time`, {
      body: { mode: 'off' },
    })
    expect(off.status).toBe(200)
    expect(await firstTime(h, n)).toBeUndefined()
  })

  test('someone who can write, or who has landed a change, is not new', async () => {
    const h = harness({ git: gitWith({}) })
    expect((await asPerson(h, 'ines', 'POST', `${R}/forks`, {})).status).toBe(
      201,
    )
    await commit(h, 'ines', 'ines/gitfs', 'docs/x.md', 'x\n', 'x', 'main')
    const c = await asPerson(h, 'ines', 'POST', `${R}/changes`, {
      branch: 'x',
      head_repo: 'ines/gitfs',
    })
    expect(c.status).toBe(201)
    expect(await firstTime(h, c.json.number)).toBeUndefined()
    const none = await h.call(
      'POST',
      `${R}/changes/${c.json.number}/runs/approve`,
    )
    expect(none.status).toBe(409)
  })
})
