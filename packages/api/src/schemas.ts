import { AREAS } from './impact'
import { CHECK_KINDS, PROOF_TOOLS } from './quality'
import { CATEGORIES } from './sarif'
import { z } from 'zod'
import { keyTypes, securityActions } from './ssh-keys'
import { LOCK_REASONS, REACTIONS } from './reactions'
import { LIMIT_LEVELS, REPORT_REASONS } from './moderation'
import { BADGE_IDS } from './achievements'
import { ENVIRONMENTS } from './extras'
import { RESOLUTIONS } from './secret-alerts'
import { inboxActions, inboxKinds, inboxSeverities } from './inbox'

const obj = <T extends z.ZodRawShape>(shape: T) => z.strictObject(shape)
const named = <T extends z.ZodType>(id: string, schema: T): T =>
  schema.meta({ id })
const ts = z.string().describe('RFC 3339 time, UTC')
const id = (prefix: string) => z.string().describe(`Starts with ${prefix}_`)
const roleEnum = z.enum(['owner', 'admin', 'member'])
const changeStateEnum = z.enum(['draft', 'open', 'landed', 'abandoned'])
export const repoName = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/,
    'Letters, digits, dot, dash and underscore; up to 100',
  )

export const Actor = named(
  'Actor',
  obj({
    object: z.literal('actor'),
    id: id('acc'),
    handle: z.string(),
  }),
)

export const Via = named(
  'Via',
  obj({
    machine: z
      .string()
      .nullable()
      .describe('The machine the login was made on, as its owner named it'),
    tool: z
      .string()
      .nullable()
      .describe('The tool that sent it, as the tool declared (`Cb-Tool`)'),
    model: z
      .string()
      .nullable()
      .describe(
        'The model the tool said it used (`Cb-Model`). Declared, not verified',
      ),
  }),
)

export const RepoRef = named(
  'RepoRef',
  obj({
    object: z.literal('repo'),
    id: id('rep'),
    full_name: z.string(),
    url: z.string(),
  }),
)

export const Account = named(
  'Account',
  obj({
    object: z.literal('account'),
    id: id('acc'),
    handle: z.string(),
    name: z.string(),
    kind: z.enum(['person', 'organization']),
    bio: z.string().describe('A short description, shown on the profile'),
    role: roleEnum
      .nullable()
      .describe('What you are in this account. `owner` on your own.'),
    url: z.string(),
    html_url: z.string(),
    created_at: ts,
    updated_at: ts,
    version: z.number().int(),
  }),
)

export const Member = named(
  'Member',
  obj({
    object: z.literal('member'),
    account: z.string().describe('Handle of the organization'),
    handle: z.string().describe('Handle of the person'),
    name: z.string(),
    role: roleEnum,
    url: z.string(),
  }),
)

export const repoCategories = [
  'Developer tools',
  'Apps',
  'Infrastructure',
  'Databases',
] as const

const Lock = obj({
  reason: z.enum(LOCK_REASONS),
  by: z.string().describe('Who locked it'),
  at: ts,
})
  .nullable()
  .describe(
    'When locked: only people with write access comment, and why. Null when open to everyone who can read',
  )

export const Repo = named(
  'Repo',
  obj({
    object: z.literal('repo'),
    id: id('rep'),
    owner: z.string(),
    name: z.string(),
    full_name: z.string(),
    description: z.string(),
    visibility: z.enum(['public', 'private']),
    default_branch: z.string(),
    stars: z.number().int(),
    stars_today: z.number().int().describe('Stars in the last 24 hours'),
    forks: z.number().int(),
    fork: z.boolean().describe('Whether it was forked from another repository'),
    parent: z
      .string()
      .nullable()
      .describe(
        'The `owner/name` it was forked from. Null when it is not a fork or the parent is private. A fork whose parent is deleted, or that is detached, stands alone',
      ),
    upstream: obj({
      host: z.enum(['github', 'gitlab', 'codeberg', 'gitea']),
      slug: z.string().describe('`owner/name` there'),
    })
      .nullable()
      .describe(
        'Where the code is developed when this repository mirrors it. Null when it lives here',
      ),
    install: z
      .string()
      .nullable()
      .describe(
        'Commands that install the project, one per line, set by its owners',
      ),
    category: z
      .enum(repoCategories)
      .nullable()
      .describe('Where Discover lists it. Set by its owners'),
    topics: z
      .array(z.string())
      .describe(
        'What the project is about, set by its owners. Discover filters by them',
      ),
    interaction_limit: obj({
      level: z.enum(LIMIT_LEVELS),
      expires_at: ts,
      by: z.string(),
    })
      .nullable()
      .describe(
        'A temporary limit on who may open, comment or react: accounts older than a day, people who contributed, or collaborators. Null when there is none',
      ),
    language: z
      .string()
      .nullable()
      .describe('The language most of the code is in'),
    languages: z
      .array(obj({ name: z.string(), percent: z.number() }))
      .describe(
        'Share of the code by language, largest first. Read from the default branch',
      ),
    license: z
      .string()
      .nullable()
      .describe('SPDX id of the licence file, when it is a known licence'),
    website: z.string().nullable().describe("The project's own site"),
    docs_url: z.string().nullable().describe("The project's documentation"),
    maintainers: z
      .array(z.string())
      .describe(
        'People who can approve changes to the policy file. A maintainer also has repository write access: adding one grants it, and removing one revokes the write access that maintainer list granted unless the person has another grant.',
      ),
    declined_models: z
      .array(z.string())
      .describe(
        'Declared models this repository takes no changes from. A change or patch set declared with one is refused with `model_declined`',
      ),
    auto_land: z
      .boolean()
      .describe(
        'Whether a change lands by itself once it can, under the account that turned this on',
      ),
    dependency_lookups: z
      .boolean()
      .describe(
        'Whether the names and versions of public packages in its lockfiles are looked up on osv.dev for advisories (the default). Packages from another registry are never sent',
      ),
    queue_speculation: z
      .boolean()
      .describe(
        'Whether the merge queue tests each change merged with base and every change ahead of it, on a branch cobalt/queue/<number>, before landing it',
      ),
    immutable_releases: z
      .boolean()
      .describe(
        'Whether releases published from now on are immutable: their notes, files and tag never change, and they can only be withdrawn',
      ),
    delete_branch_on_land: z
      .boolean()
      .describe(
        "Whether a change's branch is deleted once it lands. Never a fork's branch, and never one another open change still builds on",
      ),
    github_bot_writes: z
      .boolean()
      .describe(
        'On a repository mirrored to GitHub: whether people without a linked GitHub account may write here, their issues, comments and changes posted on GitHub by the cobalt app with their name in the text (the default). Off, they need a linked account (`link_required`)',
      ),
    vouched: z
      .array(z.string())
      .describe('Accounts the owners trust. Their changes come first'),
    denounced: z
      .array(obj({ handle: z.string(), reason: z.string() }))
      .describe('Accounts that may not open changes or issues here'),
    open_changes: z.number().int(),
    open_issues: z.number().int(),
    url: z.string(),
    html_url: z.string(),
    created_at: ts,
    updated_at: ts,
    version: z.number().int(),
  }),
)

export const Invitation = named(
  'Invitation',
  obj({
    object: z.literal('invitation'),
    id: id('inv'),
    account: z.string().describe('Handle of the organization'),
    email: z.string(),
    role: roleEnum,
    invited_by: z.string().describe('Handle of who sent it'),
    created_at: ts,
    expires_at: ts,
    url: z.string(),
  }),
)

export const Star = named(
  'Star',
  obj({
    object: z.literal('star'),
    repo: z.string().describe('`owner/name`'),
    starred: z.boolean().describe('Whether you starred it'),
    stars: z.number().int().describe('How many people did'),
  }),
)

export const Contributor = named(
  'Contributor',
  obj({
    object: z.literal('contributor'),
    name: z.string(),
    email: z.string(),
    handle: z
      .string()
      .nullable()
      .describe(
        'The cobalt account that proved one of these commit identities its own, or null',
      ),
    commits: z.number().int(),
    last_commit_at: ts,
  }),
)

const Action = obj({ allowed: z.boolean(), reasons: z.array(z.string()) })

export const Requirement = named(
  'Requirement',
  obj({
    id: z.string(),
    rule: z.string(),
    state: z.enum(['pass', 'fail', 'pending', 'na']),
    detail: z.string(),
    needs: z.record(z.string(), z.unknown()).nullable(),
    blocking: z.array(z.string()),
  }),
)

export const Suggestion = named(
  'Suggestion',
  obj({
    summary: z.string(),
    file: z.string(),
    replace: z
      .array(z.string())
      .describe(
        'The lines to replace, exactly as they are. Found by their text, not a line number, so a suggestion still applies after the lines above it move. Empty for an insertion',
      ),
    after: z
      .string()
      .nullable()
      .describe('The line an insertion follows, when `replace` is empty'),
    lines: z.array(z.string()).describe('The new lines. Empty to delete'),
  }),
)

const testResult = z.enum(['pass', 'fail', 'skip'])
export const TestCase = named(
  'TestCase',
  obj({
    suite: z.string(),
    name: z.string(),
    ms: z.number().int(),
    base: z
      .union([testResult, z.literal('missing')])
      .describe(
        'The same test on the base. `fail` there and `pass` here is a fix shown working',
      ),
    head: testResult,
  }),
)

export const Finding = named(
  'Finding',
  obj({
    object: z.literal('finding'),
    id: id('fnd'),
    label: z.string().describe('The short name reviewers use, such as F-2'),
    by: z.string(),
    severity: z.enum(['high', 'medium', 'low']),
    state: z.enum(['open', 'resolved', 'dismissed']),
    reason: z.string().nullable(),
    file: z.string(),
    line: z.number().int(),
    title: z.string(),
    body: z.string(),
    patch_set: z.number().int(),
    url: z.string(),
    suggestion: Suggestion.nullable().describe(
      'A change the reviewer proposes, to apply in one step',
    ),
    prompt: z
      .string()
      .nullable()
      .describe('The same fix as instructions for an agent'),
    via: Via.nullable().describe('How it got here; null for old records'),
    category: z
      .enum(CATEGORIES)
      .nullable()
      .describe(
        'What kind of problem; null when whoever raised it did not say',
      ),
    rule: z
      .string()
      .nullable()
      .describe("The scanner's rule, or a CWE such as CWE-89"),
    tool: z
      .string()
      .nullable()
      .describe('The scanner or reviewer that raised it'),
    created_at: ts,
  }),
)

export const SarifImport = named(
  'SarifImport',
  obj({
    object: z.literal('sarif_import'),
    raised: z.array(Finding),
    skipped: z
      .array(
        obj({
          file: z.string().nullable(),
          line: z.number().int().nullable(),
          reason: z.string(),
        }),
      )
      .describe('Results that did not become findings, and why'),
  }),
)

export const CheckRun = named(
  'CheckRun',
  obj({
    object: z.literal('check_run'),
    id: id('chk'),
    key: z.string(),
    name: z.string(),
    state: z.enum(['pending', 'pass', 'fail']),
    tree: z.string(),
    details_url: z.string().nullable(),
    cases: z
      .array(TestCase)
      .nullable()
      .describe('Test results case by case, when the check sent them'),
    kind: z
      .enum(CHECK_KINDS)
      .nullable()
      .describe(
        'What it checks: as reported, or read from its key and name (eslint is lint, tsc is typecheck); null when neither says',
      ),
    coverage: z
      .number()
      .nullable()
      .describe('Percent of lines covered, for a coverage check'),
    proof: obj({
      tool: z.enum(PROOF_TOOLS),
      properties: z.number().int().nullable(),
      proved: z.number().int().nullable(),
      evidence: z
        .string()
        .nullable()
        .describe(
          'The `upl_` evidence upload with the proof log or certificate',
        ),
    })
      .nullable()
      .describe('For a proof: the prover and what it proved'),
    created_at: ts,
    updated_at: ts,
  }),
)

export const Review = named(
  'Review',
  obj({
    object: z.literal('review'),
    id: id('rev'),
    actor: Actor,
    state: z.enum(['approved', 'commented', 'changes']),
    patch_set: z.number().int(),
    carries_to_head: z.boolean(),
    body: z.string(),
    via: Via.nullable().describe('How it got here; null for old records'),
    created_at: ts,
  }),
)

export const ChangeImpact = named(
  'ChangeImpact',
  obj({
    state: z
      .enum(['none', 'expected', 'unconfirmed', 'unexpected'])
      .describe(
        '`none`: touches no sensitive area. `expected`: every area was expected. `unconfirmed`: nobody said what to expect. `unexpected`: it touches more than was said',
      ),
    summary: z
      .string()
      .describe('In words, like `Changes dependencies and database`'),
    areas: z.array(
      obj({
        area: z.enum(AREAS),
        expected: z
          .boolean()
          .nullable()
          .describe('null when nobody said what to expect'),
        files: z.number().int(),
        paths: z.array(z.string()).describe('The first five'),
      }),
    ),
    unexpected: z.array(z.enum(AREAS)),
    checks: z
      .array(
        obj({
          kind: z.enum(CHECK_KINDS),
          state: z.enum(['pass', 'fail', 'pending']),
        }),
      )
      .describe('Checks it waits for, on the head tree'),
  }),
)

