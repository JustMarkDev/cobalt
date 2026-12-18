// What the agent on someone's machine does with the jobs cobalt gives it
// (cb runner start with the labels t3 and reviewer, once for every
// repository of the account): open a T3 Code thread for a hand-off, and
// review a change with a local coding agent, posting what it finds.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  agentChoice,
  handoffBranch,
  handoffPrompt,
  startT3Thread,
  t3Flags,
} from './commands/handoff'
import { resolve } from './config'
import type { ApiClient } from './client'

type Line = { text: string; level: string | null }

/** A hand-off from the web: the T3 Code thread, in a clone on this machine. */
export async function handOffHere(
  api: ApiClient,
  repo: string,
  subject: string,
  branch: string,
  dir: string,
): Promise<Array<Line>> {
  const { prompt, title } = await handoffPrompt(
    api,
    { slug: repo, path: `/repos/${repo}` },
    subject,
  )
  const ref = subject.startsWith('run:')
    ? subject
    : subject.startsWith('conflicts:')
      ? `conflicts of #${subject.slice('conflicts:'.length)}`
      : `#${subject}`
  const t = await startT3Thread(
    prompt,
    branch,
    `${repo} ${ref}: ${title}`.slice(0, 120),
    dir,
    agentChoice({ branch: handoffBranch(subject) }),
  )
  return [
    {
      text: `Started T3 Code thread ${t.thread} in ${t.project}.`,
      level: 'info',
    },
    ...(t.added
      ? [{ text: `Added ${t.project} to T3 Code.`, level: 'info' }]
      : []),
  ]
}

const CATEGORIES = [
  'security',
  'correctness',
  'reliability',
  'performance',
  'quality',
  'tests',
] as const

export type Finding = {
  severity: 'high' | 'medium' | 'low'
  file: string
  line: number
  title: string
  body?: string
  category?: (typeof CATEGORIES)[number]
  /** A CWE for a security problem, such as CWE-89. */
  cwe?: string
}

/** The findings an agent wrote between <findings> and </findings>. */
export function findingsOf(text: string): Array<Finding> {
  const m = /<findings>([\s\S]*?)<\/findings>/.exec(text)
  if (!m) return []
  let raw: unknown
  try {
    raw = JSON.parse(m[1].trim())
  } catch {
    return []
  }
  return validFindings(raw)
}

export function validFindings(raw: unknown): Array<Finding> {
  if (!Array.isArray(raw)) return []
  return raw
    .filter(
      (f): f is Finding =>
        Boolean(f) &&
        typeof f === 'object' &&
        ['high', 'medium', 'low'].includes((f as Finding).severity) &&
        typeof (f as Finding).file === 'string' &&
        Number.isInteger((f as Finding).line) &&
        (f as Finding).line > 0 &&
        typeof (f as Finding).title === 'string',
    )
    .map((f) => ({
      ...f,
      category: CATEGORIES.includes(f.category!) ? f.category : undefined,
      cwe:
        typeof f.cwe === 'string' && /^CWE-\d{1,5}$/.test(f.cwe)
          ? f.cwe
          : undefined,
      body: f.body || undefined,
    }))
    .slice(0, 30)
}

const PROMPT = (a: {
  structured: boolean
  repo: string
  number: number
  title: string
  description: string
  base: string
  diff: string
}) => `You are reviewing change #${a.number} of ${a.repo}: "${a.title}".
${a.description ? `\nWhat its author says:\n${a.description.slice(0, 4000)}\n` : ''}
The working directory is the repository at the change's newest patch set. Its diff against ${a.base}:

${a.diff}

Review it like a careful senior engineer and a security reviewer: correctness bugs, data loss, broken edge cases, missing tests for risky code, and security problems (injection, broken authentication or authorization, secrets in code, unsafe deserialization, path traversal, SSRF, missing input validation, weak cryptography). Skip style nits. Read files in the repository when you need context. Do not change any file.

${a.structured ? 'Answer with a short summary and the findings, each' : 'Answer with a short summary, then the findings as JSON between <findings> and </findings>: an array of'} {"severity": "high" | "medium" | "low", "category": "security" | "correctness" | "reliability" | "performance" | "quality" | "tests", "cwe": "CWE-89" (security findings only, when one fits), "file": "path in the repository", "line": line number in the new version, "title": "one line", "body": "what is wrong and how to fix it"}. High means it must not land as is. An empty array when there is nothing worth raising.`

