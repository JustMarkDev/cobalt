import { CODE_MAX_FILES, codeDocOf, indexablePath } from './code-search'
import type { CodeDoc } from './code-search'
import type { DomainPort } from './domain/port'

const BATCH = 15
const EMPTY = '0'.repeat(40)

/**
 * Bring a repository's code index to the tip of its default branch: only
 * the files a push changed, or every file on a first or asked-for pass.
 * Null when it was already there.
 */
export async function indexRepo(d: DomainPort, full: string) {
  const git = d.svc.git
  const st = await d.codeIndexState(full)
  const head =
    (await git.commits(full, 1, { ref: st.branch }).catch(() => []))[0]?.sha ??
    null
  if (!head) {
    if (st.sha === EMPTY && !st.wanted) return null
    await d.putCodeIndex(full, {
      docs: [],
      removed: [],
      done: { sha: EMPTY, branch: st.branch, files: 0 },
    })
    return { sha: EMPTY, files: 0, read: 0 }
  }
  if (!st.wanted && st.sha === head) return null
  const listed = await git.files(full, head)
  const all = listed.paths.filter(indexablePath).slice(0, CODE_MAX_FILES)
  const keep = new Set(all)
  let read: Array<string> = all
  const removed: Array<string> = []
  const full_pass = st.wanted || !st.sha || st.sha === EMPTY
  if (!full_pass) {
    try {
      const diff = await git.compare(full, st.sha!, head)
      read = []
      for (const f of diff.files) {
        if (f.state === 'deleted' || !keep.has(f.path)) removed.push(f.path)
        else read.push(f.path)
      }
    } catch {
      // The old commit is gone (a forced push): read everything.
      read = all
    }
  }
  if (full_pass || read === all) {
    let after: string | null = null
    do {
      const page = await d.codeIndexPaths(full, after)
      for (const p of page.paths) if (!keep.has(p)) removed.push(p)
      after = page.next
    } while (after)
  }
  let docs: Array<CodeDoc> = []
  const flush = async (done: boolean) => {
    await d.putCodeIndex(full, {
      docs,
      removed: removed.splice(0, removed.length),
      done: done ? { sha: head, branch: st.branch, files: all.length } : null,
    })
    docs = []
  }
  for (const path of read) {
    const bytes = await git.blob(full, path, head).catch(() => null)
    const doc = bytes ? codeDocOf(path, bytes) : null
    if (doc) docs.push(doc)
    else removed.push(path)
    if (docs.length >= BATCH || removed.length >= 100) await flush(false)
  }
  await flush(true)
  return { sha: head, files: all.length, read: read.length }
}

/** Index a few repositories that were never indexed or asked for again. */
export async function indexPending(
  d: DomainPort,
  limit: number,
  wanted = false,
) {
  const done: Array<string> = []
  for (const full of await d.codeIndexPending(limit, wanted)) {
    try {
      await indexRepo(d, full)
      done.push(full)
    } catch (e) {
      console.error('[code] could not index', full, e)
    }
  }
  return done
}

export async function indexAllPending(
  d: DomainPort,
  limit: number,
  wanted: boolean,
) {
  const seen = new Set<string>()
  for (;;) {
    const fresh = (await indexPending(d, limit, wanted)).filter(
      (full) => !seen.has(full),
    )
    if (!fresh.length) return
    for (const full of fresh) seen.add(full)
  }
}
