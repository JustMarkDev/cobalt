import { afterAll, beforeAll, expect, test } from 'bun:test'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gitLogin } from './commands/runner'
import { varlockCommand } from './varlock'

const token = 'cbr_a_token_nobody_may_see'
const root = mkdtempSync(join(tmpdir(), 'cb-job-'))
const main = join(import.meta.dir, 'main.ts')
const ownGit = {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
  GIT_AUTHOR_NAME: 'Dana',
  GIT_AUTHOR_EMAIL: 'dana@example.com',
  GIT_COMMITTER_NAME: 'Dana',
  GIT_COMMITTER_EMAIL: 'dana@example.com',
}
const sh = (script: string, cwd: string) => {
  const r = Bun.spawnSync(['sh', '-ec', script], {
    cwd,
    env: { PATH: process.env.PATH ?? '', HOME: root, ...ownGit },
  })
  if (r.exitCode !== 0) throw new Error(r.stderr.toString())
  return r.stdout.toString().trim()
}
const executable = (file: string, script: string) => {
  writeFileSync(file, `#!/bin/sh\n${script}\n`)
  chmodSync(file, 0o755)
}

const workflow = `on: push
jobs:
  build:
    name: Build
    steps:
      - id: tools
        run: |
          mkdir -p "$RUNNER_TEMP/tools"
          printf '#!/bin/sh\\necho the tool ran\\n' > "$RUNNER_TEMP/tools/a-tool"
          chmod +x "$RUNNER_TEMP/tools/a-tool"
          echo "$RUNNER_TEMP/tools" >> "$GITHUB_PATH"
      - run: a-tool
      - uses: ./act
        id: act
      - run: echo "it said \${{ steps.act.outputs.said }}"
`
const action = `outputs:
  said: { value: '\${{ steps.inner.outputs.word }}' }
runs:
  using: composite
  steps:
    - id: inner
      run: echo word=ciao >> "$GITHUB_OUTPUT"
      shell: bash
`

let server: ReturnType<typeof Bun.serve> | undefined
let sha = ''
const reports: Array<string> = []

beforeAll(() => {
  if (process.platform === 'win32') return
  const tree = join(root, 'tree')
  for (const d of ['tree/.github/workflows', 'tree/act', 'hosted/dana', 'bin'])
    mkdirSync(join(root, d), { recursive: true })
  writeFileSync(join(tree, '.github/workflows/ci.yml'), workflow)
  writeFileSync(join(tree, 'act/action.yml'), action)
  const helper = join(root, 'bin', 'helper')
  executable(helper, `echo "$1" >> '${root}/helped'; cat >> '${root}/helped'`)
  writeFileSync(join(root, 'gitconfig'), `[credential]\n\thelper = ${helper}\n`)
  executable(
    join(root, 'bin', 'git'),
    `echo "$@" >> '${root}/asked'\nexec '${Bun.which('git')}' "$@"`,
  )
  sh('git init -q -b main; git add -A; git commit -qm first', tree)
  sha = sh('git rev-parse HEAD', tree)
  const bare = join(root, 'hosted/dana/app.git')
  sh(`git clone -q --bare . '${bare}'`, tree)
  sh('git update-server-info', bare)
  server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: async (req) => {
      const { pathname } = new URL(req.url)
      if (pathname.includes('.git/')) {
        if (
          req.headers.get('authorization') !==
          `Basic ${btoa(`runner:${token}`)}`
        )
          return new Response('who?', {
            status: 401,
            headers: { 'www-authenticate': 'Basic realm="git"' },
          })
        const file = Bun.file(join(root, 'hosted', pathname))
        return (await file.exists())
          ? new Response(file)
          : new Response('no', { status: 404 })
      }
      if (pathname.endsWith('/heartbeat'))
        return Response.json({ name: 'mini', labels: [] })
      if (pathname.endsWith('/claim'))
        return Response.json({
          run: 1,
          job: 1,
          name: 'Build',
          workflow: 'CI',
          file: '.github/workflows/ci.yml',
          branch: 'main',
          sha,
          steps: [1, 2, 3, 4].map((number) => ({ number, name: `${number}` })),
          url: 'https://forge.example.com/v1/repos/dana/app/pipelines/1',
        })
      if (pathname.endsWith('/git/blob'))
        return Response.json({ content: workflow, encoding: 'utf-8' })
      reports.push(await req.text())
      return Response.json({ ok: true })
    },
  })
})
afterAll(() => {
  void server?.stop(true)
  rmSync(root, { recursive: true, force: true })
})

test.skipIf(process.platform === 'win32')(
  'a job keeps GITHUB_PATH and composite outputs, and git never shows the token',
  async () => {
    const p = Bun.spawn(
      [
        process.execPath,
        '--no-env-file',
        main,
        'runner',
        'start',
        '--once',
        '--workdir',
        join(root, 'work'),
      ],
      {
        cwd: root,
        env: {
          ...ownGit,
          PATH: `${join(root, 'bin')}:${process.env.PATH}`,
          HOME: root,
          CB_API: `http://127.0.0.1:${server?.port}/v1`,
          CB_RUNNER_TOKEN: token,
          CB_CONFIG_DIR: join(root, 'config'),
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    )
    const [err, code] = await Promise.all([
      new Response(p.stderr).text(),
      p.exited,
    ])
    const all = reports.join('\n')
    expect(code, `${err}\n${all}`).toBe(0)
    expect(all).toContain('the tool ran')
    expect(all).toContain('it said ciao')
    const asked = readFileSync(join(root, 'asked'), 'utf8')
    expect(asked).toContain('clone')
    expect(asked).not.toContain(token)
    expect(await Bun.file(join(root, 'helped')).exists()).toBe(false)
    const config = join(root, 'work/dana-app-1-1/.git/config')
    expect(readFileSync(config, 'utf8')).not.toContain(token)
  },
  20_000,
)

test('the login is added to the git config already in the environment', () => {
  const env = gitLogin('https://forge.example.com', 'abc', {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.proxy',
    GIT_CONFIG_VALUE_0: 'http://proxy:8080',
  })
  expect(env).toMatchObject({
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'http.proxy',
    GIT_CONFIG_KEY_1: 'http.https://forge.example.com/.extraHeader',
    GIT_CONFIG_VALUE_1: `Authorization: Basic ${btoa('runner:abc')}`,
  })
})

test.skipIf(process.platform === 'win32')(
  'a .env where cb runs does not reach it, however it is started',
  async () => {
    const dir = mkdtempSync(join(root, 'env-'))
    writeFileSync(join(dir, '.env'), 'CB_CONFIG_DIR=/from/dotenv\n')
    const first = readFileSync(main, 'utf8').split('\n')[0]
    expect(first.startsWith('#!')).toBe(true)
    const config = async (argv: Array<string>) => {
      const p = Bun.spawn([...argv, 'config', 'path', '--json'], {
        cwd: dir,
        env: { PATH: process.env.PATH ?? '', HOME: root },
        stdout: 'pipe',
        stderr: 'pipe',
      })
      return await new Response(p.stdout).text()
    }
    for (const argv of [
      [...first.slice(2).split(' '), main],
      varlockCommand(),
    ]) {
      const said = await config(argv)
      expect(said).toContain(root)
      expect(said).not.toContain('/from/dotenv')
    }
  },
)
