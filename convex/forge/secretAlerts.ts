import { v } from 'convex/values'
import { newId } from '@cobaltforge/api/ids'
import {
  BYPASS_MS,
  allows,
  presentBypass,
  presentSecretAlert,
} from '@cobaltforge/api/secret-alerts'
import type { SecretAlertRec } from '@cobaltforge/api/secret-alerts'
import type { SecretHit } from '@cobaltforge/api/secret-scan'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { signedIn, system } from '../lib/actor'
import { resolve } from '../lib/access'
import { fail, finish, out } from '../lib/errors'
import { audit } from '../lib/audit'
import { noteFacts } from '../lib/achievements'
import type { Doc } from '../_generated/dataModel'

const recOf = (d: Doc<'secretAlerts'>): SecretAlertRec => ({
  id: d.publicId,
  rule: d.rule,
  path: d.path,
  line: d.line,
  fingerprint: d.fingerprint,
  hint: d.hint,
  sha: d.sha,
  ref: d.ref,
  by: d.by,
  state: d.state,
  bypass: d.bypass,
  resolution: d.resolution,
  resolvedBy: d.resolvedBy,
  note: d.note,
  created: d.created,
  updated: d.updated,
})

const full = (r: Doc<'repos'>) => `${r.owner}/${r.name}`

const state = v.union(
  v.literal('open'),
  v.literal('resolved'),
  v.literal('blocked'),
)

export const record = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    hits: v.string(),
    sha: v.string(),
    ref: v.string(),
    by: v.string(),
    state: v.union(v.literal('open'), v.literal('blocked')),
    bypass: v.union(v.null(), v.object({ by: v.string(), reason: v.string() })),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const sys = await system(ctx)
    const repo = await resolve(ctx, a.owner, a.name, sys)
    const now = Date.now()
    let added = 0
    for (const h of JSON.parse(a.hits) as Array<SecretHit>) {
      const same = await ctx.db
        .query('secretAlerts')
        .withIndex('by_repoId_and_fingerprint', (q) =>
          q.eq('repoId', repo._id).eq('fingerprint', h.fingerprint),
        )
        .take(50)
      if (
        same.some(
          (x) =>
            x.path === h.path &&
            x.state === a.state &&
            (a.state === 'blocked' ? x.sha === a.sha : true),
        )
      )
        continue
      await ctx.db.insert('secretAlerts', {
        repoId: repo._id,
        publicId: newId('secretAlert', now),
        rule: h.rule,
        path: h.path,
        line: h.line,
        fingerprint: h.fingerprint,
        hint: h.hint,
        sha: a.sha,
        ref: a.ref,
        by: a.by,
        state: a.state,
        bypass: a.bypass,
        resolution: null,
        resolvedBy: null,
        note: null,
        created: now,
        updated: now,
      })
      added++
    }
    if (added && a.state === 'blocked')
      await audit(
        ctx,
        repo.ownerId,
        { handle: a.by },
        'secret.blocked',
        full(repo),
        {
          ref: a.ref,
          secrets: added,
        },
      )
    return out(added)
  },
})

export const list = query({
  args: {
    owner: v.string(),
    name: v.string(),
    state: v.union(v.null(), state),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const rows = await ctx.db
      .query('secretAlerts')
      .withIndex('by_repoId_and_created', (q) => q.eq('repoId', repo._id))
      .order('desc')
      .take(500)
    return out(
      rows
        .filter((r) => a.state === null || r.state === a.state)
        .map((r) => presentSecretAlert(full(repo), recOf(r))),
    )
  },
})

async function alertIn(
  ctx: Parameters<typeof resolve>[0],
  repo: Doc<'repos'>,
  id: string,
) {
  const d = await ctx.db
    .query('secretAlerts')
    .withIndex('by_publicId', (q) => q.eq('publicId', id))
    .unique()
  if (!d || d.repoId !== repo._id) fail('not_found', `No secret alert ${id}.`)
  return d
}

export const get = query({
  args: { owner: v.string(), name: v.string(), id: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    return out(
      presentSecretAlert(full(repo), recOf(await alertIn(ctx, repo, a.id))),
    )
  },
})