/**
 * An AI review of a change: the diff of its newest patch set to a local
 * agent (opencode by default, or CB_REVIEW_COMMAND), and its findings posted
 * on the change.
 */
export async function reviewHere(
  api: ApiClient,
  repo: string,
  number: number,
  patchSet: number,
  dir: string,
): Promise<Array<Line>> {
  const c = (await api.get(`/repos/${repo}/changes/${number}`)).json as {
    title: string
    description: string
    base: string
    head: { patch_set: number; sha: string }
  }
  if (c.head.patch_set !== patchSet)
    return [
      {
        text: `Patch set ${patchSet} is no longer the newest (${c.head.patch_set}): nothing to review.`,
        level: 'info',
      },
    ]
  const diff = Bun.spawnSync(
    ['git', 'diff', '--no-color', `origin/${c.base}...HEAD`],
    { cwd: dir, stdout: 'pipe', stderr: 'pipe' },
  ).stdout.toString()
  if (!diff.trim())
    return [{ text: 'The change has no diff to review.', level: 'info' }]
  // A large diff goes in a file the agent reads, inside .git so it is never committed.
  let shown = diff
  if (diff.length > 60_000) {
    const file = join(dir, '.git', 'cobalt-review.diff')
    writeFileSync(file, diff)
    shown = `(${diff.length.toLocaleString('en')} characters: read it from ${file})`
  }
  const custom = process.env.CB_REVIEW_COMMAND?.trim()
  const via = custom ? 'custom' : reviewer()
  const prompt = PROMPT({
    structured: via === 't3',
    repo,
    number,
    title: c.title,
    description: c.description,
    base: c.base,
    diff: shown,
  })
  const result =
    via === 't3'
      ? await reviewInT3(prompt, dir, `Review ${repo}#${number} PS${patchSet}`)
      : await reviewWith(
          custom
            ? [...custom.split(/\s+/), prompt]
            : via === 'opencode'
              ? ['opencode', 'run', prompt]
              : null,
          dir,
        )
  const { tool, findings, out } = result
  const lines: Array<Line> = [
    {
      text: `${tool} reviewed patch set ${patchSet}: ${findings.length} findings.`,
      level: 'info',
    },
  ]
  // What an earlier review raised and is still open is not raised again.
  const open =
    (
      (
        await api
          .get(`/repos/${repo}/changes/${number}/findings`)
          .catch(() => null)
      )?.json as {
        data: Array<{
          file: string
          line: number
          title: string
          state: string
        }>
      } | null
    )?.data.filter((f) => f.state === 'open') ?? []
  const fresh = findings.filter((f) => !open.some((o) => sameFinding(o, f)))
  if (fresh.length < findings.length)
    lines.push({
      text: `${findings.length - fresh.length} already open from an earlier review, not raised again.`,
      level: 'info',
    })
  for (const f of fresh) {
    try {
      await api.post(`/repos/${repo}/changes/${number}/findings`, {
        body: {
          severity: f.severity,
          file: f.file,
          line: f.line,
          title: f.title.slice(0, 200),
          ...(f.body ? { body: f.body.slice(0, 65536) } : {}),
          ...(f.category ? { category: f.category } : {}),
          ...(f.cwe ? { rule: f.cwe } : {}),
          tool: `ai-review/${tool}`.slice(0, 100),
        },
      })
      lines.push({
        text: `[${f.severity}${f.category ? ` ${f.category}` : ''}] ${f.file}:${f.line} ${f.title}`,
        level: f.severity === 'high' ? 'warn' : null,
      })
    } catch (e) {
      lines.push({
        text: `Could not post ${f.file}:${f.line}: ${e instanceof Error ? e.message : String(e)}`,
        level: 'warn',
      })
    }
  }
  const summary = out.replace(/<findings>[\s\S]*?<\/findings>/, '').trim()
  if (summary)
    lines.push(
      ...summary
        .split('\n')
        .slice(-40)
        .map((t) => ({ text: t.slice(0, 2000), level: null })),
    )
  return lines
}

type Review = { tool: string; findings: Array<Finding>; out: string }

