import { landingState, recordLanding, settleLanding } from '../lib/baseLandings'
import { askOwners } from '../lib/codeowners'
import { assertUnlocked } from '@cobaltforge/api/reactions'
import { startsRuns } from '@cobaltforge/api/triggers'
import { audit } from '../lib/audit'
import { changeTitle } from '@cobaltforge/api/lifecycles'
import { assertMayTouch, hiddenChangeNumbers } from '../lib/accessRules'
import { pathRefusal, touchedFiles } from '@cobaltforge/api/paths'
import { attachUpload, evidenceFits, evidenceUpload } from '../lib/uploads'
import { tally } from '../lib/stats'
import { changeTarget, remotePullTarget } from '@cobaltforge/api/lifecycles'
import { v } from 'convex/values'
import { assertMayContribute } from '../lib/contribute'
import { contributionRefusal } from '@cobaltforge/api/via'
import { rulesReadChangedFiles } from '@cobaltforge/api/policy-builtins'
import { sha1 } from '@noble/hashes/legacy.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'
import { newId } from '@cobaltforge/api/ids'
import { internal } from '../_generated/api'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { bodyOf } from '../lib/input'
import { actorOf, signedIn, system } from '../lib/actor'
import { repoByKey } from '../lib/access'
import { assertPushAllowed } from '../lib/plan'
import {
  accessStamp,
  assertMatch,
  canWrite,
  mayReadId,
  resolve,
} from '../lib/access'
import { fail, finish, out } from '../lib/errors'
import {
  actorFor,
  counters,
  emit,
  externalActorFor,
  reserveNumber,
  viaOf,
} from '../lib/events'
import { CHANGE_STATES, changesIn, mergeOrdered } from '../lib/openChanges'
import type { ChangeState } from '../lib/openChanges'
import { keysetPage } from '../lib/paginate'
import { changeBlame } from '@cobaltforge/api/provenance'
import { lineCounts } from '@cobaltforge/api/lines'
import { landingVerification, landingWaits } from '@cobaltforge/api/policy-file'
import {
  hasAfterSteps,
  landingPlan,
  presentSteps,
} from '@cobaltforge/api/landing'
import type { LandingStepRec } from '@cobaltforge/api/landing'
import { readLandedPolicy } from '../lib/policyFile'
import { readLandedTriggers } from '../lib/triggerFile'
import { dispatchTriggers, startWaitingRuns } from './triggers'
import { issueRefs } from '@cobaltforge/api/references'
import { fileKey, presentSeen } from '@cobaltforge/api/seen'
import { checkGuide, presentGuide } from '@cobaltforge/api/guides'
import {
  addressThreads,
  anchorAt,
  placeThreads,
} from '@cobaltforge/api/anchors'
import type { Anchor } from '@cobaltforge/api/anchors'
import { iso, repoUrl, urls } from '../lib/present'
import {
  branchOwner,
  fileStatsValidator,
  filesOfStats,
  findChange,
  hydrate,
  insertChange,
  loadChange,
  loadPolicy,
  saveChange,
  stackMembers,
  viewFor,
} from '../lib/changes'
import type { Actor, Via } from '../lib/actor'
import { serverReceipt } from '@cobaltforge/api/via'
import type { ActorRef } from '../lib/events'
import type { ChangeView, Loaded } from '../lib/changes'
import type {
  Assume,
  ChangeRec,
  CheckRec,
  EvidenceRec,
  FileStat,
  FindingRec,
  ReviewCommentRec,
  ReviewRec,
  ViaRec,
} from '../lib/changeTypes'
import { noteChange } from '../lib/achievements'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

const position = v.union(
  v.null(),
  v.object({ key: v.union(v.string(), v.number()), id: v.string() }),
)
const hex = (s: string) => bytesToHex(sha1(utf8ToBytes(s)))

const isOpen = (s: ChangeRec['state']) => s === 'open' || s === 'draft'

function touch(c: ChangeRec) {
  c.updated = Math.max(Date.now(), c.updated + 1)
  c.version++
}

async function syncIssueRefs(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  changeId: Doc<'changes'>['_id'],
  c: ChangeRec,
) {
  const want = issueRefs(`${c.title}\n${c.description}`)
  const have = await ctx.db
    .query('issueRefs')
    .withIndex('by_changeId', (q) => q.eq('changeId', changeId))
    .take(100)
  for (const h of have)
    if (!want.some((w) => w.issue === h.issue && w.closes === h.closes))
      await ctx.db.delete('issueRefs', h._id)
  for (const w of want.slice(0, 100))
    if (!have.some((h) => h.issue === w.issue && h.closes === w.closes))
      await ctx.db.insert('issueRefs', {
        repoId: repo._id,
        issue: w.issue,
        changeId,
        closes: w.closes,
      })
}

async function commit(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  l: Loaded,
  wasState: ChangeRec['state'] | null,
  event: {
    type: string
    by: ActorRef
    changes: Array<string>
    data?: unknown
    extra?: Record<string, unknown>
    via?: Via
  } | null,
) {
  if (wasState === null) {
    await tally(ctx, 'change.opened')
    l.doc = (await ctx.db.get('changes', await insertChange(ctx, repo, l.rec)))!
  } else await saveChange(ctx, l)
  await noteChange(ctx, repo, l.rec)
  await syncIssueRefs(ctx, repo, l.doc._id, l.rec)
  const c = await counters(ctx, repo)
  const open =
    (isOpen(l.rec.state) ? 1 : 0) - (wasState && isOpen(wasState) ? 1 : 0)
  await ctx.db.patch('repoCounters', c._id, {
    changeRev: c.changeRev + 1,
    openChanges: Math.max(0, c.openChanges + open),
  })
  if (!event) return
  const fresh = (await ctx.db.get('repos', repo._id))!
  const view = await viewFor(ctx, fresh, null, Date.now(), [l.rec])
  await emit(
    ctx,
    fresh,
    event.type,
    event.by,
    { object: 'change', id: l.rec.id, number: l.rec.number },
    event.changes,
    event.data ?? { ...view.presentChange(l.rec, 'event'), ...event.extra },
    [],
    true,
    event.via,
  )
  // Landing dispatches by itself, after it reads the trigger file it lands.
  if (event.type !== 'change.landed' && startsRuns(event.type, event.changes))
    await dispatchTriggers(ctx, fresh, l.rec, {
      type: event.type,
      actor: event.by.handle,
      model: (event.via ?? (await viaOf(ctx))).model,
      sequence: (await counters(ctx, fresh)).rev,
    })
}

async function autoLandReady(
  ctx: QueryCtx,
  owner: string,
  name: string,
  ref: string,
) {
  const repo = await repoByKey(ctx, `${owner}/${name}`)
  if (!repo) return null
  const doc = await findChange(ctx, repo, ref)
  if (!doc) return null
  // The change's own setting first, then the repository's.
  const by = doc.autoMerge?.by ?? repo.autoLand?.by
  if (!by) return null
  if (doc.autoMerge?.mode === 'queue') {
    const first = await queueFirst(ctx, repo._id, doc.base)
    if (first?._id !== doc._id) return null
  }
  const l = await hydrate(ctx, doc)
  const c = l.rec
  if (c.state !== 'open' || c.stackId) return null
  if (c.patchSets[c.patchSets.length - 1].kind === 'rebase') return null
  const as: Actor = {
    handle: by,
    actingAs: by,
    via: serverReceipt('auto-land'),
    session: false,
    scopes: new Set(['pulls:merge', 'repo:read']),
    repos: null,
    tokenId: null,
    system: false,
  }
  if (!(await canWrite(ctx, repo, as))) return null
  const view = await viewFor(ctx, repo, as, Date.now(), [c])
  if (hasAfterSteps(view.policy.landing)) return null
  if (
    rulesReadChangedFiles([...view.policy.orgRules, ...view.policy.customRules])
  )
    return null
  if (
    contributionRefusal(
      repo,
      c.author.handle,
      c.patchSets[c.patchSets.length - 1].via?.model ?? null,
      'change',
    )
  )
    return null
  if (view.policyState(view.evaluate(c)) !== 'met') return null
  const head = c.patchSets[c.patchSets.length - 1]
  if (landingWaits(view.policy.landing, c.checks, head).length) return null
  return {
    repo,
    l,
    by,
    base: c.base,
    branch: c.branch,
    sha: head.sha,
    trust: view.policy.landing.trust,
    explicit: !!doc.autoMerge,
  }
}

/** The first open change waiting in a base branch's queue. */
async function queueFirst(ctx: QueryCtx, repoId: Id<'repos'>, base: string) {
  for (const x of await ctx.db
    .query('changes')
    .withIndex('by_repoId_and_queueBase_and_queueAt', (q) =>
      q.eq('repoId', repoId).eq('queueBase', base),
    )
    .take(20))
    if (x.state === 'open' || x.state === 'draft') return x
  return null
}

export const setAutoMerge = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    mode: v.union(v.null(), v.literal('auto'), v.literal('queue')),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    if (a.mode !== null) {
      if (c.state !== 'open')
        fail(
          'invalid_state',
          c.state === 'draft'
            ? `#${c.number} is a draft: mark it ready first.`
            : `#${c.number} is ${c.state}.`,
        )
      if (c.stackId)
        fail(
          'invalid_state',
          `#${c.number} is in a stack: a stack lands together, with stacks.land.`,
        )
    }
    c.autoMerge =
      a.mode === null
        ? null
        : {
            by: p.handle,
            // Changing between auto and queue keeps the place it had.
            at: c.autoMerge?.mode === a.mode ? c.autoMerge.at : Date.now(),
            mode: a.mode,
          }
    if (a.mode === 'queue') c.queueLeft = null
    touch(c)
    await commit(ctx, repo, l, c.state, {
      type: 'change.updated',
      by: await actorFor(ctx, p.handle),
      changes: ['auto_merge'],
    })
    return finish(a.dry, await shown(ctx, repo, c, p, Date.now()))
  },
})

export const listQueue = query({
  args: { owner: v.string(), name: v.string(), base: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'read')
    const docs = (
      await ctx.db
        .query('changes')
        .withIndex('by_repoId_and_queueBase_and_queueAt', (q) =>
          q.eq('repoId', repo._id).eq('queueBase', a.base),
        )
        .take(100)
    ).filter((x) => x.state === 'open' || x.state === 'draft')
    const hidden = await hiddenChangeNumbers(ctx, repo, p)
    const out_ = []
    for (const doc of docs) {
      if (hidden.has(doc.number)) continue
      const l = await hydrate(ctx, doc)
      const view = await viewFor(ctx, repo, p, Date.now(), [l.rec])
      out_.push({
        number: doc.number,
        title: doc.title,
        branch: doc.headBranch ?? doc.branch,
        author: doc.author.handle,
        by: doc.autoMerge!.by,
        since: doc.autoMerge!.at,
        policy: view.policyState(view.evaluate(l.rec)),
      })
    }
    return out(out_)
  },
})

export const queueHead = query({
  args: { owner: v.string(), name: v.string(), ref: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await repoByKey(ctx, `${a.owner}/${a.name}`)
    if (!repo) return out(null)
    const doc = await findChange(ctx, repo, a.ref)
    if (!doc) return out(null)
    const head = await queueFirst(ctx, repo._id, doc.base)
    if (!head) return out(null)
    const l = await hydrate(ctx, head)
    const by = head.autoMerge!.by
    const as: Actor = {
      handle: by,
      actingAs: by,
      via: serverReceipt('auto-land'),
      session: false,
      scopes: new Set(['pulls:merge', 'repo:read']),
      repos: null,
      tokenId: null,
      system: false,
    }
    const view = await viewFor(ctx, repo, as, Date.now(), [l.rec])
    const ps = l.rec.patchSets[l.rec.patchSets.length - 1]
    const failed = [
      ...view.evaluate(l.rec),
      ...landingWaits(view.policy.landing, l.rec.checks, ps),
    ].filter((r) => r.state === 'fail')
    return out({
      number: head.number,
      base: head.base,
      failed:
        head.state === 'draft'
          ? 'It went back to draft.'
          : !(await canWrite(ctx, repo, as))
            ? `${by}, who queued it, can no longer write here.`
            : failed.length
              ? failed.map((r) => r.detail).join(' ')
              : null,
    })
  },
})

