import { resolveRepo } from '../repo'
import { CbError, exit, print } from '../output'
import { has, str } from '../args'
import { resolve } from '../config'
import type { ApiClient } from '../client'
import type { Command } from './types'

const targets = ['t3', 'boat'] as const

export const handoff: Command = async ({ rest: [subject], flags }, ctx) => {
  const repo = resolveRepo(str(flags, 'repo'))
  if (!subject)
    throw new CbError(
      'missing_argument',
      'handoff needs an issue or change.',
      'Example: cb handoff 4,  cb handoff 216 --to boat,  cb handoff run:1839',
      exit.usage,
    )
  const target = str(flags, 'to') ?? resolve('handoff.to').value
  if (!(targets as ReadonlyArray<string>).includes(target))
    throw new CbError(
      'bad_target',
      `${target} is not somewhere to hand off to.`,
      `Use one of: ${targets.join(', ')}.`,
      exit.usage,
    )
  const api = ctx.api()
  const { prompt, type, title } = await handoffPrompt(api, repo, subject)
  const base =
    str(flags, 'base') ??
    (
      (await api.get(repo.path).catch(() => null))?.json as {
        default_branch?: string
      } | null
    )?.default_branch ??
    'main'
  const threadTitle =
    `${repo.slug} ${subject.startsWith('run:') || subject.startsWith('conflicts:') ? subject : `#${subject.replace(/^#/, '')}`}: ${title}`.slice(
      0,
      120,
    )
  const agent = agentChoice({
    provider: str(flags, 'provider'),
    model: str(flags, 'model'),
    effort: str(flags, 'effort'),
    branch: handoffBranch(subject),
  })
  const command =
    target === 't3'
      ? [
          't3 thread start .',
          JSON.stringify(prompt),
          `--worktree ${base}`,
          `--title ${JSON.stringify(threadTitle)}`,
          ...t3Flags(agent),
        ].join(' ')
      : `boat run --repo ${repo.slug} ${JSON.stringify(prompt)}`
  const dry = has(flags, 'dry-run')
  if (!has(flags, 'start') || dry) {
    print(
      ctx,
      {
        to: target,
        subject,
        type,
        prompt,
        command,
        agent,
        started: false,
        dryRun: dry,
      },
      () => command,
    )
    return
  }
  if (target !== 't3')
    throw new CbError(
      'not_supported',
      `cb cannot start ${target} itself yet.`,
      `Run the command it prints without --start.`,
      exit.usage,
    )
  const thread = await startT3Thread(
    prompt,
    base,
    threadTitle,
    undefined,
    agent,
  )
  print(
    ctx,
    {
      to: target,
      subject,
      type,
      prompt,
      command,
      agent,
      started: true,
      ...thread,
    },
    () =>
      `started T3 Code thread ${thread.thread}${thread.added ? ` (added ${thread.project} to T3 Code)` : ''}`,
  )
}

/**
 * Start a T3 Code thread in this folder's project, in a new worktree on
 * `base`, with `prompt` on stdin. A folder T3 Code does not know yet is added
 * as a project first.
 */
export function t3Links(
  slug: string,
  kind: 'issues' | 'changes',
  n: number | string,
  url: string,
): string {
  const host = new URL(url).host
  const change = (num: string) =>
    `link_pull_request with url ${url.replace(/\/(issues|changes)\/\d+$/, `/changes/${num}`)}, repository ${slug}, number ${num}, host ${host}`
  return [
    'In T3 Code, keep this thread linked:',
    kind === 'issues'
      ? `link_issue with url ${url} and key ${slug}#${n};`
      : `${change(String(n))};`,
    `and every change you open, the same way (${change('<number>')}).`,
    'If the repository mirrors to GitHub, also link the pull request there: T3 Code follows it and settles the thread when it merges.',
    'Otherwise settle the thread once the change lands.',
  ].join(' ')
}

export type AgentChoice = {
  provider: string | null
  model: string | null
  effort: string | null
  branch: string | null
}

const setting = (key: Parameters<typeof resolve>[0]) =>
  resolve(key).value.trim() || null

