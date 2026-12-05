import { attachUpload, evidenceFits, evidenceUpload } from '../lib/uploads'
import { tally } from '../lib/stats'
import { v } from 'convex/values'
import { assertMayContribute } from '../lib/contribute'
import { newId } from '@cobaltforge/api/ids'
import { assertParent, triageRefusal } from '@cobaltforge/api/sub-issues'
import { assertUnlocked } from '@cobaltforge/api/reactions'
import type { LockRec } from '@cobaltforge/api/reactions'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { bodyOf } from '../lib/input'
import { actorOf, signedIn, system } from '../lib/actor'
import {
  accessStamp,
  assertMatch,
  canWrite,
  repoByKey,
  resolve,
} from '../lib/access'
import { fail, finish, out } from '../lib/errors'
import {
  actorFor,
  counters,
  emit,
  externalActorFor,
  reserveNumber,
} from '../lib/events'
import { keysetPage } from '../lib/paginate'
import { actorOut, iso, urls } from '../lib/present'
import {
  assignable,
  isDefaultLabel,
  issueOf,
  presentIssue,
  recountLabels,
} from '../lib/issues'
import { labelColorOf } from '@cobaltforge/api/forge/colors'
import { syncAssignees } from '../lib/grants'
import {
  closedAsAfter,
  dueOn,
  milestoneClosed,
  milestoneInUse,
  milestoneMissing,
  presentMilestone,
} from '@cobaltforge/api/milestones'
import type { Fail } from '@cobaltforge/api/milestones'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

const position = v.union(
  v.null(),
  v.object({ key: v.union(v.string(), v.number()), id: v.string() }),
)
const color = v.union(
  v.literal('gray'),
  v.literal('red'),
  v.literal('orange'),
  v.literal('yellow'),
  v.literal('green'),
  v.literal('blue'),
  v.literal('purple'),
)

const failWith: Fail = (code, detail, more) => fail(code, detail, more)
const lockFail = (
  code: 'invalid_state',
  detail: string,
  more?: Record<string, unknown>,
): never => fail(code, detail, more)

async function milestoneRow(ctx: QueryCtx, repo: Doc<'repos'>, n: number) {
  return await ctx.db
    .query('milestones')
    .withIndex('by_repoId_and_number', (q) =>
      q.eq('repoId', repo._id).eq('number', n),
    )
    .unique()
}

async function openMilestone(ctx: QueryCtx, repo: Doc<'repos'>, n: number) {
  const m = await milestoneRow(ctx, repo, n)
  if (!m) return milestoneMissing(failWith, repo.owner, repo.name, n)
  if (m.state !== 'open') milestoneClosed(failWith, n)
  return m
}

type InMilestone = {
  milestone?: number | null
  state: 'open' | 'closed'
} | null

/** Keep a milestone's counts as an issue enters, leaves or changes state. */
async function moveMilestone(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  was: InMilestone,
  now: InMilestone,
) {
  const a = was?.milestone ?? null
  const b = now?.milestone ?? null
  if (a === b && was?.state === now?.state) return
  const bump = async (n: number, state: 'open' | 'closed', by: number) => {
    const m = await milestoneRow(ctx, repo, n)
    if (!m) return
    const field = state === 'open' ? 'openIssues' : 'closedIssues'
    await ctx.db.patch('milestones', m._id, {
      [field]: Math.max(0, m[field] + by),
      version: m.version + 1,
    })
  }
  if (a !== null && was) await bump(a, was.state, -1)
  if (b !== null && now) await bump(b, now.state, 1)
}

/**
 * Our milestone for one a provider names, matched by title: made when we
 * have none by that title, otherwise brought in line with theirs.
 */
async function milestoneFromProvider(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  m: {
    title: string
    description: string
    state: 'open' | 'closed'
    due: string | null
  },
): Promise<number> {
  const all = await ctx.db
    .query('milestones')
    .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id))
    .take(1000)
  const title = m.title.slice(0, 200)
  const description = m.description.slice(0, 5000)
  const at = Date.now()
  const had = all.find((x) => x.title === title)
  if (had) {
    if (
      had.description !== description ||
      had.due !== m.due ||
      had.state !== m.state
    )
      await ctx.db.patch('milestones', had._id, {
        description,
        due: m.due,
        state: m.state,
        closed: m.state === 'closed' ? (had.closed ?? at) : null,
        updated: at,
        version: had.version + 1,
      })
    return had.number
  }
  const number = Math.max(0, ...all.map((x) => x.number)) + 1
  await ctx.db.insert('milestones', {
    repoId: repo._id,
    publicId: newId('milestone', at),
    number,
    title,
    description,
    due: m.due,
    state: m.state,
    openIssues: 0,
    closedIssues: 0,
    created: at,
    updated: at,
    closed: m.state === 'closed' ? at : null,
    version: 1,
  })
  return number
}

type InParent = { parent?: number; state: 'open' | 'closed' } | null