export const leaveQueue = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    number: v.number(),
    reason: v.string(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await repoByKey(ctx, `${a.owner}/${a.name}`)
    if (!repo) return out(null)
    const doc = await findChange(ctx, repo, String(a.number))
    if (!doc || doc.autoMerge?.mode !== 'queue') return out(null)
    const l = await hydrate(ctx, doc)
    l.rec.autoMerge = null
    l.rec.queueLeft = { reason: a.reason.slice(0, 1000), at: Date.now() }
    touch(l.rec)
    await saveChange(ctx, l)
    return out(null)
  },
})

export const autoLandCandidate = query({
  args: { owner: v.string(), name: v.string(), ref: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const r = await autoLandReady(ctx, a.owner, a.name, a.ref)
    return out(
      r
        ? {
            full: `${r.repo.owner}/${r.repo.name}`,
            by: r.by,
            base: r.base,
            branch: r.branch,
            sha: r.sha,
            ...(r.trust ? { trust: r.trust } : {}),
          }
        : null,
    )
  },
})

export const autoLand = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    sha: v.string(),
    baseSeq: v.optional(v.number()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const r = await autoLandReady(ctx, a.owner, a.name, a.ref)
    if (!r || r.sha !== a.sha) return out(false)
    if (
      a.baseSeq !== undefined &&
      (await landingState(ctx, r.repo._id, r.base, Date.now())).seq !==
        a.baseSeq
    )
      return out(false)
    await doLand(
      ctx,
      r.repo,
      r.l,
      await actorFor(ctx, r.by),
      serverReceipt('auto-land'),
    )
    return out(true)
  },
})

async function shown(
  ctx: QueryCtx,
  repo: Doc<'repos'>,
  c: ChangeRec,
  p: Actor | null,
  at: number,
  expand: ReadonlyArray<string> = [],
) {
  const view = await viewFor(ctx, repo, p, at, [c], {
    expandRepo: expand.includes('repo'),
  })
  return view.presentChange(c, p, expand)
}

export const list = query({
  args: {
    owner: v.string(),
    name: v.string(),
    state: v.optional(v.string()),
    author: v.optional(v.string()),
    label: v.optional(v.string()),
    branch: v.optional(v.string()),
    sort: v.union(v.literal('updated_at'), v.literal('number')),
    desc: v.boolean(),
    after: position,
    limit: v.number(),
    expand: v.array(v.string()),
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, q) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, q.owner, q.name, p)
    const hidden = await hiddenChangeNumbers(ctx, repo, p)
    const asked = q.state && q.state !== 'all' ? q.state.split(',') : null
    const everything = q.state === 'all'
    const states = CHANGE_STATES.filter((x) =>
      asked ? asked.includes(x) : isOpen(x),
    )
    const order = q.desc ? 'desc' : 'asc'
    const byNumber = q.sort === 'number'
    const sign = q.desc ? -1 : 1
    const merged = (
      of: (state: ChangeState) => AsyncIterable<Doc<'changes'>>,
    ) =>
      mergeOrdered(
        states.map(of),
        (x, y) =>
          sign *
          (byNumber
            ? x.number - y.number
            : x.updated - y.updated || (x.publicId < y.publicId ? -1 : 1)),
      )
    const page = await keysetPage<Doc<'changes'>>(
      byNumber
        ? {
            sameKey: () => (async function* () {})(),
            beyond: (key) =>
              everything
                ? ctx.db
                    .query('changes')
                    .withIndex('by_repoId_and_number', (x) => {
                      const at = x.eq('repoId', repo._id)
                      if (key === null) return at
                      return q.desc
                        ? at.lt('number', key as number)
                        : at.gt('number', key as number)
                    })
                    .order(order)
                : merged((state) =>
                    ctx.db
                      .query('changes')
                      .withIndex('by_repoId_and_state_and_number', (x) => {
                        const at = x.eq('repoId', repo._id).eq('state', state)
                        if (key === null) return at
                        return q.desc
                          ? at.lt('number', key as number)
                          : at.gt('number', key as number)
                      })
                      .order(order),
                  ),
          }
        : {
            sameKey: (key, id) =>
              everything
                ? ctx.db
                    .query('changes')
                    .withIndex('by_repoId_and_updated_and_publicId', (x) => {
                      const at = x
                        .eq('repoId', repo._id)
                        .eq('updated', key as number)
                      return q.desc
                        ? at.lt('publicId', id)
                        : at.gt('publicId', id)
                    })
                    .order(order)
                : merged((state) =>
                    ctx.db
                      .query('changes')
                      .withIndex(
                        'by_repoId_and_state_and_updated_and_publicId',
                        (x) => {
                          const at = x
                            .eq('repoId', repo._id)
                            .eq('state', state)
                            .eq('updated', key as number)
                          return q.desc
                            ? at.lt('publicId', id)
                            : at.gt('publicId', id)
                        },
                      )
                      .order(order),
                  ),
            beyond: (key) =>
              everything
                ? ctx.db
                    .query('changes')
                    .withIndex('by_repoId_and_updated_and_publicId', (x) => {
                      const at = x.eq('repoId', repo._id)
                      if (key === null) return at
                      return q.desc
                        ? at.lt('updated', key as number)
                        : at.gt('updated', key as number)
                    })
                    .order(order)
                : merged((state) =>
                    ctx.db
                      .query('changes')
                      .withIndex(
                        'by_repoId_and_state_and_updated_and_publicId',
                        (x) => {
                          const at = x.eq('repoId', repo._id).eq('state', state)
                          if (key === null) return at
                          return q.desc
                            ? at.lt('updated', key as number)
                            : at.gt('updated', key as number)
                        },
                      )
                      .order(order),
                  ),
          },
      (c) => (byNumber ? c.number : c.updated),
      {
        after: q.after,
        limit: q.limit,
        match: (c) =>
          (!q.author || c.author.handle === q.author) &&
          (!q.branch || c.branch === q.branch) &&
          !hidden.has(c.number) &&
          (!q.label || c.labels.includes(q.label)),
      },
    )
    const loaded = await Promise.all(page.items.map((d) => hydrate(ctx, d)))
    const view = await viewFor(
      ctx,
      repo,
      p,
      q.at,
      loaded.map((l) => l.rec),
      {
        expandRepo: q.expand.includes('repo'),
      },
    )
    return out({
      items: loaded.map((l) => view.presentChange(l.rec, p, q.expand)),
      next: page.next,
    })
  },
})

export const get = query({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    expand: v.array(v.string()),
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const l = await loadChange(ctx, repo, a.ref, p)
    return out(await shown(ctx, repo, l.rec, p, a.at, a.expand))
  },
})

export const version = query({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    expand: v.array(v.string()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const c = await findChange(ctx, repo, a.ref)
    if (!c)
      fail('not_found', `No change ${a.ref} in ${repo.owner}/${repo.name}.`)
    let stackRev = 0
    if (c.stackId)
      for (const m of await stackMembers(ctx, repo, c.stackId))
        stackRev += m.version
    const owner = await branchOwner(ctx, repo, c.branch)
    const rev = a.expand.includes('repo')
      ? `.${(await counters(ctx, repo)).rev}`
      : ''
    return out(
      `${c.publicId}.${c.version}.${stackRev}.${owner?.publicId ?? ''}.${repo.version}.${await accessStamp(ctx, repo)}${rev}`,
    )
  },
})

export const provenance = query({
  args: {
    owner: v.string(),
    name: v.string(),
    path: v.string(),
    line: v.number(),
    change: v.optional(v.number()),
    sha: v.optional(v.string()),
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    let c: ChangeRec | undefined
    let ps: ChangeRec['patchSets'][number] | undefined
    if (a.change !== undefined) {
      c = (await loadChange(ctx, repo, String(a.change), p)).rec
      const at = changeBlame(c, a.path, a.line, (code, detail, more) =>
        fail(code, detail, more),
      )
      if (at === 'base')
        return out({
          change: null,
          patch_set: null,
          via: null,
          on_base: c.base,
        })
      ps = c.patchSets[at - 1]
    } else if (a.sha) {
      const sha = a.sha
      for (const doc of await ctx.db
        .query('changes')
        .withIndex('by_repoId_and_headSha', (q) =>
          q.eq('repoId', repo._id).eq('headSha', sha),
        )
        .take(10)) {
        const { rec } = await hydrate(ctx, doc)
        const hit = rec.patchSets.find((y) => y.sha === sha)
        if (hit && (!c || rec.state === 'landed')) {
          c = rec
          ps = hit
        }
      }
    }
    return out({
      change: c
        ? {
            number: c.number,
            title: c.title,
            state: c.state,
            url: `${urls().api}/repos/${repo.owner}/${repo.name}/changes/${c.number}`,
            html_url: `${urls().html}/${repo.owner}/${repo.name}/changes/${c.number}`,
          }
        : null,
      patch_set: ps?.n ?? null,
      via: ps?.via ?? null,
      on_base: null,
    })
  },
})

function patchFiles(prev: ChangeRec['patchSets'][number]) {
  return Object.fromEntries(
    Object.entries(prev.files).map(([path, f]) => [
      path,
      { ...f, hash: `${f.hash.slice(0, 4)}${prev.n + 1}` },
    ]),
  )
}

function pushPatchSet(
  c: ChangeRec,
  by: ActorRef,
  ps: {
    sha: string
    kind: 'update' | 'rebase'
    note: string
    tree?: string
    files?: Record<string, FileStat>
    contents?: Record<string, string | null>
    via?: ViaRec
    addresses?: Array<{ comment: string; note?: string }>
  },
) {
  const prev = c.patchSets[c.patchSets.length - 1]
  const tree =
    ps.tree ?? (ps.kind === 'rebase' ? prev.tree : ps.sha.slice(0, 7))
  c.patchSets.push({
    n: prev.n + 1,
    sha: ps.sha,
    tree,
    note: ps.note,
    author: by,
    created: Date.now(),
    files: ps.files
      ? ps.files
      : ps.kind === 'rebase'
        ? prev.files
        : patchFiles(prev),
    kind: ps.kind,
    ...(ps.via ? { via: ps.via } : {}),
    ...(ps.contents
      ? { contents: ps.contents }
      : ps.kind === 'rebase' && prev.contents
        ? { contents: prev.contents }
        : {}),
  })
  if (ps.kind === 'update') for (const r of c.reviews) r.carries = false
  if (
    placeThreads(
      c.comments ?? [],
      c.patchSets,
      c.patchSets[c.patchSets.length - 1],
    )
  )
    c.commentRev = (c.commentRev ?? 0) + 1
  let addressed: ReturnType<typeof addressThreads> = []
  if (ps.addresses?.length) {
    addressed = addressThreads(
      c.comments ?? [],
      ps.addresses,
      prev.n + 1,
      by,
      Date.now(),
      (code, detail) => fail(code, detail),
      '/body/addresses',
      true,
    )
    c.commentRev = (c.commentRev ?? 0) + 1
  }
  touch(c)
  return addressed
}

const patchSetEvent = (
  by: ActorRef,
  addressed: ReturnType<typeof addressThreads> = [],
) => ({
  type: 'change.updated',
  by,
  changes: [
    'head.patch_set',
    'policy.state',
    'checks.state',
    ...(addressed.length ? ['comments.addressed'] : []),
  ],
  extra: addressed.length ? { addressed } : undefined,
})

function withinPaths(
  ps: { files: Record<string, unknown>; contents?: Record<string, unknown> },
  globs: ReadonlyArray<string> | null | undefined,
) {
  const r = pathRefusal(touchedFiles(ps), globs)
  if (r) fail(r.code, r.detail, { hint: r.hint })
}

