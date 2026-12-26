import { parse } from 'yaml'
import { globMatcher } from './glob'
import { ENVIRONMENTS as DEPLOY_ENVIRONMENTS } from './extras'
import type { Environment as DeployEnvironment } from './extras'
export { DEPLOY_ENVIRONMENTS, type DeployEnvironment }

export type EnvProtection = {
  reviewers: Array<string>
  branches: Array<string>
}
export type EnvSettings = Partial<Record<DeployEnvironment, EnvProtection>>

const MAX_REVIEWERS = 20
const MAX_BRANCH_PATTERNS = 20

export type JobApproval = {
  state: 'pending' | 'approved' | 'rejected'
  by: string | null
  at: number | null
  comment: string | null
}

const ALIASES: Record<string, DeployEnvironment> = {
  development: 'development',
  dev: 'development',
  preview: 'preview',
  staging: 'preview',
  production: 'production',
  prod: 'production',
}

export function environmentOf(
  raw: unknown,
): { env: DeployEnvironment } | { unknown: string } | null {
  const name =
    typeof raw === 'string'
      ? raw
      : raw &&
          typeof raw === 'object' &&
          typeof (raw as { name?: unknown }).name === 'string'
        ? (raw as { name: string }).name
        : null
  if (!name) return null
  const key = name.trim().toLowerCase()
  return Object.hasOwn(ALIASES, key) ? { env: ALIASES[key] } : { unknown: name }
}

export function readEnvSettings(json: string | null | undefined): EnvSettings {
  if (!json) return {}
  try {
    const raw = JSON.parse(json) as Partial<
      Record<string, Partial<EnvProtection>>
    >
    const out: EnvSettings = {}
    for (const e of DEPLOY_ENVIRONMENTS) {
      const p = raw[e]
      if (!p) continue
      out[e] = {
        reviewers: Array.isArray(p.reviewers) ? p.reviewers.map(String) : [],
        branches: Array.isArray(p.branches) ? p.branches.map(String) : [],
      }
    }
    return out
  } catch {
    return {}
  }
}

const protectionOf = (s: EnvSettings, e: DeployEnvironment): EnvProtection =>
  s[e] ?? { reviewers: [], branches: [] }

const branchAllowed = (p: EnvProtection, branch: string) =>
  p.branches.length === 0 || p.branches.some((g) => globMatcher(g).test(branch))

type GateJob = {
  status: string
  environment?: DeployEnvironment | null
  approval?: JobApproval | null
  steps: Array<{
    status: string
    lines: Array<{ t: string; level: string | null }>
  }>
}

export function gateJobs(
  r: {
    branch: string
    status: string
    jobs: Array<GateJob & { name: string }>
    annotations: Array<{
      level: 'error' | 'warn'
      text: string
      job: string
      step: string
    }>
  },
  settings: EnvSettings,
): boolean {
  let changed = false
  for (const j of r.jobs) {
    if (j.status !== 'queued' || !j.environment) continue
    const p = protectionOf(settings, j.environment)
    if (!branchAllowed(p, r.branch)) {
      j.status = 'failure'
      for (const s of j.steps) s.status = 'skipped'
      r.annotations.push({
        level: 'error',
        text: `${j.environment} takes jobs only from ${p.branches.join(', ')}, not ${r.branch}.`,
        job: j.name,
        step: '',
      })
      changed = true
      continue
    }
    if (p.reviewers.length && !j.approval) {
      j.approval = { state: 'pending', by: null, at: null, comment: null }
      changed = true
    }
  }
  if (changed) settleAfterGate(r)
  return changed
}

export const approvedToRun = (j: { approval?: JobApproval | null }) =>
  !j.approval || j.approval.state === 'approved'

function settleAfterGate(r: {
  status: string
  jobs: Array<{ status: string }>
}) {
  if (r.jobs.some((j) => ['queued', 'running', 'waiting'].includes(j.status)))
    return
  r.status = r.jobs.some((j) => j.status === 'failure') ? 'failure' : 'success'
}