/** A sub-issue joined, left or changed state: its parent's counts follow. */
async function moveParent(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  was: InParent,
  now: InParent,
) {
  const a = was?.parent ?? null
  const b = now?.parent ?? null
  if (a === b && was?.state === now?.state) return
  const bump = async (n: number, state: 'open' | 'closed', by: number) => {
    const parent = await ctx.db
      .query('issues')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', repo._id).eq('number', n),
      )
      .unique()
    if (!parent) return
    await ctx.db.patch('issues', parent._id, {
      subTotal: Math.max(0, (parent.subTotal ?? 0) + by),
      subClosed: Math.max(
        0,
        (parent.subClosed ?? 0) + (state === 'closed' ? by : 0),
      ),
      version: parent.version + 1,
    })
  }
  if (a !== null && was) await bump(a, was.state, -1)
  if (b !== null && now) await bump(b, now.state, 1)
}

async function parentFacts(ctx: QueryCtx, repo: Doc<'repos'>, n: number) {
  const parent = await ctx.db
    .query('issues')
    .withIndex('by_repoId_and_number', (q) =>
      q.eq('repoId', repo._id).eq('number', n),
    )
    .unique()
  return parent
    ? {
        number: n,
        parent: parent.parent ?? null,
        children: parent.subTotal ?? 0,
      }
    : null
}

const shownMilestone = (m: Doc<'milestones'>) =>
  presentMilestone(
    { ...m, id: m.publicId },
    { open: m.openIssues, closed: m.closedIssues },
  )

async function bumpIssues(ctx: MutationCtx, repo: Doc<'repos'>, open = 0) {
  const c = await counters(ctx, repo)
  await ctx.db.patch('repoCounters', c._id, {
    issueRev: c.issueRev + 1,
    openIssues: c.openIssues + open,
  })
}

export const list = query({
  args: {
    owner: v.string(),
    name: v.string(),
    state: v.string(),
    label: v.optional(v.string()),
    author: v.optional(v.string()),
    assignee: v.optional(v.string()),
    milestone: v.optional(v.union(v.number(), v.literal('none'))),
    parent: v.optional(v.number()),
    sort: v.optional(v.union(v.literal('newest'), v.literal('oldest'))),
    after: position,
    limit: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const repo = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    const asc = args.sort === 'oldest'
    const state =
      args.state === 'open' || args.state === 'closed' ? args.state : null
    const page = await keysetPage<Doc<'issues'>>(
      {
        sameKey: () => (async function* () {})(),
        beyond: (key) =>
          state
            ? ctx.db
                .query('issues')
                .withIndex('by_repoId_and_state_and_number', (q) => {
                  const at = q.eq('repoId', repo._id).eq('state', state)
                  if (key === null) return at
                  return asc
                    ? at.gt('number', key as number)
                    : at.lt('number', key as number)
                })
                .order(asc ? 'asc' : 'desc')
            : ctx.db
                .query('issues')
                .withIndex('by_repoId_and_number', (q) => {
                  const at = q.eq('repoId', repo._id)
                  if (key === null) return at
                  return asc
                    ? at.gt('number', key as number)
                    : at.lt('number', key as number)
                })
                .order(asc ? 'asc' : 'desc'),
      },
      (i) => i.number,
      {
        after: args.after,
        limit: args.limit,
        match: (i) =>
          (!args.label || i.labels.includes(args.label)) &&
          (!args.author || i.author.handle === args.author) &&
          (!args.assignee ||
            i.assignees.some((a) => a.handle === args.assignee)) &&
          (args.milestone === undefined ||
            (args.milestone === 'none'
              ? !i.milestone
              : i.milestone === args.milestone)) &&
          (args.parent === undefined || i.parent === args.parent),
      },
    )
    return out({
      items: page.items.map((i) => presentIssue(repo, i)),
      next: page.next,
    })
  },
})

export const get = query({
  args: { owner: v.string(), name: v.string(), number: v.number() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const repo = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    return out(presentIssue(repo, await issueOf(ctx, repo, args.number)))
  },
})

export const version = query({
  args: { owner: v.string(), name: v.string(), number: v.number() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const repo = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    const i = await ctx.db
      .query('issues')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', repo._id).eq('number', args.number),
      )
      .unique()
    return out(
      i
        ? `${i.publicId}.${i.version}.${repo.version}.${await accessStamp(ctx, repo)}`
        : null,
    )
  },
})

async function openWithTitle(ctx: QueryCtx, repo: Doc<'repos'>, title: string) {
  return (
    await ctx.db
      .query('issues')
      .withIndex('by_repoId_and_title', (q) =>
        q.eq('repoId', repo._id).eq('title', title),
      )
      .take(50)
  ).find((i) => i.state === 'open')
}

