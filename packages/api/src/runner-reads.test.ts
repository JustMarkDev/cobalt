import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { convexTest } from 'convex-test'
import { api } from '../../../convex/_generated/api'
import schema from '../../../convex/schema'
import type { PipelineRunRec } from './domain/records'
import type { QueryCtx } from '../../../convex/_generated/server'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

const NOW = new Date('2026-11-08T12:00:00Z').getTime()

beforeEach(() => setSystemTime(new Date(NOW)))
afterEach(() => setSystemTime())

type Run = {
  repo: number
  number: number
  status?: 'queued' | 'running' | 'waiting'
  started?: number
  heldBy?: string
  lease?: number
  spare?: boolean
}

type Runner = { id: string; repos?: Array<number>; concurrency?: number }

function record(r: Run): PipelineRunRec {
  const status = r.status ?? 'queued'
  const job = (name: string, state: typeof status, heldBy?: string) => ({
    name,
    runner: heldBy ?? '',
    runnerId: heldBy ?? null,
    lease: heldBy ? (r.lease ?? NOW + 60_000) : null,
    status: state,
    duration: 0,
    runsOn: ['linux'],
    steps: [{ name: 'test', status: state, duration: 0, lines: [] }],
  })
  return {
    id: `run_${r.repo}_${r.number}`,
    number: r.number,
    version: 1,
    workflow: 'build',
    title: `Run ${r.number}`,
    branch: 'main',
    sha: 'a'.repeat(40),
    status,
    trigger: 'push',
    actor: 'robin',
    started: r.started ?? NOW - 60_000 + r.number,
    finished: null,
    file: '.github/workflows/build.yml',
    annotations: [],
    jobs: [
      job('first', status, r.heldBy),
      ...(r.spare ? [job('second', 'queued')] : []),
    ],
  }
}

async function setup(a: {
  repos: number
  runners: Array<Runner>
  runs?: Array<Run>
}) {
  const t = convexTest(schema, modules)
  await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert('accounts', {
      kind: 'person',
      handle: 'robin',
      name: 'Robin',
      bio: '',
      publicId: 'usr_robin',
      created: NOW,
      updated: NOW,
      version: 1,
      aclRev: 1,
    })
    for (let i = 0; i < a.repos; i++) {
      const repoId = await ctx.db.insert('repos', {
        publicId: `repo_${i}`,
        storeId: `store_${i}`,
        ownerId,
        owner: 'robin',
        name: `project-${i}`,
        key: `robin/project-${i}`,
        description: 'An invented repository. '.repeat(12),
        visibility: 'public',
        defaultBranch: 'main',
        stars: 0,
        starsTodayBase: 0,
        forks: 0,
        upstream: null,
        install: null,
        category: null,
        languages: [['TypeScript', 100]],
        license: 'MIT',
        website: null,
        docsUrl: null,
        collaborators: [],
        maintainers: ['robin'],
        maintainerGrants: [],
        env: [],
        created: NOW - 1_000_000 + i,
        updated: NOW,
        version: 1,
        aclRev: 1,
      })
      await ctx.db.insert('repoCounters', {
        repoId,
        nextNumber: 1,
        seq: 0,
        rev: 0,
        changeRev: 0,
        issueRev: 0,
        labelRev: 0,
        policyRev: 0,
        openChanges: 0,
        openIssues: 0,
      })
      for (const r of a.runs ?? []) {
        if (r.repo !== i) continue
        const run = record(r)
        await ctx.db.insert('pipelineRuns', {
          repoId,
          publicId: run.id,
          number: run.number,
          workflow: run.workflow,
          status: run.status,
          started: run.started,
          json: JSON.stringify(run),
        })
      }
    }
    for (const r of a.runners) {
      const runnerId = await ctx.db.insert('runners', {
        publicId: r.id,
        account: 'robin',
        name: r.id,
        kind: 'self-hosted',
        provider: null,
        labels: ['linux'],
        repos: r.repos?.map((i) => `repo_${i}`) ?? null,
        concurrency: r.concurrency ?? 1,
        status: 'active',
        createdBy: 'robin',
        created: NOW,
        tokenId: `tok_${r.id}`,
      })
      await ctx.db.insert('runnerSeen', { runnerId, at: NOW })
    }
  })
  const person = {
    subject: 'robin',
    issuer: 'https://convex.test',
    cb_api: 'true',
    cb_scp: 'repo:read',
  }
  const used = async (ctx: unknown) => {
    const m = await (ctx as QueryCtx).meta.getTransactionMetrics()
    return { documents: m.documentsRead.used, bytes: m.bytesRead.used }
  }
  const claim = (id: string) =>
    t.withIdentity({ ...person, cb_run: id }).mutation(async (ctx) => {
      const job = JSON.parse(
        await ctx.runMutation(api.forge.runners.claim, {}),
      ) as { url: string; run: number; job: number } | null
      return {
        job: job && `${job.url.split('/').at(-5)}#${job.run}.${job.job}`,
        read: await used(ctx),
      }
    })
  const list = () =>
    t.withIdentity(person).query(async (ctx) => {
      const items = JSON.parse(
        await ctx.runQuery(api.forge.runners.list, { now: NOW }),
      ) as Array<{ id: string; status: string; current_jobs: number }>
      return {
        jobs: Object.fromEntries(items.map((r) => [r.id, r.current_jobs])),
        read: await used(ctx),
      }
    })
  return { claim, list }
}