export function decideApproval(
  r: { status: string; jobs: Array<GateJob & { name: string }> },
  job: number,
  settings: EnvSettings,
  by: string,
  state: 'approved' | 'rejected',
  comment: string | null,
  at: number,
): {
  code: 'not_found' | 'invalid_state' | 'forbidden'
  detail: string
} | null {
  const j = r.jobs.at(job - 1)
  if (!j) return { code: 'not_found', detail: `There is no job ${job}.` }
  if (!j.environment || j.approval?.state !== 'pending')
    return {
      code: 'invalid_state',
      detail: `Job ${job} (${j.name}) is not waiting for an approval.`,
    }
  const p = protectionOf(settings, j.environment)
  if (!p.reviewers.some((h) => h.toLowerCase() === by.toLowerCase()))
    return {
      code: 'forbidden',
      detail: `Only ${p.reviewers.join(', ')} can approve jobs for ${j.environment}.`,
    }
  j.approval = { state, by, at, comment }
  if (state === 'rejected') {
    j.status = 'failure'
    for (const s of j.steps) {
      s.status = 'skipped'
      s.lines.push({
        t: `Rejected by ${by}${comment ? `: ${comment}` : ''}`,
        level: 'error',
      })
    }
    settleAfterGate(r)
  }
  return null
}

export function presentJobEnvironment(j: {
  environment?: DeployEnvironment | null
  approval?: JobApproval | null
}) {
  if (!j.environment) return null
  const a = j.approval
  return {
    name: j.environment,
    approval: a
      ? {
          state: a.state,
          by: a.by,
          at: a.at === null ? null : new Date(a.at).toISOString(),
          comment: a.comment,
        }
      : null,
  }
}

