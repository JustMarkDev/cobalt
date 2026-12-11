import { apiError } from '../problem'
import { newId } from '../ids'
import {
  BYPASS_MS,
  alertOf,
  allows,
  presentBypass,
  presentSecretAlert,
} from '../secret-alerts'
import { DomainCode } from './code'
import { MAX_VIEWS } from '../saved-views'
import { MAX_APPS, newClientId } from '../oauth-apps'
import {
  MAX_PENDING_INVITES,
  inviteExpired,
  presentCollaborator,
} from '../repo-invites'
import type { RepoInviteRec } from '../repo-invites'
import type { AppRec } from '../oauth-apps'
import type { ViewRec, ViewScope } from '../saved-views'
import type { Resolution, SecretAlertRec } from '../secret-alerts'
import type { SecretHit } from '../secret-scan'
import type { DependencyScan } from '../dependency-scan'
import type { Principal } from '../auth'
import type { AccountRec, RepoRec, Viewer } from './records'

/** Secret alerts and bypasses, kept in memory. */
export abstract class DomainTrust extends DomainCode {
  private views = new Map<string, Array<ViewRec>>()

  private viewsOf(p: Viewer) {
    if (!p) throw apiError('unauthenticated', 'Sign in to keep views.')
    const h = p.handle.toLowerCase()
    let list = this.views.get(h)
    if (!list) this.views.set(h, (list = []))
    return list
  }

  async listViews(p: Viewer, scope?: ViewScope, repo?: string) {
    return this.viewsOf(p).filter(
      (v) =>
        (!scope || v.scope === scope) &&
        (!repo || v.repo?.toLowerCase() === repo.toLowerCase()),
    )
  }

  async createView(
    p: Viewer,
    body: {
      scope: ViewScope
      repo: string | null
      name: string
      query: Record<string, string>
    },
    dry: boolean,
  ) {
    const list = this.viewsOf(p)
    if (list.length >= MAX_VIEWS)
      throw apiError(
        'limit_reached',
        `An account keeps at most ${MAX_VIEWS} views.`,
      )
    const at = this.now()
    const v: ViewRec = {
      id: newId('savedView', at),
      scope: body.scope,
      repo: body.repo,
      name: body.name,
      query: body.query,
      created: at,
      updated: at,
    }
    if (!dry) list.push(v)
    return v
  }

