import { describe, expect, test } from 'bun:test'
import { asPerson, gitWith, harness } from './testing'
import type { DomainPort } from './domain'

const R = '/repos/dana/gitfs'
type H = ReturnType<typeof harness>

const DEPLOY = `name: Deploy
on:
  workflow_dispatch:
    inputs:
      target:
        description: Which colour goes live
        type: choice
        options: [blue, green]
        required: true
      dry:
        type: boolean
        default: false
jobs:
  ship:
    runs-on: self-hosted
    environment: development
    steps:
      - run: echo ship \${{ inputs.target }}
`

const PROD = `name: Release
on: workflow_dispatch
jobs:
  build:
    runs-on: self-hosted
    steps:
      - run: make
  ship:
    runs-on: self-hosted
    needs: build
    environment: prod
    steps:
      - run: ./ship
`

const PREVIEW = `name: Preview
on: [push, workflow_dispatch]
jobs:
  show:
    runs-on: self-hosted
    environment:
      name: staging
    steps:
      - run: ./preview
`

async function setup() {
  const h = harness({ git: gitWith({}) })
  const d = (h.api as unknown as { port: DomainPort }).port
  await d.svc.git.commitFiles!('dana/gitfs', {
    branch: 'main',
    base: 'main',
    files: [
      { path: '.github/workflows/deploy.yml', content: DEPLOY },
      { path: '.github/workflows/release.yml', content: PROD },
      { path: '.github/workflows/preview.yml', content: PREVIEW },
    ],
    message: 'Add workflows',
    author: { name: 'dana', email: 'dana@example.test' },
  })
  const runner = await h.call('POST', '/runners', {
    body: { name: 'deployer', labels: ['self-hosted'] },
  })
  expect(runner.status).toBe(201)
  return { h, secret: runner.json.secret as string }
}

/** Take queued jobs with the runner until it is given this run's job. */
async function claim(h: H, secret: string, run: number, job?: string) {
  for (let i = 0; i < 20; i++) {
    const c = await h.call('POST', '/runners/claim', { token: secret })
    if (c.status === 204) return null
    if (c.json.run === run && (!job || c.json.name === job)) return c.json
    for (const s of c.json.steps)
      await h.call('POST', '/runners/report', {
        token: secret,
        body: {
          repo: 'dana/gitfs',
          run: c.json.run,
          job: c.json.job,
          step: s.number,
          status: 'success',
        },
      })
  }
  return null
}

describe('starting a workflow by hand', () => {
  test('the workflows say which take inputs, and which', async () => {
    const { h } = await setup()
    const w = await h.call('GET', `${R}/workflows`)
    expect(w.status).toBe(200)
    const deploy = w.json.data.find(
      (x: { name: string }) => x.name === 'Deploy',
    )
    expect(deploy.file).toBe('.github/workflows/deploy.yml')
    expect(deploy.dispatch.inputs).toEqual([
      {
        name: 'target',
        description: 'Which colour goes live',
        type: 'choice',
        required: true,
        default: null,
        options: ['blue', 'green'],
      },
      {
        name: 'dry',
        description: '',
        type: 'boolean',
        required: false,
        default: 'false',
        options: [],
      },
    ])
  })

  test('inputs are checked against the file, then reach the runner', async () => {
    const { h, secret } = await setup()
    const bad = await h.call('POST', `${R}/pipelines`, {
      body: { workflow: 'Deploy', inputs: { target: 'red', colour: 'x' } },
    })
    expect(bad.status).toBe(400)
    expect(
      bad.json.errors.map((e: { pointer: string }) => e.pointer).sort(),
    ).toEqual(['/body/inputs/colour', '/body/inputs/target'])
    const missing = await h.call('POST', `${R}/pipelines`, {
      body: { workflow: 'Deploy' },
    })
    expect(missing.status).toBe(400)
    expect(missing.json.detail).toContain('target is required')

    const ok = await h.call('POST', `${R}/pipelines`, {
      body: { workflow: 'Deploy', inputs: { target: 'green' } },
    })
    expect(ok.status).toBe(201)
    expect(ok.json).toMatchObject({
      trigger: 'manual',
      inputs: { target: 'green', dry: 'false' },
    })
    expect(ok.json.jobs[0].environment).toEqual({
      name: 'development',
      approval: null,
    })
    const job = await claim(h, secret, ok.json.number)
    expect(job).toMatchObject({
      inputs: { target: 'green', dry: 'false' },
      environment: 'development',
    })
  })
})

