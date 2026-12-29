import { createHash } from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

const alpine =
  'alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf'
const varlock = {
  version: '1.26.0',
  files: {
    'darwin-arm64': [
      'varlock-macos-arm64.tar.gz',
      '76f668c4776f7481b3545cf6b148ae6f0643a75a2f54c12dfcc20175e0c0e849',
    ],
    'linux-arm64': [
      'varlock-linux-arm64.tar.gz',
      '304f51828ba941c03d24efa77c4a4bcff0998237ba67a819f27996c32d5551cd',
    ],
    'linux-x64': [
      'varlock-linux-x64.tar.gz',
      '8800bc47a14b7e4372295ff079b943ee73c5ff95da48be1b08afdcb9b6ceba03',
    ],
  } as Record<string, [string, string] | undefined>,
}

const root = join(import.meta.dir, '..')
const cli = join(root, 'packages/cli')
const out = join(root, 'dist', 'cli-blood')
const stage = join(out, 'stage')
const tools = join(stage, 'cb-tools')
const licenses = join(tools, 'licenses')
const host = `${process.platform}-${process.arch}`

const text = (file: string) => readFileSync(join(cli, file), 'utf8')
const run = (argv: Array<string>) => {
  const p = Bun.spawnSync(argv, {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    stdout: 'pipe',
    stderr: 'inherit',
  })
  if (p.exitCode !== 0) throw new Error(`${argv[0]} failed`)
  return p.stdout.toString().trim()
}

const { version, devDependencies } = JSON.parse(text('package.json')) as {
  version: string
  devDependencies: Record<string, string>
}
if (!text('blood/package.blood').includes(`version: "${version}"`))
  throw new Error(`packages/cli/blood/package.blood is not version ${version}.`)
if (devDependencies.varlock !== varlock.version)
  throw new Error(
    `cb uses Varlock ${devDependencies.varlock}; this script still bundles ${varlock.version}.`,
  )
const wanted = varlock.files[host]
if (!wanted) throw new Error(`There is no Blood release for ${host}.`)
const built = join(cli, 'blood/dist/cb')
if (!existsSync(built) || run([built, '--version']) !== version)
  throw new Error(
    `Build ${version} first: bun run --cwd packages/cli build:blood.`,
  )

rmSync(out, { recursive: true, force: true })
mkdirSync(licenses, { recursive: true })
copyFileSync(built, join(stage, 'cb'))
chmodSync(join(stage, 'cb'), 0o755)

const [file, sum] = wanted
const archive = join(out, file)
run([
  'curl',
  '-fsSL',
  '--retry',
  '3',
  '-o',
  archive,
  `https://github.com/dmno-dev/varlock/releases/download/varlock@${varlock.version}/${file}`,
])
const sha = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex')
if (sha(archive) !== sum) throw new Error(`${file} does not match its SHA-256.`)
run(['tar', '-xzf', archive, '-C', tools])
rmSync(archive)
rmSync(join(tools, 'varlock.map'), { force: true })

if (process.platform === 'linux') {
  run([
    'docker',
    'run',
    '--rm',
    '-e',
    `OWNER=${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`,
    '-v',
    `${tools}:/out`,
    '-v',
    `${join(import.meta.dir, 'cli-blood-curl.sh')}:/build.sh:ro`,
    alpine,
    'sh',
    '/build.sh',
  ])
  cpSync(join(tools, 'curl.txt'), join(licenses, 'curl.txt'))
  rmSync(join(tools, 'curl.txt'))
}

const blood = dirname(realpathSync(Bun.which('blood') ?? 'blood'))
cpSync(join(cli, 'blood/licenses'), licenses, { recursive: true })
copyFileSync(join(cli, 'LICENSE'), join(licenses, 'cobalt.txt'))
copyFileSync(join(blood, 'LICENSE'), join(licenses, 'blood.txt'))
copyFileSync(
  join(blood, 'THIRD-PARTY-NOTICES.md'),
  join(licenses, 'blood-third-party.md'),
)
copyFileSync(
  join(blood, 'UNICODE-LICENSE.txt'),
  join(licenses, 'blood-unicode.txt'),
)

const asset = `cb-blood-${host}.tar.gz`
run(['tar', '-czf', join(out, asset), '-C', stage, 'cb', 'cb-tools'])
writeFileSync(
  join(out, `${asset}.sha256`),
  `${sha(join(out, asset))}  ${asset}\n`,
)
console.log(`cb ${version} in Blood: dist/cli-blood/${asset}`)
