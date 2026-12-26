import { afterEach, beforeEach, expect, setSystemTime, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { ConvexError } from 'convex/values'
import { convexTest } from 'convex-test'
import { api } from '../../../convex/_generated/api'
import schema from '../../../convex/schema'
import type { Id } from '../../../convex/_generated/dataModel'
import type { LogLevel, PipelineRunRec } from './domain/records'

process.env.API_JWT_ISSUER = 'https://convex.test'

const dir = fileURLToPath(new URL('../../../convex/', import.meta.url))
const modules: Record<string, () => Promise<never>> = {}
for (const f of new Bun.Glob('**/*.{ts,js}').scanSync(dir))
  if (!f.endsWith('.d.ts') && !f.includes('.test.'))
    modules[`./${f.replaceAll('\\', '/')}`] = () =>
      import(`${dir}${f}`) as Promise<never>

const NOW = new Date('2026-11-08T12:00:00Z').getTime()
const OWNER = 'dana'
const NAME = 'gitfs'
const RUN = 1842

beforeEach(() => setSystemTime(new Date(NOW)))
afterEach(() => setSystemTime())

type Line = { t: string; level: LogLevel | null }
type Step = PipelineRunRec['jobs'][number]['steps'][number]
type JobStatus = PipelineRunRec['jobs'][number]['status']
type LogSeed = { job: number; step: number; lines: Array<Line> }

const logLines = (prefix: string, count: number): Array<Line> =>
  Array.from({ length: count }, (_, i) => ({
    t: `${prefix} line ${i} ${'invented log content '.repeat(12)}`,
    level: 'info',
  }))

const step = (
  name: string,
  status: Step['status'],
  extra: Partial<Step> = {},
): Step => ({
  name,
  status,
  duration: 0,
  lines: [],
  ...extra,
})

function runRecord(
  steps: Array<Step>,
  options: {
    status?: PipelineRunRec['status']
    jobStatus?: JobStatus
    number?: number
  } = {},
): PipelineRunRec {
  const number = options.number ?? RUN
  return {
    id: `run_log_reads_${number}`,
    number,
    workflow: 'build',
    title: 'Invented log reads run',
    branch: 'main',
    sha: 'b'.repeat(40),
    status: options.status ?? 'running',
    trigger: 'push',
    actor: OWNER,
    started: NOW - 60_000,
    finished: null,
    file: '.source/workflows/build.yml',
    annotations: [],
    version: 1,
    jobs: [
      {
        name: 'build',
        runner: 'runner-1',
        status: options.jobStatus ?? 'running',
        duration: 0,
        steps,
      },
    ],
  }
}

const stripped = (run: PipelineRunRec) =>
  JSON.stringify({
    ...run,
    jobs: run.jobs.map((j) => ({
      ...j,
      steps: j.steps.map((s) => ({ ...s, lines: [] })),
    })),
  })

async function setup(run: PipelineRunRec, logs: Array<LogSeed> = []) {
  const t = convexTest(schema, modules)
  const { runId } = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert('accounts', {
      kind: 'person',
      handle: OWNER,
      name: 'Dana',
      bio: '',
      publicId: 'acc_log_reads',
      created: NOW,
      updated: NOW,
      version: 1,
      aclRev: 1,
    })
    const repoId = await ctx.db.insert('repos', {
      publicId: 'rep_log_reads',
      storeId: 'store_log_reads',
      ownerId,
      owner: OWNER,
      name: NAME,
      key: `${OWNER}/${NAME}`,
      description: 'An invented repository for log read tests.',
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
      collaborators: [OWNER],
      maintainers: [OWNER],
      maintainerGrants: [],
      env: [],
      created: NOW - 1_000_000,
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
      pipelines: 1,
      pipelineNumber: run.number,
      pipelineRev: 1,
    })
    const insertedRunId = await ctx.db.insert('pipelineRuns', {
      repoId,
      publicId: run.id,
      number: run.number,
      workflow: run.workflow,
      status: run.status,
      started: run.started,
      json: stripped(run),
    })
    for (const log of logs)
      await ctx.db.insert('pipelineLogs', {
        runId: insertedRunId,
        job: log.job,
        step: log.step,
        lines: JSON.stringify(log.lines),
        count: log.lines.length,
      })
    return { runId: insertedRunId }
  })
  const reader = t.withIdentity({
    subject: OWNER,
    issuer: 'https://convex.test',
    cb_api: 'true',
    cb_scp: 'repo:read',
  })
  const writer = t.withIdentity({
    subject: OWNER,
    issuer: 'https://convex.test',
    cb_api: 'true',
    cb_scp: 'repo:read repo:write',
  })
  return { t, reader, writer, runId }
}

