import type { CheckQuality } from '../quality'
import type { NotificationKind } from './records'
import { patchSetFilesFromGit } from '../patch-set-files'
import { ownersForChange } from '../codeowners'
import { assertUnlocked, parseSubject, presentReactions } from '../reactions'
import type { LockReason, Reaction } from '../reactions'
import { LIMIT_DURATIONS, interactionRefusal } from '../moderation'
import type { LimitDuration, LimitLevel, ReportReason } from '../moderation'
import { changeTitle } from '../lifecycles'
import type { EventRecord } from '../events'
import { assertWithinPaths, touchedFiles } from '../paths'
import { contributionRefusal, serverReceipt } from '../via'
import { rulesReadChangedFiles } from '../policy-builtins'
import {
  canMove,
  changeTarget,
  isTerminal,
  landingStepLifecycle,
  operationLifecycle,
} from '../lifecycles'
import type { OperationState, StepState } from '../lifecycles'
import { createHash } from 'node:crypto'
import { newId } from '../ids'
import { pageSorted } from '../cursor'
import { apiError, errorCatalog } from '../problem'
import type { Pre } from '../registry'
import type { CursorPosition, Page } from '../cursor'
import type { UploadRec } from '../uploads'
import type { Principal } from '../auth'
import type { z } from 'zod'
import type * as S from '../schemas'
import { changeNumber, changeUpdated, iso, recId } from './records'
import type {
  ActorRec,
  Assume,
  ChangeRec,
  CheckRec,
  EvidenceRec,
  FileStat,
  FindingRec,
  GuideRec,
  OperationRec,
  PatchSetRec,
  RepoRec,
  ReviewCommentRec,
  ReviewRec,
  TestCaseRec,
  ViaRec,
  Viewer,
} from './records'
import { DomainIssues } from './issues'
import { changeBlame } from '../provenance'
import { specBranch } from '../speculation'
import type { SpecEntry, SpecInputs } from '../speculation'
import { lineCounts } from '../lines'
import { changeEntries, timelineEntry } from '../timeline'
import {
  presentPatchSet,
  presentReview,
  presentReviewComment,
} from '../change-view'
import { issueRefs } from '../references'
import { fileKey, presentSeen } from '../seen'
import { checkGuide, presentGuide } from '../guides'
import type { GuideBody } from '../guides'
import type { SeenMark } from '../seen'
import { parseEvent } from '../events'
import { PRESENCE_INTERVAL } from '../presence'
import { DEFAULT_LANDING, landingWaits } from '../policy-file'
import type { Landing } from '../policy-file'
import { hasAfterSteps, landingPlan, skipRest } from '../landing'
import type { LandingStepRec } from '../landing'
import { addressThreads, anchorAt, placeThreads } from '../anchors'
import type { Anchor } from '../anchors'
import type { ProvenanceFacts } from './port'

type Entry = z.infer<typeof S.TimelineEntry>

const lockFail = (
  code: 'invalid_state',
  detail: string,
  more?: Record<string, unknown>,
): never => {
  throw apiError(code, detail, more)
}

export abstract class DomainChanges extends DomainIssues {
  /** The open changes queued on a base branch, first in first. */
  private queued(repo: RepoRec, base: string) {
    return [...repo.changes.values()]
      .filter(
        (x) =>
          x.autoMerge?.mode === 'queue' &&
          x.base === base &&
          (x.state === 'open' || x.state === 'draft'),
      )
      .sort((a, b) => a.autoMerge!.at - b.autoMerge!.at || a.number - b.number)
  }

  private specs = new Map<
    string,
    { version: number; entries: Array<SpecEntry> }
  >()

  async speculationInputs(
    full: string,
    base: string,
  ): Promise<SpecInputs | null> {
    const repo = this.repos.get(full) ?? this.byLower(full.toLowerCase())
    if (!repo) return null
    const landing = repo.landing ?? DEFAULT_LANDING
    return {
      enabled: !!repo.queueSpeculation,
      queue: this.queued(repo, base)
        .filter((c) => c.state === 'open')
        .map((c) => ({
          number: c.number,
          branch: c.branch,
          sha: this.head(c).sha,
          tree: this.head(c).tree,
          checks: c.checks.map((k) => ({
            key: k.key,
            name: k.name,
            tree: k.tree,
            state: k.state,
            updated: k.updated,
          })),
        })),
      waitChecks:
        landing.verify === 'after'
          ? []
          : landing.steps.flatMap((s) =>
              'wait_checks' in s ? s.wait_checks : [],
            ),
    }
  }

  async queueSpec(full: string, base: string) {
    return structuredClone(
      this.specs.get(`${full.toLowerCase()}\u0000${base}`) ?? {
        version: 0,
        entries: [],
      },
    )
  }

  async saveQueueSpec(
    full: string,
    base: string,
    entries: Array<SpecEntry>,
    version: number,
    fresh: Array<SpecEntry>,
  ) {
    const key = `${full.toLowerCase()}\u0000${base}`
    const had = this.specs.get(key) ?? { version: 0, entries: [] }
    if (had.version !== version) return false
    this.specs.set(key, {
      version: version + 1,
      entries: structuredClone(entries),
    })
    const repo = this.repos.get(full) ?? this.byLower(full.toLowerCase())
    if (repo)
      for (const e of fresh) {
        const c = repo.changes.get(e.number)
        if (c && e.state === 'built') {
          const event = this.emit(
            repo,
            'change.speculated',
            { id: 'acc_cobaltqueue000000', handle: 'cobalt' },
            { object: 'change', id: c.id, number: c.number },
            ['queue'],
            {
              base,
              branch: specBranch(e.number),
              sha: e.commit,
              ahead: e.ahead,
            },
          )
          this.changeTriggers(repo, c, event, repo.rev)
        }
      }
    return true
  }

  async autoLandCandidate(owner: string, name: string, ref: string) {
    const repo =
      this.repos.get(`${owner}/${name}`) ??
      this.byLower(`${owner}/${name}`.toLowerCase())
    if (!repo) return null
    let c: ChangeRec
    try {
      c = this.getChangeRec(repo, ref, 'internal')
    } catch {
      return null
    }
    // The change's own setting first, then the repository's.
    const by = c.autoMerge?.by ?? repo.autoLand?.by
    if (!by) return null
    if (
      c.autoMerge?.mode === 'queue' &&
      this.queued(repo, c.base)[0]?.number !== c.number
    )
      return null
    if (c.state !== 'open' || c.stackId) return null
    if (this.head(c).kind === 'rebase') return null
    if (hasAfterSteps(repo.landing ?? DEFAULT_LANDING)) return null
    if (rulesReadChangedFiles(repo.customRules ?? [])) return null
    if (
      contributionRefusal(
        repo,
        c.author.handle,
        this.head(c).via?.model ?? null,
        'change',
      )
    )
      return null
    const canWrite =
      this.isMember(repo.owner, by) ||
      repo.collaborators.has(by) ||
      this.teamLevel(repo, by) === 'write'
    if (!canWrite) return null
    if (this.policyState(this.evaluate(repo, c)) !== 'met') return null
    if (
      landingWaits(repo.landing ?? DEFAULT_LANDING, c.checks, this.head(c))
        .length
    )
      return null
    return {
      full: `${repo.owner}/${repo.name}`,
      by,
      base: c.base,
      branch: c.branch,
      sha: this.head(c).sha,
      ...(repo.landing?.trust ? { trust: repo.landing.trust } : {}),
      ...(c.autoMerge ? { explicit: true } : {}),
    }
  }

  async setAutoMerge(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    mode: 'auto' | 'queue' | null,
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const c = this.getChangeRec(repo, ref, p)
    if (mode !== null) {
      if (c.state !== 'open')
        throw apiError(
          'invalid_state',
          c.state === 'draft'
            ? `#${c.number} is a draft: mark it ready first.`
            : `#${c.number} is ${c.state}.`,
        )
      if (c.stackId)
        throw apiError(
          'invalid_state',
          `#${c.number} is in a stack: a stack lands together, with stacks.land.`,
        )
    }
    const next =
      mode === null
        ? null
        : {
            by: p!.handle,
            // Changing between auto and queue keeps the place it had.
            at: c.autoMerge?.mode === mode ? c.autoMerge.at : this.now(),
            mode,
          }
    if (dry) return this.presentChange(repo, { ...c, autoMerge: next }, p)
    this.touchChange(repo, c, () => {
      c.autoMerge = next
      if (next?.mode === 'queue') c.queueLeft = null
    })
    return this.presentChange(repo, c, p)
  }

  async listQueue(owner: string, name: string, base: string, p: Viewer) {
    const repo = this.resolve(owner, name, p)
    return this.queued(repo, base)
      .filter((c) => {
        try {
          this.getChangeRec(repo, String(c.number), p)
          return true
        } catch {
          return false
        }
      })
      .map((c) => ({
        number: c.number,
        title: c.title,
        branch: c.headBranch ?? c.branch,
        author: c.author.handle,
        by: c.autoMerge!.by,
        since: c.autoMerge!.at,
        policy: this.policyState(this.evaluate(repo, c)),
      }))
  }