export const resolveAlert = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    id: v.string(),
    resolution: v.union(
      v.literal('removed'),
      v.literal('revoked'),
      v.literal('false_positive'),
      v.literal('used_in_tests'),
    ),
    note: v.union(v.null(), v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const d = await alertIn(ctx, repo, a.id)
    if (d.state !== 'open') fail('invalid_state', `The alert is ${d.state}.`)
    const now = Date.now()
    const next = {
      state: 'resolved' as const,
      resolution: a.resolution,
      resolvedBy: p.handle,
      note: a.note,
      updated: now,
    }
    if (!a.dry) {
      await ctx.db.patch('secretAlerts', d._id, next)
      await audit(ctx, repo.ownerId, p, 'secret.resolved', full(repo), {
        alert: d.publicId,
        resolution: a.resolution,
      })
      if (a.resolution === 'removed')
        await noteFacts(ctx, [
          {
            kind: 'secret_removed',
            handle: p.handle,
            key: d.publicId,
            at: now,
          },
        ])
    }
    return finish(
      a.dry,
      presentSecretAlert(full(repo), recOf({ ...d, ...next })),
    )
  },
})

export const bypass = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    fingerprint: v.string(),
    reason: v.string(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const at = Date.now()
    const b = {
      id: newId('secretBypass', at),
      fingerprint: a.fingerprint,
      by: p.handle,
      reason: a.reason,
      at,
      expires: at + BYPASS_MS,
    }
    if (!a.dry) {
      await ctx.db.insert('secretBypasses', {
        repoId: repo._id,
        publicId: b.id,
        fingerprint: b.fingerprint,
        by: b.by,
        reason: b.reason,
        at: b.at,
        expires: b.expires,
      })
      await audit(ctx, repo.ownerId, p, 'secret.bypassed', full(repo), {
        fingerprint: a.fingerprint.slice(0, 12),
        reason: a.reason,
      })
    }
    return finish(a.dry, presentBypass(full(repo), b))
  },
})

export const allowances = query({
  args: {
    owner: v.string(),
    name: v.string(),
    fingerprints: v.array(v.string()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const sys = await system(ctx)
    const repo = await resolve(ctx, a.owner, a.name, sys)
    const now = Date.now()
    const found: Record<string, { by: string; reason: string }> = {}
    for (const f of a.fingerprints.slice(0, 200)) {
      const b = (
        await ctx.db
          .query('secretBypasses')
          .withIndex('by_repoId_and_fingerprint', (q) =>
            q.eq('repoId', repo._id).eq('fingerprint', f),
          )
          .take(50)
      ).find((x) => x.expires > now)
      if (b) {
        found[f] = { by: b.by, reason: b.reason }
        continue
      }
      const ok = (
        await ctx.db
          .query('secretAlerts')
          .withIndex('by_repoId_and_fingerprint', (q) =>
            q.eq('repoId', repo._id).eq('fingerprint', f),
          )
          .take(50)
      ).find((x) => allows(x.resolution))
      if (ok)
        found[f] = {
          by: ok.resolvedBy ?? '',
          reason: `Resolved as ${ok.resolution}`,
        }
    }
    return out(found)
  },
})

export const dependencyScan = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const sys = await system(ctx)
    const repo = await resolve(ctx, a.owner, a.name, sys)
    const d = await ctx.db
      .query('dependencyScans')
      .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
      .unique()
    return out(d ? JSON.parse(d.json) : null)
  },
})

export const putDependencyScan = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    sha: v.string(),
    json: v.string(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const sys = await system(ctx)
    const repo = await resolve(ctx, a.owner, a.name, sys)
    const d = await ctx.db
      .query('dependencyScans')
      .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
      .unique()
    if (d)
      await ctx.db.patch('dependencyScans', d._id, { sha: a.sha, json: a.json })
    else
      await ctx.db.insert('dependencyScans', {
        repoId: repo._id,
        sha: a.sha,
        json: a.json,
      })
    return out(null)
  },
})