export const create = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    branch: v.string(),
    base: v.optional(v.string()),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    draft: v.optional(v.boolean()),
    sha: v.optional(v.string()),
    message: v.optional(v.string()),
    addresses: v.optional(
      v.array(v.object({ comment: v.string(), note: v.optional(v.string()) })),
    ),
    /** What the branch changes against its base, read from git by the API. */
    stats: v.optional(fileStatsValidator),
    /** A change from a fork, whose branch the API copied to `branch` here. */
    fromFork: v.optional(v.object({ repo: v.string(), branch: v.string() })),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    // From a fork, reading this repository is enough: that is how people
    // outside it propose changes.
    const repo = await resolve(
      ctx,
      a.owner,
      a.name,
      p,
      a.fromFork ? 'read' : 'write',
    )
    const [forkOwner = '', forkName = ''] = (a.fromFork?.repo ?? '').split('/')
    const fork = a.fromFork
      ? await resolve(ctx, forkOwner, forkName, p, 'write')
      : null
    assertMayContribute(repo, p, 'change')
    const real = a.stats && a.sha ? filesOfStats(a.stats, a.sha) : undefined
    await assertMayTouch(ctx, repo, p, a.branch, [])
    const by = await actorFor(ctx, p.handle)
    const via = await viaOf(ctx)
    const at = Date.now()
    const sha =
      a.sha ?? hex(`${repo.publicId}/${a.branch}/${at}/${Math.random()}`)
    const existing = await branchOwner(ctx, repo, a.branch)
    if (existing) {
      const l = await hydrate(ctx, existing)
      if (l.rec.patchSets[l.rec.patchSets.length - 1].sha === sha)
        return out({
          change: await shown(ctx, repo, l.rec, p, at),
          outcome: 'unchanged',
        })
      const was = l.rec.state
      const addressed = pushPatchSet(l.rec, by, {
        sha,
        kind: 'update',
        note: 'Updated from branch',
        ...(real ? { files: real } : {}),
        via,
        addresses: a.addresses,
      })
      withinPaths(l.rec.patchSets[l.rec.patchSets.length - 1], p.paths)
      await askOwners(ctx, repo, l.rec)
      await commit(ctx, repo, l, was, patchSetEvent(by, addressed))
      return finish(a.dry, {
        change: await shown(ctx, repo, l.rec, p, at),
        outcome: 'patch_set_added',
      })
    }
    if (a.addresses?.length)
      fail('invalid_request', 'A new change has no comments to answer.', {
        errors: [
          {
            pointer: '/body/addresses',
            code: 'unknown',
            message: 'Address threads once the change has them.',
          },
        ],
      })
    const c = await counters(ctx, repo)
    await ctx.db.patch('repoCounters', c._id, { nextNumber: c.nextNumber + 1 })
    const rec: ChangeRec = {
      id: newId('change', at),
      number: c.nextNumber,
      title: changeTitle(a.title, a.message, a.fromFork?.branch ?? a.branch),
      description: a.description ?? '',
      state: a.draft ? 'draft' : 'open',
      author: by,
      base: a.base ?? repo.defaultBranch,
      branch: a.branch,
      ...(fork && a.fromFork
        ? {
            headRepo: fork._id,
            headRepoName: `${fork.owner}/${fork.name}`,
            headBranch: a.fromFork.branch,
            ...((await canWrite(ctx, repo, p)) ||
            (await hasLanded(ctx, repo, p.handle))
              ? {}
              : { firstTime: true }),
          }
        : {}),
      patchSets: [
        {
          n: 1,
          sha,
          tree: sha.slice(0, 7),
          note: 'Initial version',
          author: by,
          created: at,
          // Without git (the sample), a stand-in file.
          // What git says the branch changes; nothing when git cannot say.
          files: real ?? {},
          kind: 'initial',
          via,
        },
      ],
      reviews: [],
      findings: [],
      checks: [],
      stackId: null,
      labels: [],
      mirrors: [],
      evidence: [],
      comments: [],
      commentRev: 0,
      created: at,
      updated: at,
      landed: null,
      version: 1,
    }
    withinPaths(rec.patchSets[0], p.paths)
    await assertMayTouch(
      ctx,
      repo,
      p,
      rec.branch,
      touchedFiles(rec.patchSets[0]),
    )
    const l = { rec, parts: new Map() } as unknown as Loaded
    await askOwners(ctx, repo, rec)
    await commit(ctx, repo, l, null, {
      type: 'change.opened',
      by,
      changes: ['state'],
    })
    return finish(a.dry, {
      change: await shown(ctx, repo, rec, p, at),
      outcome: 'created',
    })
  },
})

export const update = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    body: v.object({
      title: v.optional(v.string()),
      description: v.optional(v.string()),
      labels: v.optional(v.array(v.string())),
    }),
    fields: v.array(v.string()),
    ifMatch: v.optional(v.union(v.null(), v.string())),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, { owner, name, ref, body, fields, ifMatch, dry }) => {
    const p = await signedIn(ctx)
    const at = Date.now()
    const repo = await resolve(ctx, owner, name, p, 'write')
    const l = await loadChange(ctx, repo, ref, p)
    const c = l.rec
    const current = await shown(ctx, repo, c, p, at)
    assertMatch(ifMatch, `${c.id}.${c.version}`, () => current)
    const same =
      (body.title === undefined || body.title === c.title) &&
      (body.description === undefined || body.description === c.description) &&
      (body.labels === undefined ||
        JSON.stringify(body.labels) === JSON.stringify(c.labels))
    if (same) return out(current)
    if (body.title !== undefined) c.title = body.title
    if (body.description !== undefined) c.description = body.description
    if (body.labels !== undefined) c.labels = body.labels
    touch(c)
    await commit(ctx, repo, l, c.state, {
      type: 'change.updated',
      by: await actorFor(ctx, p.handle),
      changes: fields,
    })
    return finish(dry, await shown(ctx, repo, c, p, at))
  },
})

export const listPatchSets = query({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const { rec } = await loadChange(ctx, repo, a.ref, p)
    const view = await viewFor(ctx, repo, p, a.at, [])
    return out(rec.patchSets.map((ps) => view.presentPatchSet(rec, ps)))
  },
})

function patchSetOf(c: ChangeRec, n: number) {
  const ps = c.patchSets[n - 1] as ChangeRec['patchSets'][number] | undefined
  if (!ps) fail('not_found', `Change #${c.number} has no patch set ${n}.`)
  return ps
}

export const getPatchSet = query({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    n: v.number(),
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const { rec } = await loadChange(ctx, repo, a.ref, p)
    const view = await viewFor(ctx, repo, p, a.at, [])
    return out(view.presentPatchSet(rec, patchSetOf(rec, a.n)))
  },
})

export const addPatchSet = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    sha: v.optional(v.string()),
    kind: v.union(v.literal('update'), v.literal('rebase')),
    note: v.optional(v.string()),
    files: v.optional(v.array(v.array(v.union(v.string(), v.null())))),
    addresses: v.optional(
      v.array(v.object({ comment: v.string(), note: v.optional(v.string()) })),
    ),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    assertMayContribute(repo, p, 'change')
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    if (c.state === 'landed' || c.state === 'abandoned')
      fail('invalid_state', `Change #${c.number} is ${c.state}.`)
    const authorRefused = contributionRefusal(
      repo,
      c.author.handle,
      null,
      'change',
    )
    if (authorRefused) fail(authorRefused.code, authorRefused.detail)
    const by = await actorFor(ctx, p.handle)
    const view = await viewFor(ctx, repo, p, Date.now(), [])
    const addresses = a.addresses ?? []
    let addressed: ReturnType<typeof addressThreads> = []
    if (a.files) {
      const prev = c.patchSets[c.patchSets.length - 1]
      if (!prev.contents)
        fail(
          'invalid_state',
          `Change #${c.number} came without its files, so it cannot be edited here. Push a commit instead.`,
        )
      const edits = Object.fromEntries(
        a.files.map(([path, text]) => [path as string, text]),
      )
      for (const [k, path] of Object.keys(edits).entries())
        if (!(path in prev.contents))
          fail('invalid_request', `${path} is not in this change.`, {
            errors: [
              {
                pointer: `/body/files/${k}`,
                code: 'not_in_change',
                message: `Only files the change touches can be edited here; ${path} is not one.`,
              },
            ],
          })
      const contents = { ...prev.contents, ...edits }
      const sha = hex(
        JSON.stringify(
          Object.entries(contents).sort(([x], [y]) => (x < y ? -1 : 1)),
        ),
      )
      const onBase = c.baseFiles ?? {}
      const files: Record<string, FileStat> = {}
      for (const [path, text] of Object.entries(contents)) {
        const { add, del } = lineCounts(onBase[path] ?? null, text)
        files[path] = { hash: hex(text ?? '').slice(0, 8), add, del }
      }
      addressed = pushPatchSet(c, by, {
        addresses,
        sha,
        kind: 'update',
        note: a.note ?? 'Edited in the browser',
        files,
        contents,
        via: await viaOf(ctx),
      })
    } else {
      if (!a.sha)
        fail('invalid_request', 'Send `sha`, or `files`.', {
          errors: [
            {
              pointer: '/body/sha',
              code: 'required',
              message:
                'A patch set is a commit (`sha`) or edited files (`files`).',
            },
          ],
        })
      addressed = pushPatchSet(c, by, {
        addresses,
        sha: a.sha,
        kind: a.kind,
        note: a.note ?? (a.kind === 'rebase' ? 'Rebased' : 'Updated'),
        via: await viaOf(ctx),
      })
    }
    withinPaths(c.patchSets[c.patchSets.length - 1], p.paths)
    await assertMayTouch(
      ctx,
      repo,
      p,
      c.branch,
      touchedFiles(c.patchSets[c.patchSets.length - 1]),
    )
    await commit(ctx, repo, l, c.state, patchSetEvent(by, addressed))
    return finish(
      a.dry,
      view.presentPatchSet(c, c.patchSets[c.patchSets.length - 1]),
    )
  },
})

export const getPatchSetFiles = query({
  args: { owner: v.string(), name: v.string(), ref: v.string(), n: v.number() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const repo = await resolve(ctx, a.owner, a.name, await actorOf(ctx))
    const { rec: c } = await loadChange(ctx, repo, a.ref, await actorOf(ctx))
    const ps = patchSetOf(c, a.n)
    const base = c.baseFiles ?? {}
    return out({
      object: 'patch_set_files',
      change: c.number,
      patch_set: ps.n,
      available: !!ps.contents,
      files: ps.contents
        ? Object.entries(ps.contents)
            .sort(([x], [y]) => (x < y ? -1 : 1))
            .map(([path, content]) => ({
              path,
              base: base[path] ?? null,
              content,
            }))
        : [],
    })
  },
})

export const comparePatchSets = query({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    from: v.number(),
    to: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const repo = await resolve(ctx, a.owner, a.name, await actorOf(ctx))
    const { rec: c } = await loadChange(ctx, repo, a.ref, await actorOf(ctx))
    const x = c.patchSets[a.from - 1] as
      | ChangeRec['patchSets'][number]
      | undefined
    const y = c.patchSets[a.to - 1] as
      | ChangeRec['patchSets'][number]
      | undefined
    if (!x || !y)
      fail(
        'not_found',
        `Change #${c.number} has ${c.patchSets.length} patch sets.`,
      )
    const files: Array<unknown> = []
    let unchanged = 0
    for (const path of new Set([
      ...Object.keys(x.files),
      ...Object.keys(y.files),
    ])) {
      const f = x.files[path] as FileStat | undefined
      const g = y.files[path] as FileStat | undefined
      if (f && g && f.hash === g.hash) unchanged++
      else
        files.push({
          path,
          status: !f ? 'added' : !g ? 'removed' : 'modified',
          additions:
            Math.max(0, (g?.add ?? 0) - (f?.add ?? 0)) || (g && !f ? g.add : 0),
          deletions:
            Math.max(0, (g?.del ?? 0) - (f?.del ?? 0)) || (f && !g ? f.del : 0),
        })
    }
    return out({
      object: 'patch_set_comparison',
      change: c.number,
      from: a.from,
      to: a.to,
      files,
      unchanged_files: unchanged,
    })
  },
})

