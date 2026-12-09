import { Effect } from 'effect'
import { z } from 'zod'
import { Domain, defineOp, reply } from '../registry'
import * as S from '../schemas'
import { apiError } from '../problem'
import { changeConflicts, resolveConflicts } from '../change-conflicts'
import { changeHead } from '../push-protection'
import { merge3 } from '../merge3'
import { tryAutoLand } from '../auto-land'
import { specBranch, specVerdict } from '../speculation'
import { changeParams, repoParams } from './common'
import type { DomainPort } from '../domain/port'
import type { Viewer } from '../domain/records'

const tags = ['changes']

const authorOf = (p: NonNullable<Viewer>) => ({
  name: p.handle,
  email: `${p.handle}@users.cobaltforge.dev`,
})

export const getConflicts = defineOp({
  id: 'changes.conflicts.get',
  summary: 'What conflicts between a change and its base',
  description:
    "Each file both the change and its base branch changed since they split, merged line by line: the ones that merge by themselves are counted, the ones that do not are listed with the file where they split, on the base now, in the change, and merged with git's conflict markers. `kind` is `content` (the same lines changed differently), `delete` (one side deleted what the other changed) or `binary`.",
  tags,
  method: 'GET',
  path: '/repos/{owner}/{repo}/changes/{number}/conflicts',
  params: changeParams,
  auth: 'optional',
  scopes: ['pulls:read'],
  pool: 'heavy',
  safety: 'read',
  idempotent: true,
  response: S.ChangeConflicts,
  errors: ['not_found', 'invalid_state', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const { owner, repo, number } = ctx.params
        const c = await changeHead(d, owner, repo, number, ctx.principal)
        if (c.state !== 'open' && c.state !== 'draft')
          throw apiError('invalid_state', `Change #${c.number} is ${c.state}.`)
        const r = await changeConflicts(d, `${owner}/${repo}`, {
          base: c.base,
          branch: c.branch,
          sha: c.head.sha,
        }).catch((e: unknown) => {
          if (e instanceof Error && 'status' in e) throw e
          throw apiError(
            'invalid_state',
            "The change's commits could not be compared with its base in git.",
          )
        })
        return {
          object: 'change_conflicts' as const,
          change: c.number,
          base: c.base,
          base_sha: r.baseSha,
          head_sha: c.head.sha,
          merge_base: r.mergeBase,
          mergeable: r.conflicts.length === 0,
          merged_cleanly: r.clean.size,
          resolvable: !c.head_repo,
          files: r.conflicts,
        }
      })
    }),
})

export const resolveChangeConflicts = defineOp({
  id: 'changes.conflicts.resolve',
  summary: 'Resolve the conflicts of a change',
  description:
    "Send what each conflicting file should be (null deletes it), and the head you read with `expected_head`. One commit is made on the tip of the base branch with every file of the change, the files that merged by themselves, and yours; the change's branch is pointed at it, and it is the next patch set. Approvals do not carry over, since the files changed. A change from a fork is resolved in the fork. Someone who can write to the repository.",
  tags,
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/conflicts',
  params: changeParams,
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: false,
  body: z.strictObject({
    expected_head: z
      .string()
      .regex(/^[0-9a-f]{40}$/)
      .describe('The head commit the conflicts were read at'),
    files: z
      .record(
        z.string(),
        z
          .string()
          .max(1 << 20)
          .nullable(),
      )
      .describe('Each conflicting file, whole, by path; null deletes it'),
  }),
  response: S.PatchSet,
  status: 201,
  errors: [
    'not_found',
    'forbidden',
    'invalid_state',
    'invalid_request',
    'stale_head',
    'stale_base',
    'moved',
  ],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const ps = yield* run(async (d) => {
        const { owner, repo, number } = ctx.params
        await d.repoAccess(owner, repo, ctx.principal, 'write')
        const c = await changeHead(d, owner, repo, number, ctx.principal)
        if (c.state !== 'open' && c.state !== 'draft')
          throw apiError('invalid_state', `Change #${c.number} is ${c.state}.`)
        if (c.head_repo)
          throw apiError(
            'invalid_state',
            `#${c.number} comes from ${c.head_repo}: its branch is there, so resolve the conflicts in the fork and push.`,
          )
        if (c.head.sha !== ctx.body.expected_head)
          throw apiError(
            'stale_head',
            `#${c.number} is at ${c.head.sha.slice(0, 7)} now, not ${ctx.body.expected_head.slice(0, 7)}. Read the conflicts again.`,
          )
        const made = await resolveConflicts(
          d,
          `${owner}/${repo}`,
          { number: c.number, base: c.base, branch: c.branch, sha: c.head.sha },
          ctx.body.files,
          authorOf(ctx.principal!),
        )
        const out = await d.addPatchSet(
          owner,
          repo,
          number,
          ctx.principal,
          {
            sha: made.sha,
            kind: 'update',
            note: `Resolved conflicts with ${c.base}: ${made.resolved.join(', ')}`,
          },
          false,
        )
        await tryAutoLand(d, owner, repo, number)
        return out
      })
      return reply(ps, { status: 201, headers: { location: ps.url } })
    }),
})

