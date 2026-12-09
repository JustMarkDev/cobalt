/**
 * Dependencies, read from a repository's lockfiles: the exact versions it
 * builds with, named as OSV names ecosystems (npm, crates.io, PyPI, Go,
 * RubyGems). What is known about each comes from OSV (osv.dev).
 */
import { parse as parseYaml } from 'yaml'

export type Ecosystem = 'npm' | 'crates.io' | 'PyPI' | 'Go' | 'RubyGems'

export type Dependency = {
  ecosystem: Ecosystem
  name: string
  version: string
  /** The lockfile it was read from. */
  file: string
  /** A dependency of a dependency, when the lockfile says so. */
  transitive: boolean | null
  /**
   * Resolved from somewhere other than the public registry (a company
   * registry, git, a path): its name is never sent anywhere.
   */
  privateSource?: true
}

const PUBLIC_NPM = /^https:\/\/registry\.(npmjs\.org|yarnpkg\.com|npmjs\.com)\//
const PUBLIC_CRATES =
  /^(registry\+https:\/\/github\.com\/rust-lang\/crates\.io-index|sparse\+https:\/\/index\.crates\.io\/)/
const PUBLIC_PYPI =
  /^https:\/\/(pypi\.org|pypi\.python\.org|files\.pythonhosted\.org)\//
const PUBLIC_GEMS = /^https?:\/\/(rubygems\.org|index\.rubygems\.org)\/?/

/** `privateSource` for a resolved address, when there is one and it is not the public registry. */
const from = (resolved: string | undefined, isPublic: RegExp) =>
  resolved && !isPublic.test(resolved) ? { privateSource: true as const } : {}

/** Whether a dependency's name and version may be sent to a public advisory database. */
export const lookupable = (d: Dependency) => !d.privateSource

const VENDORED = /(^|\/)(node_modules|vendor|third_party|dist|build|target)\//

/** Lockfiles this reads, by file name. */
export const LOCKFILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'bun.lock',
  'pnpm-lock.yaml',
  'yarn.lock',
  'Cargo.lock',
  'go.mod',
  'poetry.lock',
  'requirements.txt',
  'Gemfile.lock',
] as const

export function isLockfile(path: string) {
  if (VENDORED.test(path)) return false
  const name = path.split('/').pop() ?? ''
  return (LOCKFILES as ReadonlyArray<string>).includes(name)
}

const nameOfPackagePath = (p: string) => {
  const at = p.lastIndexOf('node_modules/')
  return at < 0 ? '' : p.slice(at + 'node_modules/'.length)
}

/** npm's package-lock.json, version 2 or 3 (the `packages` map). */
function npmLock(file: string, text: string): Array<Dependency> {
  const j = JSON.parse(text) as {
    packages?: Record<
      string,
      { version?: string; dev?: boolean; link?: boolean; resolved?: string }
    >
    dependencies?: Record<string, { version?: string }>
  }
  const out: Array<Dependency> = []
  if (j.packages) {
    for (const [p, v] of Object.entries(j.packages)) {
      if (!p || v.link || !v.version) continue
      const name = nameOfPackagePath(p)
      if (!name) continue
      out.push({
        ecosystem: 'npm',
        name,
        version: v.version,
        file,
        transitive: p.split('node_modules/').length > 2,
        ...from(v.resolved, PUBLIC_NPM),
      })
    }
    return out
  }
  for (const [name, v] of Object.entries(j.dependencies ?? {}))
    if (v.version)
      out.push({
        ecosystem: 'npm',
        name,
        version: v.version,
        file,
        transitive: null,
      })
  return out
}