export const review = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    state: v.union(
      v.literal('approved'),
      v.literal('commented'),
      v.literal('changes'),
    ),
    body: v.optional(v.string()),
    patch_set: v.optional(v.number()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    const by = await actorFor(ctx, p.handle)
    if (!isOpen(c.state))
      fail('invalid_state', `Change #${c.number} is ${c.state}.`)
    if (a.state === 'approved' && c.author.handle === by.handle)
      fail('forbidden', 'You cannot approve your own change.', {
        hint: 'Ask someone else to review it.',
      })
    const headN = c.patchSets[c.patchSets.length - 1].n
    const patchSet = a.patch_set ?? headN
    if (patchSet < 1 || patchSet > c.patchSets.length)
      fail(
        'invalid_request',
        `Change #${c.number} has no patch set ${patchSet}.`,
        {
          errors: [
            {
              pointer: '/body/patch_set',
              code: 'out_of_range',
              message: `1 to ${c.patchSets.length}`,
            },
          ],
        },
      )
    const r: ReviewRec = {
      id: newId('review', Date.now()),
      actor: by,
      state: a.state,
      patchSet,
      carries: patchSet === headN,
      body: a.body ?? '',
      created: Date.now(),
      via: await viaOf(ctx),
    }
    c.reviews.push(r)
    touch(c)
    await commit(ctx, repo, l, c.state, {
      type: 'change.reviewed',
      by,
      changes: ['reviewers', 'policy.state'],
    })
    return finish(a.dry, {
      object: 'review',
      id: r.id,
      actor: { object: 'actor', id: by.id, handle: by.handle },
      state: r.state,
      patch_set: r.patchSet,
      carries_to_head: r.carries,
      body: r.body,
      via: r.via ?? null,
      created_at: iso(r.created),
    })
  },
})

export const listFindings = query({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    state: v.optional(v.string()),
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const { rec: c } = await loadChange(ctx, repo, a.ref, p)
    const view = await viewFor(ctx, repo, p, a.at, [])
    return out(
      c.findings
        .filter((f) => !a.state || a.state === 'all' || f.state === a.state)
        .map((f) => view.presentFinding(c, f)),
    )
  },
})

const suggestion = v.object({
  summary: v.string(),
  file: v.string(),
  replace: v.array(v.string()),
  after: v.union(v.null(), v.string()),
  lines: v.array(v.string()),
})

export const raiseFinding = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    severity: v.union(v.literal('high'), v.literal('medium'), v.literal('low')),
    file: v.string(),
    line: v.number(),
    title: v.string(),
    body: v.optional(v.string()),
    suggestion: v.optional(suggestion),
    prompt: v.optional(v.string()),
    category: v.optional(
      v.union(
        v.literal('security'),
        v.literal('correctness'),
        v.literal('reliability'),
        v.literal('performance'),
        v.literal('quality'),
        v.literal('tests'),
      ),
    ),
    rule: v.optional(v.string()),
    tool: v.optional(v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    // A reviewer runner (labelled reviewer, so its token has pulls:comment)
    // writes nothing but findings, on changes of its own account.
    const reviewer = Boolean(p.runnerId) && p.scopes.has('pulls:comment')
    const repo = await resolve(
      ctx,
      a.owner,
      a.name,
      p,
      reviewer ? 'read' : 'write',
    )
    if (reviewer && repo.owner.toLowerCase() !== p.actingAs.toLowerCase())
      fail('forbidden', 'A runner reviews only its own account.')
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    if (!isOpen(c.state))
      fail('invalid_state', `Change #${c.number} is ${c.state}.`)
    const head = c.patchSets[c.patchSets.length - 1]
    if (!(a.file in head.files || (head.contents && a.file in head.contents)))
      fail(
        'invalid_request',
        `${a.file} is not in patch set ${head.n} of #${c.number}.`,
        {
          errors: [
            {
              pointer: '/body/file',
              code: 'unknown',
              message: 'Name a file the change touches.',
            },
          ],
        },
      )
    // A reviewer runner signs as itself (`mac-mini[bot]`), not as the
    // account that registered it.
    const bot = reviewer
      ? await ctx.db
          .query('runners')
          .withIndex('by_publicId', (q) => q.eq('publicId', p.runnerId!))
          .unique()
      : null
    const by = await actorFor(ctx, bot ? `${bot.name}[bot]` : p.handle)
    const at = Date.now()
    const n =
      Math.max(
        0,
        ...c.findings.map((f) => Number(/^F-(\d+)$/.exec(f.label)?.[1] ?? 0)),
      ) + 1
    const f: FindingRec = {
      id: newId('finding', at),
      label: `F-${n}`,
      by: by.handle,
      severity: a.severity,
      state: 'open',
      reason: null,
      file: a.file,
      line: a.line,
      title: a.title,
      body: a.body ?? '',
      patchSet: head.n,
      created: at,
      ...(a.suggestion ? { suggestion: a.suggestion } : {}),
      ...(a.prompt ? { prompt: a.prompt } : {}),
      ...(a.category ? { category: a.category } : {}),
      ...(a.rule ? { rule: a.rule } : {}),
      ...(a.tool ? { tool: a.tool } : {}),
      via: await viaOf(ctx),
    }
    c.findings.push(f)
    touch(c)
    await commit(ctx, repo, l, c.state, {
      type: 'finding.raised',
      by,
      changes: ['findings', 'policy.state'],
    })
    const view = await viewFor(ctx, repo, p, at, [])
    return finish(a.dry, view.presentFinding(c, f))
  },
})

export const setFinding = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    finding: v.string(),
    to: v.union(v.literal('resolved'), v.literal('dismissed')),
    reason: v.union(v.null(), v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    if (a.to === 'dismissed')
      await bodyOf(ctx, 'findings.dismiss', { reason: a.reason })
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    const f = c.findings.find(
      (x) => x.id === a.finding || x.label === a.finding,
    )
    if (!f) fail('not_found', `No finding ${a.finding} on #${c.number}.`)
    if (a.to === 'dismissed' && !a.reason)
      fail('invalid_request', 'Dismissing needs a reason.', {
        errors: [
          {
            pointer: '/body/reason',
            code: 'required',
            message: 'Say why it is dismissed.',
          },
        ],
      })
    if (f.state !== a.to) {
      f.state = a.to
      f.reason = a.reason
      touch(c)
      await commit(ctx, repo, l, c.state, {
        type: 'finding.resolved',
        by: await actorFor(ctx, p.handle),
        changes: ['findings', 'policy.state'],
      })
    }
    const view = await viewFor(ctx, repo, p, Date.now(), [])
    return finish(a.dry, view.presentFinding(c, f))
  },
})

const testCase = v.object({
  suite: v.string(),
  name: v.string(),
  ms: v.number(),
  base: v.union(
    v.literal('pass'),
    v.literal('fail'),
    v.literal('skip'),
    v.literal('missing'),
  ),
  head: v.union(v.literal('pass'), v.literal('fail'), v.literal('skip')),
})

export const reportCheck = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    key: v.string(),
    state: v.union(v.literal('pending'), v.literal('pass'), v.literal('fail')),
    tree: v.string(),
    checkName: v.optional(v.string()),
    details_url: v.optional(v.string()),
    cases: v.optional(v.array(testCase)),
    quality: v.optional(
      v.object({
        kind: v.union(
          v.literal('test'),
          v.literal('lint'),
          v.literal('typecheck'),
          v.literal('coverage'),
          v.literal('proof'),
          v.literal('build'),
          v.literal('scan'),
        ),
        coverage: v.optional(v.number()),
        proof: v.optional(
          v.object({
            tool: v.union(
              v.literal('tla'),
              v.literal('dafny'),
              v.literal('lean'),
              v.literal('kani'),
              v.literal('coq'),
              v.literal('isabelle'),
              v.literal('fstar'),
              v.literal('other'),
            ),
            properties: v.optional(v.number()),
            proved: v.optional(v.number()),
            evidence: v.optional(v.string()),
          }),
        ),
      }),
    ),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    const found = c.checks.find((k) => k.key === a.key && k.tree === a.tree)
    let outcome: 'created' | 'updated' | 'unchanged' = 'created'
    if (found) {
      const nextDetails = a.details_url ?? found.detailsUrl
      outcome =
        found.state === a.state &&
        nextDetails === found.detailsUrl &&
        (a.cases === undefined ||
          JSON.stringify(a.cases) === JSON.stringify(found.cases)) &&
        (a.quality === undefined ||
          JSON.stringify(a.quality) === JSON.stringify(found.quality))
          ? 'unchanged'
          : 'updated'
    }
    const at = Date.now()
    let rec: CheckRec | undefined = found
    if (outcome !== 'unchanged') {
      if (found) {
        found.state = a.state
        found.detailsUrl = a.details_url ?? found.detailsUrl
        if (a.cases) found.cases = a.cases
        if (a.quality) found.quality = a.quality
        found.updated = at
      } else {
        rec = {
          id: newId('check', at),
          key: a.key,
          name: a.checkName ?? a.key,
          state: a.state,
          tree: a.tree,
          detailsUrl: a.details_url ?? null,
          created: at,
          updated: at,
          ...(a.cases ? { cases: a.cases } : {}),
          ...(a.quality ? { quality: a.quality } : {}),
        }
        c.checks.push(rec)
      }
      touch(c)
      await commit(ctx, repo, l, c.state, {
        type: a.state === 'fail' ? 'ci.failed' : 'check.reported',
        by: await actorFor(ctx, p.handle),
        changes: ['checks', 'policy.state'],
      })
    }
    const view = await viewFor(ctx, repo, p, at, [])
    return finish(a.dry, { check: view.presentCheck(rec!), outcome })
  },
})

export const listChecks = query({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const { rec: c } = await loadChange(ctx, repo, a.ref, p)
    const view = await viewFor(ctx, repo, p, a.at, [])
    return out(c.checks.map((k) => view.presentCheck(k)))
  },
})

const assume = v.optional(
  v.object({
    approve: v.optional(v.array(v.string())),
    checks: v.optional(v.array(v.array(v.string()))),
    resolve: v.optional(v.array(v.string())),
  }),
)

function assumeOf(
  x:
    | {
        approve?: Array<string>
        checks?: Array<Array<string>>
        resolve?: Array<string>
      }
    | undefined,
): Assume | undefined {
  if (!x) return undefined
  return {
    ...(x.approve ? { approve: x.approve } : {}),
    ...(x.checks
      ? { checks: Object.fromEntries(x.checks) as Assume['checks'] }
      : {}),
    ...(x.resolve ? { resolve: x.resolve } : {}),
  }
}

export const policy = query({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    assume,
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const { rec: c } = await loadChange(ctx, repo, a.ref, p)
    const as = assumeOf(a.assume)
    const view = await viewFor(ctx, repo, p, a.at, [c], { assume: as })
    const reqs = view.evaluate(c, as ?? {})
    const assumed: Array<string> = []
    for (const h of as?.approve ?? []) assumed.push(`approve:${h}`)
    for (const [k, s] of Object.entries(as?.checks ?? {}))
      assumed.push(`check:${k}=${s}`)
    for (const r of as?.resolve ?? []) assumed.push(`resolve:${r}`)
    return out({
      object: 'policy_evaluation',
      change: c.number,
      tree: c.patchSets[c.patchSets.length - 1].tree,
      state: view.policyState(reqs),
      requirements: reqs,
      assumed,
    })
  },
})