export const Change = named(
  'Change',
  obj({
    object: z.literal('change'),
    id: id('chg'),
    number: z.number().int(),
    url: z.string(),
    html_url: z.string(),
    repo: z.union([RepoRef, Repo]),
    title: z.string(),
    description: z.string(),
    state: changeStateEnum,
    author: Actor,
    base: z.string(),
    branch: z
      .string()
      .describe('Where its commits are: in `head_repo` when set'),
    head_repo: z
      .string()
      .nullable()
      .describe(
        'The fork `owner/name` the change comes from; null when it comes from a branch of this repository',
      ),
    locked: Lock,
    patch_set_count: z.number().int(),
    head: obj({
      patch_set: z.number().int(),
      sha: z.string(),
      tree: z.string(),
      via: Via.nullable().describe(
        'How the newest patch set got here: machine, tool and declared model',
      ),
    }),
    stack: obj({
      id: id('stk'),
      position: z.number().int(),
      size: z.number().int(),
      parent: z.number().int().nullable(),
    }).nullable(),
    stats: obj({
      files: z.number().int(),
      additions: z.number().int(),
      deletions: z.number().int(),
    }),
    impact: ChangeImpact,
    checks: obj({
      state: z.enum(['none', 'pending', 'pass', 'fail']),
      passed: z.number().int(),
      failed: z.number().int(),
      pending: z.number().int(),
    }),
    policy: obj({
      state: z.enum(['met', 'blocked', 'pending', 'computing']),
      blocking: z.number().int(),
    }),
    reviewers: z.array(
      obj({
        actor: Actor,
        state: z.enum(['approved', 'commented', 'changes', 'pending']),
        patch_set: z.number().int().nullable(),
        carries_to_head: z.boolean(),
      }),
    ),
    mirrors: z.array(
      obj({
        host: z.string(),
        number: z.number().int(),
        origin: z.enum(['here', 'there']),
      }),
    ),
    labels: z.array(z.string()),
    evidence_count: z.number().int(),
    findings: z.array(Finding).nullable().describe('Only with expand=findings'),
    check_runs: z
      .array(CheckRun)
      .nullable()
      .describe('Only with expand=check_runs'),
    actions: obj({
      land: Action,
      abandon: Action,
      restore: Action,
      mark_ready: Action,
    })
      .nullable()
      .describe(
        'What the caller may do now. Null in events and sync, which are not tied to a viewer.',
      ),
    auto_merge: obj({
      mode: z
        .enum(['auto', 'queue'])
        .describe(
          '`auto`: lands by itself once it can. `queue`: lands in turn, after the changes queued before it on the same base',
        ),
      by: z.string().describe('Who asked; it lands under their account'),
      since: ts,
    })
      .nullable()
      .describe('Set to land by itself; null otherwise'),
    left_queue: obj({ reason: z.string(), at: ts })
      .nullable()
      .describe(
        'Why it was last taken out of the queue: a rule failed, or it went back to draft. Null once queued again',
      ),
    land_failed: obj({ reason: z.string(), at: ts })
      .nullable()
      .describe(
        'It was marked landed but could not be merged into its base, and is open again: why',
      ),
    landed_at: ts.nullable(),
    created_at: ts,
    updated_at: ts,
    version: z.number().int(),
  }),
)

export const PatchSet = named(
  'PatchSet',
  obj({
    object: z.literal('patch_set'),
    number: z.number().int(),
    change: z.number().int(),
    sha: z.string(),
    tree: z.string(),
    note: z.string(),
    author: Actor,
    files: z.number().int(),
    url: z.string(),
    via: Via.nullable().describe('How it got here; null for old records'),
    created_at: ts,
  }),
)

export const PatchSetFiles = named(
  'PatchSetFiles',
  obj({
    object: z.literal('patch_set_files'),
    change: z.number().int(),
    patch_set: z.number().int(),
    available: z
      .boolean()
      .describe(
        'False when the change came without its files; `files` is then empty',
      ),
    files: z.array(
      obj({
        path: z.string(),
        base: z
          .string()
          .nullable()
          .describe('On the base. Null when the file is new'),
        content: z
          .string()
          .nullable()
          .describe('At this patch set. Null when it is deleted'),
      }),
    ),
  }),
)

export const SavedView = named(
  'SavedView',
  obj({
    object: z.literal('saved_view'),
    id: id('svw'),
    scope: z
      .enum(['issues', 'work'])
      .describe("`issues`: one repository's issues. `work`: the Work queue"),
    repo: z.string().nullable().describe('The repository of an issues view'),
    name: z.string(),
    query: z
      .record(z.string(), z.string())
      .describe('The filters, as the list it opens takes them'),
    created_at: ts,
    updated_at: ts,
  }),
)

export const MergeQueue = named(
  'MergeQueue',
  obj({
    object: z.literal('merge_queue'),
    repo: z.string(),
    base: z.string(),
    data: z.array(
      obj({
        position: z.number().int().describe('1 lands next'),
        change: z.number().int(),
        title: z.string(),
        branch: z.string(),
        author: z.string(),
        queued_by: z.string().describe('It lands under their account'),
        queued_at: ts,
        policy: z
          .enum(['met', 'pending', 'blocked'])
          .describe('Where its policy stands now'),
        together: obj({
          state: z
            .enum(['pass', 'fail', 'pending', 'conflict', 'untestable'])
            .describe(
              'How it does merged with the base and every change ahead of it: its checks passed, failed or are still running there; it conflicts with them; or it holds a binary file and is tested on its own',
            ),
          sha: z
            .string()
            .nullable()
            .describe(
              'The commit tested, on the branch below; report checks with it as `tree`',
            ),
          branch: z.string(),
          ahead: z
            .array(z.number().int())
            .describe('The changes it was merged after'),
          failed: z.array(z.string()),
          waiting: z.array(z.string()),
          reason: z.string().nullable(),
        })
          .nullable()
          .describe(
            'With queue_speculation on: what it was tested together with. Null when it is not tested yet, or the setting is off',
          ),
        url: z.string(),
      }),
    ),
    speculation: z
      .boolean()
      .describe(
        'Whether this repository tests queued changes together before landing them',
      ),
  }),
)

export const ChangeConflicts = named(
  'ChangeConflicts',
  obj({
    object: z.literal('change_conflicts'),
    change: z.number().int(),
    base: z.string().describe('The base branch'),
    base_sha: z.string().describe('Its commit, compared with'),
    head_sha: z.string().describe("The change's head; send it to resolve"),
    merge_base: z.string().nullable().describe('Where the two histories split'),
    mergeable: z.boolean().describe('Nothing conflicts'),
    merged_cleanly: z
      .number()
      .int()
      .describe('Files changed on both sides that merge by themselves'),
    resolvable: z
      .boolean()
      .describe('False for a change from a fork: its branch is in the fork'),
    files: z.array(
      obj({
        path: z.string(),
        kind: z.enum(['content', 'delete', 'binary']),
        ancestor: z
          .string()
          .nullable()
          .describe('Where they split; null when the file was not there'),
        base: z
          .string()
          .nullable()
          .describe('On the base now; null when deleted'),
        change: z
          .string()
          .nullable()
          .describe('In the change; null when it deletes the file'),
        merged: z
          .string()
          .nullable()
          .describe("A text conflict merged with git's conflict markers"),
      }),
    ),
  }),
)

export const PatchSetComparison = named(
  'PatchSetComparison',
  obj({
    object: z.literal('patch_set_comparison'),
    change: z.number().int(),
    from: z.number().int(),
    to: z.number().int(),
    files: z.array(
      obj({
        path: z.string(),
        status: z.enum(['added', 'modified', 'removed']),
        additions: z.number().int(),
        deletions: z.number().int(),
      }),
    ),
    unchanged_files: z.number().int(),
  }),
)

export const PolicyEvaluation = named(
  'PolicyEvaluation',
  obj({
    object: z.literal('policy_evaluation'),
    change: z.number().int(),
    tree: z.string(),
    state: z.enum(['met', 'blocked', 'pending']),
    requirements: z.array(Requirement),
    assumed: z.array(z.string()),
  }),
)

export const Issue = named(
  'Issue',
  obj({
    object: z.literal('issue'),
    id: id('iss'),
    number: z.number().int(),
    url: z.string(),
    html_url: z.string(),
    repo: RepoRef,
    title: z.string(),
    body: z.string(),
    state: z.enum(['open', 'closed']),
    author: Actor,
    labels: z.array(z.string()),
    assignees: z
      .array(Actor)
      .describe('Who is working on it. Set with `assignees` on update'),
    comments: z.number().int().describe('How many comments it has'),
    closed_at: ts.nullable(),
    closed_as: z
      .enum(['completed', 'not_planned', 'duplicate'])
      .nullable()
      .describe(
        'Why it was closed, when that was said: done, not going to be done, or the same as another',
      ),
    milestone: z
      .number()
      .int()
      .nullable()
      .describe('The number of its milestone, or null'),
    parent: z
      .number()
      .int()
      .nullable()
      .describe('The issue it is a sub-issue of, or null'),
    sub_issues: obj({
      total: z.number().int(),
      closed: z.number().int(),
    })
      .nullable()
      .describe('Progress of its sub-issues; null when it has none'),
    locked: Lock,
    created_at: ts,
    updated_at: ts,
    version: z.number().int(),
  }),
)

export const Milestone = named(
  'Milestone',
  obj({
    object: z.literal('milestone'),
    id: id('mst'),
    number: z.number().int(),
    title: z.string(),
    description: z.string(),
    state: z.enum(['open', 'closed']),
    due_on: z
      .string()
      .nullable()
      .describe('The day it is due, `YYYY-MM-DD`, or null'),
    open_issues: z.number().int(),
    closed_issues: z.number().int(),
    created_at: ts,
    updated_at: ts,
    closed_at: ts.nullable(),
    version: z.number().int(),
  }),
)

export const IssueTemplate = named(
  'IssueTemplate',
  obj({
    object: z.literal('issue_template'),
    path: z.string().describe('Where it is in the repository'),
    name: z.string(),
    about: z.string(),
    title: z.string().describe('What the title starts as'),
    labels: z.array(z.string()),
    assignees: z.array(z.string()),
    body: z.string().describe('Markdown the description starts as'),
  }),
)

export const labelColors = [
  'gray',
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'purple',
] as const

export const Label = named(
  'Label',
  obj({
    object: z.literal('label'),
    id: id('lbl'),
    name: z.string(),
    color: z.enum(labelColors),
    description: z.string(),
    issues: z.number().int().describe('Open issues that carry it'),
    created_at: ts,
  }),
)

export const IssueComment = named(
  'IssueComment',
  obj({
    object: z.literal('issue_comment'),
    id: id('cmt'),
    issue: z.number().int(),
    author: Actor,
    body: z.string(),
    created_at: ts,
    updated_at: ts,
    version: z.number().int(),
  }),
)

export const ChangeComment = named(
  'ChangeComment',
  obj({
    object: z.literal('change_comment'),
    id: id('cmt'),
    change: z.number().int(),
    author: Actor,
    body: z.string(),
    file: z
      .string()
      .nullable()
      .describe('The file it is on; null for the whole change'),
    line: z
      .number()
      .int()
      .nullable()
      .describe(
        'The line in that file at `patch_set`; null for the whole file',
      ),
    patch_set: z.number().int().describe('The patch set it was written on'),
    reply_to: z
      .string()
      .nullable()
      .describe('The comment that starts its thread; null when it starts one'),
    resolved: z
      .boolean()
      .describe('For the comment that starts a thread: whether it is settled'),
    anchor: obj({
      quote: z.string().describe('The text the comment is about'),
      before: z.array(z.string()).describe('Up to three lines above it'),
      after: z.array(z.string()).describe('Up to three lines below it'),
      side: z.enum(['head', 'base']),
    })
      .nullable()
      .describe(
        "What a comment on a line is about, so it follows the code into newer patch sets. A reply has its thread's",
      ),
    current_line: z
      .number()
      .int()
      .nullable()
      .describe(
        'Where its thread is in the newest patch set; null when it is not on a line or its code is gone',
      ),
    outdated: z
      .boolean()
      .describe(
        'Its code is gone from the newest patch set. `line` and `patch_set` still say where it was written',
      ),
    addressed: obj({
      patch_set: z.number().int().describe('The patch set that answers it'),
      by: Actor,
      note: z.string(),
      at: ts,
    })
      .nullable()
      .describe(
        'On the comment that starts a thread: the fix that answers it. Addressed is not resolved; someone still settles the thread',
      ),
    via: Via.nullable().describe('How it got here; null for old records'),
    created_at: ts,
    updated_at: ts,
    version: z.number().int(),
  }),
)