type Reader = Awaited<ReturnType<typeof setup>>['reader']

const logOf = async (reader: Reader, stepNumber: number, job = 1) =>
  JSON.parse(
    await reader.query(api.forge.pipelines.log, {
      owner: OWNER,
      name: NAME,
      n: RUN,
      job,
      step: stepNumber,
    }),
  ) as {
    object: string
    run: number
    job: string
    step: string
    status: string
    lines: Array<{ text: string; level: string | null }>
  }

const allLogs = (
  t: Awaited<ReturnType<typeof setup>>['t'],
  runId: Id<'pipelineRuns'>,
) =>
  t.run(async (ctx) => {
    const rows: Array<{
      job: number
      step: number
      lines: Array<Line>
      count: number
    }> = []
    for await (const log of ctx.db
      .query('pipelineLogs')
      .withIndex('by_runId_and_job_and_step', (q) => q.eq('runId', runId)))
      rows.push({
        job: log.job,
        step: log.step,
        lines: JSON.parse(log.lines) as Array<Line>,
        count: log.count,
      })
    return rows
  })

const errorOf = async (call: () => Promise<unknown>) => {
  try {
    await call()
  } catch (e) {
    if (e instanceof ConvexError)
      return e.data as { code: string; detail: string }
    return { code: 'unknown', detail: String(e) }
  }
  return null
}

test('a step log reads one log document whatever the step count', async () => {
  const count = 60
  const linesFor = (stepNumber: number) =>
    logLines(`step ${String(stepNumber).padStart(3, '0')}`, 30)
  const run = runRecord(
    Array.from({ length: count }, (_, i) => step(`Step ${i + 1}`, 'success')),
    { status: 'success', jobStatus: 'success' },
  )
  const { reader } = await setup(
    run,
    Array.from({ length: count }, (_, i) => ({
      job: 1,
      step: i + 1,
      lines: linesFor(i + 1),
    })),
  )
  const cost = (target: number) =>
    reader.query(async (ctx) => {
      const text = JSON.parse(
        await ctx.runQuery(api.forge.pipelines.log, {
          owner: OWNER,
          name: NAME,
          n: RUN,
          job: 1,
          step: target,
        }),
      ) as {
        step: string
        lines: Array<{ text: string; level: string | null }>
      }
      const metrics = await ctx.meta.getTransactionMetrics()
      return {
        step: text.step,
        lines: text.lines,
        documents: metrics.documentsRead.used,
        bytes: metrics.bytesRead.used,
      }
    })
  const first = await cost(1)
  const last = await cost(count)
  expect(first.step).toBe('Step 1')
  expect(last.step).toBe(`Step ${count}`)
  expect(first.lines).toEqual(
    linesFor(1).map((l) => ({ text: l.t, level: l.level })),
  )
  expect(last.lines).toEqual(
    linesFor(count).map((l) => ({ text: l.t, level: l.level })),
  )
  expect(first.documents).toBeLessThanOrEqual(4)
  expect(last.documents).toBe(first.documents)
  expect(last.bytes).toBe(first.bytes)
  expect(first.bytes).toBeLessThan(4 * JSON.stringify(linesFor(1)).length)
})

test('report reads and writes one step log without changing the others', async () => {
  const count = 40
  const target = 20
  const existing = logLines('target', 30)
  const run = runRecord(
    Array.from({ length: count }, (_, i) => {
      const n = i + 1
      if (n < target) return step(`Step ${n}`, 'success')
      if (n === target) return step(`Step ${n}`, 'running')
      return step(`Step ${n}`, 'queued')
    }),
  )
  const { t, reader, writer, runId } = await setup(
    run,
    Array.from({ length: count }, (_, i) => ({
      job: 1,
      step: i + 1,
      lines:
        i + 1 === target
          ? existing
          : logLines(`step ${String(i + 1).padStart(3, '0')}`, 30),
    })),
  )
  const before = await allLogs(t, runId)
  const view = await reader.query(async (ctx) => {
    await ctx.runQuery(api.forge.pipelines.get, {
      owner: OWNER,
      name: NAME,
      n: RUN,
    })
    const metrics = await ctx.meta.getTransactionMetrics()
    return {
      documents: metrics.documentsRead.used,
      bytes: metrics.bytesRead.used,
    }
  })
  const added = { text: 'An invented appended line', level: 'info' }
  const reported = await writer.mutation(async (ctx) => {
    await ctx.runMutation(api.forge.pipelines.report, {
      owner: OWNER,
      name: NAME,
      n: RUN,
      job: 1,
      step: target,
      status: 'success',
      lines: [added],
    })
    const metrics = await ctx.meta.getTransactionMetrics()
    return {
      documents: metrics.documentsRead.used,
      bytes: metrics.bytesRead.used,
    }
  })
  expect(reported.documents).toBeLessThanOrEqual(view.documents + 8)
  expect(reported.bytes).toBeLessThan(view.bytes * 1.4)
  const expected = [...existing, { t: added.text, level: 'info' as const }]
  const after = await allLogs(t, runId)
  for (const row of after) {
    const was = before.find((x) => x.job === row.job && x.step === row.step)!
    if (row.step === target) {
      expect(row.lines).toEqual(expected)
      expect(row.count).toBe(expected.length)
    } else expect(row).toEqual(was)
  }
  expect((await logOf(reader, target)).lines).toEqual(
    expected.map((l) => ({ text: l.t, level: l.level })),
  )
  await writer.mutation(api.forge.pipelines.report, {
    owner: OWNER,
    name: NAME,
    n: RUN,
    job: 1,
    step: target,
    status: 'success',
    lines: [added],
  })
  const repeated = await allLogs(t, runId)
  expect(repeated.find((x) => x.step === target)!.lines).toEqual(expected)
  expect(repeated.filter((x) => x.step !== target)).toEqual(
    before.filter((x) => x.step !== target),
  )
})