export const create = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    title: v.string(),
    body: v.optional(v.string()),
    labels: v.optional(v.array(v.string())),
    assignees: v.optional(v.array(v.string())),
    milestone: v.optional(v.union(v.null(), v.number())),
    parent: v.optional(v.union(v.null(), v.number())),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, given) => {
    const args = {
      ...given,
      ...(await bodyOf(ctx, 'issues.create', {
        title: given.title,
        body: given.body,
        labels: given.labels,
        assignees: given.assignees,
        milestone: given.milestone,
        ...(given.parent ? { parent: given.parent } : {}),
      })),
    }
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, args.owner, args.name, p, 'read')
    assertMayContribute(repo, p, 'issue')
    const triage = triageRefusal(
      `${repo.owner}/${repo.name}`,
      await canWrite(ctx, repo, p),
      p,
      args,
    )
    if (triage) fail('forbidden', triage)
    const assignees =
      args.assignees && (await assignable(ctx, repo, args.assignees))
    if (args.milestone) await openMilestone(ctx, repo, args.milestone)
    if (args.parent)
      assertParent(
        failWith,
        { number: (await counters(ctx, repo)).nextNumber, hasChildren: false },
        await parentFacts(ctx, repo, args.parent),
        args.parent,
      )
    const same = await openWithTitle(ctx, repo, args.title)
    if (same)
      return out({ issue: presentIssue(repo, same), outcome: 'unchanged' })
    const at = Date.now()
    const by = await actorFor(ctx, p.handle)
    const c = await counters(ctx, repo)
    await ctx.db.patch('repoCounters', c._id, { nextNumber: c.nextNumber + 1 })
    const body = args.body ?? ''
    await tally(ctx, 'issue.created')
    const id = await ctx.db.insert('issues', {
      repoId: repo._id,
      publicId: newId('issue', at),
      number: c.nextNumber,
      title: args.title,
      body,
      text: `${args.title}\n${body}`,
      state: 'open',
      author: by,
      labels: args.labels ?? [],
      assignees: assignees ?? [],
      milestone: args.milestone ?? null,
      ...(args.parent ? { parent: args.parent } : {}),
      commentCount: 0,
      created: at,
      updated: at,
      closed: null,
      version: 1,
    })
    const issue = (await ctx.db.get('issues', id))!
    await moveMilestone(ctx, repo, null, issue)
    await moveParent(ctx, repo, null, issue)
    await syncAssignees(ctx, issue)
    await recountLabels(ctx, repo._id, null, issue)
    await bumpIssues(ctx, repo, 1)
    const shown = presentIssue(repo, issue)
    await emit(
      ctx,
      repo,
      'issue.created',
      by,
      { object: 'issue', id: issue.publicId, number: issue.number },
      ['state'],
      shown,
    )
    return finish(args.dry, { issue: shown, outcome: 'created' })
  },
})

export const update = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    number: v.number(),
    body: v.object({
      title: v.optional(v.string()),
      body: v.optional(v.string()),
      labels: v.optional(v.array(v.string())),
      state: v.optional(v.union(v.literal('open'), v.literal('closed'))),
      assignees: v.optional(v.array(v.string())),
      closed_as: v.optional(
        v.union(v.literal('completed'), v.literal('not_planned')),
      ),
      milestone: v.optional(v.union(v.null(), v.number())),
      parent: v.optional(v.union(v.null(), v.number())),
    }),
    fields: v.array(v.string()),
    ifMatch: v.optional(v.union(v.null(), v.string())),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (
    ctx,
    { owner, name, number, body: given, fields, ifMatch, dry },
  ) => {
    const body = await bodyOf(ctx, 'issues.update', given)
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, owner, name, p, 'write')
    const i = await issueOf(ctx, repo, number)
    const assignees =
      body.assignees && (await assignable(ctx, repo, body.assignees))
    const closedAs = closedAsAfter(failWith, i, body)
    if (body.milestone && body.milestone !== i.milestone)
      await openMilestone(ctx, repo, body.milestone)
    if (body.parent && body.parent !== i.parent)
      assertParent(
        failWith,
        { number: i.number, hasChildren: (i.subTotal ?? 0) > 0 },
        await parentFacts(ctx, repo, body.parent),
        body.parent,
      )
    const handles = (a: Array<{ handle: string }> | undefined) =>
      (a ?? []).map((x) => x.handle).join(',')
    assertMatch(ifMatch, `${i.publicId}.${i.version}`, () =>
      presentIssue(repo, i),
    )
    const same =
      (body.title === undefined || body.title === i.title) &&
      (body.body === undefined || body.body === i.body) &&
      (body.labels === undefined ||
        JSON.stringify(body.labels) === JSON.stringify(i.labels)) &&
      (body.state === undefined || body.state === i.state) &&
      (assignees === undefined ||
        handles(assignees) === handles(i.assignees)) &&
      (body.milestone === undefined ||
        (body.milestone ?? null) === (i.milestone ?? null)) &&
      (body.parent === undefined ||
        (body.parent ?? null) === (i.parent ?? null)) &&
      closedAs === (i.state === 'closed' ? (i.closedAs ?? null) : null)
    if (same) return out(presentIssue(repo, i))
    const at = Date.now()
    const next: Partial<Doc<'issues'>> = {
      title: body.title ?? i.title,
      body: body.body ?? i.body,
      labels: body.labels ?? i.labels,
      assignees: assignees ?? i.assignees,
      updated: at,
      version: i.version + 1,
    }
    next.text = `${next.title}\n${next.body}`
    if (body.state !== undefined && body.state !== i.state) {
      next.state = body.state
      next.closed = body.state === 'closed' ? at : null
    }
    next.closedAs = closedAs ?? undefined
    if (body.milestone !== undefined) next.milestone = body.milestone
    if (body.parent !== undefined) next.parent = body.parent ?? undefined
    await ctx.db.patch('issues', i._id, next)
    const after = (await ctx.db.get('issues', i._id))!
    await moveMilestone(ctx, repo, i, after)
    await moveParent(ctx, repo, i, after)
    await syncAssignees(ctx, after)
    await recountLabels(ctx, repo._id, i, after)
    const opened =
      (after.state === 'open' ? 1 : 0) - (i.state === 'open' ? 1 : 0)
    await bumpIssues(ctx, repo, opened)
    const shown = presentIssue(repo, after)
    await emit(
      ctx,
      repo,
      after.state === 'closed' ? 'issue.closed' : 'issue.updated',
      await actorFor(ctx, p.handle),
      { object: 'issue', id: after.publicId, number: after.number },
      fields,
      shown,
    )
    return finish(dry, shown)
  },
})

