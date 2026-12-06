/**
 * A three-way merge of text, line by line, as `git merge-file` does it: what
 * one side changed from the common ancestor is taken; where both changed the
 * same lines differently, it is a conflict. Shared by conflict resolution,
 * the mergeable rule and revert, so they agree whatever the git store.
 */
import { diffArrays } from 'diff'

export type Merge3 =
  | { clean: true; text: string }
  | {
      clean: false
      /** The text with git's conflict markers where the sides disagree. */
      text: string
      conflicts: number
    }

/** For each ancestor line kept in `side`, the line it is there. */
function matches(ancestor: Array<string>, side: Array<string>) {
  const out = new Map<number, number>()
  let i = 0
  let j = 0
  for (const part of diffArrays(ancestor, side)) {
    const n = part.count
    if (part.added) j += n
    else if (part.removed) i += n
    else {
      for (let k = 0; k < n; k++) out.set(i + k, j + k)
      i += n
      j += n
    }
  }
  return out
}

const lines = (s: string) => (s === '' ? [] : s.split(/(?<=\n)/))
const same = (a: Array<string>, b: Array<string>) =>
  a.length === b.length && a.every((x, i) => x === b[i])

/**
 * Merge `ours` and `theirs`, both made from `ancestor`. Labels name the
 * sides in the conflict markers.
 */
export function merge3(
  ancestor: string,
  ours: string,
  theirs: string,
  labels: { ours: string; theirs: string } = { ours: 'ours', theirs: 'theirs' },
): Merge3 {
  if (ours === theirs) return { clean: true, text: ours }
  if (ancestor === ours) return { clean: true, text: theirs }
  if (ancestor === theirs) return { clean: true, text: ours }
  const o = lines(ancestor)
  const a = lines(ours)
  const b = lines(theirs)
  const ma = matches(o, a)
  const mb = matches(o, b)
  const out: Array<string> = []
  let conflicts = 0
  let i = 0
  let ja = 0
  let jb = 0
  const chunk = (i2: number, a2: number, b2: number) => {
    const co = o.slice(i, i2)
    const ca = a.slice(ja, a2)
    const cb = b.slice(jb, b2)
    if (same(ca, co)) out.push(...cb)
    else if (same(cb, co) || same(ca, cb)) out.push(...ca)
    else {
      conflicts++
      const nl = (xs: Array<string>) =>
        xs.length && !xs[xs.length - 1].endsWith('\n') ? [...xs, '\n'] : xs
      out.push(
        `<<<<<<< ${labels.ours}\n`,
        ...nl(ca),
        '=======\n',
        ...nl(cb),
        `>>>>>>> ${labels.theirs}\n`,
      )
    }
  }
  while (i < o.length || ja < a.length || jb < b.length) {
    if (i < o.length && ma.get(i) === ja && mb.get(i) === jb) {
      out.push(o[i])
      i++
      ja++
      jb++
      continue
    }
    // The next ancestor line both sides kept: what lies before it is a chunk.
    let k = i
    while (k < o.length && !(ma.has(k) && mb.has(k))) k++
    if (k >= o.length) {
      chunk(o.length, a.length, b.length)
      i = o.length
      ja = a.length
      jb = b.length
      break
    }
    chunk(k, ma.get(k)!, mb.get(k)!)
    i = k
    ja = ma.get(k)!
    jb = mb.get(k)!
  }
  const text = out.join('')
  return conflicts ? { clean: false, text, conflicts } : { clean: true, text }
}

/** Whether a text still has a conflict marker someone left in. */
export const hasMarkers = (text: string) => /^<{7} |^={7}$|^>{7} /m.test(text)
