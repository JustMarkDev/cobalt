import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const dir = join(root, 'verification', 'tla')
const tla = join(
  root,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tla.exe' : 'tla',
)
const models = readdirSync(dir)
  .filter((name) => name.endsWith('.tla') || name.endsWith('.tla.ts'))
  .sort()

let failed = 0
for (const model of models) {
  const path = `verification/tla/${model}`
  console.log(`\n> tla ${path} -noTE -workers 4`)
  const started = performance.now()
  const proc = Bun.spawn([tla, path, '-noTE', '-workers', '4'], {
    cwd: root,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  process.stdout.write(stdout)
  process.stderr.write(stderr)
  const seconds = ((performance.now() - started) / 1000).toFixed(1)
  const matches = [...stdout.matchAll(/([\d,]+) distinct states found/g)]
  const states = matches.at(-1)?.[1]?.replaceAll(',', '')
  if (code === 0) {
    const count = states ? `, ${states} distinct states` : ''
    console.log(`ok ${path} (${seconds}s${count})`)
  } else {
    failed += 1
    console.log(`FAIL ${path} (exit ${code}, ${seconds}s)`)
  }
}

if (models.length === 0) {
  console.error('no models found in verification/tla')
  failed += 1
}
if (failed > 0) {
  console.error(`\n${failed} of ${models.length} formal checks failed`)
  process.exit(1)
}
console.log(`\nall ${models.length} formal checks passed`)