/** A branch name for the revert that is not taken yet. */
async function freeBranch(d: DomainPort, full: string, want: string) {
  const taken = new Set(
    ((await d.svc.git.refs?.(full))?.branches ?? []).map((b) => b.name),
  )
  if (!taken.has(want)) return want
  for (let i = 2; i < 100; i++)
    if (!taken.has(`${want}-${i}`)) return `${want}-${i}`
  throw apiError('invalid_state', `Branches ${want}-2 to ${want}-99 are taken.`)
}

export const revertChange = defineOp({
  id: 'changes.revert',
  summary: 'Revert a landed change',
  description:
    "Opens a change that undoes a landed one, on a new branch from the tip of its base: each file goes back to what it was before, merged line by line with anything that changed since. When a later change edited the same lines it is `invalid_state` with the files, to revert by hand. The new change goes through the repository's policy like any other. Someone who can write to the repository.",
  tags,
  method: 'POST',
  path: '/repos/{owner}/{repo}/changes/{number}/revert',
  params: changeParams,
  auth: 'required',
  scopes: ['repo:write'],
  pool: 'write',
  safety: 'write',
  idempotent: false,
  body: z.strictObject({
    draft: z.boolean().optional().describe('Open it as a draft'),
  }),
  response: S.Change,
  status: 201,
  errors: ['not_found', 'forbidden', 'invalid_state', 'moved'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const made = yield* run(async (d) => {
        const { owner, repo, number } = ctx.params
        const full = await d.repoAccess(owner, repo, ctx.principal, 'write')
        const git = d.svc.git
        if (!git.commitFiles)
          throw apiError(
            'invalid_state',
            'This git store cannot write commits, so nothing can be reverted here.',
          )
        const c = (await d.getChange(owner, repo, number, ctx.principal))
          .obj as {
          number: number
          title: string
          state: string
          base: string
          head: { patch_set: number }
        }
        if (c.state !== 'landed')
          throw apiError(
            'invalid_state',
            `#${c.number} is ${c.state}: only a landed change is reverted.`,
          )
        const ps = await d.getPatchSetFiles(
          owner,
          repo,
          number,
          c.head.patch_set,
          ctx.principal,
        )
        if (!ps.available || !ps.files.length)
          throw apiError(
            'invalid_state',
            `#${c.number} came without its files, so there is nothing to revert from.`,
          )
        const tip = (await git.commits(full, 1, { ref: c.base }))[0]?.sha
        if (!tip) throw apiError('not_found', `${c.base} was not found.`)
        const files: Array<{ path: string; content: string | null }> = []
        const stuck: Array<string> = []
        for (const f of ps.files) {
          const now = await git
            .blob(full, f.path, tip)
            .then((b) => (b === null ? null : new TextDecoder().decode(b)))
            .catch(() => null)
          // What the change made, what is there now, what was there before.
          if (now === f.content) {
            files.push({ path: f.path, content: f.base })
            continue
          }
          if (now === null || f.content === null || f.base === null) {
            if (now === f.base) continue
            stuck.push(f.path)
            continue
          }
          const m = merge3(f.content, now, f.base)
          if (m.clean) files.push({ path: f.path, content: m.text })
          else stuck.push(f.path)
        }
        if (stuck.length)
          throw apiError(
            'invalid_state',
            `Later changes edited the same lines in ${stuck.join(', ')}, so #${c.number} cannot be reverted by itself. Revert it by hand.`,
            { extra: { files: stuck } },
          )
        if (!files.length)
          throw apiError(
            'invalid_state',
            `What #${c.number} changed is already gone from ${c.base}.`,
          )
        const branch = await freeBranch(d, full, `revert-${c.number}`)
        const sha = await git.commitFiles(full, {
          branch,
          base: c.base,
          files,
          message: `Revert "${c.title}"\n\nThis reverts #${c.number}.`,
          author: authorOf(ctx.principal!),
        })
        const out = await d.createChange(owner, repo, ctx.principal, {
          branch,
          base: c.base,
          sha,
          title: `Revert “${c.title}”`,
          description: `Reverts #${c.number}.`,
          ...(ctx.body.draft ? { draft: true } : {}),
        })
        return out.change
      })
      return reply(made, {
        status: 201,
        headers: { location: made.url },
      })
    }),
})