export const ReleaseAsset = named(
  'ReleaseAsset',
  obj({
    name: z.string(),
    platform: z.enum(['macos', 'windows', 'linux']),
    arch: z.string().describe('Such as arm64 or x64'),
    size: z.number().int().describe('Bytes'),
    downloads: z.number().int(),
    sha256: z.string(),
    content_url: z
      .string()
      .nullable()
      .describe('Where the file is served, when it was uploaded here'),
    source_url: z
      .string()
      .nullable()
      .describe(
        'Where the file is kept when it is not stored here, such as on the provider the repository was imported from',
      ),
  }),
)

export const Release = named(
  'Release',
  obj({
    object: z.literal('release'),
    id: id('rel'),
    tag: z.string().describe('Its version, such as v2.4.1'),
    url: z.string(),
    html_url: z.string(),
    channel: z
      .enum(['stable', 'beta', 'nightly'])
      .describe('Who it is for. People are offered stable unless they opt in'),
    title: z.string(),
    notes: obj({
      added: z.array(z.string()),
      changed: z.array(z.string()),
      fixed: z.array(z.string()),
    }),
    body: z
      .string()
      .nullable()
      .describe(
        'The notes as written, in Markdown, when they came from elsewhere (an imported release); null when they are only `notes`',
      ),
    signed: z.boolean().describe('Every asset is signed'),
    commit: z
      .string()
      .nullable()
      .describe('The commit a beta or nightly was built from'),
    withdrawn: obj({ reason: z.string(), at: ts })
      .nullable()
      .describe('Pulled, and why. It stays listed so its page can say so'),
    assets: z.array(ReleaseAsset),
    downloads: z.number().int().describe('Every asset, added up'),
    author: Actor,
    published_at: ts,
    draft: z
      .boolean()
      .describe(
        'Not published: only people who can write see it, and nobody was told',
      ),
    prerelease: z
      .boolean()
      .describe('Not for everyone yet; by default, any channel but stable'),
    immutable: z
      .boolean()
      .describe(
        'Published while the repository kept releases immutable: it can only be withdrawn',
      ),
    version: z.number().int(),
  }),
)

export const ReleaseNotesDraft = named(
  'ReleaseNotesDraft',
  obj({
    object: z.literal('release_notes'),
    since: z
      .string()
      .nullable()
      .describe('The release they start after; null when there is none'),
    notes: obj({
      added: z.array(z.string()),
      changed: z.array(z.string()),
      fixed: z.array(z.string()),
    }),
    changes: z
      .array(z.number().int())
      .describe('The landed changes they come from'),
  }),
)

export const PipelineWait = named(
  'PipelineWait',
  obj({
    kind: z
      .enum(['person', 'agent', 'approval'])
      .describe('What the step waits for'),
    reason: z.string(),
    target: z
      .string()
      .nullable()
      .describe(
        'Who it waits on: a handle, or an agent as its caller named it',
      ),
    expires_at: ts.describe('When the step fails if nobody resumed it'),
  }),
)

export const PipelineJob = named(
  'PipelineJob',
  obj({
    object: z.literal('pipeline_job'),
    run: z.number().int().describe('The run number'),
    job: z.number().int().describe('The job, counted from 1'),
    name: z.string(),
    workflow: z.string(),
    file: z.string().describe('The workflow file to read at `sha`'),
    branch: z.string(),
    sha: z.string(),
    steps: z.array(obj({ number: z.number().int(), name: z.string() })),
    url: z.string(),
    runs_on: z
      .array(z.string())
      .describe('The labels the job asked for; empty takes any runner'),
    runner_id: z
      .string()
      .nullable()
      .describe('The registered runner that took it; null for a named one'),
    lease_expires_at: ts
      .nullable()
      .describe(
        'When the job goes back to the queue unless the runner reports or sends a heartbeat',
      ),
    inputs: z
      .record(z.string(), z.string())
      .describe('What the run was started with by hand, as `inputs.<name>`'),
    environment: z
      .enum(ENVIRONMENTS)
      .nullable()
      .describe(
        'Where the job deploys: read its values with GET …/jobs/{job}/env while it runs',
      ),
  }),
)

export const Download = named(
  'Download',
  obj({
    object: z.literal('download'),
    release: z.string(),
    asset: z.string(),
    sha256: z.string().describe('Check the file against this'),
    url: z.string().describe('Where the file is'),
    downloads: z.number().int().describe('This asset, counting this one'),
    content_url: z
      .string()
      .nullable()
      .describe(
        'The file itself, when it was uploaded here; null when it is kept elsewhere',
      ),
    source_url: z
      .string()
      .nullable()
      .describe('Where the file is kept when it is not stored here'),
  }),
)

const pipelineStatus = z.enum([
  'queued',
  'running',
  'waiting',
  'success',
  'failure',
  'canceled',
])
const stepStatus = z.enum([
  'queued',
  'running',
  'waiting',
  'success',
  'failure',
  'canceled',
  'skipped',
])

export const OrgSecurity = named(
  'OrgSecurity',
  obj({
    object: z.literal('organization_security'),
    account: z.string(),
    require_two_factor: z
      .boolean()
      .describe(
        'Admins and members without a second factor are left out of the organization until they turn one on; owners keep access',
      ),
    without_two_factor: z
      .array(obj({ handle: z.string(), role: roleEnum }))
      .nullable()
      .describe(
        'Members who sign in without a second factor; for owners and admins only',
      ),
  }),
)

export const Collaborator = named(
  'Collaborator',
  obj({
    object: z.literal('collaborator'),
    login: z.string(),
    state: z
      .enum(['active', 'invited'])
      .describe('`invited` until they accept'),
    permission: z.literal('write'),
    maintainer: z.boolean().describe('Also a maintainer of the repository'),
    invited_by: z.string().nullable(),
    invited_at: ts.nullable(),
    expires_at: ts.nullable().describe('When an invitation lapses'),
  }),
)

export const RepositoryInvitation = named(
  'RepositoryInvitation',
  obj({
    object: z.literal('repository_invitation'),
    id: z.string(),
    repo: z.string(),
    invited_by: z.string(),
    created_at: ts,
    expires_at: ts,
    html_url: z.string(),
  }),
)

export const OAuthApp = named(
  'OAuthApp',
  obj({
    object: z.literal('oauth_app'),
    id: z.string(),
    client_id: z
      .string()
      .describe('Send it as `client_id`; it is not a secret'),
    owner: z.string(),
    name: z.string(),
    description: z.string(),
    homepage: z.string().nullable(),
    redirect_uris: z.array(z.string()),
    authorize_url: z.string().describe('Where to send people to approve it'),
    created_at: ts,
    updated_at: ts,
  }),
)

export const DispatchInput = named(
  'DispatchInput',
  obj({
    name: z.string(),
    description: z.string(),
    type: z.enum(['string', 'boolean', 'number', 'choice', 'environment']),
    required: z.boolean(),
    default: z.string().nullable(),
    options: z.array(z.string()).describe('For a choice or an environment'),
  }),
)

export const Workflow = named(
  'Workflow',
  obj({
    object: z.literal('workflow'),
    name: z.string(),
    file: z.string(),
    dispatch: obj({ inputs: z.array(DispatchInput) })
      .nullable()
      .describe(
        'Present when it can be started by hand (`on: workflow_dispatch`), with its inputs',
      ),
  }),
)

export const EnvironmentProtection = named(
  'EnvironmentProtection',
  obj({
    object: z.literal('environment'),
    name: z.enum(ENVIRONMENTS),
    reviewers: z
      .array(z.string())
      .describe('Who can approve a job for it; empty lets jobs run at once'),
    branches: z
      .array(z.string())
      .describe('Branch patterns a job may run from; empty allows any'),
    values: z
      .boolean()
      .describe(
        'Whether a job gets its values: production only once it has reviewers',
      ),
  }),
)

export const Artifact = named(
  'Artifact',
  obj({
    object: z.literal('artifact'),
    name: z.string(),
    job: z.number().int().describe('The job that kept it, counted from 1'),
    filename: z.string(),
    content_type: z.string(),
    size: z.number().int(),
    created_at: ts,
    expires_at: ts.describe('When it is deleted'),
    expired: z.boolean(),
    download_url: z.string(),
  }),
)

export const PipelineRun = named(
  'PipelineRun',
  obj({
    object: z.literal('pipeline_run'),
    id: id('pip'),
    number: z.number().int(),
    url: z.string(),
    html_url: z.string(),
    workflow: z.string(),
    file: z.string().describe('The workflow file it ran'),
    title: z.string(),
    branch: z.string(),
    sha: z.string(),
    status: pipelineStatus,
    trigger: z.enum(['push', 'change', 'tag', 'schedule', 'manual', 'event']),
    actor: z.string().describe('Handle of who or what started it'),
    started_at: ts,
    finished_at: ts.nullable(),
    duration_ms: z.number().int().nullable(),
    jobs: z
      .array(
        obj({
          name: z.string(),
          runner: z.string(),
          status: stepStatus,
          duration_ms: z.number().int(),
          runs_on: z
            .array(z.string())
            .describe('The labels it asked for; empty takes any runner'),
          runner_id: z
            .string()
            .nullable()
            .describe('The registered runner that took it'),
          lease_expires_at: ts.nullable(),
          waiting_for_labels: z
            .array(z.string())
            .nullable()
            .describe(
              'While queued: the labels no runner that may serve this repository has. Null when one can take it',
            ),
          wait: PipelineWait.nullable().describe(
            'What its waiting step waits for',
          ),
          environment: obj({
            name: z.enum(ENVIRONMENTS),
            approval: obj({
              state: z.enum(['pending', 'approved', 'rejected']),
              by: z.string().nullable(),
              at: ts.nullable(),
              comment: z.string().nullable(),
            })
              .nullable()
              .describe(
                'Null when the environment has no reviewers; `pending` holds the job until one answers',
              ),
          })
            .nullable()
            .describe("The job's `environment:`, when it has one"),
          steps: z.array(
            obj({
              name: z.string(),
              status: stepStatus,
              duration_ms: z.number().int(),
              lines: z.number().int().describe('Lines in its log'),
              log_url: z.string(),
              wait: PipelineWait.nullable(),
            }),
          ),
        }),
      )
      .nullable()
      .describe('Only on one run, not in a list'),
    runs_on_pending: z
      .boolean()
      .describe(
        "A trigger started it and its jobs' `runs-on` is still being read from the workflow file at `sha`; no runner takes it until then",
      ),
    inputs: z
      .record(z.string(), z.string())
      .nullable()
      .describe('The `workflow_dispatch` inputs it was started with by hand'),
    artifacts: z
      .array(Artifact)
      .describe('Files its jobs kept; each is deleted when it expires'),
    annotations: z
      .array(
        obj({
          level: z.enum(['error', 'warn']),
          text: z.string(),
          job: z.string(),
          step: z.string(),
        }),
      )
      .describe('What to look at first'),
    version: z.number().int(),
  }),
)

export const PipelineLog = named(
  'PipelineLog',
  obj({
    object: z.literal('pipeline_log'),
    run: z.number().int(),
    job: z.string(),
    step: z.string(),
    status: stepStatus,
    lines: z.array(
      obj({
        text: z.string(),
        level: z.enum(['cmd', 'info', 'dim', 'ok', 'warn', 'error']).nullable(),
      }),
    ),
  }),
)

export const Runner = named(
  'Runner',
  obj({
    object: z.literal('runner'),
    id: id('rnr'),
    name: z.string(),
    account: z.string().describe('The account the runner serves'),
    kind: z.enum(['self-hosted', 'hosted']),
    provider: z
      .string()
      .nullable()
      .describe(
        'Null for your own machine; the provider for a hosted one (`blacksmith`, `depot`)',
      ),
    labels: z
      .array(z.string())
      .describe(
        'Lowercase. A job runs here when every label it asks for is in this list. Declared, not verified',
      ),
    repos: z
      .array(z.string())
      .nullable()
      .describe(
        '`owner/name` it may serve; null for every repository of the account',
      ),
    concurrency: z.number().int().describe('Jobs it runs at once'),
    status: z.enum(['online', 'busy', 'offline', 'disabled']),
    current_jobs: z
      .number()
      .int()
      .describe('Jobs it holds, running or waiting'),
    last_seen_at: ts.nullable(),
    created_at: ts,
    created_by: z.string(),
    secret: z
      .string()
      .nullable()
      .describe(
        "The runner's token (`CB_RUNNER_TOKEN`). Only in the response that creates it, never again",
      ),
    url: z.string(),
    html_url: z.string(),
  }),
)

export const RunnerJob = named(
  'RunnerJob',
  obj({
    object: z.literal('runner_job'),
    repo: z.string(),
    run: z.number().int(),
    job: z.number().int(),
    name: z.string(),
    status: stepStatus,
    lease_expires_at: ts.nullable(),
    url: z.string(),
  }),
)

