import { assertForkVisibility } from '@cobaltforge/api/forks'
import { normalizeTopics } from '@cobaltforge/api/topics'
import { forgetForkLinks, unlinkFork } from '../lib/forks'
import { codeownersOf } from '../lib/codeowners'
import { v } from 'convex/values'
import { audit } from '../lib/audit'
import { normalizeModels } from '@cobaltforge/api/via'
import { tally, track } from '../lib/stats'
import { newId, seededId } from '@cobaltforge/api/ids'
import { seedLabels } from '../lib/issues'
import { query } from '../_generated/server'
import { mutation } from '../lib/functions'
import { actorOf, signedIn, system } from '../lib/actor'
import { bodyOf } from '../lib/input'
import {
  accessStamp,
  accountByHandle,
  assertAdmin,
  assertMatch,
  canRead,
  canWrite,
  hasGrant,
  isMember,
  mayReadId as mayRead,
  repoByKey,
  repoByPublicId,
  resolve,
  roleIn,
} from '../lib/access'
import { fail, finish, out } from '../lib/errors'
import { actorFor, counters, emit } from '../lib/events'
import { mergeOrdered } from '../lib/openChanges'
import { keysetPage } from '../lib/paginate'
import { presentRepo, repoUrl } from '../lib/present'
import { hydrate, viewFor } from '../lib/changes'
import { knownActor } from '../lib/issues'
import { bumpAcl } from './accounts'
import { bumpAccess } from '../lib/acl'
import { syncGrants } from '../lib/grants'
import {
  assertMayHavePrivate,
  assertNotPendingDeletion,
  assertPushAllowed,
  pushLimitsOf,
} from '../lib/plan'
import { dropRepoHooks } from './webhooks'
import { wantCodeIndex } from './code'
import type { Actor } from '../lib/actor'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

const position = v.union(
  v.null(),
  v.object({ key: v.union(v.string(), v.number()), id: v.string() }),
)

const maintainerError = (pointer: string, code: string, message: string) => ({
  errors: [{ pointer, code, message }],
})

async function assertPeople(ctx: QueryCtx, list: Array<string>) {
  if (list.length === 0)
    fail(
      'invalid_request',
      'A repository needs at least one maintainer.',
      maintainerError(
        '/body/maintainers',
        'empty',
        'Name at least one person.',
      ),
    )
  for (const h of list)
    if ((await accountByHandle(ctx, h))?.kind !== 'person')
      fail(
        'invalid_request',
        `${h} is not a person.`,
        maintainerError(
          '/body/maintainers',
          'not_a_person',
          `${h} is not a person.`,
        ),
      )
}

