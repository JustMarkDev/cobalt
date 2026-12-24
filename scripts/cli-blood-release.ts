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
  version: '1.25.0',
  files: {
    'darwin-arm64': [
      'varlock-macos-arm64.tar.gz',
      '7d75d56356537f12f7d52bc5f0a4318936e6d1699df3bc9c733825ad9de00d19',
    ],
    'linux-arm64': [
      'varlock-linux-arm64.tar.gz',
      '900dfc310a8d94023bc74bfe034903fe5580ac69809740e5baf03b96998d9d71',
    ],
    'linux-x64': [
      'varlock-linux-x64.tar.gz',
      '46c8bc6bce98878afe70ec3bfe16c8b56cd48a41687ea5418c8ec88844c0d073',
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

const { version, dependencies } = JSON.parse(text('package.json')) as {
  version: string
  dependencies: Record<string, string>
}
if (!text('blood/package.blood').includes(`version: "${version}"`))
  throw new Error(`packages/cli/blood/package.blood is not version ${version}.`)
if (dependencies.varlock !== varlock.version)
  throw new Error(
    `cb uses Varlock ${dependencies.varlock}; this script still bundles ${varlock.version}.`,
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