export const TriggerSet = named(
  'TriggerSet',
  obj({
    object: z.literal('trigger_set'),
    repo: z.string(),
    path: z.string().describe('The folder the trigger files are in'),
    sha: z
      .string()
      .nullable()
      .describe(
        'The commit the files were last read at; null when there are none',
      ),
    files: z.array(obj({ path: z.string(), html_url: z.string() })),
    triggers: z
      .array(
        obj({
          id: z.string(),
          on: z
            .array(z.string())
            .describe('Event types; `change.*` matches the family'),
          filter: obj({
            paths: z.array(z.string()).nullable(),
            labels: z.array(z.string()).nullable(),
            actor: z.array(z.string()).nullable(),
            model: z.array(z.string()).nullable(),
          }),
          action: obj({ run: z.string().describe('The workflow it starts') }),
          file: z.string(),
          html_url: z.string(),
        }),
      )
      .describe(
        'The triggers in force: the last set that read. At most 20; at most 3 start for one event',
      ),
    errors: z
      .array(
        obj({
          file: z.string(),
          path: z.string(),
          line: z.number().int().nullable(),
          message: z.string(),
        }),
      )
      .describe(
        'Why the newest files did not read. While there are any, the last valid triggers stay in force',
      ),
    recent: z
      .array(
        obj({
          trigger: z.string(),
          event_sequence: z.number().int(),
          state: z.enum(['started', 'failed', 'capped', 'waiting']),
          run: z.number().int().nullable(),
          error: z.string().nullable(),
          at: ts,
        }),
      )
      .describe('What triggers did lately, newest first'),
  }),
)

export const AccessRule = named(
  'AccessRule',
  obj({
    object: z.literal('access_rule'),
    id: z.string(),
    kind: z
      .enum(['branch', 'path'])
      .describe(
        '`branch`: branches matching `patterns`, and the changes on them. `path`: files matching `patterns`, and every change that touches one',
      ),
    patterns: z.array(z.string()).describe('Globs, as policy writes them'),
    except: z
      .array(z.string())
      .describe('Globs the rule leaves visible, even when `patterns` match'),
    readers: z
      .array(z.string())
      .describe(
        'Handles, `team:<slug>` for a team of the owning organization, and `role:write` for everyone who can push. Administrators always read everything',
      ),
    created_by: z.string(),
    created_at: ts,
    url: z.string(),
  }),
)

export const PolicyException = named(
  'PolicyException',
  obj({
    object: z.literal('policy_exception'),
    id: id('pex'),
    rule: z.string(),
    who: z.string().describe('The person the rule bends for'),
    reason: z.string(),
    created_by: z.string(),
    created_at: ts,
    expires_at: ts,
  }),
)

export const Landing = named(
  'Landing',
  obj({
    strategy: z.enum(['squash', 'rebase', 'merge']),
    fresh_approvals: z
      .boolean()
      .describe(
        'Approvals count only on the newest patch set, not carried over a rebase',
      ),
    resolve: z
      .enum(['author', 'any_reviewer'])
      .describe('Who may settle a review thread'),
    verify: z
      .enum(['before', 'after'])
      .describe(
        '`before`: the `wait_checks` must pass before a change lands. `after`: it lands when its rules are met, and the `wait_checks` are verified on what landed (see `verification` on the landability)',
      ),
    steps: z
      .array(z.record(z.string(), z.unknown()))
      .describe(
        '`{wait_checks: [...]}`, `{run_pipeline: name}` or `{webhook: url}`, in order',
      ),
    trust: obj({
      tests: z.boolean().optional(),
      lint: z.boolean().optional(),
      typecheck: z.boolean().optional(),
      coverage: z.number().optional(),
      proof: z.union([z.boolean(), z.array(z.enum(PROOF_TOOLS))]).optional(),
      vulnerabilities: z.enum(['high', 'any']).optional(),
      signed: z.boolean().optional(),
    })
      .optional()
      .describe(
        '`trust.require` in the policy file: what a change must show on the tree that lands. Absent when it asks for nothing',
      ),
  }),
)

export const PolicySet = named(
  'PolicySet',
  obj({
    object: z.literal('policy_set'),
    repo: z.string(),
    file: z.string(),
    yaml: z.string().describe('The rules as the policy file says them'),
    rules: z.array(
      obj({
        id: z.string(),
        name: z.string(),
        mode: z
          .enum(['enforce', 'dry-run', 'off'])
          .describe('`dry-run` reports what it would block and blocks nothing'),
        when: z.string(),
        requires: z.array(z.string()),
        evaluated: z.number().int().describe('Changes it applied to'),
        blocked: z
          .number()
          .int()
          .describe('Of those, how many it held back, or would have'),
        custom: z
          .boolean()
          .describe(
            'Written by the repository, not built in; it can be deleted',
          ),
        would_block: z
          .array(
            obj({
              change: z.number().int(),
              title: z.string(),
              why: z.string(),
            }),
          )
          .describe('For a rule in dry run: the changes it would block now'),
      }),
    ),
    exceptions: z.array(PolicyException).describe('Live ones only'),
    large_change_lines: z.number().int(),
    version: z.number().int(),
    source: obj({
      state: z
        .enum(['settings', 'file', 'errors'])
        .describe(
          '`settings` until the rules move into the file; `file` once they live there; `errors` when the file that landed last does not read, and the last valid rules stay in force',
        ),
      sha: z
        .string()
        .nullable()
        .describe('The commit the rules were read from'),
      errors: z.array(
        obj({
          path: z.string().describe('Where in the file, like `rules[2].mode`'),
          line: z.number().int().nullable(),
          message: z.string(),
        }),
      ),
      pending: z
        .array(
          obj({
            change: z.number().int(),
            title: z.string(),
            author: z.string(),
            url: z.string(),
          }),
        )
        .describe('Open changes that edit the policy file'),
    }).describe('Where the rules come from'),
    landing: Landing,
  }),
)

export const PolicyProposal = named(
  'PolicyProposal',
  obj({
    object: z.literal('policy_proposal'),
    change: z
      .number()
      .int()
      .nullable()
      .describe('The change that carries the edit; null for a dry run'),
    url: z.string().nullable(),
    patch_set: z.number().int().nullable(),
    created: z
      .boolean()
      .describe(
        'True when a new change was opened; false when the edit went on your open policy change as a patch set',
      ),
    edits: z.array(z.record(z.string(), z.unknown())),
    diff: z
      .string()
      .describe('What this edit does to the file, as a unified diff'),
  }),
)

export const Landability = named(
  'Landability',
  obj({
    object: z.literal('landability'),
    change: z.number().int(),
    patch_set: z.number().int(),
    tree: z.string().describe('Send it as `expected_tree` to land'),
    landable: z.boolean(),
    blockers: z
      .array(Requirement)
      .describe(
        'What stops it now: failed or pending requirements, and landing steps it waits on',
      ),
    requirements: z.array(Requirement),
    landing: Landing,
    verification: z
      .object({
        state: z.enum(['pending', 'passed', 'failed']),
        checks: z.array(
          z.object({
            name: z.string(),
            state: z.enum(['pass', 'fail', 'pending']),
          }),
        ),
      })
      .strict()
      .nullable()
      .describe(
        'With `landing.verify: after`, whether the `wait_checks` hold on this change: `failed` is the signal to fix forward or revert. Null otherwise',
      ),
  }),
)

export const IntegrationConnection = named(
  'IntegrationConnection',
  obj({
    object: z.literal('integration_connection'),
    integration: z.string().describe('Such as coderabbit or t3code'),
    account: z.string(),
    key_hint: z
      .string()
      .nullable()
      .describe('The last four characters of its key, when it uses one'),
    connected_by: z.string(),
    connected_at: ts,
  }),
)

export const RepoIntegration = named(
  'RepoIntegration',
  obj({
    object: z.literal('repo_integration'),
    integration: z.string(),
    enabled: z.boolean(),
  }),
)

const hostEnum = z.enum(['github', 'gitlab', 'codeberg', 'gitea'])

export const LinkedAccount = named(
  'LinkedAccount',
  obj({
    object: z.literal('linked_account'),
    account: z.string(),
    host: hostEnum,
    login: z.string().describe('Who they are on that host'),
    instance: z.string().nullable().describe('For a self-hosted Gitea'),
    verified: z
      .boolean()
      .describe(
        'Whether the host confirmed it. True for GitHub after signing in with it; false for the other hosts',
      ),
    linked_at: ts,
  }),
)

export const GithubDevice = named(
  'GithubDevice',
  obj({
    object: z.literal('github_device'),
    device_code: z
      .string()
      .describe('Keep it: it goes back to `github.device.poll`'),
    user_code: z.string().describe('The code to type at the address'),
    verification_uri: z.string().describe('Where to type it'),
    expires_in: z.number().int().describe('Seconds until the code expires'),
    interval: z
      .number()
      .int()
      .describe('Seconds to wait between polls, at least'),
  }),
)

export const GithubDeviceStatus = named(
  'GithubDeviceStatus',
  obj({
    object: z.literal('github_device_status'),
    status: z.enum(['pending', 'slow_down', 'authorized', 'expired', 'denied']),
    interval: z
      .number()
      .int()
      .nullable()
      .describe('Seconds to wait before the next poll, when pending'),
    access: z
      .string()
      .nullable()
      .describe(
        'Once authorized: proof of who signed in, good for ten minutes, to give to `imports.create` or `github.repos.list`. Not stored here',
      ),
    login: z
      .string()
      .nullable()
      .describe('Their GitHub login, once authorized'),
    expires_in: z
      .number()
      .int()
      .nullable()
      .describe('Seconds `access` stays valid'),
  }),
)

export const GithubRepo = named(
  'GithubRepo',
  obj({
    object: z.literal('github_repo'),
    slug: z.string().describe('`owner/name` on GitHub'),
    private: z.boolean(),
    default_branch: z.string(),
    linked: z
      .string()
      .nullable()
      .describe('The repository here that already holds it, if any'),
    size_bytes: z
      .number()
      .int()
      .describe('Its size as GitHub reports it, which counts against storage'),
  }),
)

export const GithubOauth = named(
  'GithubOauth',
  obj({
    object: z.literal('github_oauth'),
    url: z
      .string()
      .describe(
        'Sign in only, for someone who already installed the app on what they want',
      ),
    install_url: z
      .string()
      .nullable()
      .describe(
        'Install the Cobalt GitHub App, pick its repositories and sign in, in one step. Null when the server does not know the app',
      ),
  }),
)

export const GithubOauthResult = named(
  'GithubOauthResult',
  obj({
    object: z.literal('github_oauth_result'),
    access: z
      .string()
      .describe(
        'Proof of who signed in, good for ten minutes, to give to `imports.create` or `github.repos.list`. Not stored here',
      ),
    login: z.string().describe('The GitHub login, now linked and verified'),
    expires_in: z.number().int().describe('Seconds `access` stays good'),
    return_to: z
      .string()
      .nullable()
      .describe('The page the sign-in started from, if one was given'),
  }),
)

export const Import = named(
  'Import',
  obj({
    object: z.literal('import'),
    repo: z.string().describe('The repository here'),
    host: hostEnum,
    slug: z.string().describe('Where it came from on that host'),
    state: z.enum(['in-sync', 'syncing', 'behind', 'failing']),
    created_at: ts,
    warnings: z
      .array(z.string())
      .describe(
        'What to know about the link: who may push through it, Git LFS, a missing webhook',
      ),
  }),
)

const providerEnum = z
  .enum(['github', 'gitlab', 'codeberg'])
  .describe('A git provider a repository here can be linked to')

export const ProviderConnection = named(
  'ProviderConnection',
  obj({
    object: z.literal('provider_connection'),
    provider: providerEnum,
    instance: z.string().describe('The provider host, `gitlab.com`'),
    login: z.string().describe('Who you are there'),
    state: z
      .enum(['ok', 'needs_reconnect'])
      .describe(
        '`needs_reconnect`: the provider refused the stored token; connect again',
      ),
    problem: z.string().nullable(),
    scopes: z.array(z.string()),
    repos: z.number().int().describe('Repositories here that sync through it'),
    connected_at: ts,
  }),
)

export const ProviderOauth = named(
  'ProviderOauth',
  obj({
    object: z.literal('provider_oauth'),
    provider: providerEnum,
    url: z.string().describe('Send the person here to sign in'),
  }),
)

export const ProviderOauthResult = named(
  'ProviderOauthResult',
  obj({
    object: z.literal('provider_oauth_result'),
    connection: ProviderConnection,
    return_to: z.string().nullable(),
  }),
)

export const ProviderRepo = named(
  'ProviderRepo',
  obj({
    object: z.literal('provider_repo'),
    provider: providerEnum,
    slug: z.string().describe('`owner/name` there'),
    private: z.boolean(),
    archived: z.boolean(),
    fork: z.boolean(),
    default_branch: z.string(),
    description: z.string(),
    size_bytes: z.number().int(),
    can_push: z
      .boolean()
      .nullable()
      .describe('Whether you can push to it there, when the provider says'),
    linked: z
      .string()
      .nullable()
      .describe('The repository here that already holds it, if any'),
  }),
)

export const ProviderRepoPage = named(
  'ProviderRepoPage',
  obj({
    object: z.literal('list'),
    data: z.array(ProviderRepo),
    has_more: z.boolean(),
    next_cursor: z
      .string()
      .nullable()
      .describe('Send it back as `cursor` for the next page'),
  }),
)