export const create = mutation({
  args: {
    owner: v.optional(v.string()),
    name: v.string(),
    description: v.optional(v.string()),
    visibility: v.union(v.literal('public'), v.literal('private')),
    maintainers: v.optional(v.array(v.string())),
    forkOf: v.optional(v.string()),
    at: v.optional(v.number()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await signedIn(ctx)
    const at = Date.now()
    const owner = args.owner ?? p.actingAs
    const [srcOwner = '', srcName = ''] = (args.forkOf ?? '').split('/')
    const src = args.forkOf ? await resolve(ctx, srcOwner, srcName, p) : null
    if (src) assertForkVisibility(src.visibility, args.visibility, fail)
    const acct = await accountByHandle(ctx, owner)
    if (!acct) fail('not_found', `No account ${owner}.`)
    const role =
      owner === p.handle ? 'owner' : await roleIn(ctx, acct, p.handle)
    if (!role) fail('not_found', `No account ${owner}.`)
    if (role === 'member')
      fail(
        'forbidden',
        `Members of ${owner} cannot create repositories there.`,
        {
          hint: 'Ask an owner or admin, or create it in an account you manage. GET /v1/accounts shows your role in each.',
        },
      )
    if (p.repos)
      fail(
        'forbidden',
        'A token limited to repositories cannot create new ones.',
      )
    const maintainers = new Set(args.maintainers ?? [])
    if (args.maintainers) await assertPeople(ctx, args.maintainers)
    else {
      if (acct.kind === 'person') maintainers.add(acct.handle)
      if (acct.kind === 'organization')
        for (const m of await ctx.db
          .query('memberships')
          .withIndex('by_organizationId_and_personId', (q) =>
            q.eq('organizationId', acct._id),
          )
          .take(5001)) {
          if (m.role !== 'owner' && m.role !== 'admin') continue
          const person = await ctx.db.get('accounts', m.personId)
          if (person?.kind === 'person') maintainers.add(person.handle)
        }
      if ((await accountByHandle(ctx, p.handle))?.kind === 'person')
        maintainers.add(p.handle)
    }
    if (maintainers.size === 0)
      fail(
        'invalid_request',
        'A repository needs at least one maintainer.',
        maintainerError(
          '/body/maintainers',
          'empty',
          'Name at least one person.',
        ),
      )
    const existing = await repoByKey(ctx, `${owner}/${args.name}`)
    if (existing && src && existing.forkedFrom !== src._id)
      fail(
        'invalid_state',
        `${owner}/${args.name} already exists and is not a fork of ${src.owner}/${src.name}.`,
        { hint: 'Fork it under another name.' },
      )
    if (existing)
      return out({ repo: await presentRepo(ctx, existing, at), created: false })
    if (args.visibility === 'private') await assertMayHavePrivate(ctx, acct)
    else assertNotPendingDeletion(acct)
    const publicId = newId('repo', at)
    const list = [...maintainers]
    await tally(ctx, 'repo.created')
    await track(ctx, 'repo.created', p.handle, {
      visibility: args.visibility,
    })
    const id = await ctx.db.insert('repos', {
      publicId,
      storeId: publicId,
      ownerId: acct._id,
      owner,
      name: args.name,
      key: `${owner}/${args.name}`.toLowerCase(),
      description: args.description ?? src?.description ?? '',
      visibility: args.visibility,
      defaultBranch: src?.defaultBranch ?? 'main',
      stars: 0,
      starsTodayBase: 0,
      forks: 0,
      ...(src
        ? { forkedFrom: src._id, networkRoot: src.networkRoot ?? src._id }
        : {}),
      upstream: null,
      install: null,
      category: null,
      languages: src?.languages ?? [],
      license: src?.license ?? null,
      website: null,
      docsUrl: null,
      collaborators: list,
      maintainers: list,
      maintainerGrants: list,
      env: [],
      created: at,
      updated: at,
      version: 1,
      aclRev: 0,
    })
    await ctx.db.insert('repoCounters', {
      repoId: id,
      nextNumber: 1,
      seq: 0,
      rev: 0,
      changeRev: 0,
      issueRev: 0,
      labelRev: 0,
      policyRev: 0,
      openChanges: 0,
      openIssues: 0,
    })
    await seedLabels(ctx, id, publicId, at, seededId)
    await syncGrants(ctx, id)
    const lower = `${owner}/${args.name}`.toLowerCase()
    for (const a of await ctx.db
      .query('repoAliases')
      .withIndex('by_from', (q) => q.eq('from', lower))
      .take(10))
      await ctx.db.delete('repoAliases', a._id)
    await bumpAcl(ctx, acct)
    if (src)
      await ctx.db.patch('repos', src._id, {
        forks: src.forks + 1,
        version: src.version + 1,
      })
    const repo = (await ctx.db.get('repos', id))!
    await audit(ctx, acct, p, 'repo.created', `${repo.owner}/${repo.name}`, {
      visibility: repo.visibility,
      ...(src ? { fork_of: `${src.owner}/${src.name}` } : {}),
    })
    return finish(args.dry, {
      repo: await presentRepo(ctx, repo, at),
      created: true,
    })
  },
})

async function moveRepo(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  toOwner: Doc<'accounts'>,
  toName: string,
) {
  const from = `${repo.owner}/${repo.name}`
  const to = `${toOwner.handle}/${toName}`
  await ctx.db.patch('repos', repo._id, {
    owner: toOwner.handle,
    ownerId: toOwner._id,
    name: toName,
    key: to.toLowerCase(),
  })
  for (const a of await ctx.db
    .query('repoAliases')
    .withIndex('by_to', (q) => q.eq('to', from))
    .take(1000))
    await ctx.db.patch('repoAliases', a._id, { to })
  const own = await ctx.db
    .query('repoAliases')
    .withIndex('by_from', (q) => q.eq('from', from.toLowerCase()))
    .unique()
  if (own) await ctx.db.patch('repoAliases', own._id, { to })
  else await ctx.db.insert('repoAliases', { from: from.toLowerCase(), to })
  for (const a of await ctx.db
    .query('repoAliases')
    .withIndex('by_from', (q) => q.eq('from', to.toLowerCase()))
    .take(10))
    await ctx.db.delete('repoAliases', a._id)
}

const nullable = (x: ReturnType<typeof v.string>) =>
  v.optional(v.union(v.null(), x))

export const update = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    body: v.object({
      name: v.optional(v.string()),
      description: v.optional(v.string()),
      visibility: v.optional(
        v.union(v.literal('public'), v.literal('private')),
      ),
      default_branch: v.optional(v.string()),
      maintainers: v.optional(v.array(v.string())),
      category: nullable(v.string()),
      topics: v.optional(v.array(v.string())),
      website: nullable(v.string()),
      docs_url: nullable(v.string()),
      install: nullable(v.string()),
      declined_models: v.optional(v.array(v.string())),
      auto_land: v.optional(v.boolean()),
      github_bot_writes: v.optional(v.boolean()),
      dependency_lookups: v.optional(v.boolean()),
      delete_branch_on_land: v.optional(v.boolean()),
      immutable_releases: v.optional(v.boolean()),
      queue_speculation: v.optional(v.boolean()),
      vouched: v.optional(v.array(v.string())),
      denounced: v.optional(
        v.array(v.object({ handle: v.string(), reason: v.string() })),
      ),
    }),
    ifMatch: v.optional(v.union(v.null(), v.string())),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, { owner, name, body: given, ifMatch, dry }) => {
    const p = await signedIn(ctx)
    const body = await bodyOf(ctx, 'repos.update', given)
    const at = Date.now()
    const repo = await resolve(ctx, owner, name, p, 'manage')
    await assertAdmin(ctx, repo, p)
    if (body.visibility === 'private' && repo.visibility !== 'private') {
      const owning = await ctx.db.get('accounts', repo.ownerId)
      if (owning) await assertMayHavePrivate(ctx, owning)
    }
    if (body.visibility === 'public' && repo.forkedFrom) {
      const parent = await ctx.db.get('repos', repo.forkedFrom)
      if (parent) assertForkVisibility(parent.visibility, 'public', fail)
    }
    const current = await presentRepo(ctx, repo, at)
    assertMatch(ifMatch, `${repo.publicId}.${repo.version}`, () => current)
    const renaming = body.name !== undefined && body.name !== repo.name
    if (renaming && p.repos)
      fail('forbidden', 'A token limited to repositories cannot rename one.', {
        hint: 'Use a token that is not limited to repositories.',
      })
    if (renaming) {
      const target = `${repo.owner}/${body.name}`
      const taken = await repoByKey(ctx, target)
      if (taken && taken._id !== repo._id)
        fail('invalid_state', `${target} already exists.`, {
          hint: 'Pick another name, or delete the repository that has it.',
        })
    }
    const next =
      body.maintainers !== undefined
        ? [...new Set(body.maintainers)].sort()
        : undefined
    const maintainersChanged =
      next !== undefined &&
      JSON.stringify([...repo.maintainers].sort()) !== JSON.stringify(next)
    if (maintainersChanged && p.repos)
      fail(
        'forbidden',
        'A token limited to repositories cannot change maintainers.',
        {
          hint: 'Use a token that is not limited to repositories.',
        },
      )
    if (body.maintainers !== undefined)
      await assertPeople(ctx, body.maintainers)
    const changed: Array<string> = []
    const patch: Partial<Doc<'repos'>> = {}
    const set = <K extends keyof Doc<'repos'>>(
      k: K,
      value: Doc<'repos'>[K] | undefined,
      label: string,
    ) => {
      if (value !== undefined && value !== repo[k]) {
        patch[k] = value
        changed.push(label)
      }
    }
    set('description', body.description, 'description')
    set('visibility', body.visibility, 'visibility')
    set('defaultBranch', body.default_branch, 'default_branch')
    set('category', body.category, 'category')
    if (
      body.topics !== undefined &&
      JSON.stringify(normalizeTopics(body.topics)) !==
        JSON.stringify(repo.topics ?? [])
    ) {
      patch.topics = normalizeTopics(body.topics)
      changed.push('topics')
    }
    set('website', body.website, 'website')
    set('docsUrl', body.docs_url, 'docs_url')
    set('install', body.install, 'install')
    if (body.declined_models !== undefined) {
      patch.declinedModels = normalizeModels(body.declined_models)
      changed.push('declined_models')
    }
    if (body.auto_land !== undefined && body.auto_land !== !!repo.autoLand) {
      patch.autoLand = body.auto_land ? { by: p.handle } : null
      changed.push('auto_land')
    }
    if (
      body.github_bot_writes !== undefined &&
      body.github_bot_writes !== (repo.githubBotWrites !== false)
    ) {
      patch.githubBotWrites = body.github_bot_writes
      changed.push('github_bot_writes')
    }
    if (
      body.dependency_lookups !== undefined &&
      body.dependency_lookups !== (repo.dependencyLookups !== false)
    ) {
      patch.dependencyLookups = body.dependency_lookups
      changed.push('dependency_lookups')
    }
    if (
      body.delete_branch_on_land !== undefined &&
      body.delete_branch_on_land !== !!repo.deleteBranchOnLand
    ) {
      patch.deleteBranchOnLand = body.delete_branch_on_land
      changed.push('delete_branch_on_land')
    }
    if (
      body.immutable_releases !== undefined &&
      body.immutable_releases !== !!repo.immutableReleases
    ) {
      patch.immutableReleases = body.immutable_releases
      changed.push('immutable_releases')
    }
    if (
      body.queue_speculation !== undefined &&
      body.queue_speculation !== !!repo.queueSpeculation
    ) {
      patch.queueSpeculation = body.queue_speculation
      changed.push('queue_speculation')
    }
    if (body.vouched !== undefined) {
      patch.vouched = [...new Set(body.vouched.map((h) => h.toLowerCase()))]
      changed.push('vouched')
    }
    if (body.denounced !== undefined) {
      patch.denounced = body.denounced.map((d) => ({
        handle: d.handle.toLowerCase(),
        reason: d.reason,
      }))
      changed.push('denounced')
    }
    if (maintainersChanged) {
      const grants = new Set(repo.maintainerGrants)
      const collaborators = new Set(repo.collaborators)
      for (const h of repo.maintainers.filter((m) => !next.includes(m)))
        if (grants.delete(h)) collaborators.delete(h)
      for (const h of next)
        if (!collaborators.has(h)) {
          collaborators.add(h)
          grants.add(h)
        }
      patch.maintainers = next
      patch.collaborators = [...collaborators]
      patch.maintainerGrants = [...grants]
      changed.push('maintainers')
    }
    if (Object.keys(patch).length) await ctx.db.patch('repos', repo._id, patch)
    if (maintainersChanged) await syncGrants(ctx, repo._id)
    if (renaming) {
      const acct = (await ctx.db.get('accounts', repo.ownerId))!
      await moveRepo(
        ctx,
        (await ctx.db.get('repos', repo._id))!,
        acct,
        body.name!,
      )
      changed.push('name')
    }
    if (changed.length) {
      const fresh = (await ctx.db.get('repos', repo._id))!
      const aclChanged = changed.some(
        (c) => c === 'visibility' || c === 'name' || c === 'maintainers',
      )
      await ctx.db.patch('repos', repo._id, {
        version: fresh.version + 1,
        aclRev: fresh.aclRev + (aclChanged ? 1 : 0),
      })
      if (aclChanged) await bumpAccess(ctx)
      // The code index files each entry under its visibility.
      if (changed.includes('visibility')) await wantCodeIndex(ctx, repo._id)
      if (maintainersChanged) {
        const c = await counters(ctx, repo)
        await ctx.db.patch('repoCounters', c._id, {
          policyRev: c.policyRev + 1,
        })
      }
      const after = (await ctx.db.get('repos', repo._id))!
      await audit(
        ctx,
        await ctx.db.get('accounts', repo.ownerId),
        p,
        'repo.updated',
        `${after.owner}/${after.name}`,
        {
          changed,
          ...(changed.includes('visibility')
            ? { visibility: after.visibility }
            : {}),
        },
      )
      await emit(
        ctx,
        after,
        'repo.updated',
        await actorFor(ctx, p.handle),
        { object: 'repo', id: repo.publicId, number: null },
        changed,
        await presentRepo(ctx, after, at),
      )
    }
    const final = (await ctx.db.get('repos', repo._id))!
    return finish(dry, await presentRepo(ctx, final, at))
  },
})