  async queueHead(owner: string, name: string, ref: string) {
    const repo =
      this.repos.get(`${owner}/${name}`) ??
      this.byLower(`${owner}/${name}`.toLowerCase())
    if (!repo) return null
    let c: ChangeRec
    try {
      c = this.getChangeRec(repo, ref, 'internal')
    } catch {
      return null
    }
    const head = this.queued(repo, c.base)[0] as ChangeRec | undefined
    if (!head) return null
    const by = head.autoMerge!.by
    const canWrite =
      this.isMember(repo.owner, by) ||
      repo.collaborators.has(by) ||
      this.teamLevel(repo, by) === 'write'
    const reqs = this.evaluate(repo, head)
    const failed = [
      ...reqs,
      ...landingWaits(
        repo.landing ?? DEFAULT_LANDING,
        head.checks,
        this.head(head),
      ),
    ].filter((r) => r.state === 'fail')
    return {
      number: head.number,
      base: head.base,
      failed:
        head.state === 'draft'
          ? 'It went back to draft.'
          : !canWrite
            ? `${by}, who queued it, can no longer write here.`
            : failed.length
              ? failed.map((r) => r.detail).join(' ')
              : null,
    }
  }

  async leaveQueue(
    owner: string,
    name: string,
    number: number,
    reason: string,
  ) {
    const repo =
      this.repos.get(`${owner}/${name}`) ??
      this.byLower(`${owner}/${name}`.toLowerCase())
    const c = repo?.changes.get(number)
    if (!repo || !c || c.autoMerge?.mode !== 'queue') return
    this.touchChange(repo, c, () => {
      c.autoMerge = null
      c.queueLeft = { reason, at: this.now() }
    })
  }

  async autoLand(owner: string, name: string, ref: string, sha: string) {
    const ready = await this.autoLandCandidate(owner, name, ref)
    if (!ready || ready.sha !== sha) return false
    const repo = this.repos.get(ready.full)!
    this.viaOverride = serverReceipt('auto-land')
    try {
      this.doLand(
        repo,
        this.getChangeRec(repo, ref, 'internal'),
        this.actorFor(ready.by),
      )
    } finally {
      this.viaOverride = null
    }
    return true
  }

  async addEvidence(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    input: { upload: UploadRec; kind: EvidenceRec['kind']; caption: string },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const c = this.getChangeRec(repo, ref, p)
    const by = this.asActor(p!)
    const rec: EvidenceRec = {
      id: newId('evidence', this.now()),
      kind: input.kind,
      caption: input.caption,
      uploadId: input.upload.id,
      by,
      created: this.now(),
    }
    if (!dry) {
      input.upload.attachedTo = `${repo.owner}/${repo.name}`
      input.upload.attachedRepoId = repo.id
      this.touchChange(repo, c, () => (c.evidence ??= []).push(rec))
      this.changeEvent(repo, c, 'change.updated', by, ['evidence_count'])
    }
    return this.presentEvidence(c, rec, input.upload)
  }