test('resume reads and writes one step log without changing the others', async () => {
  const count = 40
  const target = 20
  const existing = logLines('waiting', 30)
  const wait = {
    kind: 'approval' as const,
    reason: 'An invented approval',
    target: null,
    expires: NOW + 600_000,
  }
  const run = runRecord(
    Array.from({ length: count }, (_, i) => {
      const n = i + 1
      if (n < target) return step(`Step ${n}`, 'success')
      if (n === target) return step(`Step ${n}`, 'waiting', { wait })
      return step(`Step ${n}`, 'queued')
    }),
    { status: 'waiting', jobStatus: 'waiting' },
  )
  const { t, reader, writer, runId } = await setup(
    run,
    Array.from({ length: count }, (_, i) => ({
      job: 1,
      step: i + 1,
      lines:
        i + 1 === target
          ? existing
          : logLines(`step ${String(i + 1).padStart(3, '0')}`, 30),
    })),
  )
  const before = await allLogs(t, runId)
  const view = await reader.query(async (ctx) => {
    await ctx.runQuery(api.forge.pipelines.get, {
      owner: OWNER,
      name: NAME,
      n: RUN,
    })
    const metrics = await ctx.meta.getTransactionMetrics()
    return {
      documents: metrics.documentsRead.used,
      bytes: metrics.bytesRead.used,
    }
  })
  const resumed = await writer.mutation(async (ctx) => {
    await ctx.runMutation(api.forge.pipelines.resume, {
      owner: OWNER,
      name: NAME,
      n: RUN,
      job: 1,
      step: target,
      status: 'success',
      summary: 'An invented resume note',
      lines: [{ text: 'An invented resume line', level: 'ok' }],
    })
    const metrics = await ctx.meta.getTransactionMetrics()
    return {
      documents: metrics.documentsRead.used,
      bytes: metrics.bytesRead.used,
    }
  })
  expect(resumed.documents).toBeLessThanOrEqual(view.documents + 8)
  expect(resumed.bytes).toBeLessThan(view.bytes * 1.4)
  const expected = [
    ...existing,
    { t: 'An invented resume line', level: 'ok' as const },
    { t: 'Resumed by dana: An invented resume note', level: 'ok' as const },
  ]
  const after = await allLogs(t, runId)
  for (const row of after) {
    const was = before.find((x) => x.job === row.job && x.step === row.step)!
    if (row.step === target) {
      expect(row.lines).toEqual(expected)
      expect(row.count).toBe(expected.length)
    } else expect(row).toEqual(was)
  }
  expect((await logOf(reader, target)).lines).toEqual(
    expected.map((l) => ({ text: l.t, level: l.level })),
  )
})