export const transition = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    action: v.union(
      v.literal('ready'),
      v.literal('abandon'),
      v.literal('restore'),
    ),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    if (!p.scopes.has('pulls:write'))
      fail('insufficient_scope', 'This needs pulls:write.', {
        extra: {
          required_scopes: ['pulls:write'],
          token_scopes: [...p.scopes],
        },
      })
    const next = changeTarget(a.action, c)
    if (!next)
      fail(
        'invalid_state',
        `Change #${c.number} is ${c.state}; it cannot be ${a.action === 'ready' ? 'marked ready' : a.action === 'abandon' ? 'abandoned' : 'restored'}.`,
      )
    if (a.action === 'restore') {
      const owner = await branchOwner(ctx, repo, c.branch)
      if (owner && owner.publicId !== c.id)
        fail(
          'invalid_state',
          `#${owner.number} already owns branch ${c.branch}.`,
          {
            hint: 'Land or abandon that change before restoring this one.',
          },
        )
    }
    const was = c.state
    c.abandonedFrom =
      next === 'abandoned' && (was === 'draft' || was === 'open')
        ? was
        : undefined
    c.state = next
    touch(c)
    await commit(ctx, repo, l, was, {
      type: a.action === 'abandon' ? 'change.abandoned' : 'change.updated',
      by: await actorFor(ctx, p.handle),
      changes: ['state'],
    })
    return finish(a.dry, await shown(ctx, repo, c, p, Date.now()))
  },
})

export { presentOp, doLand, commit, pushPatchSet, patchSetEvent, shown, hex }

export function checkLandable(
  view: ChangeView,
  c: ChangeRec,
  p: Actor,
  expectedTree: string,
) {
  if (!p.scopes.has('pulls:merge'))
    fail('insufficient_scope', 'Landing needs pulls:merge.', {
      extra: { required_scopes: ['pulls:merge'], token_scopes: [...p.scopes] },
    })
  if (!changeTarget('land', c))
    fail(
      'invalid_state',
      c.state === 'draft'
        ? `#${c.number} is a draft. Mark it ready first.`
        : `#${c.number} is ${c.state}.`,
    )
  const head = c.patchSets[c.patchSets.length - 1]
  if (head.tree !== expectedTree)
    fail(
      'stale_head',
      `#${c.number} is now at ${head.tree}, not ${expectedTree}.`,
      {
        extra: {
          current: { patch_set: head.n, tree: head.tree, sha: head.sha },
        },
      },
    )
  const parent = view.parentOf(c)
  if (parent && parent.state !== 'landed')
    fail(
      'parent_not_landed',
      `#${parent.number} below #${c.number} has not landed.`,
      {
        extra: { parent: parent.number },
      },
    )
  const reqs = view.evaluate(c)
  const bad = reqs.filter((r) => r.state === 'fail' || r.state === 'pending')
  if (bad.length)
    fail(
      'policy_blocked',
      `#${c.number} cannot land: ${bad.map((r) => r.detail.replace(/\.$/, '')).join('; ')}.`,
      {
        extra: { requirements: reqs },
        retryable: !bad.some((r) => r.state === 'fail'),
        hint: bad.some((r) => r.state === 'fail')
          ? 'Stop and report the failed requirements. Do not work around the policy.'
          : 'Wait for the pending requirements, then try again.',
      },
    )
  const waits = landingWaits(view.policy.landing, c.checks, head)
  if (waits.length)
    fail(
      'policy_blocked',
      `#${c.number} cannot land yet: ${waits.map((w) => w.detail.replace(/\.$/, '')).join('; ')}.`,
      {
        extra: { requirements: waits },
        retryable: !waits.some((w) => w.state === 'fail'),
        hint: 'The policy file says landing waits for these checks.',
      },
    )
}

async function doLand(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  l: Loaded,
  by: ActorRef,
  via?: Via,
) {
  const c = l.rec
  const was = c.state
  if (!changeTarget('land', c))
    fail('invalid_state', `#${c.number} is ${c.state}; it cannot land.`)
  c.state = 'landed'
  c.landed = Date.now()
  // Landed: nothing left to land by itself.
  c.autoMerge = null
  c.landFailed = null
  touch(c)
  await recordLanding(ctx, repo._id, c.base, c.number)
  if (!(await hasLanded(ctx, repo, c.author.handle)))
    await ctx.db.insert('landers', {
      repoId: repo._id,
      handle: c.author.handle,
    })
  await commit(ctx, repo, l, was, {
    type: 'change.landed',
    by,
    changes: ['state', 'landed_at'],
    via,
  })
  const landedRev = (await counters(ctx, repo)).rev
  const landedVia = via ?? (await viaOf(ctx))
  await readLandedPolicy(ctx, repo, c, by)
  await readLandedTriggers(ctx, repo, c, by)
  await dispatchTriggers(ctx, repo, c, {
    type: 'change.landed',
    actor: by.handle,
    model: landedVia.model,
    sequence: landedRev,
  })
  if (c.stackId) {
    const members = await stackMembers(ctx, repo, c.stackId)
    const i = members.findIndex((m) => m.number === c.number)
    const above = members[i + 1] as Doc<'changes'> | undefined
    if (above && isOpen(above.state)) {
      const up = await hydrate(ctx, above)
      pushPatchSet(up.rec, by, {
        sha: hex(
          `${repo.publicId}/${above.branch}/rebase/${Date.now()}/${Math.random()}`,
        ),
        kind: 'rebase',
        note: `Rebased onto main after #${c.number} landed`,
      })
      await commit(ctx, repo, up, up.rec.state, patchSetEvent(by))
    }
  }
}

export const landability = query({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const { rec: c } = await loadChange(ctx, repo, a.ref, p)
    const view = await viewFor(ctx, repo, p, a.at, [c])
    const head = c.patchSets[c.patchSets.length - 1]
    const requirements = view.evaluate(c)
    const blockers = [
      ...(c.state === 'open'
        ? []
        : [
            {
              id: 'state',
              rule: 'The change is open',
              state: c.state === 'draft' ? 'pending' : 'fail',
              detail:
                c.state === 'draft'
                  ? `#${c.number} is a draft. Mark it ready first.`
                  : `#${c.number} is ${c.state}.`,
              needs: null,
              blocking: [],
            },
          ]),
      ...requirements.filter(
        (r) => r.state === 'fail' || r.state === 'pending',
      ),
      ...landingWaits(view.policy.landing, c.checks, head),
    ]
    const parent = view.parentOf(c)
    if (parent && parent.state !== 'landed')
      blockers.push({
        id: 'stack',
        rule: 'Lands after its parent',
        state: 'pending',
        detail: `#${parent.number} below #${c.number} has not landed.`,
        needs: null,
        blocking: [],
      })
    return out({
      object: 'landability',
      change: c.number,
      patch_set: head.n,
      tree: head.tree,
      landable: blockers.length === 0,
      blockers,
      requirements,
      landing: view.policy.landing,
      verification: landingVerification(view.policy.landing, c.checks, head),
    })
  },
})

async function assertBaseUnmoved(
  ctx: QueryCtx,
  repo: Doc<'repos'>,
  c: ChangeRec,
  seq: number | undefined,
) {
  if (seq === undefined) return
  const now = await landingState(ctx, repo._id, c.base, Date.now())
  if (now.seq !== seq)
    fail(
      'stale_base',
      `Something landed on ${c.base} after #${c.number} was checked against it.`,
      { hint: 'Land it again: it is checked against the new base first.' },
    )
}

export const landingOf = query({
  args: { owner: v.string(), name: v.string(), base: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await repoByKey(ctx, `${a.owner}/${a.name}`)
    if (!repo) return out({ seq: 0, inFlight: [] })
    return out(await landingState(ctx, repo._id, a.base, Date.now()))
  },
})

export const waitingToLand = query({
  args: { owner: v.string(), name: v.string(), base: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await repoByKey(ctx, `${a.owner}/${a.name}`)
    if (!repo) return out([])
    const rows = await ctx.db
      .query('changes')
      .withIndex('by_repoId_and_autoBase', (q) =>
        q.eq('repoId', repo._id).eq('autoBase', a.base),
      )
      .take(50)
    return out(rows.filter((r) => r.state === 'open').map((r) => r.number))
  },
})

export const land = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    expectedTree: v.string(),
    baseSeq: v.optional(v.number()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    await assertPushAllowed(ctx, repo)
    const l = await loadChange(ctx, repo, a.ref, p)
    const view = await viewFor(ctx, repo, p, Date.now(), [l.rec])
    checkLandable(view, l.rec, p, a.expectedTree)
    await assertBaseUnmoved(ctx, repo, l.rec, a.baseSeq)
    if (hasAfterSteps(view.policy.landing))
      return finish(a.dry, {
        operation: await startLanding(
          ctx,
          repo,
          p,
          'change.land',
          [l.rec.number],
          [[String(l.rec.number), a.expectedTree]],
          {
            object: 'change',
            id: l.rec.id,
            url: `${urls().api}/repos/${repo.owner}/${repo.name}/changes/${l.rec.number}`,
          },
        ),
      })
    await doLand(ctx, repo, l, await actorFor(ctx, p.handle))
    return finish(a.dry, await shown(ctx, repo, l.rec, p, Date.now()))
  },
})

function presentOp(o: Doc<'operations'>) {
  return {
    object: 'operation',
    id: o.publicId,
    kind: o.kind,
    state: o.state,
    progress: { done: o.done, total: o.total },
    result: o.result,
    error: o.error ? JSON.parse(o.error) : null,
    url: `${urls().api}/operations/${o.publicId}`,
    created_at: iso(o.created),
    finished_at: o.finished ? iso(o.finished) : null,
    steps: presentSteps(
      o.steps ? (JSON.parse(o.steps) as Array<LandingStepRec>) : [],
      iso,
    ),
  }
}

async function startLanding(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  p: Actor,
  kind: string,
  numbers: Array<number>,
  trees: Array<Array<string>>,
  pending: { object: string; id: string; url: string },
) {
  const at = Date.now()
  const steps = landingPlan(numbers, (await loadPolicy(ctx, repo)).landing)
  const id = await ctx.db.insert('operations', {
    publicId: newId('operation', at),
    kind,
    repoId: repo.publicId,
    state: 'queued',
    done: 0,
    total: steps.length,
    result: null,
    error: null,
    created: at,
    finished: null,
    steps: JSON.stringify(steps),
    pending,
  })
  await ctx.scheduler.runAfter(0, internal.forge.stackLanding.step, {
    operation: id,
    repo: repo._id,
    trees,
    i: 0,
    as: {
      handle: p.handle,
      actingAs: p.actingAs,
      via: p.via,
      scopes: [...p.scopes],
      repos: p.repos ? [...p.repos] : null,
    },
    by: await actorFor(ctx, p.handle),
  })
  return presentOp((await ctx.db.get('operations', id))!)
}

export const landStack = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    stackId: v.string(),
    trees: v.array(v.array(v.string())),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    await assertPushAllowed(ctx, repo)
    const members = await stackMembers(ctx, repo, a.stackId)
    if (!members.length) fail('not_found', `No stack ${a.stackId}.`)
    const open = members.filter((c) => c.state === 'open')
    if (open.length === 0)
      fail('invalid_state', 'Nothing in this stack is open.')
    const firstAt = members.indexOf(open[0])
    const lastAt = members.indexOf(open[open.length - 1])
    for (const c of members.slice(firstAt, lastAt + 1))
      if (c.state !== 'open' && c.state !== 'landed')
        fail('invalid_state', `#${c.number} in this stack is ${c.state}.`, {
          hint: 'Every change between the open ones must be open or already landed.',
        })
    const trees = Object.fromEntries(a.trees) as Record<string, string>
    const missing = open
      .filter((c) => !trees[String(c.number)])
      .map((c) => c.number)
    if (missing.length)
      fail(
        'invalid_request',
        `expected_trees is missing ${missing.map((n) => `#${n}`).join(', ')}.`,
        {
          hint: 'Send the tree you checked for every open change in the stack.',
        },
      )
    const loaded = await Promise.all(open.map((c) => hydrate(ctx, c)))
    for (const l of loaded) {
      const head = l.rec.patchSets[l.rec.patchSets.length - 1]
      const expected = trees[String(l.rec.number)]
      if (head.tree !== expected)
        fail(
          'stale_head',
          `#${l.rec.number} is now at ${head.tree}, not ${expected}.`,
          {
            extra: {
              current: { patch_set: head.n, tree: head.tree, sha: head.sha },
            },
          },
        )
    }
    const view = await viewFor(ctx, repo, p, Date.now(), [loaded[0].rec])
    checkLandable(view, loaded[0].rec, p, trees[String(loaded[0].rec.number)])
    const op = await startLanding(
      ctx,
      repo,
      p,
      'stack.land',
      open.map((c) => c.number),
      a.trees,
      {
        object: 'stack',
        id: a.stackId,
        url: `${repoUrl(repo)}/stacks/${a.stackId}`,
      },
    )
    return finish(a.dry, op)
  },
})