export const transfer = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    to: v.string(),
    toName: v.optional(v.string()),
    confirm: v.string(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await signedIn(ctx)
    const at = Date.now()
    const repo = await resolve(ctx, args.owner, args.name, p, 'manage')
    await assertAdmin(ctx, repo, p)
    const from = `${repo.owner}/${repo.name}`
    if (p.repos)
      fail('forbidden', 'A token limited to repositories cannot transfer one.')
    if (args.confirm !== from)
      fail(
        'invalid_request',
        `Transferring ${from} changes who owns it. Send confirm=${from} to do it.`,
        maintainerError(
          '/body/confirm',
          'confirmation_required',
          `Send confirm: "${from}".`,
        ),
      )
    const acct = await accountByHandle(ctx, args.to)
    const role = !acct
      ? null
      : acct.handle === p.handle
        ? 'owner'
        : await roleIn(ctx, acct, p.handle)
    if (!acct || !role) fail('not_found', `No account ${args.to}.`)
    if (role === 'member')
      fail(
        'forbidden',
        `Members of ${args.to} cannot bring repositories there.`,
        {
          hint: 'Ask an owner or admin of that account to do it.',
        },
      )
    if (repo.visibility === 'private' && repo.owner !== acct.handle)
      await assertMayHavePrivate(ctx, acct)
    const toName = args.toName ?? repo.name
    const to = `${acct.handle}/${toName}`
    if (to === from) return out(await presentRepo(ctx, repo, at))
    const taken = await repoByKey(ctx, to)
    if (taken && taken._id !== repo._id)
      fail('invalid_state', `${to} already exists.`, {
        hint: 'Pass another name, or delete the repository that has it.',
      })
    const changed = repo.owner === acct.handle ? ['name'] : ['owner']
    if (repo.owner !== acct.handle) {
      for (const g of await ctx.db
        .query('teamRepos')
        .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
        .take(1000)) {
        await ctx.db.delete('teamRepos', g._id)
        const t = await ctx.db.get('teams', g.teamId)
        if (t)
          await ctx.db.patch('teams', t._id, {
            updated: at,
            version: t.version + 1,
          })
      }
      if (toName !== repo.name) changed.push('name')
      const old = await ctx.db.get('accounts', repo.ownerId)
      if (old) await bumpAcl(ctx, old)
      await bumpAcl(ctx, acct)
      await ctx.db.patch('repos', repo._id, {
        collaborators: [],
        maintainerGrants: [],
        maintainers: [],
        autoLand: null,
        declinedModels: [],
        vouched: [],
        denounced: [],
        ownerSince: at,
      })
      await syncGrants(ctx, repo._id)
      await dropRepoHooks(ctx, repo._id)
      await wantCodeIndex(ctx, repo._id)
      for (const i of await ctx.db
        .query('repoIntegrations')
        .withIndex('by_repoId_and_integration', (q) => q.eq('repoId', repo._id))
        .take(100))
        await ctx.db.delete('repoIntegrations', i._id)
      await clearExtrasValues(
        ctx,
        repo._id,
        `${p.handle} on ${p.via.machine ?? 'an unnamed machine'}${p.via.tool ? ` via ${p.via.tool}` : ''}`,
        from,
        acct.handle,
        at,
      )
    }
    await moveRepo(ctx, (await ctx.db.get('repos', repo._id))!, acct, toName)
    await bumpAccess(ctx)
    const moved = (await ctx.db.get('repos', repo._id))!
    await ctx.db.patch('repos', repo._id, {
      version: moved.version + 1,
      aclRev: moved.aclRev + 1,
    })
    const after = (await ctx.db.get('repos', repo._id))!
    await emit(
      ctx,
      after,
      'repo.updated',
      await actorFor(ctx, p.handle),
      { object: 'repo', id: repo.publicId, number: null },
      changed,
      await presentRepo(ctx, after, at),
    )
    return finish(
      args.dry,
      await presentRepo(ctx, (await ctx.db.get('repos', repo._id))!, at),
    )
  },
})

