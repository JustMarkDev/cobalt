import { SecretBox } from './secret-box'
import { bootWithRetry } from './boot'
import { ConvexClient } from 'convex/browser'
import { makeFunctionReference } from 'convex/server'
import { allOperations } from './index'
import { createApi } from './pipeline'
import { EventLog } from './events'
import { newId } from './ids'
import { apiError, toProblem } from './problem'
import { ConvexDomain, run } from './domain/convex'
import { OAuthServer } from './oauth'
import { appClients } from './oauth-apps'
import { retryWaiting } from './auto-land'
import { oauthScopes } from './auth'
import { SearchIndex } from './search'
import { indexAllPending, indexRepo } from './code-index'
import { guardPush, scanPush } from './push-protection'
import { osvClient } from './osv'
import { repoScan } from './dependency-scan'
import { fakeGitStore } from '@cobaltforge/git/fake'
import { StoreGit, invalidateOnPush } from './git'
import { HttpTransport } from './webhooks'
import { UploadSigner } from './uploads'
import { mailerFromEnv } from './mail'
import { convexHttpCall } from './stores/convex-http'
import { ConvexEventFeed } from './stores/convex-events'
import { ConvexOAuthState, ConvexTokens } from './stores/convex-tokens'
import { ConvexExtras } from './stores/convex-extras'
import { ConvexUploads } from './stores/convex-uploads'
import { followWork } from './stores/convex-due'
import { ConvexHooks, followDeliveries } from './stores/convex-hooks'
import {
  ConvexIdempotencyStore,
  ConvexLimitStore,
  convexCaller,
} from './stores/convex'
import { blobStoreFromEnv } from './stores/blobs'
import { lfsStoreFromEnv } from './stores/lfs-store'
import { createLfs } from './lfs'
import type { BootOptions } from './boot'
import type { Work, WorkDue } from './stores/convex-due'
import type { LfsStore } from './stores/lfs-store'
import { StoreWorker } from './stores/store-worker'
import { githubFromEnv } from './github'
import { providersFromEnv } from './forge/env'
import { createGitHttp } from './git-http'
import { sshBridge } from './ssh-bridge'
import { codeStorageAdmin } from '@cobaltforge/git/admin'
import { readCache } from '@cobaltforge/git'
import { codeStorageStores } from '@cobaltforge/git/stores'
import { codeStorageRemotes } from '@cobaltforge/git/remote'
import type { GitRemotes } from '@cobaltforge/git/remote'
import type { GitAdmin } from '@cobaltforge/git/admin'
import type { Attached } from './domain/records'
import type { SessionResolver } from './oauth'
import type { Scope } from './auth'
import type { JWK } from 'jose'

const HEALTH_FLUSH_MS = 5 * 60_000
const INDEX_BACKFILL_MS = 24 * 60 * 60_000
const RETRY_AFTER_S = 5
const UNAVAILABLE = 'The API cannot reach its database yet.'

const unavailable = () => {
  const requestId = newId('request')
  return Response.json(
    toProblem(apiError('backend_unavailable', UNAVAILABLE), requestId),
    {
      status: 503,
      headers: {
        'content-type': 'application/problem+json; charset=utf-8',
        'cache-control': 'no-store',
        'cb-request-id': requestId,
        'retry-after': String(RETRY_AFTER_S),
      },
    },
  )
}

const unavailableText = () =>
  new Response(`${UNAVAILABLE}\n`, {
    status: 503,
    headers: {
      'content-type': 'text/plain',
      'retry-after': String(RETRY_AFTER_S),
    },
  })

export type ConvexApiOptions = {
  convexUrl: string
  jwt: { issuer: string; privateJwk: JWK }
  storeSecret?: string
  sshSecret?: string
  uploadSecret: string
  mount: string
  base: string
  htmlBase: string
  sessions: SessionResolver
  userScopes?: (handle: string) => ReadonlyArray<Scope>
  deviceDecrypt?: (handle: string) => boolean
  seedSample?: () => string
  blobFolder: string
  gitAdmin?: GitAdmin
  gitRemotes?: GitRemotes
  sampleGit?: boolean
  lfsStore?: LfsStore
  env?: Record<string, string | undefined>
  allowPrivateWebhooks?: boolean
  boot?: BootOptions
}