type DispatchInput = {
  name: string
  description: string
  type: 'string' | 'boolean' | 'number' | 'choice' | 'environment'
  required: boolean
  default: string | null
  options: Array<string>
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  Boolean(x) && typeof x === 'object' && !Array.isArray(x)

export function dispatchInputs(text: string): Array<DispatchInput> | null {
  let doc: unknown
  try {
    doc = parse(text)
  } catch {
    return null
  }
  if (!isObj(doc)) return null
  const on = doc.on ?? doc.true
  const takes =
    on === 'workflow_dispatch' ||
    (Array.isArray(on) && on.includes('workflow_dispatch')) ||
    (isObj(on) && 'workflow_dispatch' in on)
  if (!takes) return null
  const d = isObj(on) && isObj(on.workflow_dispatch) ? on.workflow_dispatch : {}
  const inputs = isObj(d.inputs) ? d.inputs : {}
  return Object.entries(inputs).map(([name, raw]) => {
    const i = isObj(raw) ? raw : {}
    const type = [
      'string',
      'boolean',
      'number',
      'choice',
      'environment',
    ].includes(String(i.type))
      ? (String(i.type) as DispatchInput['type'])
      : 'string'
    return {
      name,
      description: typeof i.description === 'string' ? i.description : '',
      type,
      required: i.required === true,
      default:
        typeof i.default === 'string' ||
        typeof i.default === 'number' ||
        typeof i.default === 'boolean'
          ? String(i.default)
          : null,
      options:
        type === 'environment'
          ? [...DEPLOY_ENVIRONMENTS]
          : Array.isArray(i.options)
            ? i.options.map(String)
            : [],
    }
  })
}

export function checkInputs(
  defs: Array<DispatchInput>,
  given: Record<string, string | number | boolean>,
):
  | { values: Record<string, string> }
  | { errors: Array<{ pointer: string; code: string; message: string }> } {
  const errors: Array<{ pointer: string; code: string; message: string }> = []
  const values: Record<string, string> = Object.create(null)
  for (const k of Object.keys(given))
    if (!defs.some((d) => d.name === k))
      errors.push({
        pointer: `/body/inputs/${k}`,
        code: 'unknown_input',
        message: `The workflow has no input ${k}.`,
      })
  for (const d of defs) {
    const raw = Object.hasOwn(given, d.name) ? given[d.name] : undefined
    const v = raw === undefined ? d.default : String(raw)
    const at = `/body/inputs/${d.name}`
    if (v === null || v === '') {
      if (d.required)
        errors.push({
          pointer: at,
          code: 'required',
          message: `${d.name} is required.`,
        })
      else values[d.name] = d.type === 'boolean' ? 'false' : ''
      continue
    }
    if (d.type === 'boolean' && v !== 'true' && v !== 'false')
      errors.push({
        pointer: at,
        code: 'invalid_type',
        message: `${d.name} is true or false.`,
      })
    else if (d.type === 'number' && !Number.isFinite(Number(v)))
      errors.push({
        pointer: at,
        code: 'invalid_type',
        message: `${d.name} is a number.`,
      })
    else if (
      (d.type === 'choice' || d.type === 'environment') &&
      !d.options.includes(v)
    )
      errors.push({
        pointer: at,
        code: 'invalid_value',
        message: `${d.name} is one of ${d.options.join(', ')}.`,
      })
    else values[d.name] = v
  }
  return errors.length ? { errors } : { values: { ...values } }
}

export const ARTIFACT_RETENTION_DAYS = 7
export const ARTIFACT_RETENTION_MAX_DAYS = 30
export const MAX_ARTIFACTS = 50

export type ArtifactRec = {
  name: string
  upload: string
  job: number
  filename: string
  contentType: string
  size: number
  created: number
  expires: number
}

export const ARTIFACT_TYPES = [
  'application/gzip',
  'application/zip',
  'application/octet-stream',
  'application/json',
  'text/plain',
] as const

export function jobEnvironmentRefusal(
  r: {
    number: number
    trigger: string
    jobs: Array<{
      name: string
      status: string
      runnerId?: string | null
      environment?: DeployEnvironment | null
      approval?: JobApproval | null
    }>
  },
  job: number,
  runnerId: string | null | undefined,
  settings: EnvSettings,
):
  | { code: 'not_found' | 'forbidden' | 'invalid_state'; detail: string }
  | { environment: DeployEnvironment } {
  const j = r.jobs.at(job - 1)
  if (!j)
    return { code: 'not_found', detail: `Run ${r.number} has no job ${job}.` }
  if (!runnerId || j.runnerId !== runnerId || j.status !== 'running')
    return {
      code: 'forbidden',
      detail: `Job ${job} of run ${r.number} is not running on this runner.`,
    }
  if (!j.environment)
    return {
      code: 'invalid_state',
      detail: `Job ${j.name} has no environment, so it gets no values.`,
    }
  if (r.trigger === 'change')
    return {
      code: 'forbidden',
      detail:
        'A run for a change never gets values: deploy from a push or start the workflow by hand.',
    }
  const p = settings[j.environment]
  if (j.environment === 'production' && !p?.reviewers.length)
    return {
      code: 'forbidden',
      detail:
        'Production values go to a job only once a reviewer approved it: name reviewers for production first.',
    }
  if (p?.reviewers.length && j.approval?.state !== 'approved')
    return {
      code: 'forbidden',
      detail: `Job ${j.name} was not approved for ${j.environment}.`,
    }
  return { environment: j.environment }
}

export function protectionProblem(p: EnvProtection): string | null {
  if (p.reviewers.length > MAX_REVIEWERS)
    return `At most ${MAX_REVIEWERS} reviewers.`
  if (p.branches.length > MAX_BRANCH_PATTERNS)
    return `At most ${MAX_BRANCH_PATTERNS} branch patterns.`
  for (const h of p.reviewers)
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(h))
      return `${h} is not a handle.`
  for (const b of p.branches)
    if (!b.trim() || b.length > 200)
      return `${JSON.stringify(b)} is not a branch pattern.`
  return null
}
