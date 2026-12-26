import { showTimeline } from '../timeline'
import { showPresence } from '../presence'
import { gitContext, resolveRepo } from '../repo'
import { CbError, exit, print, table } from '../output'
import { has, str } from '../args'
import { resolve } from '../config'
import type { Ctx } from '../output'
import type { Command } from './types'
import type { ConflictsRead } from './handoff'
import {
  forgetConflicts,
  gitRoot,
  readResolution,
  writeConflicts,
} from '../conflicts'

type Change = any

const label = (c: Change) => c.state
const num = (id: string) => id.replace(/^#/, '')

export function blockers(
  requirements: Array<{ state: string; detail: string }>,
): Array<string> {
  return requirements
    .filter((r) => r.state === 'fail' || r.state === 'pending')
    .map((r) => r.detail)
}

export const landHint =
  'cb change view shows each requirement. cb policy explain says which rule asked for it.'

async function find(
  ctx: Ctx,
  repoPath: string,
  id: string | undefined,
): Promise<Change> {
  const api = ctx.api()
  if (id) return (await api.get(`${repoPath}/changes/${num(id)}`)).json
  const branch = gitContext().branch
  if (branch) {
    const found = (
      await api.get(`${repoPath}/changes`, {
        query: { branch, state: 'open,draft', limit: 1 },
      })
    ).json.data[0]
    if (found) return found
  }
  throw new CbError(
    'not_found',
    'No change for the current branch.',
    'cb change list shows open changes. cb change create makes one.',
    exit.notFound,
  )
}

export const change: Command = async (
  { rest: [sub = 'list', ...rest], flags },
  ctx,
) => {
  const repo = resolveRepo(str(flags, 'repo'))
  const api = ctx.api()
  const dry = has(flags, 'dry-run')

  if (sub === 'list') {
    const rows = (
      await api.get(`${repo.path}/changes`, {
        query: { state: has(flags, 'all') ? 'all' : undefined, limit: 200 },
      })
    ).json.data as Array<Change>
    print(ctx, rows, () =>
      table(
        rows.map((c) => [
          `#${c.number}`,
          label(c),
          c.stack ? `${c.stack.position}/${c.stack.size}` : '-',
          c.title,
        ]),
        ['CHANGE', 'STATE', 'STACK', 'TITLE'],
      ),
    )
    return
  }

  if (sub === 'create') {
    const git = gitContext()
    const branch = str(flags, 'branch') ?? git.branch
    const title = str(flags, 'title') ?? git.subject
    if (!branch || !title)
      throw new CbError(
        'missing_context',
        'Could not work out a branch and title.',
        'Run inside a clone, or pass --branch and --title.',
        exit.usage,
      )
    const base = str(flags, 'base') ?? resolve('change.base').value
    const draft =
      has(flags, 'draft') || resolve('change.draft').value === 'true'
    const addresses = (str(flags, 'addresses') ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
      .map((comment) => ({ comment }))
    const r = await api.post(`${repo.path}/changes`, {
      body: {
        branch,
        title,
        base,
        draft,
        ...(addresses.length ? { addresses } : {}),
      },
      dryRun: dry,
    })
    const action = r.headers.get('cb-outcome') ?? 'created'
    print(
      ctx,
      {
        ...r.json,
        id: String(r.json.number),
        action,
        base,
        repo: repo.slug,
        dryRun: dry,
      },
      () =>
        action === 'created'
          ? `${dry ? 'would create' : 'created'} #${r.json.number}  ${title}`
          : `#${r.json.number} ${dry ? 'would be' : 'now'} at patch set ${r.json.patch_set_count}`,
    )
    return
  }

  if (
    ![
      'guide',
      'presence',
      'timeline',
      'view',
      'ready',
      'land',
      'conflicts',
      'resolve',
      'checkout',
    ].includes(sub)
  )
    throw new CbError(
      'unknown_command',
      `change ${sub} is not a command.`,
      'cb change --help lists them.',
      exit.usage,
    )
  const c = await find(ctx, repo.path, rest.at(0))
  if (sub === 'guide') {
    const set = str(flags, 'set')
    const path = `${repo.path}/changes/${c.number}/guide`
    let body: unknown
    if (set)
      try {
        body = JSON.parse(set)
      } catch {
        throw new CbError(
          'bad_json',
          '--set is not JSON.',
          'Send {"summary": "...", "order": [{"path": "...", "why": "...", "risk": "low"}]}.',
          exit.usage,
        )
      }
    const g = set
      ? (await api.put(path, { body, dryRun: has(flags, 'dry-run') })).json
      : (await api.get(path)).json
    print(ctx, { ...g, id: String(c.number) }, () =>
      [
        `#${c.number} guide for patch set ${g.patch_set}${g.current ? '' : ' (an older one)'}`,
        g.summary,
        ...g.order.map(
          (o: { path: string; why: string; risk: string }, i: number) =>
            `${i + 1}. ${o.path} [${o.risk}] ${o.why}`,
        ),
      ].join('\n'),
    )
    return
  }
  if (sub === 'presence') {
    await showPresence(
      ctx,
      `${repo.path}/changes/${c.number}/presence`,
      String(c.number),
      {
        here: has(flags, 'here'),
        path: str(flags, 'path'),
        leave: has(flags, 'leave'),
      },
    )
    return
  }
  if (sub === 'timeline') {
    await showTimeline(
      ctx,
      `${repo.path}/changes/${c.number}/timeline`,
      String(c.number),
    )
    return
  }
  if (sub === 'view') {
    const policy = (await api.get(`${repo.path}/changes/${c.number}/policy`))
      .json
    const why = blockers(policy.requirements)
    print(ctx, { ...c, id: String(c.number), blockers: why }, () =>
      [
        `#${c.number}  ${label(c)}  ${c.title}`,
        `patch sets ${c.patch_set_count}, checks ${c.checks.state}, policy ${c.policy.state}`,
        ...why.map((b) => `  blocked: ${b}`),
      ].join('\n'),
    )
    return
  }

  if (sub === 'ready') {
    const r = (
      await api.post(`${repo.path}/changes/${c.number}/ready`, { dryRun: dry })
    ).json
    print(
      ctx,
      { ...r, id: String(c.number), dryRun: dry },
      () => `${dry ? 'would mark' : 'marked'} #${c.number} ready for review`,
    )
    return
  }

  if (sub === 'land') {
    try {
      await api.post(`${repo.path}/changes/${c.number}/land`, {
        body: { expected_tree: c.head.tree },
        dryRun: dry,
      })
    } catch (e) {
      if (e instanceof CbError && e.code === 'policy_blocked')
        throw new CbError(e.code, e.message, landHint, e.status)
      throw e
    }
    print(
      ctx,
      { id: String(c.number), number: c.number, landed: !dry, dryRun: dry },
      () => `${dry ? 'would land' : 'landed'} #${c.number}`,
    )
    return
  }

  if (sub === 'conflicts') {
    const found = (await api.get(`${repo.path}/changes/${c.number}/conflicts`))
      .json as ConflictsRead
    let wrote: Array<string> = []
    if (has(flags, 'write')) {
      if (!found.resolvable)
        throw new CbError(
          'invalid_state',
          `#${c.number} comes from a fork: resolve it there and push.`,
          undefined,
          exit.error,
        )
      wrote = writeConflicts(gitRoot(), c.number, found)
    }
    print(ctx, { ...found, id: String(c.number), written: wrote }, () =>
      found.files.length === 0
        ? `#${c.number} merges into ${found.base} without conflicts.`
        : [
            `#${c.number} conflicts with ${found.base} in ${found.files.length} file${found.files.length === 1 ? '' : 's'}:`,
            ...found.files.map((f) => `  ${f.kind.padEnd(7)} ${f.path}`),
            wrote.length
              ? `\nWrote them here with conflict markers. Edit them, then run cb change resolve ${c.number}.`
              : `\ncb change conflicts ${c.number} --write puts them in this clone to edit.`,
          ].join('\n'),
    )
    return
  }

  if (sub === 'resolve') {
    const { head, files } = readResolution(gitRoot(), c.number)
    const r = (
      await api.post(`${repo.path}/changes/${c.number}/conflicts`, {
        body: { expected_head: head, files },
        dryRun: dry,
      })
    ).json
    if (!dry) forgetConflicts(gitRoot(), c.number)
    print(
      ctx,
      { ...r, id: String(c.number), dryRun: dry },
      () =>
        `${dry ? 'would resolve' : 'resolved'} #${c.number}: ${Object.keys(files).join(', ')}${dry ? '' : ` (patch set ${r.number})`}`,
    )
    return
  }

  if (sub === 'checkout') {
    print(
      ctx,
      { id: String(c.number), branch: c.branch },
      () => `git switch ${c.branch}`,
    )
    return
  }

  throw new CbError(
    'unknown_command',
    `change ${sub} is not a command.`,
    'cb change --help lists them.',
    exit.usage,
  )
}