function presentLabel(l: Doc<'labels'>, shown: Partial<Doc<'labels'>> = {}) {
  const x = { ...l, ...shown }
  return {
    object: 'label' as const,
    id: x.publicId,
    name: x.name,
    color: x.color,
    description: x.description,
    issues: x.openIssues,
    created_at: iso(x.created),
  }
}

async function labelOf(ctx: QueryCtx, repo: Doc<'repos'>, label: string) {
  const l = await ctx.db
    .query('labels')
    .withIndex('by_repoId_and_key', (q) =>
      q.eq('repoId', repo._id).eq('key', label.toLowerCase()),
    )
    .unique()
  if (!l) fail('not_found', `No label ${label} in ${repo.owner}/${repo.name}.`)
  return l
}

export const listLabels = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const repo = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    const all = await ctx.db
      .query('labels')
      .withIndex('by_repoId_and_key', (q) => q.eq('repoId', repo._id))
      .take(1000)
    all.sort((a, b) => (a.name < b.name ? -1 : 1))
    return out(all.map((l) => presentLabel(l)))
  },
})

export const labelsVersion = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const repo = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    const c = await counters(ctx, repo)
    return out(
      `${repo.publicId}.${c.labelRev}.${c.issueRev}.${await accessStamp(ctx, repo)}`,
    )
  },
})

async function bumpLabels(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  issues = false,
) {
  const c = await counters(ctx, repo)
  await ctx.db.patch('repoCounters', c._id, {
    labelRev: c.labelRev + 1,
    ...(issues ? { issueRev: c.issueRev + 1 } : {}),
  })
}

export const createLabel = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    label: v.string(),
    color: v.optional(color),
    description: v.optional(v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, args.owner, args.name, p, 'write')
    const have = await ctx.db
      .query('labels')
      .withIndex('by_repoId_and_key', (q) =>
        q.eq('repoId', repo._id).eq('key', args.label.toLowerCase()),
      )
      .unique()
    if (have) return out({ label: presentLabel(have), outcome: 'unchanged' })
    const at = Date.now()
    const id = await ctx.db.insert('labels', {
      repoId: repo._id,
      publicId: newId('label', at),
      name: args.label,
      key: args.label.toLowerCase(),
      color: args.color ?? 'gray',
      description: args.description ?? '',
      created: at,
      openIssues: 0,
    })
    await bumpLabels(ctx, repo)
    return finish(args.dry, {
      label: presentLabel((await ctx.db.get('labels', id))!),
      outcome: 'created',
    })
  },
})

async function* issuesWith(ctx: QueryCtx, repo: Doc<'repos'>, label: string) {
  for await (const i of ctx.db
    .query('issues')
    .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id)))
    if (i.labels.includes(label)) yield i
}

export const updateLabel = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    label: v.string(),
    body: v.object({
      name: v.optional(v.string()),
      color: v.optional(color),
      description: v.optional(v.string()),
    }),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, { owner, name, label, body, dry }) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, owner, name, p, 'write')
    const l = await labelOf(ctx, repo, label)
    const renamed = body.name !== undefined && body.name !== l.name
    if (renamed && body.name!.toLowerCase() !== l.key) {
      const taken = await ctx.db
        .query('labels')
        .withIndex('by_repoId_and_key', (q) =>
          q.eq('repoId', repo._id).eq('key', body.name!.toLowerCase()),
        )
        .unique()
      if (taken)
        fail('invalid_request', `${body.name} is already a label.`, {
          errors: [
            {
              pointer: '/body/name',
              code: 'taken',
              message: `There is already a label called ${body.name}.`,
            },
          ],
        })
    }
    const next = {
      name: body.name ?? l.name,
      key: (body.name ?? l.name).toLowerCase(),
      color: body.color ?? l.color,
      description: body.description ?? l.description,
    }
    if (renamed) {
      const at = Date.now()
      for await (const i of issuesWith(ctx, repo, l.name))
        await ctx.db.patch('issues', i._id, {
          labels: i.labels.map((x) => (x === l.name ? next.name : x)),
          version: i.version + 1,
          updated: at,
        })
    }
    await ctx.db.patch('labels', l._id, next)
    await bumpLabels(ctx, repo, renamed)
    return finish(dry, presentLabel((await ctx.db.get('labels', l._id))!))
  },
})