export const ImportJob = named(
  'ImportJob',
  obj({
    object: z.literal('import_job'),
    id: id('imj'),
    provider: providerEnum,
    owner: z.string().describe('Where the repositories are made'),
    state: z.enum(['running', 'done', 'cancelled']),
    total: z.number().int(),
    done: z.number().int().describe('Imported or skipped'),
    failed: z.number().int(),
    items: z.array(
      obj({
        slug: z.string(),
        state: z.enum(['queued', 'running', 'done', 'failed', 'skipped']),
        repo: z.string().nullable().describe('The repository here, once made'),
        error: z.string().nullable(),
        attempts: z.number().int(),
      }),
    ),
    created_at: ts,
    updated_at: ts,
  }),
)

export const ProviderLink = named(
  'ProviderLink',
  obj({
    object: z.literal('provider_link'),
    repo: z.string(),
    provider: providerEnum,
    slug: z.string().describe('`owner/name` on the provider today'),
    url: z.string(),
    state: z
      .enum(['syncing', 'linked', 'delayed', 'broken', 'archived', 'gone'])
      .describe(
        '`delayed`: no webhook, changes there arrive on fetch or within hours; `broken`: the connection that kept it in sync stopped working',
      ),
    problem: z.string().nullable(),
    warnings: z.array(z.string()),
    lfs: z.boolean().describe('Whether `.gitattributes` uses Git LFS'),
    connection: obj({
      handle: z.string(),
      login: z.string(),
      state: z.enum(['ok', 'needs_reconnect']),
    })
      .nullable()
      .describe(
        'Whose provider account keeps it in sync; null on GitHub, where the Cobalt GitHub App does',
      ),
    adoptable: z
      .boolean()
      .describe(
        'Whether you can take the link over with your own connection (POST .../provider/adopt)',
      ),
    linked_by: z.string(),
    last_sync_at: ts.nullable(),
    last_pull_at: ts.nullable(),
    items_imported_at: ts
      .nullable()
      .describe(
        'When pull requests, issues and releases were last read from the provider',
      ),
  }),
)

export const ProviderAudit = named(
  'ProviderAudit',
  obj({
    object: z.literal('provider_audit'),
    provider: providerEnum,
    action: z.enum([
      'connected',
      'reconnected',
      'disconnected',
      'imported',
      'adopted',
      'unlinked',
      'relinked',
      'published',
      'needs_reconnect',
    ]),
    repo: z.string().nullable(),
    detail: z.string().nullable(),
    at: ts,
  }),
)

export const ExternalActor = named(
  'ExternalActor',
  obj({
    object: z.literal('external_actor'),
    provider: providerEnum,
    login: z.string(),
    name: z.string().nullable(),
    avatar_url: z.string().nullable(),
    url: z.string().describe('Their profile on the provider'),
    deleted: z.boolean(),
  }),
)

const removed = obj({
  at: ts,
  by: ExternalActor.nullable().describe(
    'Who removed it, when the provider said',
  ),
})
  .nullable()
  .describe('Set when it was removed on the provider; it stays here, marked')

export const RemotePull = named(
  'RemotePull',
  obj({
    object: z.literal('remote_pull'),
    provider: providerEnum,
    number: z.number().int(),
    title: z.string(),
    body: z.string(),
    state: changeStateEnum.describe(
      'In the words of changes here: merged is landed, closed is abandoned',
    ),
    author: ExternalActor.nullable(),
    head_ref: z.string(),
    head_sha: z.string(),
    base_ref: z.string(),
    from_fork: z.boolean(),
    commits_here: z
      .boolean()
      .nullable()
      .describe(
        'Whether its head commit is in this repository; when not, the patch is kept with it',
      ),
    has_patch: z.boolean(),
    comments: z.number().int(),
    url: z.string(),
    created_at: ts,
    updated_at: ts,
    closed_at: ts.nullable(),
    landed_at: ts.nullable(),
    removed,
  }),
)

export const RemoteIssue = named(
  'RemoteIssue',
  obj({
    object: z.literal('remote_issue'),
    provider: providerEnum,
    number: z.number().int(),
    title: z.string(),
    body: z.string(),
    state: z.enum(['open', 'closed']),
    author: ExternalActor.nullable(),
    labels: z.array(z.string()),
    comments: z.number().int(),
    url: z.string(),
    created_at: ts,
    updated_at: ts,
    closed_at: ts.nullable(),
    removed,
  }),
)

export const RemoteRelease = named(
  'RemoteRelease',
  obj({
    object: z.literal('remote_release'),
    provider: providerEnum,
    tag: z.string(),
    name: z.string(),
    body: z.string(),
    draft: z.boolean(),
    prerelease: z.boolean(),
    author: ExternalActor.nullable(),
    url: z.string(),
    created_at: ts,
    published_at: ts.nullable(),
    removed,
  }),
)

export const RemoteComment = named(
  'RemoteComment',
  obj({
    object: z.literal('remote_comment'),
    author: ExternalActor.nullable(),
    body: z.string(),
    created_at: ts,
    updated_at: ts,
    removed,
  }),
)

export const RemotePatch = named(
  'RemotePatch',
  obj({
    object: z.literal('remote_patch'),
    number: z.number().int(),
    text: z
      .string()
      .describe('The patch as the provider gave it, as `git apply` reads it'),
    truncated: z.boolean().describe('Cut at 900 KB'),
  }),
)

const downloadsShape = obj({
  total: z.number().int().describe('Every download, ever'),
  daily: z
    .array(z.number().int())
    .describe(
      'The last 30 days, oldest first. Counted from when counting began',
    ),
  change: z
    .number()
    .int()
    .nullable()
    .describe('Percent against the 30 days before, when there were any'),
})

export const RepoInsights = named(
  'RepoInsights',
  obj({
    object: z.literal('repo_insights'),
    repo: z.string(),
    commits: obj({
      total: z.number().int().describe('In the newest 1,000'),
      by_week: z
        .array(z.number().int())
        .describe('The last 26 weeks, oldest first'),
      by_model: z
        .array(obj({ model: z.string().nullable(), count: z.number().int() }))
        .describe(
          'Patch sets by the model their tool declared, most first; null when none was',
        ),
    }),
    contributors: z.number().int(),
    downloads: downloadsShape,
    stars: obj({ total: z.number().int(), today: z.number().int() }),
    issues: obj({ open: z.number().int(), closed: z.number().int() }),
    changes: obj({
      open: z.number().int(),
      landed: z.number().int(),
      abandoned: z.number().int(),
    }),
  }),
)

export const Dashboard = named(
  'Dashboard',
  obj({
    object: z.literal('dashboard'),
    account: z
      .string()
      .describe('The account it is for: you, or the one you act as'),
    empty: z.boolean().describe('No repositories yet'),
    needs_you: z.array(
      obj({
        severity: z.enum(['stopped', 'failing', 'review', 'assigned']),
        title: z.string(),
        repo: z.string(),
        note: z.string(),
        at: ts,
        action: z.string(),
        path: z.string().describe('Where it is in the web app'),
      }),
    ),
    in_progress: z.array(
      obj({
        kind: z.enum(['agent', 'change']),
        title: z.string(),
        repo: z.string(),
        status: z.string(),
        detail: z.string(),
        path: z.string(),
      }),
    ),
    activity: z.array(
      obj({
        who: z.string(),
        via: Via.nullable(),
        type: z.string().describe('The event type'),
        repo: z.string().nullable(),
        subject: z.number().int().nullable(),
        at: ts,
      }),
    ),
    repos: z.array(
      obj({
        repo: z.string(),
        checks: z.enum(['passing', 'failing']),
        open_changes: z.number().int(),
        open_issues: z.number().int(),
        updated_at: ts,
      }),
    ),
    mirrors: z.array(
      obj({
        host: z.string(),
        state: z.enum(['synced', 'stopped']),
        repos: z.number().int(),
      }),
    ),
    storage: obj({
      used_bytes: z.number().int().describe('Release files'),
      limit_bytes: z.number().int().describe("The account's plan allowance"),
      unlimited: z
        .boolean()
        .describe('True when no storage limit applies to the account'),
    }),
    imported: z
      .number()
      .int()
      .describe('Repositories brought from another host'),
    downloads: downloadsShape,
    contributions: obj({
      daily: z.array(z.number().int()).describe('The last 28 days'),
      total: z.number().int(),
      change: z.number().int().nullable(),
      commits: z.number().int(),
      reviews: z.number().int(),
      changes: z.number().int(),
    }),
    stars: obj({ total: z.number().int(), today: z.number().int() }),
  }),
)

export const InboxItem = named(
  'InboxItem',
  obj({
    object: z.literal('inbox_item'),
    id: z
      .string()
      .describe(
        'Stable while the item stands: the same thing keeps the same id',
      ),
    kind: z.enum(inboxKinds).describe('What it is'),
    severity: z
      .enum(inboxSeverities)
      .describe('How costly it is to leave; the queue is in this order'),
    title: z.string(),
    repo: z.string().nullable(),
    note: z.string(),
    action: z.enum(inboxActions).describe('What to do about it'),
    path: z.string().describe('Where it is in the web app'),
    subject: obj({
      type: z.enum(['change', 'issue', 'run']),
      number: z.number().int(),
    })
      .nullable()
      .describe('The change, issue or run it is about'),
    created_at: ts.describe('When it started needing you'),
  }),
)

export const Inbox = named(
  'Inbox',
  obj({
    object: z.literal('inbox'),
    items: z.array(InboxItem),
    counts: obj({
      stopped: z.number().int(),
      failing: z.number().int(),
      blocked: z.number().int(),
      review: z.number().int(),
      handoff: z.number().int(),
      assigned: z.number().int(),
      mention: z.number().int(),
      total: z.number().int(),
    }).describe('Everything in the queue, before `limit`'),
  }),
)

export const workSections = ['needs', 'everything', 'notifications'] as const
export const workTypes = [
  'change',
  'issue',
  'run',
  'mirror',
  'notification',
  'secret',
] as const

export const WorkItem = named(
  'WorkItem',
  obj({
    object: z.literal('work_item'),
    id: z
      .string()
      .describe(
        'Stable while the item stands. A need keeps its inbox id, a change or issue its `chg_` or `iss_` id, a notification its `ntf_` id',
      ),
    section: z
      .enum(workSections)
      .describe(
        '`needs`: waits on you. `everything`: open work that involves you. `notifications`: what happened',
      ),
    type: z.enum(workTypes).describe('What the item is about'),
    kind: z
      .string()
      .describe(
        'For a need, the inbox `kind`; for a notification, its `kind`; otherwise `change` or `issue`',
      ),
    title: z.string(),
    repo: z.string().nullable().describe('`owner/name`, when there is one'),
    number: z
      .number()
      .int()
      .nullable()
      .describe('The change, issue or run number'),
    state: z
      .string()
      .describe(
        'A change or issue state; `open` for a need; `unread` or `read` for a notification',
      ),
    severity: z
      .enum([
        'stopped',
        'failing',
        'blocked',
        'review',
        'handoff',
        'assigned',
        'mention',
      ])
      .nullable()
      .describe('For a need: how costly it is to leave'),
    action: z
      .enum(['open', 'review', 'fix', 'retry', 'resume', 'answer'])
      .nullable()
      .describe('For a need: what to do about it'),
    author: z.string().nullable().describe('Who opened it, when known'),
    labels: z.array(z.string()),
    note: z.string().nullable(),
    unread: z
      .boolean()
      .describe('A need is always unread; a notification until it is read'),
    path: z.string().describe('Where it is in the web app'),
    updated_at: ts,
  }),
)

export const Watch = named(
  'Watch',
  obj({
    object: z.literal('watch'),
    subject: z
      .string()
      .nullable()
      .describe('`issue:N` or `change:N`, or null for the repository'),
    level: z
      .enum(['all', 'participating', 'none'])
      .nullable()
      .describe('What you set here; null when you set nothing'),
    repository_level: z
      .enum(['all', 'participating', 'none'])
      .nullable()
      .describe('What you set for the whole repository, if anything'),
    effective: z
      .enum(['all', 'participating', 'none'])
      .describe(
        'What reaches you: this level, else the repository’s, else participating',
      ),
  }),
)

export const Codeowners = named(
  'Codeowners',
  obj({
    object: z.literal('codeowners'),
    path: z
      .string()
      .nullable()
      .describe(
        'Where the file was found: `.github/CODEOWNERS`, `CODEOWNERS` or `docs/CODEOWNERS`. Null when there is none',
      ),
    sha: z
      .string()
      .nullable()
      .describe('The default branch commit it was read at'),
    rules: z.array(
      obj({
        line: z.number().int(),
        pattern: z.string(),
        owners: z
          .array(z.string())
          .describe('`@handle` or `@org/team`. Empty: the path has no owner'),
      }),
    ),
    errors: z.array(obj({ line: z.number().int(), message: z.string() })),
  }),
)

