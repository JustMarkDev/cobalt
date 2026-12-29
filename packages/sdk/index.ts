export const API_VERSION = '2026-11-07'

export type AccessRule = {
  object: 'access_rule'
  id: string
  kind: 'branch' | 'path'
  patterns: Array<string>
  except: Array<string>
  readers: Array<string>
  created_by: string
  created_at: string
  url: string
}

export type Account = {
  object: 'account'
  id: string
  handle: string
  name: string
  kind: 'person' | 'organization'
  bio: string
  role: 'owner' | 'admin' | 'member' | null
  url: string
  html_url: string
  created_at: string
  updated_at: string
  version: number
}

export type AccountPreferences = {
  object: 'account_preferences'
  combined_total: boolean
  private_totals: boolean
  show_activity: boolean
  show_agents: boolean
  searchable: boolean
  download_target: {
    os: 'macos' | 'windows' | 'linux'
    arch: 'arm64' | 'x64'
  } | null
}

export type AccountRef = {
  object: 'account_ref'
  handle: string
  name: string
  kind: 'person' | 'organization'
  html_url: string
}

export type Achievements = {
  object: 'achievements'
  handle: string
  hidden: boolean
  data: Array<{
    object: 'achievement'
    id:
      | 'first_land'
      | 'stack_builder'
      | 'reviewer'
      | 'maintainer'
      | 'verified'
      | 'agent_assisted'
      | 'secret_hunter'
      | 'fork_bridge'
    title: string
    how: string
    earned_at: string
  }>
}

export type Actor = {
  object: 'actor'
  id: string
  handle: string
}

export type Artifact = {
  object: 'artifact'
  name: string
  job: number
  filename: string
  content_type: string
  size: number
  created_at: string
  expires_at: string
  expired: boolean
  download_url: string
}

export type AuditEntry = {
  object: 'audit_entry'
  at: string
  who: string
  action: string
  target: string | null
  kind: 'rotate' | 'grant' | 'revoke' | 'read' | 'reject' | null
}

export type Authorization = {
  object: 'authorization'
  id: string
  client: {
    id: string
    name: string
  }
  device: string | null
  scopes: Array<string>
  audience: Array<'api' | 'mcp'>
  url: string
  created_at: string
  last_used_at: string | null
}

export type BatchResult = {
  object: 'batch'
  results: Array<{
    id: string
    status: number
    headers: Record<string, string>
    body: unknown
  }>
}

export type Block = {
  object: 'block'
  account: string
  handle: string
  by: string
  created_at: string
}

export type Change = {
  object: 'change'
  id: string
  number: number
  url: string
  html_url: string
  repo: RepoRef | Repo
  title: string
  description: string
  state: 'draft' | 'open' | 'landed' | 'abandoned'
  author: Actor
  base: string
  branch: string
  head_repo: string | null
  locked: {
    reason: 'off-topic' | 'too heated' | 'resolved' | 'spam'
    by: string
    at: string
  } | null
  patch_set_count: number
  head: {
    patch_set: number
    sha: string
    tree: string
    via: Via | null
  }
  stack: {
    id: string
    position: number
    size: number
    parent: number | null
  } | null
  stats: {
    files: number
    additions: number
    deletions: number
  }
  impact: ChangeImpact
  checks: {
    state: 'none' | 'pending' | 'pass' | 'fail'
    passed: number
    failed: number
    pending: number
  }
  policy: {
    state: 'met' | 'blocked' | 'pending' | 'computing'
    blocking: number
  }
  reviewers: Array<{
    actor: Actor
    state: 'approved' | 'commented' | 'changes' | 'pending'
    patch_set: number | null
    carries_to_head: boolean
  }>
  mirrors: Array<{
    host: string
    number: number
    origin: 'here' | 'there'
  }>
  labels: Array<string>
  evidence_count: number
  findings: Array<Finding> | null
  check_runs: Array<CheckRun> | null
  actions: {
    land: {
      allowed: boolean
      reasons: Array<string>
    }
    abandon: {
      allowed: boolean
      reasons: Array<string>
    }
    restore: {
      allowed: boolean
      reasons: Array<string>
    }
    mark_ready: {
      allowed: boolean
      reasons: Array<string>
    }
  } | null
  auto_merge: {
    mode: 'auto' | 'queue'
    by: string
    since: string
  } | null
  left_queue: {
    reason: string
    at: string
  } | null
  land_failed: {
    reason: string
    at: string
  } | null
  landed_at: string | null
  created_at: string
  updated_at: string
  version: number
}

export type ChangeComment = {
  object: 'change_comment'
  id: string
  change: number
  author: Actor
  body: string
  file: string | null
  line: number | null
  patch_set: number
  reply_to: string | null
  resolved: boolean
  anchor: {
    quote: string
    before: Array<string>
    after: Array<string>
    side: 'head' | 'base'
  } | null
  current_line: number | null
  outdated: boolean
  addressed: {
    patch_set: number
    by: Actor
    note: string
    at: string
  } | null
  via: Via | null
  created_at: string
  updated_at: string
  version: number
}

export type ChangeConflicts = {
  object: 'change_conflicts'
  change: number
  base: string
  base_sha: string
  head_sha: string
  merge_base: string | null
  mergeable: boolean
  merged_cleanly: number
  resolvable: boolean
  files: Array<{
    path: string
    kind: 'content' | 'delete' | 'binary'
    ancestor: string | null
    base: string | null
    change: string | null
    merged: string | null
  }>
}

export type ChangeGuide = {
  object: 'change_guide'
  change: number
  patch_set: number
  current: boolean
  summary: string
  order: Array<{
    path: string
    why: string
    risk: 'low' | 'medium' | 'high'
  }>
  by: Actor
  via: Via | null
  created_at: string
}

export type ChangeImpact = {
  state: 'none' | 'expected' | 'unconfirmed' | 'unexpected'
  summary: string
  areas: Array<{
    area:
      | 'rules'
      | 'ci'
      | 'dependencies'
      | 'environment'
      | 'database'
      | 'api'
      | 'infrastructure'
    expected: boolean | null
    files: number
    paths: Array<string>
  }>
  unexpected: Array<
    | 'rules'
    | 'ci'
    | 'dependencies'
    | 'environment'
    | 'database'
    | 'api'
    | 'infrastructure'
  >
  checks: Array<{
    kind:
      | 'test'
      | 'lint'
      | 'typecheck'
      | 'coverage'
      | 'proof'
      | 'build'
      | 'scan'
    state: 'pass' | 'fail' | 'pending'
  }>
}

export type ChangeSeen = {
  object: 'change_seen'
  change: number
  patch_set: number
  seen: number
  total: number
  files: Array<{
    path: string
    seen: boolean
    patch_set: number | null
    changed_since: boolean
  }>
}

export type CheckRun = {
  object: 'check_run'
  id: string
  key: string
  name: string
  state: 'pending' | 'pass' | 'fail'
  tree: string
  details_url: string | null
  cases: Array<TestCase> | null
  kind:
    | 'test'
    | 'lint'
    | 'typecheck'
    | 'coverage'
    | 'proof'
    | 'build'
    | 'scan'
    | null
  coverage: number | null
  proof: {
    tool:
      | 'tla'
      | 'dafny'
      | 'lean'
      | 'kani'
      | 'coq'
      | 'isabelle'
      | 'fstar'
      | 'other'
    properties: number | null
    proved: number | null
    evidence: string | null
  } | null
  created_at: string
  updated_at: string
}

export type CodeIndex = {
  object: 'code_index'
  repo: string
  branch: string
  sha: string | null
  files: number
  updated_at: string | null
  pending: boolean
}

export type CodeMatch = {
  object: 'code_match'
  repo: string
  path: string
  language: string | null
  size: number
  branch: string
  sha: string | null
  matches: Array<{
    line: number
    text: string
  }>
  url: string
}

export type CodeResults = {
  object: 'list'
  data: Array<CodeMatch>
  has_more: boolean
  next_cursor: null
  partial: boolean
}

export type Codeowners = {
  object: 'codeowners'
  path: string | null
  sha: string | null
  rules: Array<{
    line: number
    pattern: string
    owners: Array<string>
  }>
  errors: Array<{
    line: number
    message: string
  }>
}

export type Collaborator = {
  object: 'collaborator'
  login: string
  state: 'active' | 'invited'
  permission: 'write'
  maintainer: boolean
  invited_by: string | null
  invited_at: string | null
  expires_at: string | null
}

export type Confirmation = {
  object: 'confirmation'
  id: string
  environment: 'development' | 'preview' | 'production'
  state: 'pending' | 'active' | 'revoked' | 'expired'
  login: string
  device: string
  tool: string | null
  reason: string | null
  expires_at: string
  confirm_url: string
  url: string
  created_at: string
}

export type Context = {
  object: 'context'
  repo: Repo
  changes: Array<{
    number: number
    title: string
    state: string
    author: Actor
    checks: string
    policy: string
    blocking: Array<string>
  }>
  issues: Array<{
    number: number
    title: string
    labels: Array<string>
  }>
  policy: {
    rules: number
    mode: string
  }
  env: Array<{
    name: string
    kind: string
    set: Array<string>
  }>
  cursor: string
}

export type Contributor = {
  object: 'contributor'
  name: string
  email: string
  handle: string | null
  commits: number
  last_commit_at: string
}

export type Dashboard = {
  object: 'dashboard'
  account: string
  empty: boolean
  needs_you: Array<{
    severity: 'stopped' | 'failing' | 'review' | 'assigned'
    title: string
    repo: string
    note: string
    at: string
    action: string
    path: string
  }>
  in_progress: Array<{
    kind: 'agent' | 'change'
    title: string
    repo: string
    status: string
    detail: string
    path: string
  }>
  activity: Array<{
    who: string
    via: Via | null
    type: string
    repo: string | null
    subject: number | null
    at: string
  }>
  repos: Array<{
    repo: string
    checks: 'passing' | 'failing'
    open_changes: number
    open_issues: number
    updated_at: string
  }>
  mirrors: Array<{
    host: string
    state: 'synced' | 'stopped'
    repos: number
  }>
  storage: {
    used_bytes: number
    limit_bytes: number
    unlimited: boolean
  }
  imported: number
  downloads: {
    total: number
    daily: Array<number>
    change: number | null
  }
  contributions: {
    daily: Array<number>
    total: number
    change: number | null
    commits: number
    reviews: number
    changes: number
  }
  stars: {
    total: number
    today: number
  }
}

export type Delivery = {
  object: 'delivery'
  id: string
  webhook: string
  event: {
    id: string
    type: string
    sequence: number
  }
  state: 'pending' | 'succeeded' | 'failed'
  attempt_count: number
  attempts: Array<{
    number: number
    at: string
    status: number | null
    error: string | null
    duration_ms: number
  }> | null
  payload: Record<string, unknown> | null
  next_attempt_at: string | null
  redelivery_of: string | null
  url: string
  created_at: string
}

export type DependencyReport = {
  object: 'dependency_report'
  repo: string
  branch: string | null
  sha: string | null
  scanned_at: string | null
  lockfiles: Array<string>
  dependencies: number
  osv: 'ok' | 'unavailable'
  lookups: boolean
  not_looked_up: number
  vulnerable: Array<{
    ecosystem: string
    name: string
    version: string
    file: string
    transitive: boolean | null
    severity: 'critical' | 'high' | 'medium' | 'low' | 'unknown'
    advisories: Array<{
      id: string
      aliases: Array<string>
      summary: string
      severity: 'critical' | 'high' | 'medium' | 'low' | 'unknown'
      fixed: string | null
      url: string
    }>
  }>
}

export type DependencyUpdate = {
  object: 'dependency_update'
  ecosystem: string
  name: string
  run: number | null
  agent: boolean
}

export type DispatchInput = {
  name: string
  description: string
  type: 'string' | 'boolean' | 'number' | 'choice' | 'environment'
  required: boolean
  default: string | null
  options: Array<string>
}

export type Download = {
  object: 'download'
  release: string
  asset: string
  sha256: string
  url: string
  downloads: number
  content_url: string | null
  source_url: string | null
}

export type EnvValues = {
  object: 'env_values'
  environment: 'development' | 'preview' | 'production'
  values: Record<string, string>
  secrets: Array<string>
  confirmation: string | null
}

export type EnvVar = {
  object: 'env_var'
  name: string
  kind: string
  secret: boolean
  description: string
  environments: Array<'development' | 'preview' | 'production'>
  set: boolean | null
  required: Array<'development' | 'preview' | 'production'>
  rotated_at: string | null
  rotated_by: string | null
}

export type EnvironmentProtection = {
  object: 'environment'
  name: 'development' | 'preview' | 'production'
  reviewers: Array<string>
  branches: Array<string>
  values: boolean
}

export type ErrorCatalog = {
  object: 'list'
  data: Array<{
    code: string
    status: number
    title: string
    retryable: boolean
    exit_code: number
    hint: string
  }>
  has_more: false
  next_cursor: null
}

export type Event = {
  object: 'event'
  id: string
  sequence: number
  type: string
  created_at: string
  repo: string | null
  repo_id: string | null
  actor: Actor
  via: Via | null
  subject: {
    object: string
    id: string
    number: number | null
  }
  changes: Array<string>
  data: Record<string, unknown> | null
}

export type Evidence = {
  object: 'evidence'
  id: string
  change: number
  kind: 'image' | 'recording' | 'preview' | 'test_results'
  caption: string
  upload: {
    id: string
    content_type: string
    size: number
    sha256: string
    content_url: string
  }
  created_by: Actor
  created_at: string
}

export type ExternalActor = {
  object: 'external_actor'
  provider: 'github' | 'gitlab' | 'codeberg'
  login: string
  name: string | null
  avatar_url: string | null
  url: string
  deleted: boolean
}

export type FileCommit = {
  object: 'file_commit'
  path: string
  branch: string
  sha: string | null
  parent: string
  change: Change | null
}

export type Finding = {
  object: 'finding'
  id: string
  label: string
  by: string
  severity: 'high' | 'medium' | 'low'
  state: 'open' | 'resolved' | 'dismissed'
  reason: string | null
  file: string
  line: number
  title: string
  body: string
  patch_set: number
  url: string
  suggestion: Suggestion | null
  prompt: string | null
  via: Via | null
  category:
    | 'security'
    | 'correctness'
    | 'reliability'
    | 'performance'
    | 'quality'
    | 'tests'
    | null
  rule: string | null
  tool: string | null
  created_at: string
}

export type ForkSync = {
  object: 'fork_sync'
  branch: string
  parent: string
  before: string | null
  after: string | null
  outcome: 'updated' | 'unchanged'
}

export type GitBlame = {
  object: 'blame'
  path: string
  ref: string
  lines: Array<{
    line: number
    sha: string
    author: {
      name: string
      email: string
    }
    date: string
    summary: string
    original_path: string
    original_line: number
  }>
  has_more: boolean
}

export type GitBlob = {
  object: 'blob'
  path: string
  ref: string
  size: number
  encoding: 'utf-8' | 'base64'
  content: string
}

export type GitCommit = {
  object: 'commit'
  sha: string
  url: string
  parents: Array<string>
  message: string
  author: {
    name: string
    email: string
  }
  committer: {
    name: string
    email: string
  }
  date: string
  actor: Actor | null
  change: number | null
  checks: 'pass' | 'fail' | null
  verification?: {
    state: 'verified' | 'unverified' | 'unsigned'
    reason:
      | 'malformed'
      | 'bad_signature'
      | 'unknown_key'
      | 'unsupported_key'
      | 'key_expired'
      | 'key_revoked'
      | null
    signer: string | null
    fingerprint: string | null
  }
}

export type GitCommitDiff = {
  object: 'commit_diff'
  sha: string
  base_sha: string | null
  stats: {
    files: number
    additions: number
    deletions: number
  }
  files: Array<{
    path: string
    state: 'added' | 'modified' | 'deleted'
    additions: number
    deletions: number
    patch: string
    truncated: boolean
  }>
}

export type GitCompare = {
  object: 'comparison'
  base: string
  head: string
  merge_base: string | null
  stats: {
    files: number
    additions: number
    deletions: number
  }
  files: Array<{
    path: string
    state: 'added' | 'modified' | 'deleted'
    additions: number
    deletions: number
    patch: string
    truncated: boolean
  }>
}

export type GitRef = {
  object: 'ref'
  kind: 'branch' | 'tag'
  name: string
  sha: string
  is_default: boolean
}

export type GitTree = {
  object: 'tree'
  ref: string
  path: string
  entries: Array<{
    name: string
    path: string
    type: 'tree' | 'blob'
    last_commit: {
      sha: string
      message: string
      date: string
    } | null
  }>
  has_more: boolean
}

export type GithubDevice = {
  object: 'github_device'
  device_code: string
  user_code: string
  verification_uri: string
  expires_in: number
  interval: number
}

export type GithubDeviceStatus = {
  object: 'github_device_status'
  status: 'pending' | 'slow_down' | 'authorized' | 'expired' | 'denied'
  interval: number | null
  access: string | null
  login: string | null
  expires_in: number | null
}

export type GithubOauth = {
  object: 'github_oauth'
  url: string
  install_url: string | null
}

export type GithubOauthResult = {
  object: 'github_oauth_result'
  access: string
  login: string
  expires_in: number
  return_to: string | null
}

export type GithubRepo = {
  object: 'github_repo'
  slug: string
  private: boolean
  default_branch: string
  linked: string | null
  size_bytes: number
}

export type Import = {
  object: 'import'
  repo: string
  host: 'github' | 'gitlab' | 'codeberg' | 'gitea'
  slug: string
  state: 'in-sync' | 'syncing' | 'behind' | 'failing'
  created_at: string
  warnings: Array<string>
}

export type ImportJob = {
  object: 'import_job'
  id: string
  provider: 'github' | 'gitlab' | 'codeberg'
  owner: string
  state: 'running' | 'done' | 'cancelled'
  total: number
  done: number
  failed: number
  items: Array<{
    slug: string
    state: 'queued' | 'running' | 'done' | 'failed' | 'skipped'
    repo: string | null
    error: string | null
    attempts: number
  }>
  created_at: string
  updated_at: string
}

export type Inbox = {
  object: 'inbox'
  items: Array<InboxItem>
  counts: {
    stopped: number
    failing: number
    blocked: number
    review: number
    handoff: number
    assigned: number
    mention: number
    total: number
  }
}

export type InboxItem = {
  object: 'inbox_item'
  id: string
  kind:
    | 'mirror_stopped'
    | 'secret_found'
    | 'main_failing'
    | 'change_blocked'
    | 'checks_failing'
    | 'review_requested'
    | 'pipeline_waiting'
    | 'runner_missing'
    | 'issue_assigned'
    | 'mention'
  severity:
    | 'stopped'
    | 'failing'
    | 'blocked'
    | 'review'
    | 'handoff'
    | 'assigned'
    | 'mention'
  title: string
  repo: string | null
  note: string
  action: 'open' | 'review' | 'fix' | 'retry' | 'resume' | 'answer'
  path: string
  subject: {
    type: 'change' | 'issue' | 'run'
    number: number
  } | null
  created_at: string
}

export type IntegrationConnection = {
  object: 'integration_connection'
  integration: string
  account: string
  key_hint: string | null
  connected_by: string
  connected_at: string
}

export type Invitation = {
  object: 'invitation'
  id: string
  account: string
  email: string
  role: 'owner' | 'admin' | 'member'
  invited_by: string
  created_at: string
  expires_at: string
  url: string
}

export type Issue = {
  object: 'issue'
  id: string
  number: number
  url: string
  html_url: string
  repo: RepoRef
  title: string
  body: string
  state: 'open' | 'closed'
  author: Actor
  labels: Array<string>
  assignees: Array<Actor>
  comments: number
  closed_at: string | null
  closed_as: 'completed' | 'not_planned' | 'duplicate' | null
  milestone: number | null
  parent: number | null
  sub_issues: {
    total: number
    closed: number
  } | null
  locked: {
    reason: 'off-topic' | 'too heated' | 'resolved' | 'spam'
    by: string
    at: string
  } | null
  created_at: string
  updated_at: string
  version: number
}

