import { parse } from 'yaml'
import { globMatcher } from './glob'
import { newId } from './ids'
import { environmentOf } from './deployments'
import type { PipelineRunRec } from './domain/records'

const WORKFLOWS_DIR = '.github/workflows'

export const isWorkflowFile = (path: string) =>
  path.startsWith(`${WORKFLOWS_DIR}/`) &&
  !path.slice(WORKFLOWS_DIR.length + 1).includes('/') &&
  /\.ya?ml$/.test(path)

type PushEvent = {
  ref: string
  sha: string
  actor: string
}

export type Planned = {
  workflow: string
  file: string
  branch: string
  sha: string
  trigger: PipelineRunRec['trigger']
  jobs: PipelineRunRec['jobs']
  annotations: PipelineRunRec['annotations']
}

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj =>
  Boolean(x) && typeof x === 'object' && !Array.isArray(x)
const strings = (x: unknown): Array<string> | null =>
  typeof x === 'string'
    ? [x]
    : Array.isArray(x) && x.every((y) => typeof y === 'string')
      ? x
      : null

type Matrix = Record<string, unknown>

export function matrixOf(job: Record<string, unknown>): Array<Matrix> {
  const strategy = job.strategy
  const m =
    strategy && typeof strategy === 'object'
      ? (strategy as Record<string, unknown>).matrix
      : undefined
  if (!m || typeof m !== 'object' || Array.isArray(m)) return [{}]
  const spec = m as Record<string, unknown>
  const keys = Object.keys(spec).filter(
    (k) => k !== 'include' && k !== 'exclude' && Array.isArray(spec[k]),
  )
  let combos: Array<Matrix> = keys.length ? [{}] : []
  for (const [k, v] of Object.entries(spec)) {
    if (k === 'include' || k === 'exclude' || !Array.isArray(v)) continue
    combos = combos.flatMap((c) => v.map((x: unknown) => ({ ...c, [k]: x })))
  }
  const same = (c: Matrix, e: unknown) =>
    e &&
    typeof e === 'object' &&
    Object.entries(e as Matrix).every(
      ([k, v]) => JSON.stringify(c[k]) === JSON.stringify(v),
    )
  if (Array.isArray(spec.exclude))
    combos = combos.filter(
      (c) => !(spec.exclude as Array<unknown>).some((e) => same(c, e)),
    )
  if (Array.isArray(spec.include))
    for (const inc of spec.include as Array<unknown>) {
      if (!inc || typeof inc !== 'object') continue
      const add = inc as Matrix
      const base = Object.keys(spec).filter(
        (k) => k !== 'include' && k !== 'exclude',
      )
      const hits = combos.filter((c) =>
        base.every(
          (k) => !(k in add) || JSON.stringify(c[k]) === JSON.stringify(add[k]),
        ),
      )
      if (hits.length && base.length)
        for (const h of hits) Object.assign(h, add)
      else combos.push({ ...add })
    }
  return combos.length ? combos : [{}]
}

export function jobName(base: string, m: Matrix): string {
  const values = Object.values(m).filter(
    (v) =>
      typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean',
  )
  const named = substituteMatrix(base, m)
  if (named !== base || !values.length) return named
  return `${base} (${values.join(', ')})`
}

function substituteMatrix(text: string, m: Matrix): string {
  return text.replace(/\$\{\{\s*matrix\.([\w-]+)\s*\}\}/g, (_, k: string) =>
    k in m ? String(m[k]) : '',
  )
}

