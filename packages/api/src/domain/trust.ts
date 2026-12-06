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
import type { AppRec } from '../oauth-apps'
import type { ViewRec, ViewScope } from '../saved-views'
import type { Resolution, SecretAlertRec } from '../secret-alerts'
import type { SecretHit } from '../secret-scan'
import type { DependencyScan } from '../dependency-scan'
import type { Principal } from '../auth'
import type { RepoRec, Viewer } from './records'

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
