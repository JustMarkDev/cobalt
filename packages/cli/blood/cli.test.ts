import { afterAll, describe, expect, test } from 'bun:test'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSampleApi } from '@cobaltforge/api'
import { sampleTokens } from '@cobaltforge/api/sample'

const blood = join(import.meta.dir, 'dist', 'cb')
const hosted = [
  process.execPath,
  '--no-env-file',
  join(import.meta.dir, '../../mcp/src/stdio.ts'),
]
const updating = process.env.CB_SPEC === 'update'
const built = existsSync(blood)
if (!built)
  console.warn(
    'cb is not built, so it is not tested. Run bun run --cwd packages/cli build:blood.',
  )

type Sent = {
  method: string
  path: string
  headers: Record<string, string | null>
  body: string
}
type Result = {
  code: number
  out: string
  err: string
  sent: Array<Sent>
}
type Options = {
  env?: Record<string, string>
  stdin?: string
  terminal?: boolean
}

const work = realpathSync(mkdtempSync(join(tmpdir(), 'cb-spec-')))
const closing: Array<() => void> = []
afterAll(() => {
  for (const close of closing) close()
  rmSync(work, { recursive: true, force: true })
})

const ownGit = {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_TERMINAL_PROMPT: '0',
}

const watched = [
  'accept',
  'authorization',
  'cb-tool',
  'cb-model',
  'content-type',
  'user-agent',
]

type Stand = (req: Request, url: URL) => Promise<Response | undefined>