export const remove = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    confirm: v.optional(v.string()),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, args.owner, args.name, p, 'manage')
    await assertAdmin(ctx, repo, p)
    const full = `${repo.owner}/${repo.name}`
    if (p.repos)
      fail('forbidden', 'A token limited to repositories cannot delete one.')
    if (args.confirm !== full)
      fail(
        'invalid_request',
        `Deleting ${full} cannot be undone. Pass confirm=${full} to do it.`,
        {
          ...maintainerError(
            '/query/confirm',
            'confirmation_required',
            `Send confirm=${full}.`,
          ),
          hint: 'Check you are deleting the right repository, then repeat the request with ?confirm=owner/name.',
        },
      )
    if (args.dry) return out({ deleted: false, full })
    await forgetForkLinks(ctx, repo)
    await emit(
      ctx,
      repo,
      'repo.deleted',
      await actorFor(ctx, p.handle),
      { object: 'repo', id: repo.publicId, number: null },
      ['deleted'],
      null,
    )
    for (const a of await ctx.db
      .query('repoAliases')
      .withIndex('by_to', (q) => q.eq('to', full))
      .take(1000))
      await ctx.db.delete('repoAliases', a._id)
    for (const a of await ctx.db
      .query('repoAliases')
      .withIndex('by_from', (q) => q.eq('from', full.toLowerCase()))
      .take(10))
      await ctx.db.delete('repoAliases', a._id)
    for (const g of await ctx.db
      .query('teamRepos')
      .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
      .take(1000)) {
      await ctx.db.delete('teamRepos', g._id)
      const t = await ctx.db.get('teams', g.teamId)
      if (t)
        await ctx.db.patch('teams', t._id, {
          updated: Date.now(),
          version: t.version + 1,
        })
    }
    await tally(ctx, 'repo.deleted')
    await ctx.db.insert('deletedRepos', {
      publicId: repo.publicId,
      full,
      key: full.toLowerCase(),
      owner: repo.owner,
      deleted: Date.now(),
    })
    const acct = await ctx.db.get('accounts', repo.ownerId)
    if (acct) await bumpAcl(ctx, acct)
    await audit(ctx, acct, p, 'repo.deleted', full)
    await dropRepoHooks(ctx, repo._id)
    // Its link to another host goes too, or the sync keeps reading it.
    for (const r of await ctx.db
      .query('remoteRepos')
      .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
      .take(10))
      await ctx.db.delete('remoteRepos', r._id)
    for (const x of await ctx.db
      .query('repoExtras')
      .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
      .take(10))
      await ctx.db.delete('repoExtras', x._id)
    await ctx.db.delete('repos', repo._id)
    await syncGrants(ctx, repo._id)
    return out({ deleted: true, full, id: repo.publicId })
  },
})

