import { createHash } from 'node:crypto'
import { diffArrays, structuredPatch } from 'diff'
import { contributingFor, licenseFor, readmeFor } from './sample-docs'
import { createReadCache } from './cached'
import { guarded } from './guarded'
import { GitError } from './types'
import { CredentialExists } from './stores'
import type { Blame, CommitInfo, FileDiff, GitRepo } from './types'
import type {
  GitCredential,
  GitStores,
  ProvisionOptions,
  Upstream,
} from './stores'

type FixtureCommit = {
  message: string
  author: string
  date: string
  files: Record<string, string | null>
}

const fixtures: Partial<Record<string, Array<FixtureCommit>>> = {
  tinyqueue: [
    {
      message: 'Start the queue over',
      author: 'Dana Okafor',
      date: '2026-09-02T10:00:00Z',
      files: {
        'README.md': '# tinyqueue\n\nA zero-dependency job queue.\n',
        'package.json': '{\n  "name": "tinyqueue",\n  "version": "0.1.0"\n}\n',
        'src/index.ts':
          'export type Job = () => Promise<void>\n\nexport class Queue {\n  private jobs: Job[] = []\n\n  push(job: Job) {\n    this.jobs.push(job)\n  }\n\n  async drain() {\n    for (const job of this.jobs.splice(0)) await job()\n  }\n}\n',
      },
    },
    {
      message: 'Retry failed jobs with backoff',
      author: 'Dana Okafor',
      date: '2026-09-18T14:30:00Z',
      files: {
        'src/retry.ts':
          'export async function retry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {\n  for (let i = 1; ; i++) {\n    try {\n      return await fn()\n    } catch (err) {\n      if (i >= attempts) throw err\n      await new Promise((r) => setTimeout(r, 2 ** i * 100))\n    }\n  }\n}\n',
        'src/index.ts':
          "import { retry } from './retry'\n\nexport type Job = () => Promise<void>\n\nexport class Queue {\n  private jobs: Job[] = []\n\n  push(job: Job) {\n    this.jobs.push(job)\n  }\n\n  async drain() {\n    for (const job of this.jobs.splice(0)) await retry(job)\n  }\n}\n",
      },
    },
    {
      message: 'Document retries',
      author: 'Dana Okafor',
      date: '2026-10-01T09:15:00Z',
      files: {
        'README.md':
          '# tinyqueue\n\nA zero-dependency job queue.\n\nFailed jobs retry up to 3 times with exponential backoff.\n',
      },
    },
  ],
  gitfs: [
    {
      message: 'Move ref lookup into Refs',
      author: 'Dana Okafor',
      date: '2026-08-11T08:00:00Z',
      files: {
        'README.md': '# gitfs\n\nGit over object storage.\n',
        'src/refs.rs':
          'pub struct Refs {\n    disk: Disk,\n}\n\nimpl Refs {\n    pub fn lookup(&self, name: &str) -> Option<Oid> {\n        self.disk.read_ref(name)\n    }\n}\n',
      },
    },
    {
      message: 'Cache negative ref lookups',
      author: 'Dana Okafor',
      date: '2026-10-20T16:45:00Z',
      files: {
        'src/refs.rs':
          'pub struct Refs {\n    disk: Disk,\n    neg: NegCache,\n}\n\nimpl Refs {\n    pub fn lookup(&self, name: &str) -> Option<Oid> {\n        if self.neg.hit(name) {\n            return None;\n        }\n        self.disk.read_ref(name).or_else(|| self.neg.put(name))\n    }\n}\n',
      },
    },
  ],
}

type Sample = {
  owner: string
  description: string
  license: string
  ext: 'rs' | 'ts' | 'go' | 'py'
}

const samples: Partial<Record<string, Sample>> = {
  gitfs: {
    owner: 'dana',
    description:
      'Git over object storage. Mount any bucket as a repository and clone it from anywhere.',
    license: 'MIT',
    ext: 'rs',
  },
  tinyqueue: {
    owner: 'dana',
    description:
      'Zero-dependency job queue with retries and exponential backoff.',
    license: 'MIT',
    ext: 'ts',
  },
  relay: {
    owner: 'northwind',
    description:
      'A small message relay with at-least-once delivery and a replayable log.',
    license: 'Apache-2.0',
    ext: 'go',
  },
  lumen: {
    owner: 'hollis',
    description:
      'A fast, local-first markdown notebook. Plain files on disk, instant search, no account.',
    license: 'AGPL-3.0',
    ext: 'rs',
  },
  tern: {
    owner: 'ines',
    description:
      'Typed schema migrations for Postgres. Plan, diff and roll back from one binary.',
    license: 'Apache-2.0',
    ext: 'go',
  },
  inkwell: {
    owner: 'ines',
    description:
      'Python library for typesetting beautiful PDFs from plain data.',
    license: 'BSD-3-Clause',
    ext: 'py',
  },
}