export function takesPush(
  on: unknown,
  ref: string,
): { yes: boolean; note: string | null } {
  const branch = ref.startsWith('refs/heads/')
    ? ref.slice('refs/heads/'.length)
    : null
  const tag = ref.startsWith('refs/tags/')
    ? ref.slice('refs/tags/'.length)
    : null
  const events = strings(on)
  if (events) return { yes: events.includes('push'), note: null }
  if (!isObj(on) || !('push' in on)) return { yes: false, note: null }
  const push = on.push
  if (!isObj(push)) return { yes: true, note: null }
  const match = (globs: unknown, name: string | null) => {
    const g = strings(globs)
    return g === null || name === null
      ? null
      : g.some((x) => globMatcher(x).test(name))
  }
  const hasBranches = 'branches' in push || 'branches-ignore' in push
  const hasTags = 'tags' in push || 'tags-ignore' in push
  let yes: boolean
  if (branch !== null) {
    if (!hasBranches && hasTags) yes = false
    else if ('branches' in push) yes = match(push.branches, branch) === true
    else if ('branches-ignore' in push)
      yes = match(push['branches-ignore'], branch) !== true
    else yes = true
  } else if (tag !== null) {
    if (!hasTags && hasBranches) yes = false
    else if ('tags' in push) yes = match(push.tags, tag) === true
    else if ('tags-ignore' in push)
      yes = match(push['tags-ignore'], tag) !== true
    else yes = true
  } else yes = false
  const note =
    yes && ('paths' in push || 'paths-ignore' in push)
      ? 'on.push has path filters; cobalt starts the workflow on every matching push.'
      : null
  return { yes, note }
}

export function workflowName(file: string, doc: Obj) {
  return typeof doc.name === 'string' && doc.name
    ? doc.name
    : (file.split('/').pop() ?? file).replace(/\.ya?ml$/, '')
}

function readWorkflow(text: string): Obj | null {
  try {
    const doc: unknown = parse(text)
    return isObj(doc) ? doc : null
  } catch {
    return null
  }
}

function planOne(
  file: string,
  doc: Obj,
  files: Record<string, string>,
  at: { branch: string; sha: string; trigger: Planned['trigger'] },
  annotations: Planned['annotations'],
): Planned | null {
  const jobs = planJobs(isObj(doc.jobs) ? doc.jobs : {}, {
    files,
    prefix: '',
    needs: [],
    annotations,
    depth: 0,
  })
  if (!jobs.length) return null
  return {
    workflow: workflowName(file, doc),
    file,
    branch: at.branch,
    sha: at.sha,
    trigger: at.trigger,
    jobs,
    annotations,
  }
}