  async listEvidence(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    find: (id: string) => UploadRec | null | Promise<UploadRec | null>,
  ) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    const shown = []
    for (const e of c.evidence ?? []) {
      const u = await find(e.uploadId)
      if (u) shown.push(this.presentEvidence(c, e, u))
    }
    return shown
  }

  protected getChangeRec(
    repo: RepoRec,
    ref: string,
    p: Viewer | 'internal',
  ): ChangeRec {
    const n = /^\d+$/.test(ref) ? Number(ref) : undefined
    let c: ChangeRec | undefined
    if (n !== undefined) c = repo.changes.get(n)
    else if (ref.startsWith('chg_'))
      for (const x of repo.changes.values()) if (x.id === ref) c = x
    if (c && p !== 'internal' && !this.seesChange(repo, c, p)) c = undefined
    if (!c)
      throw apiError(
        'not_found',
        `No change ${ref} in ${repo.owner}/${repo.name}.`,
      )
    return c
  }

  async listChanges(
    owner: string,
    name: string,
    p: Viewer,
    q: {
      state?: string
      author?: string
      label?: string
      branch?: string
      sort: 'updated_at' | 'number'
      desc: boolean
      after: CursorPosition | null
      limit: number
      expand: ReadonlyArray<string>
    },
  ): Promise<Page<Pre>> {
    const repo = this.resolve(owner, name, p)
    const source = q.sort === 'updated_at' ? repo.byUpdated : repo.byNumber
    const keyOf = q.sort === 'updated_at' ? changeUpdated : changeNumber
    const states = q.state && q.state !== 'all' ? q.state.split(',') : null
    const everything = q.state === 'all'
    const page = pageSorted(source.items, keyOf, recId, {
      limit: q.limit,
      stored: 'asc',
      after: q.after,
      desc: q.desc,
      match: (c) =>
        (everything ||
          (states
            ? states.includes(c.state)
            : c.state === 'open' || c.state === 'draft')) &&
        (!q.author || c.author.handle === q.author) &&
        (!q.branch || c.branch === q.branch) &&
        (!q.label || c.labels.includes(q.label)) &&
        this.seesChange(repo, c, p),
    })
    return {
      items: page.items.map((c) => this.shownChange(repo, c, p, q.expand)),
      next: page.next,
    }
  }

  async getChange(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    expand: ReadonlyArray<string> = [],
  ) {
    const repo = this.resolve(owner, name, p)
    return this.shownChange(repo, this.getChangeRec(repo, ref, p), p, expand)
  }

  async changeVersion(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    expand: ReadonlyArray<string> = [],
  ) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    return this.changeKey(repo, c, expand)
  }

  protected changeKey(
    repo: RepoRec,
    c: ChangeRec,
    expand: ReadonlyArray<string> = [],
  ) {
    return `${c.id}.${c.version}.${c.stackId ? this.stackRev(repo, c) : 0}.${repo.openChangeByBranch.get(c.branch)?.id ?? ''}.${repo.version}.${this.accessRevision}${expand.includes('repo') ? `.${repo.rev}` : ''}`
  }

  async provenance(
    owner: string,
    name: string,
    p: Viewer,
    q: { path: string; line: number; change?: number; sha?: string },
  ): Promise<ProvenanceFacts> {
    const repo = this.resolve(owner, name, p)
    let c: ChangeRec | undefined
    let ps: PatchSetRec | undefined
    if (q.change !== undefined) {
      c = this.getChangeRec(repo, String(q.change), p)
      const at = changeBlame(c, q.path, q.line, (code, detail, more) => {
        throw apiError(code as never, detail, more)
      })
      if (at === 'base')
        return { change: null, patch_set: null, via: null, on_base: c.base }
      ps = c.patchSets[at - 1]
    } else if (q.sha) {
      for (const x of repo.changes.values()) {
        const hit = x.patchSets.find((y) => y.sha === q.sha)
        if (hit && (!c || x.state === 'landed')) {
          c = x
          ps = hit
        }
      }
    }
    return {
      change: c
        ? {
            number: c.number,
            title: c.title,
            state: c.state,
            url: `${this.repoUrl(repo)}/changes/${c.number}`,
            html_url: `${this.urls.html}/${repo.owner}/${repo.name}/changes/${c.number}`,
          }
        : null,
      patch_set: ps?.n ?? null,
      via: ps?.via ?? null,
      on_base: null,
    }
  }

  async createChange(
    owner: string,
    name: string,
    p: Viewer,
    body: {
      branch: string
      base?: string
      title?: string
      description?: string
      draft?: boolean
      sha?: string
      message?: string
      addresses?: Array<{ comment: string; note?: string }>
      dry_run?: boolean
      fromFork?: { repo: string; branch: string }
    },
  ) {
    // From a fork, reading this repository is enough: that is how people
    // outside it propose changes.
    const repo = this.resolve(owner, name, p, body.fromFork ? 'read' : 'write')
    const fork = body.fromFork
      ? this.resolve(...(body.fromFork.repo.split('/') as [string, string]), p)
      : null
    this.assertMayContribute(repo, p!, 'change')
    this.assertMayTouch(repo, p, body.branch, [])
    const by = this.asActor(p!)
    const via = this.viaOf(p!)
    const real = await this.branchFiles(
      repo,
      body.branch,
      body.base ?? repo.defaultBranch,
      body.sha,
    )
    const sha = real?.sha ?? body.sha ?? this.fakeSha(repo, body.branch)
    const existing = repo.openChangeByBranch.get(body.branch)
    const fail = (code: string, detail: string, more?: object) => {
      throw apiError(code as never, detail, more)
    }
    if (body.addresses?.length)
      addressThreads(
        existing?.comments ?? [],
        body.addresses,
        existing ? this.head(existing).n + 1 : 1,
        by,
        this.now(),
        fail,
        '/body/addresses',
        false,
      )
    if (existing) {
      if (this.head(existing).sha === sha)
        return {
          change: this.presentChange(repo, existing, p),
          outcome: 'unchanged' as const,
        }
      assertWithinPaths(touchedFiles(this.head(existing)), p!.paths)
      if (body.dry_run) {
        const prev = this.head(existing)
        const preview = {
          ...existing,
          patchSets: [
            ...existing.patchSets,
            {
              ...prev,
              n: prev.n + 1,
              sha,
              tree: sha.slice(0, 7),
              kind: 'update' as const,
              note: 'Updated from branch',
              author: by,
              created: this.now(),
              files: Object.fromEntries(
                Object.entries(prev.files).map(([path, f]) => [
                  path,
                  { ...f, hash: `${f.hash.slice(0, 4)}${prev.n + 1}` },
                ]),
              ),
            },
          ],
          reviews: existing.reviews.map((r) => ({ ...r, carries: false })),
          latest: undefined,
          policyMemo: undefined,
          updated: Math.max(this.now(), existing.updated + 1),
          version: existing.version + 1,
        }
        return {
          change: this.presentChange(repo, preview, p),
          outcome: 'patch_set_added' as const,
        }
      }
      this.pushPatchSet(repo, existing, by, {
        sha,
        kind: 'update',
        note: 'Updated from branch',
        via,
        addresses: body.addresses,
        ...(real ? { files: real.files } : {}),
      })
      this.askOwners(repo, existing)
      return {
        change: this.presentChange(repo, existing, p),
        outcome: 'patch_set_added' as const,
      }
    }
    const at = this.now()
    const number = repo.nextNumber
    const c: ChangeRec = {
      id: newId('change', at),
      number,
      title: changeTitle(
        body.title,
        body.message ?? real?.message,
        body.branch,
      ),
      description: body.description ?? '',
      state: body.draft ? 'draft' : 'open',
      author: by,
      base: body.base ?? repo.defaultBranch,
      branch: body.branch,
      ...(fork && body.fromFork
        ? {
            headRepo: fork.id,
            headRepoName: `${fork.owner}/${fork.name}`,
            headBranch: body.fromFork.branch,
            ...(!this.canWrite(repo, p) &&
            ![...repo.changes.values()].some(
              (x) => x.state === 'landed' && x.author.handle === p!.handle,
            )
              ? { firstTime: true }
              : {}),
          }
        : {}),
      patchSets: [],
      reviews: [],
      findings: [],
      checks: [],
      stackId: null,
      labels: [],
      mirrors: [],
      created: at,
      updated: at,
      landed: null,
      version: 1,
    }
    c.patchSets.push({
      n: 1,
      sha,
      tree: sha.slice(0, 7),
      note: 'Initial version',
      author: by,
      created: at,
      // What git says the branch changes; nothing when git cannot say.
      files: real?.files ?? {},
      kind: 'initial',
      via,
    })
    assertWithinPaths(touchedFiles(c.patchSets[0]), p!.paths)
    this.assertMayTouch(repo, p, c.branch, touchedFiles(c.patchSets[0]))
    if (body.dry_run)
      return {
        change: this.presentChange(repo, c, p),
        outcome: 'created' as const,
      }
    repo.nextNumber++
    this.seedChange(repo, c)
    this.askOwners(repo, c)
    this.changeEvent(repo, c, 'change.opened', by, ['state'])
    return {
      change: this.presentChange(repo, c, p),
      outcome: 'created' as const,
    }
  }

  protected shaCounter = 0

  /** Whether a subject names something here: an issue, a change, or a comment on one. */
  protected subjectOf(repo: RepoRec, subject: string, p: Viewer) {
    const s = parseSubject(subject)
    const missing = () =>
      apiError('not_found', `Nothing here is ${subject}.`, {
        hint: 'Name issue:N, change:N, or issue:N/comment:ID or change:N/comment:ID.',
      })
    if (!s) throw missing()
    if (s.kind === 'issue') {
      const i = repo.issues.get(s.number)
      if (!i) throw missing()
      if (s.comment && !(i.comments ?? []).some((x) => x.id === s.comment))
        throw missing()
      return { s, lock: i.locked }
    }
    const c = repo.changes.get(s.number)
    if (!c || !this.seesChange(repo, c, p)) throw missing()
    if (s.comment && !(c.comments ?? []).some((x) => x.id === s.comment))
      throw missing()
    return { s, lock: c.locked }
  }

  async listReactions(owner: string, name: string, subject: string, p: Viewer) {
    const repo = this.resolve(owner, name, p)
    this.subjectOf(repo, subject, p)
    return presentReactions(
      subject,
      repo.reactions?.get(subject) ?? [],
      p?.handle ?? null,
    )
  }

  async react(
    owner: string,
    name: string,
    subject: string,
    reaction: Reaction,
    on: boolean,
    p: Principal,
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p)
    const { lock } = this.subjectOf(repo, subject, p)
    assertUnlocked(lockFail, lock, this.canWrite(repo, p), subject)
    const rows = repo.reactions?.get(subject) ?? []
    const has = rows.some(
      (r) => r.reaction === reaction && r.handle === p.handle,
    )
    const next = on
      ? has
        ? rows
        : [...rows, { reaction, handle: p.handle }]
      : rows.filter((r) => !(r.reaction === reaction && r.handle === p.handle))
    if (!dry && next !== rows) {
      repo.reactions ??= new Map()
      repo.reactions.set(subject, next)
      repo.issueRev++
      repo.changeRev++
    }
    return presentReactions(subject, next, p.handle)
  }

  async interactionRefusal(owner: string, name: string, p: Principal) {
    const repo = this.resolve(owner, name, p)
    const acct = this.accounts.get(repo.owner)
    const me = this.accounts.get(p.handle)
    return interactionRefusal({
      repo: `${repo.owner}/${repo.name}`,
      owner: repo.owner,
      canWrite: this.canWrite(repo, p),
      blocked: acct?.blocked?.has(p.handle.toLowerCase()) ?? false,
      limit: repo.interactionLimit,
      now: this.now(),
      accountCreated: me?.created ?? null,
      contributed: [...repo.changes.values()].some(
        (c) => c.state === 'landed' && c.author.handle === p.handle,
      ),
    })
  }

  async setInteractionLimit(
    owner: string,
    name: string,
    p: Principal,
    limit: { level: LimitLevel; duration: LimitDuration } | null,
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    this.assertAdmin(repo, p)
    const next = limit
      ? {
          level: limit.level,
          expires: this.now() + LIMIT_DURATIONS[limit.duration],
          by: p.handle,
        }
      : undefined
    if (dry) return this.presentRepo({ ...repo, interactionLimit: next })
    repo.interactionLimit = next
    repo.version++
    this.emit(
      repo,
      'repo.updated',
      this.asActor(p),
      { object: 'repo', id: repo.id, number: null },
      ['interaction_limit'],
      null,
    )
    return this.presentRepo(repo)
  }

  /** The account whose blocks `p` may manage: their own, or one they administer. */
  private blockingAccount(account: string, p: Principal) {
    const a = this.accounts.get(account)
    if (!a) throw apiError('not_found', `No account ${account}.`)
    const role = a.handle === p.handle ? 'owner' : a.members.get(p.handle)
    if (role !== 'owner' && role !== 'admin')
      throw apiError(
        'forbidden',
        `Only ${account} or its owners and admins manage its blocks.`,
      )
    return a
  }

  async listBlocks(account: string, p: Principal) {
    const a = this.blockingAccount(account, p)
    return [...(a.blocked ?? [])].map(([handle, b]) => ({
      object: 'block' as const,
      account: a.handle,
      handle,
      by: b.by,
      created_at: new Date(b.at).toISOString(),
    }))
  }

  async setBlock(
    account: string,
    handle: string,
    p: Principal,
    on: boolean,
    dry: boolean,
  ) {
    const a = this.blockingAccount(account, p)
    const h = handle.toLowerCase()
    if (on && this.accounts.get(h)?.kind !== 'person')
      throw apiError('not_found', `No person ${handle}.`)
    if (on && (h === a.handle || a.members.has(h)))
      throw apiError(
        'invalid_request',
        `${handle} belongs to ${a.handle}; they cannot be blocked from it.`,
      )
    if (dry) return
    a.blocked ??= new Map()
    if (on) {
      if (!a.blocked.has(h)) a.blocked.set(h, { by: p.handle, at: this.now() })
    } else a.blocked.delete(h)
    this.accessRevision++
  }

  private presentReport(
    repo: RepoRec,
    r: NonNullable<RepoRec['reports']>[number],
  ) {
    return {
      object: 'report' as const,
      id: r.id,
      repo: `${repo.owner}/${repo.name}`,
      subject: r.subject,
      reason: r.reason,
      note: r.note,
      by: r.by,
      state: r.state,
      resolved_by: r.resolvedBy,
      created_at: new Date(r.at).toISOString(),
    }
  }

  async createReport(
    owner: string,
    name: string,
    p: Principal,
    body: { subject: string; reason: ReportReason; note: string },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p)
    this.subjectOf(repo, body.subject, p)
    const at = this.now()
    const r = {
      id: newId('report', at),
      subject: body.subject,
      reason: body.reason,
      note: body.note,
      by: p.handle,
      state: 'open' as const,
      resolvedBy: null,
      at,
    }
    if (!dry) {
      repo.reports = [...(repo.reports ?? []), r]
      const full = `${repo.owner}/${repo.name}`
      for (const h of repo.maintainers)
        if (h !== p.handle)
          this.notify(h, {
            kind: 'mention',
            title: `${p.handle} reported ${body.subject} in ${full} as ${body.reason}`,
            repo: full,
            path: `/${full}/settings?section=moderation`,
          })
    }
    return this.presentReport(repo, r)
  }

  async listReports(
    owner: string,
    name: string,
    p: Principal,
    state: 'open' | 'resolved' | 'dismissed' | 'all',
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    this.assertAdmin(repo, p)
    return (repo.reports ?? [])
      .filter((r) => state === 'all' || r.state === state)
      .sort((a, b) => b.at - a.at)
      .map((r) => this.presentReport(repo, r))
  }

  async resolveReport(
    owner: string,
    name: string,
    id: string,
    p: Principal,
    state: 'resolved' | 'dismissed',
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    this.assertAdmin(repo, p)
    const r = (repo.reports ?? []).find((x) => x.id === id)
    if (!r) throw apiError('not_found', `No report ${id}.`)
    if (dry)
      return this.presentReport(repo, { ...r, state, resolvedBy: p.handle })
    r.state = state
    r.resolvedBy = p.handle
    return this.presentReport(repo, r)
  }

  async setLock(
    owner: string,
    name: string,
    kind: 'issue' | 'change',
    number: number,
    p: Principal,
    reason: LockReason | null,
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    this.assertAdmin(repo, p)
    const target =
      kind === 'issue' ? repo.issues.get(number) : repo.changes.get(number)
    if (!target) throw apiError('not_found', `No ${kind} #${number} here.`)
    if ((target.locked?.reason ?? null) === reason) return
    if (dry) return
    if (reason) target.locked = { reason, by: p.handle, at: this.now() }
    else delete target.locked
    target.version++
    if (kind === 'issue') repo.issueRev++
    else repo.changeRev++
    this.emit(
      repo,
      `${kind}.${reason ? 'locked' : 'unlocked'}`,
      this.asActor(p),
      { object: kind, id: target.id, number },
      ['locked'],
      reason ? { reason } : null,
    )
  }

  abstract notify(
    handle: string,
    n: {
      kind: NotificationKind
      title: string
      repo: string | null
      path: string
    },
  ): unknown

  /**
   * Ask the code owners of what the change touches to review it, once each:
   * people the repository's CODEOWNERS names, teams expanded.
   */
  protected askOwners(repo: RepoRec, c: ChangeRec) {
    const { reviewers } = ownersForChange(
      repo.codeowners,
      touchedFiles(this.head(c)),
      c.author.handle,
    )
    const had = new Set((c.requested ?? []).map((a) => a.handle))
    const added = reviewers.filter(
      (h) => !had.has(h) && this.accounts.get(h)?.kind === 'person',
    )
    if (!added.length) return
    c.requested = [
      ...(c.requested ?? []),
      ...added.map((h) => this.actorFor(h)),
    ]
    const full = `${repo.owner}/${repo.name}`
    for (const h of added)
      this.notify(h, {
        kind: 'review',
        title: `${c.author.handle} asks for your review on #${c.number} ${c.title}: you own files it changes`,
        repo: full,
        path: `/${full}/changes?n=${c.number}`,
      })
  }

  /** The branch's head (or `sha`) and the files it changes from `base`, from git. */
  protected async branchFiles(
    repo: RepoRec,
    branch: string,
    base: string,
    sha: string | undefined,
  ): Promise<{
    sha: string
    files: Record<string, FileStat>
    message: string | undefined
  } | null> {
    const full = `${repo.owner}/${repo.name}`
    try {
      const head = sha ?? (await this.svc.git.head?.(full, branch))
      if (!head) return null
      const [d, commit] = await Promise.all([
        this.svc.git.diff(full, head, base),
        this.svc.git.commit(full, head).catch(() => null),
      ])
      return {
        sha: head,
        message: commit?.message,
        files: Object.fromEntries(
          d.files
            .slice(0, 1000)
            .map((f) => [
              f.path,
              { hash: head.slice(0, 6), add: f.additions, del: f.deletions },
            ]),
        ),
      }
    } catch {
      return null
    }
  }

  protected fakeSha(repo: RepoRec, branch: string) {
    return createHash('sha1')
      .update(`${repo.id}/${branch}/${this.now()}/${this.shaCounter++}`)
      .digest('hex')
  }

  protected pushPatchSet(
    repo: RepoRec,
    c: ChangeRec,
    by: ActorRec,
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
    const prev = this.head(c)
    let addressed: ReturnType<typeof addressThreads> = []
    const tree =
      ps.tree ?? (ps.kind === 'rebase' ? prev.tree : ps.sha.slice(0, 7))
    this.touchChange(repo, c, () => {
      c.patchSets.push({
        n: prev.n + 1,
        sha: ps.sha,
        tree,
        note: ps.note,
        author: by,
        created: this.now(),
        files: ps.files
          ? ps.files
          : ps.kind === 'rebase'
            ? prev.files
            : Object.fromEntries(
                Object.entries(prev.files).map(([path, f]) => [
                  path,
                  { ...f, hash: `${f.hash.slice(0, 4)}${prev.n + 1}` },
                ]),
              ),
        kind: ps.kind,
        ...(ps.via ? { via: ps.via } : {}),
        ...(ps.contents
          ? { contents: ps.contents }
          : ps.kind === 'rebase' && prev.contents
            ? { contents: prev.contents }
            : {}),
      })
      if (ps.kind === 'update') for (const r of c.reviews) r.carries = false
      if (placeThreads(c.comments ?? [], c.patchSets, this.head(c)))
        c.commentRev = (c.commentRev ?? 0) + 1
      if (ps.addresses?.length) {
        addressed = addressThreads(
          c.comments ?? [],
          ps.addresses,
          this.head(c).n,
          by,
          this.now(),
          (code, detail) => {
            throw apiError(code as never, detail)
          },
          '/body/addresses',
          true,
        )
        c.commentRev = (c.commentRev ?? 0) + 1
      }
    })
    this.changeEvent(
      repo,
      c,
      'change.updated',
      by,
      [
        'head.patch_set',
        'policy.state',
        'checks.state',
        ...(addressed.length ? ['comments.addressed'] : []),
      ],
      addressed.length ? { addressed } : undefined,
    )
  }
  async updateChange(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    body: { title?: string; description?: string; labels?: Array<string> },
    ifMatch: string | null,
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const c = this.getChangeRec(repo, ref, p)
    this.assertMatch(ifMatch, `${c.id}.${c.version}`, () =>
      this.presentChange(repo, c, p),
    )
    const same =
      (body.title === undefined || body.title === c.title) &&
      (body.description === undefined || body.description === c.description) &&
      (body.labels === undefined ||
        JSON.stringify(body.labels) === JSON.stringify(c.labels))
    if (same) return this.presentChange(repo, c, p)
    if (!dry) {
      const by = this.asActor(p!)
      const changed = Object.keys(body)
      this.touchChange(repo, c, () => {
        if (body.title !== undefined) c.title = body.title
        if (body.description !== undefined) c.description = body.description
        if (body.labels !== undefined) c.labels = body.labels
      })
      this.changeEvent(repo, c, 'change.updated', by, changed)
    }
    const shown = dry
      ? {
          ...c,
          title: body.title ?? c.title,
          description: body.description ?? c.description,
          labels: body.labels ?? c.labels,
        }
      : c
    return this.presentChange(repo, shown, p)
  }

  async listPatchSets(owner: string, name: string, ref: string, p: Viewer) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    return c.patchSets.map((ps) => this.presentPatchSet(repo, c, ps))
  }

  protected presentPatchSet(repo: RepoRec, c: ChangeRec, ps: PatchSetRec) {
    return presentPatchSet(this.repoUrl(repo), c, ps)
  }

  async getPatchSet(
    owner: string,
    name: string,
    ref: string,
    n: number,
    p: Viewer,
  ) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    const ps = c.patchSets[n - 1] as (typeof c.patchSets)[number] | undefined
    if (!ps)
      throw apiError('not_found', `Change #${c.number} has no patch set ${n}.`)
    return this.presentPatchSet(repo, c, ps)
  }

  async addPatchSet(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    body: {
      sha?: string
      kind: 'update' | 'rebase'
      note?: string
      files?: Record<string, string | null>
      addresses?: Array<{ comment: string; note?: string }>
    },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    this.assertMayContribute(repo, p!, 'change')
    const c = this.getChangeRec(repo, ref, p)
    if (c.state === 'landed' || c.state === 'abandoned')
      throw apiError('invalid_state', `Change #${c.number} is ${c.state}.`)
    const authorRefused = contributionRefusal(
      repo,
      c.author.handle,
      null,
      'change',
    )
    if (authorRefused) throw apiError(authorRefused.code, authorRefused.detail)
    const addresses = body.addresses ?? []
    if (addresses.length)
      addressThreads(
        c.comments ?? [],
        addresses,
        this.head(c).n + 1,
        this.asActor(p!),
        this.now(),
        (code, detail, more) => {
          throw apiError(code as never, detail, more)
        },
        '/body/addresses',
        false,
      )
    if (body.files) return this.patchSetFromFiles(repo, c, p!, body, dry)
    assertWithinPaths(touchedFiles(this.head(c)), p!.paths)
    if (!body.sha)
      throw apiError('invalid_request', 'Send `sha`, or `files`.', {
        errors: [
          {
            pointer: '/body/sha',
            code: 'required',
            message:
              'A patch set is a commit (`sha`) or edited files (`files`).',
          },
        ],
      })
    const sha = body.sha
    if (dry) {
      const prev = this.head(c)
      const preview = {
        ...prev,
        n: prev.n + 1,
        sha,
        tree: body.kind === 'rebase' ? prev.tree : sha.slice(0, 7),
        kind: body.kind,
        note: body.note ?? (body.kind === 'rebase' ? 'Rebased' : 'Updated'),
        author: this.asActor(p!),
        created: this.now(),
      }
      return this.presentPatchSet(repo, c, preview)
    }
    this.pushPatchSet(repo, c, this.asActor(p!), {
      sha,
      kind: body.kind,
      note: body.note ?? (body.kind === 'rebase' ? 'Rebased' : 'Updated'),
      via: this.viaOf(p!),
      addresses: body.addresses,
    })
    return this.presentPatchSet(repo, c, this.head(c))
  }

  protected patchSetFromFiles(
    repo: RepoRec,
    c: ChangeRec,
    p: Principal,
    body: {
      note?: string
      files?: Record<string, string | null>
      addresses?: Array<{ comment: string; note?: string }>
    },
    dry: boolean,
  ) {
    const prev = this.head(c)
    if (!prev.contents)
      throw apiError(
        'invalid_state',
        `Change #${c.number} came without its files, so it cannot be edited here. Push a commit instead.`,
      )
    for (const [k, path] of Object.keys(body.files!).entries())
      if (!(path in prev.contents))
        throw apiError('invalid_request', `${path} is not in this change.`, {
          errors: [
            {
              pointer: `/body/files/${k}`,
              code: 'not_in_change',
              message: `Only files the change touches can be edited here; ${path} is not one.`,
            },
          ],
        })
    const contents = { ...prev.contents, ...body.files }
    assertWithinPaths(touchedFiles({ files: prev.files, contents }), p.paths)
    this.assertMayTouch(
      repo,
      p,
      c.branch,
      touchedFiles({ files: prev.files, contents }),
    )
    const sha = createHash('sha1')
      .update(
        JSON.stringify(
          Object.entries(contents).sort(([a], [b]) => (a < b ? -1 : 1)),
        ),
      )
      .digest('hex')
    const onBase = c.baseFiles ?? {}
    const files: Record<string, FileStat> = {}
    for (const [path, text] of Object.entries(contents)) {
      const { add, del } = lineCounts(onBase[path] ?? null, text)
      files[path] = {
        hash: createHash('sha1')
          .update(text ?? '')
          .digest('hex')
          .slice(0, 8),
        add,
        del,
      }
    }
    const ps = {
      sha,
      kind: 'update' as const,
      note: body.note ?? 'Edited in the browser',
      files,
      contents,
      via: this.viaOf(p),
      addresses: body.addresses,
    }
    if (dry)
      return this.presentPatchSet(repo, c, {
        ...prev,
        ...ps,
        n: prev.n + 1,
        tree: sha.slice(0, 7),
        author: this.asActor(p),
        created: this.now(),
      })
    this.pushPatchSet(repo, c, this.asActor(p), ps)
    return this.presentPatchSet(repo, c, this.head(c))
  }

  async getPatchSetFiles(
    owner: string,
    name: string,
    ref: string,
    n: number,
    p: Viewer,
  ): Promise<z.infer<typeof S.PatchSetFiles>> {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    const ps = c.patchSets[n - 1] as (typeof c.patchSets)[number] | undefined
    if (!ps)
      throw apiError('not_found', `Change #${c.number} has no patch set ${n}.`)
    if (!ps.contents) {
      const fromGit = await patchSetFilesFromGit(
        this.svc.git,
        `${repo.owner}/${repo.name}`,
        ps.sha,
        c.base,
      )
      if (fromGit)
        return {
          object: 'patch_set_files',
          change: c.number,
          patch_set: ps.n,
          available: true,
          files: fromGit,
        }
    }
    const base = c.baseFiles ?? {}
    return {
      object: 'patch_set_files',
      change: c.number,
      patch_set: ps.n,
      available: !!ps.contents,
      files: ps.contents
        ? Object.entries(ps.contents)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([path, content]) => ({
              path,
              base: base[path] ?? null,
              content,
            }))
        : [],
    }
  }

  async comparePatchSets(
    owner: string,
    name: string,
    ref: string,
    from: number,
    to: number,
    p: Viewer,
  ): Promise<z.infer<typeof S.PatchSetComparison>> {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    const a = c.patchSets[from - 1] as (typeof c.patchSets)[number] | undefined
    const b = c.patchSets[to - 1] as (typeof c.patchSets)[number] | undefined
    if (!a || !b)
      throw apiError(
        'not_found',
        `Change #${c.number} has ${c.patchSets.length} patch sets.`,
      )
    const files: z.infer<typeof S.PatchSetComparison>['files'] = []
    let unchanged = 0
    for (const path of new Set([
      ...Object.keys(a.files),
      ...Object.keys(b.files),
    ])) {
      const x = a.files[path] as (typeof a.files)[string] | undefined
      const y = b.files[path] as (typeof b.files)[string] | undefined
      if (x && y && x.hash === y.hash) unchanged++
      else
        files.push({
          path,
          status: !x ? 'added' : !y ? 'removed' : 'modified',
          additions:
            Math.max(0, (y?.add ?? 0) - (x?.add ?? 0)) || (y && !x ? y.add : 0),
          deletions:
            Math.max(0, (y?.del ?? 0) - (x?.del ?? 0)) || (x && !y ? x.del : 0),
        })
    }
    return {
      object: 'patch_set_comparison',
      change: c.number,
      from,
      to,
      files,
      unchanged_files: unchanged,
    }
  }

  async review(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    body: { state: ReviewRec['state']; body?: string; patch_set?: number },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const c = this.getChangeRec(repo, ref, p)
    const by = this.asActor(p!)
    if (c.state !== 'open' && c.state !== 'draft')
      throw apiError('invalid_state', `Change #${c.number} is ${c.state}.`)
    if (body.state === 'approved' && c.author.handle === by.handle)
      throw apiError('forbidden', 'You cannot approve your own change.', {
        hint: 'Ask someone else to review it.',
      })
    const patchSet = body.patch_set ?? this.head(c).n
    if (patchSet < 1 || patchSet > c.patchSets.length)
      throw apiError(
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
    const review: ReviewRec = {
      id: newId('review', this.now()),
      actor: by,
      state: body.state,
      patchSet,
      carries: patchSet === this.head(c).n,
      body: body.body ?? '',
      created: this.now(),
      via: this.viaOf(p!),
    }
    if (!dry) {
      this.touchChange(repo, c, () => c.reviews.push(review))
      this.changeEvent(repo, c, 'change.reviewed', by, [
        'reviewers',
        'policy.state',
      ])
    }
    return this.presentReview(review)
  }

  protected presentReview(r: ReviewRec) {
    return presentReview(r)
  }

  async listFindings(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    state?: string,
  ) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    return c.findings
      .filter((f) => !state || state === 'all' || f.state === state)
      .map((f) => this.presentFinding(repo, c, f))
  }

  async raiseFinding(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    body: {
      severity: FindingRec['severity']
      file: string
      line: number
      title: string
      body?: string
      suggestion?: FindingRec['suggestion']
      prompt?: string
      category?: FindingRec['category']
      rule?: string
      tool?: string
    },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const c = this.getChangeRec(repo, ref, p)
    if (c.state !== 'open' && c.state !== 'draft')
      throw apiError('invalid_state', `Change #${c.number} is ${c.state}.`)
    const head = this.head(c)
    const known =
      body.file in head.files || (head.contents && body.file in head.contents)
    if (!known)
      throw apiError(
        'invalid_request',
        `${body.file} is not in patch set ${head.n} of #${c.number}.`,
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
    const by = this.asActor(p!)
    const at = this.now()
    const n =
      Math.max(
        0,
        ...c.findings.map((f) => Number(/^F-(\d+)$/.exec(f.label)?.[1] ?? 0)),
      ) + 1
    const f: FindingRec = {
      id: newId('finding', at),
      label: `F-${n}`,
      by: by.handle,
      severity: body.severity,
      state: 'open',
      reason: null,
      file: body.file,
      line: body.line,
      title: body.title,
      body: body.body ?? '',
      patchSet: head.n,
      created: at,
      ...(body.suggestion ? { suggestion: body.suggestion } : {}),
      ...(body.prompt ? { prompt: body.prompt } : {}),
      ...(body.category ? { category: body.category } : {}),
      ...(body.rule ? { rule: body.rule } : {}),
      ...(body.tool ? { tool: body.tool } : {}),
      via: this.viaOf(p!),
    }
    if (!dry) {
      this.touchChange(repo, c, () => c.findings.push(f))
      this.changeEvent(repo, c, 'finding.raised', by, [
        'findings',
        'policy.state',
      ])
    }
    return this.presentFinding(repo, c, f)
  }

  async setFinding(
    owner: string,
    name: string,
    ref: string,
    findingId: string,
    p: Viewer,
    to: 'resolved' | 'dismissed',
    reason: string | null,
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const c = this.getChangeRec(repo, ref, p)
    const f = c.findings.find(
      (x) => x.id === findingId || x.label === findingId,
    )
    if (!f)
      throw apiError('not_found', `No finding ${findingId} on #${c.number}.`)
    if (to === 'dismissed' && !reason)
      throw apiError('invalid_request', 'Dismissing needs a reason.', {
        errors: [
          {
            pointer: '/body/reason',
            code: 'required',
            message: 'Say why it is dismissed.',
          },
        ],
      })
    if (!dry && f.state !== to) {
      this.touchChange(repo, c, () => {
        f.state = to
        f.reason = reason
      })
      this.changeEvent(repo, c, 'finding.resolved', this.asActor(p!), [
        'findings',
        'policy.state',
      ])
    }
    if (dry && f.state !== to)
      return this.presentFinding(repo, c, { ...f, state: to, reason })
    return this.presentFinding(repo, c, f)
  }

  async reportCheck(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    body: {
      key: string
      state: CheckRec['state']
      tree: string
      name?: string
      details_url?: string
      cases?: Array<TestCaseRec>
      quality?: CheckQuality
    },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const c = this.getChangeRec(repo, ref, p)
    const found = c.checks.find(
      (k) => k.key === body.key && k.tree === body.tree,
    )
    let outcome: 'created' | 'updated' | 'unchanged' = 'created'
    let rec = found
    if (found) {
      const nextDetails = body.details_url ?? found.detailsUrl
      outcome =
        found.state === body.state &&
        nextDetails === found.detailsUrl &&
        (body.cases === undefined ||
          JSON.stringify(body.cases) === JSON.stringify(found.cases)) &&
        (body.quality === undefined ||
          JSON.stringify(body.quality) === JSON.stringify(found.quality))
          ? 'unchanged'
          : 'updated'
    }
    if (!dry && outcome !== 'unchanged') {
      this.touchChange(repo, c, () => {
        if (found) {
          found.state = body.state
          found.detailsUrl = body.details_url ?? found.detailsUrl
          if (body.cases) found.cases = body.cases
          if (body.quality) found.quality = body.quality
          found.updated = this.now()
        } else {
          rec = {
            id: newId('check', this.now()),
            key: body.key,
            name: body.name ?? body.key,
            state: body.state,
            tree: body.tree,
            detailsUrl: body.details_url ?? null,
            created: this.now(),
            updated: this.now(),
            ...(body.cases ? { cases: body.cases } : {}),
            ...(body.quality ? { quality: body.quality } : {}),
          }
          c.checks.push(rec)
        }
      })
      this.changeEvent(
        repo,
        c,
        body.state === 'fail' ? 'ci.failed' : 'check.reported',
        this.asActor(p!),
        ['checks', 'policy.state'],
      )
    }
    const out =
      dry && found
        ? {
            ...found,
            state: body.state,
            detailsUrl: body.details_url ?? found.detailsUrl,
            updated: this.now(),
          }
        : (rec ?? {
            id: newId('check', this.now()),
            key: body.key,
            name: body.name ?? body.key,
            state: body.state,
            tree: body.tree,
            detailsUrl: body.details_url ?? null,
            created: this.now(),
            updated: this.now(),
          })
    return { check: this.presentCheck(out), outcome }
  }

  async listChecks(owner: string, name: string, ref: string, p: Viewer) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    return c.checks.map((k) => this.presentCheck(k))
  }

  async policy(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    assume?: Assume,
  ): Promise<z.infer<typeof S.PolicyEvaluation>> {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    const reqs = this.evaluate(repo, c, assume)
    const assumed: Array<string> = []
    for (const h of assume?.approve ?? []) assumed.push(`approve:${h}`)
    for (const [k, v] of Object.entries(assume?.checks ?? {}))
      assumed.push(`check:${k}=${v}`)
    for (const l of assume?.resolve ?? []) assumed.push(`resolve:${l}`)
    return {
      object: 'policy_evaluation',
      change: c.number,
      tree: this.head(c).tree,
      state: this.policyState(reqs),
      requirements: reqs,
      assumed,
    }
  }

  async transition(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    action: 'ready' | 'abandon' | 'restore',
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const c = this.getChangeRec(repo, ref, p)
    if (!p!.scopes.has('pulls:write'))
      throw apiError('insufficient_scope', 'This needs pulls:write.', {
        extra: {
          required_scopes: ['pulls:write'],
          token_scopes: [...p!.scopes],
        },
      })
    const next = changeTarget(action, c)
    if (!next)
      throw apiError(
        'invalid_state',
        `Change #${c.number} is ${c.state}; it cannot be ${action === 'ready' ? 'marked ready' : action === 'abandon' ? 'abandoned' : 'restored'}.`,
      )
    if (action === 'restore') {
      const branchOwner = repo.openChangeByBranch.get(c.branch)
      if (branchOwner && branchOwner !== c)
        throw apiError(
          'invalid_state',
          `#${branchOwner.number} already owns branch ${c.branch}.`,
          {
            hint: 'Land or abandon that change before restoring this one.',
          },
        )
    }
    if (dry) return this.presentChange(repo, { ...c, state: next }, p)
    this.touchChange(repo, c, () => {
      c.abandonedFrom =
        next === 'abandoned' && (c.state === 'draft' || c.state === 'open')
          ? c.state
          : undefined
      c.state = next
    })
    this.changeEvent(
      repo,
      c,
      action === 'abandon' ? 'change.abandoned' : 'change.updated',
      this.asActor(p!),
      ['state'],
    )
    return this.presentChange(repo, c, p)
  }

  async land(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    body: { expected_tree: string },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const c = this.getChangeRec(repo, ref, p)
    this.checkLandable(repo, c, p!, body.expected_tree)
    const landing = repo.landing ?? DEFAULT_LANDING
    if (hasAfterSteps(landing)) {
      const op = this.landingOp(repo, 'change.land', [c.number], landing, {
        object: 'change',
        id: c.id,
        url: `${this.repoUrl(repo)}/changes/${c.number}`,
      })
      if (dry) return { operation: this.presentOp(op) }
      this.operations.set(op.id, op)
      this.runPlan(repo, op, { [String(c.number)]: body.expected_tree }, p!)
      return { operation: this.presentOp(op) }
    }
    if (!dry) this.doLand(repo, c, this.asActor(p!))
    else
      return this.presentChange(
        repo,
        { ...c, state: 'landed', landed: this.now() },
        p,
      )
    return this.presentChange(repo, c, p)
  }

  protected landingOp(
    repo: RepoRec,
    kind: string,
    numbers: ReadonlyArray<number>,
    landing: Landing,
    result: OperationRec['result'],
  ): OperationRec & { pending: OperationRec['result'] } {
    const steps = landingPlan(numbers, landing)
    return {
      id: newId('operation', this.now()),
      kind,
      repoId: repo.id,
      state: 'queued',
      done: 0,
      total: steps.length,
      result: null,
      pending: result,
      error: null,
      created: this.now(),
      finished: null,
      steps,
    }
  }

  protected runPlan(
    repo: RepoRec,
    op: OperationRec & { pending: OperationRec['result'] },
    trees: Record<string, string>,
    p: Principal,
  ) {
    const by = this.asActor(p)
    const steps = op.steps!
    const end = () => {
      op.finished = this.now()
      this.emit(
        repo,
        'operation.finished',
        by,
        { object: 'operation', id: op.id, number: null },
        ['state'],
        null,
      )
    }
    const move = (to: OperationState) => {
      if (!canMove(operationLifecycle, op.state, to)) return false
      op.state = to
      return true
    }
    const stepTo = (s: LandingStepRec, to: StepState) => {
      if (!canMove(landingStepLifecycle, s.state, to))
        throw new Error(`A landing step cannot go from ${s.state} to ${to}.`)
      s.state = to
    }
    const step = async (i: number) => {
      if (isTerminal(operationLifecycle, op.state)) return
      if (op.state === 'queued') move('running')
      if (i >= steps.length) {
        if (!move('succeeded')) return
        op.result = op.pending
        return end()
      }
      const s = steps[i]
      if (s.state !== 'pending') return
      stepTo(s, 'running')
      try {
        if (s.kind === 'land') {
          const c = repo.changes.get(Number(s.target))!
          this.checkLandable(repo, c, p, trees[s.target])
          this.doLand(repo, c, by)
          s.detail = `Landed as ${this.head(c).sha.slice(0, 7)}.`
        } else s.detail = await this.runLandingStep(repo, s, p)
        stepTo(s, 'succeeded')
        s.finished = this.now()
        op.done = i + 1
        setTimeout(() => void step(i + 1), this.stepDelayMs)
      } catch (e) {
        stepTo(s, 'failed')
        s.finished = this.now()
        s.detail = (e as { detail?: string }).detail ?? String(e)
        skipRest(steps, i + 1)
        move('failed')
        op.error = this.problemOf(e)
        end()
      }
    }
    setTimeout(() => void step(0), this.stepDelayMs)
  }

  protected runLandingStep(
    _repo: RepoRec,
    s: LandingStepRec,
    _p: Principal,
  ): Promise<string> {
    return Promise.reject(
      apiError('internal', `No runner for the ${s.kind} step.`),
    )
  }

  protected problemOf(e: unknown): Record<string, unknown> {
    const failure = e as {
      code?: keyof typeof errorCatalog
      detail?: string
      hint?: string
      retryable?: boolean
      errors?: unknown
      extra?: Record<string, unknown>
    }
    const code: keyof typeof errorCatalog =
      failure.code !== undefined && failure.code in errorCatalog
        ? failure.code
        : 'internal'
    const entry = errorCatalog[code]
    return {
      type: `https://cobaltforge.dev/docs/api/errors#${code}`,
      title: entry.title,
      status: entry.status,
      code,
      detail: failure.detail ?? 'Unexpected failure.',
      hint: failure.hint ?? entry.hint,
      retryable: failure.retryable ?? entry.retryable,
      exit_code: entry.exit,
      ...(failure.errors ? { errors: failure.errors } : {}),
      ...failure.extra,
    }
  }

  protected checkLandable(
    repo: RepoRec,
    c: ChangeRec,
    p: Principal,
    expectedTree: string,
  ) {
    if (!p.scopes.has('pulls:merge'))
      throw apiError('insufficient_scope', 'Landing needs pulls:merge.', {
        extra: {
          required_scopes: ['pulls:merge'],
          token_scopes: [...p.scopes],
        },
      })
    if (!changeTarget('land', c))
      throw apiError(
        'invalid_state',
        c.state === 'draft'
          ? `#${c.number} is a draft. Mark it ready first.`
          : `#${c.number} is ${c.state}.`,
      )
    const head = this.head(c)
    if (head.tree !== expectedTree)
      throw apiError(
        'stale_head',
        `#${c.number} is now at ${head.tree}, not ${expectedTree}.`,
        {
          extra: {
            current: { patch_set: head.n, tree: head.tree, sha: head.sha },
          },
        },
      )
    const parent = this.parentOf(repo, c)
    if (parent && parent.state !== 'landed')
      throw apiError(
        'parent_not_landed',
        `#${parent.number} below #${c.number} has not landed.`,
        {
          extra: { parent: parent.number },
        },
      )
    const reqs = this.evaluate(repo, c)
    const bad = reqs.filter((r) => r.state === 'fail' || r.state === 'pending')
    if (bad.length)
      throw apiError(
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
  }

  protected doLand(
    repo: RepoRec,
    c: ChangeRec,
    by: ActorRec,
  ): { event: EventRecord; rev: number } {
    if (!changeTarget('land', c))
      throw apiError(
        'invalid_state',
        `#${c.number} is ${c.state}; it cannot land.`,
      )
    this.touchChange(repo, c, () => {
      c.state = 'landed'
      c.landed = this.now()
      // Landed: nothing left to land by itself.
      c.autoMerge = null
    })
    const event = this.changeEvent(repo, c, 'change.landed', by, [
      'state',
      'landed_at',
    ])
    const landed = { event, rev: repo.rev }
    if (c.stackId) {
      const members = repo.stacks.get(c.stackId) ?? []
      const above = repo.changes.get(members[members.indexOf(c.number) + 1])
      if (above && (above.state === 'open' || above.state === 'draft'))
        this.pushPatchSet(repo, above, by, {
          sha: this.fakeSha(repo, `${above.branch}/rebase`),
          kind: 'rebase',
          note: `Rebased onto main after #${c.number} landed`,
        })
    }
    return landed
  }

  async landStack(
    owner: string,
    name: string,
    stackId: string,
    p: Viewer,
    body: { expected_trees: Record<string, string> },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const members = repo.stacks.get(stackId)
    if (!members) throw apiError('not_found', `No stack ${stackId}.`)
    const open = members
      .map((n) => repo.changes.get(n)!)
      .filter((c) => c.state === 'open')
    if (open.length === 0)
      throw apiError('invalid_state', 'Nothing in this stack is open.')
    const firstAt = members.indexOf(open[0].number)
    const lastAt = members.indexOf(open[open.length - 1].number)
    for (const n of members.slice(firstAt, lastAt + 1)) {
      const c = repo.changes.get(n)!
      if (c.state !== 'open' && c.state !== 'landed')
        throw apiError(
          'invalid_state',
          `#${c.number} in this stack is ${c.state}.`,
          {
            hint: 'Every change between the open ones must be open or already landed.',
          },
        )
    }
    const first = open[0]
    const trees = body.expected_trees
    const missing = open
      .filter((c) => !trees[String(c.number)])
      .map((c) => c.number)
    if (missing.length)
      throw apiError(
        'invalid_request',
        `expected_trees is missing ${missing.map((n) => `#${n}`).join(', ')}.`,
        {
          hint: 'Send the tree you checked for every open change in the stack.',
        },
      )
    for (const c of open) {
      const head = this.head(c)
      const expected = trees[String(c.number)]
      if (head.tree !== expected)
        throw apiError(
          'stale_head',
          `#${c.number} is now at ${head.tree}, not ${expected}.`,
          {
            extra: {
              current: { patch_set: head.n, tree: head.tree, sha: head.sha },
            },
          },
        )
    }
    this.checkLandable(repo, first, p!, trees[String(first.number)])
    const op = this.landingOp(
      repo,
      'stack.land',
      open.map((c) => c.number),
      repo.landing ?? DEFAULT_LANDING,
      {
        object: 'stack',
        id: stackId,
        url: `${this.repoUrl(repo)}/stacks/${stackId}`,
      },
    )
    if (dry) return this.presentOp(op)
    this.operations.set(op.id, op)
    this.runPlan(repo, op, trees, p!)
    return this.presentOp(op)
  }

  async getOperation(id: string, p: Viewer) {
    const op = this.operations.get(id)
    if (!op || !p || !this.mayReadId(op.repoId, p))
      throw apiError('not_found', `No operation ${id}.`)
    return this.presentOp(op)
  }

  operationRepoId(id: string) {
    return this.operations.get(id)?.repoId ?? null
  }

  async operationVersion(id: string, p: Viewer) {
    const op = this.operations.get(id)
    if (!op || !p || !this.mayReadId(op.repoId, p)) return null
    return `${id}.${op.state}.${op.done}`
  }

  protected presentReviewComment(c: ChangeRec, x: ReviewCommentRec) {
    return presentReviewComment(c, x)
  }

  async listReviewComments(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    q: { file?: string; unresolved?: boolean },
  ) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    const all = c.comments ?? []
    const open = new Set(
      all.filter((x) => !x.replyTo && !x.resolved).map((x) => x.id),
    )
    return all
      .filter(
        (x) =>
          (q.file === undefined || x.file === q.file) &&
          (!q.unresolved || open.has(x.replyTo ?? x.id)),
      )
      .map((x) => this.presentReviewComment(c, x))
  }

  async reviewCommentsVersion(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
  ) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    return `${c.id}.rc${c.commentRev ?? 0}.${this.accessRevision}`
  }

  async createReviewComment(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    body: {
      body: string
      file?: string
      line?: number
      patch_set?: number
      reply_to?: string
      quote?: string
    },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    assertUnlocked(lockFail, c.locked, this.canWrite(repo, p), `#${c.number}`)
    const latest = c.patchSets.at(-1)!.n
    let file = body.file ?? null
    let line = body.line ?? null
    let patchSet = body.patch_set ?? latest
    let replyTo: string | null = null
    let anchor: Anchor | null = null
    if (body.reply_to) {
      const root = (c.comments ?? []).find((x) => x.id === body.reply_to)
      if (!root)
        throw apiError(
          'not_found',
          `No comment ${body.reply_to} on #${c.number}.`,
        )
      replyTo = root.replyTo ?? root.id
      const start = (c.comments ?? []).find((x) => x.id === replyTo)!
      file = start.file
      line = start.line
      patchSet = start.patchSet
    } else {
      if (line !== null && file === null)
        throw apiError('invalid_request', 'A line needs a file.', {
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
        throw apiError(
          'invalid_request',
          `#${c.number} has no patch set ${patchSet}.`,
          {
            errors: [
              {
                pointer: '/body/patch_set',
                code: 'unknown',
                message: `Patch sets run from 1 to ${latest}.`,
              },
            ],
          },
        )
      if (
        file !== null &&
        ps.contents &&
        !(file in ps.contents) &&
        !(file in ps.files)
      )
        throw apiError(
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
      if (line !== null) anchor = anchorAt(text, line, body.quote)
      if (line !== null && typeof text === 'string') {
        const lines = text.split('\n').length
        if (line > lines)
          throw apiError(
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
    const at = this.now()
    const by = this.asActor(p!)
    const x: ReviewCommentRec = {
      id: newId('comment', at),
      author: by,
      body: body.body,
      file,
      line,
      patchSet,
      replyTo,
      resolved: false,
      created: at,
      updated: at,
      version: 1,
      via: this.viaOf(p!),
      ...(anchor ? { anchor } : {}),
    }
    const shown = this.presentReviewComment(c, x)
    if (dry) return shown
    c.comments = [...(c.comments ?? []), x]
    c.commentRev = (c.commentRev ?? 0) + 1
    if (replyTo) {
      const start = c.comments.find((y) => y.id === replyTo)!
      if (start.resolved) {
        start.resolved = false
        start.version++
      }
    }
    repo.changeRev++
    const thread = (c.comments ?? []).filter(
      (y) => y.id === (replyTo ?? x.id) || y.replyTo === (replyTo ?? x.id),
    )
    this.emit(
      repo,
      'change.commented',
      by,
      { object: 'change', id: c.id, number: c.number },
      ['comments'],
      {
        ...shown,
        title: c.title,
        author: this.actor(c.author),
        thread: [...new Set(thread.map((y) => y.author.handle))],
      },
    )
    return shown
  }

  async addressReviewComment(
    owner: string,
    name: string,
    ref: string,
    id: string,
    p: Viewer,
    body: { patch_set?: number; note?: string },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const c = this.getChangeRec(repo, ref, p)
    const x = this.reviewCommentOf(c, id)
    const head = this.head(c).n
    const patchSet = body.patch_set ?? head
    if (patchSet > head)
      throw apiError(
        'invalid_request',
        `#${c.number} has no patch set ${patchSet}.`,
        {
          errors: [
            {
              pointer: '/body/patch_set',
              code: 'unknown',
              message: `Patch sets run from 1 to ${head}.`,
            },
          ],
        },
      )
    const by = this.asActor(p!)
    const copy = dry ? { ...x } : x
    const addressed = addressThreads(
      dry ? [copy] : (c.comments ?? []),
      [{ comment: id, note: body.note }],
      patchSet,
      by,
      this.now(),
      (code, detail, more) => {
        throw apiError(code as never, detail, more)
      },
      '/body/patch_set',
      true,
    )
    const shown = this.presentReviewComment(c, copy)
    if (dry) return shown
    c.commentRev = (c.commentRev ?? 0) + 1
    repo.changeRev++
    this.emit(
      repo,
      'change.comment_addressed',
      by,
      { object: 'change', id: c.id, number: c.number },
      ['comments.addressed'],
      {
        ...shown,
        title: c.title,
        author: this.actor(c.author),
        addressed,
      },
    )
    return shown
  }

  private reviewCommentOf(c: ChangeRec, id: string) {
    const x = (c.comments ?? []).find((y) => y.id === id)
    if (!x) throw apiError('not_found', `No comment ${id} on #${c.number}.`)
    return x
  }

  async updateReviewComment(
    owner: string,
    name: string,
    ref: string,
    id: string,
    p: Viewer,
    body: { body?: string; resolved?: boolean },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    const x = this.reviewCommentOf(c, id)
    if (body.body !== undefined && x.author.handle !== p!.handle)
      throw apiError('forbidden', 'Only its author can edit a comment.')
    if (body.resolved !== undefined) {
      if (x.replyTo)
        throw apiError(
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
        x.author.handle !== p!.handle &&
        c.author.handle !== p!.handle &&
        !this.canWrite(repo, p)
      )
        throw apiError(
          'forbidden',
          "Only the thread's author, the change's author or someone who can change the repository settles a thread.",
        )
      if (
        (repo.landing ?? DEFAULT_LANDING).resolve === 'author' &&
        x.author.handle !== p!.handle
      )
        throw apiError(
          'forbidden',
          `Only ${x.author.handle}, who started this thread, can settle it: the policy file says resolve: author.`,
        )
    }
    const next = {
      ...x,
      body: body.body ?? x.body,
      resolved: body.resolved ?? x.resolved,
    }
    if (next.body === x.body && next.resolved === x.resolved)
      return this.presentReviewComment(c, x)
    if (dry) return this.presentReviewComment(c, next)
    Object.assign(x, next, { updated: this.now(), version: x.version + 1 })
    c.commentRev = (c.commentRev ?? 0) + 1
    repo.changeRev++
    return this.presentReviewComment(c, x)
  }

  async deleteReviewComment(
    owner: string,
    name: string,
    ref: string,
    id: string,
    p: Viewer,
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    const x = this.reviewCommentOf(c, id)
    if (x.author.handle !== p!.handle && !this.canWrite(repo, p))
      throw apiError(
        'forbidden',
        'Only its author or someone who can change the repository can delete a comment.',
      )
    if (dry) return
    c.comments = (c.comments ?? []).filter(
      (y) => y.id !== x.id && y.replyTo !== x.id,
    )
    c.commentRev = (c.commentRev ?? 0) + 1
    repo.changeRev++
  }

  protected presentGuide(c: ChangeRec, g: GuideRec) {
    return presentGuide(c.number, this.head(c).n, g, (a) => this.actor(a), iso)
  }

  async getGuide(owner: string, name: string, ref: string, p: Viewer) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    if (!c.guide) throw apiError('not_found', `#${c.number} has no guide yet.`)
    return this.presentGuide(c, c.guide)
  }

  async putGuide(
    owner: string,
    name: string,
    ref: string,
    p: Viewer,
    body: GuideBody,
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p, 'write')
    const c = this.getChangeRec(repo, ref, p)
    const n = checkGuide(c.patchSets, body, (code, detail, more) => {
      throw apiError(code as never, detail, more)
    })
    const by = this.asActor(p!)
    const g: GuideRec = {
      patchSet: n,
      summary: body.summary,
      order: body.order,
      by,
      via: this.viaOf(p!),
      created: this.now(),
    }
    if (!dry) {
      this.touchChange(repo, c, () => (c.guide = g))
      this.changeEvent(repo, c, 'change.updated', by, ['guide'])
    }
    return this.presentGuide(c, g)
  }

  protected readonly seenMarks = new Map<string, Map<string, SeenMark>>()

  async changeSeen(owner: string, name: string, ref: string, p: Principal) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    return presentSeen(
      c.number,
      this.head(c),
      this.seenMarks.get(`${c.id}|${p.handle}`) ?? new Map(),
    )
  }

  async setSeen(
    owner: string,
    name: string,
    ref: string,
    p: Principal,
    body: { paths: Array<string>; seen: boolean },
    dry: boolean,
  ) {
    const repo = this.resolve(owner, name, p)
    const c = this.getChangeRec(repo, ref, p)
    const head = this.head(c)
    for (const [k, path] of body.paths.entries())
      if (!(path in head.files))
        throw apiError(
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
    const key = `${c.id}|${p.handle}`
    const marks = new Map(this.seenMarks.get(key) ?? [])
    for (const path of body.paths)
      if (body.seen)
        marks.set(path, { patchSet: head.n, hash: fileKey(head, path) })
      else marks.delete(path)
    if (!dry) this.seenMarks.set(key, marks)
    return presentSeen(c.number, head, marks)
  }

  protected readonly rooms = new Map<
    string,
    Map<string, { actor: ActorRec; path: string | null; at: number }>
  >()

  private roomOf(
    owner: string,
    name: string,
    subject: { kind: 'change' | 'issue'; ref: string },
    p: Principal,
  ) {
    const repo = this.resolve(owner, name, p)
    if (subject.kind === 'change') {
      const c = this.getChangeRec(repo, subject.ref, p)
      return { room: `change:${c.id}`, number: c.number }
    }
    const n = Number(subject.ref)
    const i = repo.issues.get(n)
    if (!i)
      throw apiError(
        'not_found',
        `No issue #${n} in ${repo.owner}/${repo.name}.`,
      )
    return { room: `issue:${i.id}`, number: n }
  }

  private presentRoom(
    room: string,
    kind: 'change' | 'issue',
    number: number,
  ): z.infer<typeof S.Presence> {
    const now = this.now()
    const latest = new Map<
      string,
      { actor: ActorRec; path: string | null; at: number }
    >()
    for (const [key, v] of this.rooms.get(room) ?? []) {
      if (now - v.at > PRESENCE_INTERVAL * 2.5) continue
      const user = key.slice(0, key.lastIndexOf(':'))
      const had = latest.get(user)
      if (!had || had.at < v.at) latest.set(user, v)
    }
    return {
      object: 'presence',
      kind,
      number,
      interval: PRESENCE_INTERVAL / 1000,
      viewers: [...latest.values()].map((v) => ({
        actor: this.actor(v.actor),
        path: v.path,
        seen_at: iso(v.at),
      })),
    }
  }

  async presence(
    owner: string,
    name: string,
    subject: { kind: 'change' | 'issue'; ref: string },
    p: Principal,
  ) {
    const { room, number } = this.roomOf(owner, name, subject, p)
    return this.presentRoom(room, subject.kind, number)
  }

  async heartbeat(
    owner: string,
    name: string,
    subject: { kind: 'change' | 'issue'; ref: string },
    p: Principal,
    body: { session: string; path: string | null; leave: boolean },
  ) {
    const { room, number } = this.roomOf(owner, name, subject, p)
    const user = p.handle
    const viewers = this.rooms.get(room) ?? new Map()
    this.rooms.set(room, viewers)
    const key = `${user}:${body.session}`
    if (body.leave) viewers.delete(key)
    else
      viewers.set(key, {
        actor: this.asActor(p),
        path: body.path,
        at: this.now(),
      })
    return this.presentRoom(room, subject.kind, number)
  }

  async timeline(
    owner: string,
    name: string,
    subject: { kind: 'change' | 'issue'; ref: string },
    p: Viewer,
  ): Promise<Array<Entry>> {
    const repo = this.resolve(owner, name, p)
    const n =
      subject.kind === 'change'
        ? this.getChangeRec(repo, subject.ref, p).number
        : Number(subject.ref)
    const out: Array<Entry> = []
    const entry = (...a: Parameters<typeof timelineEntry>) =>
      out.push(timelineEntry(...a))
    const states = (object: 'change' | 'issue', first: string) => {
      let from: string | null = null
      const moves =
        /^(change\.(opened|updated|landed|abandoned)|issue\.(created|updated|closed))$/
      for (const stored of this.events.repoEvents(repo.id)) {
        if (!moves.test(stored.type)) continue
        const e = parseEvent(stored)
        if (e.subject.object !== object || e.subject.number !== n) continue
        const to = (e.data as { state?: string } | null)?.state
        if (!to || to === from) continue
        const by = e.actor
        entry(
          'state_change',
          e.id,
          Date.parse(e.created_at),
          { id: by.id, handle: by.handle },
          e.via ?? null,
          from ? `${from} to ${to}` : `opened as ${to}`,
          { object: 'state_change', from, to },
        )
        from = to
      }
      return from ?? first
    }
    if (subject.kind === 'change') {
      const c = this.getChangeRec(repo, subject.ref, p)
      out.push(
        ...changeEntries(c, {
          repoUrl: this.repoUrl(repo),
          apiUrl: this.urls.api,
          findingActor: (by) => this.actorFor(by),
          upload: (e) => this.memUploads.get(e.uploadId) ?? null,
        }),
      )
      if (
        states('change', c.state) === c.state &&
        !out.some((e) => e.kind === 'state_change')
      )
        entry(
          'state_change',
          `${c.id}:opened`,
          c.created,
          c.author,
          null,
          `opened as ${c.state}`,
          {
            object: 'state_change',
            from: null,
            to: c.state,
          },
        )
    } else {
      const i = repo.issues.get(n)
      if (!i)
        throw apiError(
          'not_found',
          `No issue #${n} in ${repo.owner}/${repo.name}.`,
        )
      for (const x of i.comments ?? [])
        entry(
          'comment',
          x.id,
          x.created,
          x.author,
          null,
          x.body.split('\n')[0],
          this.presentComment(repo, i, x),
        )
      for (const e of i.evidence ?? []) {
        const u = this.memUploads.get(e.uploadId)
        if (u)
          entry(
            'evidence',
            e.id,
            e.created,
            e.by,
            null,
            `${e.kind}: ${e.caption}`,
            this.presentIssueEvidence(i, e, u),
          )
      }
      for (const c of repo.changes.values())
        for (const ref of issueRefs(`${c.title}\n${c.description}`))
          if (ref.issue === i.number)
            entry(
              'reference',
              `${c.id}`,
              c.created,
              c.author,
              c.patchSets[0]?.via ?? null,
              `#${c.number} ${ref.closes ? 'fixes' : 'refers to'} this: ${c.title}`,
              {
                object: 'reference',
                change: c.number,
                title: c.title,
                state: c.state,
                closes: ref.closes,
                url: `${this.repoUrl(repo)}/changes/${c.number}`,
              },
            )
      if (
        states('issue', i.state) === i.state &&
        !out.some((e) => e.kind === 'state_change')
      )
        entry(
          'state_change',
          `${i.id}:opened`,
          i.created,
          i.author,
          null,
          `opened as ${i.state}`,
          {
            object: 'state_change',
            from: null,
            to: i.state,
          },
        )
    }
    return out.sort(
      (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
    )
  }
}
