import {
  cancelPipeline,
  expireWait,
  pipelineDone,
  reportStep,
  requeueJob,
  resumeStep,
  settlePipeline,
  waitStep,
} from '../../packages/api/src/lifecycles.ts'
import type { PipelineWait } from '../../packages/api/src/lifecycles.ts'

let run = {
  number: 1,
  status: 'queued',
  finished: null as number | null,
  jobs: [
    {
      status: 'queued',
      duration: 0,
      steps: [
        { status: 'queued', duration: 0, wait: null as PipelineWait | null },
        { status: 'queued', duration: 0, wait: null as PipelineWait | null },
      ],
    },
    {
      status: 'queued',
      duration: 0,
      steps: [
        { status: 'queued', duration: 0, wait: null as PipelineWait | null },
        { status: 'queued', duration: 0, wait: null as PipelineWait | null },
      ],
    },
  ],
}

export const claim = (job: 1 | 2) => {
  if (run.status !== 'queued' && run.status !== 'running') return
  const j = run.jobs[job - 1]
  if (j.status !== 'queued') return
  if (job === 2 && run.jobs[0].status === 'queued') return
  j.status = 'running'
  run = { ...run, status: 'running' }
}

export const report = (
  job: 1 | 2,
  step: 1 | 2,
  to: 'running' | 'success' | 'failure' | 'skipped',
) => {
  const moved = reportStep(run, job, step, to)
  if ('refusal' in moved) return
  if (moved.repeated) return
  settlePipeline(run, 1)
}

export const wait = (job: 1 | 2, step: 1 | 2) => {
  const w: PipelineWait = {
    kind: 'person',
    reason: 'ok',
    target: null,
    expires: 2,
  }
  waitStep(run, job, step, w)
}

export const resume = (job: 1 | 2, step: 1 | 2, to: 'success' | 'failure') => {
  if (run.jobs[job - 1].steps[step - 1].status !== 'waiting') return
  resumeStep(run, job, step, to, 2)
}

export const expire = (job: 1 | 2, step: 1 | 2) => {
  if (run.jobs[job - 1].steps[step - 1].wait?.expires !== 2) return
  expireWait(run, job, step, 2, 2)
}

export const cancel = () => {
  if (
    run.status !== 'running' &&
    run.status !== 'queued' &&
    run.status !== 'waiting'
  )
    return
  cancelPipeline(run, 2)
}

export const requeue = (job: 1 | 2) => {
  requeueJob(run, job)
}

const jobsDone = () => run.jobs.every((j) => pipelineDone(j.status))

export const finishedRunIsSettled = () =>
  !pipelineDone(run.status) ||
  (run.finished !== null &&
    jobsDone() &&
    run.jobs.every((j) => j.steps.every((s) => pipelineDone(s.status))))

export const finishedFlagMatchesStatus = () =>
  (run.finished !== null) === pipelineDone(run.status)

export const runStatusMatchesJobs = () => {
  const statuses = run.jobs.map((j) => j.status)
  if (run.status === 'success' && !statuses.every((s) => s === 'success'))
    return false
  if (run.status === 'failure' && !statuses.some((s) => s === 'failure'))
    return false
  if (
    run.status === 'waiting' &&
    !(statuses.includes('waiting') && !statuses.includes('running'))
  )
    return false
  if (run.status === 'queued' && !statuses.every((s) => s === 'queued'))
    return false
  return true
}

export const jobStatusMatchesSteps = () => {
  for (const j of run.jobs) {
    const waiting = j.steps.filter((s) => s.status === 'waiting').length
    if (waiting > 1) return false
    if (j.status === 'waiting' && waiting !== 1) return false
    if (j.status !== 'waiting' && waiting !== 0) return false
    if (pipelineDone(j.status) && !j.steps.every((s) => pipelineDone(s.status)))
      return false
    if (j.status === 'success' && j.steps.some((s) => s.status === 'failure'))
      return false
    if (j.status === 'failure' && !j.steps.some((s) => s.status === 'failure'))
      return false
    if (j.status === 'running' && j.steps.every((s) => pipelineDone(s.status)))
      return false
  }
  return true
}

export const stepsStayInOrder = () => {
  for (const j of run.jobs) {
    if (!pipelineDone(j.steps[0].status) && j.steps[1].status !== 'queued')
      return false
  }
  return true
}

export const waitsOnlyOnWaitingSteps = () => {
  for (const j of run.jobs)
    for (const s of j.steps)
      if ((s.status === 'waiting') !== (s.wait !== null)) return false
  return true
}