export type IssueComment = {
  object: 'issue_comment'
  id: string
  issue: number
  author: Actor
  body: string
  created_at: string
  updated_at: string
  version: number
}

export type IssueEvidence = {
  object: 'issue_evidence'
  id: string
  issue: number
  kind: 'image' | 'recording'
  caption: string
  upload: {
    id: string
    content_type: string
    size: number
    sha256: string
    content_url: string
  }
  created_by: Actor
  created_at: string
}

export type IssueTemplate = {
  object: 'issue_template'
  path: string
  name: string
  about: string
  title: string
  labels: Array<string>
  assignees: Array<string>
  body: string
}

export type Label = {
  object: 'label'
  id: string
  name: string
  color: 'gray' | 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple'
  description: string
  issues: number
  created_at: string
}

export type Landability = {
  object: 'landability'
  change: number
  patch_set: number
  tree: string
  landable: boolean
  blockers: Array<Requirement>
  requirements: Array<Requirement>
  landing: Landing
  verification: {
    state: 'pending' | 'passed' | 'failed'
    checks: Array<{
      name: string
      state: 'pass' | 'fail' | 'pending'
    }>
  } | null
}

export type Landing = {
  strategy: 'squash' | 'rebase' | 'merge'
  fresh_approvals: boolean
  resolve: 'author' | 'any_reviewer'
  verify: 'before' | 'after'
  steps: Array<Record<string, unknown>>
  trust?: {
    tests?: boolean
    lint?: boolean
    typecheck?: boolean
    coverage?: number
    proof?:
      | boolean
      | Array<
          | 'tla'
          | 'dafny'
          | 'lean'
          | 'kani'
          | 'coq'
          | 'isabelle'
          | 'fstar'
          | 'other'
        >
    vulnerabilities?: 'high' | 'any'
    signed?: boolean
  }
}

export type Limits = {
  object: 'limits'
  pools: Array<{
    name: string
    limit: number
    window_seconds: number
  }>
  plan_multipliers: Array<{
    plan: 'free' | 'solo' | 'team' | 'business'
    name: string
    multiplier: number
  }>
  page: {
    default: number
    max: number
  }
  concurrency: {
    per_token_per_node: number
  }
  body_bytes: number
  batch_size: number
  wait_seconds: number
  idempotency_key_hours: number
}

export type LinkedAccount = {
  object: 'linked_account'
  account: string
  host: 'github' | 'gitlab' | 'codeberg' | 'gitea'
  login: string
  instance: string | null
  verified: boolean
  linked_at: string
}

export type Member = {
  object: 'member'
  account: string
  handle: string
  name: string
  role: 'owner' | 'admin' | 'member'
  url: string
}

export type MergeQueue = {
  object: 'merge_queue'
  repo: string
  base: string
  data: Array<{
    position: number
    change: number
    title: string
    branch: string
    author: string
    queued_by: string
    queued_at: string
    policy: 'met' | 'pending' | 'blocked'
    together: {
      state: 'pass' | 'fail' | 'pending' | 'conflict' | 'untestable'
      sha: string | null
      branch: string
      ahead: Array<number>
      failed: Array<string>
      waiting: Array<string>
      reason: string | null
    } | null
    url: string
  }>
  speculation: boolean
}

export type Milestone = {
  object: 'milestone'
  id: string
  number: number
  title: string
  description: string
  state: 'open' | 'closed'
  due_on: string | null
  open_issues: number
  closed_issues: number
  created_at: string
  updated_at: string
  closed_at: string | null
  version: number
}

export type Mirror = {
  object: 'mirror'
  id: string
  host: string
  slug: string
  direction: 'push' | 'pull' | 'two-way'
  state: 'in-sync' | 'syncing' | 'behind' | 'failing'
  detail: string | null
  last_sync_at: string
  url: string
  created_at: string
  paused: boolean
}

export type Notification = {
  object: 'notification'
  id: string
  kind: 'handoff' | 'review' | 'mention' | 'release' | 'ci' | 'issue' | 'import'
  title: string
  repo: string | null
  html_url: string
  unread: boolean
  created_at: string
}

export type NotificationCount = {
  object: 'notification_count'
  unread: number
}

export type NotificationPreferences = {
  object: 'notification_preferences'
  handoff: boolean
  review: boolean
  mention: boolean
  release: boolean
  ci: boolean
  issue: boolean
  import: boolean
  digest: boolean
}

export type NumberRef = {
  object: 'number_ref'
  number: number
  type: 'change' | 'issue'
  url: string
}

export type OAuthApp = {
  object: 'oauth_app'
  id: string
  client_id: string
  owner: string
  name: string
  description: string
  homepage: string | null
  redirect_uris: Array<string>
  authorize_url: string
  created_at: string
  updated_at: string
}

export type Operation = {
  object: 'operation'
  id: string
  kind: string
  state: 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled'
  progress: {
    done: number
    total: number
  } | null
  result: {
    object: string
    id: string
    url: string
  } | null
  error: Record<string, unknown> | null
  url: string
  created_at: string
  finished_at: string | null
  steps: Array<{
    name: string
    kind: 'land' | 'run_pipeline' | 'webhook'
    target: string
    state: 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped'
    detail: string
    finished_at: string | null
  }>
}

export type OrgSecurity = {
  object: 'organization_security'
  account: string
  require_two_factor: boolean
  without_two_factor: Array<{
    handle: string
    role: 'owner' | 'admin' | 'member'
  }> | null
}

export type PatchSet = {
  object: 'patch_set'
  number: number
  change: number
  sha: string
  tree: string
  note: string
  author: Actor
  files: number
  url: string
  via: Via | null
  created_at: string
}

export type PatchSetComparison = {
  object: 'patch_set_comparison'
  change: number
  from: number
  to: number
  files: Array<{
    path: string
    status: 'added' | 'modified' | 'removed'
    additions: number
    deletions: number
  }>
  unchanged_files: number
}

export type PatchSetFiles = {
  object: 'patch_set_files'
  change: number
  patch_set: number
  available: boolean
  files: Array<{
    path: string
    base: string | null
    content: string | null
  }>
}

export type Person = {
  object: 'person'
  handle: string
  name: string
  bio: string
  followers: number
  repositories: number
  stars: number
  languages: Array<string>
  html_url: string
  viewer_follows: boolean | null
}

export type PipelineJob = {
  object: 'pipeline_job'
  run: number
  job: number
  name: string
  workflow: string
  file: string
  branch: string
  sha: string
  steps: Array<{
    number: number
    name: string
  }>
  url: string
  runs_on: Array<string>
  runner_id: string | null
  lease_expires_at: string | null
  inputs: Record<string, string>
  environment: 'development' | 'preview' | 'production' | null
}

export type PipelineLog = {
  object: 'pipeline_log'
  run: number
  job: string
  step: string
  status:
    | 'queued'
    | 'running'
    | 'waiting'
    | 'success'
    | 'failure'
    | 'canceled'
    | 'skipped'
  lines: Array<{
    text: string
    level: 'cmd' | 'info' | 'dim' | 'ok' | 'warn' | 'error' | null
  }>
}

export type PipelineRun = {
  object: 'pipeline_run'
  id: string
  number: number
  url: string
  html_url: string
  workflow: string
  file: string
  title: string
  branch: string
  sha: string
  status: 'queued' | 'running' | 'waiting' | 'success' | 'failure' | 'canceled'
  trigger: 'push' | 'change' | 'tag' | 'schedule' | 'manual' | 'event'
  actor: string
  started_at: string
  finished_at: string | null
  duration_ms: number | null
  jobs: Array<{
    name: string
    runner: string
    status:
      | 'queued'
      | 'running'
      | 'waiting'
      | 'success'
      | 'failure'
      | 'canceled'
      | 'skipped'
    duration_ms: number
    runs_on: Array<string>
    runner_id: string | null
    lease_expires_at: string | null
    waiting_for_labels: Array<string> | null
    wait: PipelineWait | null
    environment: {
      name: 'development' | 'preview' | 'production'
      approval: {
        state: 'pending' | 'approved' | 'rejected'
        by: string | null
        at: string | null
        comment: string | null
      } | null
    } | null
    steps: Array<{
      name: string
      status:
        | 'queued'
        | 'running'
        | 'waiting'
        | 'success'
        | 'failure'
        | 'canceled'
        | 'skipped'
      duration_ms: number
      lines: number
      log_url: string
      wait: PipelineWait | null
    }>
  }> | null
  runs_on_pending: boolean
  inputs: Record<string, string> | null
  artifacts: Array<Artifact>
  annotations: Array<{
    level: 'error' | 'warn'
    text: string
    job: string
    step: string
  }>
  version: number
}

export type PipelineWait = {
  kind: 'person' | 'agent' | 'approval'
  reason: string
  target: string | null
  expires_at: string
}

export type PolicyEvaluation = {
  object: 'policy_evaluation'
  change: number
  tree: string
  state: 'met' | 'blocked' | 'pending'
  requirements: Array<Requirement>
  assumed: Array<string>
}

export type PolicyException = {
  object: 'policy_exception'
  id: string
  rule: string
  who: string
  reason: string
  created_by: string
  created_at: string
  expires_at: string
}

export type PolicyProposal = {
  object: 'policy_proposal'
  change: number | null
  url: string | null
  patch_set: number | null
  created: boolean
  edits: Array<Record<string, unknown>>
  diff: string
}

export type PolicySet = {
  object: 'policy_set'
  repo: string
  file: string
  yaml: string
  rules: Array<{
    id: string
    name: string
    mode: 'enforce' | 'dry-run' | 'off'
    when: string
    requires: Array<string>
    evaluated: number
    blocked: number
    custom: boolean
    would_block: Array<{
      change: number
      title: string
      why: string
    }>
  }>
  exceptions: Array<PolicyException>
  large_change_lines: number
  version: number
  source: {
    state: 'settings' | 'file' | 'errors'
    sha: string | null
    errors: Array<{
      path: string
      line: number | null
      message: string
    }>
    pending: Array<{
      change: number
      title: string
      author: string
      url: string
    }>
  }
  landing: Landing
}

export type Presence = {
  object: 'presence'
  kind: 'change' | 'issue'
  number: number
  interval: number
  viewers: Array<{
    actor: Actor
    path: string | null
    seen_at: string
  }>
}

export type Principal = {
  object: 'principal'
  token: string
  login: string
  acting_as: string
  device: string
  scopes: Array<string>
  repos: Array<string> | null
  expires_at: string
  rate_multiplier: number
  pools: Array<{
    name: string
    limit: number
    window_seconds: number
  }>
}

export type Problem = {
  type: string
  title: string
  status: number
  code: string
  detail: string
  hint: string
  retryable: boolean
  exit_code: number
  request_id: string
  errors?: Array<{
    pointer: string
    code: string
    message: string
  }>
}

export type Profile = {
  object: 'profile'
  handle: string
  name: string
  kind: 'person' | 'organization'
  bio: string
  followers: number
  following: number
  viewer_follows: boolean | null
  contributions: {
    total: number
    private: number
    by_month: Array<{
      month: string
      count: number
    }>
    by_day: Array<number>
    by_weekday: Array<{
      day: string
      commits: number
      reviews: number
    }>
  }
  work: Array<{
    axis: string
    value: number
  }>
  languages: Array<{
    name: string
    percent: number
  }>
  repositories: number
  releases: number
  downloads: number
  agent_share: number | null
  activity: Array<{
    kind: 'push' | 'review' | 'change' | 'issue' | 'release'
    title: string
    repo: string
    at: string
  }>
  activity_hidden: boolean
}

export type ProfileDocument = {
  object: 'profile_document'
  handle: string
  version: number
  source: string
  name: string
  bio: string
  status: string | null
  links: Array<{
    label: string
    url: string
  }>
  pinned: Array<string>
  show_achievements: boolean
  markdown: string
  updated_at: string | null
  updated_by: string | null
}

export type ProfileVersion = {
  object: 'profile_version'
  version: number
  source: string
  by: string
  created_at: string
}

export type Provenance = {
  object: 'provenance'
  path: string
  line: number
  ref: string
  commit: {
    sha: string
    message: string
    author: {
      name: string
      email: string
    }
    date: string
  } | null
  change: {
    number: number
    title: string
    state: 'draft' | 'open' | 'landed' | 'abandoned'
    url: string
    html_url: string
  } | null
  patch_set: number | null
  via: Via | null
}

export type ProviderAudit = {
  object: 'provider_audit'
  provider: 'github' | 'gitlab' | 'codeberg'
  action:
    | 'connected'
    | 'reconnected'
    | 'disconnected'
    | 'imported'
    | 'adopted'
    | 'unlinked'
    | 'relinked'
    | 'published'
    | 'needs_reconnect'
  repo: string | null
  detail: string | null
  at: string
}

export type ProviderConnection = {
  object: 'provider_connection'
  provider: 'github' | 'gitlab' | 'codeberg'
  instance: string
  login: string
  state: 'ok' | 'needs_reconnect'
  problem: string | null
  scopes: Array<string>
  repos: number
  connected_at: string
}

export type ProviderLink = {
  object: 'provider_link'
  repo: string
  provider: 'github' | 'gitlab' | 'codeberg'
  slug: string
  url: string
  state: 'syncing' | 'linked' | 'delayed' | 'broken' | 'archived' | 'gone'
  problem: string | null
  warnings: Array<string>
  lfs: boolean
  connection: {
    handle: string
    login: string
    state: 'ok' | 'needs_reconnect'
  } | null
  adoptable: boolean
  linked_by: string
  last_sync_at: string | null
  last_pull_at: string | null
  items_imported_at: string | null
}

export type ProviderOauth = {
  object: 'provider_oauth'
  provider: 'github' | 'gitlab' | 'codeberg'
  url: string
}

export type ProviderOauthResult = {
  object: 'provider_oauth_result'
  connection: ProviderConnection
  return_to: string | null
}

export type ProviderRepo = {
  object: 'provider_repo'
  provider: 'github' | 'gitlab' | 'codeberg'
  slug: string
  private: boolean
  archived: boolean
  fork: boolean
  default_branch: string
  description: string
  size_bytes: number
  can_push: boolean | null
  linked: string | null
}

export type ProviderRepoPage = {
  object: 'list'
  data: Array<ProviderRepo>
  has_more: boolean
  next_cursor: string | null
}

export type PublicSshKey = {
  object: 'public_key'
  id: string
  key: string
  type:
    | 'ssh-ed25519'
    | 'sk-ssh-ed25519@openssh.com'
    | 'ecdsa-sha2-nistp256'
    | 'ecdsa-sha2-nistp384'
    | 'ecdsa-sha2-nistp521'
    | 'sk-ecdsa-sha2-nistp256@openssh.com'
    | 'ssh-rsa'
    | 'pgp'
  fingerprint: string
}

export type Reactions = {
  object: 'reactions'
  subject: string
  counts: Array<{
    reaction:
      | '+1'
      | '-1'
      | 'laugh'
      | 'hooray'
      | 'confused'
      | 'heart'
      | 'rocket'
      | 'eyes'
    count: number
    mine: boolean
  }>
}

export type Reference = {
  object: 'reference'
  change: number
  title: string
  state: 'draft' | 'open' | 'landed' | 'abandoned'
  closes: boolean
  url: string
}

export type Release = {
  object: 'release'
  id: string
  tag: string
  url: string
  html_url: string
  channel: 'stable' | 'beta' | 'nightly'
  title: string
  notes: {
    added: Array<string>
    changed: Array<string>
    fixed: Array<string>
  }
  body: string | null
  signed: boolean
  commit: string | null
  withdrawn: {
    reason: string
    at: string
  } | null
  assets: Array<ReleaseAsset>
  downloads: number
  author: Actor
  published_at: string
  draft: boolean
  prerelease: boolean
  immutable: boolean
  version: number
}

export type ReleaseAsset = {
  name: string
  platform: 'macos' | 'windows' | 'linux'
  arch: string
  size: number
  downloads: number
  sha256: string
  content_url: string | null
  source_url: string | null
}

export type ReleaseNotesDraft = {
  object: 'release_notes'
  since: string | null
  notes: {
    added: Array<string>
    changed: Array<string>
    fixed: Array<string>
  }
  changes: Array<number>
}

export type RemoteComment = {
  object: 'remote_comment'
  author: ExternalActor | null
  body: string
  created_at: string
  updated_at: string
  removed: {
    at: string
    by: ExternalActor | null
  } | null
}

export type RemoteIssue = {
  object: 'remote_issue'
  provider: 'github' | 'gitlab' | 'codeberg'
  number: number
  title: string
  body: string
  state: 'open' | 'closed'
  author: ExternalActor | null
  labels: Array<string>
  comments: number
  url: string
  created_at: string
  updated_at: string
  closed_at: string | null
  removed: {
    at: string
    by: ExternalActor | null
  } | null
}

export type RemotePatch = {
  object: 'remote_patch'
  number: number
  text: string
  truncated: boolean
}

export type RemotePull = {
  object: 'remote_pull'
  provider: 'github' | 'gitlab' | 'codeberg'
  number: number
  title: string
  body: string
  state: 'draft' | 'open' | 'landed' | 'abandoned'
  author: ExternalActor | null
  head_ref: string
  head_sha: string
  base_ref: string
  from_fork: boolean
  commits_here: boolean | null
  has_patch: boolean
  comments: number
  url: string
  created_at: string
  updated_at: string
  closed_at: string | null
  landed_at: string | null
  removed: {
    at: string
    by: ExternalActor | null
  } | null
}

export type RemoteRelease = {
  object: 'remote_release'
  provider: 'github' | 'gitlab' | 'codeberg'
  tag: string
  name: string
  body: string
  draft: boolean
  prerelease: boolean
  author: ExternalActor | null
  url: string
  created_at: string
  published_at: string | null
  removed: {
    at: string
    by: ExternalActor | null
  } | null
}

export type Repo = {
  object: 'repo'
  id: string
  owner: string
  name: string
  full_name: string
  description: string
  visibility: 'public' | 'private'
  default_branch: string
  stars: number
  stars_today: number
  forks: number
  fork: boolean
  parent: string | null
  upstream: {
    host: 'github' | 'gitlab' | 'codeberg' | 'gitea'
    slug: string
  } | null
  install: string | null
  category: 'Developer tools' | 'Apps' | 'Infrastructure' | 'Databases' | null
  topics: Array<string>
  interaction_limit: {
    level: 'existing_users' | 'contributors' | 'collaborators'
    expires_at: string
    by: string
  } | null
  language: string | null
  languages: Array<{
    name: string
    percent: number
  }>
  license: string | null
  website: string | null
  docs_url: string | null
  maintainers: Array<string>
  declined_models: Array<string>
  auto_land: boolean
  dependency_lookups: boolean
  queue_speculation: boolean
  immutable_releases: boolean
  delete_branch_on_land: boolean
  github_bot_writes: boolean
  vouched: Array<string>
  denounced: Array<{
    handle: string
    reason: string
  }>
  open_changes: number
  open_issues: number
  url: string
  html_url: string
  created_at: string
  updated_at: string
  version: number
}

export type RepoInsights = {
  object: 'repo_insights'
  repo: string
  commits: {
    total: number
    by_week: Array<number>
    by_model: Array<{
      model: string | null
      count: number
    }>
  }
  contributors: number
  downloads: {
    total: number
    daily: Array<number>
    change: number | null
  }
  stars: {
    total: number
    today: number
  }
  issues: {
    open: number
    closed: number
  }
  changes: {
    open: number
    landed: number
    abandoned: number
  }
}

export type RepoIntegration = {
  object: 'repo_integration'
  integration: string
  enabled: boolean
}

export type RepoPermission = {
  object: 'repo_permission'
  read: boolean
  write: boolean
  admin: boolean
}

export type RepoRef = {
  object: 'repo'
  id: string
  full_name: string
  url: string
}

export type Report = {
  object: 'report'
  id: string
  repo: string
  subject: string
  reason: 'spam' | 'abuse' | 'off-topic' | 'other'
  note: string
  by: string
  state: 'open' | 'resolved' | 'dismissed'
  resolved_by: string | null
  created_at: string
}