const code: Record<Sample['ext'], string> = {
  rs: `pub struct Refs {
    disk: Disk,
    neg: NegCache,
}

impl Refs {
    pub fn lookup(&self, name: &str) -> Option<Oid> {
        if self.neg.contains(name) {
            return None;
        }
        self.disk
            .read_ref(name)
            .or_else(|| self.neg.put(name))
    }
}
`,
  ts: `export class Queue {
  private jobs: Array<Job> = []

  push(job: Job) {
    this.jobs.push(job)
    void this.drain()
  }

  private async drain() {
    while (this.jobs.length) await retry(this.jobs.shift()!, { attempts: 3 })
  }
}
`,
  go: `type Refs struct {
	disk Disk
	neg  *NegCache
}

func (r *Refs) Lookup(name string) (Oid, bool) {
	if r.neg.Contains(name) {
		return Oid{}, false
	}
	oid, ok := r.disk.ReadRef(name)
	if !ok {
		r.neg.Put(name)
	}
	return oid, ok
}
`,
  py: `class Refs:
    def __init__(self, disk, neg):
        self.disk = disk
        self.neg = neg

    def lookup(self, name):
        if name in self.neg:
            return None
        oid = self.disk.read_ref(name)
        if oid is None:
            self.neg.add(name)
        return oid
`,
}

function baseFiles(name: string, s: Sample): Record<string, string> {
  const src = code[s.ext]
  const lines = src.split('\n')
  const repo = { ...s, name }
  return {
    'README.md': readmeFor(repo),
    'SECURITY.md': `# Security policy\n\nReport vulnerabilities privately to security@${s.owner}.dev. Do not open a public issue.\n`,
    'CONTRIBUTING.md': contributingFor(repo),
    'CHANGELOG.md': '# Changelog\n\n## Unreleased\n',
    LICENSE: `${licenseFor(repo)}\n`,
    '.env.schema':
      '# @defaultSensitive=true\n# ---\n# @required @type=url\nDATABASE_URL=\n\n# @public @type=port\nAPI_PORT=8080\n',
    '.source/policy/main.yml':
      'rules:\n  - id: src-review\n    name: Source changes get a second look\n    when: { paths: ["src/**"] }\n    require:\n      - approval: { min: 1 }\n',
    '.github/workflows/ci.yml':
      'name: ci\non: [push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: make test\n',
    'docs/retries.md':
      '# Retries\n\nFailed jobs retry up to three times with backoff.\n',
    'scripts/sign.sh':
      '#!/bin/sh\nset -eu\nfor f in dist/*; do cosign sign-blob "$f"; done\n',
    [`src/main.${s.ext}`]: lines.slice(0, 6).join('\n') + '\n',
    [`src/refs.${s.ext}`]: src,
    [`src/neg_cache.${s.ext}`]: lines.slice(0, 4).join('\n') + '\n',
    [`tests/refs_test.${s.ext}`]: lines.slice(4, 10).join('\n') + '\n',
  }
}

const people: Array<[name: string, login: string]> = [
  ['Dana Okafor', 'dana'],
  ['Hollis Reyes', 'hollis'],
  ['Inês Barbosa', 'ines'],
  ['Kofi Mensah', 'kofi'],
  ['Yuki Tanaka', 'yuki'],
  ['claude via T3 Code', 'claude-t3'],
  ['dep-bot', 'dep-bot'],
]

const messages = [
  'Cache negative ref lookups',
  'Memory-map pack index reads',
  'Document S3 retry behaviour',
  'Fix mount on empty directories',
  'Add a read-only mount mode',
  'Respect XDG_CONFIG_HOME on Linux',
  'Bound the negative cache and evict LRU',
  'Handle UNC paths in clone on Windows',
  'Bump object-store client to 2.4',
  'Return a clear error when the config file is empty',
  'Speed up ref listing with a prefix index',
  'Sign release files with cosign',
  'Retry transient 503s from the bucket',
  'Add --json to the status command',
  'Reduce allocations in pack parsing',
  'Tidy error messages for bad credentials',
  'Fix a data race in the cache shutdown path',
  'Update the install script for ARM64',
]

