/**
 * Code search across repositories: one entry per file of a repository's
 * default branch, with its path, language, symbols and tokens. Shared by both
 * stores. The index finds candidate files by token; the lines shown, and
 * exact phrases, are read from the file itself.
 */
import { languageOf } from './detect'

/** Files larger than this are not indexed. */
export const CODE_MAX_BYTES = 1 << 20
/** Files indexed per repository at most. */
export const CODE_MAX_FILES = 20_000
/** The token text kept per file, so a file stays one small index entry. */
const TOKENS_MAX = 16_000
/** The trigram text kept per file: about 6,000 distinct trigrams. */
const GRAMS_MAX = 24_000
const SYMBOLS_MAX = 200
/**
 * Bumped when what an entry holds changes, so every repository is read
 * again. 2: trigrams, for substrings.
 */
export const CODE_INDEX_VERSION = 2

export type CodeDoc = {
  path: string
  lang: string | null
  size: number
  /** Space-separated, lowercased, each once: what the full-text index reads. */
  tokens: string
  /**
   * Space-separated, each once: every run of three letters or digits in the
   * file, lowercased. What a quoted substring is found by.
   */
  grams?: string
  symbols: Array<string>
}

const VENDORED =
  /(^|\/)(node_modules|vendor|third_party|dist|build|target|out|\.next|coverage|\.git)\//
const LOCKFILE =
  /(^|\/)(bun\.lockb?|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|go\.sum|poetry\.lock|composer\.lock|Gemfile\.lock)$/

/** Whether a path is worth indexing before reading it. */
export function indexablePath(path: string) {
  return !VENDORED.test(path) && !LOCKFILE.test(path)
}

/** Text, not binary: no NUL in the first 8 KB. */
export function isText(bytes: Uint8Array) {
  const n = Math.min(bytes.length, 8192)
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return false
  return true
}

/** Words of an identifier: `parseQuery` → parse, query; `MAX_BYTES` → max, bytes. */
function partsOf(word: string): Array<string> {
  return word
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_\-.$]+/)
    .filter(Boolean)
}

/** The tokens of a text: whole identifiers and their parts, lowercased. */
export function tokenize(text: string): Array<string> {
  const out: Array<string> = []
  for (const m of text.matchAll(/[A-Za-z_$][\w$]*|\d+/g)) {
    const w = m[0]
    if (w.length < 2 || w.length > 64) continue
    out.push(w.toLowerCase())
    const parts = partsOf(w)
    if (parts.length > 1)
      for (const p of parts) if (p.length > 1) out.push(p.toLowerCase())
  }
  return out
}

const SYMBOL =
  /(?:^|\s)(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?|class|interface|type|enum|struct|trait|impl|def|fn|func|module|const|let|var)\s+([A-Za-z_$][\w$]*)/gm

/** The trigrams of a text: runs of three letters or digits, lowercased, each once. */
export function gramsOf(text: string, max = Infinity): Array<string> {
  const out = new Set<string>()
  for (const m of text.toLowerCase().matchAll(/[a-z0-9]{3,}/g)) {
    const w = m[0]
    for (let i = 0; i + 3 <= w.length; i++) {
      out.add(w.slice(i, i + 3))
      if (out.size >= max) return [...out]
    }
  }
  return [...out]
}

/** Names a file defines, as far as a pattern can tell. */
export function symbolsOf(text: string): Array<string> {
  const out = new Set<string>()
  for (const m of text.matchAll(SYMBOL)) {
    out.add(m[1])
    if (out.size >= SYMBOLS_MAX) break
  }
  return [...out]
}

/** The index entry of one file, or null when it is not text. */
export function codeDocOf(path: string, bytes: Uint8Array): CodeDoc | null {
  if (bytes.length > CODE_MAX_BYTES || !isText(bytes)) return null
  const text = new TextDecoder().decode(bytes)
  const symbols = symbolsOf(text)
  const seen = new Set<string>()
  let tokens = ''
  // The path and the symbols first, so they are never cut.
  for (const t of [
    ...tokenize(path),
    ...symbols.flatMap(tokenize),
    ...tokenize(text),
  ]) {
    if (seen.has(t)) continue
    if (tokens.length + t.length + 1 > TOKENS_MAX) break
    seen.add(t)
    tokens += tokens ? ` ${t}` : t
  }
  // The path's trigrams first, then the text's.
  const grams = gramsOf(`${path}\n${text}`, GRAMS_MAX / 4).join(' ')
  return {
    path,
    lang: languageOf(path),
    size: bytes.length,
    tokens,
    grams,
    symbols,
  }
}

