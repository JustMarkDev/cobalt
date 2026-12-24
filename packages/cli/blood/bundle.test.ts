import { afterAll, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const stage = join(import.meta.dir, '../../../dist/cli-blood/stage')
const staged = existsSync(join(stage, 'cb-tools/varlock'))
const work = realpathSync(mkdtempSync(join(tmpdir(), 'cb-bundle-')))
afterAll(() => rmSync(work, { recursive: true, force: true }))

test.skipIf(!staged)(
  'a release needs only git: values are fetched, checked and redacted',
  async () => {
    const bin = join(work, 'bin')
    const repo = join(work, 'repo')
    mkdirSync(bin)
    mkdirSync(repo)
    const lent = ['git', 'sh', 'env', 'uname']
    if (process.platform === 'darwin') lent.push('curl')
    for (const name of lent)
      symlinkSync(Bun.which(name) ?? name, join(bin, name))
    Bun.spawnSync(['git', 'init', '-q'], { cwd: repo })
    writeFileSync(
      join(repo, '.env.schema'),
      '# @defaultSensitive=true @defaultRequired=infer\n# ---\n# @type=port @sensitive=false\nPORT=8080\n# @required\nSTRIPE_KEY=\n',
    )
    let values: Record<string, string> = { STRIPE_KEY: 'sk_live_abcdef123' }
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: () => Response.json({ values, secrets: Object.keys(values) }),
    })
    const run = async () => {
      const p = Bun.spawn(
        [
          join(stage, 'cb'),
          ...'env run -R dana/gitfs --json --'.split(' '),
          'sh',
          '-c',
          'echo "[$PORT] $STRIPE_KEY"',
        ],
        {
          cwd: repo,
          env: {
            PATH: bin,
            HOME: work,
            CB_API: `http://127.0.0.1:${server.port}/v1`,
            CB_TOKEN: 'cbt_x',
            CB_CONFIG_DIR: join(work, 'config'),
          },
          stdout: 'pipe',
          stderr: 'pipe',
        },
      )
      const [out, err, code] = await Promise.all([
        new Response(p.stdout).text(),
        new Response(p.stderr).text(),
        p.exited,
      ])
      return { out, err, code }
    }
    try {
      const fine = await run()
      expect(fine.code, fine.err + fine.out).toBe(0)
      const { stdout } = JSON.parse(fine.out) as { stdout: string }
      expect(stdout).toContain('[8080]')
      expect(stdout).not.toContain('sk_live_abcdef123')
      values = {}
      const lacking = await run()
      expect(lacking.code).toBe(1)
      expect(lacking.out).toContain('STRIPE_KEY')
    } finally {
      void server.stop(true)
    }
  },
  30_000,
)
