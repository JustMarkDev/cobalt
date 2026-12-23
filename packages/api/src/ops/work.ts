import { Effect } from 'effect'
import { z } from 'zod'
import { pageSorted } from '../cursor'
import { INBOX_MAX } from '../inbox'
import { Domain, defineOp } from '../registry'
import * as S from '../schemas'
import {
  involves,
  matches,
  sortKey,
  sortWork,
  workFromDoc,
  workFromNeed,
  workFromNotification,
} from '../work'
import { afterOf, fp, listOf, pageShape } from './common'
import type { DomainPort } from '../domain/port'
import type { Principal } from '../auth'
import type { WorkFilter, WorkItem, WorkSection } from '../work'

const read = {
  tags: ['notifications'],
  auth: 'required' as const,
  pool: 'read' as const,
  safety: 'read' as const,
  idempotent: true,
}

/** A person's notifications are few; past this the oldest are not listed. */
const NOTES_MAX = 1000

async function needs(d: DomainPort, p: Principal) {
  return (await d.inbox(p, INBOX_MAX)).items.map(workFromNeed)
}

async function everything(d: DomainPort, p: Principal) {
  const accounts = new Set(
    (await d.listAccounts(p)).map((a) => a.handle.toLowerCase()),
  )
  const watched = {
    repos: new Map<string, 'all' | 'participating' | 'none'>(),
    subjects: new Map<string, 'all' | 'participating' | 'none'>(),
  }
  for (const w of await d.listWatches(p))
    if (w.subject)
      watched.subjects.set(`${w.repo.toLowerCase()}#${w.subject}`, w.level)
    else watched.repos.set(w.repo.toLowerCase(), w.level)
  const can = d.canSee(p)
  const allowed = new Map<string, boolean>()
  const hidden = new Map<string, Set<number>>()
  const out: Array<WorkItem> = []
  for (const doc of d.svc.search.all()) {
    if (!involves(doc, p.handle, accounts, watched)) continue
    if (doc.type === 'change' && !p.scopes.has('pulls:read')) continue
    if (doc.type === 'issue' && !p.scopes.has('issues:read')) continue
    let ok = allowed.get(doc.repo)
    if (ok === undefined) allowed.set(doc.repo, (ok = await can(doc.repo)))
    if (!ok) continue
    if (doc.type === 'change' && doc.number !== null) {
      let h = hidden.get(doc.repo)
      if (!h)
        hidden.set(
          doc.repo,
          (h = await d.hiddenChanges(await d.repoIdForHistory(doc.repo), p)),
        )
      if (h.has(doc.number)) continue
    }
    out.push(workFromDoc(doc))
  }
  return out
}

async function notifications(d: DomainPort, p: Principal) {
  const out: Array<WorkItem> = []
  let after = null
  do {
    const page = await d.listNotifications(p, { after, limit: 100 })
    out.push(...page.items.map(workFromNotification))
    after = page.next
  } while (after && out.length < NOTES_MAX)
  return out
}

const loaders: Record<
  WorkSection,
  (d: DomainPort, p: Principal) => Promise<Array<WorkItem>>
> = { needs, everything, notifications }

const filterShape = {
  repo: z
    .string()
    .regex(/^[^/\s]+\/[^/\s]+$/)
    .optional()
    .describe('Only this repository, `owner/name`'),
  type: z.enum(S.workTypes).optional().describe('Only this kind of subject'),
  state: z
    .string()
    .max(32)
    .optional()
    .describe(
      'Only this state. In `everything` the default is `open` and `draft`; give `landed`, `abandoned` or `closed` for the rest. For notifications, `unread` or `read`',
    ),
  author: z.string().max(64).optional().describe('Only work opened by them'),
  label: z.string().max(64).optional().describe('Only work with this label'),
}

export const listWork = defineOp({
  ...read,
  id: 'work.list',
  summary: 'Your work queue',
  description:
    'One queue in three sections. `needs`: what waits on you, most costly first (the inbox). `everything`: open changes and issues you opened, are assigned, that live in your accounts or that you watch at `all`, newest first; what you watch at `none` is left out. `notifications`: what happened, newest first. Filters narrow any section; an item without the field a filter asks about is left out.',
  method: 'GET',
  path: '/work',
  query: z.strictObject({
    ...pageShape,
    section: z
      .enum(S.workSections)
      .default('needs')
      .describe('Which part of the queue'),
    ...filterShape,
  }),
  response: S.listOf(S.WorkItem),
  errors: ['cursor_mismatch'],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const q = ctx.query
      const filter: WorkFilter = {
        repo: q.repo,
        type: q.type,
        state: q.state,
        author: q.author,
        label: q.label,
      }
      const f = fp(
        'work.list',
        ctx.principal?.handle,
        q.section,
        q.repo,
        q.type,
        q.state,
        q.author,
        q.label,
      )
      const page = yield* run(async (d) => {
        const all = sortWork(
          (await loaders[q.section](d, ctx.principal!)).filter((x) =>
            matches(x, filter),
          ),
        )
        return pageSorted(all, sortKey, (x) => x.id, {
          limit: q.limit,
          after: afterOf(q.cursor, f),
          desc: false,
        })
      })
      return listOf(page.items, page.next, f)
    }),
})

export const countWork = defineOp({
  ...read,
  id: 'work.counts',
  summary: 'How much is in each part of your queue',
  description:
    'For badges and tabs: needs, open work that involves you, and unread notifications. Takes the same filters as `work.list`.',
  method: 'GET',
  path: '/work/counts',
  query: z.strictObject(filterShape),
  response: S.WorkCounts,
  errors: [],
  handler: (ctx) =>
    Effect.gen(function* () {
      const { run } = yield* Domain
      const filter: WorkFilter = ctx.query
      return yield* run(async (d) => {
        const p = ctx.principal!
        const [n, e, notes] = await Promise.all([
          needs(d, p),
          everything(d, p),
          notifications(d, p),
        ])
        return {
          object: 'work_counts' as const,
          needs: n.filter((x) => matches(x, filter)).length,
          everything: e.filter((x) => matches(x, filter)).length,
          unread: notes.filter((x) => x.unread && matches(x, filter)).length,
        }
      })
    }),
})

export const workOps = [listWork, countWork]
