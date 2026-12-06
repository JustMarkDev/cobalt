// The conflicts of a change in a clone: cb change conflicts --write puts
// each conflicting file in the working tree with git's markers and keeps
// the head it read in .git; cb change resolve sends those files back.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { CbError, exit } from './output'
import type { ConflictsRead } from './commands/handoff'

const MARKERS = /^(<{7} |={7}$|>{7} )/m

export function gitRoot(): string {
  const r = Bun.spawnSync(['git', 'rev-parse', '--show-toplevel'], {
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const root = r.stdout.toString().trim()
  if (r.exitCode !== 0 || !root)
    throw new CbError(
      'not_a_clone',
      'Run this inside a clone of the repository.',
      'cb repo clone owner/name makes one.',
      exit.usage,
    )
  return root
}

const stateFile = (root: string, n: number) =>
  join(root, '.git', `cobalt-conflicts-${n}.json`)

/** A path from the server, kept inside the clone. */
function inside(root: string, path: string) {
  const full = resolve(root, path)
  if (!full.startsWith(root + sep) || full.startsWith(join(root, '.git') + sep))
    throw new CbError(
      'invalid_path',
      `${path} is not a path inside the repository.`,
      undefined,
      exit.error,
    )
  return full
}

/** Each conflicting file into the clone, as the merge left it. */
export function writeConflicts(
  root: string,
  n: number,
  found: ConflictsRead,
): Array<string> {
  const wrote: Array<string> = []
  const paths: Record<string, 'content' | 'delete'> = {}
  for (const f of found.files) {
    if (f.kind === 'binary') continue
    const full = inside(root, f.path)
    const text = f.kind === 'content' ? f.merged : (f.change ?? f.base)
    if (text === null) continue
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, text)
    paths[f.path] = f.kind
    wrote.push(f.path)
  }
  writeFileSync(
    stateFile(root, n),
    JSON.stringify({ head: found.head_sha, paths }, null, 2),
  )
  return wrote
}

/** The files as they are now in the clone; a missing one is deleted. */
export function readResolution(
  root: string,
  n: number,
): { head: string; files: Record<string, string | null> } {
  const file = stateFile(root, n)
  if (!existsSync(file))
    throw new CbError(
      'nothing_to_resolve',
      `No conflicts of #${n} were written here.`,
      `Run cb change conflicts ${n} --write first.`,
      exit.usage,
    )
  const state = JSON.parse(readFileSync(file, 'utf8')) as {
    head: string
    paths: Record<string, string>
  }
  const files: Record<string, string | null> = {}
  const left: Array<string> = []
  for (const path of Object.keys(state.paths)) {
    const full = inside(root, path)
    const text = existsSync(full) ? readFileSync(full, 'utf8') : null
    if (text !== null && MARKERS.test(text)) left.push(path)
    files[path] = text
  }
  if (left.length)
    throw new CbError(
      'markers_left',
      `Conflict markers are still in ${left.join(', ')}.`,
      'Remove every <<<<<<<, ======= and >>>>>>> line, then run this again.',
      exit.usage,
    )
  return { head: state.head, files }
}

export function forgetConflicts(root: string, n: number) {
  rmSync(stateFile(root, n), { force: true })
}