describe('environments', () => {
  test('a protected environment holds the job until a reviewer approves', async () => {
    const { h, secret } = await setup()
    const set = await h.call('PUT', `${R}/environments/production`, {
      body: { reviewers: ['hollis'] },
    })
    expect(set.json).toMatchObject({ reviewers: ['hollis'], values: true })
    const run = (
      await h.call('POST', `${R}/pipelines`, { body: { workflow: 'Release' } })
    ).json
    // build runs; ship waits for hollis.
    expect(await claim(h, secret, run.number, 'ship')).toBeNull()
    const held = (await h.call('GET', `${R}/pipelines/${run.number}`)).json
    expect(held.jobs[1].environment).toMatchObject({
      name: 'production',
      approval: { state: 'pending', by: null },
    })
    const self = await h.call(
      'POST',
      `${R}/pipelines/${run.number}/jobs/2/approval`,
      { body: { state: 'approved' } },
    )
    expect(self.status).toBe(403)
    expect(self.json.detail).toContain('Only hollis')
    const yes = await h.call(
      'POST',
      `${R}/pipelines/${run.number}/jobs/2/approval`,
      { token: h.tokens.hollis, body: { state: 'approved', comment: 'go' } },
    )
    expect(yes.status).toBe(200)
    expect(yes.json.jobs[1].environment.approval).toMatchObject({
      state: 'approved',
      by: 'hollis',
      comment: 'go',
    })
    const job = await claim(h, secret, run.number, 'ship')
    expect(job).toMatchObject({ name: 'ship', environment: 'production' })
    // Run again, it waits for a reviewer again.
    const again = await h.call('POST', `${R}/pipelines/${run.number}/rerun`)
    expect(again.json.jobs[1].environment.approval).toMatchObject({
      state: 'pending',
    })
    expect(again.json.artifacts).toEqual([])
    // Approved and running on this runner: it reads production's values.
    const env = await h.call(
      'GET',
      `${R}/pipelines/${run.number}/jobs/${job.job}/env`,
      { token: secret },
    )
    expect(env.status).toBe(200)
    expect(env.json.environment).toBe('production')
    // Nobody else does, not even dana with her own token.
    expect(
      (await h.call('GET', `${R}/pipelines/${run.number}/jobs/${job.job}/env`))
        .status,
    ).toBe(403)
  })

  test('rejected, the job fails with the comment', async () => {
    const { h } = await setup()
    await h.call('PUT', `${R}/environments/production`, {
      body: { reviewers: ['hollis'] },
    })
    const run = (
      await h.call('POST', `${R}/pipelines`, { body: { workflow: 'Release' } })
    ).json
    await h.call('POST', '/runners/claim', { token: h.tokens.dana })
    await h.call('POST', `${R}/pipelines/claim`, { body: { runner: 'x' } })
    const no = await h.call(
      'POST',
      `${R}/pipelines/${run.number}/jobs/2/approval`,
      {
        token: h.tokens.hollis,
        body: { state: 'rejected', comment: 'not today' },
      },
    )
    expect(no.status).toBe(200)
    expect(no.json.jobs[1].status).toBe('failure')
    const again = await h.call(
      'POST',
      `${R}/pipelines/${run.number}/jobs/2/approval`,
      { token: h.tokens.hollis, body: { state: 'approved' } },
    )
    expect(again.status).toBe(409)
  })

  test('production values need reviewers, and a branch rule fails the job', async () => {
    const { h, secret } = await setup()
    const run = (
      await h.call('POST', `${R}/pipelines`, { body: { workflow: 'Release' } })
    ).json
    const job = await claim(h, secret, run.number, 'ship')
    expect(job.environment).toBe('production')
    const env = await h.call(
      'GET',
      `${R}/pipelines/${run.number}/jobs/${job.job}/env`,
      { token: secret },
    )
    expect(env.status).toBe(403)
    expect(env.json.detail).toContain('name reviewers for production')

    await h.call('PUT', `${R}/environments/preview`, {
      body: { reviewers: [], branches: ['release/*'] },
    })
    const p = (
      await h.call('POST', `${R}/pipelines`, { body: { workflow: 'Preview' } })
    ).json
    expect(await claim(h, secret, p.number)).toBeNull()
    const failed = (await h.call('GET', `${R}/pipelines/${p.number}`)).json
    expect(failed.jobs[0].status).toBe('failure')
    expect(failed.annotations.at(-1).text).toContain('only from release/*')
  })

  test('only an owner or admin protects one, with real accounts', async () => {
    const { h } = await setup()
    const ghost = await h.call('PUT', `${R}/environments/production`, {
      body: { reviewers: ['nobody-at-all'] },
    })
    expect(ghost.status).toBe(400)
    const stranger = await asPerson(
      h,
      'stranger',
      'PUT',
      `${R}/environments/production`,
      { reviewers: ['stranger'] },
    )
    expect([403, 404]).toContain(stranger.status)
    const list = (await h.call('GET', `${R}/environments`)).json.data
    expect(list.map((e: { name: string }) => e.name)).toEqual([
      'development',
      'preview',
      'production',
    ])
    expect(list[2]).toMatchObject({ reviewers: [], values: false })
  })
})

describe('artifacts', () => {
  test('the runner keeps a file; anyone who reads the repo downloads it', async () => {
    const { h, secret } = await setup()
    const run = (
      await h.call('POST', `${R}/pipelines`, {
        body: { workflow: 'Deploy', inputs: { target: 'blue' } },
      })
    ).json
    const job = await claim(h, secret, run.number)
    const put = await h.call(
      'PUT',
      `${R}/pipelines/${run.number}/jobs/${job.job}/artifacts/coverage?filename=lcov.info&retention_days=3`,
      {
        token: secret,
        raw: 'TN:\nend_of_record\n',
        headers: { 'content-type': 'text/plain' },
      },
    )
    expect(put.status).toBe(200)
    expect(put.json).toMatchObject({
      name: 'coverage',
      filename: 'lcov.info',
      size: 18,
    })
    const shown = (await h.call('GET', `${R}/pipelines/${run.number}`)).json
    expect(shown.artifacts).toHaveLength(1)
    expect(shown.artifacts[0].expired).toBe(false)
    const got = await h.call(
      'GET',
      `${R}/pipelines/${run.number}/artifacts/coverage`,
    )
    expect(got.status).toBe(200)
    expect(got.text).toBe('TN:\nend_of_record\n')
    expect(got.headers.get('content-disposition')).toContain('lcov.info')

    // Not the runner's job: refused.
    const other = await h.call(
      'PUT',
      `${R}/pipelines/${run.number}/jobs/${job.job}/artifacts/x`,
      { raw: 'x', headers: { 'content-type': 'text/plain' } },
    )
    expect(other.status).toBe(403)
    const html = await h.call(
      'PUT',
      `${R}/pipelines/${run.number}/jobs/${job.job}/artifacts/page`,
      { token: secret, raw: '<b>', headers: { 'content-type': 'text/html' } },
    )
    expect(html.status).toBe(415)
  })
})
