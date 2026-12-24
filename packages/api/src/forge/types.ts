import type { GitCredential } from '@cobaltforge/git/stores'

export type ProviderId = 'github' | 'gitlab' | 'codeberg'
export const PROVIDERS: ReadonlyArray<ProviderId> = [
  'github',
  'gitlab',
  'codeberg',
]

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export type RemoteRepo = {
  provider: ProviderId
  instance: string
  id: string
  slug: string
  private: boolean
  archived: boolean
  fork: boolean
  defaultBranch: string
  sizeBytes: number
  description: string
  stars: number
  forks: number
  license: string | null
  website: string | null
  canPush: boolean | null
  canAdmin: boolean | null
  installation?: number
}

export type ProviderAuth =
  | { kind: 'user'; token: string }
  | { kind: 'installation'; installation: number }

export type Page<T> = { items: Array<T>; next: string | null }

export type Capabilities = {
  mode: 'app' | 'generic'
  lfs: boolean
  webhooks: 'app' | 'repo'
  signature: 'hmac-sha256' | 'token'
  refreshRotates: boolean
}

export type ExternalActor = {
  id: string
  login: string
  name: string | null
  avatar: string | null
}

export type RemotePull = {
  number: number
  title: string
  body: string
  state: 'open' | 'closed' | 'merged'
  draft: boolean
  author: ExternalActor | null
  labels?: Array<string>
  head: { ref: string; sha: string; fromFork: boolean }
  base: { ref: string }
  created: number
  updated: number
  closed: number | null
  merged: number | null
  url: string
}

export type RemoteIssue = {
  number: number
  title: string
  body: string
  state: 'open' | 'closed'
  author: ExternalActor | null
  labels: Array<string>
  closedAs?: IssueClosedAs | null
  milestone?: RemoteMilestone | null
  assignees?: Array<ExternalActor>
  created: number
  updated: number
  closed: number | null
  url: string
}

export type IssueClosedAs = 'completed' | 'not_planned' | 'duplicate'

export type RemoteMilestone = {
  title: string
  description: string
  state: 'open' | 'closed'
  due: string | null
}

export type RemoteRelease = {
  id: string
  tag: string
  name: string
  body: string
  draft: boolean
  prerelease: boolean
  author: ExternalActor | null
  created: number
  published: number | null
  url: string
  assets?: Array<RemoteAsset>
}

export type RemoteAsset = {
  name: string
  size: number
  downloads: number
  url: string
  sha256: string | null
}

export type RemoteLabel = {
  name: string
  color: string
  description: string
}

export type RemoteReview = {
  id: string
  author: ExternalActor | null
  state: 'approved' | 'changes' | 'commented'
  body: string
  sha: string | null
  created: number
}

export type RemoteReviewComment = {
  id: string
  author: ExternalActor | null
  body: string
  path: string
  line: number | null
  replyTo: string | null
  created: number
  updated: number
}

export type RemoteComment = {
  id: string
  number: number
  body: string
  author: ExternalActor | null
  created: number
  updated: number
}

export type RemoteCheck = {
  id: string
  name: string
  state: 'pending' | 'pass' | 'fail'
  url: string | null
  created: number
  updated: number
}

export type WebhookEvent =
  | { kind: 'push'; repo: string; slug: string; ref: string }
  | {
      kind: 'repository'
      action:
        | 'renamed'
        | 'transferred'
        | 'archived'
        | 'unarchived'
        | 'deleted'
        | 'visibility'
        | 'edited'
      repo: string
      slug: string
      private: boolean
      archived: boolean
    }
  | {
      kind: 'installation'
      action:
        | 'created'
        | 'deleted'
        | 'suspend'
        | 'unsuspend'
        | 'added'
        | 'removed'
      installation: number
      added: Array<string>
      removed: Array<string>
    }
  | {
      kind: 'pull_request' | 'issues' | 'release' | 'comment' | 'checks'
      action: string
      repo: string
      slug: string
      number: number | null
      actor: ExternalActor | null
    }
  | { kind: 'ignored'; reason: string }

export type Delivery = {
  id: string
  event: WebhookEvent
}

export type Etag = string | null

export type Listed<T> = { items: Array<T>; etag: Etag; notModified: boolean }

export interface ForgeProvider {
  readonly id: ProviderId
  readonly host: string
  readonly capabilities: Capabilities

  listRepos: (
    auth: ProviderAuth,
    o: { cursor?: string | null; perPage?: number },
  ) => Promise<Page<RemoteRepo>>
  getRepo: (auth: ProviderAuth, slug: string) => Promise<RemoteRepo>
  languages: (
    auth: ProviderAuth,
    slug: string,
  ) => Promise<Array<[string, number]>>
  readFile: (
    auth: ProviderAuth,
    slug: string,
    path: string,
  ) => Promise<string | null>