test('missing logs and out-of-range steps keep their behavior', async () => {
  const run = runRecord([step('First', 'running'), step('Second', 'running')])
  const { reader, writer } = await setup(run)
  expect((await logOf(reader, 1)).lines).toEqual([])
  expect(await errorOf(() => logOf(reader, 1, 2))).toEqual({
    code: 'not_found',
    detail: `Run ${RUN} has no job 2 step 1.`,
  })
  expect(await errorOf(() => logOf(reader, 3))).toEqual({
    code: 'not_found',
    detail: `Run ${RUN} has no job 1 step 3.`,
  })
  expect(
    await errorOf(() =>
      writer.mutation(api.forge.pipelines.report, {
        owner: OWNER,
        name: NAME,
        n: RUN,
        job: 2,
        step: 1,
        status: 'running',
      }),
    ),
  ).toEqual({
    code: 'not_found',
    detail: `Run ${RUN} has no job 2 step 1.`,
  })
  expect(
    await errorOf(() =>
      writer.mutation(api.forge.pipelines.report, {
        owner: OWNER,
        name: NAME,
        n: RUN,
        job: 1,
        step: 3,
        status: 'running',
      }),
    ),
  ).toEqual({
    code: 'not_found',
    detail: `Run ${RUN} has no job 1 step 3.`,
  })
  expect(
    await errorOf(() =>
      writer.mutation(api.forge.pipelines.resume, {
        owner: OWNER,
        name: NAME,
        n: RUN,
        job: 2,
        step: 1,
        status: 'success',
      }),
    ),
  ).toEqual({
    code: 'invalid_state',
    detail: `Run ${RUN} has no job 2 step 1.`,
  })
  expect(
    await errorOf(() =>
      writer.mutation(api.forge.pipelines.resume, {
        owner: OWNER,
        name: NAME,
        n: RUN,
        job: 1,
        step: 3,
        status: 'success',
      }),
    ),
  ).toEqual({
    code: 'invalid_state',
    detail: `Run ${RUN} has no job 1 step 3.`,
  })
  await writer.mutation(api.forge.pipelines.report, {
    owner: OWNER,
    name: NAME,
    n: RUN,
    job: 1,
    step: 1,
    status: 'running',
    lines: [{ text: 'An invented first line' }],
  })
  expect((await logOf(reader, 1)).lines).toEqual([
    { text: 'An invented first line', level: null },
  ])
  await writer.mutation(api.forge.pipelines.wait, {
    owner: OWNER,
    name: NAME,
    n: RUN,
    job: 1,
    step: 2,
    kind: 'person',
    reason: 'An invented wait',
  })
  expect(
    await errorOf(() =>
      writer.mutation(api.forge.pipelines.resume, {
        owner: OWNER,
        name: NAME,
        n: RUN,
        job: 1,
        step: 1,
        status: 'success',
      }),
    ),
  ).toEqual({
    code: 'invalid_state',
    detail: 'Step 1 of job 1 is running; only a waiting step resumes.',
  })
  await writer.mutation(api.forge.pipelines.resume, {
    owner: OWNER,
    name: NAME,
    n: RUN,
    job: 1,
    step: 2,
    status: 'success',
    summary: 'Stopped waiting',
  })
  expect((await logOf(reader, 2)).lines).toEqual([
    { text: 'Resumed by dana: Stopped waiting', level: 'ok' },
  ])
})

test('a run with 1,001 steps keeps the last step log readable and report preserves it', async () => {
  const count = 1001
  const lastLines: Array<Line> = [
    { t: 'An invented line already on step 1001', level: 'warn' },
    { t: 'Another invented line on step 1001', level: 'error' },
  ]
  const run = runRecord(
    Array.from({ length: count }, (_, i) => {
      const n = i + 1
      return step(`Step ${n}`, n === count ? 'running' : 'success')
    }),
  )
  const { t, reader, writer, runId } = await setup(
    run,
    Array.from({ length: count }, (_, i) => ({
      job: 1,
      step: i + 1,
      lines:
        i + 1 === count
          ? lastLines
          : [{ t: `Step ${i + 1}`, level: 'info' as const }],
    })),
  )
  expect((await logOf(reader, count)).lines).toEqual(
    lastLines.map((l) => ({ text: l.t, level: l.level })),
  )
  const added = { text: 'An invented line added after step 1001', level: 'ok' }
  await writer.mutation(api.forge.pipelines.report, {
    owner: OWNER,
    name: NAME,
    n: RUN,
    job: 1,
    step: count,
    status: 'success',
    lines: [added],
  })
  const expected = [
    ...lastLines,
    { t: added.text, level: added.level as LogLevel },
  ]
  expect((await logOf(reader, count)).lines).toEqual(
    expected.map((l) => ({ text: l.t, level: l.level })),
  )
  const row = await t.run(
    async (ctx) =>
      (await ctx.db
        .query('pipelineLogs')
        .withIndex('by_runId_and_job_and_step', (q) =>
          q.eq('runId', runId).eq('job', 1).eq('step', count),
        )
        .unique())!,
  )
  expect(JSON.parse(row.lines)).toEqual(expected)
  expect(row.count).toBe(expected.length)
  expect((await logOf(reader, 1)).lines).toEqual([
    { text: 'Step 1', level: 'info' },
  ])
})