const queued = (count: number, repos: number): Array<Run> =>
  Array.from({ length: count }, (_, i) => ({ repo: i % repos, number: i + 1 }))

test('an idle claim reads each repository once', async () => {
  const cost = async (repos: number) => {
    const t = await setup({ repos, runners: [{ id: 'a' }] })
    const { job, read } = await t.claim('a')
    expect(job).toBeNull()
    return read.documents
  }
  const none = await cost(0)
  expect(await cost(5)).toBe(none + 5)
  expect(await cost(20)).toBe(none + 20)
})

test('a full runner does not read queued runs', async () => {
  const held: Run = { repo: 0, number: 100, status: 'running', heldBy: 'a' }
  const cost = async (waiting: number) => {
    const t = await setup({
      repos: 20,
      runners: [{ id: 'a' }],
      runs: [held, ...queued(waiting, 20)],
    })
    const { job, read } = await t.claim('a')
    expect(job).toBeNull()
    return read
  }
  expect(await cost(20)).toEqual(await cost(0))
})

test('a list reads repositories and active runs once for all runners', async () => {
  const cost = async (count: number) => {
    const t = await setup({
      repos: 20,
      runners: Array.from({ length: count }, (_, i) => ({ id: `r${i}` })),
      runs: [
        { repo: 0, number: 1, status: 'running', heldBy: 'r0' },
        { repo: 1, number: 2, status: 'waiting', heldBy: 'r0' },
        { repo: 2, number: 3, status: 'running', heldBy: 'r9' },
      ],
    })
    const { jobs, read } = await t.list()
    expect(jobs).toEqual(
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [
          `r${i}`,
          i === 0 ? 2 : i === 9 ? 1 : 0,
        ]),
      ),
    )
    return read.documents
  }
  expect(await cost(0)).toBe(1)
  expect(await cost(1)).toBe(1 + 20 + 3 + 2)
  expect(await cost(10)).toBe(1 + 20 + 3 + 20)
})

test("a repo-limited runner is never offered another repository's job", async () => {
  const t = await setup({
    repos: 3,
    runners: [
      { id: 'limited', repos: [1], concurrency: 5 },
      { id: 'other', concurrency: 5 },
    ],
    runs: [
      { repo: 0, number: 1 },
      { repo: 2, number: 2, status: 'running', heldBy: 'other', spare: true },
      { repo: 1, number: 3 },
    ],
  })
  expect((await t.claim('limited')).job).toBe('project-1#3.1')
  expect((await t.claim('limited')).job).toBeNull()
  expect((await t.claim('other')).job).toBe('project-0#1.1')
  expect((await t.claim('other')).job).toBe('project-2#2.2')
})

test('a job in a repository the runner no longer serves counts towards its limit', async () => {
  for (const status of ['running', 'waiting'] as const) {
    const at = (concurrency: number) =>
      setup({
        repos: 2,
        runners: [{ id: 'a', repos: [1], concurrency }],
        runs: [
          { repo: 0, number: 1, status, heldBy: 'a' },
          { repo: 1, number: 2 },
        ],
      })
    expect((await (await at(1)).claim('a')).job).toBeNull()
    expect((await (await at(2)).claim('a')).job).toBe('project-1#2.1')
  }
})

test('runs that started together are offered by repository, queued before running', async () => {
  const started = NOW - 60_000
  const running = { status: 'running', heldBy: 'b', spare: true } as const
  const t = await setup({
    repos: 3,
    runners: [
      { id: 'a', concurrency: 10 },
      { id: 'b', concurrency: 10 },
    ],
    runs: [
      { repo: 2, number: 1, started },
      { repo: 1, number: 2, started, ...running },
      { repo: 1, number: 3, started },
      { repo: 1, number: 4, started },
      { repo: 0, number: 5, started, ...running },
      { repo: 2, number: 6, started: started - 1 },
    ],
  })
  const order = []
  for (let i = 0; i < 7; i++) order.push((await t.claim('a')).job)
  expect(order).toEqual([
    'project-2#6.1',
    'project-0#5.2',
    'project-1#3.1',
    'project-1#4.1',
    'project-1#2.2',
    'project-2#1.1',
    null,
  ])
})

test('an expired job is requeued and claimed in the same call', async () => {
  const run = { repo: 0, number: 1, status: 'running', lease: NOW - 1 } as const
  for (const heldBy of ['a', 'gone'])
    for (const spare of [false, true]) {
      const t = await setup({
        repos: 1,
        runners: [{ id: 'a' }],
        runs: [{ ...run, heldBy, spare }],
      })
      expect((await t.claim('a')).job).toBe('project-0#1.1')
    }
})
