const BLOCK = /^<{7} [^\n]*\n([\s\S]*?)^={7}\n([\s\S]*?)^>{7} [^\n]*(?:\n|$)/gm

export type Side = 'base' | 'change' | 'both'

export function blocks(text: string): Array<{ base: string; change: string }> {
  return [...text.matchAll(BLOCK)].map((m) => ({ base: m[1], change: m[2] }))
}

const pick = (base: string, change: string, side: Side) =>
  side === 'base' ? base : side === 'change' ? change : base + change

export function resolveBlock(text: string, index: number, side: Side) {
  let i = 0
  return text.replace(BLOCK, (whole, base: string, change: string) =>
    i++ === index ? pick(base, change, side) : whole,
  )
}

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

const lineAt = (text: string, at: number) =>
  text.slice(0, at).split('\n').length

const BRACKETS =
  /\.(c|cc|cpp|cs|css|go|h|hpp|java|js|jsx|json|kt|mjs|cjs|rs|scss|swift|ts|tsx|zig)$/i
const PAIRS: Record<string, string> = { ')': '(', ']': '[', '}': '{' }
const BEFORE_REGEX = new Set('([{,:;=!?&|+-*%^~<>'.split(''))
const REGEX_WORDS = new Set([
  'return',
  'case',
  'typeof',
  'instanceof',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'yield',
  'await',
  'else',
  'do',
])

function regexAllowed(text: string, at: number): boolean {
  let j = at - 1
  while (j >= 0 && /\s/.test(text[j])) j--
  if (j < 0) return true
  const c = text[j]
  if (/[A-Za-z0-9_$]/.test(c)) {
    let start = j
    while (start > 0 && /[A-Za-z0-9_$]/.test(text[start - 1])) start--
    return REGEX_WORDS.has(text.slice(start, j + 1))
  }
  return BEFORE_REGEX.has(c)
}

function jsonErrorLine(text: string): number {
  let i = 0
  const ws = () => {
    while (i < text.length && /\s/.test(text[i])) i++
  }
  const fail = (): never => {
    throw i
  }
  const value = (): void => {
    ws()
    const c = text[i]
    if (c === '{') {
      i++
      ws()
      if (text[i] === '}') {
        i++
        return
      }
      for (;;) {
        ws()
        if (text[i] !== '"') fail()
        i++
        for (;;) {
          if (i >= text.length) fail()
          const x = text[i++]
          if (x === '\\') {
            if (i >= text.length) fail()
            i++
          } else if (x === '"') break
          else if (x === '\n' || x < ' ') fail()
        }
        ws()
        if (text[i] !== ':') fail()
        i++
        value()
        ws()
        if (text[i] === ',') {
          i++
          continue
        }
        if (text[i] === '}') {
          i++
          return
        }
        fail()
      }
    }
    if (c === '[') {
      i++
      ws()
      if (text[i] === ']') {
        i++
        return
      }
      for (;;) {
        value()
        ws()
        if (text[i] === ',') {
          i++
          continue
        }
        if (text[i] === ']') {
          i++
          return
        }
        fail()
      }
    }
    if (c === '"') {
      i++
      for (;;) {
        if (i >= text.length) fail()
        const x = text[i++]
        if (x === '\\') {
          if (i >= text.length) fail()
          i++
        } else if (x === '"') return
        else if (x === '\n' || x < ' ') fail()
      }
    }
    if (c === '-' || (c >= '0' && c <= '9')) {
      const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i))
      if (!m) fail()
      i += m![0].length
      return
    }
    for (const word of ['true', 'false', 'null']) {
      if (text.startsWith(word, i)) {
        i += word.length
        return
      }
    }
    fail()
  }
  try {
    value()
    ws()
    if (i < text.length) fail()
  } catch (at) {
    if (typeof at !== 'number') throw at
    return lineAt(text, Math.min(at, text.length))
  }
  return 1
}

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
    if (ch === '/' && regexAllowed(text, i)) {
      i++
      let inClass = false
      while (i < text.length) {
        const c = text[i]
        if (c === '\\') {
          i += 2
          continue
        }
        if (c === '\n') break
        if (c === '[') inClass = true
        else if (c === ']') inClass = false
        else if (c === '/' && !inClass) {
          i++
          break
        }
        i++
      }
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
        line: line
          ? Number(line[1])
          : at
            ? lineAt(text, Number(at[1]))
            : jsonErrorLine(text),
        level: 'error',
        message: `Not valid JSON: ${msg.replace(/^JSON Parse error: /, '')}`,
      })
      return out
    }
  }
  if (BRACKETS.test(path)) out.push(...bracketProblems(text))
  return out
}