/** bun.lock: JSON with trailing commas; `packages` maps a name to [ "name@version", … ]. */
function bunLock(file: string, text: string): Array<Dependency> {
  const clean = text.replace(/,(\s*[}\]])/g, '$1')
  const j = JSON.parse(clean) as { packages?: Record<string, Array<unknown>> }
  const out: Array<Dependency> = []
  for (const [key, v] of Object.entries(j.packages ?? {})) {
    const spec = typeof v[0] === 'string' ? v[0] : ''
    // The registry it came from; empty for the default one.
    const registry = typeof v[1] === 'string' ? v[1] : ''
    const at = spec.lastIndexOf('@')
    if (at <= 0) continue
    const name = spec.slice(0, at)
    const version = spec.slice(at + 1)
    // Workspaces, links and git dependencies have no registry version.
    if (!/^\d/.test(version)) continue
    out.push({
      ecosystem: 'npm',
      name,
      version,
      file,
      // A nested package is keyed by its parent: `parent/child`.
      transitive: key.split('/').length > (key.startsWith('@') ? 2 : 1),
      ...from(registry || undefined, PUBLIC_NPM),
    })
  }
  return out
}

/** pnpm-lock.yaml: `packages:` keys like `/name@1.2.3` or `name@1.2.3`. */
function pnpmLock(file: string, text: string): Array<Dependency> {
  const j = parseYaml(text) as {
    packages?: Record<string, { resolution?: { tarball?: string } } | null>
  } | null
  const out: Array<Dependency> = []
  for (const [key, entry] of Object.entries(j?.packages ?? {})) {
    const k = key.replace(/^\//, '').replace(/\(.*$/, '')
    const at = k.lastIndexOf('@')
    if (at <= 0) continue
    out.push({
      ecosystem: 'npm',
      name: k.slice(0, at),
      version: k.slice(at + 1),
      file,
      transitive: null,
      // Only a package from another registry carries its tarball's address.
      ...from(entry?.resolution?.tarball, PUBLIC_NPM),
    })
  }
  return out
}

/** yarn.lock (v1 and berry): a block per resolution, with `version`. */
function yarnLock(file: string, text: string): Array<Dependency> {
  const out: Array<Dependency> = []
  for (const block of text.split(/\n(?=\S)/)) {
    const head = block.split('\n')[0]
    const v = /\n\s+version:?\s+"?([^"\s]+)"?/.exec(block)
    if (!v || head.startsWith('#') || head.startsWith('__metadata')) continue
    const first = head.replace(/^"/, '').split(/,\s*/)[0].replace(/"/g, '')
    const at = first.lastIndexOf('@')
    if (at <= 0) continue
    out.push({
      ecosystem: 'npm',
      name: first.slice(0, at),
      version: v[1],
      file,
      transitive: null,
      ...from(/\n\s+resolved:?\s+"?([^"\s#]+)/.exec(block)?.[1], PUBLIC_NPM),
    })
  }
  return out
}

/** Cargo.lock and poetry.lock: `[[package]]` tables with name and version. */
function packageTables(
  ecosystem: Ecosystem,
  file: string,
  text: string,
): Array<Dependency> {
  const out: Array<Dependency> = []
  for (const block of text.split(/\[\[package\]\]/).slice(1)) {
    const name = /\nname\s*=\s*"([^"]+)"/.exec(`\n${block}`)?.[1]
    const version = /\nversion\s*=\s*"([^"]+)"/.exec(`\n${block}`)?.[1]
    const source = /\nsource\s*=\s*"([^"]+)"/.exec(`\n${block}`)?.[1]
    // A crate of the workspace itself has no source.
    if (ecosystem === 'crates.io' && !source) continue
    // poetry: a package from another index names it under [package.source].
    const index = /\[package\.source\][^[]*?\burl\s*=\s*"([^"]+)"/.exec(
      block,
    )?.[1]
    if (name && version)
      out.push({
        ecosystem,
        name,
        version,
        file,
        transitive: null,
        ...(ecosystem === 'crates.io'
          ? from(source, PUBLIC_CRATES)
          : from(index, PUBLIC_PYPI)),
      })
  }
  return out
}