const autoMergeOp = (mode: 'auto' | 'queue') =>
  defineOp({
    id: mode === 'auto' ? 'changes.auto_merge.set' : 'changes.queue.join',
    summary:
      mode === 'auto'
        ? 'Land a change by itself once it can'
        : 'Put a change in the queue of its base',
    description:
      mode === 'auto'
        ? 'The change lands under your account as soon as everything the repository asks for holds: the policy, checks, no conflicts, no secrets. Nothing is skipped. It stays set until it lands or you take it back with `DELETE`; a draft must be marked ready first, and a stacked change lands with its stack. Someone who can land here.'
        : 'The change waits its turn behind the ones queued before it on the same base branch, and lands, under your account, when it is first and everything the repository asks for holds. One that cannot land for good (a rule fails, it conflicts with the base, it went back to draft) is taken out with the reason in `left_queue`, and the next one goes; one that is still waiting for checks or a review holds the queue. `DELETE` takes it out. Someone who can land here.',
    tags,
    method: 'PUT',
    path:
      mode === 'auto'
        ? '/repos/{owner}/{repo}/changes/{number}/auto-merge'
        : '/repos/{owner}/{repo}/changes/{number}/queue',
    params: changeParams,
    auth: 'required',
    scopes: ['pulls:merge'],
    pool: 'write',
    safety: 'write',
    idempotent: true,
    dryRun: true,
    response: S.Change,
    errors: ['not_found', 'forbidden', 'invalid_state', 'moved'],
    handler: (ctx) =>
      Effect.gen(function* () {
        const { run } = yield* Domain
        return yield* run(async (d) => {
          const { owner, repo, number } = ctx.params
          const out = await d.setAutoMerge(
            owner,
            repo,
            number,
            ctx.principal,
            mode,
            ctx.dryRun,
          )
          if (ctx.dryRun) return out
          await tryAutoLand(d, owner, repo, number)
          return (await d.getChange(owner, repo, number, ctx.principal))
            .obj as typeof out
        })
      }),
  })