export type CodeQuery = {
  terms: Array<string>
  phrases: Array<string>
  /** Trigrams every quoted phrase needs: a phrase matches anywhere, inside a word too. */
  grams: Array<string>
  /** `/pattern/` or `/pattern/i`: read file by file in one repository. */
  regex: { source: string; flags: string } | null
  repo: Array<string>
  org: Array<string>
  path: Array<string>
  lang: Array<string>
  branch: string | null
}

/** Longest regular expression accepted. */
export const REGEX_MAX = 200

/**
 * Why a regular expression is refused, or null. One that nests repeats
 * (`(a+)+`) can take exponential time on a line, so it is refused.
 */
export function regexProblem(r: { source: string; flags: string }) {
  if (r.source.length > REGEX_MAX)
    return `A regular expression is at most ${REGEX_MAX} characters.`
  if (/\((?:[^()\\]|\\.)*[*+}](?:[^()\\]|\\.)*\)\s*[*+{]/.test(r.source))
    return 'A repeat inside a repeated group, like (a+)+, can take forever; write it without one.'
  if (/\\[1-9]/.test(r.source)) return 'Back-references are not supported.'
  try {
    new RegExp(r.source, r.flags)
  } catch (e) {
    return `Not a regular expression: ${(e as Error).message}`
  }
  return null
}

/**
 * `free text "exact phrase" /regex/ repo:dana/gitfs org:northwind path:src
 * lang:rust branch:main`. Terms all match as tokens; a phrase is a substring
 * found by trigrams and checked in the file itself.
 */