export type RepositoryInvitation = {
  object: 'repository_invitation'
  id: string
  repo: string
  invited_by: string
  created_at: string
  expires_at: string
  html_url: string
}

export type Requirement = {
  id: string
  rule: string
  state: 'pass' | 'fail' | 'pending' | 'na'
  detail: string
  needs: Record<string, unknown> | null
  blocking: Array<string>
}

export type Review = {
  object: 'review'
  id: string
  actor: Actor
  state: 'approved' | 'commented' | 'changes'
  patch_set: number
  carries_to_head: boolean
  body: string
  via: Via | null
  created_at: string
}

export type Root = {
  object: 'api'
  name: string
  version: string
  versions: Array<string>
  links: Record<string, string>
}

export type Runner = {
  object: 'runner'
  id: string
  name: string
  account: string
  kind: 'self-hosted' | 'hosted'
  provider: string | null
  labels: Array<string>
  repos: Array<string> | null
  concurrency: number
  status: 'online' | 'busy' | 'offline' | 'disabled'
  current_jobs: number
  last_seen_at: string | null
  created_at: string
  created_by: string
  secret: string | null
  url: string
  html_url: string
}

export type RunnerJob = {
  object: 'runner_job'
  repo: string
  run: number
  job: number
  name: string
  status:
    | 'queued'
    | 'running'
    | 'waiting'
    | 'success'
    | 'failure'
    | 'canceled'
    | 'skipped'
  lease_expires_at: string | null
  url: string
}

export type SarifImport = {
  object: 'sarif_import'
  raised: Array<Finding>
  skipped: Array<{
    file: string | null
    line: number | null
    reason: string
  }>
}

export type SavedView = {
  object: 'saved_view'
  id: string
  scope: 'issues' | 'work'
  repo: string | null
  name: string
  query: Record<string, string>
  created_at: string
  updated_at: string
}

export type SearchResult = {
  object: 'search_result'
  type: 'change' | 'issue' | 'repo'
  id: string
  number: number | null
  repo: string
  title: string
  state: string
  snippet: string | null
  score: number
  url: string
  updated_at: string
}

export type SecretAlert = {
  object: 'secret_alert'
  id: string
  repo: string
  rule: string
  rule_name: string
  path: string
  line: number
  fingerprint: string
  hint: string
  sha: string
  ref: string
  pushed_by: string
  state: 'open' | 'resolved' | 'blocked'
  bypass: {
    by: string
    reason: string
  } | null
  resolution: 'removed' | 'revoked' | 'false_positive' | 'used_in_tests' | null
  resolved_by: string | null
  note: string | null
  created_at: string
  updated_at: string
}

export type SecretBypass = {
  object: 'secret_bypass'
  id: string
  repo: string
  fingerprint: string
  by: string
  reason: string
  created_at: string
  expires_at: string
}

export type SecurityEvent = {
  object: 'security_event'
  id: string
  action:
    | 'account_created'
    | 'signed_in'
    | 'sign_in_failed'
    | 'password_changed'
    | 'password_reset'
    | 'email_changed'
    | 'two_factor_enabled'
    | 'two_factor_disabled'
    | 'recovery_codes_regenerated'
    | 'session_revoked'
    | 'sessions_revoked'
    | 'ssh_key_added'
    | 'ssh_key_removed'
  at: string
  ip: string | null
  user_agent: string | null
  detail: string | null
}

export type SshKey = {
  object: 'ssh_key'
  id: string
  title: string
  key: string
  type:
    | 'ssh-ed25519'
    | 'sk-ssh-ed25519@openssh.com'
    | 'ecdsa-sha2-nistp256'
    | 'ecdsa-sha2-nistp384'
    | 'ecdsa-sha2-nistp521'
    | 'sk-ecdsa-sha2-nistp256@openssh.com'
    | 'ssh-rsa'
    | 'pgp'
  fingerprint: string
  created_at: string
}

export type Star = {
  object: 'star'
  repo: string
  starred: boolean
  stars: number
}

export type StateChange = {
  object: 'state_change'
  from: string | null
  to: string
}

export type Status = {
  object: 'status'
  state: 'up' | 'degraded' | 'down'
  since: string
  services: Array<{
    id: string
    name: string
    note: string
    state: 'up' | 'degraded' | 'down'
    detail: string | null
    uptime: number | null
    requests: number
    errors: number
    p50_ms: number | null
    p95_ms: number | null
    days: Array<{
      date: string
      requests: number
      errors: number
    }>
  }>
  incidents: Array<{
    service: string
    date: string
    title: string
    state: 'open' | 'resolved'
    detail: string
  }>
  counts: {
    accounts: number
    repositories: number
    changes: number
    issues: number
  }
}

export type Suggestion = {
  summary: string
  file: string
  replace: Array<string>
  after: string | null
  lines: Array<string>
}

export type Sync = {
  object: 'sync'
  cursor: string
  objects: Array<Record<string, unknown>>
  deleted: Array<{
    object: string
    id: string
  }>
  has_more: boolean
  reset: boolean
}

export type Team = {
  object: 'team'
  id: string
  org: string
  slug: string
  name: string
  description: string
  members: Array<string>
  repos: Array<{
    full_name: string
    permission: 'read' | 'write'
  }>
  url: string
  created_at: string
  updated_at: string
  version: number
}

export type TestCase = {
  suite: string
  name: string
  ms: number
  base: 'pass' | 'fail' | 'skip' | 'missing'
  head: 'pass' | 'fail' | 'skip'
}

export type TimelineEntry = {
  object: 'timeline_entry'
  id: string
  kind:
    | 'patch_set'
    | 'comment'
    | 'review'
    | 'finding'
    | 'check'
    | 'guide'
    | 'evidence'
    | 'state_change'
    | 'reference'
  created_at: string
  actor: Actor | null
  via: Via | null
  summary: string
  item:
    | PatchSet
    | ChangeComment
    | Review
    | Finding
    | CheckRun
    | IssueComment
    | Evidence
    | IssueEvidence
    | ChangeGuide
    | StateChange
    | Reference
}

export type Token = {
  object: 'token'
  id: string
  name: string
  kind: 'personal'
  device: string | null
  scopes: Array<string>
  repos: Array<string> | null
  paths: Array<string> | null
  prefix: string
  secret: string | null
  url: string
  expires_at: string
  created_at: string
  last_used_at: string | null
}

export type TriggerSet = {
  object: 'trigger_set'
  repo: string
  path: string
  sha: string | null
  files: Array<{
    path: string
    html_url: string
  }>
  triggers: Array<{
    id: string
    on: Array<string>
    filter: {
      paths: Array<string> | null
      labels: Array<string> | null
      actor: Array<string> | null
      model: Array<string> | null
    }
    action: {
      run: string
    }
    file: string
    html_url: string
  }>
  errors: Array<{
    file: string
    path: string
    line: number | null
    message: string
  }>
  recent: Array<{
    trigger: string
    event_sequence: number
    state: 'started' | 'failed' | 'capped' | 'waiting'
    run: number | null
    error: string | null
    at: string
  }>
}

export type Upload = {
  object: 'upload'
  id: string
  filename: string
  content_type: string
  size: number
  purpose: 'evidence' | 'release'
  state: 'pending' | 'uploaded'
  sha256: string | null
  upload_url: string | null
  content_url: string | null
  expires_at: string
  url: string
  created_at: string
}

export type Via = {
  machine: string | null
  tool: string | null
  model: string | null
}

export type Watch = {
  object: 'watch'
  subject: string | null
  level: 'all' | 'participating' | 'none' | null
  repository_level: 'all' | 'participating' | 'none' | null
  effective: 'all' | 'participating' | 'none'
}

export type Webhook = {
  object: 'webhook'
  id: string
  repo: string
  endpoint: string
  description: string
  events: Array<string>
  active: boolean
  disabled_reason: string | null
  secret: string | null
  last_delivery: {
    id: string
    state: 'pending' | 'succeeded' | 'failed'
    at: string
  } | null
  html_url: string
  url: string
  created_at: string
  updated_at: string
  version: number
}

export type WorkCounts = {
  object: 'work_counts'
  needs: number
  everything: number
  unread: number
}

export type WorkItem = {
  object: 'work_item'
  id: string
  section: 'needs' | 'everything' | 'notifications'
  type: 'change' | 'issue' | 'run' | 'mirror' | 'notification' | 'secret'
  kind: string
  title: string
  repo: string | null
  number: number | null
  state: string
  severity:
    | 'stopped'
    | 'failing'
    | 'blocked'
    | 'review'
    | 'handoff'
    | 'assigned'
    | 'mention'
    | null
  action: 'open' | 'review' | 'fix' | 'retry' | 'resume' | 'answer' | null
  author: string | null
  labels: Array<string>
  note: string | null
  unread: boolean
  path: string
  updated_at: string
}

export type Workflow = {
  object: 'workflow'
  name: string
  file: string
  dispatch: {
    inputs: Array<DispatchInput>
  } | null
}

