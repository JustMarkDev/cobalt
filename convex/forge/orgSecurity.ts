// An organization's rule that its members sign in with a second factor.
// Owners keep access so they can always change it; admins and members
// without one are left out of the organization until they turn it on.
import { v } from 'convex/values'
import { components } from '../_generated/api'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { signedIn } from '../lib/actor'
import { accountByHandle, listedRoleIn } from '../lib/access'
import { bumpAccess } from '../lib/acl'
import { audit } from '../lib/audit'
import { fail, finish, out } from '../lib/errors'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

async function organization(ctx: QueryCtx, handle: string) {
  const a = await accountByHandle(ctx, handle)
  if (!a || a.kind !== 'organization')
    fail('not_found', `No organization ${handle}.`)
  return a
}

async function people(ctx: QueryCtx, org: Doc<'accounts'>) {
  const rows = await ctx.db
    .query('memberships')
    .withIndex('by_organizationId_and_personId', (q) =>
      q.eq('organizationId', org._id),
    )
    .take(1000)
  const out_: Array<{ person: Doc<'accounts'>; role: string }> = []
  for (const m of rows) {
    const person = await ctx.db.get('accounts', m.personId)
    if (person) out_.push({ person, role: m.role })
  }
  return out_
}

async function view(ctx: QueryCtx, org: Doc<'accounts'>, role: string) {
  const manage = role === 'owner' || role === 'admin'
  return {
    object: 'organization_security' as const,
    account: org.handle,
    require_two_factor: !!org.requireTwoFactor,
    without_two_factor: manage
      ? (await people(ctx, org))
          .filter((x) => !x.person.twoFactor)
          .map((x) => ({ handle: x.person.handle, role: x.role }))
          .sort((a, b) => (a.handle < b.handle ? -1 : 1))
      : null,
  }
}

export const get = query({
  args: { handle: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const org = await organization(ctx, a.handle)
    const role = await listedRoleIn(ctx, org._id, p.handle)
    if (!role) fail('not_found', `No organization ${a.handle}.`)
    return out(await view(ctx, org, role))
  },
})

/** Read each member's second factor from their login, in case it was set before it was mirrored. */
async function refresh(ctx: MutationCtx, person: Doc<'accounts'>) {
  if (!person.authId) return person
  let user: { twoFactorEnabled?: boolean | null } | null
  try {
    user = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: 'user',
      where: [{ field: '_id', operator: 'eq', value: person.authId }],
    })) as { twoFactorEnabled?: boolean | null } | null
  } catch {
    // No login to read: keep what was mirrored.
    return person
  }
  const on = Boolean(user?.twoFactorEnabled)
  if (on !== Boolean(person.twoFactor))
    await ctx.db.patch('accounts', person._id, { twoFactor: on })
  return { ...person, twoFactor: on }
}

export const set = mutation({
  args: {
    handle: v.string(),
    requireTwoFactor: v.boolean(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const org = await organization(ctx, a.handle)
    const role = await listedRoleIn(ctx, org._id, p.handle)
    if (role !== 'owner')
      fail('forbidden', `Only an owner of ${a.handle} can change this.`)
    for (const { person } of await people(ctx, org)) await refresh(ctx, person)
    const me = (await accountByHandle(ctx, p.handle))!
    if (a.requireTwoFactor && !me.twoFactor)
      fail(
        'invalid_state',
        'Turn on a second factor for your own sign-in first, in Settings → Security.',
      )
    if (Boolean(org.requireTwoFactor) !== a.requireTwoFactor) {
      await ctx.db.patch('accounts', org._id, {
        requireTwoFactor: a.requireTwoFactor,
        updated: Date.now(),
        version: org.version + 1,
      })
      await bumpAccess(ctx)
      await audit(
        ctx,
        org,
        p,
        a.requireTwoFactor
          ? 'organization.two_factor_required'
          : 'organization.two_factor_optional',
        org.handle,
      )
    }
    const after = (await ctx.db.get('accounts', org._id))!
    return finish(a.dry, await view(ctx, after, role))
  },
})