export const Reactions = named(
  'Reactions',
  obj({
    object: z.literal('reactions'),
    subject: z.string(),
    counts: z
      .array(
        obj({
          reaction: z.enum(REACTIONS),
          count: z.number().int(),
          mine: z.boolean().describe('Whether you reacted this way'),
        }),
      )
      .describe('Reactions given, in the fixed order; none listed at zero'),
  }),
)

export const Block = named(
  'Block',
  obj({
    object: z.literal('block'),
    account: z.string().describe('Who blocks: a person or an organization'),
    handle: z.string().describe('Who is blocked'),
    by: z.string(),
    created_at: ts,
  }),
)

export const Report = named(
  'Report',
  obj({
    object: z.literal('report'),
    id: id('rpt'),
    repo: z.string(),
    subject: z.string().describe('`issue:N`, `change:N`, or a comment on one'),
    reason: z.enum(REPORT_REASONS),
    note: z.string(),
    by: z.string(),
    state: z.enum(['open', 'resolved', 'dismissed']),
    resolved_by: z.string().nullable(),
    created_at: ts,
  }),
)

export const ForkSync = named(
  'ForkSync',
  obj({
    object: z.literal('fork_sync'),
    branch: z.string(),
    parent: z.string().describe('The `owner/name` it was synced from'),
    before: z
      .string()
      .nullable()
      .describe("Where the fork's branch was; null when it had none"),
    after: z.string().nullable(),
    outcome: z.enum(['updated', 'unchanged']),
  }),
)

export const SshKey = named(
  'SshKey',
  obj({
    object: z.literal('ssh_key'),
    id: id('ssh'),
    title: z.string().describe('What you called it, such as the machine'),
    key: z
      .string()
      .describe(
        'The public key: type and base64 without the comment, or the armored OpenPGP block',
      ),
    type: z.enum(keyTypes),
    fingerprint: z
      .string()
      .describe(
        '`SHA256:…` as `ssh-keygen -lf` prints it, or the 40 hex digits of an OpenPGP key',
      ),
    created_at: ts,
  }),
)

export const PublicSshKey = named(
  'PublicSshKey',
  obj({
    object: z.literal('public_key'),
    id: id('ssh'),
    key: z.string(),
    type: z.enum(keyTypes),
    fingerprint: z.string(),
  }),
)

export const SecurityEvent = named(
  'SecurityEvent',
  obj({
    object: z.literal('security_event'),
    id: id('sec'),
    action: z.enum(securityActions),
    at: ts,
    ip: z
      .string()
      .nullable()
      .describe('Where it came from, when the request said'),
    user_agent: z.string().nullable().describe('The browser or tool, if sent'),
    detail: z
      .string()
      .nullable()
      .describe('More about it: a key fingerprint, a session’s device'),
  }),
)

export const WorkCounts = named(
  'WorkCounts',
  obj({
    object: z.literal('work_counts'),
    needs: z.number().int().describe('Items that wait on you'),
    everything: z
      .number()
      .int()
      .describe('Open changes and issues that involve you'),
    unread: z.number().int().describe('Unread notifications'),
  }),
)

export const notificationKinds = [
  'handoff',
  'review',
  'mention',
  'release',
  'ci',
  'issue',
  'import',
] as const

export const Notification = named(
  'Notification',
  obj({
    object: z.literal('notification'),
    id: id('ntf'),
    kind: z
      .enum(notificationKinds)
      .describe(
        '`handoff`: a pipeline step waits on you. `review`: your change was reviewed or landed. `mention`: someone wrote @you. `release`: a project you starred released. `ci`: checks failed on your change. `issue`: you were assigned. `import`: an import finished',
      ),
    title: z.string(),
    repo: z
      .string()
      .nullable()
      .describe(
        '`owner/name`, or a place in your account such as "Linked accounts"',
      ),
    html_url: z.string(),
    unread: z.boolean(),
    created_at: ts,
  }),
)

export const NotificationCount = named(
  'NotificationCount',
  obj({
    object: z.literal('notification_count'),
    unread: z.number().int(),
  }),
)

export const AccountPreferences = named(
  'AccountPreferences',
  obj({
    object: z.literal('account_preferences'),
    combined_total: z
      .boolean()
      .describe('Show one contribution total that includes linked accounts'),
    private_totals: z
      .boolean()
      .describe(
        'Count work in private repositories in the totals; a number only, never what or where',
      ),
    show_activity: z
      .boolean()
      .describe('Show recent activity and the daily graph on the profile'),
    show_agents: z
      .boolean()
      .describe('Show the share of reviewed work an agent wrote'),
    searchable: z
      .boolean()
      .describe('Listed in the people directory and found by name in search'),
    download_target: obj({
      os: z.enum(['macos', 'windows', 'linux']),
      arch: z.enum(['arm64', 'x64']),
    })
      .nullable()
      .describe(
        'The machine download buttons pick a file for; null to detect it',
      ),
  }),
)

export const AccountRef = named(
  'AccountRef',
  obj({
    object: z.literal('account_ref'),
    handle: z.string(),
    name: z.string(),
    kind: z.enum(['person', 'organization']),
    html_url: z.string(),
  }),
)

export const PersonEntry = named(
  'Person',
  obj({
    object: z.literal('person'),
    handle: z.string(),
    name: z.string(),
    bio: z.string(),
    followers: z.number().int(),
    repositories: z.number().int().describe('Public repositories they own'),
    stars: z.number().int().describe('Stars on those repositories'),
    languages: z
      .array(z.string())
      .describe('Their main languages, up to three'),
    html_url: z.string(),
    viewer_follows: z
      .boolean()
      .nullable()
      .describe('Whether you follow them; null when signed out or yourself'),
  }),
)

const contributionKinds = [
  'push',
  'review',
  'change',
  'issue',
  'release',
] as const

export const Profile = named(
  'Profile',
  obj({
    object: z.literal('profile'),
    handle: z.string(),
    name: z.string(),
    kind: z.enum(['person', 'organization']),
    bio: z.string(),
    followers: z.number().int(),
    following: z.number().int(),
    viewer_follows: z
      .boolean()
      .nullable()
      .describe('Whether you follow them; null when signed out or your own'),
    contributions: obj({
      total: z
        .number()
        .int()
        .describe(
          'Commits, reviews, changes, issues and releases in the past year',
        ),
      private: z
        .number()
        .int()
        .describe('Of the total, how many are in repositories you cannot see'),
      by_month: z.array(obj({ month: z.string(), count: z.number().int() })),
      by_day: z
        .array(z.number().int())
        .describe(
          'The past 26 weeks, oldest first; empty if they hide activity',
        ),
      by_weekday: z.array(
        obj({
          day: z.string(),
          commits: z.number().int(),
          reviews: z.number().int(),
        }),
      ),
    }),
    work: z
      .array(obj({ axis: z.string(), value: z.number().int() }))
      .describe('Share of their work by kind, in percent'),
    languages: z.array(obj({ name: z.string(), percent: z.number().int() })),
    repositories: z.number().int(),
    releases: z.number().int(),
    downloads: z.number().int(),
    agent_share: z
      .number()
      .int()
      .nullable()
      .describe(
        'Of the changes they reviewed, the share an agent wrote; null if they hide it or reviewed none',
      ),
    activity: z.array(
      obj({
        kind: z.enum(contributionKinds),
        title: z.string(),
        repo: z.string(),
        at: ts,
      }),
    ),
    activity_hidden: z.boolean(),
  }),
)

export const ProfileDocument = named(
  'ProfileDocument',
  obj({
    object: z.literal('profile_document'),
    handle: z.string(),
    version: z
      .number()
      .int()
      .describe('0 until the account first writes its profile.md'),
    source: z
      .string()
      .describe(
        'The file. Until it is first written, one made from the name and bio',
      ),
    name: z.string().describe('From the file, else the account name'),
    bio: z.string(),
    status: z.string().nullable(),
    links: z.array(obj({ label: z.string(), url: z.string() })),
    pinned: z
      .array(z.string())
      .describe('`owner/name`, in order; only those you can see'),
    show_achievements: z.boolean(),
    markdown: z.string().describe('The body, after the frontmatter'),
    updated_at: ts.nullable(),
    updated_by: z.string().nullable(),
  }),
)

export const Achievements = named(
  'Achievements',
  obj({
    object: z.literal('achievements'),
    handle: z.string(),
    hidden: z
      .boolean()
      .describe(
        'They hide them (show_achievements: false in profile.md). Others then get an empty list',
      ),
    data: z.array(
      obj({
        object: z.literal('achievement'),
        id: z.enum(BADGE_IDS),
        title: z.string(),
        how: z.string().describe('What earned it'),
        earned_at: ts,
      }),
    ),
  }),
)

export const ProfileVersion = named(
  'ProfileVersion',
  obj({
    object: z.literal('profile_version'),
    version: z.number().int(),
    source: z.string(),
    by: z.string(),
    created_at: ts,
  }),
)

export const NotificationPreferences = named(
  'NotificationPreferences',
  obj({
    object: z.literal('notification_preferences'),
    handoff: z.boolean().describe('A pipeline step waits on you'),
    review: z.boolean(),
    mention: z.boolean(),
    release: z.boolean(),
    ci: z.boolean(),
    issue: z.boolean(),
    import: z.boolean(),
    digest: z
      .boolean()
      .describe('One email a week with what changed. Kept; not sent yet'),
  }),
)

export const Operation = named(
  'Operation',
  obj({
    object: z.literal('operation'),
    id: id('op'),
    kind: z.string(),
    state: z.enum(['queued', 'running', 'succeeded', 'failed', 'canceled']),
    progress: obj({
      done: z.number().int(),
      total: z.number().int(),
    }).nullable(),
    result: obj({
      object: z.string(),
      id: z.string(),
      url: z.string(),
    }).nullable(),
    error: z.record(z.string(), z.unknown()).nullable(),
    url: z.string(),
    created_at: ts,
    finished_at: ts.nullable(),
    steps: z
      .array(
        obj({
          name: z.string(),
          kind: z.enum(['land', 'run_pipeline', 'webhook']),
          target: z
            .string()
            .describe("The change number, the pipeline's workflow, or the URL"),
          state: z.enum([
            'pending',
            'running',
            'succeeded',
            'failed',
            'skipped',
          ]),
          detail: z.string(),
          finished_at: ts.nullable(),
        }),
      )
      .describe(
        "For a landing: each change it lands, then the policy file's landing steps, with how each went. Empty for other operations",
      ),
  }),
)

export const Event = named(
  'Event',
  obj({
    object: z.literal('event'),
    id: id('evt'),
    sequence: z.number().int(),
    type: z.string(),
    created_at: ts,
    repo: z.string().nullable(),
    repo_id: z.string().nullable(),
    actor: Actor,
    via: Via.nullable().describe(
      'How the write got here: machine, tool and declared model',
    ),
    subject: obj({
      object: z.string(),
      id: z.string(),
      number: z.number().int().nullable(),
    }),
    changes: z.array(z.string()),
    data: z.record(z.string(), z.unknown()).nullable(),
  }),
)

export const Sync = named(
  'Sync',
  obj({
    object: z.literal('sync'),
    cursor: z
      .string()
      .describe('Send as cursor to get what changed after this'),
    objects: z.array(z.record(z.string(), z.unknown())),
    deleted: z.array(obj({ object: z.string(), id: z.string() })),
    has_more: z.boolean(),
    reset: z
      .boolean()
      .describe(
        'True when the cursor was too old or ahead of this log; objects is a fresh snapshot',
      ),
  }),
)

export const Context = named(
  'Context',
  obj({
    object: z.literal('context'),
    repo: Repo,
    changes: z.array(
      obj({
        number: z.number().int(),
        title: z.string(),
        state: z.string(),
        author: Actor,
        checks: z.string(),
        policy: z.string(),
        blocking: z.array(z.string()),
      }),
    ),
    issues: z.array(
      obj({
        number: z.number().int(),
        title: z.string(),
        labels: z.array(z.string()),
      }),
    ),
    policy: obj({ rules: z.number().int(), mode: z.string() }),
    env: z.array(
      obj({ name: z.string(), kind: z.string(), set: z.array(z.string()) }),
    ),
    cursor: z.string(),
  }),
)

export const Principal = named(
  'Principal',
  obj({
    object: z.literal('principal'),
    token: id('tok'),
    login: z.string(),
    acting_as: z.string(),
    device: z
      .string()
      .describe(
        "The machine the token was made on; 'browser' for a signed-in page",
      ),
    scopes: z.array(z.string()),
    repos: z.array(z.string()).nullable(),
    expires_at: ts,
    rate_multiplier: z
      .number()
      .int()
      .describe(
        'The multiple of the base rate limits this login gets from its plans',
      ),
    pools: z
      .array(
        obj({
          name: z.string(),
          limit: z.number().int(),
          window_seconds: z.number().int(),
        }),
      )
      .describe('The pools as this login gets them, multiplier applied'),
  }),
)

export const Problem = z.looseObject({
  type: z.string(),
  title: z.string(),
  status: z.number().int(),
  code: z.string(),
  detail: z.string(),
  hint: z.string(),
  retryable: z.boolean(),
  exit_code: z.number().int(),
  request_id: z.string(),
  errors: z
    .array(obj({ pointer: z.string(), code: z.string(), message: z.string() }))
    .optional(),
})