export const list = query({
  args: {
    owner: v.optional(v.string()),
    after: position,
    limit: v.number(),
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await actorOf(ctx)
    const owner = args.owner
    const page = await keysetPage<Doc<'repos'>>(
      owner
        ? {
            sameKey: (key, id) =>
              ctx.db
                .query('repos')
                .withIndex('by_owner_and_created_and_publicId', (q) =>
                  q
                    .eq('owner', owner)
                    .eq('created', key as number)
                    .lt('publicId', id),
                )
                .order('desc'),
            beyond: (key) =>
              ctx.db
                .query('repos')
                .withIndex('by_owner_and_created_and_publicId', (q) =>
                  key === null
                    ? q.eq('owner', owner)
                    : q.eq('owner', owner).lt('created', key as number),
                )
                .order('desc'),
          }
        : {
            sameKey: (key, id) =>
              ctx.db
                .query('repos')
                .withIndex('by_created_and_publicId', (q) =>
                  q.eq('created', key as number).lt('publicId', id),
                )
                .order('desc'),
            beyond: (key) =>
              ctx.db
                .query('repos')
                .withIndex('by_created_and_publicId', (q) =>
                  key === null ? q : q.lt('created', key as number),
                )
                .order('desc'),
          },
      (r) => r.created,
      {
        after: args.after,
        limit: args.limit,
        match: (r) => canRead(ctx, r, p),
      },
    )
    return out({
      items: await Promise.all(
        page.items.map((r) => presentRepo(ctx, r, args.at)),
      ),
      next: page.next,
    })
  },
})

export const get = query({
  args: { owner: v.string(), name: v.string(), at: v.number() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const repo = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    return out(await presentRepo(ctx, repo, args.at))
  },
})

export async function repoKey(ctx: QueryCtx, r: Doc<'repos'>) {
  const c = await counters(ctx, r)
  return `${r.publicId}.${r.version}.${c.rev}.${c.nextNumber}.${await accessStamp(ctx, r)}`
}

export const version = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const r = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    return out(await repoKey(ctx, r))
  },
})

export const listVersion = query({
  args: {
    owner: v.string(),
    name: v.string(),
    of: v.union(v.literal('changes'), v.literal('issues')),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const r = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    const c = await counters(ctx, r)
    const rev = args.of === 'changes' ? c.changeRev : c.issueRev
    return out(`${r.publicId}.${rev}.${r.version}.${await accessStamp(ctx, r)}`)
  },
})

export const access = query({
  args: {
    owner: v.string(),
    name: v.string(),
    need: v.union(v.literal('read'), v.literal('write')),
    strict: v.boolean(),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await actorOf(ctx)
    const r = await resolve(ctx, args.owner, args.name, p, args.need)
    if (args.strict && !(await hasGrant(ctx, r, p)))
      fail('not_found', `No repository ${args.owner}/${args.name}.`, {
        hint: 'Check the path. Private things answer 404 to everyone who cannot see them.',
      })
    return out(`${r.owner}/${r.name}`)
  },
})