  async updateView(
    p: Viewer,
    id: string,
    body: { name?: string; query?: Record<string, string> },
    dry: boolean,
  ) {
    const v = this.viewsOf(p).find((x) => x.id === id)
    if (!v) throw apiError('not_found', `No saved view ${id}.`)
    const next = {
      ...v,
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.query !== undefined ? { query: body.query } : {}),
      updated: this.now(),
    }
    if (!dry) Object.assign(v, next)
    return next
  }

  async deleteView(p: Viewer, id: string, dry: boolean) {
    const list = this.viewsOf(p)
    const i = list.findIndex((x) => x.id === id)
    if (i < 0) throw apiError('not_found', `No saved view ${id}.`)
    if (!dry) list.splice(i, 1)
  }

  private securityView(org: AccountRec, role: string) {
    const manage = role === 'owner' || role === 'admin'
    return {
      object: 'organization_security' as const,
      account: org.handle,
      require_two_factor: !!org.requireTwoFactor,
      without_two_factor: manage
        ? [...org.members]
            .filter(([h]) => !this.accounts.get(h)?.twoFactor)
            .map(([handle, r]) => ({ handle, role: r }))
            .sort((a, b) => (a.handle < b.handle ? -1 : 1))
        : null,
    }
  }

  async orgSecurity(handle: string, p: Viewer) {
    const org = this.accounts.get(handle)
    const role = p ? org?.members.get(p.handle) : undefined
    if (!org || org.kind !== 'organization' || !role)
      throw apiError('not_found', `No organization ${handle}.`)
    return this.securityView(org, role)
  }

  async setOrgSecurity(
    handle: string,
    p: Viewer,
    requireTwoFactor: boolean,
    dry: boolean,
  ) {
    const org = this.accounts.get(handle)
    const role = p ? org?.members.get(p.handle) : undefined
    if (!org || org.kind !== 'organization' || !role)
      throw apiError('not_found', `No organization ${handle}.`)
    if (role !== 'owner')
      throw apiError('forbidden', `Only an owner of ${handle} can change this.`)
    if (requireTwoFactor && !this.accounts.get(p!.handle)?.twoFactor)
      throw apiError(
        'invalid_state',
        'Turn on a second factor for your own sign-in first, in Settings → Security.',
      )
    if (dry) return this.securityView({ ...org, requireTwoFactor }, role)
    if (!!org.requireTwoFactor !== requireTwoFactor) {
      org.requireTwoFactor = requireTwoFactor
      org.updated = this.now()
      org.version++
      this.accessRevision++
    }
    return this.securityView(org, role)
  }

  async listCollaborators(owner: string, name: string, p: Viewer) {
    const repo = this.resolve(owner, name, p, 'write')
    const now = this.now()
    return [
      ...[...repo.collaborators]
        .filter((h) => h !== repo.owner)
        .sort()
        .map((h) =>
          presentCollaborator(h, 'active', {
            maintainer: repo.maintainers.has(h),
          }),
        ),
      ...(repo.invites ?? [])
        .filter((i) => !inviteExpired(i, now))
        .map((i) => presentCollaborator(i.login, 'invited', { invite: i })),
    ]
  }

  async inviteCollaborator(
    owner: string,
    name: string,
    login: string,
    p: Viewer,
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    this.assertAdmin(repo, p!)
    const h = login.toLowerCase()
    const who = this.accounts.get(h)
    if (!who || who.kind !== 'person')
      throw apiError('not_found', `There is no person ${login}.`)
    if (this.isMember(repo.owner, h))
      throw apiError(
        'invalid_state',
        `${h} is already in ${repo.owner}: give them access with a team instead.`,
      )
    if (repo.collaborators.has(h))
      return presentCollaborator(h, 'active', {
        maintainer: repo.maintainers.has(h),
      })
    const now = this.now()
    const live = (repo.invites ?? []).filter((i) => !inviteExpired(i, now))
    const had = live.find((i) => i.login === h)
    if (had) return presentCollaborator(h, 'invited', { invite: had })
    if (live.length >= MAX_PENDING_INVITES)
      throw apiError(
        'limit_reached',
        `A repository has at most ${MAX_PENDING_INVITES} invitations waiting.`,
      )
    const full = `${repo.owner}/${repo.name}`
    const i: RepoInviteRec = {
      id: newId('repoInvite', now),
      repo: full,
      login: h,
      by: p!.handle,
      created: now,
    }
    if (!dry) {
      repo.invites = [...live, i]
      this.notify(h, {
        kind: 'mention',
        title: `${p!.handle} invited you to write to ${full}`,
        repo: full,
        path: '/work',
      })
    }
    return presentCollaborator(h, 'invited', { invite: i })
  }

  async removeCollaborator(
    owner: string,
    name: string,
    login: string,
    p: Viewer,
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    this.assertAdmin(repo, p!)
    const h = login.toLowerCase()
    if (repo.maintainers.has(h))
      throw apiError(
        'invalid_state',
        `${h} is a maintainer: take them off the maintainers first.`,
      )
    const invited = (repo.invites ?? []).some((i) => i.login === h)
    if (!repo.collaborators.has(h) && !invited)
      throw apiError('not_found', `${h} is not a collaborator here.`)
    if (dry) return
    repo.invites = (repo.invites ?? []).filter((i) => i.login !== h)
    if (repo.collaborators.delete(h)) this.accessRevision++
  }

  async myRepoInvites(p: Viewer) {
    const me = this.ownerOf(p)
    const now = this.now()
    return [...this.repos.values()].flatMap((r) =>
      (r.invites ?? []).filter((i) => i.login === me && !inviteExpired(i, now)),
    )
  }

  async answerRepoInvite(p: Viewer, id: string, accept: boolean, dry: boolean) {
    const me = this.ownerOf(p)
    for (const r of this.repos.values()) {
      const i = (r.invites ?? []).find(
        (x) => x.id === id && x.login === me && !inviteExpired(x, this.now()),
      )
      if (!i) continue
      if (dry) return
      r.invites = (r.invites ?? []).filter((x) => x !== i)
      if (accept) {
        r.collaborators.add(me)
        this.accessRevision++
      }
      return
    }
    throw apiError('not_found', `No invitation ${id} for you.`)
  }

  private apps = new Map<string, AppRec>()

  private ownerOf(p: Viewer) {
    if (!p)
      throw apiError('unauthenticated', 'Sign in to register applications.')
    return p.handle.toLowerCase()
  }

  private appOf(p: Viewer, id: string) {
    const a = this.apps.get(id)
    if (!a || a.owner !== this.ownerOf(p))
      throw apiError('not_found', `No application ${id}.`)
    return a
  }

  async listApps(p: Viewer) {
    const owner = this.ownerOf(p)
    return [...this.apps.values()]
      .filter((a) => a.owner === owner)
      .sort((a, b) => a.created - b.created)
  }

  async createApp(
    p: Viewer,
    body: {
      name: string
      redirectUris: Array<string>
      homepage: string | null
      description: string
    },
    dry: boolean,
  ) {
    const owner = this.ownerOf(p)
    if ((await this.listApps(p)).length >= MAX_APPS)
      throw apiError(
        'limit_reached',
        `An account registers at most ${MAX_APPS} applications.`,
      )
    const at = this.now()
    const a: AppRec = {
      id: newClientId(),
      owner,
      name: body.name,
      redirectUris: body.redirectUris,
      homepage: body.homepage,
      description: body.description,
      created: at,
      updated: at,
    }
    if (!dry) this.apps.set(a.id, a)
    return a
  }

  async updateApp(
    p: Viewer,
    id: string,
    body: {
      name?: string
      redirectUris?: Array<string>
      homepage?: string | null
      description?: string
    },
    dry: boolean,
  ) {
    const a = this.appOf(p, id)
    const next: AppRec = {
      ...a,
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.redirectUris !== undefined
        ? { redirectUris: body.redirectUris }
        : {}),
      ...(body.homepage !== undefined ? { homepage: body.homepage } : {}),
      ...(body.description !== undefined
        ? { description: body.description }
        : {}),
      updated: this.now(),
    }
    if (!dry) this.apps.set(id, next)
    return next
  }

  async deleteApp(p: Viewer, id: string, dry: boolean) {
    this.appOf(p, id)
    if (!dry) this.apps.delete(id)
  }

  async appClient(clientId: string) {
    return this.apps.get(clientId) ?? null
  }

  private repoByFull(full: string): RepoRec {
    const r = this.repos.get(full) ?? this.byLower(full.toLowerCase())
    if (!r) throw apiError('not_found', `No repository ${full}.`)
    return r
  }

  async recordSecretAlerts(
    full: string,
    hits: Array<SecretHit>,
    at: {
      sha: string
      ref: string
      by: string
      state: 'open' | 'blocked'
      bypass: { by: string; reason: string } | null
    },
  ) {
    const repo = this.repoByFull(full)
    const all = (repo.secretAlerts ??= [])
    const now = this.now()
    let added = 0
    for (const h of hits) {
      // The same secret in the same file is one alert while it is open.
      if (
        all.some(
          (a) =>
            a.fingerprint === h.fingerprint &&
            a.path === h.path &&
            a.state === at.state &&
            (at.state === 'blocked' ? a.sha === at.sha : true),
        )
      )
        continue
      all.push({
        id: newId('secretAlert', now),
        ...alertOf(h, at),
        created: now,
        updated: now,
      })
      added++
    }
    return added
  }

  async listSecretAlerts(
    owner: string,
    name: string,
    p: Viewer,
    state: SecretAlertRec['state'] | null,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const full = `${repo.owner}/${repo.name}`
    return (repo.secretAlerts ?? [])
      .filter((a) => state === null || a.state === state)
      .sort((a, b) => b.created - a.created)
      .map((a) => presentSecretAlert(full, a))
  }

  async getSecretAlert(owner: string, name: string, id: string, p: Viewer) {
    const repo = this.resolve(owner, name, p, 'write')
    const a = (repo.secretAlerts ?? []).find((x) => x.id === id)
    if (!a) throw apiError('not_found', `No secret alert ${id}.`)
    return presentSecretAlert(`${repo.owner}/${repo.name}`, a)
  }

  async resolveSecretAlert(
    owner: string,
    name: string,
    id: string,
    p: Principal,
    body: { resolution: Resolution; note: string | null },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const a = (repo.secretAlerts ?? []).find((x) => x.id === id)
    if (!a) throw apiError('not_found', `No secret alert ${id}.`)
    if (a.state !== 'open')
      throw apiError('invalid_state', `The alert is ${a.state}.`)
    const next = {
      ...a,
      state: 'resolved' as const,
      resolution: body.resolution,
      resolvedBy: p.handle,
      note: body.note,
      updated: this.now(),
    }
    if (!dry) Object.assign(a, next)
    return presentSecretAlert(`${repo.owner}/${repo.name}`, next)
  }

  async createSecretBypass(
    owner: string,
    name: string,
    p: Principal,
    body: { fingerprint: string; reason: string },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const at = this.now()
    const b = {
      id: newId('secretBypass', at),
      fingerprint: body.fingerprint,
      by: p.handle,
      reason: body.reason,
      at,
      expires: at + BYPASS_MS,
    }
    if (!dry) (repo.secretBypasses ??= []).push(b)
    return presentBypass(`${repo.owner}/${repo.name}`, b)
  }

  async sshKeyOwner(fingerprint: string) {
    for (const [handle, keys] of this.sshKeys)
      if (keys.some((k) => k.fingerprint === fingerprint)) return handle
    return null
  }

  async pgpKey(fingerprint: string) {
    for (const [handle, keys] of this.sshKeys)
      for (const k of keys)
        if (
          k.type === 'pgp' &&
          (k.fingerprint === fingerprint || k.subkeys?.includes(fingerprint))
        )
          return { handle, key: k.key }
    return null
  }

  async markSignedLanding(full: string, number: number) {
    const c = this.repoByFull(full).changes.get(number)
    if (c) c.signed = true
  }

  private depScans = new Map<string, DependencyScan>()

  async getDependencyScan(full: string) {
    return this.depScans.get(this.repoByFull(full).id) ?? null
  }

  async putDependencyScan(full: string, scan: DependencyScan) {
    this.depScans.set(this.repoByFull(full).id, scan)
  }

  async secretAllowances(full: string, fingerprints: Array<string>) {
    const repo = this.repoByFull(full)
    const now = this.now()
    const out = new Map<string, { by: string; reason: string }>()
    for (const f of fingerprints) {
      const b = (repo.secretBypasses ?? []).find(
        (x) => x.fingerprint === f && x.expires > now,
      )
      if (b) {
        out.set(f, { by: b.by, reason: b.reason })
        continue
      }
      const ok = (repo.secretAlerts ?? []).find(
        (x) => x.fingerprint === f && allows(x.resolution),
      )
      if (ok)
        out.set(f, {
          by: ok.resolvedBy ?? '',
          reason: `Resolved as ${ok.resolution}`,
        })
    }
    return out
  }
}
