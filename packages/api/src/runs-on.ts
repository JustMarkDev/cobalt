import { runsOnOf } from './workflow'
import { isWorkflowFile, planNamed } from './actions'
import type { Planned } from './actions'
import type { DomainPort } from './domain/port'
import type { PipelineRunRec } from './domain/records'

async function workflowFiles(d: DomainPort, full: string, sha: string) {
  const listed = await d.svc.git.files(full, sha)
  const files: Record<string, string> = {}
  for (const path of listed.paths.filter(isWorkflowFile).slice(0, 30)) {
    const bytes = await d.svc.git.blob(full, path, sha)
    if (bytes) files[path] = new TextDecoder().decode(bytes)
  }
  return files
}

export async function settleRunsOn(d: DomainPort) {
  const pending = await d.pendingRunsOn()
  for (const p of pending) {
    const full = `${p.owner}/${p.name}`
    if (p.plan) {
      let files: Record<string, string>
      try {
        files = await workflowFiles(d, full, p.sha)
      } catch (e) {
        const missing =
          typeof e === 'object' &&
          e !== null &&
          (e as { _tag?: string })._tag === 'ApiError' &&
          (e as { code?: string }).code === 'not_found'
        if (missing && !d.svc.git.authoritative) files = {}
        else continue
      }
      const plan = planNamed(files, p.workflow, {
        branch: p.branch,
        sha: p.sha,
        trigger: 'event',
      })
      await d.setRunsOn(p.owner, p.name, p.number, null, plan)
      continue
    }
    let text: string | null = null
    try {
      const bytes = await d.svc.git.blob(full, p.file, p.sha)
      text = bytes ? new TextDecoder().decode(bytes) : null
    } catch {
      text = null
    }
    const read = text === null ? null : runsOnOf(text)
    await d.setRunsOn(
      p.owner,
      p.name,
      p.number,
      read
        ? { jobs: Object.fromEntries(read.jobs), warnings: read.warnings }
        : null,
    )
  }
}

export function applyRunsOn(
  r: PipelineRunRec,
  read: { jobs: Record<string, Array<string>>; warnings: Array<string> } | null,
  plan: Planned | null,
  now: number,
) {
  if (r.planPending) {
    if (plan) {
      r.file = plan.file
      r.jobs = plan.jobs
      r.annotations.push(...plan.annotations)
    } else {
      r.status = 'failure'
      r.finished = now
      r.annotations.push({
        level: 'error',
        text: `No workflow named ${r.workflow} in .github/workflows at ${r.sha.slice(0, 7)}.`,
        job: '',
        step: '',
      })
    }
    r.planPending = false
    r.runsOnPending = false
    return
  }
  if (read) {
    for (const j of r.jobs) j.runsOn = read.jobs[j.name] ?? []
    for (const w of read.warnings)
      r.annotations.push({ level: 'warn', text: w, job: '', step: '' })
  } else if (r.jobs.some((j) => j.runsOn?.length))
    r.annotations.push({
      level: 'warn',
      text: `${r.file} could not be read at ${r.sha.slice(0, 7)}, so runs-on was copied from run #${r.runsOnFrom ?? '?'}.`,
      job: '',
      step: '',
    })
  r.runsOnPending = false
}
