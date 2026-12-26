import { v } from 'convex/values'
import { internalMutation, query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { signedIn, system } from '../lib/actor'
import { fail, finish, out } from '../lib/errors'
import { iso } from '../lib/time'
import { newId } from '@cobaltforge/api/ids'
import {
  MAX_SSH_KEYS,
  parseKey,
  securityActions,
} from '@cobaltforge/api/ssh-keys'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { SecurityAction } from '@cobaltforge/api/ssh-keys'

async function accountOf(ctx: QueryCtx, handle: string) {
  const a = await ctx.db
    .query('accounts')
    .withIndex('by_handle', (q) => q.eq('handle', handle))
    .unique()
  if (!a || a.kind !== 'person')
    fail('forbidden', 'Only a person has SSH keys and a security log.')
  return a
}

const present = (k: Doc<'sshKeys'>) => ({
  object: 'ssh_key' as const,
  id: k.publicId,
  title: k.title,
  key: k.key,
  type: k.type,
  fingerprint: k.fingerprint,
  created_at: iso(k.created),
})

async function logSecurity(
  ctx: MutationCtx,
  accountId: Id<'accounts'>,
  action: SecurityAction,
  more: {
    ip?: string | null
    userAgent?: string | null
    detail?: string | null
  },
) {
  const at = Date.now()
  await ctx.db.insert('securityEvents', {
    accountId,
    publicId: newId('securityEvent', at),
    action,
    at,
    ip: more.ip ?? null,
    userAgent: more.userAgent?.slice(0, 300) ?? null,
    detail: more.detail?.slice(0, 300) ?? null,
  })
}

export async function logByAuthId(
  ctx: MutationCtx,
  authId: string,
  action: SecurityAction,
  more: {
    ip?: string | null
    userAgent?: string | null
    detail?: string | null
  },
) {
  const a = await ctx.db
    .query('accounts')
    .withIndex('by_authId', (q) => q.eq('authId', authId))
    .unique()
  if (a) await logSecurity(ctx, a._id, action, more)
}

export const listKeys = query({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const p = await signedIn(ctx)
    const a = await accountOf(ctx, p.handle)
    const rows = await ctx.db
      .query('sshKeys')
      .withIndex('by_accountId', (q) => q.eq('accountId', a._id))
      .take(MAX_SSH_KEYS)
    return out(rows.map(present))
  },
})

export const addKey = mutation({
  args: { title: v.string(), key: v.string(), dry: v.optional(v.boolean()) },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await signedIn(ctx)
    const a = await accountOf(ctx, p.handle)
    const parsed = parseKey(args.key, (m) => fail('invalid_request', m))
    const taken =
      (await ctx.db
        .query('sshKeys')
        .withIndex('by_fingerprint', (q) =>
          q.eq('fingerprint', parsed.fingerprint),
        )
        .first()) ??
      (await ctx.db
        .query('keyAliases')
        .withIndex('by_fingerprint', (q) =>
          q.eq('fingerprint', parsed.fingerprint),
        )
        .first())
    let aliasTaken = false
    for (const f of parsed.subkeys ?? [])
      if (
        (await ctx.db
          .query('keyAliases')
          .withIndex('by_fingerprint', (q) => q.eq('fingerprint', f))
          .first()) ||
        (await ctx.db
          .query('sshKeys')
          .withIndex('by_fingerprint', (q) => q.eq('fingerprint', f))
          .first())
      )
        aliasTaken = true
    if (taken || aliasTaken)
      fail('invalid_request', 'That key is already added to an account.')
    const mine = await ctx.db
      .query('sshKeys')
      .withIndex('by_accountId', (q) => q.eq('accountId', a._id))
      .take(MAX_SSH_KEYS)
    if (mine.length >= MAX_SSH_KEYS)
      fail('limit_reached', `An account holds at most ${MAX_SSH_KEYS} keys.`)
    const created = Date.now()
    const publicId = newId('sshKey', created)
    const id = await ctx.db.insert('sshKeys', {
      accountId: a._id,
      publicId,
      title: args.title,
      type: parsed.type,
      key: parsed.key,
      fingerprint: parsed.fingerprint,
      created,
    })
    for (const fingerprint of parsed.subkeys ?? [])
      await ctx.db.insert('keyAliases', {
        accountId: a._id,
        keyId: publicId,
        fingerprint,
      })
    await logSecurity(ctx, a._id, 'ssh_key_added', {
      detail: `${args.title} ${parsed.fingerprint}`,
    })
    return finish(args.dry, present((await ctx.db.get('sshKeys', id))!))
  },
})