export function createConvexApi(o: ConvexApiOptions) {
  const now = Date.now
  const env = o.env ?? process.env
  const urls = { api: o.base, html: o.htmlBase }
  const call = convexHttpCall(o.convexUrl, o.jwt)
  const blobs = blobStoreFromEnv(env, o.blobFolder)
  const lfsStore = o.lfsStore ?? lfsStoreFromEnv(env, o.blobFolder)
  const events = new EventLog(now)
  const svc = {
    auth: new ConvexTokens(call),
    extras: new ConvexExtras(call, now),
    secrets: SecretBox.fromBase64(env.CB_SECRETS_KEY),
    uploads: new ConvexUploads(
      call,
      blobs,
      new UploadSigner(Buffer.from(o.uploadSecret)),
      now,
    ),
    hooks: new ConvexHooks(call, {
      events,
      now,
      transport: new HttpTransport(o.allowPrivateWebhooks ?? false),
      allowPrivate: o.allowPrivateWebhooks ?? false,
    }),
    git: o.sampleGit
      ? new StoreGit(fakeGitStore())
      : new StoreGit(
          undefined,
          codeStorageStores(),
          o.gitRemotes ?? codeStorageRemotes(),
        ),
    mail: mailerFromEnv(),
    github: githubFromEnv(env, o.storeSecret ?? env.CB_SECRETS_KEY),
    osv: env.CB_OSV === 'off' ? null : osvClient(),
  } as unknown as Attached
  const providers = providersFromEnv(env, {
    call,
    github: svc.github ?? null,
    git: (svc.git as StoreGit).upstreams,
    hookBase: `${o.htmlBase}/hooks`,
    stateKey: o.storeSecret ?? env.CB_SECRETS_KEY ?? null,
    now,
  })
  svc.providers = providers
  const d = new ConvexDomain(urls, call, events, svc, now)
  providers.attach(d.providerHost())
  ;(svc.git as StoreGit).resolveStore = (full) => d.storeIdOf(full)
  invalidateOnPush(events, svc.git, (id) => readCache.invalidate(id))
  svc.search = new SearchIndex(() => d.searchDocs(), events)
  const domain = Object.assign(d, {
    oauthState: new ConvexOAuthState(call),
  })
  events.subscribe((e) => {
    if (
      (e.type === 'change.opened' ||
        (e.type === 'change.updated' &&
          e.changes.includes('head.patch_set'))) &&
      e.repo &&
      e.subject.number !== null &&
      now() - Date.parse(e.created_at) < 10 * 60_000
    )
      void d
        .commitWrittenPatchSet({ repo: e.repo, number: e.subject.number })
        .catch((err: unknown) => {
          console.error('[changes] could not commit', e.repo, err)
          return null
        })
        .then(() => d.queueReview({ repo: e.repo!, number: e.subject.number! }))
        .then((runs) => {
          if (runs.length)
            console.log(
              '[review]',
              JSON.stringify({ repo: e.repo, change: e.subject.number, runs }),
            )
        })
        .catch((err: unknown) =>
          console.error('[review] could not queue', e.repo, err),
        )
    if (
      e.type === 'change.landed' &&
      e.repo &&
      e.subject.number !== null &&
      now() - Date.parse(e.created_at) < 10 * 60_000
    )
      void d
        .landInGit({
          repo: e.repo,
          number: e.subject.number,
          by: e.actor.handle,
        })
        .then(async (r) => {
          if (r)
            console.log(
              '[land]',
              JSON.stringify({ repo: e.repo, change: e.subject.number, ...r }),
            )
          await retryWaiting(d, e.repo!, e.subject.number!)
        })
        .catch((err: unknown) =>
          console.error(
            '[land] could not merge',
            e.repo,
            e.subject.number,
            err,
          ),
        )
    if (e.type !== 'repository.pushed' || !e.repo) return
    if (now() - Date.parse(e.created_at) > 10 * 60_000) return
    const data = e.data as {
      ref?: string
      before?: string
      after?: string
    } | null
    if (!data?.ref || !data.after) return
    void d
      .queueWorkflows({
        repo: e.repo,
        ref: data.ref,
        after: data.after,
        actor: e.actor.handle,
      })
      .then((runs) => {
        if (runs.length)
          console.log(
            '[pipelines]',
            JSON.stringify({ repo: e.repo, ref: data.ref, runs }),
          )
      })
      .catch((err: unknown) =>
        console.error('[pipelines] could not start workflows', e.repo, err),
      )
    const pushed = {
      ref: data.ref,
      before: data.before ?? '0'.repeat(40),
      after: data.after,
    }
    const repoFull = e.repo
    void d
      .codeIndexState(repoFull)
      .then((st) =>
        scanPush(
          d,
          { full: repoFull, by: e.actor.handle, defaultBranch: st.branch },
          pushed,
        ),
      )
      .then((n) => {
        if (n)
          console.log('[secrets] alerts', JSON.stringify({ repo: repoFull, n }))
      })
      .catch((err: unknown) =>
        console.error('[secrets] could not scan', repoFull, err),
      )
    if (data.ref.startsWith('refs/heads/'))
      void repoScan(d, repoFull).catch((err: unknown) =>
        console.error('[deps] could not scan', repoFull, err),
      )
    if (data.ref.startsWith('refs/heads/'))
      void indexRepo(d, e.repo)
        .then((r) => {
          if (r)
            console.log(
              '[code] indexed',
              JSON.stringify({ repo: e.repo, ...r }),
            )
        })
        .catch((err: unknown) =>
          console.error('[code] could not index', e.repo, err),
        )
    void d
      .detectFacts({
        repo: e.repo,
        ref: data.ref,
        after: data.after,
        by: e.actor.handle,
      })
      .catch((err: unknown) =>
        console.error(
          '[repos] could not read languages and license',
          e.repo,
          err,
        ),
      )
  })
  const feed = new ConvexEventFeed(call, events, (rev) => {
    d.accessRevision = rev
  })

  let seedDone = !o.seedSample
  const readFromConvex = async () => {
    if (o.seedSample && !seedDone) {
      const seeded = await run<boolean>(
        call,
        'mutation',
        'seed:loadSample',
        { world: o.seedSample() },
        'system',
      )
      seedDone = true
      if (seeded)
        console.log('[api] seeded the Convex deployment with the sample')
    }
    await feed.start()
    await d.refreshSearch()
    svc.search.ensure()
  }
  const startWork = () => {
    const work: Array<Work> = [
      {
        key: (next) => next.items,
        at: (next) => next.items,
        run: () => providers.drain(),
      },
      {
        key: (next) => next.provider,
        at: (next) => next.provider,
        run: async () => {
          await providers.sweep()
        },
      },
      {
        key: (next) => next.index,
        at: (next, t) => (next.index ? t : null),
        run: () => indexAllPending(d, 3, true),
      },
    ]
    if (o.storeSecret) {
      const git =
        o.gitAdmin ??
        (env.PIERRE_ORG && env.PIERRE_PRIVATE_KEY
          ? codeStorageAdmin({
              org: env.PIERRE_ORG,
              privateKey: env.PIERRE_PRIVATE_KEY,
            })
          : undefined)
      const stores = new StoreWorker({
        call: convexCaller(o.convexUrl),
        secret: o.storeSecret,
        ...(git ? { git } : {}),
        blobs,
        lfs: lfsStore,
        onError: (e) => console.error('[store-worker]', e),
      })
      work.push({
        key: ({ git: g, blob, lfs, measure }) => [g, blob, lfs, measure],
        at: (next, t) => stores.dueAt(next, t),
        run: () => stores.drain(),
      })
    }
    const backfill = () =>
      indexAllPending(d, 50, false)
        .catch((err: unknown) => console.error('[code] backfill', err))
        .finally(() => setTimeout(backfill, INDEX_BACKFILL_MS).unref())
    setTimeout(backfill, 5_000).unref()
    const hooks = svc.hooks as ConvexHooks
    const client = new ConvexClient(o.convexUrl)
    client.setAuth(({ forceRefreshToken }) =>
      call.subscriptionToken(forceRefreshToken),
    )
    let headFailing = false
    client.onUpdate(
      makeFunctionReference<'query'>('forge/events:head'),
      {},
      (text: string) => {
        headFailing = false
        void feed
          .follow(JSON.parse(text) as { head: number; access: number })
          .catch((e: unknown) =>
            console.error('[api] could not read events', e),
          )
      },
      (e) => {
        if (headFailing) return
        headFailing = true
        console.error('[api] cannot follow events', e)
      },
    )
    followWork(
      (onAnswer, onError) =>
        client.onUpdate(
          makeFunctionReference<'query'>('forge/providers:nextDue'),
          {},
          (text: string) => onAnswer(JSON.parse(text) as WorkDue),
          (e) => {
            console.error('[api] cannot follow background work; polling', e)
            onError()
          },
        ),
      work,
    )
    followDeliveries(
      (onAnswer, onError) =>
        client.onUpdate(
          makeFunctionReference<'query'>('forge/webhooks:nextDue'),
          {},
          (text: string) => onAnswer(JSON.parse(text) as number | null),
          (e) => {
            console.error('[api] cannot follow webhook deliveries; polling', e)
            onError()
          },
        ),
      () => hooks.send(),
    )
    const health = setInterval(
      () =>
        void d
          .flushHealth()
          .catch((e: unknown) =>
            console.error('[api] could not share health', e),
          ),
      HEALTH_FLUSH_MS,
    )
    health.unref()
  }
  const boot = bootWithRetry(readFromConvex, startWork, o.boot)

  const oauth = new OAuthServer({
    auth: svc.auth,
    state: domain.oauthState,
    apps: appClients(domain),
    issuer: o.htmlBase,
    apiBase: o.base,
    resources: { api: o.base, mcp: `${o.htmlBase}/mcp` },
    sessions: o.sessions,
    userScopes: o.userScopes ?? (() => oauthScopes),
    deviceDecrypt: o.deviceDecrypt ?? (() => env.CB_DEVICE_DECRYPT !== '0'),
    now,
  })
  const shared = o.storeSecret ? convexCaller(o.convexUrl) : null
  const api = createApi({
    ops: allOperations(o.base),
    events,
    tokens: svc.auth,
    oauth,
    resourceMetadataUrl: `${o.htmlBase}/.well-known/oauth-protected-resource`,
    mount: o.mount,
    base: o.base,
    htmlBase: o.htmlBase,
    domain,
    ...(shared && o.storeSecret
      ? {
          limitStore: new ConvexLimitStore(shared, o.storeSecret),
          idempotency: new ConvexIdempotencyStore(shared, o.storeSecret),
        }
      : {}),
  })
  const fetch = async (req: Request) => {
    if (!(await boot.isUp())) return unavailable()
    return api.fetch(req)
  }
  const fetchAs: typeof api.fetchAs = async (principal, req) => {
    if (!(await boot.isUp())) return unavailable()
    return api.fetchAs(principal, req)
  }
  const gitHttp = createGitHttp({
    verifyToken: api.verifyToken,
    domain,
    lfs: createLfs({ domain, store: lfsStore }),
    remotes: o.gitRemotes ?? codeStorageRemotes(),
    beforeGit: (full, write) => providers.beforeGit(full, write),
    afterPush: (at, updates) => d.recordPushes(at, updates),
    guardPush: (at, updates) => guardPush(d, at, updates),
    log: (line) => console.log('[git]', JSON.stringify(line)),
  })
  const serveGit = async (req: Request, ip?: string) => {
    if (!(await boot.isUp())) return unavailableText()
    return gitHttp(req, ip)
  }
  const serveSsh = async (req: Request, ip?: string) => {
    if (!(await boot.isUp())) return unavailableText()
    return sshBridge({
      secret: o.sshSecret,
      owner: (fingerprint) => d.sshKeyOwner(fingerprint),
      git: gitHttp,
      mount: '/api/ssh',
    })(req, ip)
  }
  const receiveHook = async (provider: string, req: Request) => {
    if (!(await boot.isUp())) return unavailableText()
    return providers.receiveRequest(provider, req)
  }
  return {
    ...api,
    fetch,
    fetchAs,
    receiveHook,
    gitHttp: serveGit,
    sshBridge: serveSsh,
    domain,
    port: domain,
    ready: boot.ready,
  }
}