export function parseCodeQuery(q: string): CodeQuery {
  const out: CodeQuery = {
    terms: [],
    phrases: [],
    grams: [],
    regex: null,
    repo: [],
    org: [],
    path: [],
    lang: [],
    branch: null,
  }
  for (const m of q.matchAll(
    /(\w+):("[^"]*"|\S+)|"([^"]+)"|(?<![^\s])\/((?:\\.|[^/\\])+)\/(i?)(?!\S)|(\S+)/g,
  )) {
    if (m[3]) {
      out.phrases.push(m[3])
      const grams = gramsOf(m[3])
      // Too short for a trigram: find it by its tokens instead.
      if (grams.length) out.grams.push(...grams)
      else for (const t of tokenize(m[3])) out.terms.push(t)
      continue
    }
    if (m[4]) {
      out.regex = { source: m[4], flags: m[5] }
      continue
    }
    if (m[1]) {
      const key = m[1].toLowerCase()
      const value = m[2].replace(/^"|"$/g, '')
      if (key === 'repo') out.repo.push(value.toLowerCase())
      else if (key === 'org' || key === 'owner')
        out.org.push(value.toLowerCase())
      else if (key === 'path') out.path.push(value.replace(/^\/+/, ''))
      else if (key === 'lang' || key === 'language')
        out.lang.push(value.toLowerCase())
      else if (key === 'branch') out.branch = value
      else for (const t of tokenize(m[0])) out.terms.push(t)
      continue
    }
    for (const t of tokenize(m[6])) out.terms.push(t)
  }
  out.terms = [...new Set(out.terms)]
  out.grams = [...new Set(out.grams)]
  return out
}

/** Whether an entry passes the qualifiers a full-text index cannot apply. */
export function passes(
  q: CodeQuery,
  repo: string,
  doc: Pick<CodeDoc, 'path' | 'lang' | 'tokens' | 'grams'>,
) {
  const r = repo.toLowerCase()
  if (q.repo.length && !q.repo.includes(r)) return false
  if (q.org.length && !q.org.includes(r.split('/')[0])) return false
  if (
    q.path.length &&
    !q.path.some((p) => doc.path.startsWith(p) || doc.path.includes(`/${p}`))
  )
    return false
  if (q.lang.length && !q.lang.includes((doc.lang ?? '').toLowerCase()))
    return false
  if (q.terms.length) {
    const have = new Set(doc.tokens.split(' '))
    const tokens = doc.tokens.split(' ')
    // Every term is a token; the last may be the start of one.
    const last = q.terms.length - 1
    for (const [i, t] of q.terms.entries())
      if (!have.has(t) && !(i === last && tokens.some((x) => x.startsWith(t))))
        return false
  }
  // An entry from before trigrams says nothing: the file is read anyway.
  if (q.grams.length && doc.grams !== undefined) {
    const have = new Set(doc.grams.split(' '))
    if (!q.grams.every((g) => have.has(g))) return false
  }
  return true
}

/** A few of a query's trigrams, spread out, for a full-text index that takes 16 terms. */
export function gramsToSearch(q: CodeQuery, max = 16) {
  if (q.grams.length <= max) return q.grams
  const step = q.grams.length / max
  return Array.from({ length: max }, (_, i) => q.grams[Math.floor(i * step)])
}

/** Higher first: the file's name, then its path, then its symbols. */
export function scoreOf(q: CodeQuery, doc: Pick<CodeDoc, 'path' | 'symbols'>) {
  const name = (doc.path.split('/').pop() ?? '').toLowerCase()
  const path = doc.path.toLowerCase()
  const symbols = new Set(doc.symbols.flatMap(tokenize))
  let s = 0
  for (const p of q.phrases) {
    const low = p.toLowerCase()
    if (name.includes(low)) s += 8
    else if (path.includes(low)) s += 4
  }
  for (const t of q.terms) {
    if (name.includes(t)) s += 8
    else if (path.includes(t)) s += 4
    if (symbols.has(t)) s += 2
  }
  return s
}

export type LineMatch = { line: number; text: string }

/** A regular expression reads at most this much of a line. */
const LINE_MAX = 1000

/** Whether a regular expression matches some line of the text. */
export function hasRegex(text: string, q: CodeQuery) {
  if (!q.regex) return true
  const re = new RegExp(q.regex.source, q.regex.flags)
  for (const l of text.split('\n'))
    if (re.test(l.slice(0, LINE_MAX))) return true
  return false
}

/** Lines that hold a phrase, else every term; at most `max`, each cut to 200 characters. */
export function matchingLines(
  text: string,
  q: CodeQuery,
  max = 3,
): Array<LineMatch> {
  const out: Array<LineMatch> = []
  const phrases = q.phrases.map((p) => p.toLowerCase())
  const lines = text.split('\n')
  const re = q.regex ? new RegExp(q.regex.source, q.regex.flags) : null
  const want = (l: string) => {
    if (re && !re.test(l.slice(0, LINE_MAX))) return false
    if (re && !phrases.length && !q.terms.length) return true
    const low = l.toLowerCase()
    if (phrases.length) return phrases.some((p) => low.includes(p))
    const toks = new Set(tokenize(l))
    return (
      q.terms.length > 0 && q.terms.some((t) => toks.has(t) || low.includes(t))
    )
  }
  for (const [i, l] of lines.entries()) {
    if (!want(l)) continue
    out.push({ line: i + 1, text: l.length > 200 ? `${l.slice(0, 200)}…` : l })
    if (out.length >= max) break
  }
  return out
}

/** Whether every exact phrase is in the text, ignoring case. */
export function hasPhrases(text: string, q: CodeQuery) {
  const low = text.toLowerCase()
  return q.phrases.every((p) => low.includes(p.toLowerCase()))
}

/** How far a repository's code is indexed. */
export type CodeIndexState = {
  branch: string
  /** The commit indexed; null until the first pass ends. */
  sha: string | null
  files: number
  updated: number | null
  /** A full pass is due. */
  wanted: boolean
}

/** A file that matches, before its lines are read. */
export type CodeHit = {
  repo: string
  sha: string | null
  branch: string
  doc: CodeDoc
  score: number
  updated: number
}

/** Hits ranked: name and path, then symbols, then the newest repository. */
export function rankHits(hits: Array<CodeHit>) {
  return hits.sort(
    (x, y) =>
      y.score - x.score ||
      y.updated - x.updated ||
      (x.repo + x.doc.path < y.repo + y.doc.path ? -1 : 1),
  )
}