export const deleteLabel = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    label: v.string(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, args.owner, args.name, p, 'write')
    const l = await labelOf(ctx, repo, args.label)
    const at = Date.now()
    for await (const i of issuesWith(ctx, repo, l.name))
      await ctx.db.patch('issues', i._id, {
        labels: i.labels.filter((x) => x !== l.name),
        version: i.version + 1,
        updated: at,
      })
    await ctx.db.delete('labels', l._id)
    await bumpLabels(ctx, repo, true)
    return finish(args.dry, null)
  },
})

export function presentComment(
  i: Doc<'issues'>,
  c: Doc<'issueComments'>,
  shown: Partial<Doc<'issueComments'>> = {},
) {
  const x = { ...c, ...shown }
  return {
    object: 'issue_comment' as const,
    id: x.publicId,
    issue: i.number,
    author: actorOut(x.author),
    body: x.body,
    created_at: iso(x.created),
    updated_at: iso(x.updated),
    version: x.version,
  }
}

export const listComments = query({
  args: {
    owner: v.string(),
    name: v.string(),
    number: v.number(),
    after: position,
    limit: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const repo = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    const i = await issueOf(ctx, repo, args.number)
    let start = 0
    const all = await ctx.db
      .query('issueComments')
      .withIndex('by_issueId', (q) => q.eq('issueId', i._id))
      .take(
        Math.min(
          10_000,
          (args.after ? Number(args.after.key) : 0) + args.limit + 1 + 100,
        ),
      )
    if (args.after) {
      const k = all.findIndex((c) => c.publicId === args.after!.id)
      start = k >= 0 ? k + 1 : Math.min(Number(args.after.key), all.length)
    }
    const items = all.slice(start, start + args.limit)
    const last = items.at(-1)
    return out({
      items: items.map((c) => presentComment(i, c)),
      next:
        start + args.limit < i.commentCount && last
          ? { key: start + args.limit, id: last.publicId }
          : null,
    })
  },
})

export const commentsVersion = query({
  args: { owner: v.string(), name: v.string(), number: v.number() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const repo = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    const i = await ctx.db
      .query('issues')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', repo._id).eq('number', args.number),
      )
      .unique()
    return out(
      i ? `${i.publicId}.${i.version}.c.${await accessStamp(ctx, repo)}` : null,
    )
  },
})

export const createComment = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    number: v.number(),
    body: v.string(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, given) => {
    const args = {
      ...given,
      ...(await bodyOf(ctx, 'comments.create', { body: given.body })),
    }
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, args.owner, args.name, p)
    const i = await issueOf(ctx, repo, args.number)
    assertUnlocked(
      lockFail,
      i.locked as LockRec | undefined,
      await canWrite(ctx, repo, p),
      `#${i.number}`,
    )
    const at = Date.now()
    const by = await actorFor(ctx, p.handle)
    const id = await ctx.db.insert('issueComments', {
      issueId: i._id,
      repoId: repo._id,
      publicId: newId('comment', at),
      author: by,
      body: args.body,
      created: at,
      updated: at,
      version: 1,
    })
    await ctx.db.patch('issues', i._id, {
      commentCount: i.commentCount + 1,
      updated: at,
      version: i.version + 1,
    })
    await bumpIssues(ctx, repo)
    const shown = presentComment(i, (await ctx.db.get('issueComments', id))!)
    await emit(
      ctx,
      repo,
      'issue.commented',
      by,
      { object: 'issue', id: i.publicId, number: i.number },
      ['comments'],
      shown,
    )
    return finish(args.dry, shown)
  },
})

async function commentOf(ctx: QueryCtx, repo: Doc<'repos'>, id: string) {
  const c = await ctx.db
    .query('issueComments')
    .withIndex('by_repoId_and_publicId', (q) =>
      q.eq('repoId', repo._id).eq('publicId', id),
    )
    .unique()
  const i = c && (await ctx.db.get('issues', c.issueId))
  if (!c || !i)
    fail('not_found', `No comment ${id} in ${repo.owner}/${repo.name}.`)
  return { i, c }
}

export const updateComment = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    id: v.string(),
    body: v.string(),
    ifMatch: v.optional(v.union(v.null(), v.string())),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, args.owner, args.name, p)
    const { i, c } = await commentOf(ctx, repo, args.id)
    if (c.author.handle !== p.handle)
      fail('forbidden', 'Only its author can edit a comment.')
    assertMatch(args.ifMatch, `${c.publicId}.${c.version}`, () =>
      presentComment(i, c),
    )
    if (args.body === c.body) return out(presentComment(i, c))
    await ctx.db.patch('issueComments', c._id, {
      body: args.body,
      updated: Date.now(),
      version: c.version + 1,
    })
    await ctx.db.patch('issues', i._id, { version: i.version + 1 })
    await bumpIssues(ctx, repo)
    return finish(
      args.dry,
      presentComment(i, (await ctx.db.get('issueComments', c._id))!),
    )
  },
})