/** go.mod: the modules required, with `// indirect` for transitive ones. */
function goMod(file: string, text: string): Array<Dependency> {
  const out: Array<Dependency> = []
  const lines = text.split('\n')
  let inBlock = false
  for (const raw of lines) {
    const l = raw.trim()
    if (l.startsWith('require (')) {
      inBlock = true
      continue
    }
    if (inBlock && l === ')') {
      inBlock = false
      continue
    }
    const m = (inBlock ? /^(\S+)\s+(v\S+)/ : /^require\s+(\S+)\s+(v\S+)/).exec(
      l,
    )
    if (m)
      out.push({
        ecosystem: 'Go',
        name: m[1],
        version: m[2],
        file,
        transitive: l.includes('// indirect'),
      })
  }
  return out
}

/** requirements.txt: only exact pins (`name==1.2.3`) say a version. */
function requirements(file: string, text: string): Array<Dependency> {
  const out: Array<Dependency> = []
  // Another index, or an extra one: which package comes from where is not
  // said, so none of them is sent.
  const indexes = [
    ...text.matchAll(/^\s*(?:--index-url|-i|--extra-index-url)[\s=]+(\S+)/gm),
  ].map((m) => m[1])
  const elsewhere = indexes.some((u) => !PUBLIC_PYPI.test(u))
  for (const raw of text.split('\n')) {
    const m =
      /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?\s*==\s*([^\s;#]+)/.exec(
        raw,
      )
    if (m)
      out.push({
        ecosystem: 'PyPI',
        name: m[1],
        version: m[2],
        file,
        transitive: null,
        ...(elsewhere ? { privateSource: true as const } : {}),
      })
  }
  return out
}

/** Gemfile.lock: the gems under `specs:`, four spaces in. */
function gemfileLock(file: string, text: string): Array<Dependency> {
  const out: Array<Dependency> = []
  // GEM sections have a remote; GIT and PATH sections are not a registry.
  let section = ''
  let remote = ''
  for (const raw of text.split('\n')) {
    if (/^[A-Z]/.test(raw)) {
      section = raw.trim()
      remote = ''
      continue
    }
    const r = /^ {2}remote: (\S+)/.exec(raw)
    if (r) remote = r[1]
    const m = /^ {4}([A-Za-z0-9_.-]+) \(([^)]+)\)$/.exec(raw)
    if (m)
      out.push({
        ecosystem: 'RubyGems',
        name: m[1],
        version: m[2].split('-')[0],
        file,
        transitive: null,
        ...(section === 'GEM' && PUBLIC_GEMS.test(remote)
          ? {}
          : { privateSource: true as const }),
      })
  }
  return out
}

/** The dependencies one lockfile names; an unreadable one names none. */
export function readLockfile(path: string, text: string): Array<Dependency> {
  const name = path.split('/').pop() ?? ''
  try {
    if (name === 'package-lock.json' || name === 'npm-shrinkwrap.json')
      return npmLock(path, text)
    if (name === 'bun.lock') return bunLock(path, text)
    if (name === 'pnpm-lock.yaml') return pnpmLock(path, text)
    if (name === 'yarn.lock') return yarnLock(path, text)
    if (name === 'Cargo.lock') return packageTables('crates.io', path, text)
    if (name === 'poetry.lock') return packageTables('PyPI', path, text)
    if (name === 'go.mod') return goMod(path, text)
    if (name === 'requirements.txt') return requirements(path, text)
    if (name === 'Gemfile.lock') return gemfileLock(path, text)
  } catch {
    return []
  }
  return []
}

/** One of each ecosystem, name and version, keeping the first file named. */
export function uniqueDeps(deps: Array<Dependency>): Array<Dependency> {
  const seen = new Map<string, Dependency>()
  for (const d of deps) {
    const k = `${d.ecosystem}\u0000${d.name}\u0000${d.version}`
    if (!seen.has(k)) seen.set(k, d)
  }
  return [...seen.values()]
}