export function agentChoice(given: {
  provider?: string
  model?: string
  effort?: string
  branch?: string | null
}): AgentChoice {
  const provider = given.provider ?? setting('handoff.provider')
  const model = given.model ?? setting('handoff.model')
  if (Boolean(provider) !== Boolean(model))
    throw new CbError(
      'bad_agent',
      'T3 Code needs a provider and a model together.',
      'Example: --provider codex --model gpt-5.5, or cb config set handoff.provider and handoff.model.',
      exit.usage,
    )
  return {
    provider,
    model,
    effort: provider ? (given.effort ?? setting('handoff.effort')) : null,
    branch: given.branch ?? null,
  }
}

export function handoffBranch(subject: string): string {
  const slug = subject
    .replace(/^#/, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
  return `cobalt/${slug}-${Date.now().toString(36)}`
}

export function t3Flags(a: AgentChoice): Array<string> {
  const flags: Array<string> = []
  if (a.provider && a.model)
    flags.push('--provider', a.provider, '--model', a.model)
  if (a.provider && a.effort)
    flags.push(
      '--option',
      `${/codex|openai/i.test(a.provider) ? 'reasoningEffort' : 'effort'}=${a.effort}`,
    )
  if (a.branch) flags.push('--branch', a.branch)
  return flags
}

export async function startT3Thread(
  prompt: string,
  base: string,
  title: string,
  cwd?: string,
  agent: AgentChoice = agentChoice({}),
) {
  const t3 = Bun.which('t3')
  if (!t3)
    throw new CbError(
      't3_not_found',
      'T3 Code is not installed here (no t3 command).',
      'Install it from https://t3.codes, or run the command without --start somewhere it is.',
      exit.error,
    )
  const root =
    cwd ??
    ((
      await exec(['git', 'rev-parse', '--show-toplevel'], '').catch(() => null)
    )?.out.trim() ||
      process.cwd())
  const start = () =>
    exec(
      [
        t3,
        'thread',
        'start',
        root,
        '-',
        '--worktree',
        base,
        '--title',
        title,
        ...t3Flags(agent),
        '--json',
      ],
      prompt,
    )
  let r = await start()
  let added = false
  if (r.code !== 0 && /project/i.test(r.err + r.out)) {
    const add = await exec([t3, 'project', 'add', root], '')
    if (add.code !== 0)
      throw new CbError(
        't3_failed',
        `T3 Code did not add ${root} as a project: ${(add.err || add.out).trim()}`,
        'Is T3 Code running? Start it with t3, then try again.',
        exit.error,
      )
    added = true
    r = await start()
  }
  if (r.code !== 0)
    throw new CbError(
      't3_failed',
      `T3 Code did not start a thread: ${(r.err || r.out).trim()}`,
      'Is T3 Code running? Start it with t3, then try again.',
      exit.error,
    )
  let thread = r.out.trim()
  try {
    const j = JSON.parse(r.out) as { id?: string; threadId?: string }
    thread = j.threadId ?? j.id ?? thread
  } catch {
    // Plain output is the id.
  }
  return { thread, project: root, added }
}

async function exec(cmd: Array<string>, stdin: string) {
  const p = Bun.spawn(cmd, {
    stdin: new TextEncoder().encode(stdin),
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err, code] = await Promise.all([
    new Response(p.stdout).text(),
    new Response(p.stderr).text(),
    p.exited,
  ])
  return { out, err, code }
}

/**
 * The prompt for an agent to work on `subject` (an issue or change number, or
 * run:N): its text, its screenshots and what to do. Also used by the agent
 * runner that takes hand-offs from the web.
 */
export async function handoffPrompt(
  api: ApiClient,
  repo: { slug: string; path: string },
  subject: string,
): Promise<{ prompt: string; type: string; title: string }> {
  const run = /^run:(\d+)$/.exec(subject)
  const dep = /^dep:([^:]+):(\S+)$/.exec(subject)
  const conflicts = /^conflicts:(\d+)$/.exec(subject)
  let prompt: string
  let type: string
  let title = ''
  if (conflicts) {
    const n = conflicts[1]
    const c = (await api.get(`${repo.path}/changes/${n}`)).json as {
      title: string
      branch: string
      base: string
      description?: string
    }
    const found = (await api.get(`${repo.path}/changes/${n}/conflicts`))
      .json as ConflictsRead
    type = 'conflicts'
    title = `Resolve the conflicts of #${n}`
    prompt = conflictsPrompt(repo.slug, Number(n), c, found)
  } else if (dep) {
    const [, ecosystem, name] = dep
    const report = (
      await api.get(`${repo.path}/dependencies`).catch(() => null)
    )?.json as
      | {
          vulnerable: Array<{
            ecosystem: string
            name: string
            version: string
            file: string
            advisories: Array<{
              id: string
              summary: string
              fixed: string | null
            }>
          }>
        }
      | undefined
    const found = report?.vulnerable.filter(
      (v) => v.ecosystem === ecosystem && v.name === name,
    )
    const fixed = found
      ?.flatMap((v) => v.advisories.map((a) => a.fixed))
      .filter((x): x is string => !!x)
    type = 'dependency'
    title = `Update ${name}`
    prompt = [
      `In ${repo.slug}, update the ${ecosystem} dependency ${name}${fixed?.length ? ` to ${fixed.at(-1)} or later` : ' to a version with no known advisory'}.`,
      found?.length
        ? `It is in ${[...new Set(found.map((v) => `${v.file} (${v.version})`))].join(', ')}, with these advisories:\n${found
            .flatMap((v) => v.advisories)
            .map(
              (a) =>
                `- ${a.id}: ${a.summary}${a.fixed ? ` (fixed in ${a.fixed})` : ''}`,
            )
            .join('\n')}`
        : '',
      'Use the package manager so the lockfile and the manifest agree; if it is a dependency of a dependency, update the one that pulls it in, or pin it with the manager\'s override. Run the tests, then open a draft change titled "Update ' +
        name +
        '" with cb change create.',
      `If you have not used cb, run "cb skill" first. Set CB_MODEL to the model you are, so the receipt says so.`,
      process.env.CB_API
        ? `Use this cobalt server: CB_API=${process.env.CB_API}`
        : '',
    ]
      .filter(Boolean)
      .join('\n')
  } else if (run) {
    const p = (
      await api.get(`${repo.path}/pipelines/${run[1]}`).catch(() => null)
    )?.json as
      | {
          number: number
          workflow: string
          branch: string
          title: string
          status: string
          jobs: Array<{
            name: string
            steps: Array<{
              name: string
              status: string
              wait: { reason: string; target: string | null } | null
            }>
          }> | null
        }
      | undefined
    if (!p)
      throw new CbError(
        'not_found',
        `${subject} is not a pipeline run here.`,
        'Pipeline runs are on the Pipelines tab.',
        exit.notFound,
      )
    type = 'pipeline'
    title = p.title
    const waiting = (p.jobs ?? [])
      .flatMap((j, ji) =>
        j.steps.flatMap((st, si) =>
          st.status === 'waiting' && st.wait
            ? [{ job: ji + 1, step: si + 1, name: st.name, wait: st.wait }]
            : [],
        ),
      )
      .at(0)
    if (waiting) {
      const resume = `cb pipeline resume ${p.number} --job ${waiting.job} --step ${waiting.step} --status success --note "<what you did>"`
      prompt = `In ${repo.slug}, pipeline run #${p.number} (${p.workflow}, branch ${p.branch}) is waiting at step "${waiting.name}": ${waiting.wait.reason}. Do that work on ${p.branch} and add a patch set with cb change create. When it is done, resume the run with exactly: ${resume} (use --status failure and say why if it cannot be done). If you have not used cb, run "cb skill" first. Set CB_MODEL to the model you are, so the receipt says so.`
    } else
      prompt = `In ${repo.slug}, pipeline run #${p.number} (${p.workflow}, branch ${p.branch}, "${p.title}") ended ${p.status}. Read its jobs and the failing step's log (cb commands lists the pipelines operations), reproduce the failure, fix it on ${p.branch}, and add a patch set with cb change create. If you have not used cb, run "cb skill" first. Set CB_MODEL to the model you are, so the receipt says so.`
  } else {
    const n = subject.replace(/^#/, '')
    const ref = (await api.get(`${repo.path}/numbers/${n}`).catch(() => null))
      ?.json
    if (!ref)
      throw new CbError(
        'not_found',
        `${subject} is not an issue or change here.`,
        'cb issue list and cb change list show what exists.',
        exit.notFound,
      )
    const kind = ref.type === 'change' ? 'changes' : 'issues'
    const found = (await api.get(`${repo.path}/${kind}/${n}`)).json as {
      title: string
      body?: string
      description?: string
      html_url?: string
    }
    title = found.title
    type = ref.type as string
    const text = (found.body ?? found.description ?? '').trim()
    const media =
      kind === 'issues'
        ? ((
            (
              await api
                .get(`${repo.path}/issues/${n}/evidence`)
                .catch(() => null)
            )?.json as {
              data: Array<{
                kind: string
                caption: string
                upload: { content_url: string | null }
              }>
            } | null
          )?.data ?? [])
        : []
    prompt = [
      `Work on ${repo.slug} #${n}: ${found.title}.`,
      text
        ? `\n${text.length > 6000 ? `${text.slice(0, 6000)}…` : text}\n`
        : '',
      media.length
        ? `Attached to it (download with your cb token, e.g. curl -H "Authorization: Bearer $CB_TOKEN"; they show the problem):\n${media.map((m) => `- ${m.kind}${m.caption ? ` "${m.caption}"` : ''}: ${m.upload.content_url ?? '(still uploading)'}`).join('\n')}\n`
        : '',
      found.html_url ? `It is at ${found.html_url}.` : '',
      found.html_url ? t3Links(repo.slug, kind, n, found.html_url) : '',
      `Open a draft change. If you have not used cb, run "cb skill" first, then "cb context" for policies and the env schema. Set CB_MODEL to the model you are, so the receipt says so.`,
      // A local or self-hosted server: the agent's cb must talk to the same one.
      process.env.CB_API
        ? `Use this cobalt server: CB_API=${process.env.CB_API}`
        : '',
    ]
      .filter(Boolean)
      .join('\n')
  }
  return { prompt, type, title }
}

export type ConflictsRead = {
  head_sha: string
  base: string
  mergeable: boolean
  resolvable: boolean
  merged_cleanly: number
  files: Array<{
    path: string
    kind: 'content' | 'delete' | 'binary'
    base: string | null
    change: string | null
    merged: string | null
  }>
}

/** What an agent needs to resolve a change's conflicts by itself. */
export function conflictsPrompt(
  slug: string,
  n: number,
  c: { title: string; branch: string; base: string; description?: string },
  found: ConflictsRead,
) {
  const kinds = found.files.map((f) =>
    f.kind === 'content'
      ? `- ${f.path}: both sides changed the same lines`
      : f.kind === 'delete'
        ? `- ${f.path}: ${f.change === null ? 'the change deletes it' : `${c.base} deleted it`} and the other side edited it`
        : `- ${f.path}: a binary file changed on both sides`,
  )
  return [
    `In ${slug}, change #${n} "${c.title}" (branch ${c.branch}) does not merge into ${c.base}. ${found.files.length} file${found.files.length === 1 ? '' : 's'} conflict${found.files.length === 1 ? 's' : ''}:`,
    kinds.join('\n'),
    (c.description ?? '').trim()
      ? `\nWhat the change is for:\n${(c.description ?? '').trim().slice(0, 3000)}\n`
      : '',
    `Resolve them so both sides keep working:`,
    `1. Run "cb change conflicts ${n} --write" here. It writes each conflicting file into this clone, merged with git's markers (<<<<<<< ${c.base} … ======= … >>>>>>> ${c.branch}), and remembers the head it read.`,
    `2. Edit each one: keep what ${c.base} added and what the change meant, remove every marker. Delete a file only if it should go. Read the rest of the repository for context, and run its build and tests.`,
    `3. Run "cb change resolve ${n}". It sends those files; cobalt makes one commit on top of ${c.base} and it becomes the change's next patch set. If it says the change moved, start again from step 1.`,
    found.files.some((f) => f.kind === 'binary')
      ? 'A binary file cannot be merged this way: say so, and stop.'
      : '',
    `If you have not used cb, run "cb skill" first. Set CB_MODEL to the model you are, so the receipt says so.`,
    process.env.CB_API
      ? `Use this cobalt server: CB_API=${process.env.CB_API}`
      : '',
  ]
    .filter(Boolean)
    .join('\n')
}