export const deleteComment = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    id: v.string(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, args.owner, args.name, p)
    const { i, c } = await commentOf(ctx, repo, args.id)
    if (c.author.handle !== p.handle && !(await canWrite(ctx, repo, p)))
      fail(
        'forbidden',
        'Only its author or someone who can change the repository can delete a comment.',
      )
    await ctx.db.delete('issueComments', c._id)
    await ctx.db.patch('issues', i._id, {
      commentCount: Math.max(0, i.commentCount - 1),
      version: i.version + 1,
    })
    await bumpIssues(ctx, repo)
    return finish(args.dry, null)
  },
})

export function presentIssueEvidence(
  i: Doc<'issues'>,
  e: Doc<'issueEvidence'>,
) {
  return {
    object: 'issue_evidence' as const,
    id: e.publicId,
    issue: i.number,
    kind: e.kind,
    caption: e.caption,
    upload: {
      id: e.upload.id,
      content_type: e.upload.contentType,
      size: e.upload.size,
      sha256: e.upload.sha256,
      content_url: `${urls().api}/uploads/${e.upload.id}/content`,
    },
    created_by: actorOut(e.by),
    created_at: iso(e.created),
  }
}

export const addEvidence = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    number: v.number(),
    kind: v.union(v.literal('image'), v.literal('recording')),
    caption: v.string(),
    upload: v.object({
      id: v.string(),
      contentType: v.string(),
      size: v.number(),
      sha256: v.string(),
    }),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, args.owner, args.name, p)
    const i = await issueOf(ctx, repo, args.number)
    const by = await actorFor(ctx, p.handle)
    const at = Date.now()
    const upload = evidenceUpload(
      await attachUpload(ctx, args.upload.id, repo, p, evidenceFits[args.kind]),
    )
    const id = await ctx.db.insert('issueEvidence', {
      issueId: i._id,
      publicId: newId('evidence', at),
      kind: args.kind,
      caption: args.caption,
      upload,
      by,
      created: at,
    })
    await ctx.db.patch('issues', i._id, { updated: at, version: i.version + 1 })
    await bumpIssues(ctx, repo)
    const after = (await ctx.db.get('issues', i._id))!
    await emit(
      ctx,
      repo,
      'issue.updated',
      by,
      { object: 'issue', id: i.publicId, number: i.number },
      ['evidence'],
      presentIssue(repo, after),
    )
    return finish(args.dry, {
      evidence: presentIssueEvidence(
        after,
        (await ctx.db.get('issueEvidence', id))!,
      ),
      repo: `${repo.owner}/${repo.name}`,
      repoId: repo.publicId,
    })
  },
})

export const listEvidence = query({
  args: { owner: v.string(), name: v.string(), number: v.number() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const repo = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    const i = await issueOf(ctx, repo, args.number)
    const all = await ctx.db
      .query('issueEvidence')
      .withIndex('by_issueId', (q) => q.eq('issueId', i._id))
      .take(1000)
    return out(
      all.map((e) => ({
        uploadId: e.upload.id,
        shown: presentIssueEvidence(i, e),
      })),
    )
  },
})

const importedActor = v.union(
  v.null(),
  v.object({ id: v.string(), login: v.string() }),
)

/**
 * The labels of the provider a repository is linked to, with the nearest
 * colour here. On the first import the default labels nobody used yet make
 * way for the provider's own.
 */
export const importLabels = mutation({
  args: {
    repo: v.string(),
    host: v.string(),
    labels: v.array(
      v.object({
        name: v.string(),
        color: v.string(),
        description: v.string(),
      }),
    ),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await repoByKey(ctx, a.repo)
    if (!repo) fail('not_found', `No repository ${a.repo}.`)
    const at = Date.now()
    const theirs = new Set<string>()
    let changed = 0
    for (const l of a.labels.slice(0, 500)) {
      const name = l.name.trim().slice(0, 100)
      const key = name.toLowerCase()
      if (!name || theirs.has(key)) continue
      theirs.add(key)
      const tone = labelColorOf(l.color)
      const description = l.description.slice(0, 500)
      const have = await ctx.db
        .query('labels')
        .withIndex('by_repoId_and_key', (q) =>
          q.eq('repoId', repo._id).eq('key', key),
        )
        .unique()
      if (have) {
        if (
          have.name !== name ||
          have.color !== tone ||
          have.description !== description
        ) {
          await ctx.db.patch('labels', have._id, {
            name,
            color: tone,
            description,
          })
          changed++
        }
        continue
      }
      await ctx.db.insert('labels', {
        repoId: repo._id,
        publicId: newId('label', at),
        name,
        key,
        color: tone,
        description,
        created: at,
        openIssues: 0,
      })
      changed++
    }
    if (theirs.size)
      for (const l of await ctx.db
        .query('labels')
        .withIndex('by_repoId_and_key', (q) => q.eq('repoId', repo._id))
        .take(600)) {
        // Seeded with the repository and never used: not the provider's.
        if (
          theirs.has(l.key) ||
          l.created !== repo.created ||
          l.openIssues > 0 ||
          !isDefaultLabel(l.key)
        )
          continue
        let used = false
        for await (const i of issuesWith(ctx, repo, l.key)) {
          void i
          used = true
          break
        }
        if (used) continue
        await ctx.db.delete('labels', l._id)
        changed++
      }
    if (changed) await bumpLabels(ctx, repo)
    return out(changed ? 'updated' : 'unchanged')
  },
})