export const storeIdOf = query({
  args: { full: v.string() },
  returns: v.string(),
  handler: async (ctx, { full }) => {
    await system(ctx)
    return out((await repoByKey(ctx, full))?.storeId ?? null)
  },
})

export const idOf = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const r = await resolve(ctx, args.owner, args.name, await actorOf(ctx))
    return out(r.publicId)
  },
})

export const gitAccess = query({
  args: {
    owner: v.string(),
    name: v.string(),
    need: v.union(v.literal('read'), v.literal('write')),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const r = await resolve(
      ctx,
      args.owner,
      args.name,
      await actorOf(ctx),
      args.need,
    )
    if (args.need === 'write') await assertPushAllowed(ctx, r)
    return out({
      storeId: r.storeId,
      defaultBranch: r.defaultBranch,
      pushLimits: args.need === 'write' ? await pushLimitsOf(ctx, r) : null,
    })
  },
})

export const mayReadId = query({
  args: { id: v.union(v.null(), v.string()) },
  returns: v.string(),
  handler: async (ctx, { id }) =>
    out(await mayRead(ctx, id, await actorOf(ctx))),
})

export const mayReadName = query({
  args: { full: v.string() },
  returns: v.string(),
  handler: async (ctx, { full }) => {
    const r = await repoByKey(ctx, full)
    return out(!!r && (await canRead(ctx, r, await actorOf(ctx))))
  },
})

export const canActAs = query({
  args: { login: v.string(), account: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    await system(ctx)
    return out(await isMember(ctx, args.account, args.login))
  },
})

async function follow(ctx: QueryCtx, key: string) {
  const seen = new Set([key])
  for (let i = 0; i < 10; i++) {
    const next = await ctx.db
      .query('repoAliases')
      .withIndex('by_from', (q) => q.eq('from', key))
      .unique()
    if (!next || seen.has(next.to.toLowerCase())) break
    key = next.to.toLowerCase()
    seen.add(key)
  }
  return key
}

async function deletedId(ctx: QueryCtx, key: string) {
  return (
    (
      await ctx.db
        .query('deletedRepos')
        .withIndex('by_key', (q) => q.eq('key', key))
        .order('desc')
        .first()
    )?.publicId ?? null
  )
}

export async function historyId(
  ctx: QueryCtx,
  full: string,
): Promise<string | null> {
  if (full.startsWith('rep_')) {
    if (await repoByPublicId(ctx, full)) return full
    const d = await ctx.db
      .query('deletedRepos')
      .withIndex('by_publicId', (q) => q.eq('publicId', full))
      .first()
    return d ? full : await deletedId(ctx, full.toLowerCase())
  }
  const direct = await repoByKey(ctx, full)
  if (direct) return direct.publicId
  const key = await follow(ctx, full.toLowerCase())
  const repo = await repoByKey(ctx, key)
  if (repo) return repo.publicId
  return await deletedId(ctx, key)
}

export const idForHistory = query({
  args: { full: v.string() },
  returns: v.string(),
  handler: async (ctx, { full }) => {
    await system(ctx)
    return out(await historyId(ctx, full))
  },
})

export const canonicalName = query({
  args: { full: v.string() },
  returns: v.string(),
  handler: async (ctx, { full }) => {
    await system(ctx)
    const direct = await repoByKey(ctx, full)
    if (direct) return out(`${direct.owner}/${direct.name}`)
    const repo = await repoByKey(ctx, await follow(ctx, full.toLowerCase()))
    return out(repo ? `${repo.owner}/${repo.name}` : full)
  },
})

export const replayKey = query({
  args: {
    opId: v.string(),
    owner: v.optional(v.string()),
    name: v.optional(v.string()),
  },
  returns: v.string(),
  handler: async (ctx, { opId, owner, name }) => {
    const p = await actorOf(ctx)
    if (!owner || !name) return out({ id: '', stamp: '' })
    const id =
      name === '~' && owner.startsWith('rep_')
        ? await historyId(ctx, owner)
        : await historyId(ctx, `${owner}/${name}`)
    if (!id) return out({ id: '', stamp: 'none' })
    if (opId === 'repos.delete') return out({ id, stamp: id })
    const repo = await repoByPublicId(ctx, id)
    return out({
      id,
      stamp: `${id}:${repo ? await canWrite(ctx, repo, p) : false}`,
    })
  },
})

export const bump = mutation({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await actorOf(ctx)
    const r = await resolve(ctx, args.owner, args.name, p, 'write')
    await ctx.db.patch('repos', r._id, {
      updated: Date.now(),
      version: r.version + 1,
    })
    return out(null)
  },
})

async function starOf(ctx: QueryCtx, repo: Doc<'repos'>, p: Actor | null) {
  const mine = p
    ? await ctx.db
        .query('stars')
        .withIndex('by_repoId_and_handle', (q) =>
          q.eq('repoId', repo._id).eq('handle', p.handle),
        )
        .unique()
    : null
  return mine
}

export const getStar = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, args.owner, args.name, p)
    return out({
      object: 'star',
      repo: `${repo.owner}/${repo.name}`,
      starred: !!(await starOf(ctx, repo, p)),
      stars: repo.stars,
    })
  },
})