export const getOperation = query({
  args: { id: v.string() },
  returns: v.string(),
  handler: async (ctx, { id }) => {
    const p = await actorOf(ctx)
    const op = await ctx.db
      .query('operations')
      .withIndex('by_publicId', (q) => q.eq('publicId', id))
      .unique()
    if (!op || !p || !(await mayReadId(ctx, op.repoId, p)))
      fail('not_found', `No operation ${id}.`)
    return out(presentOp(op))
  },
})

export const operationVersion = query({
  args: { id: v.string() },
  returns: v.string(),
  handler: async (ctx, { id }) => {
    const p = await actorOf(ctx)
    const op = await ctx.db
      .query('operations')
      .withIndex('by_publicId', (q) => q.eq('publicId', id))
      .unique()
    if (!op || !p || !(await mayReadId(ctx, op.repoId, p))) return out(null)
    return out(`${id}.${op.state}.${op.done}`)
  },
})

export const operationRepoId = query({
  args: { id: v.string() },
  returns: v.string(),
  handler: async (ctx, { id }) => {
    await system(ctx)
    const op = await ctx.db
      .query('operations')
      .withIndex('by_publicId', (q) => q.eq('publicId', id))
      .unique()
    return out(op?.repoId ?? null)
  },
})

export const addEvidence = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    kind: v.union(
      v.literal('image'),
      v.literal('recording'),
      v.literal('preview'),
      v.literal('test_results'),
    ),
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
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const l = await loadChange(ctx, repo, a.ref, p)
    const by = await actorFor(ctx, p.handle)
    const upload = evidenceUpload(
      await attachUpload(ctx, a.upload.id, repo, p, evidenceFits[a.kind]),
    )
    const e: EvidenceRec = {
      id: newId('evidence', Date.now()),
      kind: a.kind,
      caption: a.caption,
      uploadId: upload.id,
      upload,
      by,
      created: Date.now(),
    }
    ;(l.rec.evidence ??= []).push(e)
    touch(l.rec)
    await commit(ctx, repo, l, l.rec.state, {
      type: 'change.updated',
      by,
      changes: ['evidence_count'],
    })
    const view = await viewFor(ctx, repo, p, Date.now(), [])
    return finish(a.dry, {
      evidence: view.presentEvidence(l.rec, e),
      repo: `${repo.owner}/${repo.name}`,
      repoId: repo.publicId,
    })
  },
})

export const listEvidence = query({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const { rec: c } = await loadChange(ctx, repo, a.ref, p)
    const view = await viewFor(ctx, repo, p, a.at, [])
    return out(
      (c.evidence ?? []).map((e) => ({
        uploadId: e.uploadId,
        shown: view.presentEvidence(c, e),
      })),
    )
  },
})

export const listReviewComments = query({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    file: v.optional(v.string()),
    unresolved: v.optional(v.boolean()),
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const { rec: c } = await loadChange(ctx, repo, a.ref, p)
    const view = await viewFor(ctx, repo, p, a.at, [])
    const all = c.comments ?? []
    const open = new Set(
      all.filter((x) => !x.replyTo && !x.resolved).map((x) => x.id),
    )
    return out(
      all
        .filter(
          (x) =>
            (a.file === undefined || x.file === a.file) &&
            (!a.unresolved || open.has(x.replyTo ?? x.id)),
        )
        .map((x) => view.presentReviewComment(c, x)),
    )
  },
})

export const reviewCommentsVersion = query({
  args: { owner: v.string(), name: v.string(), ref: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const repo = await resolve(ctx, a.owner, a.name, await actorOf(ctx))
    const c = await findChange(ctx, repo, a.ref)
    if (!c)
      fail('not_found', `No change ${a.ref} in ${repo.owner}/${repo.name}.`)
    return out(
      `${c.publicId}.rc${c.commentRev}.${await accessStamp(ctx, repo)}`,
    )
  },
})

export const createReviewComment = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    body: v.string(),
    file: v.optional(v.string()),
    line: v.optional(v.number()),
    patch_set: v.optional(v.number()),
    reply_to: v.optional(v.string()),
    quote: v.optional(v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, given) => {
    const a = {
      ...given,
      ...(await bodyOf(ctx, 'change_comments.create', {
        body: given.body,
        file: given.file,
        line: given.line,
        patch_set: given.patch_set,
        reply_to: given.reply_to,
        quote: given.quote,
      })),
    }
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    assertUnlocked(
      (code, detail, more) => fail(code, detail, more),
      c.locked,
      await canWrite(ctx, repo, p),
      `#${c.number}`,
    )
    const comments = (c.comments ??= [])
    const latest = c.patchSets[c.patchSets.length - 1].n
    let file = a.file ?? null
    let line = a.line ?? null
    let patchSet = a.patch_set ?? latest
    let replyTo: string | null = null
    let anchor: Anchor | null = null
    if (a.reply_to) {
      const root = comments.find((x) => x.id === a.reply_to)
      if (!root) fail('not_found', `No comment ${a.reply_to} on #${c.number}.`)
      replyTo = root.replyTo ?? root.id
      const start = comments.find((x) => x.id === replyTo)!
      file = start.file
      line = start.line
      patchSet = start.patchSet
    } else {
      if (line !== null && file === null)
        fail('invalid_request', 'A line needs a file.', {
          errors: [
            {
              pointer: '/body/file',
              code: 'required',
              message: 'Say which file the line is in.',
            },
          ],
        })
      const ps = c.patchSets.find((x) => x.n === patchSet)
      if (!ps)
        fail('invalid_request', `#${c.number} has no patch set ${patchSet}.`, {
          errors: [
            {
              pointer: '/body/patch_set',
              code: 'unknown',
              message: `Patch sets run from 1 to ${latest}.`,
            },
          ],
        })
      if (
        file !== null &&
        ps.contents &&
        !(file in ps.contents) &&
        !(file in ps.files)
      )
        fail(
          'invalid_request',
          `${file} is not in patch set ${patchSet} of #${c.number}.`,
          {
            errors: [
              {
                pointer: '/body/file',
                code: 'unknown',
                message: 'Name a file the change touches.',
              },
            ],
          },
        )
      const text = file !== null ? ps.contents?.[file] : undefined
      if (line !== null) anchor = anchorAt(text, line, a.quote)
      if (line !== null && typeof text === 'string') {
        const lines = text.split('\n').length
        if (line > lines)
          fail(
            'invalid_request',
            `${file} has ${lines} lines in patch set ${patchSet}.`,
            {
              errors: [
                {
                  pointer: '/body/line',
                  code: 'out_of_range',
                  message: `Lines run from 1 to ${lines}.`,
                },
              ],
            },
          )
      }
    }
    const at = Date.now()
    const by = await actorFor(ctx, p.handle)
    const x: ReviewCommentRec = {
      id: newId('comment', at),
      author: by,
      body: a.body,
      file,
      line,
      patchSet,
      replyTo,
      resolved: false,
      created: at,
      updated: at,
      version: 1,
      via: await viaOf(ctx),
      ...(anchor ? { anchor } : {}),
    }
    const view = await viewFor(ctx, repo, p, at, [])
    const shownComment = view.presentReviewComment(c, x)
    comments.push(x)
    c.commentRev = (c.commentRev ?? 0) + 1
    if (replyTo) {
      const start = comments.find((y) => y.id === replyTo)!
      if (start.resolved) {
        start.resolved = false
        start.version++
      }
    }
    const root = replyTo ?? x.id
    const thread = comments.filter((y) => y.id === root || y.replyTo === root)
    await commit(ctx, repo, l, c.state, {
      type: 'change.commented',
      by,
      changes: ['comments'],
      data: {
        ...shownComment,
        title: c.title,
        author: view.actor(c.author),
        thread: [...new Set(thread.map((y) => y.author.handle))],
      },
    })
    return finish(a.dry, shownComment)
  },
})

function reviewCommentOf(c: ChangeRec, id: string) {
  const x = (c.comments ?? []).find((y) => y.id === id)
  if (!x) fail('not_found', `No comment ${id} on #${c.number}.`)
  return x
}

export const addressReviewComment = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    id: v.string(),
    patch_set: v.optional(v.number()),
    note: v.optional(v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    const x = reviewCommentOf(c, a.id)
    const head = c.patchSets[c.patchSets.length - 1].n
    const patchSet = a.patch_set ?? head
    if (patchSet > head)
      fail('invalid_request', `#${c.number} has no patch set ${patchSet}.`, {
        errors: [
          {
            pointer: '/body/patch_set',
            code: 'unknown',
            message: `Patch sets run from 1 to ${head}.`,
          },
        ],
      })
    const by = await actorFor(ctx, p.handle)
    const at = Date.now()
    const addressed = addressThreads(
      c.comments ?? [],
      [{ comment: a.id, note: a.note }],
      patchSet,
      by,
      at,
      (code, detail, more) => fail(code, detail, more),
      '/body/patch_set',
      true,
    )
    c.commentRev = (c.commentRev ?? 0) + 1
    const view = await viewFor(ctx, repo, p, at, [])
    const shownComment = view.presentReviewComment(c, x)
    await commit(ctx, repo, l, c.state, {
      type: 'change.comment_addressed',
      by,
      changes: ['comments.addressed'],
      data: {
        ...shownComment,
        title: c.title,
        author: view.actor(c.author),
        addressed,
      },
    })
    return finish(a.dry, shownComment)
  },
})

export const updateReviewComment = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    id: v.string(),
    body: v.optional(v.string()),
    resolved: v.optional(v.boolean()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, given) => {
    const a = {
      ...given,
      ...(await bodyOf(ctx, 'change_comments.update', {
        body: given.body,
        resolved: given.resolved,
      })),
    }
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    const x = reviewCommentOf(c, a.id)
    if (a.body !== undefined && x.author.handle !== p.handle)
      fail('forbidden', 'Only its author can edit a comment.')
    if (a.resolved !== undefined) {
      if (x.replyTo)
        fail(
          'invalid_request',
          'Settle a thread on the comment that starts it.',
          {
            errors: [
              {
                pointer: '/body/resolved',
                code: 'not_a_thread',
                message: `Send it to ${x.replyTo}.`,
              },
            ],
          },
        )
      if (
        x.author.handle !== p.handle &&
        c.author.handle !== p.handle &&
        !(await canWrite(ctx, repo, p))
      )
        fail(
          'forbidden',
          "Only the thread's author, the change's author or someone who can change the repository settles a thread.",
        )
      if (
        x.author.handle !== p.handle &&
        (await loadPolicy(ctx, repo)).landing.resolve === 'author'
      )
        fail(
          'forbidden',
          `Only ${x.author.handle}, who started this thread, can settle it: the policy file says resolve: author.`,
        )
    }
    const view = await viewFor(ctx, repo, p, Date.now(), [])
    const next = { body: a.body ?? x.body, resolved: a.resolved ?? x.resolved }
    if (next.body === x.body && next.resolved === x.resolved)
      return out(view.presentReviewComment(c, x))
    Object.assign(x, next, { updated: Date.now(), version: x.version + 1 })
    c.commentRev = (c.commentRev ?? 0) + 1
    await commit(ctx, repo, l, c.state, null)
    return finish(a.dry, view.presentReviewComment(c, x))
  },
})