export const importIssue = mutation({
  args: {
    repo: v.string(),
    host: v.string(),
    number: v.number(),
    title: v.string(),
    body: v.string(),
    state: v.union(v.literal('open'), v.literal('closed')),
    author: importedActor,
    labels: v.array(v.string()),
    closedAs: v.optional(
      v.union(
        v.null(),
        v.literal('completed'),
        v.literal('not_planned'),
        v.literal('duplicate'),
      ),
    ),
    milestone: v.optional(
      v.union(
        v.null(),
        v.object({
          title: v.string(),
          description: v.string(),
          state: v.union(v.literal('open'), v.literal('closed')),
          due: v.union(v.null(), v.string()),
        }),
      ),
    ),
    assignees: v.optional(
      v.array(v.object({ id: v.string(), login: v.string() })),
    ),
    created: v.number(),
    updated: v.number(),
    closed: v.union(v.null(), v.number()),
    comments: v.array(
      v.object({
        id: v.string(),
        author: importedActor,
        body: v.string(),
        created: v.number(),
        updated: v.number(),
      }),
    ),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await repoByKey(ctx, a.repo)
    if (!repo) fail('not_found', `No repository ${a.repo}.`)
    const who = (x: { id: string; login: string } | null) =>
      externalActorFor(ctx, a.host, x?.id ?? 'ghost', x?.login ?? 'ghost')
    const author = await who(a.author)
    const assignees = []
    for (const x of (a.assignees ?? []).slice(0, 10))
      assignees.push(await who(x))
    const publicId = `iss_${a.host}_${a.number}`
    const had = await ctx.db
      .query('issues')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', repo._id).eq('number', a.number),
      )
      .unique()
    if (had && had.publicId !== publicId) return out('taken')
    if (!had) {
      const change = await ctx.db
        .query('changes')
        .withIndex('by_repoId_and_number', (q) =>
          q.eq('repoId', repo._id).eq('number', a.number),
        )
        .unique()
      if (change) return out('taken')
    }
    // Undefined: the provider has no milestones, so ours stays as it is.
    const milestone =
      a.milestone === undefined
        ? had?.milestone
        : a.milestone === null
          ? undefined
          : await milestoneFromProvider(ctx, repo, a.milestone)
    const fields = {
      milestone,
      title: a.title.slice(0, 1000),
      body: a.body.slice(0, 200_000),
      text: `${a.title}\n${a.body}`.slice(0, 200_000),
      state: a.state,
      labels: a.labels.slice(0, 50),
      updated: Math.max(a.updated, had?.updated ?? 0),
      closed: a.closed,
      closedAs: a.state === 'closed' ? (a.closedAs ?? undefined) : undefined,
      assignees,
    }
    let issueId = had?._id
    let outcome = 'unchanged'
    if (had) {
      const same =
        had.author.handle === author.handle &&
        had.title === fields.title &&
        had.body === fields.body &&
        had.state === fields.state &&
        had.closedAs === fields.closedAs &&
        had.milestone === fields.milestone &&
        JSON.stringify(had.assignees.map((x) => x.handle)) ===
          JSON.stringify(fields.assignees.map((x) => x.handle)) &&
        JSON.stringify(had.labels) === JSON.stringify(fields.labels)
      if (!same) {
        await ctx.db.patch('issues', had._id, {
          ...fields,
          author,
          version: had.version + 1,
        })
        await moveMilestone(ctx, repo, had, { ...had, ...fields })
        await moveParent(ctx, repo, had, { ...had, ...fields })
        await recountLabels(ctx, repo._id, had, fields)
        await bumpIssues(
          ctx,
          repo,
          (fields.state === 'open' ? 1 : 0) - (had.state === 'open' ? 1 : 0),
        )
        outcome = 'updated'
      }
    } else {
      await tally(ctx, 'issue.created')
      issueId = await ctx.db.insert('issues', {
        repoId: repo._id,
        publicId,
        number: a.number,
        ...fields,
        author,
        commentCount: 0,
        created: a.created,
        version: 1,
      })
      await reserveNumber(ctx, repo, a.number)
      await moveMilestone(ctx, repo, null, { ...fields })
      await recountLabels(ctx, repo._id, null, fields)
      await bumpIssues(ctx, repo, fields.state === 'open' ? 1 : 0)
      outcome = 'created'
    }
    let added = 0
    for (const c of a.comments.slice(0, 1000)) {
      const cid = `cmt_${a.host}_${c.id}`.slice(0, 64)
      const old = await ctx.db
        .query('issueComments')
        .withIndex('by_repoId_and_publicId', (q) =>
          q.eq('repoId', repo._id).eq('publicId', cid),
        )
        .unique()
      if (old) {
        // Someone who linked their account since is shown as themselves.
        const by = await who(c.author)
        if (old.updated !== c.updated || old.author.handle !== by.handle)
          await ctx.db.patch('issueComments', old._id, {
            body: c.body.slice(0, 100_000),
            author: by,
            updated: c.updated,
            version: old.version + 1,
          })
        continue
      }
      await ctx.db.insert('issueComments', {
        issueId: issueId!,
        repoId: repo._id,
        publicId: cid,
        author: await who(c.author),
        body: c.body.slice(0, 100_000),
        created: c.created,
        updated: c.updated,
        version: 1,
      })
      added++
    }
    if (added) {
      const i = (await ctx.db.get('issues', issueId!))!
      await ctx.db.patch('issues', i._id, {
        commentCount: i.commentCount + added,
        version: i.version + 1,
      })
      if (outcome === 'unchanged') outcome = 'updated'
    }
    if (outcome !== 'unchanged') await bumpIssues(ctx, repo)
    return out(outcome)
  },
})

