import { ownersForChange } from '@cobaltforge/api/codeowners'
import { touchedFiles } from '@cobaltforge/api/paths'
import { notify } from '../forge/notifications'
import { accountByHandle } from './access'
import { actorFor } from './events'
import { loadPolicy } from './changes'
import type { StoredCodeowners } from '@cobaltforge/api/codeowners'
import type { ChangeRec } from './changeTypes'
import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

export async function codeownersOf(
  ctx: QueryCtx,
  repo: Doc<'repos'>,
): Promise<StoredCodeowners | null> {
  const doc = (await loadPolicy(ctx, repo)).doc
  return doc?.codeowners
    ? (JSON.parse(doc.codeowners) as StoredCodeowners)
    : null
}

/**
 * Ask the code owners of what the change touches to review it, once each:
 * people the repository's CODEOWNERS names, teams expanded. The caller saves.
 */
export async function askOwners(
  ctx: MutationCtx,
  repo: Doc<'repos'>,
  c: ChangeRec,
) {
  const stored = await codeownersOf(ctx, repo)
  if (!stored) return
  const head = c.patchSets[c.patchSets.length - 1]
  const { reviewers } = ownersForChange(
    stored,
    touchedFiles(head),
    c.author.handle,
  )
  const had = new Set((c.requested ?? []).map((a) => a.handle))
  const added: Array<string> = []
  for (const h of reviewers)
    if (!had.has(h) && (await accountByHandle(ctx, h))?.kind === 'person')
      added.push(h)
  if (!added.length) return
  const actors = []
  for (const h of added) actors.push(await actorFor(ctx, h))
  c.requested = [...(c.requested ?? []), ...actors]
  const full = `${repo.owner}/${repo.name}`
  for (const h of added)
    await notify(ctx, h, {
      kind: 'review',
      title: `${c.author.handle} asks for your review on #${c.number} ${c.title}: you own files it changes`,
      repo: full,
      path: `/${full}/changes?n=${c.number}`,
    })
}