export const deleteReviewComment = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    id: v.string(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    const x = reviewCommentOf(c, a.id)
    if (x.author.handle !== p.handle && !(await canWrite(ctx, repo, p)))
      fail(
        'forbidden',
        'Only its author or someone who can change the repository can delete a comment.',
      )
    c.comments = (c.comments ?? []).filter(
      (y) => y.id !== x.id && y.replyTo !== x.id,
    )
    c.commentRev = (c.commentRev ?? 0) + 1
    await commit(ctx, repo, l, c.state, null)
    return finish(a.dry, null)
  },
})

async function seenMarks(
  ctx: QueryCtx,
  changeId: Doc<'changes'>['_id'],
  handle: string,
) {
  const rows = await ctx.db
    .query('reviewSeen')
    .withIndex('by_changeId_and_handle_and_path', (q) =>
      q.eq('changeId', changeId).eq('handle', handle),
    )
    .take(2000)
  return new Map(rows.map((r) => [r.path, r]))
}

export const seen = query({
  args: { owner: v.string(), name: v.string(), ref: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const { doc, rec: c } = await loadChange(ctx, repo, a.ref, p)
    const marks = await seenMarks(ctx, doc._id, p.handle)
    return out(
      presentSeen(
        c.number,
        c.patchSets[c.patchSets.length - 1],
        new Map(
          [...marks].map(([k, r]) => [
            k,
            { patchSet: r.patchSet, hash: r.contentHash },
          ]),
        ),
      ),
    )
  },
})

export const setSeen = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    paths: v.array(v.string()),
    seen: v.optional(v.boolean()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, given) => {
    const a = {
      ...given,
      ...(await bodyOf(ctx, 'changes.seen.put', {
        paths: given.paths,
        seen: given.seen,
      })),
    }
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const { doc, rec: c } = await loadChange(ctx, repo, a.ref, p)
    const head = c.patchSets[c.patchSets.length - 1]
    for (const [k, path] of a.paths.entries())
      if (!(path in head.files))
        fail(
          'invalid_request',
          `${path} is not in patch set ${head.n} of #${c.number}.`,
          {
            errors: [
              {
                pointer: `/body/paths/${k}`,
                code: 'unknown',
                message: 'Name a file the change touches.',
              },
            ],
          },
        )
    const rows = await seenMarks(ctx, doc._id, p.handle)
    for (const path of a.paths) {
      const had = rows.get(path)
      if (a.seen) {
        const mark = { patchSet: head.n, contentHash: fileKey(head, path) }
        if (had) await ctx.db.patch('reviewSeen', had._id, mark)
        else
          await ctx.db.insert('reviewSeen', {
            changeId: doc._id,
            handle: p.handle,
            path,
            ...mark,
          })
      } else if (had) await ctx.db.delete('reviewSeen', had._id)
    }
    const now = await seenMarks(ctx, doc._id, p.handle)
    return finish(
      a.dry,
      presentSeen(
        c.number,
        head,
        new Map(
          [...now].map(([k, r]) => [
            k,
            { patchSet: r.patchSet, hash: r.contentHash },
          ]),
        ),
      ),
    )
  },
})

export const guide = query({
  args: { owner: v.string(), name: v.string(), ref: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const { rec: c } = await loadChange(ctx, repo, a.ref, p)
    if (!c.guide) fail('not_found', `#${c.number} has no guide yet.`)
    const view = await viewFor(ctx, repo, p, Date.now(), [])
    return out(
      presentGuide(
        c.number,
        c.patchSets[c.patchSets.length - 1].n,
        c.guide,
        (x) => view.actor(x),
        iso,
      ),
    )
  },
})

export const putGuide = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    summary: v.string(),
    order: v.array(
      v.object({
        path: v.string(),
        why: v.optional(v.string()),
        risk: v.optional(
          v.union(v.literal('low'), v.literal('medium'), v.literal('high')),
        ),
      }),
    ),
    patch_set: v.optional(v.number()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, given) => {
    const a = {
      ...given,
      ...(await bodyOf(ctx, 'changes.guide.put', {
        summary: given.summary,
        order: given.order,
        patch_set: given.patch_set,
      })),
    }
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    const n = checkGuide(c.patchSets, a, (code, detail, more) =>
      fail(code, detail, more),
    )
    const by = await actorFor(ctx, p.handle)
    c.guide = {
      patchSet: n,
      summary: a.summary,
      order: a.order,
      by,
      via: await viaOf(ctx),
      created: Date.now(),
    }
    touch(c)
    await commit(ctx, repo, l, c.state, {
      type: 'change.updated',
      by,
      changes: ['guide'],
    })
    const view = await viewFor(ctx, repo, p, Date.now(), [])
    return finish(
      a.dry,
      presentGuide(
        c.number,
        c.patchSets[c.patchSets.length - 1].n,
        c.guide,
        (x) => view.actor(x),
        iso,
      ),
    )
  },
})

const importedActor = v.union(
  v.null(),
  v.object({ id: v.string(), login: v.string() }),
)

export const importPull = mutation({
  args: {
    repo: v.string(),
    host: v.string(),
    number: v.number(),
    title: v.string(),
    description: v.string(),
    state: v.union(
      v.literal('draft'),
      v.literal('open'),
      v.literal('landed'),
      v.literal('abandoned'),
    ),
    author: importedActor,
    base: v.string(),
    branch: v.string(),
    headSha: v.string(),
    created: v.number(),
    updated: v.number(),
    landed: v.union(v.null(), v.number()),
    files: v.union(
      v.null(),
      v.record(v.string(), v.object({ add: v.number(), del: v.number() })),
    ),
    comments: v.array(
      v.object({
        id: v.string(),
        author: importedActor,
        body: v.string(),
        created: v.number(),
      }),
    ),
    labels: v.optional(v.array(v.string())),
    reviews: v.optional(
      v.array(
        v.object({
          id: v.string(),
          author: importedActor,
          state: v.union(
            v.literal('approved'),
            v.literal('changes'),
            v.literal('commented'),
          ),
          body: v.string(),
          sha: v.union(v.null(), v.string()),
          created: v.number(),
        }),
      ),
    ),
    lineComments: v.optional(
      v.array(
        v.object({
          id: v.string(),
          author: importedActor,
          body: v.string(),
          path: v.string(),
          line: v.union(v.null(), v.number()),
          replyTo: v.union(v.null(), v.string()),
          created: v.number(),
          updated: v.number(),
        }),
      ),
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
    const labels = (a.labels ?? []).slice(0, 50)
    const files = Object.fromEntries(
      Object.entries(a.files ?? {})
        .slice(0, 3000)
        .map(([path, f]) => [
          path,
          { hash: a.headSha.slice(0, 6), add: f.add, del: f.del },
        ]),
    )
    const reviews: Array<{
      id: string
      actor: ActorRef
      state: 'approved' | 'changes' | 'commented'
      patchSet: number
      carries: boolean
      body: string
      created: number
    }> = []
    for (const c of a.comments.slice(0, 500))
      reviews.push({
        id: `rev_${a.host}_${c.id}`.slice(0, 64),
        actor: await who(c.author),
        state: 'commented' as const,
        patchSet: 1,
        carries: false,
        body: c.body.slice(0, 60_000),
        created: c.created,
      })
    // Verdicts, and summaries worth reading: a bare "commented" review only
    // holds line comments, which come below.
    for (const r of (a.reviews ?? []).slice(0, 300))
      if (r.state !== 'commented' || r.body.trim())
        reviews.push({
          id: `rev_${a.host}_review_${r.id}`.slice(0, 64),
          actor: await who(r.author),
          state: r.state,
          patchSet: 1,
          carries: false,
          body: r.body.slice(0, 60_000),
          created: r.created,
        })
    reviews.sort((x, y) => x.created - y.created)
    // Line comments are settled once the pull request is.
    const settled = a.state === 'landed' || a.state === 'abandoned'
    const lineId = (id: string) => `cmt_${a.host}_${id}`.slice(0, 64)
    const lineComments: Array<ReviewCommentRec> = []
    for (const x of (a.lineComments ?? []).slice(0, 1000))
      lineComments.push({
        id: lineId(x.id),
        author: await who(x.author),
        body: x.body.slice(0, 60_000),
        file: x.path.slice(0, 1000),
        line: x.line,
        patchSet: 1,
        replyTo: x.replyTo === null ? null : lineId(x.replyTo),
        resolved: settled,
        created: x.created,
        updated: x.updated,
        version: 1,
      })
    const doc = await findChange(ctx, repo, String(a.number))
    if (doc) {
      const l = await hydrate(ctx, doc)
      const c = l.rec
      if (!c.mirrors.some((m) => m.host === a.host && m.origin === 'there'))
        return out('taken')
      const was = c.state
      const to = remotePullTarget(c.state, a.state) ?? c.state
      const head = c.patchSets[c.patchSets.length - 1]
      const known = new Set(c.reviews.map((r) => r.id))
      const fresh = reviews.filter((r) => !known.has(r.id))
      // Someone who linked their account since is shown as themselves.
      const byId = new Map(reviews.map((r) => [r.id, r.actor]))
      let renamed = false
      for (const r of c.reviews) {
        const now = byId.get(r.id)
        if (now && now.handle !== r.actor.handle) {
          r.actor = now
          renamed = true
        }
      }
      const mine = c.comments ?? []
      const knownLines = new Map(mine.map((x) => [x.id, x]))
      const freshLines = lineComments.filter((x) => !knownLines.has(x.id))
      let linesChanged = false
      for (const x of lineComments) {
        const had = knownLines.get(x.id)
        if (!had) continue
        if (
          had.body !== x.body ||
          had.author.handle !== x.author.handle ||
          (settled && !had.resolved)
        ) {
          had.body = x.body
          had.author = x.author
          had.updated = x.updated
          had.resolved = had.resolved || settled
          had.version++
          linesChanged = true
        }
      }
      const same =
        c.author.handle === author.handle &&
        c.title === a.title &&
        c.description === a.description &&
        to === was &&
        head.sha === a.headSha &&
        c.base === a.base &&
        JSON.stringify(c.labels) === JSON.stringify(labels) &&
        !fresh.length &&
        !freshLines.length &&
        !linesChanged &&
        !renamed
      if (same) return out('unchanged')
      c.labels = labels
      c.author = author
      c.title = a.title
      c.description = a.description
      if (to !== was) {
        if (to === 'abandoned')
          c.abandonedFrom = was === 'draft' ? 'draft' : 'open'
        c.state = to
      }
      c.base = a.base
      c.branch = a.branch
      if (head.sha !== a.headSha)
        c.patchSets.push({
          n: head.n + 1,
          sha: a.headSha,
          tree: a.headSha.slice(0, 7),
          note: 'Updated on the provider',
          author,
          created: a.updated,
          files,
          kind: 'update',
        })
      for (const r of fresh)
        c.reviews.push({
          ...r,
          patchSet: c.patchSets[c.patchSets.length - 1].n,
        })
      c.reviews.sort((x, y) => x.created - y.created)
      if (freshLines.length || linesChanged) {
        c.comments = [
          ...mine,
          ...freshLines.map((x) => ({
            ...x,
            patchSet: c.patchSets[c.patchSets.length - 1].n,
          })),
        ]
        c.commentRev = (c.commentRev ?? 0) + 1
      }
      c.landed = a.landed ?? c.landed
      c.updated = Math.max(c.updated, a.updated)
      c.version++
      await commit(ctx, repo, l, was, null)
      // What changed on the provider is an event here too: reviews,
      // automations and webhooks see a new patch set or a closed change.
      const changed = [
        ...(head.sha !== a.headSha ? ['head.patch_set'] : []),
        ...(to !== was ? ['state'] : []),
      ]
      if (changed.length)
        await emit(
          ctx,
          repo,
          'change.updated',
          await actorFor(ctx, author.handle),
          { object: 'change', id: c.id, number: c.number },
          changed,
          null,
        )
      return out('updated')
    }
    const issue = await ctx.db
      .query('issues')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', repo._id).eq('number', a.number),
      )
      .unique()
    if (issue) return out('taken')
    const rec: ChangeRec = {
      id: newId('change', a.created),
      number: a.number,
      title: a.title,
      description: a.description,
      state: a.state,
      ...(a.state === 'abandoned' ? { abandonedFrom: 'open' as const } : {}),
      author,
      base: a.base,
      branch: a.branch,
      patchSets: [
        {
          n: 1,
          sha: a.headSha,
          tree: a.headSha.slice(0, 7),
          note: 'Imported from the provider',
          author,
          created: a.created,
          files,
          kind: 'initial',
        },
      ],
      reviews,
      findings: [],
      checks: [],
      stackId: null,
      labels,
      mirrors: [{ host: a.host, number: a.number, origin: 'there' }],
      evidence: [],
      comments: lineComments,
      commentRev: 0,
      created: a.created,
      updated: a.updated,
      landed: a.landed,
      version: 1,
    }
    await reserveNumber(ctx, repo, a.number)
    const l = { rec, parts: new Map() } as unknown as Loaded
    await commit(ctx, repo, l, null, null)
    // Only a change that is open now: an import of old history is quiet.
    if (a.state === 'open' || a.state === 'draft')
      await emit(
        ctx,
        repo,
        'change.opened',
        await actorFor(ctx, author.handle),
        { object: 'change', id: rec.id, number: rec.number },
        ['state'],
        null,
      )
    return out('created')
  },
})

