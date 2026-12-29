import { afterAll, beforeEach, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { version } from '../texts/help'

const blood = join(import.meta.dir, 'dist', 'cb')
const built = existsSync(blood)
const work = realpathSync(mkdtempSync(join(tmpdir(), 'cb-upgrade-')))
afterAll(() => rmSync(work, { recursive: true, force: true }))

const os = process.platform === 'darwin' ? 'darwin' : 'linux'
const asset = `cb-blood-${os}-${process.arch}.tar.gz`
const releases = 'https://github.com/JustMarkDev/cobalt/releases'
const script = (file: string, body: string) => {
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
}

let made = 0
let home = ''
let web = ''
const serve = (url: string, body: string | Uint8Array) =>
  writeFileSync(join(web, encodeURIComponent(url)), body)
const cb = (args: Array<string>, env: Record<string, string> = {}) => {
  const p = Bun.spawnSync([join(home, 'link'), ...args], {
    cwd: home,
    env: {
      PATH: `${join(home, 'bin')}:/usr/bin:/bin`,
      HOME: home,
      CB_CONFIG_DIR: join(home, 'config'),
      ...env,
    },
  })
  return {
    code: p.exitCode,
    out: p.stdout.toString(),
    err: p.stderr.toString(),
  }
}
const release = (to: string, broken = false) => {
  const from = join(home, 'release')
  mkdirSync(join(from, 'cb-tools'), { recursive: true })
  script(join(from, 'cb'), `echo ${broken ? 'boom' : to}`)
  script(join(from, 'cb-tools', 'varlock'), 'echo the new one')
  const file = join(home, asset)
  Bun.spawnSync(['tar', '-czf', file, '-C', from, 'cb', 'cb-tools'])
  const bytes = readFileSync(file)
  const sum = createHash('sha256').update(bytes).digest('hex')
  const base = `${releases}/download/cli-blood-v${to}`
  serve(`${base}/${asset}`, bytes)
  serve(`${base}/SHA256SUMS`, `00  other.tar.gz\n${sum}  ${asset}\n`)
  serve(
    'https://api.github.com/repos/JustMarkDev/cobalt/releases?per_page=100',
    JSON.stringify([
      { tag_name: 'cli-v9.0.0', draft: false },
      { tag_name: `cli-blood-v${to}`, draft: false },
    ]),
  )
  return base
}
const untouched = () => {
  expect(readdirSync(join(home, 'cobalt')).sort()).toEqual(['cb', 'cb-tools'])
  expect(cb(['--version']).out.trim()).toBe(version)
  expect(readFileSync(join(home, 'cobalt/cb-tools/varlock'), 'utf8')).toContain(
    'bundled',
  )
}

beforeEach(() => {
  if (!built) return
  home = join(work, String(made++))
  web = join(home, 'web')
  for (const d of ['web', 'bin', 'cobalt/cb-tools'])
    mkdirSync(join(home, d), { recursive: true })
  copyFileSync(blood, join(home, 'cobalt/cb'))
  chmodSync(join(home, 'cobalt/cb'), 0o755)
  script(join(home, 'cobalt/cb-tools/varlock'), 'echo "bundled: $*"')
  symlinkSync('cobalt/cb', join(home, 'link'))
  script(
    join(home, 'bin/curl'),
    `url="$(sed -n 's/^url = "\\(.*\\)"$/\\1/p')"
name="$(printf %s "$url" | sed 's/:/%3A/g; s#/#%2F#g; s/?/%3F/g; s/=/%3D/g')"
if [ -f '${web}'/"$name" ]; then printf 'HTTP/1.1 200 OK\\r\\n\\r\\n'; cat '${web}'/"$name"
else printf 'HTTP/1.1 404 Not Found\\r\\n\\r\\n'; fi`,
  )
})

test.skipIf(!built)('the newest Blood release takes the place of cb', () => {
  release('9.9.9')
  const dry = cb(['upgrade', '--dry-run'])
  expect(JSON.parse(dry.out)).toEqual({
    from: version,
    to: '9.9.9',
    asset,
    dryRun: true,
  })
  untouched()
  const r = cb(['upgrade'])
  expect(r.code, r.err).toBe(0)
  expect(JSON.parse(r.out)).toEqual({
    from: version,
    to: '9.9.9',
    path: join(home, 'cobalt/cb'),
    upgraded: true,
  })
  expect(cb(['--version']).out.trim()).toBe('9.9.9')
  expect(readdirSync(join(home, 'cobalt')).sort()).toEqual(['cb', 'cb-tools'])
  expect(readFileSync(join(home, 'cobalt/cb-tools/varlock'), 'utf8')).toContain(
    'the new one',
  )
})

test.skipIf(!built)('the latest cb stays as it is', () => {
  release(version)
  const r = cb(['upgrade'])
  expect(JSON.parse(r.out)).toEqual({ version, upgraded: false })
  untouched()
})

test.skipIf(!built)('a download that is wrong changes nothing', () => {
  const base = release('9.9.9')
  serve(`${base}/SHA256SUMS`, `${'0'.repeat(64)}  ${asset}\n`)
  const wrong = cb(['upgrade'])
  expect(wrong.code).toBe(1)
  expect(wrong.err).toContain('checksum_mismatch')
  untouched()
  release('9.9.8', true)
  const broken = cb(['upgrade'])
  expect(broken.code).toBe(1)
  expect(broken.err).toContain('does not run here')
  untouched()
  const missing = cb(['upgrade', '--to', '1.2.3'])
  expect(missing.code).toBe(1)
  expect(missing.err).toContain('download_failed')
  expect(cb(['upgrade', '--to', '../../x']).err).toContain('no_release')
  untouched()
})

test.skipIf(!built)('the bundled varlock comes before the one on PATH', () => {
  script(join(home, 'bin/varlock'), 'echo "from PATH: $*"')
  Bun.spawnSync(['git', 'init', '-q'], { cwd: home })
  writeFileSync(join(home, '.env.schema'), '# ---\n')
  serve(
    'http://forge.test/v1/repos/dana/gitfs/env/development/values',
    JSON.stringify({ values: {}, secrets: [] }),
  )
  const r = cb(['env', 'run', '-R', 'dana/gitfs', '--', 'true'], {
    CB_API: 'http://forge.test/v1',
    CB_TOKEN: 'cbt_x',
  })
  expect(r.code, r.err).toBe(0)
  expect(JSON.parse(r.out).stdout).toStartWith('bundled: run --path ')
})