export const setStar = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    on: v.boolean(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, args) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, args.owner, args.name, p)
    const mine = await starOf(ctx, repo, p)
    const had = !!mine
    const star = (starred: boolean, stars: number) => ({
      object: 'star',
      repo: `${repo.owner}/${repo.name}`,
      starred,
      stars,
    })
    if (had === args.on)
      return out({ star: star(had, repo.stars), changed: false })
    if (args.on)
      await ctx.db.insert('stars', {
        repoId: repo._id,
        handle: p.handle,
        at: Date.now(),
      })
    else await ctx.db.delete('stars', mine!._id)
    const stars = repo.stars + (args.on ? 1 : -1)
    await ctx.db.patch('repos', repo._id, { stars, version: repo.version + 1 })
    return finish(args.dry, { star: star(args.on, stars), changed: true })
  },
})

export const numberRef = query({
  args: { owner: v.string(), name: v.string(), number: v.number() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const r = await resolve(ctx, a.owner, a.name, await actorOf(ctx))
    const change = await ctx.db
      .query('changes')
      .withIndex('by_repoId_and_number', (q) =>
        q.eq('repoId', r._id).eq('number', a.number),
      )
      .unique()
    const issue = change
      ? null
      : await ctx.db
          .query('issues')
          .withIndex('by_repoId_and_number', (q) =>
            q.eq('repoId', r._id).eq('number', a.number),
          )
          .unique()
    const type = change ? 'change' : issue ? 'issue' : null
    if (!type)
      fail(
        'not_found',
        `Nothing numbered #${a.number} in ${a.owner}/${a.name}.`,
      )
    return out({
      object: 'number_ref',
      number: a.number,
      type,
      url: `${repoUrl(r)}/${type === 'change' ? 'changes' : 'issues'}/${a.number}`,
    })
  },
})

export const context = query({
  args: { owner: v.string(), name: v.string(), at: v.number() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const r = await resolve(ctx, a.owner, a.name, p)
    const canPull = !p || p.scopes.has('pulls:read')
    const canIssue = !p || p.scopes.has('issues:read')
    const open: Array<Doc<'changes'>> = []
    if (canPull)
      for await (const c of mergeOrdered(
        (['open', 'draft'] as const).map((state) =>
          ctx.db
            .query('changes')
            .withIndex('by_repoId_and_state_and_updated_and_publicId', (q) =>
              q.eq('repoId', r._id).eq('state', state),
            )
            .order('desc'),
        ),
        (x, y) => y.updated - x.updated || (x.publicId < y.publicId ? 1 : -1),
      )) {
        open.push(c)
        if (open.length >= 50) break
      }
    const loaded = await Promise.all(open.map((c) => hydrate(ctx, c)))
    const view = await viewFor(
      ctx,
      r,
      p,
      a.at,
      loaded.map((l) => l.rec),
    )
    const issues = canIssue
      ? await ctx.db
          .query('issues')
          .withIndex('by_repoId_and_state_and_number', (q) =>
            q.eq('repoId', r._id).eq('state', 'open'),
          )
          .order('desc')
          .take(50)
      : []
    return out({
      repo: await presentRepo(ctx, r, a.at),
      changes: loaded.map(({ rec: c }) => {
        const reqs = view.evaluate(c)
        return {
          number: c.number,
          title: c.title,
          state: c.state,
          author: view.actor(c.author),
          checks: view.checksFor(c).state,
          policy: view.policyState(reqs),
          blocking: reqs
            .filter((q) => q.state === 'fail' || q.state === 'pending')
            .map((q) => `${q.id}:${q.state}`),
        }
      }),
      issues: issues.map((i) => ({
        number: i.number,
        title: i.title,
        labels: i.labels,
      })),
      envAllowed:
        !!p?.scopes.has('secrets:schema') && (await hasGrant(ctx, r, p)),
      full: `${r.owner}/${r.name}`,
      id: r.publicId,
    })
  },
})

function sampleFacts(sha: string) {
  const n = parseInt(sha.slice(0, 6), 16) || 0
  return {
    change: n % 9 < 5 ? 100 + ((n >>> 4) % 120) : null,
    checks: n % 17 === 0 ? ('fail' as const) : ('pass' as const),
  }
}

export const commitFacts = query({
  args: {
    full: v.string(),
    commits: v.array(v.object({ sha: v.string(), email: v.string() })),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await repoByKey(ctx, a.full)
    const facts = []
    for (const c of a.commits) {
      const login = /^([a-z0-9-]+)@users\.cobaltforge\.dev$/.exec(
        c.email.toLowerCase(),
      )?.[1]
      const who = login ? await knownActor(ctx, login) : null
      const landed = repo
        ? (
            await ctx.db
              .query('changes')
              .withIndex('by_repoId_and_headSha', (q) =>
                q.eq('repoId', repo._id).eq('headSha', c.sha),
              )
              .take(10)
          ).find((x) => x.state === 'landed')
        : undefined
      let f: { change: number | null; checks: 'pass' | 'fail' | null }
      if (landed) {
        const { rec } = await hydrate(ctx, landed)
        f = {
          change: rec.number,
          checks: rec.checks.length
            ? rec.checks.some((k) => k.state === 'fail')
              ? 'fail'
              : 'pass'
            : null,
        }
      } else
        f = repo?.sampleFacts
          ? sampleFacts(c.sha)
          : { change: null, checks: null }
      facts.push({ actor: who ? { object: 'actor', ...who } : null, ...f })
    }
    return out(facts)
  },
})