  installationOf?: (slug: string) => Promise<number | null>
  gitCredential: (auth: ProviderAuth, login: string) => GitCredential | null

  createRepo?: (
    auth: ProviderAuth,
    o: { owner: string; name: string; private: boolean; description: string },
  ) => Promise<RemoteRepo>
  createWebhook: (
    auth: ProviderAuth,
    slug: string,
    hook: { url: string; secret: string },
  ) => Promise<{ id: string }>
  deleteWebhook: (auth: ProviderAuth, slug: string, id: string) => Promise<void>
  verifyWebhook: (
    headers: Headers,
    body: string,
    secret: string,
  ) => Promise<boolean>
  parseWebhook: (headers: Headers, body: string) => Delivery

  listPulls: (
    auth: ProviderAuth,
    slug: string,
    o: { cursor?: string | null; etag?: Etag },
  ) => Promise<Listed<RemotePull> & { next: string | null }>
  createPull?: (
    auth: ProviderAuth,
    slug: string,
    pr: {
      head: string
      base: string
      title: string
      body: string
      draft: boolean
    },
  ) => Promise<RemotePull>
  setSecret?: (
    auth: ProviderAuth,
    slug: string,
    secret: { name: string; value: string; environment: string | null },
  ) => Promise<void>
  createIssue?: (
    auth: ProviderAuth,
    slug: string,
    issue: { title: string; body: string; labels: Array<string> },
  ) => Promise<RemoteIssue>
  recentIssuesBy?: (
    auth: ProviderAuth,
    slug: string,
    login: string,
    since: number,
  ) => Promise<Array<RemoteIssue>>
  getIssue?: (
    auth: ProviderAuth,
    slug: string,
    number: number,
  ) => Promise<RemoteIssue>
  updateIssue?: (
    auth: ProviderAuth,
    slug: string,
    number: number,
    patch: {
      title?: string
      body?: string
      labels?: Array<string>
      state?: 'open' | 'closed'
      closedAs?: IssueClosedAs
      milestone?: RemoteMilestone | null
    },
  ) => Promise<RemoteIssue>
  createComment?: (
    auth: ProviderAuth,
    slug: string,
    number: number,
    body: string,
  ) => Promise<{ id: string }>
  listIssues: (
    auth: ProviderAuth,
    slug: string,
    o: { cursor?: string | null; etag?: Etag },
  ) => Promise<Listed<RemoteIssue> & { next: string | null }>
  listReleases: (
    auth: ProviderAuth,
    slug: string,
    o: { cursor?: string | null; etag?: Etag },
  ) => Promise<Listed<RemoteRelease> & { next: string | null }>
  listComments: (
    auth: ProviderAuth,
    slug: string,
    number: number,
    on?: 'issue' | 'pull',
  ) => Promise<Array<RemoteComment>>
  listLabels?: (auth: ProviderAuth, slug: string) => Promise<Array<RemoteLabel>>
  listReviews?: (
    auth: ProviderAuth,
    slug: string,
    number: number,
  ) => Promise<Array<RemoteReview>>
  listReviewComments?: (
    auth: ProviderAuth,
    slug: string,
    number: number,
  ) => Promise<Array<RemoteReviewComment>>
  checksOf?: (
    auth: ProviderAuth,
    slug: string,
    sha: string,
  ) => Promise<Array<RemoteCheck>>
  secretNames?: (
    auth: ProviderAuth,
    slug: string,
  ) => Promise<Array<{ name: string; environment: string | null }>>
  pullFiles?: (
    auth: ProviderAuth,
    slug: string,
    number: number,
  ) => Promise<Record<string, { add: number; del: number }>>
  pullPatch: (
    auth: ProviderAuth,
    slug: string,
    number: number,
  ) => Promise<string | null>
}

export interface ProviderOAuth {
  readonly id: ProviderId
  readonly scopes: ReadonlyArray<string>
  authorizeUrl: (state: string, redirectUri: string) => string
  exchange: (code: string, redirectUri: string) => Promise<OAuthTokens>
  refresh: (refreshToken: string) => Promise<OAuthTokens>
  revoke: (token: string) => Promise<void>
  whoami: (token: string) => Promise<{ id: string; login: string }>
}

export type OAuthTokens = {
  access: string
  refresh: string | null
  expiresAt: number | null
  scopes: Array<string>
}

export class ProviderError extends Error {
  constructor(
    readonly provider: ProviderId,
    readonly status: number,
    message: string,
    readonly auth = status === 401,
  ) {
    super(message)
    this.name = 'ProviderError'
  }
}