export const listMilestones = query({
  args: {
    owner: v.string(),
    name: v.string(),
    state: v.union(v.literal('open'), v.literal('closed'), v.literal('all')),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const repo = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    const all = await ctx.db
      .query('milestones')
      .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id))
      .take(1000)
    return out(
      all
        .filter((m) => args.state === 'all' || m.state === args.state)
        .sort((a, b) =>
          (a.due ?? '9999') < (b.due ?? '9999')
            ? -1
            : (a.due ?? '9999') > (b.due ?? '9999')
              ? 1
              : a.number - b.number,
        )
        .map(shownMilestone),
    )
  },
})

export const milestonesVersion = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const repo = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    const all = await ctx.db
      .query('milestones')
      .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id))
      .take(1000)
    const c = await counters(ctx, repo)
    return out(
      `${repo.publicId}.${all.reduce((n, m) => n + m.version, 0)}.${all.length}.${c.issueRev}.${await accessStamp(ctx, repo)}`,
    )
  },
})

export const getMilestone = query({
  args: { owner: v.string(), name: v.string(), number: v.number() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const repo = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    const m = await milestoneRow(ctx, repo, args.number)
    if (!m)
      return milestoneMissing(failWith, args.owner, args.name, args.number)
    return out(shownMilestone(m))
  },
})

export const createMilestone = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
    due_on: v.optional(v.union(v.null(), v.string())),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, given) => {
    const body = await bodyOf(ctx, 'milestones.create', {
      title: given.title,
      description: given.description,
      due_on: given.due_on,
    })
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, given.owner, given.name, p, 'write')
    const last = await ctx.db
      .query('milestones')
      .withIndex('by_repoId_and_number', (q) => q.eq('repoId', repo._id))
      .order('desc')
      .first()
    const at = Date.now()
    const row = {
      repoId: repo._id,
      publicId: newId('milestone', at),
      number: (last?.number ?? 0) + 1,
      title: body.title,
      description: body.description ?? '',
      due: dueOn(failWith, body.due_on) ?? null,
      state: 'open' as const,
      openIssues: 0,
      closedIssues: 0,
      created: at,
      updated: at,
      closed: null,
      version: 1,
    }
    const id = await ctx.db.insert('milestones', row)
    await bumpIssues(ctx, repo)
    return finish(
      given.dry,
      shownMilestone((await ctx.db.get('milestones', id))!),
    )
  },
})

export const updateMilestone = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    number: v.number(),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    due_on: v.optional(v.union(v.null(), v.string())),
    state: v.optional(v.union(v.literal('open'), v.literal('closed'))),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, given) => {
    const body = await bodyOf(ctx, 'milestones.update', {
      title: given.title,
      description: given.description,
      due_on: given.due_on,
      state: given.state,
    })
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, given.owner, given.name, p, 'write')
    const m = await milestoneRow(ctx, repo, given.number)
    if (!m)
      return milestoneMissing(failWith, given.owner, given.name, given.number)
    const due = dueOn(failWith, body.due_on)
    const at = Date.now()
    const next = {
      title: body.title ?? m.title,
      description: body.description ?? m.description,
      due: due === undefined ? m.due : due,
      state: body.state ?? m.state,
      closed:
        body.state === undefined || body.state === m.state
          ? m.closed
          : body.state === 'closed'
            ? at
            : null,
      updated: at,
      version: m.version + 1,
    }
    await ctx.db.patch('milestones', m._id, next)
    await bumpIssues(ctx, repo)
    return finish(
      given.dry,
      shownMilestone((await ctx.db.get('milestones', m._id))!),
    )
  },
})

export const deleteMilestone = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    number: v.number(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, args.owner, args.name, p, 'write')
    const m = await milestoneRow(ctx, repo, args.number)
    if (!m)
      return milestoneMissing(failWith, args.owner, args.name, args.number)
    const used = m.openIssues + m.closedIssues
    if (used) milestoneInUse(failWith, args.number, used)
    await ctx.db.delete('milestones', m._id)
    await bumpIssues(ctx, repo)
    return finish(args.dry, null)
  },
})