export function planPush(
  files: Record<string, string>,
  push: PushEvent,
): Array<Planned> {
  const out: Array<Planned> = []
  const branch = push.ref.replace(/^refs\/(heads|tags)\//, '')
  for (const [file, text] of Object.entries(files).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (!isWorkflowFile(file)) continue
    const doc = readWorkflow(text)
    if (!doc) continue
    const on = doc.on
    const takes = takesPush(on, push.ref)
    if (!takes.yes) continue
    const annotations: Planned['annotations'] = []
    if (takes.note)
      annotations.push({ level: 'warn', text: takes.note, job: '', step: '' })
    const p = planOne(
      file,
      doc,
      files,
      {
        branch,
        sha: push.sha,
        trigger: push.ref.startsWith('refs/tags/') ? 'tag' : 'push',
      },
      annotations,
    )
    if (p) out.push(p)
  }
  return out
}

export function planNamed(
  files: Record<string, string>,
  workflow: string,
  at: { branch: string; sha: string; trigger: Planned['trigger'] },
): Planned | null {
  for (const [file, text] of Object.entries(files).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (!isWorkflowFile(file)) continue
    const doc = readWorkflow(text)
    if (!doc) continue
    const base = (file.split('/').pop() ?? file).replace(/\.ya?ml$/, '')
    if (workflowName(file, doc) !== workflow && base !== workflow) continue
    return planOne(file, doc, files, at, [])
  }
  return null
}

function calledWorkflow(
  uses: string,
  files: Record<string, string>,
): string | null {
  const local = /^\.\/(.+)$/.exec(uses)
  if (local) return files[local[1]] ?? null
  return files[uses] ?? null
}

function planJobs(
  all: Record<string, unknown>,
  o: {
    files: Record<string, string>
    prefix: string
    needs: Array<string>
    annotations: Planned['annotations']
    depth: number
  },
): Planned['jobs'] {
  const jobs: Planned['jobs'] = []
  const baseOf = (key: string) => {
    const raw = all[key]
    const b =
      isObj(raw) && typeof raw.name === 'string' && raw.name ? raw.name : key
    return `${o.prefix}${b}`
  }
  const namesIn = (
    workflowJobs: Record<string, unknown>,
    prefix: string,
    depth: number,
  ): Map<string, Array<string>> => {
    const names = new Map<string, Array<string>>()
    for (const [key, raw] of Object.entries(workflowJobs)) {
      if (!isObj(raw)) continue
      const base = `${prefix}${typeof raw.name === 'string' && raw.name ? raw.name : key}`
      if (typeof raw.uses === 'string') {
        const text = depth < 4 ? calledWorkflow(raw.uses, o.files) : null
        let called: unknown = null
        try {
          called = text ? parse(text) : null
        } catch {
          called = null
        }
        names.set(
          key,
          isObj(called) && isObj(called.jobs)
            ? [...namesIn(called.jobs, `${base} / `, depth + 1).values()].flat()
            : [base],
        )
      } else
        names.set(
          key,
          matrixOf(raw).map((m) => jobName(base, m)),
        )
    }
    return names
  }
  const planned = namesIn(all, o.prefix, o.depth)
  const namesOf = (key: string): Array<string> => planned.get(key) ?? []
  for (const [key, raw] of Object.entries(all)) {
    if (!isObj(raw)) continue
    const base = baseOf(key)
    const needs = [...o.needs, ...(strings(raw.needs) ?? []).flatMap(namesOf)]
    if (typeof raw.uses === 'string') {
      const text = o.depth < 4 ? calledWorkflow(raw.uses, o.files) : null
      let called: unknown = null
      try {
        called = text ? parse(text) : null
      } catch {
        called = null
      }
      if (!isObj(called) || !isObj(called.jobs)) {
        o.annotations.push({
          level: 'warn',
          text: `Job ${base} calls ${raw.uses}, which cobalt could not read, so it does not run.`,
          job: base,
          step: '',
        })
        continue
      }
      const inner = planJobs(called.jobs, {
        ...o,
        prefix: `${base} / `,
        needs,
        depth: o.depth + 1,
      })
      planned.set(
        key,
        inner.map((j) => j.name),
      )
      jobs.push(...inner)
      continue
    }
    const env = environmentOf(raw.environment)
    if (env && 'unknown' in env)
      o.annotations.push({
        level: 'warn',
        text: `Job ${base} names the environment ${env.unknown}; cobalt has development, preview and production (staging means preview, prod production), so it runs without one and gets no values.`,
        job: base,
        step: '',
      })
    for (const m of matrixOf(raw)) {
      const name = jobName(base, m)
      const labels = (strings(raw['runs-on']) ?? []).map((l) =>
        substituteMatrix(l, m).toLowerCase(),
      )
      const steps = (Array.isArray(raw.steps) ? raw.steps : [])
        .filter(isObj)
        .map((st, i) => {
          const uses = typeof st.uses === 'string' ? st.uses : null
          const run = typeof st.run === 'string' ? st.run : null
          return {
            name: substituteMatrix(
              typeof st.name === 'string' && st.name
                ? st.name
                : run
                  ? (run.split('\n')[0] ?? '').slice(0, 80)
                  : uses
                    ? `Run ${uses}`
                    : `Step ${i + 1}`,
              m,
            ),
            status: 'queued' as const,
            duration: 0,
            lines: [],
            wait: null,
          }
        })
      jobs.push({
        name,
        runner: '',
        status: 'queued',
        duration: 0,
        runsOn: labels,
        ...(needs.length ? { needs } : {}),
        runnerId: null,
        lease: null,
        ...(env && 'env' in env ? { environment: env.env } : {}),
        steps,
      })
    }
  }
  return jobs
}

export function runOf(
  p: Planned,
  a: { number: number; actor: string; at: number },
): PipelineRunRec {
  return {
    id: newId('pipeline', a.at),
    number: a.number,
    workflow: p.workflow,
    title: `${p.workflow} on ${p.branch}`,
    branch: p.branch,
    sha: p.sha,
    status: 'queued',
    trigger: p.trigger,
    actor: a.actor,
    started: a.at,
    finished: null,
    file: p.file,
    annotations: p.annotations,
    jobs: p.jobs,
    version: 1,
  }
}