export const removeKey = mutation({
  args: { id: v.string(), dry: v.optional(v.boolean()) },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await signedIn(ctx)
    const a = await accountOf(ctx, p.handle)
    const row = await ctx.db
      .query('sshKeys')
      .withIndex('by_publicId', (q) => q.eq('publicId', args.id))
      .unique()
    if (!row || row.accountId !== a._id)
      fail('not_found', `No SSH key ${args.id}.`)
    for (const alias of await ctx.db
      .query('keyAliases')
      .withIndex('by_keyId', (q) => q.eq('keyId', row.publicId))
      .take(20))
      await ctx.db.delete('keyAliases', alias._id)
    await ctx.db.delete('sshKeys', row._id)
    await logSecurity(ctx, a._id, 'ssh_key_removed', {
      detail: `${row.title} ${row.fingerprint}`,
    })
    return finish(args.dry, null)
  },
})

export const publicKeys = query({
  args: { handle: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const a = await ctx.db
      .query('accounts')
      .withIndex('by_handle', (q) => q.eq('handle', args.handle))
      .unique()
    if (!a || a.kind !== 'person') return out(null)
    const rows = await ctx.db
      .query('sshKeys')
      .withIndex('by_accountId', (q) => q.eq('accountId', a._id))
      .take(MAX_SSH_KEYS)
    return out(
      rows.map((k) => ({
        object: 'public_key' as const,
        id: k.publicId,
        key: k.key,
        type: k.type,
        fingerprint: k.fingerprint,
      })),
    )
  },
})

export const log = query({
  args: {
    after: v.union(
      v.null(),
      v.object({ key: v.union(v.string(), v.number()), id: v.string() }),
    ),
    limit: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await signedIn(ctx)
    const a = await accountOf(ctx, p.handle)
    const before = args.after ? Number(args.after.key) : null
    const rows = await ctx.db
      .query('securityEvents')
      .withIndex('by_accountId_and_at', (q) =>
        before === null
          ? q.eq('accountId', a._id)
          : q.eq('accountId', a._id).lte('at', before),
      )
      .order('desc')
      .take(args.limit + 50)
    const skip = args.after
      ? rows.findIndex((r) => r.publicId === args.after!.id) + 1
      : 0
    const page = rows.slice(skip, skip + args.limit)
    const last = page.at(-1)
    return out({
      items: page.map((r) => ({
        object: 'security_event' as const,
        id: r.publicId,
        action: r.action,
        at: iso(r.at),
        ip: r.ip,
        user_agent: r.userAgent,
        detail: r.detail,
      })),
      next:
        last && rows.length > skip + args.limit
          ? { key: last.at, id: last.publicId }
          : null,
    })
  },
})

export const record = internalMutation({
  args: {
    authId: v.string(),
    action: v.string(),
    ip: v.union(v.null(), v.string()),
    userAgent: v.union(v.null(), v.string()),
    detail: v.union(v.null(), v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const action = securityActions.find((x) => x === args.action)
    if (action) await logByAuthId(ctx, args.authId, action, args)
    return null
  },
})

export const keyOwner = query({
  args: { fingerprint: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const k = await ctx.db
      .query('sshKeys')
      .withIndex('by_fingerprint', (q) => q.eq('fingerprint', a.fingerprint))
      .first()
    const acct = k ? await ctx.db.get('accounts', k.accountId) : null
    return out(acct?.handle ?? null)
  },
})

export const pgpKey = query({
  args: { fingerprint: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    let k = await ctx.db
      .query('sshKeys')
      .withIndex('by_fingerprint', (q) => q.eq('fingerprint', a.fingerprint))
      .first()
    if (!k) {
      const alias = await ctx.db
        .query('keyAliases')
        .withIndex('by_fingerprint', (q) => q.eq('fingerprint', a.fingerprint))
        .first()
      k = alias
        ? await ctx.db
            .query('sshKeys')
            .withIndex('by_publicId', (q) => q.eq('publicId', alias.keyId))
            .unique()
        : null
    }
    if (!k || k.type !== 'pgp') return out(null)
    const acct = await ctx.db.get('accounts', k.accountId)
    return out(acct ? { handle: acct.handle, key: k.key } : null)
  },
})
