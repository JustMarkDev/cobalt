/**
 * A file merged with git's conflict markers, resolved one block at a time,
 * and what is still wrong with it before it can be sent.
 */

const BLOCK = /^<{7} [^\n]*\n([\s\S]*?)^={7}\n([\s\S]*?)^>{7} [^\n]*(?:\n|$)/gm

export type Side = 'base' | 'change' | 'both'

/** The conflict blocks, in order: what the base has, what the change has. */
export function blocks(text: string): Array<{ base: string; change: string }> {
  return [...text.matchAll(BLOCK)].map((m) => ({ base: m[1], change: m[2] }))
}

const pick = (base: string, change: string, side: Side) =>
  side === 'base' ? base : side === 'change' ? change : base + change

/** Block `index` (counted from 0) replaced by one side, or both. */
export function resolveBlock(text: string, index: number, side: Side) {
  let i = 0
  return text.replace(BLOCK, (whole, base: string, change: string) =>
    i++ === index ? pick(base, change, side) : whole,
  )
}

/** Every block replaced by the same side. */
export function resolveAll(text: string, side: Side) {
  return text.replace(BLOCK, (_, base: string, change: string) =>
    pick(base, change, side),
  )
}

export type Problem = {
  line: number
  level: 'error' | 'warning'
  message: string
}

const MARKER = /^(<{7}( |$)|={7}$|>{7}( |$)|\|{7}( |$))/

/** The 1-based line of character `at`. */
const lineAt = (text: string, at: number) =>
  text.slice(0, at).split('\n').length

const BRACKETS =
  /\.(c|cc|cpp|cs|css|go|h|hpp|java|js|jsx|json|kt|mjs|cjs|rs|scss|swift|ts|tsx|zig)$/i
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' }

/**
 * Brackets that do not pair up, outside strings and comments. A rough
 * check, so it warns and never blocks.
 */
function bracketProblems(text: string): Array<Problem> {
  const open: Array<{ ch: string; at: number }> = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    const next = text[i + 1]
    if (ch === '/' && next === '/') {
      const end = text.indexOf('\n', i)
      i = end < 0 ? text.length : end
      continue
    }
    if (ch === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end < 0 ? text.length : end + 2
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      i++
      while (i < text.length && text[i] !== ch) {
        if (text[i] === '\\') i++
        else if (text[i] === '\n' && ch !== '`') break
        i++
      }
      i++
      continue
    }
    if (ch === '(' || ch === '[' || ch === '{') open.push({ ch, at: i })
    else if (ch in PAIRS) {
      const last = open.at(-1)
      if (last?.ch !== PAIRS[ch])
        return [
          {
            line: lineAt(text, i),
            level: 'warning',
            message: last
              ? `This ${ch} closes the ${last.ch} opened on line ${lineAt(text, last.at)}.`
              : `This ${ch} closes nothing.`,
          },
        ]
      open.pop()
    }
    i++
  }
  const left = open.at(-1)
  return left
    ? [
        {
          line: lineAt(text, left.at),
          level: 'warning',
          message: `This ${left.ch} is never closed.`,
        },
      ]
    : []
}

/** What is wrong with a resolved file: markers, and broken syntax. */
export function problemsOf(path: string, text: string): Array<Problem> {
  const out: Array<Problem> = []
  text.split('\n').forEach((l, i) => {
    if (MARKER.test(l))
      out.push({
        line: i + 1,
        level: 'error',
        message: 'A conflict marker is still here.',
      })
  })
  if (out.length) return out
  if (/\.json$/i.test(path) && text.trim()) {
    try {
      JSON.parse(text)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      const at = /position (\d+)/.exec(msg)
      const line = /line (\d+)/.exec(msg)
      out.push({
        line: line ? Number(line[1]) : at ? lineAt(text, Number(at[1])) : 1,
        level: 'error',
        message: `Not valid JSON: ${msg.replace(/^JSON Parse error: /, '')}`,
      })
      return out
    }
  }
  if (BRACKETS.test(path)) out.push(...bracketProblems(text))
  return out
}