const stopOp = (mode: 'auto' | 'queue') =>
  defineOp({
    id: mode === 'auto' ? 'changes.auto_merge.cancel' : 'changes.queue.leave',
    summary:
      mode === 'auto'
        ? 'Stop a change landing by itself'
        : 'Take a change out of the queue',
    description:
      'It stays open as it is, and lands only when someone lands it. Someone who can land here.',
    tags,
    method: 'DELETE',
    path:
      mode === 'auto'
        ? '/repos/{owner}/{repo}/changes/{number}/auto-merge'
        : '/repos/{owner}/{repo}/changes/{number}/queue',
    params: changeParams,
    auth: 'required',
    scopes: ['pulls:merge'],
    pool: 'write',
    safety: 'write',
    idempotent: true,
    dryRun: true,
    response: S.Change,
    errors: ['not_found', 'forbidden', 'moved'],
    handler: (ctx) =>
      Effect.gen(function* () {
        const { run } = yield* Domain
        return yield* run(async (d) => {
          const { owner, repo, number } = ctx.params
          const out = await d.setAutoMerge(
            owner,
            repo,
            number,
            ctx.principal,
            null,
            ctx.dryRun,
          )
          // The next in the queue may go now.
          if (!ctx.dryRun && mode === 'queue')
            await tryAutoLand(d, owner, repo, number)
          return out
        })
      }),
  })

export const listQueue = defineOp({
  id: 'queues.get',
  summary: "A base branch's queue",
  description:
    'The open changes waiting to land on this branch, first in first, with who queued each and where its policy stands. The first lands when it can; the rest wait their turn. With `queue_speculation` on, the first four are also each merged with the base and every change ahead of it, on a branch `cobalt/queue/<number>`, and `together` says how their checks do there: the first lands once they pass, a later one whose checks fail there while everything ahead passed is taken out at once, and when one leaves, those behind it are merged again without it.',
  tags,
  method: 'GET',
  path: '/repos/{owner}/{repo}/queue',
  params: repoParams,
  query: z.strictObject({
    base: z.string().min(1).max(200).describe('The base branch'),
  }),
  auth: 'optional',
  scopes: ['pulls:read'],
  pool: 'read',
  safety: 'read',
  idempotent: true,
  response: S.MergeQueue,
  errors: ['not_found'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      return yield* run(async (d) => {
        const { owner, repo } = ctx.params
        const full = await d.repoAccess(owner, repo, ctx.principal, 'read')
        const entries = await d.listQueue(
          owner,
          repo,
          ctx.query.base,
          ctx.principal,
        )
        const inputs = await d.speculationInputs?.(full, ctx.query.base)
        const spec =
          inputs?.enabled && d.queueSpec
            ? (await d.queueSpec(full, ctx.query.base)).entries
            : []
        const together = (n: number) => {
          const e = spec.find((x) => x.number === n && !x.landed)
          const c = inputs?.queue.find((x) => x.number === n)
          if (!e || !c || !inputs || e.head !== c.sha) return null
          const v = specVerdict(e, c, inputs.waitChecks)
          return {
            state: e.state === 'built' ? v.state : e.state,
            sha: e.commit,
            branch: specBranch(e.number),
            ahead: e.ahead,
            failed: e.state === 'built' ? v.failed : [],
            waiting: e.state === 'built' ? v.waiting : [],
            reason: e.reason,
          }
        }
        return {
          object: 'merge_queue' as const,
          repo: full,
          base: ctx.query.base,
          speculation: !!inputs?.enabled,
          data: entries.map((e, i) => ({
            position: i + 1,
            change: e.number,
            title: e.title,
            branch: e.branch,
            author: e.author,
            queued_by: e.by,
            queued_at: new Date(e.since).toISOString(),
            policy: e.policy,
            together: together(e.number),
            url: `${d.urls.api}/repos/${full}/changes/${e.number}`,
          })),
        }
      })
    }),
})

export const mergingOps = [
  getConflicts,
  resolveChangeConflicts,
  revertChange,
  autoMergeOp('auto'),
  stopOp('auto'),
  autoMergeOp('queue'),
  stopOp('queue'),
  listQueue,
]
