import { close, makeContext, smoke } from './lib'
import { createRepo } from './create-repo'
import { home } from './home'
import { prPage } from './pr-page'
import { repoList } from './repo-list'
import type { Smoke } from './lib'

const all: ReadonlyArray<Smoke> = [home, repoList, createRepo, prPage]

const wanted = new Set(process.argv.slice(2))
const picked = wanted.size ? all.filter((s) => wanted.has(s.name)) : all
if (wanted.size && picked.length !== wanted.size) {
  const known = new Set(all.map((s) => s.name))
  const unknown = [...wanted].filter((name) => !known.has(name))
  throw new Error(`Unknown smoke(s): ${unknown.join(', ')}`)
}

const ctx = makeContext()
const done: Array<{ name: string; url: string }> = []
let failed = false
try {
  for (const item of picked) {
    process.stdout.write(`\n${item.name}: ${ctx.base}${item.path(ctx)}\n`)
    try {
      done.push(smoke(item, ctx))
      process.stdout.write(`${item.name}: ok\n`)
    } catch (error) {
      failed = true
      process.stderr.write(
        `${item.name}: FAIL ${error instanceof Error ? error.message : String(error)}\n`,
      )
    }
  }
} finally {
  close(ctx)
}

if (failed) process.exit(1)
process.stdout.write(`\n${done.length}/${picked.length} smokes passed\n`)