export interface Operations {
  'access_rules.delete': {
    input: {
      owner: string
      repo: string
      rule: string
    }
    output: void
  }
  'access_rules.list': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<AccessRule>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'access_rules.put': {
    input: {
      owner: string
      repo: string
      rule: string
      body: {
        kind: 'branch' | 'path'
        patterns: Array<string>
        except?: Array<string>
        readers: Array<string>
      }
    }
    output: AccessRule
  }
  'accounts.create': {
    input: {
      body: {
        handle: string
        name?: string
        bio?: string
      }
    }
    output: Account
  }
  'accounts.get': {
    input: {
      handle: string
      fields?: string
    }
    output: Account
  }
  'accounts.list': {
    input: Record<string, never>
    output: {
      object: 'list'
      data: Array<Account>
      has_more: false
      next_cursor: null
    }
  }
  'accounts.profile': {
    input: {
      handle: string
    }
    output: Profile
  }
  'accounts.update': {
    input: {
      handle: string
      body: {
        name?: string
        bio?: string
      }
    }
    output: Account
  }
  'achievements.list': {
    input: {
      handle: string
    }
    output: Achievements
  }
  'api.batch': {
    input: {
      body: {
        requests: Array<{
          id: string
          method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
          path: string
          body?: unknown
        }>
      }
    }
    output: BatchResult
  }
  'api.errors': {
    input: Record<string, never>
    output: ErrorCatalog
  }
  'api.limits': {
    input: Record<string, never>
    output: Limits
  }
  'api.openapi': {
    input: Record<string, never>
    output: Record<string, unknown>
  }
  'api.root': {
    input: Record<string, never>
    output: Root
  }
  'apps.create': {
    input: {
      body: {
        name: string
        redirect_uris: Array<string>
        homepage?: string | null
        description?: string
      }
    }
    output: OAuthApp
  }
  'apps.delete': {
    input: {
      id: string
    }
    output: void
  }
  'apps.list': {
    input: Record<string, never>
    output: {
      object: 'list'
      data: Array<OAuthApp>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'apps.update': {
    input: {
      id: string
      body: {
        name?: string
        redirect_uris?: Array<string>
        homepage?: string | null
        description?: string
      }
    }
    output: OAuthApp
  }
  'auth.principal': {
    input: Record<string, never>
    output: Principal
  }
  'authorizations.list': {
    input: Record<string, never>
    output: {
      object: 'list'
      data: Array<Authorization>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'authorizations.revoke': {
    input: {
      id: string
    }
    output: void
  }
  'blocks.add': {
    input: {
      account: string
      handle: string
    }
    output: void
  }
  'blocks.list': {
    input: {
      account: string
    }
    output: {
      object: 'list'
      data: Array<Block>
      has_more: false
      next_cursor: null
    }
  }
  'blocks.remove': {
    input: {
      account: string
      handle: string
    }
    output: void
  }
  'change_comments.address': {
    input: {
      owner: string
      repo: string
      number: string
      comment: string
      body: {
        patch_set?: number
        note?: string
      }
    }
    output: ChangeComment
  }
  'change_comments.create': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        body: string
        file?: string
        line?: number
        patch_set?: number
        reply_to?: string
        quote?: string
      }
    }
    output: ChangeComment
  }
  'change_comments.delete': {
    input: {
      owner: string
      repo: string
      number: string
      comment: string
    }
    output: void
  }
  'change_comments.list': {
    input: {
      owner: string
      repo: string
      number: string
      file?: string
      unresolved?: 'true' | 'false'
      wait?: number
    }
    output: {
      object: 'list'
      data: Array<ChangeComment>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'change_comments.update': {
    input: {
      owner: string
      repo: string
      number: string
      comment: string
      body: {
        body?: string
        resolved?: boolean
      }
    }
    output: ChangeComment
  }
  'changes.abandon': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: Change
  }
  'changes.approve_runs': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: Change
  }
  'changes.auto_merge.cancel': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: Change
  }
  'changes.auto_merge.set': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: Change
  }
  'changes.conflicts.get': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: ChangeConflicts
  }
  'changes.conflicts.resolve': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        expected_head: string
        files: Record<string, string | null>
      }
    }
    output: PatchSet
  }
  'changes.create': {
    input: {
      owner: string
      repo: string
      body: {
        branch: string
        head_repo?: string
        base?: string
        title?: string
        description?: string
        expects?: {
          areas?: Array<
            | 'rules'
            | 'ci'
            | 'dependencies'
            | 'environment'
            | 'database'
            | 'api'
            | 'infrastructure'
          >
          checks?: Array<
            | 'test'
            | 'lint'
            | 'typecheck'
            | 'coverage'
            | 'proof'
            | 'build'
            | 'scan'
          >
        }
        draft?: boolean
        sha?: string
        message?: string
        addresses?: Array<{
          comment: string
          note?: string
        }>
      }
    }
    output: Change
  }
  'changes.get': {
    input: {
      owner: string
      repo: string
      number: string
      expand?: string
      fields?: string
      wait?: number
    }
    output: Change
  }
  'changes.guide.get': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: ChangeGuide
  }
  'changes.guide.put': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        summary: string
        order: Array<{
          path: string
          why?: string
          risk?: 'low' | 'medium' | 'high'
        }>
        patch_set?: number
      }
    }
    output: ChangeGuide
  }
  'changes.land': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        expected_tree: string
      }
    }
    output: Change | Operation
  }
  'changes.landability': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: Landability
  }
  'changes.list': {
    input: {
      owner: string
      repo: string
      limit?: number
      cursor?: string
      state?: string
      author?: string
      label?: string
      branch?: string
      sort?: '-updated_at' | 'updated_at' | '-number' | 'number'
      expand?: string
      fields?: string
      wait?: number
    }
    output: {
      object: 'list'
      data: Array<Change>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'changes.lock': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        reason: 'off-topic' | 'too heated' | 'resolved' | 'spam'
      }
    }
    output: Change
  }
  'changes.mark_ready': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: Change
  }
  'changes.presence.get': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: Presence
  }
  'changes.presence.put': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        session: string
        path?: string | null
        leave?: boolean
      }
    }
    output: Presence
  }
  'changes.queue.join': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: Change
  }
  'changes.queue.leave': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: Change
  }
  'changes.restore': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: Change
  }
  'changes.revert': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        draft?: boolean
      }
    }
    output: Change
  }
  'changes.seen.get': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: ChangeSeen
  }
  'changes.seen.put': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        paths: Array<string>
        seen?: boolean
      }
    }
    output: ChangeSeen
  }
  'changes.timeline': {
    input: {
      owner: string
      repo: string
      number: string
      limit?: number
      cursor?: string
    }
    output: {
      object: 'list'
      data: Array<TimelineEntry>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'changes.unlock': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: Change
  }
  'changes.update': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        title?: string
        description?: string
        labels?: Array<string>
        expects?: {
          areas?: Array<
            | 'rules'
            | 'ci'
            | 'dependencies'
            | 'environment'
            | 'database'
            | 'api'
            | 'infrastructure'
          >
          checks?: Array<
            | 'test'
            | 'lint'
            | 'typecheck'
            | 'coverage'
            | 'proof'
            | 'build'
            | 'scan'
          >
        } | null
      }
    }
    output: Change
  }
  'checks.list': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: {
      object: 'list'
      data: Array<CheckRun>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'checks.report': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        key: string
        state: 'pending' | 'pass' | 'fail'
        tree: string
        name?: string
        details_url?: string
        cases?: Array<TestCase>
        kind?:
          | 'test'
          | 'lint'
          | 'typecheck'
          | 'coverage'
          | 'proof'
          | 'build'
          | 'scan'
        coverage?: number
        proof?: {
          tool:
            | 'tla'
            | 'dafny'
            | 'lean'
            | 'kani'
            | 'coq'
            | 'isabelle'
            | 'fstar'
            | 'other'
          properties?: number
          proved?: number
          evidence?: string
        }
      }
    }
    output: CheckRun
  }
  'codeowners.get': {
    input: {
      owner: string
      repo: string
    }
    output: Codeowners
  }
  'collaborators.invite': {
    input: {
      owner: string
      repo: string
      login: string
    }
    output: Collaborator
  }
  'collaborators.list': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<Collaborator>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'collaborators.remove': {
    input: {
      owner: string
      repo: string
      login: string
    }
    output: void
  }
  'comments.create': {
    input: {
      owner: string
      repo: string
      number: number
      body: {
        body: string
      }
    }
    output: IssueComment
  }
  'comments.delete': {
    input: {
      owner: string
      repo: string
      comment: string
    }
    output: void
  }
  'comments.list': {
    input: {
      owner: string
      repo: string
      number: number
      limit?: number
      cursor?: string
      wait?: number
    }
    output: {
      object: 'list'
      data: Array<IssueComment>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'comments.update': {
    input: {
      owner: string
      repo: string
      comment: string
      body: {
        body: string
      }
    }
    output: IssueComment
  }
  'confirmations.confirm': {
    input: {
      owner: string
      repo: string
      confirmation: string
      body: {
        ttl_minutes?: number
      }
    }
    output: Confirmation
  }
  'confirmations.list': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<Confirmation>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'confirmations.revoke': {
    input: {
      owner: string
      repo: string
      confirmation: string
    }
    output: Confirmation
  }
  'dashboard.get': {
    input: {
      account?: string
    }
    output: Dashboard
  }
  'dependencies.list': {
    input: {
      owner: string
      repo: string
    }
    output: DependencyReport
  }
  'dependencies.update': {
    input: {
      owner: string
      repo: string
      body: {
        ecosystem: 'npm' | 'crates.io' | 'PyPI' | 'Go' | 'RubyGems'
        name: string
      }
    }
    output: DependencyUpdate
  }
  'env.audit': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<AuditEntry>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'env.list': {
    input: {
      owner: string
      repo: string
      environment?: 'development' | 'preview' | 'production'
    }
    output: {
      object: 'list'
      data: Array<EnvVar>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'env.set': {
    input: {
      owner: string
      repo: string
      name: string
      environment: 'development' | 'preview' | 'production'
      body: {
        value: string
        declare?: boolean
      }
    }
    output: EnvVar
  }
  'env.values': {
    input: {
      owner: string
      repo: string
      environment: 'development' | 'preview' | 'production'
      names?: string
      check_only?: 'true' | 'false'
    }
    output: EnvValues
  }
  'environments.list': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<EnvironmentProtection>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'environments.update': {
    input: {
      owner: string
      repo: string
      environment: 'development' | 'preview' | 'production'
      body: {
        reviewers: Array<string>
        branches?: Array<string>
      }
    }
    output: EnvironmentProtection
  }
  'events.list': {
    input: {
      limit?: number
      cursor?: string
      repo?: string
      type?: string
      fields?: string
      wait?: number
    }
    output: {
      object: 'list'
      data: Array<Event>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'events.stream': {
    input: {
      repo?: string
      type?: string
    }
    output: Response
  }
  'evidence.create': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        upload: string
        kind: 'image' | 'recording' | 'preview' | 'test_results'
        caption?: string
      }
    }
    output: Evidence
  }
  'evidence.list': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: {
      object: 'list'
      data: Array<Evidence>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'files.put': {
    input: {
      owner: string
      repo: string
      body: {
        path: string
        content: string | null
        message: string
        branch: string
        from?: string
        base_sha: string
        open_change?: {
          title?: string
          description?: string
          draft?: boolean
        }
      }
    }
    output: FileCommit
  }
  'findings.create': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        severity: 'high' | 'medium' | 'low'
        file: string
        line: number
        title: string
        body?: string
        suggestion?: {
          summary: string
          file: string
          replace: Array<string>
          after?: string | null
          lines: Array<string>
        }
        prompt?: string
        category?:
          | 'security'
          | 'correctness'
          | 'reliability'
          | 'performance'
          | 'quality'
          | 'tests'
        rule?: string
        tool?: string
      }
    }
    output: Finding
  }
  'findings.dismiss': {
    input: {
      owner: string
      repo: string
      number: string
      finding: string
      body: {
        reason: string
      }
    }
    output: Finding
  }
  'findings.import_sarif': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        sarif: Record<string, unknown>
      }
    }
    output: SarifImport
  }
  'findings.list': {
    input: {
      owner: string
      repo: string
      number: string
      state?: 'open' | 'resolved' | 'dismissed' | 'all'
    }
    output: {
      object: 'list'
      data: Array<Finding>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'findings.resolve': {
    input: {
      owner: string
      repo: string
      number: string
      finding: string
    }
    output: Finding
  }
  'follows.add': {
    input: {
      handle: string
    }
    output: void
  }
  'follows.followers': {
    input: {
      handle: string
      limit?: number
      cursor?: string
    }
    output: {
      object: 'list'
      data: Array<AccountRef>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'follows.following': {
    input: {
      handle: string
      limit?: number
      cursor?: string
    }
    output: {
      object: 'list'
      data: Array<AccountRef>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'follows.remove': {
    input: {
      handle: string
    }
    output: void
  }
  'git.blame': {
    input: {
      owner: string
      repo: string
      path: string
      ref?: string
      from?: number
      to?: number
    }
    output: GitBlame
  }
  'git.blob': {
    input: {
      owner: string
      repo: string
      ref?: string
      path: string
    }
    output: GitBlob
  }
  'git.commit': {
    input: {
      owner: string
      repo: string
      sha: string
    }
    output: GitCommit
  }
  'git.commits': {
    input: {
      owner: string
      repo: string
      limit?: number
      cursor?: string
      ref?: string
      path?: string
    }
    output: {
      object: 'list'
      data: Array<GitCommit>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'git.compare': {
    input: {
      owner: string
      repo: string
      base: string
      head: string
      path?: string
    }
    output: GitCompare
  }
  'git.diff': {
    input: {
      owner: string
      repo: string
      sha: string
    }
    output: GitCommitDiff
  }
  'git.raw': {
    input: {
      owner: string
      repo: string
      ref?: string
      path: string
    }
    output: Response
  }
  'git.refs': {
    input: {
      owner: string
      repo: string
      limit?: number
      cursor?: string
      kind?: 'branch' | 'tag'
      q?: string
      fields?: string
    }
    output: {
      object: 'list'
      data: Array<GitRef>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'git.tree': {
    input: {
      owner: string
      repo: string
      ref?: string
      path?: string
      last_commit?: 'true' | 'false'
      recursive?: 'true' | 'false'
    }
    output: GitTree
  }
  'github.device.poll': {
    input: {
      body: {
        device_code: string
      }
    }
    output: GithubDeviceStatus
  }
  'github.device.start': {
    input: Record<string, never>
    output: GithubDevice
  }
  'github.oauth.finish': {
    input: {
      body: {
        code: string
        state: string
        redirect_uri: string
      }
    }
    output: GithubOauthResult
  }
  'github.oauth.start': {
    input: {
      body: {
        redirect_uri: string
        return_to?: string
      }
    }
    output: GithubOauth
  }
  'github.repos.list': {
    input: {
      body: {
        access: string
      }
    }
    output: {
      object: 'list'
      data: Array<GithubRepo>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'handoffs.start': {
    input: {
      owner: string
      repo: string
      body: {
        subject: string
        to?: 't3'
      }
    }
    output: {
      object: 'handoff'
      subject: string
      to: 't3'
      run: number | null
      agent: boolean
    }
  }
  'imports.batch': {
    input: {
      body: {
        provider: 'github' | 'gitlab' | 'codeberg'
        slugs: Array<string>
        owner?: string
        visibility?: 'public' | 'private'
        github_access?: string
      }
    }
    output: ImportJob
  }
  'imports.create': {
    input: {
      body: {
        host: 'github' | 'gitlab' | 'codeberg' | 'gitea'
        slug: string
        owner?: string
        name?: string
        visibility?: 'public' | 'private'
        github_access?: string
      }
    }
    output: Repo
  }
  'imports.jobs.get': {
    input: {
      id: string
    }
    output: ImportJob
  }
  'imports.list': {
    input: Record<string, never>
    output: {
      object: 'list'
      data: Array<Import>
      has_more: false
      next_cursor: null
    }
  }
  'inbox.list': {
    input: {
      limit?: number
    }
    output: Inbox
  }
  'integrations.connect': {
    input: {
      handle: string
      integration: string
      body: {
        key?: string
      }
    }
    output: IntegrationConnection
  }
  'integrations.disconnect': {
    input: {
      handle: string
      integration: string
    }
    output: void
  }
  'integrations.list': {
    input: {
      handle: string
    }
    output: {
      object: 'list'
      data: Array<IntegrationConnection>
      has_more: false
      next_cursor: null
    }
  }
  'integrations.repo': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<RepoIntegration>
      has_more: false
      next_cursor: null
    }
  }
  'integrations.set': {
    input: {
      owner: string
      repo: string
      integration: string
      body: {
        enabled: boolean
      }
    }
    output: RepoIntegration
  }
  'invitations.accept': {
    input: {
      body: {
        token: string
      }
    }
    output: Member
  }
  'invitations.create': {
    input: {
      handle: string
      body: {
        email: string
        role: 'owner' | 'admin' | 'member'
      }
    }
    output: Invitation
  }
  'invitations.list': {
    input: {
      handle: string
    }
    output: {
      object: 'list'
      data: Array<Invitation>
      has_more: false
      next_cursor: null
    }
  }
  'invitations.revoke': {
    input: {
      handle: string
      invitation: string
    }
    output: void
  }
  'issue_evidence.create': {
    input: {
      owner: string
      repo: string
      number: number
      body: {
        upload: string
        kind: 'image' | 'recording'
        caption?: string
      }
    }
    output: IssueEvidence
  }
  'issue_evidence.list': {
    input: {
      owner: string
      repo: string
      number: number
    }
    output: {
      object: 'list'
      data: Array<IssueEvidence>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'issues.create': {
    input: {
      owner: string
      repo: string
      body: {
        title: string
        body?: string
        labels?: Array<string>
        assignees?: Array<string>
        milestone?: number | null
        parent?: number
      }
    }
    output: Issue
  }
  'issues.get': {
    input: {
      owner: string
      repo: string
      number: number
      fields?: string
      wait?: number
    }
    output: Issue
  }
  'issues.list': {
    input: {
      owner: string
      repo: string
      limit?: number
      cursor?: string
      state?: 'open' | 'closed' | 'all'
      label?: string
      author?: string
      assignee?: string
      milestone?: 'none' | number
      parent?: number
      sort?: 'newest' | 'oldest'
      fields?: string
      wait?: number
    }
    output: {
      object: 'list'
      data: Array<Issue>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'issues.lock': {
    input: {
      owner: string
      repo: string
      number: number
      body: {
        reason: 'off-topic' | 'too heated' | 'resolved' | 'spam'
      }
    }
    output: Issue
  }
  'issues.presence.get': {
    input: {
      owner: string
      repo: string
      number: number
    }
    output: Presence
  }
  'issues.presence.put': {
    input: {
      owner: string
      repo: string
      number: number
      body: {
        session: string
        path?: string | null
        leave?: boolean
      }
    }
    output: Presence
  }
  'issues.templates': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<IssueTemplate>
      has_more: false
      next_cursor: null
    }
  }
  'issues.timeline': {
    input: {
      owner: string
      repo: string
      number: number
      limit?: number
      cursor?: string
    }
    output: {
      object: 'list'
      data: Array<TimelineEntry>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'issues.unlock': {
    input: {
      owner: string
      repo: string
      number: number
    }
    output: Issue
  }
  'issues.update': {
    input: {
      owner: string
      repo: string
      number: number
      body: {
        title?: string
        body?: string
        labels?: Array<string>
        state?: 'open' | 'closed'
        assignees?: Array<string>
        closed_as?: 'completed' | 'not_planned'
        milestone?: number | null
        parent?: number | null
      }
    }
    output: Issue
  }
  'labels.create': {
    input: {
      owner: string
      repo: string
      body: {
        name: string
        color?:
          | 'gray'
          | 'red'
          | 'orange'
          | 'yellow'
          | 'green'
          | 'blue'
          | 'purple'
        description?: string
      }
    }
    output: Label
  }
  'labels.delete': {
    input: {
      owner: string
      repo: string
      label: string
    }
    output: void
  }
  'labels.list': {
    input: {
      owner: string
      repo: string
      wait?: number
    }
    output: {
      object: 'list'
      data: Array<Label>
      has_more: false
      next_cursor: null
    }
  }
  'labels.update': {
    input: {
      owner: string
      repo: string
      label: string
      body: {
        name?: string
        color?:
          | 'gray'
          | 'red'
          | 'orange'
          | 'yellow'
          | 'green'
          | 'blue'
          | 'purple'
        description?: string
      }
    }
    output: Label
  }
  'links.list': {
    input: {
      handle: string
    }
    output: {
      object: 'list'
      data: Array<LinkedAccount>
      has_more: false
      next_cursor: null
    }
  }
  'links.remove': {
    input: {
      handle: string
      host: 'github' | 'gitlab' | 'codeberg' | 'gitea'
      login?: string
    }
    output: void
  }
  'links.set': {
    input: {
      handle: string
      host: 'github' | 'gitlab' | 'codeberg' | 'gitea'
      body: {
        login: string
        instance?: string
      }
    }
    output: LinkedAccount
  }
  'members.list': {
    input: {
      handle: string
    }
    output: {
      object: 'list'
      data: Array<Member>
      has_more: false
      next_cursor: null
    }
  }
  'members.remove': {
    input: {
      handle: string
      login: string
    }
    output: void
  }
  'members.set': {
    input: {
      handle: string
      login: string
      body: {
        role: 'owner' | 'admin' | 'member'
      }
    }
    output: Member
  }
  'milestones.create': {
    input: {
      owner: string
      repo: string
      body: {
        title: string
        description?: string
        due_on?: string | null
      }
    }
    output: Milestone
  }
  'milestones.delete': {
    input: {
      owner: string
      repo: string
      milestone: number
    }
    output: void
  }
  'milestones.get': {
    input: {
      owner: string
      repo: string
      milestone: number
    }
    output: Milestone
  }
  'milestones.list': {
    input: {
      owner: string
      repo: string
      state?: 'open' | 'closed' | 'all'
      wait?: number
    }
    output: {
      object: 'list'
      data: Array<Milestone>
      has_more: false
      next_cursor: null
    }
  }
  'milestones.update': {
    input: {
      owner: string
      repo: string
      milestone: number
      body: {
        title?: string
        description?: string
        due_on?: string | null
        state?: 'open' | 'closed'
      }
    }
    output: Milestone
  }
  'mirrors.create': {
    input: {
      owner: string
      repo: string
      body: {
        host:
          | 'github'
          | 'gitlab'
          | 'codeberg'
          | 'gitea'
          | 'forgejo'
          | 'bitbucket'
        slug: string
        direction?: 'push' | 'pull' | 'two-way'
        github_access?: string
      }
    }
    output: Mirror
  }
  'mirrors.delete': {
    input: {
      owner: string
      repo: string
      mirror: string
    }
    output: void
  }
  'mirrors.list': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<Mirror>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'mirrors.sync': {
    input: {
      owner: string
      repo: string
      mirror: string
    }
    output: Mirror
  }
  'mirrors.update': {
    input: {
      owner: string
      repo: string
      mirror: string
      body: {
        paused?: boolean
        direction?: 'push' | 'pull' | 'two-way'
      }
    }
    output: Mirror
  }
  'notifications.count': {
    input: Record<string, never>
    output: NotificationCount
  }
  'notifications.list': {
    input: {
      limit?: number
      cursor?: string
      unread?: 'true' | 'false'
      kind?:
        | 'handoff'
        | 'review'
        | 'mention'
        | 'release'
        | 'ci'
        | 'issue'
        | 'import'
    }
    output: {
      object: 'list'
      data: Array<Notification>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'notifications.preferences': {
    input: Record<string, never>
    output: NotificationPreferences
  }
  'notifications.read': {
    input: {
      notification: string
    }
    output: void
  }
  'notifications.read_all': {
    input: Record<string, never>
    output: void
  }
  'notifications.update_preferences': {
    input: {
      body: {
        handoff?: boolean
        review?: boolean
        mention?: boolean
        release?: boolean
        ci?: boolean
        issue?: boolean
        import?: boolean
        digest?: boolean
      }
    }
    output: NotificationPreferences
  }
  'operations.get': {
    input: {
      id: string
      wait?: number
    }
    output: Operation
  }
  'org_security.get': {
    input: {
      handle: string
    }
    output: OrgSecurity
  }
  'org_security.update': {
    input: {
      handle: string
      body: {
        require_two_factor: boolean
      }
    }
    output: OrgSecurity
  }
  'patch_sets.compare': {
    input: {
      owner: string
      repo: string
      number: string
      from: number
      to: number
    }
    output: PatchSetComparison
  }
  'patch_sets.create': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        sha?: string
        kind?: 'update' | 'rebase'
        note?: string
        files?: Record<string, string | null>
        addresses?: Array<{
          comment: string
          note?: string
        }>
      }
    }
    output: PatchSet
  }
  'patch_sets.files': {
    input: {
      owner: string
      repo: string
      number: string
      patchSet: number
    }
    output: PatchSetFiles
  }
  'patch_sets.get': {
    input: {
      owner: string
      repo: string
      number: string
      patchSet: number
    }
    output: PatchSet
  }
  'patch_sets.list': {
    input: {
      owner: string
      repo: string
      number: string
    }
    output: {
      object: 'list'
      data: Array<PatchSet>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'people.list': {
    input: {
      limit?: number
      cursor?: string
      q?: string
    }
    output: {
      object: 'list'
      data: Array<Person>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'pipelines.approve': {
    input: {
      owner: string
      repo: string
      run: number
      job: number
      body: {
        state: 'approved' | 'rejected'
        comment?: string
      }
    }
    output: PipelineRun
  }
  'pipelines.artifacts.get': {
    input: {
      owner: string
      repo: string
      run: number
      name: string
    }
    output: Response
  }
  'pipelines.artifacts.put': {
    input: {
      owner: string
      repo: string
      run: number
      job: number
      name: string
      filename?: string
      retention_days?: number
      body: BodyInit
      contentType?: string
    }
    output: Artifact
  }
  'pipelines.cancel': {
    input: {
      owner: string
      repo: string
      run: number
    }
    output: PipelineRun
  }
  'pipelines.claim': {
    input: {
      owner: string
      repo: string
      body: {
        runner: string
      }
    }
    output: PipelineJob
  }
  'pipelines.env': {
    input: {
      owner: string
      repo: string
      run: number
      job: number
    }
    output: EnvValues
  }
  'pipelines.get': {
    input: {
      owner: string
      repo: string
      run: number
    }
    output: PipelineRun
  }
  'pipelines.list': {
    input: {
      owner: string
      repo: string
      limit?: number
      cursor?: string
      status?:
        | 'queued'
        | 'running'
        | 'waiting'
        | 'success'
        | 'failure'
        | 'canceled'
      workflow?: string
    }
    output: {
      object: 'list'
      data: Array<PipelineRun>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'pipelines.log': {
    input: {
      owner: string
      repo: string
      run: number
      job: number
      step: number
    }
    output: PipelineLog
  }
  'pipelines.report': {
    input: {
      owner: string
      repo: string
      run: number
      job: number
      step: number
      body: {
        status: 'running' | 'success' | 'failure' | 'skipped'
        lines?: Array<{
          text: string
          level?: 'cmd' | 'info' | 'ok' | 'warn' | 'error' | null
        }>
        duration_ms?: number
      }
    }
    output: PipelineRun
  }
  'pipelines.rerun': {
    input: {
      owner: string
      repo: string
      run: number
    }
    output: PipelineRun
  }
  'pipelines.resume': {
    input: {
      owner: string
      repo: string
      run: number
      job: number
      step: number
      body: {
        status: 'success' | 'failure'
        summary?: string
        lines?: Array<{
          text: string
          level?: 'cmd' | 'info' | 'ok' | 'warn' | 'error' | null
        }>
      }
    }
    output: PipelineRun
  }
  'pipelines.start': {
    input: {
      owner: string
      repo: string
      body: {
        workflow: string
        branch?: string
        inputs?: Record<string, string | number | boolean>
      }
    }
    output: PipelineRun
  }
  'pipelines.wait': {
    input: {
      owner: string
      repo: string
      run: number
      job: number
      step: number
      body: {
        kind: 'person' | 'agent' | 'approval'
        reason: string
        target?: string | null
        expires_at?: string
      }
    }
    output: PipelineRun
  }
  'policy.add_exception': {
    input: {
      owner: string
      repo: string
      body: {
        rule: string
        who: string
        reason: string
        expires_at: string
      }
    }
    output: PolicyException | PolicyProposal
  }
  'policy.create_rule': {
    input: {
      owner: string
      repo: string
      body: {
        id: string
        name: string
        kind: 'required_check' | 'path_approval' | 'max_lines' | 'allowed_paths'
        check?: string
        paths?: Array<string>
        approvals?: number
        from?: Array<string>
        max_lines?: number
        mode?: 'enforce' | 'dry-run' | 'off'
      }
    }
    output:
      | {
          id: string
          name: string
          mode: 'enforce' | 'dry-run' | 'off'
          when: string
          requires: Array<string>
          evaluated: number
          blocked: number
          custom: boolean
          would_block: Array<{
            change: number
            title: string
            why: string
          }>
        }
      | PolicyProposal
  }
  'policy.delete_rule': {
    input: {
      owner: string
      repo: string
      rule: string
    }
    output: PolicyProposal | void
  }
  'policy.get': {
    input: {
      owner: string
      repo: string
      number: string
      wait?: number
    }
    output: PolicyEvaluation
  }
  'policy.proposals.create': {
    input: {
      owner: string
      repo: string
      body: {
        edits: Array<
          | {
              op: 'set_mode'
              rule: string
              mode: 'enforce' | 'dry-run' | 'off'
            }
          | {
              op: 'create_rule'
              id: string
              name: string
              kind:
                | 'required_check'
                | 'path_approval'
                | 'max_lines'
                | 'allowed_paths'
              check?: string
              paths?: Array<string>
              approvals?: number
              from?: Array<string>
              max_lines?: number
              mode?: 'enforce' | 'dry-run' | 'off'
            }
          | {
              op: 'delete_rule'
              rule: string
            }
          | {
              op: 'add_exception'
              rule: string
              who: string
              reason: string
              expires_at: string
            }
          | {
              op: 'remove_exception'
              exception: string
            }
          | {
              op: 'set_landing'
              strategy?: 'squash' | 'rebase' | 'merge'
              fresh_approvals?: boolean
              resolve?: 'author' | 'any_reviewer'
              verify?: 'before' | 'after'
              steps?: Array<
                | {
                    wait_checks: Array<string>
                  }
                | {
                    run_pipeline: string
                  }
                | {
                    webhook: string
                  }
              >
              trust?: {
                tests?: boolean
                lint?: boolean
                typecheck?: boolean
                coverage?: number
                proof?:
                  | boolean
                  | Array<
                      | 'tla'
                      | 'dafny'
                      | 'lean'
                      | 'kani'
                      | 'coq'
                      | 'isabelle'
                      | 'fstar'
                      | 'other'
                    >
                vulnerabilities?: 'high' | 'any'
                signed?: boolean
              }
            }
        >
      }
    }
    output: PolicyProposal
  }
  'policy.remove_exception': {
    input: {
      owner: string
      repo: string
      exception: string
    }
    output: PolicyProposal | void
  }
  'policy.rules': {
    input: {
      owner: string
      repo: string
    }
    output: PolicySet
  }
  'policy.simulate': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        approve?: Array<string>
        checks?: Record<string, 'pending' | 'pass' | 'fail'>
        resolve?: Array<string>
      }
    }
    output: PolicyEvaluation
  }
  'policy.update_rule': {
    input: {
      owner: string
      repo: string
      rule: string
      body: {
        mode: 'enforce' | 'dry-run' | 'off'
      }
    }
    output:
      | {
          id: string
          name: string
          mode: 'enforce' | 'dry-run' | 'off'
          when: string
          requires: Array<string>
          evaluated: number
          blocked: number
          custom: boolean
          would_block: Array<{
            change: number
            title: string
            why: string
          }>
        }
      | PolicyProposal
  }
  'preferences.get': {
    input: Record<string, never>
    output: AccountPreferences
  }
  'preferences.update': {
    input: {
      body: {
        combined_total?: boolean
        private_totals?: boolean
        show_activity?: boolean
        show_agents?: boolean
        searchable?: boolean
        download_target?: {
          os: 'macos' | 'windows' | 'linux'
          arch: 'arm64' | 'x64'
        } | null
      }
    }
    output: AccountPreferences
  }
  'profile_md.get': {
    input: {
      handle: string
    }
    output: ProfileDocument
  }
  'profile_md.put': {
    input: {
      handle: string
      body: {
        source: string
        base_version?: number
      }
    }
    output: ProfileDocument
  }
  'profile_md.versions': {
    input: {
      handle: string
    }
    output: {
      object: 'list'
      data: Array<ProfileVersion>
      has_more: false
      next_cursor: null
    }
  }
  'providers.audit': {
    input: Record<string, never>
    output: {
      object: 'list'
      data: Array<ProviderAudit>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'providers.disconnect': {
    input: {
      provider: 'github' | 'gitlab' | 'codeberg'
    }
    output: void
  }
  'providers.list': {
    input: Record<string, never>
    output: {
      object: 'list'
      data: Array<ProviderConnection>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'providers.oauth.finish': {
    input: {
      provider: 'gitlab' | 'codeberg'
      body: {
        code: string
        state: string
        redirect_uri: string
      }
    }
    output: ProviderOauthResult
  }
  'providers.oauth.start': {
    input: {
      provider: 'gitlab' | 'codeberg'
      body: {
        redirect_uri: string
        return_to?: string
      }
    }
    output: ProviderOauth
  }
  'providers.repos.list': {
    input: {
      provider: 'github' | 'gitlab' | 'codeberg'
      body: {
        github_access?: string
        cursor?: string
        q?: string
        forks?: boolean
        archived?: boolean
      }
    }
    output: ProviderRepoPage
  }
  'queues.get': {
    input: {
      owner: string
      repo: string
      base: string
    }
    output: MergeQueue
  }
  'reactions.add': {
    input: {
      owner: string
      repo: string
      body: {
        subject: string
        reaction:
          | '+1'
          | '-1'
          | 'laugh'
          | 'hooray'
          | 'confused'
          | 'heart'
          | 'rocket'
          | 'eyes'
      }
    }
    output: Reactions
  }
  'reactions.list': {
    input: {
      owner: string
      repo: string
      subject: string
    }
    output: Reactions
  }
  'reactions.remove': {
    input: {
      owner: string
      repo: string
      subject: string
      reaction:
        | '+1'
        | '-1'
        | 'laugh'
        | 'hooray'
        | 'confused'
        | 'heart'
        | 'rocket'
        | 'eyes'
    }
    output: Reactions
  }
  'releases.create': {
    input: {
      owner: string
      repo: string
      body: {
        tag: string
        channel?: 'stable' | 'beta' | 'nightly'
        title: string
        notes?: {
          added?: Array<string>
          changed?: Array<string>
          fixed?: Array<string>
        }
        signed?: boolean
        commit?: string
        draft?: boolean
        prerelease?: boolean
        assets?: Array<{
          name: string
          platform: 'macos' | 'windows' | 'linux'
          arch: string
          size?: number
          sha256?: string
          upload?: string
        }>
      }
    }
    output: Release
  }
  'releases.delete': {
    input: {
      owner: string
      repo: string
      tag: string
    }
    output: void
  }
  'releases.download': {
    input: {
      owner: string
      repo: string
      tag: string
      asset: string
    }
    output: Download
  }
  'releases.get': {
    input: {
      owner: string
      repo: string
      tag: string
    }
    output: Release
  }
  'releases.list': {
    input: {
      owner: string
      repo: string
      limit?: number
      cursor?: string
      channel?: 'stable' | 'beta' | 'nightly'
    }
    output: {
      object: 'list'
      data: Array<Release>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'releases.notes': {
    input: {
      owner: string
      repo: string
      since?: string
    }
    output: ReleaseNotesDraft
  }
  'releases.update': {
    input: {
      owner: string
      repo: string
      tag: string
      body: {
        title?: string
        notes?: {
          added?: Array<string>
          changed?: Array<string>
          fixed?: Array<string>
        }
        withdrawn?: string | null
        draft?: false
        prerelease?: boolean
      }
    }
    output: Release
  }
  'reports.create': {
    input: {
      owner: string
      repo: string
      body: {
        subject: string
        reason: 'spam' | 'abuse' | 'off-topic' | 'other'
        note?: string
      }
    }
    output: Report
  }
  'reports.list': {
    input: {
      owner: string
      repo: string
      state?: 'open' | 'resolved' | 'dismissed' | 'all'
    }
    output: {
      object: 'list'
      data: Array<Report>
      has_more: false
      next_cursor: null
    }
  }
  'reports.resolve': {
    input: {
      owner: string
      repo: string
      id: string
      body: {
        state: 'resolved' | 'dismissed'
      }
    }
    output: Report
  }
  'repos.code_index.get': {
    input: {
      owner: string
      repo: string
    }
    output: CodeIndex
  }
  'repos.code_index.reindex': {
    input: {
      owner: string
      repo: string
    }
    output: CodeIndex
  }
  'repos.context': {
    input: {
      owner: string
      repo: string
      fields?: string
      wait?: number
    }
    output: Context
  }
  'repos.contributors': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<Contributor>
      has_more: false
      next_cursor: null
    }
  }
  'repos.create': {
    input: {
      body: {
        name: string
        owner?: string
        description?: string
        visibility?: 'public' | 'private'
        maintainers?: Array<string>
      }
    }
    output: Repo
  }
  'repos.delete': {
    input: {
      owner: string
      repo: string
      confirm?: string
    }
    output: void
  }
  'repos.detach': {
    input: {
      owner: string
      repo: string
    }
    output: Repo
  }
  'repos.fork': {
    input: {
      owner: string
      repo: string
      body: {
        owner?: string
        name?: string
        visibility?: 'public' | 'private'
      }
    }
    output: Repo
  }
  'repos.forks.list': {
    input: {
      owner: string
      repo: string
      limit?: number
      cursor?: string
    }
    output: {
      object: 'list'
      data: Array<Repo>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'repos.forks.sync': {
    input: {
      owner: string
      repo: string
      body: {
        branch?: string
      }
    }
    output: ForkSync
  }
  'repos.get': {
    input: {
      owner: string
      repo: string
      fields?: string
      wait?: number
    }
    output: Repo
  }
  'repos.insights': {
    input: {
      owner: string
      repo: string
    }
    output: RepoInsights
  }
  'repos.interaction_limit.remove': {
    input: {
      owner: string
      repo: string
    }
    output: Repo
  }
  'repos.interaction_limit.set': {
    input: {
      owner: string
      repo: string
      body: {
        level: 'existing_users' | 'contributors' | 'collaborators'
        duration:
          | 'one_day'
          | 'three_days'
          | 'one_week'
          | 'one_month'
          | 'six_months'
      }
    }
    output: Repo
  }
  'repos.list': {
    input: {
      limit?: number
      cursor?: string
      owner?: string
      fields?: string
    }
    output: {
      object: 'list'
      data: Array<Repo>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'repos.number': {
    input: {
      owner: string
      repo: string
      number: number
    }
    output: NumberRef
  }
  'repos.permission': {
    input: {
      owner: string
      repo: string
    }
    output: RepoPermission
  }
  'repos.provenance': {
    input: {
      owner: string
      repo: string
      path: string
      line: number
      ref?: string
      change?: number
    }
    output: Provenance
  }
  'repos.provider.adopt': {
    input: {
      owner: string
      repo: string
    }
    output: ProviderLink
  }
  'repos.provider.get': {
    input: {
      owner: string
      repo: string
    }
    output: ProviderLink
  }
  'repos.provider.issues.comments': {
    input: {
      owner: string
      repo: string
      number: number
    }
    output: {
      object: 'list'
      data: Array<RemoteComment>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'repos.provider.issues.get': {
    input: {
      owner: string
      repo: string
      number: number
    }
    output: RemoteIssue
  }
  'repos.provider.issues.list': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<RemoteIssue>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'repos.provider.pulls.comments': {
    input: {
      owner: string
      repo: string
      number: number
    }
    output: {
      object: 'list'
      data: Array<RemoteComment>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'repos.provider.pulls.get': {
    input: {
      owner: string
      repo: string
      number: number
    }
    output: RemotePull
  }
  'repos.provider.pulls.list': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<RemotePull>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'repos.provider.pulls.patch': {
    input: {
      owner: string
      repo: string
      number: number
    }
    output: RemotePatch
  }
  'repos.provider.refresh': {
    input: {
      owner: string
      repo: string
    }
    output: ProviderLink
  }
  'repos.provider.releases.list': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<RemoteRelease>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'repos.transfer': {
    input: {
      owner: string
      repo: string
      body: {
        owner: string
        name?: string
        confirm: string
      }
    }
    output: Repo
  }
  'repos.update': {
    input: {
      owner: string
      repo: string
      body: {
        name?: string
        description?: string
        visibility?: 'public' | 'private'
        default_branch?: string
        maintainers?: Array<string>
        category?:
          | 'Developer tools'
          | 'Apps'
          | 'Infrastructure'
          | 'Databases'
          | null
        topics?: Array<string>
        website?: string | null
        docs_url?: string | null
        install?: string | null
        declined_models?: Array<string>
        auto_land?: boolean
        dependency_lookups?: boolean
        queue_speculation?: boolean
        immutable_releases?: boolean
        delete_branch_on_land?: boolean
        github_bot_writes?: boolean
        vouched?: Array<string>
        denounced?: Array<{
          handle: string
          reason: string
        }>
      }
    }
    output: Repo
  }
  'repository_invitations.accept': {
    input: {
      id: string
    }
    output: void
  }
  'repository_invitations.decline': {
    input: {
      id: string
    }
    output: void
  }
  'repository_invitations.list': {
    input: Record<string, never>
    output: {
      object: 'list'
      data: Array<RepositoryInvitation>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'reviews.create': {
    input: {
      owner: string
      repo: string
      number: string
      body: {
        state: 'approved' | 'commented' | 'changes'
        body?: string
        patch_set?: number
      }
    }
    output: Review
  }
  'runners.claim': {
    input: Record<string, never>
    output: PipelineJob
  }
  'runners.create': {
    input: {
      body: {
        name: string
        account?: string
        kind?: 'self-hosted' | 'hosted'
        provider?: string | null
        labels?: Array<string>
        repos?: Array<string> | null
        concurrency?: number
      }
    }
    output: Runner
  }
  'runners.delete': {
    input: {
      id: string
    }
    output: Runner
  }
  'runners.get': {
    input: {
      id: string
    }
    output: Runner
  }
  'runners.heartbeat': {
    input: Record<string, never>
    output: Runner
  }
  'runners.jobs': {
    input: {
      id: string
    }
    output: {
      object: 'list'
      data: Array<RunnerJob>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'runners.list': {
    input: {
      account?: string
    }
    output: {
      object: 'list'
      data: Array<Runner>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'runners.report': {
    input: {
      body: {
        repo: string
        run: number
        job: number
        step: number
        status: 'running' | 'success' | 'failure' | 'skipped'
        lines?: Array<{
          text: string
          level?: 'cmd' | 'info' | 'ok' | 'warn' | 'error' | null
        }>
        duration_ms?: number
      }
    }
    output: PipelineRun
  }
  'runners.update': {
    input: {
      id: string
      body: {
        name?: string
        labels?: Array<string>
        repos?: Array<string> | null
        concurrency?: number
      }
    }
    output: Runner
  }
  'runners.wait': {
    input: {
      body: {
        repo: string
        run: number
        job: number
        step: number
        kind: 'person' | 'agent' | 'approval'
        reason: string
        target?: string | null
        expires_at?: string
      }
    }
    output: PipelineRun
  }
  'search.code': {
    input: {
      q: string
      limit?: number
    }
    output: CodeResults
  }
  'search.query': {
    input: {
      limit?: number
      cursor?: string
      q: string
      fields?: string
    }
    output: {
      object: 'list'
      data: Array<SearchResult>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'secret_alerts.list': {
    input: {
      owner: string
      repo: string
      state?: 'open' | 'resolved' | 'blocked'
    }
    output: {
      object: 'list'
      data: Array<SecretAlert>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'secret_alerts.resolve': {
    input: {
      owner: string
      repo: string
      id: string
      body: {
        resolution: 'removed' | 'revoked' | 'false_positive' | 'used_in_tests'
        note?: string
      }
    }
    output: SecretAlert
  }
  'secret_bypasses.create': {
    input: {
      owner: string
      repo: string
      body: {
        fingerprint: string
        reason: string
      }
    }
    output: SecretBypass
  }
  'security_log.list': {
    input: {
      limit?: number
      cursor?: string
    }
    output: {
      object: 'list'
      data: Array<SecurityEvent>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'ssh_keys.create': {
    input: {
      body: {
        title: string
        key: string
      }
    }
    output: SshKey
  }
  'ssh_keys.delete': {
    input: {
      id: string
    }
    output: void
  }
  'ssh_keys.list': {
    input: Record<string, never>
    output: {
      object: 'list'
      data: Array<SshKey>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'ssh_keys.public': {
    input: {
      handle: string
    }
    output: {
      object: 'list'
      data: Array<PublicSshKey>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'stacks.land': {
    input: {
      owner: string
      repo: string
      stack: string
      body: {
        expected_trees: Record<string, string>
      }
    }
    output: Operation
  }
  'stars.add': {
    input: {
      owner: string
      repo: string
    }
    output: Star
  }
  'stars.get': {
    input: {
      owner: string
      repo: string
    }
    output: Star
  }
  'stars.remove': {
    input: {
      owner: string
      repo: string
    }
    output: Star
  }
  'status.get': {
    input: Record<string, never>
    output: Status
  }
  'sync.get': {
    input: {
      repo: string
      cursor?: string
      limit?: number
      wait?: number
    }
    output: Sync
  }
  'teams.create': {
    input: {
      handle: string
      body: {
        slug: string
        name?: string
        description?: string
      }
    }
    output: Team
  }
  'teams.delete': {
    input: {
      handle: string
      slug: string
    }
    output: void
  }
  'teams.get': {
    input: {
      handle: string
      slug: string
    }
    output: Team
  }
  'teams.list': {
    input: {
      handle: string
    }
    output: {
      object: 'list'
      data: Array<Team>
      has_more: false
      next_cursor: null
    }
  }
  'teams.members.add': {
    input: {
      handle: string
      slug: string
      login: string
    }
    output: Team
  }
  'teams.members.remove': {
    input: {
      handle: string
      slug: string
      login: string
    }
    output: void
  }
  'teams.repos.remove': {
    input: {
      handle: string
      slug: string
      owner: string
      repo: string
    }
    output: void
  }
  'teams.repos.set': {
    input: {
      handle: string
      slug: string
      owner: string
      repo: string
      body: {
        permission: 'read' | 'write'
      }
    }
    output: Team
  }
  'teams.update': {
    input: {
      handle: string
      slug: string
      body: {
        name?: string
        description?: string
      }
    }
    output: Team
  }
  'tokens.create': {
    input: {
      body: {
        name: string
        scopes: Array<
          | 'repo:read'
          | 'repo:write'
          | 'issues:read'
          | 'issues:comment'
          | 'issues:write'
          | 'pulls:read'
          | 'pulls:comment'
          | 'pulls:write'
          | 'pulls:merge'
          | 'secrets:schema'
          | 'secrets:write'
          | 'secrets:decrypt'
          | 'webhooks:read'
          | 'webhooks:write'
          | 'account:write'
          | 'tokens:manage'
          | 'runners:manage'
          | 'runners:claim'
          | 'runners:report'
        >
        expires_in_days?: 30 | 60 | 90 | 365
        repos?: Array<string>
        paths?: Array<string>
        device?: string
      }
    }
    output: Token
  }
  'tokens.get': {
    input: {
      id: string
    }
    output: Token
  }
  'tokens.list': {
    input: Record<string, never>
    output: {
      object: 'list'
      data: Array<Token>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'tokens.revoke': {
    input: {
      id: string
    }
    output: void
  }
  'triggers.list': {
    input: {
      owner: string
      repo: string
    }
    output: TriggerSet
  }
  'uploads.content': {
    input: {
      id: string
    }
    output: Response
  }
  'uploads.create': {
    input: {
      body: {
        filename: string
        content_type:
          | 'image/png'
          | 'image/jpeg'
          | 'image/gif'
          | 'image/webp'
          | 'video/mp4'
          | 'video/webm'
          | 'application/json'
          | 'text/plain'
          | 'text/html'
          | 'application/octet-stream'
          | 'application/zip'
          | 'application/gzip'
        size: number
        purpose?: 'evidence' | 'release'
      }
    }
    output: Upload
  }
  'uploads.get': {
    input: {
      id: string
    }
    output: Upload
  }
  'uploads.put': {
    input: {
      id: string
      exp: number
      sig: string
      body: BodyInit
      contentType?: string
    }
    output: Upload
  }
  'views.create': {
    input: {
      body: {
        scope: 'issues' | 'work'
        repo?: string
        name: string
        query: Record<string, string>
      }
    }
    output: SavedView
  }
  'views.delete': {
    input: {
      id: string
    }
    output: void
  }
  'views.list': {
    input: {
      scope?: 'issues' | 'work'
      repo?: string
    }
    output: {
      object: 'list'
      data: Array<SavedView>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'views.update': {
    input: {
      id: string
      body: {
        name?: string
        query?: Record<string, string>
      }
    }
    output: SavedView
  }
  'watches.get': {
    input: {
      owner: string
      repo: string
      subject?: string
    }
    output: Watch
  }
  'watches.set': {
    input: {
      owner: string
      repo: string
      body: {
        subject?: string
        level: 'all' | 'participating' | 'none' | null
      }
    }
    output: Watch
  }
  'webhooks.create': {
    input: {
      owner: string
      repo: string
      body: {
        endpoint: string
        events: Array<string>
        description?: string
      }
    }
    output: Webhook
  }
  'webhooks.delete': {
    input: {
      owner: string
      repo: string
      webhook: string
    }
    output: void
  }
  'webhooks.deliveries.get': {
    input: {
      owner: string
      repo: string
      webhook: string
      delivery: string
    }
    output: Delivery
  }
  'webhooks.deliveries.list': {
    input: {
      owner: string
      repo: string
      webhook: string
      limit?: number
      cursor?: string
      state?: 'pending' | 'succeeded' | 'failed'
    }
    output: {
      object: 'list'
      data: Array<Delivery>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'webhooks.deliveries.redeliver': {
    input: {
      owner: string
      repo: string
      webhook: string
      delivery: string
    }
    output: Delivery
  }
  'webhooks.get': {
    input: {
      owner: string
      repo: string
      webhook: string
    }
    output: Webhook
  }
  'webhooks.list': {
    input: {
      owner: string
      repo: string
    }
    output: {
      object: 'list'
      data: Array<Webhook>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'webhooks.ping': {
    input: {
      owner: string
      repo: string
      webhook: string
    }
    output: Delivery
  }
  'webhooks.replay': {
    input: {
      owner: string
      repo: string
      webhook: string
      body: {
        after_sequence: number
        limit?: number
      }
    }
    output: {
      object: 'replay'
      queued: number
      last_sequence: number
    }
  }
  'webhooks.rotate_secret': {
    input: {
      owner: string
      repo: string
      webhook: string
    }
    output: Webhook
  }
  'webhooks.update': {
    input: {
      owner: string
      repo: string
      webhook: string
      body: {
        endpoint?: string
        events?: Array<string>
        description?: string
        active?: boolean
      }
    }
    output: Webhook
  }
  'work.counts': {
    input: {
      repo?: string
      type?: 'change' | 'issue' | 'run' | 'mirror' | 'notification' | 'secret'
      state?: string
      author?: string
      label?: string
    }
    output: WorkCounts
  }
  'work.list': {
    input: {
      limit?: number
      cursor?: string
      section?: 'needs' | 'everything' | 'notifications'
      repo?: string
      type?: 'change' | 'issue' | 'run' | 'mirror' | 'notification' | 'secret'
      state?: string
      author?: string
      label?: string
    }
    output: {
      object: 'list'
      data: Array<WorkItem>
      has_more: boolean
      next_cursor: string | null
    }
  }
  'workflows.list': {
    input: {
      owner: string
      repo: string
      ref?: string
    }
    output: {
      object: 'list'
      data: Array<Workflow>
      has_more: boolean
      next_cursor: string | null
    }
  }
}

const OPERATIONS = {
  'access_rules.delete': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/access-rules/{rule}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'access_rules.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/access-rules',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'access_rules.put': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/access-rules/{rule}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'accounts.create': {
    method: 'POST',
    path: '/accounts',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'accounts.get': {
    method: 'GET',
    path: '/accounts/{handle}',
    query: ['fields'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'accounts.list': {
    method: 'GET',
    path: '/accounts',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'accounts.profile': {
    method: 'GET',
    path: '/accounts/{handle}/profile',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'accounts.update': {
    method: 'PATCH',
    path: '/accounts/{handle}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'achievements.list': {
    method: 'GET',
    path: '/accounts/{handle}/achievements',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'api.batch': {
    method: 'POST',
    path: '/batch',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: true,
    safety: 'write',
  },
  'api.errors': {
    method: 'GET',
    path: '/errors',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'api.limits': {
    method: 'GET',
    path: '/limits',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'api.openapi': {
    method: 'GET',
    path: '/openapi.json',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'api.root': {
    method: 'GET',
    path: '/',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'apps.create': {
    method: 'POST',
    path: '/user/apps',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'apps.delete': {
    method: 'DELETE',
    path: '/user/apps/{id}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'apps.list': {
    method: 'GET',
    path: '/user/apps',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'apps.update': {
    method: 'PATCH',
    path: '/user/apps/{id}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'auth.principal': {
    method: 'GET',
    path: '/auth/principal',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'authorizations.list': {
    method: 'GET',
    path: '/authorizations',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'authorizations.revoke': {
    method: 'DELETE',
    path: '/authorizations/{id}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'blocks.add': {
    method: 'PUT',
    path: '/accounts/{account}/blocks/{handle}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'blocks.list': {
    method: 'GET',
    path: '/accounts/{account}/blocks',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'blocks.remove': {
    method: 'DELETE',
    path: '/accounts/{account}/blocks/{handle}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'change_comments.address': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/comments/{comment}/address',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'change_comments.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/comments',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'change_comments.delete': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/changes/{number}/comments/{comment}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'change_comments.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/comments',
    query: ['file', 'unresolved', 'wait'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'change_comments.update': {
    method: 'PATCH',
    path: '/repos/{owner}/{repo}/changes/{number}/comments/{comment}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'changes.abandon': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/abandon',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'changes.approve_runs': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/runs/approve',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'changes.auto_merge.cancel': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/changes/{number}/auto-merge',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'changes.auto_merge.set': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/changes/{number}/auto-merge',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'changes.conflicts.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/conflicts',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'changes.conflicts.resolve': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/conflicts',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'changes.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'changes.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}',
    query: ['expand', 'fields', 'wait'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'changes.guide.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/guide',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'changes.guide.put': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/changes/{number}/guide',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'changes.land': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/land',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'changes.landability': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/landability',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'changes.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes',
    query: [
      'limit',
      'cursor',
      'state',
      'author',
      'label',
      'branch',
      'sort',
      'expand',
      'fields',
      'wait',
    ],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'changes.lock': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/changes/{number}/lock',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'changes.mark_ready': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/ready',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'changes.presence.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/presence',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'changes.presence.put': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/changes/{number}/presence',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'changes.queue.join': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/changes/{number}/queue',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'changes.queue.leave': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/changes/{number}/queue',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'changes.restore': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/restore',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'changes.revert': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/revert',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'changes.seen.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/seen',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'changes.seen.put': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/changes/{number}/seen',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'changes.timeline': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/timeline',
    query: ['limit', 'cursor'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'changes.unlock': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/changes/{number}/lock',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'changes.update': {
    method: 'PATCH',
    path: '/repos/{owner}/{repo}/changes/{number}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'checks.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/checks',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'checks.report': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/checks',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'codeowners.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/codeowners',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'collaborators.invite': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/collaborators/{login}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'collaborators.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/collaborators',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'collaborators.remove': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/collaborators/{login}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'comments.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/issues/{number}/comments',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'comments.delete': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/issues/comments/{comment}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'comments.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/issues/{number}/comments',
    query: ['limit', 'cursor', 'wait'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'comments.update': {
    method: 'PATCH',
    path: '/repos/{owner}/{repo}/issues/comments/{comment}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'confirmations.confirm': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/env/confirmations/{confirmation}/confirm',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'confirmations.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/env/confirmations',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'confirmations.revoke': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/env/confirmations/{confirmation}/revoke',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'dashboard.get': {
    method: 'GET',
    path: '/dashboard',
    query: ['account'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'dependencies.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/dependencies',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'dependencies.update': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/dependencies/update',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'env.audit': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/env/audit',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'env.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/env',
    query: ['environment'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'env.set': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/env/{name}/{environment}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'env.values': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/env/{environment}/values',
    query: ['names', 'check_only'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: true,
    safety: 'read',
  },
  'environments.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/environments',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'environments.update': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/environments/{environment}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'events.list': {
    method: 'GET',
    path: '/events',
    query: ['limit', 'cursor', 'repo', 'type', 'fields', 'wait'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'events.stream': {
    method: 'GET',
    path: '/events/stream',
    query: ['repo', 'type'],
    body: false,
    rawBody: false,
    json: false,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'evidence.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/evidence',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'evidence.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/evidence',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'files.put': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/files',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'findings.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/findings',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'findings.dismiss': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/findings/{finding}/dismiss',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'findings.import_sarif': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/findings/sarif',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'findings.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/findings',
    query: ['state'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'findings.resolve': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/findings/{finding}/resolve',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'follows.add': {
    method: 'PUT',
    path: '/user/following/{handle}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'follows.followers': {
    method: 'GET',
    path: '/accounts/{handle}/followers',
    query: ['limit', 'cursor'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'follows.following': {
    method: 'GET',
    path: '/accounts/{handle}/following',
    query: ['limit', 'cursor'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'follows.remove': {
    method: 'DELETE',
    path: '/user/following/{handle}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'git.blame': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/git/blame',
    query: ['path', 'ref', 'from', 'to'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'git.blob': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/git/blob',
    query: ['ref', 'path'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'git.commit': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/git/commits/{sha}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'git.commits': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/git/commits',
    query: ['limit', 'cursor', 'ref', 'path'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'git.compare': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/git/compare',
    query: ['base', 'head', 'path'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'git.diff': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/git/commits/{sha}/diff',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'git.raw': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/git/raw',
    query: ['ref', 'path'],
    body: false,
    rawBody: false,
    json: false,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'git.refs': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/git/refs',
    query: ['limit', 'cursor', 'kind', 'q', 'fields'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'git.tree': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/git/tree',
    query: ['ref', 'path', 'last_commit', 'recursive'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'github.device.poll': {
    method: 'POST',
    path: '/github/device/poll',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'github.device.start': {
    method: 'POST',
    path: '/github/device',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'github.oauth.finish': {
    method: 'POST',
    path: '/github/oauth/finish',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'github.oauth.start': {
    method: 'POST',
    path: '/github/oauth',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'github.repos.list': {
    method: 'POST',
    path: '/github/repos',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'handoffs.start': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/handoffs',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'imports.batch': {
    method: 'POST',
    path: '/imports/batch',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'imports.create': {
    method: 'POST',
    path: '/imports',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'imports.jobs.get': {
    method: 'GET',
    path: '/imports/jobs/{id}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'imports.list': {
    method: 'GET',
    path: '/imports',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'inbox.list': {
    method: 'GET',
    path: '/inbox',
    query: ['limit'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'integrations.connect': {
    method: 'PUT',
    path: '/accounts/{handle}/integrations/{integration}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'integrations.disconnect': {
    method: 'DELETE',
    path: '/accounts/{handle}/integrations/{integration}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'integrations.list': {
    method: 'GET',
    path: '/accounts/{handle}/integrations',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'integrations.repo': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/integrations',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'integrations.set': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/integrations/{integration}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'invitations.accept': {
    method: 'POST',
    path: '/invitations/accept',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'invitations.create': {
    method: 'POST',
    path: '/accounts/{handle}/invitations',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'invitations.list': {
    method: 'GET',
    path: '/accounts/{handle}/invitations',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'invitations.revoke': {
    method: 'DELETE',
    path: '/accounts/{handle}/invitations/{invitation}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'issue_evidence.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/issues/{number}/evidence',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'issue_evidence.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/issues/{number}/evidence',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'issues.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/issues',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'issues.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/issues/{number}',
    query: ['fields', 'wait'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'issues.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/issues',
    query: [
      'limit',
      'cursor',
      'state',
      'label',
      'author',
      'assignee',
      'milestone',
      'parent',
      'sort',
      'fields',
      'wait',
    ],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'issues.lock': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/issues/{number}/lock',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'issues.presence.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/issues/{number}/presence',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'issues.presence.put': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/issues/{number}/presence',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'issues.templates': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/issue-templates',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'issues.timeline': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/issues/{number}/timeline',
    query: ['limit', 'cursor'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'issues.unlock': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/issues/{number}/lock',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'issues.update': {
    method: 'PATCH',
    path: '/repos/{owner}/{repo}/issues/{number}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'labels.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/labels',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'labels.delete': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/labels/{label}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'labels.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/labels',
    query: ['wait'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'labels.update': {
    method: 'PATCH',
    path: '/repos/{owner}/{repo}/labels/{label}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'links.list': {
    method: 'GET',
    path: '/accounts/{handle}/links',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'links.remove': {
    method: 'DELETE',
    path: '/accounts/{handle}/links/{host}',
    query: ['login'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'links.set': {
    method: 'PUT',
    path: '/accounts/{handle}/links/{host}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'members.list': {
    method: 'GET',
    path: '/accounts/{handle}/members',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'members.remove': {
    method: 'DELETE',
    path: '/accounts/{handle}/members/{login}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'members.set': {
    method: 'PUT',
    path: '/accounts/{handle}/members/{login}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'milestones.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/milestones',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'milestones.delete': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/milestones/{milestone}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'milestones.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/milestones/{milestone}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'milestones.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/milestones',
    query: ['state', 'wait'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'milestones.update': {
    method: 'PATCH',
    path: '/repos/{owner}/{repo}/milestones/{milestone}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'mirrors.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/mirrors',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'mirrors.delete': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/mirrors/{mirror}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'mirrors.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/mirrors',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'mirrors.sync': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/mirrors/{mirror}/sync',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'mirrors.update': {
    method: 'PATCH',
    path: '/repos/{owner}/{repo}/mirrors/{mirror}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'notifications.count': {
    method: 'GET',
    path: '/notifications/count',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'notifications.list': {
    method: 'GET',
    path: '/notifications',
    query: ['limit', 'cursor', 'unread', 'kind'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'notifications.preferences': {
    method: 'GET',
    path: '/notifications/preferences',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'notifications.read': {
    method: 'POST',
    path: '/notifications/{notification}/read',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'notifications.read_all': {
    method: 'POST',
    path: '/notifications/read',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'notifications.update_preferences': {
    method: 'PATCH',
    path: '/notifications/preferences',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'operations.get': {
    method: 'GET',
    path: '/operations/{id}',
    query: ['wait'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'org_security.get': {
    method: 'GET',
    path: '/accounts/{handle}/security',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'org_security.update': {
    method: 'PATCH',
    path: '/accounts/{handle}/security',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'patch_sets.compare': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/compare',
    query: ['from', 'to'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'patch_sets.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/patch-sets',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'patch_sets.files': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/patch-sets/{patchSet}/files',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'patch_sets.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/patch-sets/{patchSet}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'patch_sets.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/patch-sets',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'people.list': {
    method: 'GET',
    path: '/people',
    query: ['limit', 'cursor', 'q'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'pipelines.approve': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/pipelines/{run}/jobs/{job}/approval',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'pipelines.artifacts.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/pipelines/{run}/artifacts/{name}',
    query: [],
    body: false,
    rawBody: false,
    json: false,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'pipelines.artifacts.put': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/pipelines/{run}/jobs/{job}/artifacts/{name}',
    query: ['filename', 'retention_days'],
    body: false,
    rawBody: true,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'pipelines.cancel': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/pipelines/{run}/cancel',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'pipelines.claim': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/pipelines/claim',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'pipelines.env': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/pipelines/{run}/jobs/{job}/env',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: true,
    safety: 'read',
  },
  'pipelines.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/pipelines/{run}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'pipelines.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/pipelines',
    query: ['limit', 'cursor', 'status', 'workflow'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'pipelines.log': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/pipelines/{run}/jobs/{job}/steps/{step}/log',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'pipelines.report': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/pipelines/{run}/jobs/{job}/steps/{step}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'pipelines.rerun': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/pipelines/{run}/rerun',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'pipelines.resume': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/pipelines/{run}/jobs/{job}/steps/{step}/resume',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'pipelines.start': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/pipelines',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'pipelines.wait': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/pipelines/{run}/jobs/{job}/steps/{step}/wait',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'policy.add_exception': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/policy/exceptions',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'policy.create_rule': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/policy/rules',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'policy.delete_rule': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/policy/rules/{rule}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'policy.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/changes/{number}/policy',
    query: ['wait'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'policy.proposals.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/policy/proposals',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'policy.remove_exception': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/policy/exceptions/{exception}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'policy.rules': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/policy',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'policy.simulate': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/policy/simulate',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'policy.update_rule': {
    method: 'PATCH',
    path: '/repos/{owner}/{repo}/policy/rules/{rule}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'preferences.get': {
    method: 'GET',
    path: '/user/preferences',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'preferences.update': {
    method: 'PATCH',
    path: '/user/preferences',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'profile_md.get': {
    method: 'GET',
    path: '/accounts/{handle}/profile.md',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'profile_md.put': {
    method: 'PUT',
    path: '/accounts/{handle}/profile.md',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'profile_md.versions': {
    method: 'GET',
    path: '/accounts/{handle}/profile.md/versions',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'providers.audit': {
    method: 'GET',
    path: '/providers/audit',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'providers.disconnect': {
    method: 'DELETE',
    path: '/providers/{provider}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'providers.list': {
    method: 'GET',
    path: '/providers',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'providers.oauth.finish': {
    method: 'POST',
    path: '/providers/{provider}/oauth/finish',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'providers.oauth.start': {
    method: 'POST',
    path: '/providers/{provider}/oauth',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'providers.repos.list': {
    method: 'POST',
    path: '/providers/{provider}/repos',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'queues.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/queue',
    query: ['base'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'reactions.add': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/reactions',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'reactions.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/reactions',
    query: ['subject'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'reactions.remove': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/reactions',
    query: ['subject', 'reaction'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'releases.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/releases',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'releases.delete': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/releases/{tag}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'releases.download': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/releases/{tag}/assets/{asset}/download',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'releases.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/releases/{tag}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'releases.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/releases',
    query: ['limit', 'cursor', 'channel'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'releases.notes': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/release-notes',
    query: ['since'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'releases.update': {
    method: 'PATCH',
    path: '/repos/{owner}/{repo}/releases/{tag}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'reports.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/reports',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'reports.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/reports',
    query: ['state'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'reports.resolve': {
    method: 'PATCH',
    path: '/repos/{owner}/{repo}/reports/{id}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repos.code_index.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/code-index',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.code_index.reindex': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/code-index',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repos.context': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/context',
    query: ['fields', 'wait'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.contributors': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/contributors',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.create': {
    method: 'POST',
    path: '/repos',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repos.delete': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}',
    query: ['confirm'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'repos.detach': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/fork/detach',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'repos.fork': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/forks',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repos.forks.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/forks',
    query: ['limit', 'cursor'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.forks.sync': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/fork/sync',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repos.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}',
    query: ['fields', 'wait'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.insights': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/insights',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.interaction_limit.remove': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/interaction-limit',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repos.interaction_limit.set': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/interaction-limit',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repos.list': {
    method: 'GET',
    path: '/repos',
    query: ['limit', 'cursor', 'owner', 'fields'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.number': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/numbers/{number}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.permission': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/permission',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.provenance': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/provenance',
    query: ['path', 'line', 'ref', 'change'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.provider.adopt': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/provider/adopt',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repos.provider.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/provider',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.provider.issues.comments': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/provider/issues/{number}/comments',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.provider.issues.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/provider/issues/{number}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.provider.issues.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/provider/issues',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.provider.pulls.comments': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/provider/pulls/{number}/comments',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.provider.pulls.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/provider/pulls/{number}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.provider.pulls.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/provider/pulls',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.provider.pulls.patch': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/provider/pulls/{number}/patch',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.provider.refresh': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/provider/refresh',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repos.provider.releases.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/provider/releases',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'repos.transfer': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/transfer',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repos.update': {
    method: 'PATCH',
    path: '/repos/{owner}/{repo}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repository_invitations.accept': {
    method: 'POST',
    path: '/user/repository-invitations/{id}/accept',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repository_invitations.decline': {
    method: 'DELETE',
    path: '/user/repository-invitations/{id}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'repository_invitations.list': {
    method: 'GET',
    path: '/user/repository-invitations',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'reviews.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/changes/{number}/reviews',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'runners.claim': {
    method: 'POST',
    path: '/runners/claim',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'runners.create': {
    method: 'POST',
    path: '/runners',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: true,
    safety: 'write',
  },
  'runners.delete': {
    method: 'DELETE',
    path: '/runners/{id}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'runners.get': {
    method: 'GET',
    path: '/runners/{id}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'runners.heartbeat': {
    method: 'POST',
    path: '/runners/heartbeat',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'runners.jobs': {
    method: 'GET',
    path: '/runners/{id}/jobs',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'runners.list': {
    method: 'GET',
    path: '/runners',
    query: ['account'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'runners.report': {
    method: 'POST',
    path: '/runners/report',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'runners.update': {
    method: 'PATCH',
    path: '/runners/{id}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'runners.wait': {
    method: 'POST',
    path: '/runners/wait',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'search.code': {
    method: 'GET',
    path: '/search/code',
    query: ['q', 'limit'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'search.query': {
    method: 'GET',
    path: '/search',
    query: ['limit', 'cursor', 'q', 'fields'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'secret_alerts.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/secret-alerts',
    query: ['state'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'secret_alerts.resolve': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/secret-alerts/{id}/resolve',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'secret_bypasses.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/secret-bypasses',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'security_log.list': {
    method: 'GET',
    path: '/user/security-log',
    query: ['limit', 'cursor'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'ssh_keys.create': {
    method: 'POST',
    path: '/user/keys',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'ssh_keys.delete': {
    method: 'DELETE',
    path: '/user/keys/{id}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'destructive',
  },
  'ssh_keys.list': {
    method: 'GET',
    path: '/user/keys',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'ssh_keys.public': {
    method: 'GET',
    path: '/accounts/{handle}/keys',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'stacks.land': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/stacks/{stack}/land',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'stars.add': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/star',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'stars.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/star',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'stars.remove': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/star',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'status.get': {
    method: 'GET',
    path: '/status',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'sync.get': {
    method: 'GET',
    path: '/sync',
    query: ['repo', 'cursor', 'limit', 'wait'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'teams.create': {
    method: 'POST',
    path: '/accounts/{handle}/teams',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'teams.delete': {
    method: 'DELETE',
    path: '/accounts/{handle}/teams/{slug}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'teams.get': {
    method: 'GET',
    path: '/accounts/{handle}/teams/{slug}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'teams.list': {
    method: 'GET',
    path: '/accounts/{handle}/teams',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'teams.members.add': {
    method: 'PUT',
    path: '/accounts/{handle}/teams/{slug}/members/{login}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'teams.members.remove': {
    method: 'DELETE',
    path: '/accounts/{handle}/teams/{slug}/members/{login}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'teams.repos.remove': {
    method: 'DELETE',
    path: '/accounts/{handle}/teams/{slug}/repos/{owner}/{repo}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'teams.repos.set': {
    method: 'PUT',
    path: '/accounts/{handle}/teams/{slug}/repos/{owner}/{repo}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'teams.update': {
    method: 'PATCH',
    path: '/accounts/{handle}/teams/{slug}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'tokens.create': {
    method: 'POST',
    path: '/tokens',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: true,
    safety: 'write',
  },
  'tokens.get': {
    method: 'GET',
    path: '/tokens/{id}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'tokens.list': {
    method: 'GET',
    path: '/tokens',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'tokens.revoke': {
    method: 'DELETE',
    path: '/tokens/{id}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'triggers.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/triggers',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'uploads.content': {
    method: 'GET',
    path: '/uploads/{id}/content',
    query: [],
    body: false,
    rawBody: false,
    json: false,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'uploads.create': {
    method: 'POST',
    path: '/uploads',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: true,
    safety: 'write',
  },
  'uploads.get': {
    method: 'GET',
    path: '/uploads/{id}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'uploads.put': {
    method: 'PUT',
    path: '/uploads/{id}/data',
    query: ['exp', 'sig'],
    body: false,
    rawBody: true,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'views.create': {
    method: 'POST',
    path: '/user/views',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'views.delete': {
    method: 'DELETE',
    path: '/user/views/{id}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'views.list': {
    method: 'GET',
    path: '/user/views',
    query: ['scope', 'repo'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'views.update': {
    method: 'PATCH',
    path: '/user/views/{id}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'watches.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/watch',
    query: ['subject'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'watches.set': {
    method: 'PUT',
    path: '/repos/{owner}/{repo}/watch',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'webhooks.create': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/webhooks',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: true,
    safety: 'write',
  },
  'webhooks.delete': {
    method: 'DELETE',
    path: '/repos/{owner}/{repo}/webhooks/{webhook}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'destructive',
  },
  'webhooks.deliveries.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/webhooks/{webhook}/deliveries/{delivery}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'webhooks.deliveries.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/webhooks/{webhook}/deliveries',
    query: ['limit', 'cursor', 'state'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'webhooks.deliveries.redeliver': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/webhooks/{webhook}/deliveries/{delivery}/redeliver',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'webhooks.get': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/webhooks/{webhook}',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'webhooks.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/webhooks',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'webhooks.ping': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/webhooks/{webhook}/ping',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'webhooks.replay': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/webhooks/{webhook}/replay',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: false,
    safety: 'write',
  },
  'webhooks.rotate_secret': {
    method: 'POST',
    path: '/repos/{owner}/{repo}/webhooks/{webhook}/rotate-secret',
    query: [],
    body: false,
    rawBody: false,
    json: true,
    idempotent: false,
    secretResponse: true,
    safety: 'write',
  },
  'webhooks.update': {
    method: 'PATCH',
    path: '/repos/{owner}/{repo}/webhooks/{webhook}',
    query: [],
    body: true,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'write',
  },
  'work.counts': {
    method: 'GET',
    path: '/work/counts',
    query: ['repo', 'type', 'state', 'author', 'label'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'work.list': {
    method: 'GET',
    path: '/work',
    query: [
      'limit',
      'cursor',
      'section',
      'repo',
      'type',
      'state',
      'author',
      'label',
    ],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
  'workflows.list': {
    method: 'GET',
    path: '/repos/{owner}/{repo}/workflows',
    query: ['ref'],
    body: false,
    rawBody: false,
    json: true,
    idempotent: true,
    secretResponse: false,
    safety: 'read',
  },
} as const

export interface Client extends Core {
  access_rules: {
    delete: (
      input: Operations['access_rules.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['access_rules.delete']['output']>
    list: (
      input: Operations['access_rules.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['access_rules.list']['output']>
    put: (
      input: Operations['access_rules.put']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['access_rules.put']['output']>
  }
  accounts: {
    create: (
      input: Operations['accounts.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['accounts.create']['output']>
    get: (
      input: Operations['accounts.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['accounts.get']['output']>
    list: (
      input?: Operations['accounts.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['accounts.list']['output']>
    profile: (
      input: Operations['accounts.profile']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['accounts.profile']['output']>
    update: (
      input: Operations['accounts.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['accounts.update']['output']>
  }
  achievements: {
    list: (
      input: Operations['achievements.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['achievements.list']['output']>
  }
  api: {
    batch: (
      input: Operations['api.batch']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['api.batch']['output']>
    errors: (
      input?: Operations['api.errors']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['api.errors']['output']>
    limits: (
      input?: Operations['api.limits']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['api.limits']['output']>
    openapi: (
      input?: Operations['api.openapi']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['api.openapi']['output']>
    root: (
      input?: Operations['api.root']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['api.root']['output']>
  }
  apps: {
    create: (
      input: Operations['apps.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['apps.create']['output']>
    delete: (
      input: Operations['apps.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['apps.delete']['output']>
    list: (
      input?: Operations['apps.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['apps.list']['output']>
    update: (
      input: Operations['apps.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['apps.update']['output']>
  }
  auth: {
    principal: (
      input?: Operations['auth.principal']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['auth.principal']['output']>
  }
  authorizations: {
    list: (
      input?: Operations['authorizations.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['authorizations.list']['output']>
    revoke: (
      input: Operations['authorizations.revoke']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['authorizations.revoke']['output']>
  }
  blocks: {
    add: (
      input: Operations['blocks.add']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['blocks.add']['output']>
    list: (
      input: Operations['blocks.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['blocks.list']['output']>
    remove: (
      input: Operations['blocks.remove']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['blocks.remove']['output']>
  }
  change_comments: {
    address: (
      input: Operations['change_comments.address']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['change_comments.address']['output']>
    create: (
      input: Operations['change_comments.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['change_comments.create']['output']>
    delete: (
      input: Operations['change_comments.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['change_comments.delete']['output']>
    list: (
      input: Operations['change_comments.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['change_comments.list']['output']>
    update: (
      input: Operations['change_comments.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['change_comments.update']['output']>
  }
  changes: {
    abandon: (
      input: Operations['changes.abandon']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.abandon']['output']>
    approve_runs: (
      input: Operations['changes.approve_runs']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.approve_runs']['output']>
    create: (
      input: Operations['changes.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.create']['output']>
    get: (
      input: Operations['changes.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.get']['output']>
    land: (
      input: Operations['changes.land']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.land']['output']>
    landability: (
      input: Operations['changes.landability']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.landability']['output']>
    list: (
      input: Operations['changes.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.list']['output']>
    lock: (
      input: Operations['changes.lock']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.lock']['output']>
    mark_ready: (
      input: Operations['changes.mark_ready']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.mark_ready']['output']>
    restore: (
      input: Operations['changes.restore']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.restore']['output']>
    revert: (
      input: Operations['changes.revert']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.revert']['output']>
    timeline: (
      input: Operations['changes.timeline']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.timeline']['output']>
    unlock: (
      input: Operations['changes.unlock']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.unlock']['output']>
    update: (
      input: Operations['changes.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['changes.update']['output']>
    auto_merge: {
      cancel: (
        input: Operations['changes.auto_merge.cancel']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['changes.auto_merge.cancel']['output']>
      set: (
        input: Operations['changes.auto_merge.set']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['changes.auto_merge.set']['output']>
    }
    conflicts: {
      get: (
        input: Operations['changes.conflicts.get']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['changes.conflicts.get']['output']>
      resolve: (
        input: Operations['changes.conflicts.resolve']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['changes.conflicts.resolve']['output']>
    }
    guide: {
      get: (
        input: Operations['changes.guide.get']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['changes.guide.get']['output']>
      put: (
        input: Operations['changes.guide.put']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['changes.guide.put']['output']>
    }
    presence: {
      get: (
        input: Operations['changes.presence.get']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['changes.presence.get']['output']>
      put: (
        input: Operations['changes.presence.put']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['changes.presence.put']['output']>
    }
    queue: {
      join: (
        input: Operations['changes.queue.join']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['changes.queue.join']['output']>
      leave: (
        input: Operations['changes.queue.leave']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['changes.queue.leave']['output']>
    }
    seen: {
      get: (
        input: Operations['changes.seen.get']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['changes.seen.get']['output']>
      put: (
        input: Operations['changes.seen.put']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['changes.seen.put']['output']>
    }
  }
  checks: {
    list: (
      input: Operations['checks.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['checks.list']['output']>
    report: (
      input: Operations['checks.report']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['checks.report']['output']>
  }
  codeowners: {
    get: (
      input: Operations['codeowners.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['codeowners.get']['output']>
  }
  collaborators: {
    invite: (
      input: Operations['collaborators.invite']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['collaborators.invite']['output']>
    list: (
      input: Operations['collaborators.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['collaborators.list']['output']>
    remove: (
      input: Operations['collaborators.remove']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['collaborators.remove']['output']>
  }
  comments: {
    create: (
      input: Operations['comments.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['comments.create']['output']>
    delete: (
      input: Operations['comments.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['comments.delete']['output']>
    list: (
      input: Operations['comments.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['comments.list']['output']>
    update: (
      input: Operations['comments.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['comments.update']['output']>
  }
  confirmations: {
    confirm: (
      input: Operations['confirmations.confirm']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['confirmations.confirm']['output']>
    list: (
      input: Operations['confirmations.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['confirmations.list']['output']>
    revoke: (
      input: Operations['confirmations.revoke']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['confirmations.revoke']['output']>
  }
  dashboard: {
    get: (
      input?: Operations['dashboard.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['dashboard.get']['output']>
  }
  dependencies: {
    list: (
      input: Operations['dependencies.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['dependencies.list']['output']>
    update: (
      input: Operations['dependencies.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['dependencies.update']['output']>
  }
  env: {
    audit: (
      input: Operations['env.audit']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['env.audit']['output']>
    list: (
      input: Operations['env.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['env.list']['output']>
    set: (
      input: Operations['env.set']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['env.set']['output']>
    values: (
      input: Operations['env.values']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['env.values']['output']>
  }
  environments: {
    list: (
      input: Operations['environments.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['environments.list']['output']>
    update: (
      input: Operations['environments.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['environments.update']['output']>
  }
  events: {
    list: (
      input?: Operations['events.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['events.list']['output']>
    stream: (
      input?: Operations['events.stream']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['events.stream']['output']>
  }
  evidence: {
    create: (
      input: Operations['evidence.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['evidence.create']['output']>
    list: (
      input: Operations['evidence.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['evidence.list']['output']>
  }
  files: {
    put: (
      input: Operations['files.put']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['files.put']['output']>
  }
  findings: {
    create: (
      input: Operations['findings.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['findings.create']['output']>
    dismiss: (
      input: Operations['findings.dismiss']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['findings.dismiss']['output']>
    import_sarif: (
      input: Operations['findings.import_sarif']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['findings.import_sarif']['output']>
    list: (
      input: Operations['findings.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['findings.list']['output']>
    resolve: (
      input: Operations['findings.resolve']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['findings.resolve']['output']>
  }
  follows: {
    add: (
      input: Operations['follows.add']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['follows.add']['output']>
    followers: (
      input: Operations['follows.followers']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['follows.followers']['output']>
    following: (
      input: Operations['follows.following']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['follows.following']['output']>
    remove: (
      input: Operations['follows.remove']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['follows.remove']['output']>
  }
  git: {
    blame: (
      input: Operations['git.blame']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['git.blame']['output']>
    blob: (
      input: Operations['git.blob']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['git.blob']['output']>
    commit: (
      input: Operations['git.commit']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['git.commit']['output']>
    commits: (
      input: Operations['git.commits']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['git.commits']['output']>
    compare: (
      input: Operations['git.compare']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['git.compare']['output']>
    diff: (
      input: Operations['git.diff']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['git.diff']['output']>
    raw: (
      input: Operations['git.raw']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['git.raw']['output']>
    refs: (
      input: Operations['git.refs']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['git.refs']['output']>
    tree: (
      input: Operations['git.tree']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['git.tree']['output']>
  }
  github: {
    device: {
      poll: (
        input: Operations['github.device.poll']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['github.device.poll']['output']>
      start: (
        input?: Operations['github.device.start']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['github.device.start']['output']>
    }
    oauth: {
      finish: (
        input: Operations['github.oauth.finish']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['github.oauth.finish']['output']>
      start: (
        input: Operations['github.oauth.start']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['github.oauth.start']['output']>
    }
    repos: {
      list: (
        input: Operations['github.repos.list']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['github.repos.list']['output']>
    }
  }
  handoffs: {
    start: (
      input: Operations['handoffs.start']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['handoffs.start']['output']>
  }
  imports: {
    batch: (
      input: Operations['imports.batch']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['imports.batch']['output']>
    create: (
      input: Operations['imports.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['imports.create']['output']>
    list: (
      input?: Operations['imports.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['imports.list']['output']>
    jobs: {
      get: (
        input: Operations['imports.jobs.get']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['imports.jobs.get']['output']>
    }
  }
  inbox: {
    list: (
      input?: Operations['inbox.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['inbox.list']['output']>
  }
  integrations: {
    connect: (
      input: Operations['integrations.connect']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['integrations.connect']['output']>
    disconnect: (
      input: Operations['integrations.disconnect']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['integrations.disconnect']['output']>
    list: (
      input: Operations['integrations.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['integrations.list']['output']>
    repo: (
      input: Operations['integrations.repo']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['integrations.repo']['output']>
    set: (
      input: Operations['integrations.set']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['integrations.set']['output']>
  }
  invitations: {
    accept: (
      input: Operations['invitations.accept']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['invitations.accept']['output']>
    create: (
      input: Operations['invitations.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['invitations.create']['output']>
    list: (
      input: Operations['invitations.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['invitations.list']['output']>
    revoke: (
      input: Operations['invitations.revoke']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['invitations.revoke']['output']>
  }
  issue_evidence: {
    create: (
      input: Operations['issue_evidence.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['issue_evidence.create']['output']>
    list: (
      input: Operations['issue_evidence.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['issue_evidence.list']['output']>
  }
  issues: {
    create: (
      input: Operations['issues.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['issues.create']['output']>
    get: (
      input: Operations['issues.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['issues.get']['output']>
    list: (
      input: Operations['issues.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['issues.list']['output']>
    lock: (
      input: Operations['issues.lock']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['issues.lock']['output']>
    templates: (
      input: Operations['issues.templates']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['issues.templates']['output']>
    timeline: (
      input: Operations['issues.timeline']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['issues.timeline']['output']>
    unlock: (
      input: Operations['issues.unlock']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['issues.unlock']['output']>
    update: (
      input: Operations['issues.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['issues.update']['output']>
    presence: {
      get: (
        input: Operations['issues.presence.get']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['issues.presence.get']['output']>
      put: (
        input: Operations['issues.presence.put']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['issues.presence.put']['output']>
    }
  }
  labels: {
    create: (
      input: Operations['labels.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['labels.create']['output']>
    delete: (
      input: Operations['labels.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['labels.delete']['output']>
    list: (
      input: Operations['labels.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['labels.list']['output']>
    update: (
      input: Operations['labels.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['labels.update']['output']>
  }
  links: {
    list: (
      input: Operations['links.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['links.list']['output']>
    remove: (
      input: Operations['links.remove']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['links.remove']['output']>
    set: (
      input: Operations['links.set']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['links.set']['output']>
  }
  members: {
    list: (
      input: Operations['members.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['members.list']['output']>
    remove: (
      input: Operations['members.remove']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['members.remove']['output']>
    set: (
      input: Operations['members.set']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['members.set']['output']>
  }
  milestones: {
    create: (
      input: Operations['milestones.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['milestones.create']['output']>
    delete: (
      input: Operations['milestones.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['milestones.delete']['output']>
    get: (
      input: Operations['milestones.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['milestones.get']['output']>
    list: (
      input: Operations['milestones.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['milestones.list']['output']>
    update: (
      input: Operations['milestones.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['milestones.update']['output']>
  }
  mirrors: {
    create: (
      input: Operations['mirrors.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['mirrors.create']['output']>
    delete: (
      input: Operations['mirrors.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['mirrors.delete']['output']>
    list: (
      input: Operations['mirrors.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['mirrors.list']['output']>
    sync: (
      input: Operations['mirrors.sync']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['mirrors.sync']['output']>
    update: (
      input: Operations['mirrors.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['mirrors.update']['output']>
  }
  notifications: {
    count: (
      input?: Operations['notifications.count']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['notifications.count']['output']>
    list: (
      input?: Operations['notifications.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['notifications.list']['output']>
    preferences: (
      input?: Operations['notifications.preferences']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['notifications.preferences']['output']>
    read: (
      input: Operations['notifications.read']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['notifications.read']['output']>
    read_all: (
      input?: Operations['notifications.read_all']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['notifications.read_all']['output']>
    update_preferences: (
      input: Operations['notifications.update_preferences']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['notifications.update_preferences']['output']>
  }
  operations: {
    get: (
      input: Operations['operations.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['operations.get']['output']>
  }
  org_security: {
    get: (
      input: Operations['org_security.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['org_security.get']['output']>
    update: (
      input: Operations['org_security.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['org_security.update']['output']>
  }
  patch_sets: {
    compare: (
      input: Operations['patch_sets.compare']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['patch_sets.compare']['output']>
    create: (
      input: Operations['patch_sets.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['patch_sets.create']['output']>
    files: (
      input: Operations['patch_sets.files']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['patch_sets.files']['output']>
    get: (
      input: Operations['patch_sets.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['patch_sets.get']['output']>
    list: (
      input: Operations['patch_sets.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['patch_sets.list']['output']>
  }
  people: {
    list: (
      input?: Operations['people.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['people.list']['output']>
  }
  pipelines: {
    approve: (
      input: Operations['pipelines.approve']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['pipelines.approve']['output']>
    cancel: (
      input: Operations['pipelines.cancel']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['pipelines.cancel']['output']>
    claim: (
      input: Operations['pipelines.claim']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['pipelines.claim']['output']>
    env: (
      input: Operations['pipelines.env']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['pipelines.env']['output']>
    get: (
      input: Operations['pipelines.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['pipelines.get']['output']>
    list: (
      input: Operations['pipelines.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['pipelines.list']['output']>
    log: (
      input: Operations['pipelines.log']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['pipelines.log']['output']>
    report: (
      input: Operations['pipelines.report']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['pipelines.report']['output']>
    rerun: (
      input: Operations['pipelines.rerun']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['pipelines.rerun']['output']>
    resume: (
      input: Operations['pipelines.resume']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['pipelines.resume']['output']>
    start: (
      input: Operations['pipelines.start']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['pipelines.start']['output']>
    wait: (
      input: Operations['pipelines.wait']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['pipelines.wait']['output']>
    artifacts: {
      get: (
        input: Operations['pipelines.artifacts.get']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['pipelines.artifacts.get']['output']>
      put: (
        input: Operations['pipelines.artifacts.put']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['pipelines.artifacts.put']['output']>
    }
  }
  policy: {
    add_exception: (
      input: Operations['policy.add_exception']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['policy.add_exception']['output']>
    create_rule: (
      input: Operations['policy.create_rule']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['policy.create_rule']['output']>
    delete_rule: (
      input: Operations['policy.delete_rule']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['policy.delete_rule']['output']>
    get: (
      input: Operations['policy.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['policy.get']['output']>
    remove_exception: (
      input: Operations['policy.remove_exception']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['policy.remove_exception']['output']>
    rules: (
      input: Operations['policy.rules']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['policy.rules']['output']>
    simulate: (
      input: Operations['policy.simulate']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['policy.simulate']['output']>
    update_rule: (
      input: Operations['policy.update_rule']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['policy.update_rule']['output']>
    proposals: {
      create: (
        input: Operations['policy.proposals.create']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['policy.proposals.create']['output']>
    }
  }
  preferences: {
    get: (
      input?: Operations['preferences.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['preferences.get']['output']>
    update: (
      input: Operations['preferences.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['preferences.update']['output']>
  }
  profile_md: {
    get: (
      input: Operations['profile_md.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['profile_md.get']['output']>
    put: (
      input: Operations['profile_md.put']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['profile_md.put']['output']>
    versions: (
      input: Operations['profile_md.versions']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['profile_md.versions']['output']>
  }
  providers: {
    audit: (
      input?: Operations['providers.audit']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['providers.audit']['output']>
    disconnect: (
      input: Operations['providers.disconnect']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['providers.disconnect']['output']>
    list: (
      input?: Operations['providers.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['providers.list']['output']>
    oauth: {
      finish: (
        input: Operations['providers.oauth.finish']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['providers.oauth.finish']['output']>
      start: (
        input: Operations['providers.oauth.start']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['providers.oauth.start']['output']>
    }
    repos: {
      list: (
        input: Operations['providers.repos.list']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['providers.repos.list']['output']>
    }
  }
  queues: {
    get: (
      input: Operations['queues.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['queues.get']['output']>
  }
  reactions: {
    add: (
      input: Operations['reactions.add']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['reactions.add']['output']>
    list: (
      input: Operations['reactions.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['reactions.list']['output']>
    remove: (
      input: Operations['reactions.remove']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['reactions.remove']['output']>
  }
  releases: {
    create: (
      input: Operations['releases.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['releases.create']['output']>
    delete: (
      input: Operations['releases.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['releases.delete']['output']>
    download: (
      input: Operations['releases.download']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['releases.download']['output']>
    get: (
      input: Operations['releases.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['releases.get']['output']>
    list: (
      input: Operations['releases.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['releases.list']['output']>
    notes: (
      input: Operations['releases.notes']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['releases.notes']['output']>
    update: (
      input: Operations['releases.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['releases.update']['output']>
  }
  reports: {
    create: (
      input: Operations['reports.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['reports.create']['output']>
    list: (
      input: Operations['reports.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['reports.list']['output']>
    resolve: (
      input: Operations['reports.resolve']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['reports.resolve']['output']>
  }
  repos: {
    context: (
      input: Operations['repos.context']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.context']['output']>
    contributors: (
      input: Operations['repos.contributors']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.contributors']['output']>
    create: (
      input: Operations['repos.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.create']['output']>
    delete: (
      input: Operations['repos.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.delete']['output']>
    detach: (
      input: Operations['repos.detach']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.detach']['output']>
    fork: (
      input: Operations['repos.fork']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.fork']['output']>
    get: (
      input: Operations['repos.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.get']['output']>
    insights: (
      input: Operations['repos.insights']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.insights']['output']>
    list: (
      input?: Operations['repos.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.list']['output']>
    number: (
      input: Operations['repos.number']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.number']['output']>
    permission: (
      input: Operations['repos.permission']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.permission']['output']>
    provenance: (
      input: Operations['repos.provenance']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.provenance']['output']>
    transfer: (
      input: Operations['repos.transfer']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.transfer']['output']>
    update: (
      input: Operations['repos.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repos.update']['output']>
    code_index: {
      get: (
        input: Operations['repos.code_index.get']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['repos.code_index.get']['output']>
      reindex: (
        input: Operations['repos.code_index.reindex']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['repos.code_index.reindex']['output']>
    }
    forks: {
      list: (
        input: Operations['repos.forks.list']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['repos.forks.list']['output']>
      sync: (
        input: Operations['repos.forks.sync']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['repos.forks.sync']['output']>
    }
    interaction_limit: {
      remove: (
        input: Operations['repos.interaction_limit.remove']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['repos.interaction_limit.remove']['output']>
      set: (
        input: Operations['repos.interaction_limit.set']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['repos.interaction_limit.set']['output']>
    }
    provider: {
      adopt: (
        input: Operations['repos.provider.adopt']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['repos.provider.adopt']['output']>
      get: (
        input: Operations['repos.provider.get']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['repos.provider.get']['output']>
      refresh: (
        input: Operations['repos.provider.refresh']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['repos.provider.refresh']['output']>
      issues: {
        comments: (
          input: Operations['repos.provider.issues.comments']['input'],
          options?: RequestOptions,
        ) => Promise<Operations['repos.provider.issues.comments']['output']>
        get: (
          input: Operations['repos.provider.issues.get']['input'],
          options?: RequestOptions,
        ) => Promise<Operations['repos.provider.issues.get']['output']>
        list: (
          input: Operations['repos.provider.issues.list']['input'],
          options?: RequestOptions,
        ) => Promise<Operations['repos.provider.issues.list']['output']>
      }
      pulls: {
        comments: (
          input: Operations['repos.provider.pulls.comments']['input'],
          options?: RequestOptions,
        ) => Promise<Operations['repos.provider.pulls.comments']['output']>
        get: (
          input: Operations['repos.provider.pulls.get']['input'],
          options?: RequestOptions,
        ) => Promise<Operations['repos.provider.pulls.get']['output']>
        list: (
          input: Operations['repos.provider.pulls.list']['input'],
          options?: RequestOptions,
        ) => Promise<Operations['repos.provider.pulls.list']['output']>
        patch: (
          input: Operations['repos.provider.pulls.patch']['input'],
          options?: RequestOptions,
        ) => Promise<Operations['repos.provider.pulls.patch']['output']>
      }
      releases: {
        list: (
          input: Operations['repos.provider.releases.list']['input'],
          options?: RequestOptions,
        ) => Promise<Operations['repos.provider.releases.list']['output']>
      }
    }
  }
  repository_invitations: {
    accept: (
      input: Operations['repository_invitations.accept']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repository_invitations.accept']['output']>
    decline: (
      input: Operations['repository_invitations.decline']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repository_invitations.decline']['output']>
    list: (
      input?: Operations['repository_invitations.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['repository_invitations.list']['output']>
  }
  reviews: {
    create: (
      input: Operations['reviews.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['reviews.create']['output']>
  }
  runners: {
    claim: (
      input?: Operations['runners.claim']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['runners.claim']['output']>
    create: (
      input: Operations['runners.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['runners.create']['output']>
    delete: (
      input: Operations['runners.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['runners.delete']['output']>
    get: (
      input: Operations['runners.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['runners.get']['output']>
    heartbeat: (
      input?: Operations['runners.heartbeat']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['runners.heartbeat']['output']>
    jobs: (
      input: Operations['runners.jobs']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['runners.jobs']['output']>
    list: (
      input?: Operations['runners.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['runners.list']['output']>
    report: (
      input: Operations['runners.report']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['runners.report']['output']>
    update: (
      input: Operations['runners.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['runners.update']['output']>
    wait: (
      input: Operations['runners.wait']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['runners.wait']['output']>
  }
  search: {
    code: (
      input: Operations['search.code']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['search.code']['output']>
    query: (
      input: Operations['search.query']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['search.query']['output']>
  }
  secret_alerts: {
    list: (
      input: Operations['secret_alerts.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['secret_alerts.list']['output']>
    resolve: (
      input: Operations['secret_alerts.resolve']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['secret_alerts.resolve']['output']>
  }
  secret_bypasses: {
    create: (
      input: Operations['secret_bypasses.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['secret_bypasses.create']['output']>
  }
  security_log: {
    list: (
      input?: Operations['security_log.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['security_log.list']['output']>
  }
  ssh_keys: {
    create: (
      input: Operations['ssh_keys.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['ssh_keys.create']['output']>
    delete: (
      input: Operations['ssh_keys.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['ssh_keys.delete']['output']>
    list: (
      input?: Operations['ssh_keys.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['ssh_keys.list']['output']>
    public: (
      input: Operations['ssh_keys.public']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['ssh_keys.public']['output']>
  }
  stacks: {
    land: (
      input: Operations['stacks.land']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['stacks.land']['output']>
  }
  stars: {
    add: (
      input: Operations['stars.add']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['stars.add']['output']>
    get: (
      input: Operations['stars.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['stars.get']['output']>
    remove: (
      input: Operations['stars.remove']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['stars.remove']['output']>
  }
  status: {
    get: (
      input?: Operations['status.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['status.get']['output']>
  }
  sync: {
    get: (
      input: Operations['sync.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['sync.get']['output']>
  }
  teams: {
    create: (
      input: Operations['teams.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['teams.create']['output']>
    delete: (
      input: Operations['teams.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['teams.delete']['output']>
    get: (
      input: Operations['teams.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['teams.get']['output']>
    list: (
      input: Operations['teams.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['teams.list']['output']>
    update: (
      input: Operations['teams.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['teams.update']['output']>
    members: {
      add: (
        input: Operations['teams.members.add']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['teams.members.add']['output']>
      remove: (
        input: Operations['teams.members.remove']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['teams.members.remove']['output']>
    }
    repos: {
      remove: (
        input: Operations['teams.repos.remove']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['teams.repos.remove']['output']>
      set: (
        input: Operations['teams.repos.set']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['teams.repos.set']['output']>
    }
  }
  tokens: {
    create: (
      input: Operations['tokens.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['tokens.create']['output']>
    get: (
      input: Operations['tokens.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['tokens.get']['output']>
    list: (
      input?: Operations['tokens.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['tokens.list']['output']>
    revoke: (
      input: Operations['tokens.revoke']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['tokens.revoke']['output']>
  }
  triggers: {
    list: (
      input: Operations['triggers.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['triggers.list']['output']>
  }
  uploads: {
    content: (
      input: Operations['uploads.content']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['uploads.content']['output']>
    create: (
      input: Operations['uploads.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['uploads.create']['output']>
    get: (
      input: Operations['uploads.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['uploads.get']['output']>
    put: (
      input: Operations['uploads.put']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['uploads.put']['output']>
  }
  views: {
    create: (
      input: Operations['views.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['views.create']['output']>
    delete: (
      input: Operations['views.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['views.delete']['output']>
    list: (
      input?: Operations['views.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['views.list']['output']>
    update: (
      input: Operations['views.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['views.update']['output']>
  }
  watches: {
    get: (
      input: Operations['watches.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['watches.get']['output']>
    set: (
      input: Operations['watches.set']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['watches.set']['output']>
  }
  webhooks: {
    create: (
      input: Operations['webhooks.create']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['webhooks.create']['output']>
    delete: (
      input: Operations['webhooks.delete']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['webhooks.delete']['output']>
    get: (
      input: Operations['webhooks.get']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['webhooks.get']['output']>
    list: (
      input: Operations['webhooks.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['webhooks.list']['output']>
    ping: (
      input: Operations['webhooks.ping']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['webhooks.ping']['output']>
    replay: (
      input: Operations['webhooks.replay']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['webhooks.replay']['output']>
    rotate_secret: (
      input: Operations['webhooks.rotate_secret']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['webhooks.rotate_secret']['output']>
    update: (
      input: Operations['webhooks.update']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['webhooks.update']['output']>
    deliveries: {
      get: (
        input: Operations['webhooks.deliveries.get']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['webhooks.deliveries.get']['output']>
      list: (
        input: Operations['webhooks.deliveries.list']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['webhooks.deliveries.list']['output']>
      redeliver: (
        input: Operations['webhooks.deliveries.redeliver']['input'],
        options?: RequestOptions,
      ) => Promise<Operations['webhooks.deliveries.redeliver']['output']>
    }
  }
  work: {
    counts: (
      input?: Operations['work.counts']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['work.counts']['output']>
    list: (
      input?: Operations['work.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['work.list']['output']>
  }
  workflows: {
    list: (
      input: Operations['workflows.list']['input'],
      options?: RequestOptions,
    ) => Promise<Operations['workflows.list']['output']>
  }
}

export type OperationId = keyof Operations

export type RequestOptions = {
  signal?: AbortSignal
  ifMatch?: string
  idempotencyKey?: string
  dryRun?: boolean
  wait?: number
  headers?: Record<string, string>
}

export type ClientOptions = {
  baseUrl?: string
  token?: string
  account?: string
  fetch?: typeof fetch
  retries?: number
  cacheSize?: number
}

export class CbError extends Error {
  readonly status: number
  readonly code: string
  readonly hint: string | null
  readonly retryable: boolean
  readonly exitCode: number
  readonly requestId: string | null
  readonly problem: Record<string, unknown>
  constructor(
    problem: Record<string, any>,
    status: number,
    requestId: string | null,
  ) {
    super(String(problem.detail ?? problem.title ?? `HTTP ${status}`))
    this.name = 'CbError'
    this.status = status
    this.code = String(problem.code ?? 'internal')
    this.hint = typeof problem.hint === 'string' ? problem.hint : null
    this.retryable = problem.retryable === true
    this.exitCode =
      typeof problem.exit_code === 'number' ? problem.exit_code : 1
    this.requestId = requestId
    this.problem = problem
  }
}

interface Core {
  call: <K extends OperationId>(
    id: K,
    input: Operations[K]['input'],
    options?: RequestOptions,
  ) => Promise<Operations[K]['output']>
  paginate: <K extends OperationId>(
    id: K,
    input: Operations[K]['input'],
    options?: RequestOptions,
  ) => AsyncGenerator<Item<Operations[K]['output']>, void, undefined>
  readonly last: Headers | null
}

type Item<T> = T extends { data: Array<infer U> } ? U : never

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t)
        reject(signal.reason)
      },
      { once: true },
    )
  })

const uuid = () =>
  globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

export function createClient(options: ClientOptions = {}): Client {
  const base = (options.baseUrl ?? 'https://api.cobaltforge.dev/v1').replace(
    /\/$/,
    '',
  )
  const doFetch = options.fetch ?? fetch
  const maxRetries = options.retries ?? 3
  const cacheSize = options.cacheSize ?? 500
  const cache = new Map<string, { etag: string; body: unknown }>()
  let last: Headers | null = null

  async function call(
    id: OperationId,
    input: Record<string, any> = {},
    o: RequestOptions = {},
  ): Promise<any> {
    const op = OPERATIONS[id]
    let path = op.path.replace(/\{(\w+)\}/g, (_, k: string) => {
      const v = input[k]
      if (v === undefined || v === null) throw new TypeError(`${id} needs ${k}`)
      return encodeURIComponent(String(v))
    })
    const query = new URLSearchParams()
    for (const k of op.query)
      if (input[k] !== undefined && input[k] !== null)
        query.set(k, String(input[k]))
    if (o.dryRun) query.set('dry_run', 'true')
    if (o.wait) query.set('wait', String(o.wait))
    const qs = query.toString()
    if (qs) path += `?${qs}`
    const url = base + path

    const headers: Record<string, string> = {
      accept: 'application/json',
      ...o.headers,
    }
    if (options.token) headers.authorization = `Bearer ${options.token}`
    if (options.account) headers['cb-account'] = options.account
    if (o.ifMatch) headers['if-match'] = o.ifMatch
    let body: BodyInit | undefined
    if (op.body && input.body !== undefined) {
      body = JSON.stringify(input.body)
      headers['content-type'] = 'application/json'
    } else if (op.rawBody) {
      body = input.body
      if (input.contentType) headers['content-type'] = input.contentType
    }
    const read = op.method === 'GET'
    if (!read && !op.idempotent && !o.dryRun && !op.secretResponse)
      headers['idempotency-key'] = o.idempotencyKey ?? uuid()
    else if (o.idempotencyKey) headers['idempotency-key'] = o.idempotencyKey
    const cached = read ? cache.get(url) : undefined
    if (cached) headers['if-none-match'] = cached.etag
    const canRetry =
      read || (op.idempotent && !o.ifMatch) || !!headers['idempotency-key']

    for (let attempt = 0; ; attempt++) {
      let res: Response
      try {
        res = await doFetch(url, {
          method: op.method,
          headers,
          body,
          signal: o.signal,
        })
      } catch (e) {
        if (o.signal?.aborted || !canRetry || attempt >= maxRetries) throw e
        await sleep(Math.min(250 * 2 ** attempt, 4000), o.signal)
        continue
      }
      last = res.headers
      if (res.status === 304 && cached) return cached.body
      if (res.ok) {
        if (!op.json) return res
        if (res.status === 204) return undefined
        const text = await res.text()
        const data = text ? JSON.parse(text) : undefined
        const etag = res.headers.get('etag')
        const noStore = (res.headers.get('cache-control') ?? '').includes(
          'no-store',
        )
        if (read && etag && cacheSize > 0 && !noStore) {
          cache.delete(url)
          cache.set(url, { etag, body: data })
          if (cache.size > cacheSize)
            cache.delete(cache.keys().next().value as string)
        }
        return data
      }
      const text = await res.text()
      let problem: Record<string, any> = {}
      try {
        problem = JSON.parse(text)
      } catch {
        problem = { detail: text.slice(0, 200) }
      }
      const again =
        canRetry &&
        attempt < maxRetries &&
        (problem.retryable === true || [502, 503, 504].includes(res.status))
      if (!again)
        throw new CbError(problem, res.status, res.headers.get('cb-request-id'))
      const after = Number(res.headers.get('retry-after'))
      await sleep(
        Number.isFinite(after) && after > 0
          ? Math.min(after * 1000, 30_000)
          : Math.min(250 * 2 ** attempt, 4000),
        o.signal,
      )
    }
  }

  async function* paginate(
    id: OperationId,
    input: Record<string, any>,
    o?: RequestOptions,
  ) {
    let cursor: string | undefined
    do {
      const page = (await call(id, { ...input, cursor }, o)) as {
        data: Array<unknown>
        has_more: boolean
        next_cursor: string | null
      }
      yield* page.data
      cursor = page.has_more ? (page.next_cursor ?? undefined) : undefined
    } while (cursor)
  }

  const client: Record<string, any> = {
    call,
    paginate,
    get last() {
      return last
    },
  }
  for (const id of Object.keys(OPERATIONS)) {
    const parts = id.split('.')
    let node = client
    for (const part of parts.slice(0, -1)) node = node[part] ??= {}
    node[parts.at(-1)!] = (input?: Record<string, any>, o?: RequestOptions) =>
      call(id as OperationId, input, o)
  }
  return client as Client
}

export async function signInWithGitHub(
  cb: Client,
  options: {
    onCode: (code: {
      user_code: string
      verification_uri: string
      expires_in: number
    }) => void | Promise<void>
    signal?: AbortSignal
    sleep?: (ms: number) => Promise<void>
  },
): Promise<{ access: string; login: string; expires_in: number }> {
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const start = await cb.github.device.start()
  await options.onCode(start)
  let interval = start.interval * 1000
  const deadline = Date.now() + start.expires_in * 1000
  for (;;) {
    if (options.signal?.aborted)
      throw new Error('The GitHub sign-in was cancelled.')
    const r = await cb.github.device.poll({
      body: { device_code: start.device_code },
    })
    if (r.status === 'authorized' && r.access && r.login)
      return {
        access: r.access,
        login: r.login,
        expires_in: r.expires_in ?? 600,
      }
    if (r.status === 'denied') throw new Error('The GitHub sign-in was denied.')
    if (r.status === 'expired' || Date.now() + interval > deadline)
      throw new Error('The GitHub code expired before it was approved.')
    if (r.status === 'slow_down') interval += 5000
    await sleep(interval)
  }
}