let made = 0
function side(argv: Array<string>, stand?: Stand) {
  const home = join(work, String(made++).padStart(4, '0'))
  mkdirSync(join(home, 'repo'), { recursive: true })
  let api: ReturnType<typeof createSampleApi> | undefined
  let sent: Array<Sent> = []
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: async (req) => {
      const url = new URL(req.url)
      const git = url.pathname.includes('.git/')
      if (!git)
        sent.push({
          method: req.method,
          path: url.pathname + url.search,
          headers: Object.fromEntries(
            watched.map((h) => {
              const value = req.headers.get(h)
              const ours = h !== 'user-agent' || value?.startsWith('cb-')
              return [h, ours ? value : '<client>']
            }),
          ),
          body:
            req.headers.get('content-type') === 'application/gzip'
              ? '<archive>'
              : Buffer.from(await req.clone().arrayBuffer()).toString('latin1'),
        })
      const stood = await stand?.(req, url)
      if (stood) return stood
      api ??= createSampleApi({
        mount: '/v1',
        base: `${url.origin}/v1`,
        ephemeralSecrets: true,
      })
      return api.fetch(req)
    },
  })
  closing.push(() => void server.stop(true))
  const base = `http://127.0.0.1:${server.port}/v1`
  const plain = (s: string) =>
    s
      .replaceAll(home, '<home>')
      .replaceAll(`127.0.0.1:${server.port}`, '<server>')
      .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, '<time>')
      .replace(/\b([a-z]{2,8})_[0-9a-z]{16,}\b/g, '$1_<id>')
      .replace(/exp=\d+&sig=[^&"\s]+/g, 'exp=<exp>&sig=<sig>')
      .replace(/("request_id": ?)"[^"]*"/g, '$1"<id>"')
      .replace(/cbr_(?!runner)[\w-]{16,}/g, 'cbr_<token>')
      .replace(/("duration_ms": ?)\d+/g, '$1<ms>')
      .replace(/(\\?"sha\\?": ?\\?")[0-9a-f]{40}/g, '$1<sha>')
      .replace(/(\\?"tree\\?": ?\\?")[0-9a-f]{7}(?=\\?")/g, '$1<sha>')
      .replace(/cobalt-action-[0-9a-z]+/g, 'cobalt-action-<hash>')
      .replaceAll('\x1b[0m\x1b[31m', '')
      .replaceAll('\x1b[0m\r', '\r')
      .replace(/(cobalt\/[a-z0-9-]+)-[0-9a-z]{8}\b/g, '$1-<when>')
      .replace(/\bcb-[0-9a-f]{8}-[0-9a-f]{4}\b/g, '<session>')
  const cleaned = () =>
    sent.map((s) => ({ ...s, path: plain(s.path), body: plain(s.body) }))
  const envFor = (extra: Record<string, string>) => ({
    ...ownGit,
    PATH: process.env.PATH ?? '',
    HOME: home,
    CB_API: base,
    CB_TOKEN: sampleTokens.dana,
    CB_CONFIG_DIR: join(home, 'config'),
    ...extra,
  })
  return {
    home,
    base,
    plain,
    async talk(messages: Array<object>, given: Record<string, string>) {
      sent = []
      const p = Bun.spawn([...argv, 'mcp'], {
        cwd: join(home, 'repo'),
        env: envFor(given),
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'pipe',
      })
      const lines = p.stdout.pipeThrough(new TextDecoderStream()).getReader()
      const answers: Array<unknown> = []
      let buffer = ''
      for (const m of messages) {
        void p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`)
        void p.stdin.flush()
        if (!('id' in m)) continue
        while (!buffer.includes('\n')) {
          const { done, value } = await lines.read()
          if (done)
            throw new Error(`${argv.join(' ')} closed: ${JSON.stringify(m)}`)
          buffer += value
        }
        const end = buffer.indexOf('\n')
        answers.push(JSON.parse(plain(buffer.slice(0, end))))
        buffer = buffer.slice(end + 1)
      }
      void p.stdin.end()
      return { code: await p.exited, answers, sent: cleaned() }
    },
    async run(args: Array<string>, o: Options): Promise<Result> {
      sent = []
      const env = envFor(o.env ?? {})
      const cwd = join(home, 'repo')
      let shown = ''
      if (o.terminal) {
        const p = Bun.spawn([...argv, ...args], {
          cwd,
          env: { ...env, TERM: 'xterm' },
          terminal: {
            cols: 400,
            rows: 50,
            data: (_t, data) => {
              shown += Buffer.from(data).toString('utf8')
            },
          },
        })
        const code = await p.exited
        await Bun.sleep(20)
        return { code, out: plain(shown), err: '', sent }
      }
      const p = Bun.spawn([...argv, ...args], {
        cwd,
        env,
        stdin: new TextEncoder().encode(o.stdin ?? ''),
        stdout: 'pipe',
        stderr: 'pipe',
      })
      const [out, err, code] = await Promise.all([
        new Response(p.stdout).text(),
        new Response(p.stderr).text(),
        p.exited,
      ])
      return {
        code,
        out: plain(out),
        err: plain(err),
        sent: cleaned(),
      }
    },
  }
}

type Kept = Omit<Result, 'code'> & { args: Array<string>; code: number }

function asked(name: string, stand?: () => Stand) {
  const cb = side([blood], stand?.())
  const file = join(
    import.meta.dir,
    'spec',
    `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`,
  )
  const got: { runs: Array<Kept>; files: Record<string, string> } = {
    runs: [],
    files: {},
  }
  return {
    cb,
    home: cb.home,
    async run(args: Array<string>, o: Options = {}) {
      const r = await cb.run(args, o)
      r.sent.sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)))
      got.runs.push({ args, ...r })
      return r
    },
    keep(label: string, text: string) {
      got.files[label] = text
    },
    settle(portable: boolean) {
      if (updating)
        return writeFileSync(file, `${JSON.stringify(got, null, 1)}\n`)
      if (portable || process.platform === 'darwin')
        expect(got).toEqual(JSON.parse(readFileSync(file, 'utf8')))
    },
  }
}

const scenario = (
  name: string,
  steps: (p: ReturnType<typeof asked>) => Promise<unknown>,
  stand?: () => Stand,
  { portable = true }: { portable?: boolean } = {},
) =>
  test.skipIf(!built).concurrent(
    name,
    async () => {
      const p = asked(name, stand)
      await steps(p)
      p.settle(portable)
    },
    20_000,
  )

const talks = (
  name: string,
  steps: (
    same: (
      messages: Array<object>,
      env?: Record<string, string>,
    ) => Promise<void>,
  ) => Promise<unknown>,
) =>
  test.skipIf(!built).concurrent(
    name,
    async () => {
      const [ours, theirs] = [side([blood]), side(hosted)]
      await steps(async (messages, env = {}) => {
        const [a, b] = await Promise.all([
          ours.talk(messages, env),
          theirs.talk(messages, env),
        ])
        expect(a).toEqual(b)
      })
    },
    20_000,
  )

const each = (name: string, list: Array<string>, o: Options = {}) =>
  scenario(name, async (p) => {
    for (const line of list) await p.run(line.split(' '), o)
  })

const sh = (script: string, cwd: string) => {
  const r = Bun.spawnSync(['sh', '-ec', script], {
    cwd,
    env: {
      ...ownGit,
      PATH: process.env.PATH ?? '',
      HOME: work,
      GIT_AUTHOR_NAME: 'Dana',
      GIT_AUTHOR_EMAIL: 'dana@example.com',
      GIT_AUTHOR_DATE: '2026-01-02T03:04:05Z',
      GIT_COMMITTER_NAME: 'Dana',
      GIT_COMMITTER_EMAIL: 'dana@example.com',
      GIT_COMMITTER_DATE: '2026-01-02T03:04:05Z',
    },
  })
  if (r.exitCode !== 0) throw new Error(r.stderr.toString())
  return r.stdout.toString().trim()
}

const ci = `on: push
env:
  LEVEL: top
  WHO: \${{ github.repository_owner }}
jobs:
  build:
    name: Build
    strategy:
      matrix:
        os: [mac, linux]
        node: [20, 22.10]
    env: { LEVEL: 'job \${{ matrix.node }}' }
    steps:
      - uses: actions/checkout@v5
      - name: Values
        id: values
        run: |
          echo "made=\${{ matrix.os }}-$LEVEL-$WHO" >> "$GITHUB_OUTPUT"
          echo "NEXT=from the first" >> "$GITHUB_ENV"
          echo "::warning file=a.ts,line=1::careful"
          echo "::add-mask::x"
          echo "the key is $KEY"
          mkdir -p "$RUNNER_TEMP/tools"
          printf '#!/bin/sh\\necho the tool ran\\n' > "$RUNNER_TEMP/tools/a-tool"
          chmod +x "$RUNNER_TEMP/tools/a-tool"
          echo "$RUNNER_TEMP/tools" >> "$GITHUB_PATH"
          env | grep -E '^(GITHUB_|RUNNER_|CI=|CB_)' | sort
        env: { KEY: '\${{ secrets.KEY }}' }
      - run: echo "$NEXT / \${{ steps.values.outputs.made }}" >&2; sleep 0.2; pwd
        working-directory: sub
        if: github.ref == 'refs/heads/main' && matrix.node >= 22
      - run: exit 3
        continue-on-error: true
      - run: echo never
        if: failure()
      - uses: ./act
        with: { greeting: '\${{ env.NEXT }}' }
        id: composite
      - run: a-tool; echo "\${{ toJSON(matrix) }} \${{ steps.composite.outputs.said }} \${{ steps.composite.outputs.inner }} \${{ job.status }}"
        shell: sh
      - uses: actions/upload-artifact@v4
        with: { name: one, path: sub/kept.txt, retention-days: 3 }
      - uses: actions/upload-artifact@v4
        with: { name: 'two of them', path: "sub/kept.txt\\nact" }
      - uses: actions/upload-artifact@v4
        with: { path: nothing, if-no-files-found: ignore }
      - uses: actions/upload-artifact@v4
        with: { path: nothing }
      - run: echo after
      - run: echo "failed \${{ job.status }}"
        if: always()
      - uses: docker://busybox:1
        with: { args: 'echo hi' }
        if: always()
      - uses: ./boxed
        with: { who: dana }
        if: always()
      - uses: ./node
        if: always()
      - uses: ./odd
        if: always()
      - uses: ./missing
        if: always()
      - run: no-such-program
        if: always()
      - name: nothing
        if: always()
  shared:
    name: Shared
    uses: ./.github/workflows/shared.yml
    with: { channel: beta }
`
const shared = `on:
  workflow_call:
    inputs:
      channel: { type: string, default: stable }
      dry: { type: boolean, default: true }
jobs:
  publish:
    steps:
      - run: echo "\${{ inputs.channel }} \${{ inputs.dry }} \${{ inputs.extra }} \${{ github.event_name }}"
`

let origin: { root: string; main: string; topic: string } | undefined
function host() {
  if (origin) return origin
  const tree = join(work, 'tree')
  const root = join(work, 'hosted')
  for (const d of ['.github/workflows', 'sub', 'act', 'boxed', 'node', 'odd'])
    mkdirSync(join(tree, d), { recursive: true })
  const files: Record<string, string> = {
    '.github/workflows/ci.yml': ci,
    '.github/workflows/shared.yml': shared,
    'sub/kept.txt': 'kept\n',
    'act/action.yml': `inputs:
  greeting: { default: ciao }
  mark: { default: '!' }
outputs:
  said: { value: 'said \${{ inputs.greeting }}\${{ inputs.mark }}' }
  inner: { value: 'from inside \${{ steps.word.outputs.word }}' }
runs:
  using: composite
  steps:
    - id: word
      run: echo word=ciao >> "$GITHUB_OUTPUT"
      shell: bash
    - run: echo "\${{ inputs.greeting }}\${{ inputs.mark }} $NEXT"
      shell: bash
    - run: echo no
      shell: bash
      if: inputs.mark == '?'
`,
    'boxed/action.yml': `inputs:
  who: { default: world }
runs:
  using: docker
  image: Dockerfile
  env: { TOLD: '\${{ inputs.who }}' }
  args: [hello, '\${{ inputs.who }}']
`,
    'boxed/Dockerfile': 'FROM scratch\n',
    'node/action.yml': `inputs:
  a word: { default: x }
runs: { using: node20, main: index.js }
`,
    'node/index.js':
      'console.log(process.env["INPUT_A_WORD"], process.env.GITHUB_ACTION_PATH)\n',
    'odd/action.yml': 'runs: { using: wasm }\n',
  }
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(tree, name), text)
  sh('git init -q -b main; git add -A; git commit -qm first', tree)
  const main = sh('git rev-parse HEAD', tree)
  sh(
    'git checkout -qb topic; echo more >> sub/kept.txt; git commit -qam second; git checkout -q main',
    tree,
  )
  const topic = sh('git rev-parse topic', tree)
  mkdirSync(join(root, 'dana'), { recursive: true })
  const bare = join(root, 'dana', 'gitfs.git')
  sh(`git clone -q --bare . '${bare}'`, tree)
  sh('git repack -adq; git update-server-info', bare)
  origin = { root, main, topic }
  return origin
}

const runnerToken = 'cbr_runner_token_value_0001'
const files = async (req: Request, url: URL) => {
  if (!url.pathname.includes('.git/')) return undefined
  const login = `Basic ${btoa(`runner:${runnerToken}`)}`
  if (req.headers.get('authorization') !== login)
    return new Response('who?', {
      status: 401,
      headers: { 'www-authenticate': 'Basic realm="git"' },
    })
  const file = Bun.file(join(host().root, decodeURIComponent(url.pathname)))
  return (await file.exists())
    ? new Response(file, { headers: { 'content-type': 'text/plain' } })
    : new Response('no', { status: 404 })
}

const working =
  (jobs: Array<object>, more: Record<string, unknown> = {}) =>
  (): Stand => {
    const queue = [...jobs]
    return async (req, url) => {
      const at = url.pathname.replace('/v1', '')
      const git = await files(req, url)
      if (git) return git
      if (at === '/runners/heartbeat')
        return Response.json({ name: 'mac-mini', labels: ['macos', 't3'] })
      if (at === '/runners/claim') {
        const job = queue.shift()
        return job ? Response.json(job) : new Response(null, { status: 204 })
      }
      if (at === '/runners/report') return Response.json({ ok: true })
      if (at.endsWith('/git/blob')) {
        const ref = url.searchParams.get('ref')
        const path = url.searchParams.get('path')
        const r = Bun.spawnSync(['git', 'show', `${ref}:${path}`], {
          cwd: join(host().root, 'dana', 'gitfs.git'),
        })
        return r.exitCode === 0
          ? Response.json({
              content: r.stdout.toString('base64'),
              encoding: 'base64',
            })
          : Response.json({ detail: 'No such file.' }, { status: 404 })
      }
      if (at.includes('/artifacts/'))
        return Response.json({
          size: 1234567,
          expires_at: '2026-02-03T00:00:00Z',
        })
      if (at in more) return Response.json(more[at])
      return undefined
    }
  }

const aJob = (name: string, steps: number, more: object = {}) => ({
  run: 7,
  job: 2,
  name,
  workflow: 'CI',
  file: '.github/workflows/ci.yml',
  branch: 'main',
  sha: host().main,
  steps: Array.from({ length: steps }, (_, i) => ({
    number: i + 1,
    name: `step ${i + 1}`,
  })),
  url: 'https://forge.example.com/v1/repos/dana/gitfs/pipelines/7',
  ...more,
})

const standIns = (scripts: Record<string, string>) => {
  const bin = mkdtempSync(join(work, 'bin-'))
  for (const [name, script] of Object.entries(scripts)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${script}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  return `${bin}:${process.env.PATH}`
}

const R = '-R dana/gitfs'

describe('cb does what its specification says', () => {
  each('help and texts', [
    '',
    '--version',
    'version',
    'help',
    'help change',
    'change --help',
    'help nothing',
    'commands',
    'skill',
    'completion bash',
    'completion zsh',
    'completion fish',
    'completion tcsh',
    'chnage',
    'frobnicate',
  ])
  each('repositories', [
    `repo view ${R}`,
    `repo view -R dana/missing`,
    'repo view -R nonsense',
    'repo view',
    'repo list',
    'repo list --all',
    'repo list -A nobody',
    'repo create',
    'repo create notes --dry-run',
    'repo create dana/notes --private --description hello',
    'repo create dana/notes --private',
    'repo clone dana/gitfs',
    'repo clone',
    'repo frob',
  ])
  each('changes', [
    `change list ${R}`,
    `change list --all ${R}`,
    `change view 216 ${R}`,
    `change view #216 ${R}`,
    `change view 99999 ${R}`,
    `change view ${R}`,
    `change timeline 216 ${R}`,
    `change guide 216 ${R}`,
    `change guide 216 --set nope ${R}`,
    `change presence 216 ${R}`,
    `change conflicts 216 ${R}`,
    `change checkout 216 ${R}`,
    `change impact 215 ${R}`,
    `change impact 215 --touches dependencies -n ${R}`,
    `change impact 215 --touches dependencies --checks test ${R}`,
    `change impact 215 --checks none ${R}`,
    `change impact 215 --touches network ${R}`,
    `change create --branch y --title t --touches none ${R}`,
    `change land 216 ${R}`,
    `change land 216 -n ${R}`,
    `change ready 216 -n ${R}`,
    `change create --branch x --title t --addresses a,b -n ${R}`,
    `change create ${R}`,
    `change frob 216 ${R}`,
    `policy check 216 ${R}`,
    `policy explain --change 216 ${R}`,
    `policy check ${R}`,
    `policy frob 216 ${R}`,
  ])
  each('issues', [
    `issue list ${R}`,
    `issue list --state all ${R}`,
    `issue view 4 ${R}`,
    `issue view nope ${R}`,
    `issue timeline 4 ${R}`,
    `issue create --title Tides --label bug,docs --body high ${R}`,
    `issue create --title Tides ${R}`,
    `issue create ${R}`,
    `issue close 4 -n ${R}`,
    `issue close 4 ${R}`,
    `issue attach 4 missing.png ${R}`,
    `issue attach 4 notes.txt ${R}`,
    `issue attach 4 ${R}`,
    `issue presence 4 --here --path README.md ${R}`,
  ])
  each('mirrors, imports and pipelines', [
    `mirror list ${R}`,
    `mirror add ${R}`,
    `mirror add codeberg dana/copy ${R}`,
    `mirror add codeberg dana/copy ${R}`,
    `mirror sync ${R}`,
    `mirror sync nope ${R}`,
    `mirror remove nope ${R}`,
    'import',
    'import list',
    'import connections',
    'import gitea dana/notes',
    'import gitlab dana/notes',
    'import https://example.com/a/b',
    'import github dana/fresh --github-access gho_x -n',
    'import batch gitlab',
    `pipeline resume ${R}`,
    `pipeline resume 1839 --step 3 --status maybe ${R}`,
    `pipeline resume 1839 --step 3 ${R}`,
    `pipeline wait 1839 --step 3 ${R}`,
    `pipeline wait 1839 --step 3 --reason why ${R}`,
  ])
  scenario(
    'a batch import that lost a repository',
    async (p) => {
      const batch =
        'import batch github dana/a dana/b --as dana --github-access gho_x'
      const r = await p.run(batch.split(' '))
      expect(r.code).toBe(1)
      await p.run(batch.split(' '), { terminal: true })
    },
    working([], {
      '/imports/batch': {
        id: 'imp_1',
        state: 'done',
        total: 2,
        done: 1,
        failed: 1,
        items: [
          { slug: 'dana/a', state: 'done', repo: 'dana/a' },
          { slug: 'dana/b', state: 'failed', error: 'It is empty.' },
        ],
      },
    }),
  )
  each('hand-offs', [
    `handoff 4 ${R}`,
    `handoff #216 --to boat ${R}`,
    `handoff 216 --provider codex --model gpt-5.5 --effort high --base next -n ${R}`,
    `handoff 216 --provider codex ${R}`,
    `handoff 4 --to moon ${R}`,
    `handoff 4 --to boat --start ${R}`,
    `handoff run:1839 ${R}`,
    `handoff run:9 ${R}`,
    `handoff 99999 ${R}`,
    `handoff dep:npm:left-pad ${R}`,
    `handoff conflicts:216 ${R}`,
    `handoff ${R}`,
  ])
  each('environment', [
    `env list ${R}`,
    `env ${R} --env production`,
    `env set ${R}`,
    `env set KEY ${R}`,
    `env set KEY value --env preview ${R}`,
    `env pull ${R}`,
    `env pull --plaintext -n ${R}`,
    `env pull --plaintext ${R}`,
    `env run ${R}`,
    `env run -n ${R} -- env`,
    `env run -n --env production ${R} -- env`,
    `env confirmations ${R}`,
    `env frob ${R}`,
  ])
  scenario(
    'environment values into git, a command and a file',
    async (p) => {
      const left = (home: string) => {
        const r = join(home, 'repo')
        const shown = Bun.spawnSync(
          [
            'sh',
            '-c',
            'git status --porcelain; cat .env.schema; tail -n +7 .git/info/exclude; ls -l .git/hooks/pre-commit .env.local | cut -c1-10; cat .git/hooks/pre-commit',
          ],
          { cwd: r },
        )
        return shown.stdout.toString()
      }
      {
        const home = p.home
        const r = join(home, 'repo')
        sh('git init -q -b main', r)
        await Bun.write(
          join(r, '.env'),
          'STRIPE_KEY=sk_test_abcdef123 # note\nexport QUOTED="two\\nlines"\nEMPTY=\nPIN=42\n',
        )
        await Bun.write(
          join(r, '.env.production.local'),
          "STRIPE_KEY='sk_live_abcdef123'\nPIN=43\n",
        )
        await Bun.write(join(r, '.env.example'), 'STRIPE_KEY=\n')
        await Bun.write(join(r, '.env.schema'), '# ---\nPIN=\n')
        sh('git add -f .env', r)
      }
      await p.run([
        'env',
        'commit',
        '-n',
        '.env',
        '.env.production.local',
        '-R',
        'dana/gitfs',
      ])
      await p.run(['env', 'commit', '--staged', '-R', 'dana/gitfs'])
      await p.run(['env', 'commit', '--staged', '-R', 'dana/gitfs'])
      await p.run([
        'env',
        'commit',
        '.env',
        '.env.production.local',
        '-R',
        'dana/gitfs',
      ])
      await p.run(['env', 'commit', 'nothing.txt', '-R', 'dana/gitfs'])
      await p.run(['env', 'hook', 'install', '-R', 'dana/gitfs'])
      await p.run(['env', 'hook', 'install', '-R', 'dana/gitfs'])
      await p.run(['env', 'set', 'TOKEN', '-', '-R', 'dana/gitfs'], {
        stdin: 'a/b "c" é\n',
      })
      await p.run(['env', 'list', '-R', 'dana/gitfs'], { terminal: true })
      await p.run(['env', 'pull', '--plaintext', '-R', 'dana/gitfs'])
      p.keep('repo', left(p.home))
      await Bun.write(join(p.home, 'repo', '.env'), 'NOT_SET=from a file\n')
      await p.run([
        'env',
        'run',
        '--no-validate',
        '-R',
        'dana/gitfs',
        '--',
        'sh',
        '-c',
        'echo "$STRIPE_KEY $PIN 142 $QUOTED"; printf %s "$TOKEN" | base64 >&2; exit 3',
      ])
      await p.run(
        [
          'env',
          'run',
          '--no-validate',
          '--only',
          'PIN',
          '-R',
          'dana/gitfs',
          '--',
          'sh',
          '-c',
          'echo "[$PIN] $STRIPE_KEY [$NOT_SET]"',
        ],
        { terminal: true },
      )
      await p.run([
        'env',
        'run',
        '--no-validate',
        '-R',
        'dana/gitfs',
        '--',
        'no-such-program',
      ])
      await p.run(['env', 'hook', 'uninstall', '-R', 'dana/gitfs'])
      await Bun.write(join(p.home, 'repo', '.git/hooks/pre-commit'), 'true\n')
      await p.run(['env', 'hook', 'install', '-R', 'dana/gitfs'])
    },
    undefined,
    { portable: false },
  )
  each('accounts, config and context', [
    'account',
    'account list',
    'account switch',
    'account switch nobody',
    'account switch northwind -n',
    'account switch northwind',
    'account',
    'account switch dana',
    'account frob',
    'config',
    'config path',
    'config get handoff.to',
    'config get nope',
    'config set handoff.to boat',
    'config get handoff.to',
    'config set handoff.to',
    'config frob host',
    `context ${R}`,
    'auth status',
    'auth logout',
    'auth frob',
    'profile view',
    'profile view nobody',
    'profile history',
    'profile edit',
    'profile frob',
  ])
  const hello = (name: string, protocolVersion = '2025-06-18') => [
    {
      id: 0,
      method: 'initialize',
      params: {
        protocolVersion,
        capabilities: {},
        clientInfo: { name, version: '1' },
      },
    },
    { method: 'notifications/initialized' },
  ]
  let next = 1
  const call = (name: string, args?: object) => ({
    id: next++,
    method: 'tools/call',
    params: { name, arguments: args },
  })
  const repo = 'dana/gitfs'
  talks('MCP: the protocol and the texts', async (same) => {
    await same([
      ...hello('a client'),
      { id: 1, method: 'ping' },
      { id: 'two', method: 'tools/list' },
      { id: 3, method: 'resources/list' },
      { id: 4, method: 'resources/templates/list' },
      { id: 5, method: 'resources/read', params: { uri: 'cb://skill' } },
      { id: 6, method: 'resources/read', params: { uri: 'cb://commands' } },
      { id: 7, method: 'resources/read', params: { uri: 'cb://nope' } },
      { id: 8, method: 'prompts/list' },
      { id: 9, method: 'server/discover' },
      call('nope', {}),
      call('get_change', {}),
      call('get_change', { id: 216 }),
      call('get_timeline', { id: '1', kind: 'x', limit: 0.5 }),
      call('get_timeline', { id: '1', kind: 'change', limit: 500 }),
      call('get_timeline', { id: '1', kind: 'change', limit: 0 }),
      call('close_issue', { number: 1.5 }),
      call('create_issue', { title: null, labels: 'a' }),
      call('write_change_guide', {
        id: '1',
        summary: 's',
        order: [{ path: 'a', risk: 'huge' }, 3],
      }),
      call('call_operation', { id: 'a', params: { x: [1] }, dry_run: 'yes' }),
    ])
    await same(hello('old', '1999-01-01'))
  })
  talks('MCP: the tools', async (same) => {
    const order = [
      { why: 'Where it starts.', path: 'src/lock.ts', risk: 'high', more: 1 },
    ]
    await same([
      ...hello('an agent (v2)'),
      call('list_accounts'),
      call('get_context', { repo }),
      call('get_context', {}),
      call('list_changes', { repo, all: true }),
      call('get_change', { repo, id: '216' }),
      call('get_change', { repo, id: '#216' }),
      call('get_change', { repo, id: '9999' }),
      call('get_timeline', { repo, kind: 'change', id: '216' }),
      call('get_timeline', { repo, kind: 'change', id: '216', limit: 2 }),
      call('get_timeline', {
        repo,
        kind: 'issue',
        id: '4',
        limit: 1,
        before: 1,
      }),
      call('get_presence', { repo, kind: 'change', id: '216' }),
      call('write_change_guide', {
        repo,
        id: '216',
        summary: 'It "locks".',
        order,
      }),
      call('change_impact', { repo, id: '215' }),
      call('change_impact', { repo, id: '215', touches: ['dependencies'] }),
      call('change_impact', { repo, id: '215', touches: [], checks: [] }),
      call('change_impact', { repo, id: '215', touches: ['network'] }),
      call('create_change', {
        repo,
        branch: 'typed',
        title: 't',
        touches: [],
        checks: ['test'],
      }),
      call('land_change', { repo, id: '216', dry_run: true }),
      call('land_change', { repo, id: '216' }),
      call('check_policy', { repo, change: '216' }),
      call('check_policy', { repo, change: '9999' }),
      call('list_issues', { repo, state: 'all' }),
      call('create_issue', {
        repo,
        title: 'Tides — é',
        labels: ['bug', 'docs'],
      }),
      call('create_issue', { repo, title: 'Tides — é', dry_run: true }),
      call('close_issue', { repo, number: 4, dry_run: true }),
      call('create_change', {
        repo,
        branch: 'next',
        title: 't',
        draft: true,
        base: 'main',
        addresses: ['cmt_1', 'cmt_2'],
        dry_run: true,
      }),
      call('list_env', { repo, env: 'production' }),
      call('list_env_confirmations', { repo }),
      call('list_mirrors', { repo }),
      call('sync_mirror', { repo, id: 'nope' }),
      call('import_repository', {
        host: 'gitlab',
        slug: 'dana/fresh',
        as: 'other',
        private: true,
        dry_run: true,
      }),
      call('hand_off', { repo, subject: '4', to: 'boat' }),
    ])
  })
  talks('MCP: every operation', async (same) => {
    const found = [
      { query: 'label delete' },
      { query: 'webhook', safety: 'destructive', limit: 3 },
      { query: 'issues', limit: 100 },
      {},
      { id: 'issues.nope' },
    ]
    const spec = (await createSampleApi({
      mount: '/v1',
      base: 'http://x/v1',
      ephemeralSecrets: true,
    })
      .fetch(new Request('http://x/v1/openapi.json'))
      .then((r) => r.json())) as {
      paths: Record<string, Record<string, { operationId: string }>>
    }
    const ids = Object.values(spec.paths)
      .flatMap((x) => Object.values(x))
      .map((o) => o.operationId)
    expect(ids.length).toBeGreaterThan(200)
    const [owner, name] = repo.split('/')
    await same(
      [
        ...hello('named by the client'),
        ...found.map((f) => call('search_operations', f)),
        ...ids.map((id) => call('search_operations', { id })),
        ...ids.map((id) => call('call_operation', { id, dry_run: true })),
        ...ids.map((id) => call('call_operation', { id, params: { q: true } })),
        call('call_operation', { id: 'nope' }),
        call('call_operation', {
          id: 'issues.list',
          params: { owner, repo: name, state: 'all' },
        }),
        call('call_operation', {
          id: 'issues.list',
          params: { owner, repo: name, nope: 1 },
        }),
        call('call_operation', {
          id: 'issues.list',
          params: { owner, repo: name },
          body: {},
        }),
        call('call_operation', {
          id: 'issues.create',
          params: { owner, repo: name },
          body: { title: 'From an operation' },
          dry_run: true,
        }),
        call('call_operation', {
          id: 'issues.create',
          params: { owner, repo: name },
          body: { title: 'From an operation', body: 'a "b" \\ é' },
        }),
      ],
      { CB_TOOL: 'pinned' },
    )
  })
  scenario('files in and out', async (p) => {
    {
      const home = p.home
      await Bun.write(
        join(home, 'repo', 'shot.png'),
        new Uint8Array([137, 80, 78, 71, 0, 255]),
      )
      await Bun.write(join(home, 'repo', 'profile.md'), '# Dana\n')
      await Bun.write(
        join(home, 'repo', 'body.md'),
        'Tab\there "quoted" \\ é😀\n',
      )
    }
    await p.run([
      'issue',
      'attach',
      '4',
      'shot.png',
      '-R',
      'dana/gitfs',
      '--caption',
      'On an empty repo',
    ])
    await p.run([
      'issue',
      'create',
      '--title',
      'With a body',
      '--body-file',
      'body.md',
      '-R',
      'dana/gitfs',
    ])
    await p.run(
      [
        'issue',
        'create',
        '--title',
        'From stdin',
        '--body-file',
        '-',
        '-R',
        'dana/gitfs',
      ],
      { stdin: 'line 1\nline 2\n' },
    )
    await p.run([
      'issue',
      'create',
      '--title',
      'Shot',
      '--screenshot',
      'shot.png',
      '-R',
      'dana/gitfs',
    ])
    await p.run(['profile', 'edit', '--file', 'profile.md'])
    await p.run(['profile', 'edit', '--file', '-', '--dry-run'], {
      stdin: '![x](javascript:alert(1))\n',
    })
    await p.run(['skill', 'install'])
    await p.run(['skill', 'install'])
    await p.run(['skill', 'install', '--target', 'agents'])
    await p.run(['skill', 'install', '--target', 'nowhere'])
    p.keep('AGENTS.md', readFileSync(join(p.home, 'repo/AGENTS.md'), 'utf8'))
  })
  each(
    'as text in a terminal',
    [
      '',
      '--no-color',
      `repo view ${R}`,
      'repo list',
      `change list ${R}`,
      `change view 216 ${R}`,
      `change impact 215 ${R}`,
      `change timeline 216 ${R}`,
      `change conflicts 216 ${R}`,
      `change land 216 ${R}`,
      `issue list ${R}`,
      `issue timeline 4 ${R}`,
      `mirror list ${R}`,
      `policy check 216 ${R}`,
      'account',
      'account list',
      'config',
      'profile history',
      'auth status',
      'frobnicate',
    ],
    { terminal: true },
  )
  each(
    'without a login',
    ['repo list', 'auth status', `change view 216 ${R}`],
    {
      env: { CB_TOKEN: '' },
    },
  )
  each(
    'with a token of few scopes',
    [`change view 216 ${R}`, `issue list ${R}`, 'auth status'],
    {
      env: {
        CB_TOKEN: sampleTokens.issuesOnly,
        CB_MODEL: 'some-model',
        CB_TOOL: 'some-tool',
      },
    },
  )

  const start = ['runner', 'start', '--once', '--workdir', '../work']
  const asRunner = { CB_RUNNER_TOKEN: runnerToken }
  scenario('runners: register, list, revoke, start', async (p) => {
    await p.run(['runner', 'list'])
    await p.run(['runner', 'register'])
    await p.run([
      'runner',
      'register',
      'mini',
      '--labels',
      'macos, arm64',
      '--repos',
      'dana/gitfs',
      '--concurrency',
      '2',
      '-n',
    ])
    await p.run(['runner', 'register', 'mini', '--labels', 'macos,arm64'])
    await p.run(['runner', 'register', 'far', '--provider', 'nowhere'], {
      terminal: true,
    })
    await p.run(['runner', 'list'], { terminal: true })
    await p.run(['runner', 'revoke'])
    await p.run(['runner', 'revoke', 'rnr_nope'])
    await p.run(['runner', 'frob'])
    await p.run(['runner', 'start', '--once'])
    await p.run(['runner', 'start', '--once'], { env: asRunner })
  })
  const boxes = () =>
    standIns({
      docker: `printf 'docker %s\\n' "$(printf '%s\\n' "$@" | sort | tr '\\n' ' ')"`,
    })
  scenario(
    'a runner runs a job of a workflow',
    async (p) => {
      const env = { ...asRunner, PATH: boxes() }
      const r = await p.run(start, { env })
      expect(r.code).toBe(1)
      const reports = r.sent.filter((s) => s.path.endsWith('/report'))
      expect(reports.length).toBeGreaterThan(30)
      const all = reports.map((s) => s.body).join('\n')
      expect(all).toContain('mac-job 22.1-dana')
      expect(all).toContain('the key is ***')
      expect(all).toContain('the tool ran')
      expect(all).toContain('from inside ciao')
      expect(all).not.toContain('sk_live_value')
      expect(all).toContain('Kept two of them (1,234,567 bytes)')
      expect(all).toContain('cobalt-action-<hash> dana hello')
      expect(
        readFileSync(join(p.home, 'work/dana-gitfs-7-2/.git/config'), 'utf8'),
      ).not.toContain(runnerToken)
    },
    working([aJob('Build (mac, 22.1)', 20, { environment: 'production' })], {
      '/repos/dana/gitfs/pipelines/7/jobs/2/env': {
        values: { KEY: 'sk_live_value', PIN: '42' },
      },
    }),
    { portable: false },
  )
  scenario(
    'a runner and jobs it cannot run',
    async (p) => {
      for (let i = 0; i < 6; i++) await p.run(start, { env: asRunner })
      await p.run(start, { env: asRunner, terminal: true })
    },
    working([
      aJob('Shared / publish', 1, { inputs: { extra: 'more' } }),
      aJob('Shared / nope', 1),
      aJob('Gone', 2),
      aJob('Build', 1, { sha: 'f'.repeat(40) }),
      aJob('Build (mac, 20)', 1, { environment: 'production' }),
      aJob('Build (linux, 20)', 1, { file: '.github/workflows/none.yml' }),
    ]),
    { portable: false },
  )
  const t3 = `case "$*" in
*'project add'*) touch "$HOME/added" ;;
*) test -f "$HOME/added" || { echo 'No project here' >&2; exit 1; }
cat > "$HOME/prompt"
case "$*" in
*--output-schema*) printf '%s\\n' '{"threadId":"t-2","output":"{\\"summary\\":\\"Two lines.\\\\nHere.\\",\\"findings\\":[{\\"severity\\":\\"high\\",\\"category\\":\\"security\\",\\"cwe\\":\\"CWE-22\\",\\"file\\":\\"sub/kept.txt\\",\\"line\\":2,\\"title\\":\\"More\\",\\"body\\":\\"Why\\"},{\\"severity\\":\\"low\\",\\"file\\":\\"a\\",\\"line\\":9,\\"title\\":\\"Known already\\"}]}"}' ;;
*) echo '{"threadId":"t-1"}' ;;
esac ;;
esac
printf '%s\\n' "$*" >> "$HOME/asked"`
  const change = {
    '/repos/dana/gitfs/changes/216': {
      title: 'More',
      description: 'Because "why".',
      base: 'main',
      head: { patch_set: 3 },
    },
    '/repos/dana/gitfs/changes/216/findings': {
      data: [{ file: 'a', line: 8, title: 'Other', state: 'open' }],
    },
  }
  const left = (p: ReturnType<typeof asked>, name: string) => {
    const text = p.cb.plain(readFileSync(join(p.home, name), 'utf8'))
    p.keep(name, text)
    return text
  }
  scenario(
    'a runner hands off to T3 Code and reviews with it',
    async (p) => {
      const env = { ...asRunner, PATH: standIns({ t3 }) }
      for (let i = 0; i < 3; i++) await p.run(start, { env })
      expect(left(p, 'asked')).toContain('--output-schema')
      expect(left(p, 'prompt')).toContain('+more')
    },
    working(
      [
        aJob('Hand off', 1, { file: 'cobalt:handoff/4/t3' }),
        aJob('Review', 1, { file: 'cobalt:review/216/2' }),
        aJob('Review', 1, { file: 'cobalt:review/216/3', sha: 'topic' }),
      ].map((j) => (j.sha === 'topic' ? { ...j, sha: host().topic } : j)),
      change,
    ),
  )
  scenario(
    'a runner reviews with a command of yours',
    async (p) => {
      const PATH = standIns({
        look: `echo "Fine: $1"; echo '<findings>[{"severity":"medium","file":"b","line":1,"title":"t"}]</findings>'`,
        broken: 'echo no >&2; exit 5',
      })
      const env = { ...asRunner, PATH }
      await p.run(start, { env: { ...env, CB_REVIEW_COMMAND: 'look --hard' } })
      await p.run(start, { env: { ...env, CB_REVIEW_COMMAND: 'broken' } })
      await p.run(start, {
        env: {
          ...env,
          CB_REVIEW_WITH: 'opencode',
          PATH: standIns({ opencode: 'echo "$1"' }),
        },
      })
    },
    working(
      Array.from({ length: 3 }, () =>
        aJob('Review', 1, { file: 'cobalt:review/216/3', sha: host().topic }),
      ),
      change,
    ),
  )
  scenario('a hand-off started here', async (p) => {
    const env = { PATH: standIns({ t3 }) }
    await p.run(['handoff', '4', '--start', ...R.split(' ')], { env })
    await p.run(
      [
        'handoff',
        '216',
        '--start',
        '--provider',
        'claude',
        '--model',
        'm',
        ...R.split(' '),
      ],
      { env, terminal: true },
    )
    left(p, 'asked')
    await p.run(['handoff', '4', '--start', ...R.split(' ')], {
      env: { PATH: '/usr/bin:/bin' },
    })
  })
  scenario(
    'signing in, a token that has run out, and signing out',
    async (p) => {
      const env = { CB_TOKEN: '' }
      const file = join(p.home, 'config', 'credentials.json')
      const keep = (label: string) => {
        expect(statSync(file).mode & 0o777).toBe(0o600)
        const text = p.cb.plain(
          readFileSync(file, 'utf8').replace(/("expires_at": ?)\d+/, '$11'),
        )
        p.keep(label, JSON.stringify(JSON.parse(text)))
        return text
      }
      await p.run(
        ['auth', 'login', '--device', 'here', '--scope', 'repo:read'],
        { env },
      )
      keep('signed in')
      await p.run(['repo', 'list'], { env })
      await p.run(['auth', 'status'], { env })
      const saved = JSON.parse(readFileSync(file, 'utf8')) as object
      writeFileSync(file, JSON.stringify({ ...saved, expires_at: 1 }))
      await p.run(['repo', 'list'], { env })
      expect(keep('refreshed')).toContain('second')
      await p.run(['auth', 'logout'], { env })
      await p.run(['auth', 'logout'], { env })
      expect(existsSync(file)).toBe(false)
      await p.run(['auth', 'login'], { env })
      await p.run(['auth', 'login'], { env })
    },
    () => {
      const answers: Array<[number, object]> = [
        [400, { error: 'authorization_pending' }],
        [
          200,
          {
            access_token: sampleTokens.dana,
            refresh_token: 'first',
            expires_in: 3600,
            scope: 'repo:read',
          },
        ],
        [
          200,
          {
            access_token: sampleTokens.dana,
            refresh_token: 'second',
            expires_in: 3600,
            scope: 'repo:read',
          },
        ],
        [400, { error: 'access_denied' }],
        [400, { error: 'expired_token' }],
      ]
      return (_req, url) => {
        const at = url.pathname.replace('/v1/oauth', '')
        if (at === '/register')
          return Promise.resolve(
            Response.json({ client_id: 'cl_1' }, { status: 201 }),
          )
        if (at === '/device_authorization')
          return Promise.resolve(
            Response.json({
              device_code: 'cbd_x',
              user_code: 'BCDF-GHJK',
              verification_uri_complete: 'https://x/device?user_code=BCDF-GHJK',
              expires_in: 900,
              interval: 0.2,
            }),
          )
        if (at === '/revoke') return Promise.resolve(new Response(null))
        if (at !== '/token') return Promise.resolve(undefined)
        const [status, body] = answers.shift()!
        return Promise.resolve(Response.json(body, { status }))
      }
    },
  )
  scenario(
    'addresses that moved, and answers that are not JSON',
    async (p) => {
      for (const slug of [
        'dana/git-fs',
        'dana/away',
        'dana/loop',
        'dana/html',
        'dana/bare',
      ])
        await p.run(['issue', 'create', '--title', 'Moved', '-R', slug])
      await p.run(['issue', 'list', ...R.split(' ')], {
        env: { CB_TOKEN: 'cbp_totally_wrong_token' },
      })
    },
    () => (_req, url) =>
      Promise.resolve(
        url.pathname.includes('/dana/away')
          ? new Response(null, {
              status: 308,
              headers: { location: 'https://other.example.com/v1/x' },
            })
          : url.pathname.includes('/dana/loop')
            ? new Response(null, {
                status: 308,
                headers: { location: url.pathname },
              })
            : url.pathname.includes('/dana/html')
              ? new Response('<h1>Bad gateway</h1>', { status: 502 })
              : url.pathname.includes('/dana/bare')
                ? Response.json(
                    { code: 'odd', detail: 'Odd.', exit_code: 6, extra: [1] },
                    { status: 409 },
                  )
                : undefined,
      ),
  )
  scenario('values checked by varlock before a command runs', async (p) => {
    const PATH = `${join(import.meta.dir, '..', 'node_modules', '.bin')}:${process.env.PATH}`
    const run = [
      'env',
      'run',
      ...R.split(' '),
      '--',
      'sh',
      '-c',
      'echo "[$PORT] $STRIPE_KEY"',
    ]
    const schema = join(p.home, 'repo', '.env.schema')
    sh('git init -q', join(p.home, 'repo'))
    writeFileSync(
      schema,
      '# @defaultSensitive=true @defaultRequired=infer\n# ---\n# @type=port @sensitive=false\nPORT=8080\n',
    )
    const fine = await p.run(run, { env: { PATH } })
    expect(fine.out).toContain('[8080]')
    const without = await p.cb.run(run, { env: { PATH: '/usr/bin:/bin' } })
    expect(without.code).toBe(1)
    expect(without.err).toContain('varlock_not_found')
    writeFileSync(schema, '# ---\n# @required\nNOT_THERE=\n')
    const missing = await p.cb.run(run, { env: { PATH } })
    expect(missing.code).toBe(1)
    expect(missing.out).toContain('NOT_THERE')
  })
  scenario('upgrade says how this cb is updated', async (p) => {
    const r = await p.cb.run(['upgrade'], {})
    expect(r.code).toBe(2)
    expect(r.err).toContain('not_installed_binary')
  })
  scenario('a server that is not there', async (p) => {
    const env = { CB_API: 'http://127.0.0.1:9/v1' }
    const r = await p.cb.run(['repo', 'list'], { env })
    const { error } = JSON.parse(r.err) as {
      error: { code: string; message: string }
    }
    expect(r.code).toBe(1)
    expect(error.code).toBe('network')
    expect(error.message).toStartWith('Could not reach http://127.0.0.1:9/v1: ')
  })
  scenario('inside a clone', async (p) => {
    const git = (script: string) =>
      sh(
        script.replaceAll('SERVER', p.cb.base.replace('/v1', '')),
        join(p.home, 'repo'),
      )
    git('git init -q -b topic; git commit -q --allow-empty -m "The subject"')
    for (const remote of [
      'SERVER/dana/gitfs.git',
      'https://github.com/dana/gitfs',
      'git@cobaltforge.dev:dana/gitfs.git',
    ]) {
      git(
        `git remote remove origin 2>/dev/null || true; git remote add origin '${remote}'`,
      )
      await p.run(['repo', 'view'])
      await p.run(['context'])
    }
    await p.run(['repo', 'view'], { env: { CB_REPO: 'dana/notes' } })
    await p.run(['change', 'create', '-n'])
    await p.run(['change', 'create'])
    await p.run(['change', 'checkout', '216'])
  })
  scenario(
    'conflicts written, resolved and sent',
    async (p) => {
      sh('git init -q', join(p.home, 'repo'))
      const at = (name: string) => join(p.home, 'repo', name)
      await p.run(['change', 'conflicts', '216', ...R.split(' ')])
      await p.run(['change', 'resolve', '216', ...R.split(' ')])
      await p.run(['change', 'conflicts', '216', '--write', ...R.split(' ')])
      p.keep('tides', readFileSync(at('docs/tides.md'), 'utf8'))
      await p.run(['change', 'resolve', '216', ...R.split(' ')])
      writeFileSync(at('docs/tides.md'), 'both é\n')
      rmSync(at('old.txt'), { force: true })
      await p.run(['change', 'resolve', '216', '-n', ...R.split(' ')])
      await p.run(['change', 'resolve', '216', ...R.split(' ')])
      await p.run(['handoff', 'conflicts:216', ...R.split(' ')])
    },
    () => (req, url) =>
      Promise.resolve(
        url.pathname.endsWith('/changes/216/conflicts')
          ? Response.json(
              req.method === 'GET'
                ? {
                    head_sha: 'abc1234def',
                    base: 'main',
                    mergeable: false,
                    resolvable: true,
                    merged_cleanly: 2,
                    files: [
                      {
                        path: 'docs/tides.md',
                        kind: 'content',
                        base: 'high\n',
                        change: 'low\n',
                        merged:
                          '<<<<<<< main\nhigh\n=======\nlow\n>>>>>>> neap\n',
                      },
                      {
                        path: 'old.txt',
                        kind: 'delete',
                        base: 'kept\n',
                        change: null,
                        merged: null,
                      },
                    ],
                  }
                : {
                    number: 216,
                    patch_set: 4,
                    head: { patch_set: 4, sha: 'fff' },
                  },
            )
          : undefined,
      ),
  )
})