export const importChecks = mutation({
  args: {
    repo: v.string(),
    host: v.string(),
    number: v.number(),
    digest: v.optional(v.string()),
    checks: v.array(
      v.object({
        id: v.string(),
        name: v.string(),
        state: v.union(
          v.literal('pending'),
          v.literal('pass'),
          v.literal('fail'),
        ),
        url: v.union(v.null(), v.string()),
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
    const remote = await ctx.db
      .query('remoteItems')
      .withIndex('by_repoId_and_kind_and_key', (q) =>
        q.eq('repoId', repo._id).eq('kind', 'pull').eq('key', String(a.number)),
      )
      .unique()
    if (remote && a.digest && remote.checksDigest === a.digest)
      return out('unchanged')
    const doc = await findChange(ctx, repo, String(a.number))
    if (!doc) return out('missing')
    const l = await hydrate(ctx, doc)
    const c = l.rec
    if (!c.mirrors.some((m) => m.host === a.host && m.origin === 'there'))
      return out('taken')
    const remember = async (digest: string) => {
      if (!remote) return
      await ctx.db.patch('remoteItems', remote._id, {
        checksDigest: digest,
        checksAt: Date.now(),
      })
    }
    const prefix = `chk_${a.host}_`
    const head = c.patchSets[c.patchSets.length - 1]
    const theirs = a.checks.slice(0, 200).map((x) => ({
      id: `${prefix}${x.id}`.slice(0, 64),
      key: `${a.host}:${x.name}`,
      name: x.name,
      state: x.state,
      tree: head.tree,
      detailsUrl: x.url,
      created: x.created,
      updated: x.updated,
    }))
    const mine = c.checks.filter((x) => !x.id.startsWith(prefix))
    const before = JSON.stringify(
      c.checks.filter((x) => x.id.startsWith(prefix)),
    )
    if (a.digest) await remember(a.digest)
    if (before === JSON.stringify(theirs)) return out('unchanged')
    c.checks = [...mine, ...theirs]
    c.version++
    await commit(ctx, repo, l, c.state, null)
    return out('updated')
  },
})

async function systemChange(
  ctx: QueryCtx,
  a: { owner: string; name: string; number: number },
) {
  const repo = await repoByKey(ctx, `${a.owner}/${a.name}`)
  if (!repo) return null
  const doc = await findChange(ctx, repo, String(a.number))
  return doc ? { repo, l: await hydrate(ctx, doc) } : null
}

/**
 * The newest patch set of a change whose files were written here (an edit in
 * the browser, a policy proposal), for the API to commit to git: its branch,
 * base and the files as they stand. Null when it came from git.
 */
export const headSource = query({
  args: { owner: v.string(), name: v.string(), number: v.number() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const found = await systemChange(ctx, a)
    if (!found) return out(null)
    const c = found.l.rec
    const head = c.patchSets[c.patchSets.length - 1]
    if (!head.contents || !Object.keys(head.contents).length) return out(null)
    return out({
      n: head.n,
      sha: head.sha,
      branch: c.branch,
      base: c.base,
      title: c.title,
      author: head.author.handle,
      contents: head.contents,
    })
  },
})

/** The commit the API made in git for a patch set written here. */
export const setPatchSetSha = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    number: v.number(),
    n: v.number(),
    was: v.string(),
    sha: v.string(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const found = await systemChange(ctx, a)
    if (!found) return out(false)
    const ps = found.l.rec.patchSets.find((x) => x.n === a.n)
    if (!ps || ps.sha !== a.was) return out(false)
    ps.sha = a.sha
    ps.tree = a.sha.slice(0, 7)
    found.l.rec.version++
    await saveChange(ctx, found.l)
    const k = await counters(ctx, found.repo)
    await ctx.db.patch('repoCounters', k._id, { changeRev: k.changeRev + 1 })
    return out(true)
  },
})

/**
 * Open changes whose commits come from a fork's branch, for the API to copy
 * a push to that branch into each repository the changes are proposed to.
 */
export const fromFork = query({
  args: { storeId: v.string(), branch: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const fork = await ctx.db
      .query('repos')
      .withIndex('by_storeId', (q) => q.eq('storeId', a.storeId))
      .unique()
    if (!fork) return out([])
    const rows = await ctx.db
      .query('changes')
      .withIndex('by_headRepoId_and_headBranch', (q) =>
        q.eq('headRepoId', fork._id).eq('headBranch', a.branch),
      )
      .take(100)
    const out_ = []
    for (const c of rows) {
      if (c.state !== 'open' && c.state !== 'draft') continue
      const repo = await ctx.db.get('repos', c.repoId)
      if (repo)
        out_.push({
          repo: `${repo.owner}/${repo.name}`,
          storeId: repo.storeId,
          branch: c.branch,
        })
    }
    return out(out_)
  },
})

/** Whether someone has had a change land here: they are not new. */
export async function hasLanded(
  ctx: QueryCtx,
  repo: Doc<'repos'>,
  handle: string,
) {
  if (
    await ctx.db
      .query('landers')
      .withIndex('by_repoId_and_handle', (q) =>
        q.eq('repoId', repo._id).eq('handle', handle),
      )
      .first()
  )
    return true
  // Changes that landed before landers were kept: the newest are enough.
  for (const c of await ctx.db
    .query('changes')
    .withIndex('by_repoId_and_updated_and_publicId', (q) =>
      q.eq('repoId', repo._id),
    )
    .order('desc')
    .take(500))
    if (c.state === 'landed' && c.author.handle === handle) return true
  return false
}

export const approveRuns = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    ref: v.string(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const l = await loadChange(ctx, repo, a.ref, p)
    const c = l.rec
    const at = Date.now()
    if (!c.headRepoName || !c.firstTime)
      fail(
        'invalid_state',
        `#${c.number} is not a first-time contributor's change from a fork; its runs need no approval.`,
      )
    if (c.runsApprovedBy) return out(await shown(ctx, repo, c, p, at))
    const by = await actorFor(ctx, p.handle)
    c.runsApprovedBy = p.handle
    touch(c)
    await commit(ctx, repo, l, c.state, {
      type: 'change.runs_approved',
      by,
      changes: ['runs_approved_by'],
    })
    await audit(
      ctx,
      repo.ownerId,
      p,
      'change.runs_approved',
      `${repo.owner}/${repo.name}#${c.number}`,
      { from: c.headRepoName, author: c.author.handle },
    )
    await startWaitingRuns(ctx, repo, c, p.handle)
    return finish(a.dry, await shown(ctx, repo, c, p, at))
  },
})

/** How long a claim to merge a landed change holds before another may retry. */
const MERGE_CLAIM_MS = 5 * 60_000

/**
 * Merging a landed change in git happens once, whichever API server reads the
 * event, and however often the feed replays it. `claim` answers whether this
 * caller merges; `done` records what it merged to; `release` gives a failed
 * claim back so a later delivery can retry.
 */
export const gitMerge = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    number: v.number(),
    action: v.union(
      v.literal('claim'),
      v.literal('done'),
      v.literal('release'),
      v.literal('reopen'),
    ),
    sha: v.optional(v.string()),
    reason: v.optional(v.string()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await repoByKey(ctx, `${a.owner}/${a.name}`)
    if (!repo) return out(false)
    const c = await ctx.db
      .query('changes')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', repo._id).eq('number', a.number),
      )
      .unique()
    if (!c || c.state !== 'landed') return out(false)
    const now = Date.now()
    if (a.action === 'claim') {
      const m = c.gitMerge
      if (m?.state === 'done') return out(false)
      if (m?.state === 'claimed' && now - m.at < MERGE_CLAIM_MS)
        return out(false)
      await ctx.db.patch('changes', c._id, {
        gitMerge: { state: 'claimed', at: now },
      })
      return out(true)
    }
    if (a.action === 'reopen') {
      const l = await hydrate(ctx, c)
      l.rec.state = 'open'
      l.rec.landed = null
      l.rec.landFailed = {
        reason: (a.reason ?? 'It could not be merged into its base.').slice(
          0,
          1000,
        ),
        at: now,
      }
      touch(l.rec)
      await commit(ctx, repo, l, 'landed', {
        type: 'change.updated',
        by: await actorFor(ctx, 'cobalt'),
        changes: ['state', 'landed_at', 'land_failed'],
      })
      await ctx.db.patch('changes', c._id, { gitMerge: undefined })
      await settleLanding(ctx, repo._id, c.base, c.number)
      return out(true)
    }
    await ctx.db.patch('changes', c._id, {
      gitMerge:
        a.action === 'done'
          ? { state: 'done', at: now, ...(a.sha ? { sha: a.sha } : {}) }
          : undefined,
    })
    if (a.action === 'done') {
      await settleLanding(ctx, repo._id, c.base, c.number)
      return out(await branchToDelete(ctx, repo, c))
    }
    return out(true)
  },
})

/**
 * After a landing: the change's branch, when the repository deletes branches
 * that landed and nothing else needs it. Never a fork's branch (its copy here
 * is deleted anyway), the base or the default branch, nor one another open
 * change is on or builds on.
 */
async function branchToDelete(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  c: Doc<'changes'>,
): Promise<string | null> {
  if (!repo.deleteBranchOnLand || c.headRepoId) return null
  if (c.branch === c.base || c.branch === repo.defaultBranch) return null
  const open = (x: Doc<'changes'>) =>
    x._id !== c._id && (x.state === 'open' || x.state === 'draft')
  const onIt = await ctx.db
    .query('changes')
    .withIndex('by_repoId_and_branch', (q) =>
      q.eq('repoId', repo._id).eq('branch', c.branch),
    )
    .take(50)
  if (onIt.some(open)) return null
  if (c.stackId) {
    const stack = await ctx.db
      .query('changes')
      .withIndex('by_repoId_and_stackId', (q) =>
        q.eq('repoId', repo._id).eq('stackId', c.stackId),
      )
      .take(50)
    if (stack.some((x) => open(x) && x.base === c.branch)) return null
  }
  const others = await changesIn(ctx, repo._id, ['open', 'draft'])
  if (others.some((x) => x.base === c.branch)) return null
  return c.branch
}

/** Every commit of a landed change was signed by a known key (from the API server). */
export const markSigned = mutation({
  args: { owner: v.string(), name: v.string(), number: v.number() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await repoByKey(ctx, `${a.owner}/${a.name}`)
    if (!repo) return out(null)
    const doc = await ctx.db
      .query('changes')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', repo._id).eq('number', a.number),
      )
      .unique()
    if (!doc || doc.state !== 'landed' || doc.signed) return out(null)
    await ctx.db.patch('changes', doc._id, { signed: true })
    const fresh = (await ctx.db.get('changes', doc._id))!
    await noteChange(ctx, repo, (await hydrate(ctx, fresh)).rec)
    return out(null)
  },
})