export const listOf = <T extends z.ZodType>(item: T) =>
  obj({
    object: z.literal('list'),
    data: z.array(item),
    has_more: z.boolean(),
    next_cursor: z.string().nullable(),
  })

export const Team = named(
  'Team',
  obj({
    object: z.literal('team'),
    id: id('tem'),
    org: z.string().describe('Handle of the organization'),
    slug: z.string(),
    name: z.string(),
    description: z.string(),
    members: z.array(z.string()).describe('Handles'),
    repos: z.array(
      obj({ full_name: z.string(), permission: z.enum(['read', 'write']) }),
    ),
    url: z.string(),
    created_at: ts,
    updated_at: ts,
    version: z.number().int(),
  }),
)

const Person = obj({ name: z.string(), email: z.string() })

export const GitRef = named(
  'GitRef',
  obj({
    object: z.literal('ref'),
    kind: z.enum(['branch', 'tag']),
    name: z.string().describe('Short name: `main`, `v1.2.0`'),
    sha: z.string().describe('The commit it points at'),
    is_default: z
      .boolean()
      .describe('The default branch of the repository; false for a tag'),
  }),
)

export const RepoPermission = named(
  'RepoPermission',
  obj({
    object: z.literal('repo_permission'),
    read: z.boolean(),
    write: z
      .boolean()
      .describe('Push, commit files, and work on changes and issues'),
    admin: z.boolean().describe('Change the repository settings'),
  }),
)

export const FileCommit = named(
  'FileCommit',
  obj({
    object: z.literal('file_commit'),
    path: z.string(),
    branch: z.string().describe('The branch the commit went on'),
    sha: z
      .string()
      .nullable()
      .describe('The new commit; null on a dry run, which writes nothing'),
    parent: z.string().describe('The commit it was made on top of'),
    change: Change.nullable().describe(
      'The change opened with `open_change`, or null',
    ),
  }),
)

export const GitCommit = named(
  'GitCommit',
  obj({
    object: z.literal('commit'),
    sha: z.string(),
    url: z.string(),
    parents: z.array(z.string()),
    message: z.string(),
    author: Person,
    committer: Person,
    date: ts,
    actor: Actor.nullable().describe(
      "The account behind the author, when the author's email is one of ours (`<handle>@users.cobaltforge.dev`)",
    ),
    change: z
      .number()
      .int()
      .nullable()
      .describe('The change this commit landed through, when it did'),
    checks: z
      .enum(['pass', 'fail'])
      .nullable()
      .describe('Whether the checks on it passed, when any ran'),
    verification: obj({
      state: z.enum(['verified', 'unverified', 'unsigned']),
      reason: z
        .enum([
          'malformed',
          'bad_signature',
          'unknown_key',
          'unsupported_key',
          'key_expired',
          'key_revoked',
        ])
        .nullable(),
      signer: z
        .string()
        .nullable()
        .describe('The account whose SSH key signed it'),
      fingerprint: z
        .string()
        .nullable()
        .describe("The signing key's SHA256 fingerprint"),
    })
      .optional()
      .describe(
        'On one commit read by itself: its SSH signature checked against the keys accounts here added. Not in lists',
      ),
  }),
)

export const Provenance = named(
  'Provenance',
  obj({
    object: z.literal('provenance'),
    path: z.string(),
    line: z.number().int(),
    ref: z
      .string()
      .describe('The commit the line was read at, or the change it is in'),
    commit: obj({
      sha: z.string(),
      message: z.string(),
      author: Person,
      date: ts,
    })
      .nullable()
      .describe('The commit that last wrote the line; null inside a change'),
    change: obj({
      number: z.number().int(),
      title: z.string(),
      state: changeStateEnum,
      url: z.string(),
      html_url: z.string(),
    })
      .nullable()
      .describe('The change it came through; null when none of ours did'),
    patch_set: z
      .number()
      .int()
      .nullable()
      .describe('The patch set of that change that wrote the line'),
    via: Via.nullable().describe(
      'How that patch set got here: machine, tool and declared model',
    ),
  }),
)

export const GitTree = named(
  'GitTree',
  obj({
    object: z.literal('tree'),
    ref: z.string().describe('The commit the ref was resolved to'),
    path: z.string().describe('The directory listed. Empty for the root'),
    entries: z.array(
      obj({
        name: z.string(),
        path: z.string(),
        type: z.enum(['tree', 'blob']),
        last_commit: obj({ sha: z.string(), message: z.string(), date: ts })
          .nullable()
          .describe(
            'The newest commit that touched it. Null unless asked for with `last_commit=true`, or when it is older than the newest 200 commits',
          ),
      }),
    ),
    has_more: z
      .boolean()
      .describe(
        'True when the directory has more than 2,000 entries and the list was cut',
      ),
  }),
)

export const GitBlob = named(
  'GitBlob',
  obj({
    object: z.literal('blob'),
    path: z.string(),
    ref: z.string(),
    size: z.number().int(),
    encoding: z.enum(['utf-8', 'base64']),
    content: z.string(),
  }),
)

const GitDiffFile = obj({
  path: z.string(),
  state: z.enum(['added', 'modified', 'deleted']),
  additions: z.number().int(),
  deletions: z.number().int(),
  patch: z
    .string()
    .describe('Unified diff hunks. Cut at 64 KB; see `truncated`'),
  truncated: z.boolean(),
})

const DiffStats = obj({
  files: z.number().int(),
  additions: z.number().int(),
  deletions: z.number().int(),
})

export const GitCommitDiff = named(
  'GitCommitDiff',
  obj({
    object: z.literal('commit_diff'),
    sha: z.string(),
    base_sha: z.string().nullable(),
    stats: DiffStats,
    files: z.array(GitDiffFile),
  }),
)

export const GitCompare = named(
  'GitCompare',
  obj({
    object: z.literal('comparison'),
    base: z.string().describe('The commit `base` was resolved to'),
    head: z.string().describe('The commit `head` was resolved to'),
    merge_base: z
      .string()
      .nullable()
      .describe(
        'The commit where the two histories split. The diff starts here, so it holds only what `head` changed since. Equal to `head` when `head` is already in `base`',
      ),
    stats: DiffStats,
    files: z.array(GitDiffFile),
  }),
)

export const GitBlame = named(
  'GitBlame',
  obj({
    object: z.literal('blame'),
    path: z.string(),
    ref: z.string().describe('The commit the file was read at'),
    lines: z.array(
      obj({
        line: z.number().int().describe('1-based, in the file at `ref`'),
        sha: z.string().describe('The commit that last wrote the line'),
        author: Person,
        date: ts,
        summary: z.string().describe('The first line of that commit message'),
        original_path: z
          .string()
          .describe('Where the line was first written, if the file moved'),
        original_line: z.number().int(),
      }),
    ),
    has_more: z
      .boolean()
      .describe('True when more lines follow `to` and the answer was cut'),
  }),
)

export const Root = named(
  'Root',
  obj({
    object: z.literal('api'),
    name: z.string(),
    version: z.string(),
    versions: z.array(z.string()),
    links: z.record(z.string(), z.string()),
  }),
)

export const ErrorCatalog = named(
  'ErrorCatalog',
  obj({
    object: z.literal('list'),
    data: z.array(
      obj({
        code: z.string(),
        status: z.number().int(),
        title: z.string(),
        retryable: z.boolean(),
        exit_code: z.number().int(),
        hint: z.string(),
      }),
    ),
    has_more: z.literal(false),
    next_cursor: z.null(),
  }),
)

export const Limits = named(
  'Limits',
  obj({
    object: z.literal('limits'),
    pools: z
      .array(
        obj({
          name: z.string(),
          limit: z.number().int(),
          window_seconds: z.number().int(),
        }),
      )
      .describe('The base pools, per login on the Free plan'),
    plan_multipliers: z
      .array(
        obj({
          plan: z.enum(['free', 'solo', 'team', 'business']),
          name: z.string(),
          multiplier: z.number().int(),
        }),
      )
      .describe(
        'How many times the base pools a login gets on each plan. `team` is Team 5×, `business` is Team 10×. A login gets the best of its own plan and its organizations’',
      ),
    page: obj({ default: z.number().int(), max: z.number().int() }),
    concurrency: obj({ per_token_per_node: z.number().int() }),
    body_bytes: z.number().int(),
    batch_size: z.number().int(),
    wait_seconds: z.number().int(),
    idempotency_key_hours: z.number().int(),
  }),
)

export const NumberRef = named(
  'NumberRef',
  obj({
    object: z.literal('number_ref'),
    number: z.number().int(),
    type: z.enum(['change', 'issue']),
    url: z.string(),
  }),
)

export const BatchResult = named(
  'BatchResult',
  obj({
    object: z.literal('batch'),
    results: z.array(
      obj({
        id: z.string(),
        status: z.number().int(),
        headers: z.record(z.string(), z.string()),
        body: z.unknown(),
      }),
    ),
  }),
)

export const Token = named(
  'Token',
  obj({
    object: z.literal('token'),
    id: id('tok'),
    name: z.string(),
    kind: z.enum(['personal']),
    device: z
      .string()
      .nullable()
      .describe('The machine it was made for, as its owner named it'),
    scopes: z.array(z.string()),
    repos: z.array(z.string()).nullable(),
    paths: z
      .array(z.string())
      .nullable()
      .describe(
        'Globs a change made with it may touch, in its one repository; null for any path. Covers the API, cb and MCP, not `git push`',
      ),
    prefix: z
      .string()
      .describe('The first characters, to recognise a token by'),
    secret: z
      .string()
      .nullable()
      .describe(
        'The token itself. Only in the response that creates it, never again',
      ),
    url: z.string(),
    expires_at: ts,
    created_at: ts,
    last_used_at: ts.nullable(),
  }),
)

export const Authorization = named(
  'Authorization',
  obj({
    object: z.literal('authorization'),
    id: id('atz'),
    client: obj({ id: z.string(), name: z.string() }),
    device: z
      .string()
      .nullable()
      .describe(
        'The machine a device login (`cb auth login`) named; null for an application',
      ),
    scopes: z.array(z.string()),
    audience: z.array(z.enum(['api', 'mcp'])),
    url: z.string(),
    created_at: ts,
    last_used_at: ts.nullable(),
  }),
)

export const Webhook = named(
  'Webhook',
  obj({
    object: z.literal('webhook'),
    id: id('whk'),
    repo: z.string(),
    endpoint: z.string().describe('Where deliveries are sent'),
    description: z.string(),
    events: z.array(z.string()),
    active: z.boolean(),
    disabled_reason: z.string().nullable(),
    secret: z
      .string()
      .nullable()
      .describe(
        'Signing secret. Only in the response that creates it or rotates it',
      ),
    last_delivery: obj({
      id: id('dlv'),
      state: z.enum(['pending', 'succeeded', 'failed']),
      at: ts,
    }).nullable(),
    html_url: z.string(),
    url: z.string(),
    created_at: ts,
    updated_at: ts,
    version: z.number().int(),
  }),
)

const Attempt = obj({
  number: z.number().int(),
  at: ts,
  status: z.number().int().nullable(),
  error: z.string().nullable(),
  duration_ms: z.number().int(),
})

export const Delivery = named(
  'Delivery',
  obj({
    object: z.literal('delivery'),
    id: id('dlv'),
    webhook: id('whk'),
    event: obj({ id: id('evt'), type: z.string(), sequence: z.number().int() }),
    state: z.enum(['pending', 'succeeded', 'failed']),
    attempt_count: z.number().int(),
    attempts: z
      .array(Attempt)
      .nullable()
      .describe('Only when you read one delivery'),
    payload: z
      .record(z.string(), z.unknown())
      .nullable()
      .describe('Only when you read one delivery'),
    next_attempt_at: ts.nullable(),
    redelivery_of: id('dlv').nullable(),
    url: z.string(),
    created_at: ts,
  }),
)

export const SearchResult = named(
  'SearchResult',
  obj({
    object: z.literal('search_result'),
    type: z.enum(['change', 'issue', 'repo']),
    id: z.string(),
    number: z.number().int().nullable(),
    repo: z.string(),
    title: z.string(),
    state: z.string(),
    snippet: z
      .string()
      .nullable()
      .describe('Where the words match in the body, when not in the title'),
    score: z
      .number()
      .int()
      .describe('3 title has every word, 2 some, 1 body only'),
    url: z.string(),
    updated_at: ts,
  }),
)

export const SecretAlert = named(
  'SecretAlert',
  obj({
    object: z.literal('secret_alert'),
    id: id('sal'),
    repo: z.string(),
    rule: z
      .string()
      .describe('Which kind of credential, such as aws_access_key'),
    rule_name: z.string(),
    path: z.string(),
    line: z.number().int(),
    fingerprint: z
      .string()
      .describe(
        'sha256 of the value: the same secret anywhere has the same one. The value is never kept',
      ),
    hint: z.string().describe('Its first four characters, to recognise it'),
    sha: z.string().describe('The commit it was found in'),
    ref: z.string(),
    pushed_by: z.string(),
    state: z
      .enum(['open', 'resolved', 'blocked'])
      .describe('`blocked`: push protection stopped it, so it never got in'),
    bypass: obj({ by: z.string(), reason: z.string() })
      .nullable()
      .describe('Who let it through, and why'),
    resolution: z.enum(RESOLUTIONS).nullable(),
    resolved_by: z.string().nullable(),
    note: z.string().nullable(),
    created_at: ts,
    updated_at: ts,
  }),
)

