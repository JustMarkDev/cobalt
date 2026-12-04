/** Repository topics, shared by both stores. */

export const MAX_TOPICS = 20
export const TOPIC = /^[a-z0-9][a-z0-9-]{0,34}$/

/** Lowercase, trimmed, without repeats, in the order given. */
export function normalizeTopics(list: ReadonlyArray<string>): Array<string> {
  const out: Array<string> = []
  for (const t of list) {
    const x = t.trim().toLowerCase()
    if (x && !out.includes(x)) out.push(x)
  }
  return out
}