function reviewer(): 't3' | 'opencode' | null {
  const want = resolve('review.with').value
  if (want === 't3' || want === 'opencode') return want
  if (Bun.which('t3')) return 't3'
  if (Bun.which('opencode')) return 'opencode'
  return null
}

async function spawnText(argv: Array<string>, dir: string, stdin?: string) {
  const p = Bun.spawn(argv, {
    cwd: dir,
    stdin: stdin === undefined ? 'ignore' : new TextEncoder().encode(stdin),
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, CB_RUNNER_TOKEN: '' },
  })
  const timer = setTimeout(() => p.kill(), 15 * 60_000)
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ])
  clearTimeout(timer)
  return { out, err, code }
}

async function reviewWith(
  argv: Array<string> | null,
  dir: string,
): Promise<Review> {
  if (!argv)
    throw new Error(
      'No reviewer here: install T3 Code (https://t3.codes) or opencode (https://opencode.ai), or set CB_REVIEW_COMMAND to a command that takes the prompt as its last argument.',
    )
  const { out, err, code } = await spawnText(argv, dir)
  if (code !== 0)
    throw new Error(
      `${argv[0]} ended with ${code}: ${(err || out).trim().slice(-1500)}`,
    )
  return {
    tool: argv[0].split('/').pop() ?? argv[0],
    findings: findingsOf(out),
    out,
  }
}

export const reviewSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'findings'],
  properties: {
    summary: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'severity',
          'category',
          'cwe',
          'file',
          'line',
          'title',
          'body',
        ],
        properties: {
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          category: { type: 'string', enum: [...CATEGORIES] },
          cwe: { type: 'string' },
          file: { type: 'string' },
          line: { type: 'integer', minimum: 1 },
          title: { type: 'string' },
          body: { type: 'string' },
        },
      },
    },
  },
} as const

export function t3Output(stdout: string): {
  summary: string
  findings: Array<Finding>
  thread: string | null
} {
  let reply: unknown
  try {
    reply = JSON.parse(stdout)
  } catch {
    return {
      summary: stdout.trim(),
      findings: findingsOf(stdout),
      thread: null,
    }
  }
  const thread = (reply as { threadId?: unknown } | null)?.threadId
  const output = (reply as { output?: unknown } | null)?.output
  const o = (typeof output === 'string' ? JSON.parse(output) : output) as {
    summary?: unknown
    findings?: unknown
  } | null
  return {
    summary: typeof o?.summary === 'string' ? o.summary : '',
    findings: validFindings(o?.findings),
    thread: typeof thread === 'string' ? thread : null,
  }
}

async function reviewInT3(
  prompt: string,
  dir: string,
  title: string,
): Promise<Review> {
  const schema = join(dir, '.git', 'cobalt-review.schema.json')
  writeFileSync(schema, JSON.stringify(reviewSchema))
  const argv = [
    Bun.which('t3') ?? 't3',
    'thread',
    'start',
    dir,
    '-',
    '--title',
    title,
    ...t3Flags({ ...agentChoice({}), branch: null }),
    '--output-schema',
    schema,
    '--wait',
    '--json',
  ]
  let r = await spawnText(argv, dir, prompt)
  if (r.code !== 0 && /project/i.test(r.err + r.out)) {
    await spawnText([argv[0], 'project', 'add', dir], dir)
    r = await spawnText(argv, dir, prompt)
  }
  if (r.code !== 0)
    throw new Error(
      `T3 Code review ended with ${r.code}: ${(r.err || r.out).trim().slice(-1500)}`,
    )
  const { summary, findings, thread } = t3Output(r.out)
  return {
    tool: 't3',
    findings,
    out: [summary, thread && `T3 Code thread ${thread}`]
      .filter(Boolean)
      .join('\n'),
  }
}

const words = (t: string) =>
  new Set(t.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [])

/**
 * The same problem as one already raised: same file, and a nearby line or a
 * title that says mostly the same thing.
 */
export function sameFinding(
  a: { file: string; line: number; title: string },
  b: { file: string; line: number; title: string },
) {
  if (a.file !== b.file) return false
  if (Math.abs(a.line - b.line) <= 2) return true
  const x = words(a.title)
  const y = words(b.title)
  const both = [...x].filter((w) => y.has(w)).length
  return both / Math.max(1, Math.min(x.size, y.size)) >= 0.6
}