async function clearExtrasValues(
  ctx: MutationCtx,
  repoId: Doc<'repos'>['_id'],
  who: string,
  from: string,
  to: string,
  at: number,
) {
  const doc = await ctx.db
    .query('repoExtras')
    .withIndex('by_repoId', (q) => q.eq('repoId', repoId))
    .unique()
  if (!doc) return
  const x = JSON.parse(doc.json) as {
    env?: Array<{ set?: Array<string> }>
    sealed?: Record<string, unknown>
    confirmations?: Array<unknown>
    audit?: Array<unknown>
    mirrors?: Array<unknown>
  }
  const had =
    Object.keys(x.sealed ?? {}).length > 0 ||
    (x.confirmations ?? []).length > 0 ||
    (x.audit ?? []).length > 0 ||
    (x.mirrors ?? []).length > 0
  for (const e of x.env ?? []) e.set = []
  x.sealed = {}
  x.confirmations = []
  x.mirrors = []
  x.audit = had
    ? [
        {
          at,
          who,
          action: `cleared every value and mirror: ${from} moved to ${to}`,
          kind: 'revoke',
        },
      ]
    : []
  await ctx.db.patch('repoExtras', doc._id, {
    json: JSON.stringify(x),
    version: doc.version + 1,
  })
}

export const listForks = query({
  args: {
    owner: v.string(),
    name: v.string(),
    after: v.union(
      v.null(),
      v.object({ key: v.union(v.string(), v.number()), id: v.string() }),
    ),
    limit: v.number(),
    at: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    const before = a.after ? Number(a.after.key) : null
    const rows = await ctx.db
      .query('repos')
      .withIndex('by_forkedFrom_and_created', (q) =>
        before === null
          ? q.eq('forkedFrom', repo._id)
          : q.eq('forkedFrom', repo._id).lte('created', before),
      )
      .order('desc')
      .take(a.limit * 4 + 50)
    const seen = a.after
      ? rows.findIndex((r) => r.publicId === a.after!.id) + 1
      : 0
    const items = []
    let last: (typeof rows)[number] | null = null
    let more = false
    for (const r of rows.slice(seen)) {
      if (!(await canRead(ctx, r, p))) continue
      if (items.length === a.limit) {
        more = true
        break
      }
      items.push(await presentRepo(ctx, r, a.at))
      last = r
    }
    return out({
      items,
      next: more && last ? { key: last.created, id: last.publicId } : null,
    })
  },
})

export const forkParent = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    const parent = repo.forkedFrom
      ? await ctx.db.get('repos', repo.forkedFrom)
      : null
    if (!parent || !(await canRead(ctx, parent, p))) return out(null)
    return out({
      full: `${parent.owner}/${parent.name}`,
      defaultBranch: parent.defaultBranch,
    })
  },
})

export const detachFork = mutation({
  args: {
    owner: v.string(),
    name: v.string(),
    at: v.number(),
    dry: v.optional(v.boolean()),
  },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await signedIn(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p, 'write')
    await assertAdmin(ctx, repo, p)
    if (!repo.forkedFrom)
      fail('invalid_state', `${repo.owner}/${repo.name} is not a fork.`)
    const parent = await ctx.db.get('repos', repo.forkedFrom)
    if (parent)
      await ctx.db.patch('repos', parent._id, {
        forks: Math.max(0, parent.forks - 1),
        version: parent.version + 1,
      })
    await unlinkFork(ctx, repo)
    return finish(
      a.dry,
      await presentRepo(ctx, (await ctx.db.get('repos', repo._id))!, a.at),
    )
  },
})

export const networkOf = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const p = await actorOf(ctx)
    const repo = await resolve(ctx, a.owner, a.name, p)
    return out(repo.networkRoot ?? repo._id)
  },
})

export const getCodeowners = query({
  args: { owner: v.string(), name: v.string() },
  returns: v.string(),
  handler: async (ctx, a) => {
    const repo = await resolve(ctx, a.owner, a.name, await actorOf(ctx))
    return out(await codeownersOf(ctx, repo))
  },
})

/** Keep CODEOWNERS as the API read it from git. Only the API writes it. */
export const putCodeowners = mutation({
  args: { owner: v.string(), name: v.string(), value: v.string() },
  returns: v.null(),
  handler: async (ctx, a) => {
    await system(ctx)
    const repo = await resolve(ctx, a.owner, a.name, null, 'read').catch(
      async () => {
        const r = await repoByKey(ctx, `${a.owner}/${a.name}`)
        if (!r) fail('not_found', `No repository ${a.owner}/${a.name}.`)
        return r
      },
    )
    const value = a.value === 'null' ? undefined : a.value
    const doc = await ctx.db
      .query('repoPolicy')
      .withIndex('by_repoId', (q) => q.eq('repoId', repo._id))
      .unique()
    if ((doc?.codeowners ?? undefined) === value) return null
    if (doc) await ctx.db.patch('repoPolicy', doc._id, { codeowners: value })
    else
      await ctx.db.insert('repoPolicy', {
        repoId: repo._id,
        ruleModes: [],
        customRules: '[]',
        exceptions: '[]',
        ...(value ? { codeowners: value } : {}),
      })
    // Requirements are read again.
    const c = await counters(ctx, repo)
    await ctx.db.patch('repoCounters', c._id, {
      policyRev: c.policyRev + 1,
      changeRev: c.changeRev + 1,
    })
    return null
  },
})