export const SecretBypass = named(
  'SecretBypass',
  obj({
    object: z.literal('secret_bypass'),
    id: id('sby'),
    repo: z.string(),
    fingerprint: z.string(),
    by: z.string(),
    reason: z.string(),
    created_at: ts,
    expires_at: ts,
  }),
)

const Advisory = obj({
  id: z.string().describe('The OSV id, such as GHSA-… or RUSTSEC-…'),
  aliases: z.array(z.string()).describe('Other ids for it, such as a CVE'),
  summary: z.string(),
  severity: z.enum(['critical', 'high', 'medium', 'low', 'unknown']),
  fixed: z
    .string()
    .nullable()
    .describe('The first version that fixes it, when OSV knows'),
  url: z.string(),
})

export const DependencyReport = named(
  'DependencyReport',
  obj({
    object: z.literal('dependency_report'),
    repo: z.string(),
    branch: z.string().nullable(),
    sha: z.string().nullable().describe('The commit whose lockfiles were read'),
    scanned_at: ts.nullable(),
    lockfiles: z.array(z.string()),
    dependencies: z.number().int().describe('Distinct packages and versions'),
    osv: z
      .enum(['ok', 'unavailable'])
      .describe('`unavailable`: nothing is known, which is not nothing found'),
    lookups: z
      .boolean()
      .describe(
        'False when the repository turned dependency lookups off: nothing was sent, and `osv` is `unavailable`',
      ),
    not_looked_up: z
      .number()
      .int()
      .describe(
        'Packages from another registry, git or a path: their names are never sent, so they are not looked up',
      ),
    vulnerable: z.array(
      obj({
        ecosystem: z.string(),
        name: z.string(),
        version: z.string(),
        file: z.string(),
        transitive: z
          .boolean()
          .nullable()
          .describe('A dependency of a dependency, when the lockfile says'),
        severity: z.enum(['critical', 'high', 'medium', 'low', 'unknown']),
        advisories: z.array(Advisory),
      }),
    ),
  }),
)

export const DependencyUpdate = named(
  'DependencyUpdate',
  obj({
    object: z.literal('dependency_update'),
    ecosystem: z.string(),
    name: z.string(),
    run: z
      .number()
      .int()
      .nullable()
      .describe(
        'The pipeline run that carries it, or null when already queued',
      ),
    agent: z
      .boolean()
      .describe('Whether a runner labelled t3 exists to take it'),
  }),
)

export const CodeMatch = named(
  'CodeMatch',
  obj({
    object: z.literal('code_match'),
    repo: z.string().describe('owner/name'),
    path: z.string(),
    language: z.string().nullable(),
    size: z.number().int().describe('Bytes'),
    branch: z.string(),
    sha: z.string().nullable().describe('The commit the file was read at'),
    matches: z
      .array(obj({ line: z.number().int(), text: z.string() }))
      .describe('Up to three lines that match, each cut to 200 characters'),
    url: z.string().describe('The file in the browser, at that commit'),
  }),
)

export const CodeResults = named(
  'CodeResults',
  obj({
    object: z.literal('list'),
    data: z.array(CodeMatch),
    has_more: z.boolean(),
    next_cursor: z.null(),
    partial: z
      .boolean()
      .describe('A branch read directly had more files than were read'),
  }),
)

export const CodeIndex = named(
  'CodeIndex',
  obj({
    object: z.literal('code_index'),
    repo: z.string(),
    branch: z.string(),
    sha: z.string().nullable().describe('The commit search reads'),
    files: z.number().int(),
    updated_at: ts.nullable(),
    pending: z.boolean().describe('A pass is due or running'),
  }),
)

export const Upload = named(
  'Upload',
  obj({
    object: z.literal('upload'),
    id: id('upl'),
    filename: z.string(),
    content_type: z.string(),
    size: z.number().int(),
    purpose: z.enum(['evidence', 'release']),
    state: z.enum(['pending', 'uploaded']),
    sha256: z.string().nullable(),
    upload_url: z
      .string()
      .nullable()
      .describe('PUT the file here. Needs no token. Once, for an hour'),
    content_url: z
      .string()
      .nullable()
      .describe('Where the file can be read, once it is uploaded'),
    expires_at: ts,
    url: z.string(),
    created_at: ts,
  }),
)

export const Evidence = named(
  'Evidence',
  obj({
    object: z.literal('evidence'),
    id: id('evd'),
    change: z.number().int(),
    kind: z.enum(['image', 'recording', 'preview', 'test_results']),
    caption: z.string(),
    upload: obj({
      id: id('upl'),
      content_type: z.string(),
      size: z.number().int(),
      sha256: z.string(),
      content_url: z.string(),
    }),
    created_by: Actor,
    created_at: ts,
  }),
)

export const IssueEvidence = named(
  'IssueEvidence',
  obj({
    object: z.literal('issue_evidence'),
    id: id('evd'),
    issue: z.number().int(),
    kind: z.enum(['image', 'recording']),
    caption: z.string(),
    upload: obj({
      id: id('upl'),
      content_type: z.string(),
      size: z.number().int(),
      sha256: z.string(),
      content_url: z.string(),
    }),
    created_by: Actor,
    created_at: ts,
  }),
)

const statusState = z.enum(['up', 'degraded', 'down'])
export const Status = named(
  'Status',
  obj({
    object: z.literal('status'),
    state: statusState.describe('The worst of the services'),
    since: ts.describe('When this server started measuring'),
    services: z.array(
      obj({
        id: z.string(),
        name: z.string(),
        note: z.string(),
        state: statusState,
        detail: z
          .string()
          .nullable()
          .describe('What is wrong, when something is'),
        uptime: z
          .number()
          .nullable()
          .describe(
            'Percent of requests answered without a server error, over 90 days',
          ),
        requests: z.number().int(),
        errors: z.number().int().describe('Requests that failed on our side'),
        p50_ms: z
          .number()
          .int()
          .nullable()
          .describe('Median time to answer, last hour'),
        p95_ms: z
          .number()
          .int()
          .nullable()
          .describe('95th percentile, last hour'),
        days: z.array(
          obj({
            date: z.string(),
            requests: z.number().int(),
            errors: z.number().int(),
          }),
        ),
      }),
    ),
    incidents: z.array(
      obj({
        service: z.string(),
        date: z.string(),
        title: z.string(),
        state: z.enum(['open', 'resolved']),
        detail: z.string(),
      }),
    ),
    counts: obj({
      accounts: z.number().int(),
      repositories: z.number().int(),
      changes: z.number().int(),
      issues: z.number().int(),
    }),
  }),
)

export const Mirror = named(
  'Mirror',
  obj({
    object: z.literal('mirror'),
    id: id('mir'),
    host: z.string(),
    slug: z.string().describe('The repository on that host'),
    direction: z.enum(['push', 'pull', 'two-way']),
    state: z.enum(['in-sync', 'syncing', 'behind', 'failing']),
    detail: z.string().nullable(),
    last_sync_at: ts,
    url: z.string(),
    created_at: ts,
    paused: z
      .boolean()
      .describe('Paused: nothing is sent or fetched until it is resumed'),
  }),
)

export const EnvVar = named(
  'EnvVar',
  obj({
    object: z.literal('env_var'),
    name: z.string(),
    kind: z.string(),
    secret: z.boolean(),
    description: z.string(),
    environments: z
      .array(z.enum(ENVIRONMENTS))
      .describe('Where a value is set'),
    set: z
      .boolean()
      .nullable()
      .describe(
        'Whether a value is set in the environment asked for. Null when none was',
      ),
    required: z
      .array(z.enum(ENVIRONMENTS))
      .describe('Environments that must have a value'),
    rotated_at: ts.nullable().describe('When a value was last set'),
    rotated_by: z.string().nullable(),
  }),
)

export const Confirmation = named(
  'Confirmation',
  obj({
    object: z.literal('confirmation'),
    id: id('cnf'),
    environment: z.enum(ENVIRONMENTS),
    state: z
      .enum(['pending', 'active', 'revoked', 'expired'])
      .describe(
        '`pending` waits for the person; `active` lets that one login read production values until `expires_at`',
      ),
    login: z.string().describe('Whose login asked; only they can confirm'),
    device: z.string().describe('The machine that login was made on'),
    tool: z
      .string()
      .nullable()
      .describe('What sent the request, as it declared itself'),
    reason: z.string().nullable(),
    expires_at: ts,
    confirm_url: z
      .string()
      .describe('Where the person confirms it, signed in, in a browser'),
    url: z.string(),
    created_at: ts,
  }),
)

export const EnvValues = named(
  'EnvValues',
  obj({
    object: z.literal('env_values'),
    environment: z.enum(ENVIRONMENTS),
    values: z.record(z.string(), z.string()),
    secrets: z
      .array(z.string())
      .describe(
        'Which of the names are secret, so a caller can scrub them from output',
      ),
    confirmation: id('cnf')
      .nullable()
      .describe('The confirmation production values were read under'),
  }),
)

export const AuditEntry = named(
  'AuditEntry',
  obj({
    object: z.literal('audit_entry'),
    at: ts,
    who: z.string(),
    action: z.string(),
    target: z.string().nullable(),
    kind: z.enum(['rotate', 'grant', 'revoke', 'read', 'reject']).nullable(),
  }),
)

export const timelineKinds = [
  'patch_set',
  'comment',
  'review',
  'finding',
  'check',
  'guide',
  'evidence',
  'state_change',
  'reference',
] as const

export const StateChange = named(
  'StateChange',
  obj({
    object: z.literal('state_change'),
    from: z.string().nullable().describe('Null when it was opened'),
    to: z.string(),
  }),
)

export const Reference = named(
  'Reference',
  obj({
    object: z.literal('reference'),
    change: z.number().int(),
    title: z.string(),
    state: changeStateEnum,
    closes: z
      .boolean()
      .describe('It says it fixes the issue (Fixes, Closes or Resolves #n)'),
    url: z.string(),
  }),
)

export const ChangeGuide = named(
  'ChangeGuide',
  obj({
    object: z.literal('change_guide'),
    change: z.number().int(),
    patch_set: z.number().int().describe('The patch set it was written for'),
    current: z.boolean().describe('It was written for the newest patch set'),
    summary: z.string().describe('What the change does, for a reviewer'),
    order: z
      .array(
        obj({
          path: z.string(),
          why: z.string().describe('Why to read it, and what to look for'),
          risk: z.enum(['low', 'medium', 'high']),
        }),
      )
      .describe('The files in the order to read them'),
    by: Actor,
    via: Via.nullable().describe('How it got here; null for old records'),
    created_at: ts,
  }),
)

export const TimelineEntry = named(
  'TimelineEntry',
  obj({
    object: z.literal('timeline_entry'),
    id: z.string().describe('Stable: the kind and the id of what it shows'),
    kind: z.enum(timelineKinds),
    created_at: ts,
    actor: Actor.nullable(),
    via: Via.nullable().describe('How it got here; null for old records'),
    summary: z.string().describe('One line, for reading the story at a glance'),
    item: z
      .union([
        PatchSet,
        ChangeComment,
        Review,
        Finding,
        CheckRun,
        IssueComment,
        Evidence,
        IssueEvidence,
        ChangeGuide,
        StateChange,
        Reference,
      ])
      .describe('What happened, as its own object'),
  }),
)

export const ChangeSeen = named(
  'ChangeSeen',
  obj({
    object: z.literal('change_seen'),
    change: z.number().int(),
    patch_set: z.number().int().describe('The newest patch set'),
    seen: z.number().int().describe('Files you have seen as they are now'),
    total: z.number().int().describe('Files the change touches'),
    files: z.array(
      obj({
        path: z.string(),
        seen: z
          .boolean()
          .describe('You marked it seen and it has not changed since'),
        patch_set: z
          .number()
          .int()
          .nullable()
          .describe('The patch set you marked it seen on; null if never'),
        changed_since: z
          .boolean()
          .describe('You saw it, then a newer patch set changed it'),
      }),
    ),
  }),
)

export const Presence = named(
  'Presence',
  obj({
    object: z.literal('presence'),
    kind: z.enum(['change', 'issue']),
    number: z.number().int(),
    interval: z
      .number()
      .int()
      .describe(
        'Seconds between heartbeats. A viewer who sends none for two and a half intervals is gone',
      ),
    viewers: z
      .array(
        obj({
          actor: Actor,
          path: z
            .string()
            .nullable()
            .describe('The file they have open; null on the overview'),
          seen_at: z.string().describe('Their last heartbeat'),
        }),
      )
      .describe('People and agents looking at it now, agents marked by class'),
  }),
)