function seeded(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

const GENERATED = 58
const SAMPLE_NOW = Date.UTC(2026, 10, 4, 12, 0)

function generated(id: string, s: Sample, end: number): Array<FixtureCommit> {
  const seed = Array.from(id).reduce((n, c) => n + c.charCodeAt(0), 7)
  const rand = seeded(seed)
  const out: Array<FixtureCommit> = []
  let hours = 2
  for (let i = 0; i < GENERATED; i++) {
    hours += 3 + rand() * 30
    const [author] = people[Math.floor(rand() ** 1.6 * people.length)]
    const message = messages[(i * 5 + seed) % messages.length]
    const files: Record<string, string | null> = {}
    out.push({
      message,
      author,
      date: new Date(end - hours * 3_600_000).toISOString(),
      files,
    })
  }
  out.reverse()
  let changelog = baseFiles(id, s)['CHANGELOG.md']
  let notes = '# Notes\n'
  out.forEach((c, i) => {
    if (i === 0) {
      c.message = 'Project skeleton'
      Object.assign(c.files, baseFiles(id, s))
      return
    }
    changelog += `- ${c.message}\n`
    c.files['CHANGELOG.md'] = changelog
    if (i % 3 === 0) {
      notes += `\n## ${c.message}\n\nSee the changelog.\n`
      c.files['docs/notes.md'] = notes
    }
  })
  return out
}

const authorEmail = (name: string) =>
  `${people.find(([n]) => n === name)?.[1] ?? name.split(' ')[0].toLowerCase()}@users.cobaltforge.dev`

function history(id: string): Array<FixtureCommit> | undefined {
  const written = fixtures[id]
  const sample = samples[id]
  if (!sample) return written
  const first = written?.[0]
  const end = first ? Date.parse(first.date) - 3_600_000 : SAMPLE_NOW
  return [...generated(id, sample, end), ...(written ?? [])]
}

function notFound(what: string) {
  return new GitError(`${what} not found`, 404)
}

type Tree = Partial<Record<string, string>>
type Built = { info: CommitInfo; tree: Tree; parentTree: Tree }

const built = new Map<string, Array<Built>>()

function build(id: string): Array<Built> {
  const have = built.get(id)
  if (have) return have
  const commits = history(id)
  if (!commits) throw notFound(`repo ${id}`)
  const out: Array<Built> = []
  let tree: Tree = {}
  for (const c of commits) {
    const parentTree = tree
    tree = { ...tree }
    for (const [path, content] of Object.entries(c.files)) {
      if (content === null) delete tree[path]
      else tree[path] = content
    }
    const parent = out.at(-1)?.info.sha
    const sha = createHash('sha1')
      .update(`${id}${parent}${c.message}${c.date}`)
      .digest('hex')
    const email = authorEmail(c.author)
    out.push({
      tree,
      parentTree,
      info: {
        sha,
        parentShas: parent ? [parent] : [],
        message: c.message,
        authorName: c.author,
        authorEmail: email,
        committerName: c.author,
        committerEmail: email,
        date: new Date(c.date),
      },
    })
  }
  built.set(id, out)
  return out
}

/**
 * What was written to a fake repository after its sample history: branches
 * other than main, commits made with `commitFiles`, and where main points.
 */
type Written = {
  branches: Map<string, string>
  commits: Map<string, Built>
  /** A fork's sample history is its source's. */
  base?: string
}
export type FakeWrites = Map<string, Written>
const sharedWrites: FakeWrites = new Map()

function writtenOf(ws: FakeWrites, id: string): Written {
  let w = ws.get(id)
  if (!w) {
    const tip = build(id).at(-1)
    w = {
      branches: new Map(tip ? [['main', tip.info.sha]] : []),
      commits: new Map(),
    }
    ws.set(id, w)
  }
  return w
}

function bySha(ws: FakeWrites, id: string, sha: string): Built | undefined {
  const w = writtenOf(ws, id)
  return (
    w.commits.get(sha) ?? build(w.base ?? id).find((c) => c.info.sha === sha)
  )
}

/** Copy one fake repository into a new one, as a fork does. */
export function copyFakeRepo(ws: FakeWrites, from: string, to: string) {
  // An empty repository copies as an empty one.
  if (!ws.has(from) && !history(from)) return
  const w = writtenOf(ws, from)
  ws.set(to, {
    branches: new Map(w.branches),
    commits: new Map(w.commits),
    base: w.base ?? from,
  })
}

function resolve(ws: FakeWrites, id: string, ref?: string): Built {
  const w = writtenOf(ws, id)
  const commits = build(w.base ?? id)
  const branch = w.branches.get(ref ?? 'main')
  const found =
    (branch ? bySha(ws, id, branch) : undefined) ??
    (ref
      ? (commits.find((c) => c.info.sha.startsWith(ref)) ??
        [...w.commits.values()].find((c) => c.info.sha.startsWith(ref)))
      : undefined)
  if (!found) throw notFound(`ref ${ref}`)
  return found
}

/** First-parent history from `tip`, newest first. */
function lineOf(ws: FakeWrites, id: string, tip: Built): Array<Built> {
  const out: Array<Built> = []
  let at: Built | undefined = tip
  while (at) {
    out.push(at)
    const parent: string | undefined = at.info.parentShas[0]
    at = parent ? bySha(ws, id, parent) : undefined
  }
  return out
}

function fileDiff(
  path: string,
  before: string | undefined,
  after: string | undefined,
): FileDiff {
  const p = structuredPatch(
    `a/${path}`,
    `b/${path}`,
    before ?? '',
    after ?? '',
    '',
    '',
    { context: 3 },
  )
  let additions = 0
  let deletions = 0
  const hunks = p.hunks.map((h) => {
    for (const l of h.lines) {
      if (l[0] === '+') additions++
      else if (l[0] === '-') deletions++
    }
    return `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@\n${h.lines.join('\n')}\n`
  })
  const state =
    before === undefined
      ? 'added'
      : after === undefined
        ? 'deleted'
        : 'modified'
  const raw = [
    `diff --git a/${path} b/${path}\n`,
    state === 'added'
      ? 'new file mode 100644\n'
      : state === 'deleted'
        ? 'deleted file mode 100644\n'
        : '',
    `--- ${state === 'added' ? '/dev/null' : `a/${path}`}\n`,
    `+++ ${state === 'deleted' ? '/dev/null' : `b/${path}`}\n`,
    ...hunks,
  ].join('')
  return {
    path,
    state,
    raw,
    additions,
    deletions,
  }
}

const touches = (c: Built, path: string) => {
  const dir = `${path.replace(/\/+$/, '')}/`
  for (const p of new Set([
    ...Object.keys(c.parentTree),
    ...Object.keys(c.tree),
  ]))
    if ((p === path || p.startsWith(dir)) && c.parentTree[p] !== c.tree[p])
      return true
  return false
}

const linesOf = (text: string | undefined) => {
  if (text === undefined || text === '') return []
  const out = text.split('\n')
  if (out.at(-1) === '') out.pop()
  return out
}

function indexOfCommit(ws: FakeWrites, id: string, ref: string | undefined) {
  const commits = lineOf(ws, id, resolve(ws, id, ref)).reverse()
  return { commits, at: commits.length - 1 }
}

function blameLines(
  ws: FakeWrites,
  id: string,
  path: string,
  ref: string | undefined,
) {
  const { commits, at } = indexOfCommit(ws, id, ref)
  const text = commits[at].tree[path]
  if (text === undefined) throw notFound(`file ${path}`)
  let version = linesOf(text)
  let pos = version.map((_, k) => k)
  const owner: Array<number> = version.map(() => -1)
  for (let j = at; j >= 0; j--) {
    const before = linesOf(commits[j].parentTree[path])
    const next: Array<number> = []
    let vi = 0
    for (const ch of diffArrays(before, version)) {
      if (ch.added) {
        for (let k = 0; k < ch.count; k++) {
          if (pos[vi] >= 0) owner[pos[vi]] = j
          vi++
        }
      } else if (ch.removed) {
        for (let k = 0; k < ch.count; k++) next.push(-1)
      } else {
        for (let k = 0; k < ch.count; k++) next.push(pos[vi++])
      }
    }
    version = before
    pos = next
  }
  return { commits, at, owner, lines: linesOf(text) }
}

export function fakeRepo(id: string, ws: FakeWrites = sharedWrites): GitRepo {
  return {
    async listFiles(opts) {
      const { tree, info } = resolve(ws, id, opts?.ref)
      const paths = Object.keys(tree).sort()
      return {
        paths,
        ref: info.sha,
        hasMore: false,
      }
    },
    async getFileStream(opts) {
      const content = resolve(ws, id, opts.ref).tree[opts.path]
      return content === undefined
        ? new Response('not found', { status: 404 })
        : new Response(content)
    },
    async listCommits(opts) {
      const commits = lineOf(ws, id, resolve(ws, id, opts?.branch))
        .filter((c) => !opts?.path || touches(c, opts.path))
        .map((c) => c.info)
      return {
        commits: commits.slice(0, opts?.limit ?? commits.length),
        hasMore: false,
      }
    },
    async listRefs() {
      const w = writtenOf(ws, id)
      return {
        branches: [...w.branches]
          .map(([name, sha]) => ({ name, sha }))
          .sort((a, b) => (a.name < b.name ? -1 : 1)),
        tags: [],
      }
    },
    async resetBranch(o) {
      const w = writtenOf(ws, id)
      if (w.branches.get(o.branch) !== o.expected)
        throw new GitError(`${o.branch} moved.`, 409)
      w.branches.set(o.branch, o.sha)
    },
    async deleteBranch(o) {
      const w = writtenOf(ws, id)
      if (o.branch === 'main')
        throw new GitError('The default branch cannot be deleted.', 422)
      w.branches.delete(o.branch)
    },
    async commitFiles(o) {
      const w = writtenOf(ws, id)
      const from = w.branches.has(o.branch)
        ? resolve(ws, id, o.branch)
        : resolve(ws, id, o.base)
      const tree: Tree = { ...from.tree }
      for (const f of o.files) {
        if (f.content === null) delete tree[f.path]
        else tree[f.path] = f.content
      }
      const date = new Date()
      const sha = createHash('sha1')
        .update(
          `${id}${from.info.sha}${o.message}${JSON.stringify(o.files)}${w.commits.size}`,
        )
        .digest('hex')
      w.commits.set(sha, {
        tree,
        parentTree: from.tree,
        info: {
          sha,
          parentShas: [from.info.sha],
          message: o.message,
          authorName: o.author.name,
          authorEmail: o.author.email,
          committerName: o.author.name,
          committerEmail: o.author.email,
          date,
        },
      })
      w.branches.set(o.branch, sha)
      return sha
    },
    async getCommit(opts) {
      return { commit: resolve(ws, id, opts.sha).info }
    },
    async getCommitDiff(opts) {
      const { info, tree, parentTree: parent } = resolve(ws, id, opts.sha)
      const parentTree = opts.base ? resolve(ws, id, opts.base).tree : parent
      const paths = [
        ...new Set([...Object.keys(parentTree), ...Object.keys(tree)]),
      ].sort()
      const files = paths
        .filter((p) => parentTree[p] !== tree[p])
        .map((p) => fileDiff(p, parentTree[p], tree[p]))
      return {
        sha: info.sha,
        baseSha: opts.base
          ? resolve(ws, id, opts.base).info.sha
          : info.parentShas[0],
        files,
      }
    },
    async blame(opts): Promise<Blame> {
      const { commits, at, owner, lines } = blameLines(
        ws,
        id,
        opts.path,
        opts.ref,
      )
      return {
        ref: commits[at].info.sha,
        sha: commits[at].info.sha,
        path: opts.path,
        lines: lines.map((_, k) => {
          const info = commits[Math.max(owner[k], 0)].info
          return {
            line: k + 1,
            sha: info.sha,
            authorName: info.authorName,
            authorEmail: info.authorEmail,
            date: info.date,
            summary: info.message.split('\n')[0],
            originalPath: opts.path,
            originalLine: k + 1,
          }
        }),
      }
    },
    async compare(opts) {
      const head = resolve(ws, id, opts.head)
      const base = resolve(ws, id, opts.base)
      const ofBase = new Set(lineOf(ws, id, base).map((c) => c.info.sha))
      const split =
        lineOf(ws, id, head).find((c) => ofBase.has(c.info.sha)) ?? base
      const paths = [
        ...new Set([...Object.keys(split.tree), ...Object.keys(head.tree)]),
      ]
        .sort()
        .filter(
          (p) =>
            split.tree[p] !== head.tree[p] &&
            (!opts.paths?.length ||
              opts.paths.some((q) => p === q || p.startsWith(`${q}/`))),
        )
      return {
        sha: head.info.sha,
        baseSha: base.info.sha,
        mergeBaseSha: split.info.sha,
        files: paths.map((p) => fileDiff(p, split.tree[p], head.tree[p])),
      }
    },
  }
}

export const fakeReadCache = createReadCache()

/**
 * A fake git store of its own: what is written to it is not seen by any
 * other, so each test API starts from the sample history.
 */
export function fakeGitStore(): ((id: string) => GitRepo) & {
  copy: (from: string, to: string) => void
  setBranch: (from: string, to: string, branch: string, sha: string) => void
} {
  const ws: FakeWrites = new Map()
  const cache = createReadCache()
  return Object.assign(
    (id: string) => cache.wrap(id, guarded(fakeRepo(id, ws))),
    {
      copy: (from: string, to: string) => copyFakeRepo(ws, from, to),
      setBranch: (from: string, to: string, branch: string, sha: string) => {
        const src = writtenOf(ws, from)
        const dst = writtenOf(ws, to)
        for (const [k, c] of src.commits) dst.commits.set(k, c)
        dst.branches.set(branch, sha)
        cache.invalidate(to)
      },
    },
  )
}

export function getFakeGitRepo(id: string): GitRepo {
  return fakeReadCache.wrap(id, guarded(fakeRepo(id)))
}

export type FakeStore = {
  upstream: Upstream | null
  defaultBranch: string | null
  credential: { id: string; username: string; password: string } | null
  pulls: number
}

export class FakeStores implements GitStores {
  readonly stores = new Map<string, FakeStore>()
  private failures = new Map<string, { status: number; code: string }>()
  private seq = 0

  failNext(what: string, status: number, problem: string) {
    this.failures.set(what, { status, code: problem })
  }

  private check(what: string) {
    const f = this.failures.get(what)
    if (!f) return
    this.failures.delete(what)
    throw Object.assign(new Error(`${f.status} ${f.code}`), f)
  }

  private need(storeId: string) {
    const s = this.stores.get(storeId)
    if (!s)
      throw Object.assign(new Error('404 repository_not_found'), {
        status: 404,
        code: 'repository_not_found',
      })
    return s
  }

  async provision(storeId: string, opts?: ProvisionOptions) {
    this.check('provision')
    const had = this.stores.get(storeId)
    const upstream = opts?.upstream ?? null
    if (had) {
      const same =
        !upstream ||
        !had.upstream ||
        JSON.stringify(had.upstream) === JSON.stringify(upstream)
      if (!same)
        throw Object.assign(new Error('409 upstream_already_configured'), {
          status: 409,
          code: 'upstream_already_configured',
        })
      had.upstream ??= upstream
      return
    }
    this.stores.set(storeId, {
      upstream,
      defaultBranch: opts?.defaultBranch ?? null,
      credential: null,
      pulls: 0,
    })
  }

  async pull(storeId: string) {
    this.check('pull')
    const s = this.need(storeId)
    if (!s.upstream)
      throw Object.assign(new Error('412 no_upstream'), {
        status: 412,
        code: 'no_upstream',
      })
    s.pulls++
  }

  async detach(storeId: string) {
    this.check('detach')
    this.need(storeId).upstream = null
  }

  async relink(storeId: string, upstream: Upstream, defaultBranch: string) {
    this.check('relink')
    const s = this.need(storeId)
    s.upstream = upstream
    s.defaultBranch = defaultBranch
  }

  async setCredential(storeId: string, cred: GitCredential) {
    this.check('setCredential')
    const s = this.need(storeId)
    if (s.credential) throw new CredentialExists(storeId)
    s.credential = { id: `cred_${++this.seq}`, ...cred }
    return s.credential.id
  }

  async updateCredential(
    storeId: string,
    credentialId: string,
    cred: GitCredential,
  ) {
    this.check('updateCredential')
    const s = this.need(storeId)
    if (s.credential?.id !== credentialId)
      throw Object.assign(new Error('404 not_found'), {
        status: 404,
        code: 'not_found',
      })
    s.credential = { id: credentialId, ...cred }
  }

  async deleteCredential(storeId: string, credentialId: string) {
    this.check('deleteCredential')
    const s = this.stores.get(storeId)
    if (s?.credential?.id === credentialId) s.credential = null
  }
}
