import { bytesText } from './size'

// What Git LFS may store, decided in one place. The in-memory domain and the
// Convex one both ask it, so a plan limit cannot mean two things.

export type LfsObject = { oid: string; size: number }

export type LfsStored = { size: number; ready: boolean }

export type LfsVerdict =
  | { oid: string; size: number; act: 'upload' | 'download' | 'have' }
  | { oid: string; size: number; error: { code: number; message: string } }

export const isOid = (s: string): boolean => /^[0-9a-f]{64}$/.test(s)

export type LfsJudgement = {
  operation: 'upload' | 'download'
  objects: ReadonlyArray<LfsObject>
  /** What this repository already has, by oid. */
  stored: ReadonlyMap<string, LfsStored>
  caps: { fileBytes: number; repoBytes: number }
  /** LFS bytes this repository already holds. */
  repoBytes: number
  /** How much more the account may store, over everything it has. */
  roomBytes: number
}

const refuse = (
  o: LfsObject,
  code: number,
  message: string,
): Extract<LfsVerdict, { error: unknown }> => ({
  oid: o.oid,
  size: o.size,
  error: { code, message },
})

export function judgeLfs(j: LfsJudgement): Array<LfsVerdict> {
  const verdicts: Array<LfsVerdict> = []
  const taken = new Map<string, LfsVerdict>()
  let added = 0
  for (const o of j.objects) {
    const again = taken.get(o.oid)
    if (again && 'act' in again && again.size === o.size) {
      verdicts.push(again)
      continue
    }
    const v = judgeOne(o, j, added)
    if ('act' in v && v.act === 'upload') added += o.size
    taken.set(o.oid, v)
    verdicts.push(v)
  }
  return verdicts
}

function judgeOne(o: LfsObject, j: LfsJudgement, added: number): LfsVerdict {
  if (!isOid(o.oid) || !Number.isSafeInteger(o.size) || o.size < 0)
    return refuse(o, 422, 'The object id or size is not valid.')
  const have = j.stored.get(o.oid)
  if (j.operation === 'download') {
    if (!have?.ready) return refuse(o, 404, 'This object does not exist.')
    return { oid: o.oid, size: have.size, act: 'download' }
  }
  // Git LFS never sends an empty file, and there is nothing to keep of one.
  if (o.size === 0) return { oid: o.oid, size: 0, act: 'have' }
  if (have?.ready) {
    if (have.size !== o.size)
      return refuse(o, 422, 'An object with this id exists, with another size.')
    return { oid: o.oid, size: o.size, act: 'have' }
  }
  if (o.size > j.caps.fileBytes)
    return refuse(
      o,
      422,
      `This file is ${bytesText(o.size)}, and one LFS file may be at most ${bytesText(j.caps.fileBytes)} on this plan.`,
    )
  if (j.repoBytes + added + o.size > j.caps.repoBytes)
    return refuse(
      o,
      507,
      `This repository may keep ${bytesText(j.caps.repoBytes)} of LFS files on this plan, and ${bytesText(j.repoBytes)} is used.`,
    )
  if (added + o.size > j.roomBytes)
    return refuse(
      o,
      507,
      `The account has ${bytesText(Math.max(0, j.roomBytes))} of storage left, which is not enough for this file.`,
    )
  return { oid: o.oid, size: o.size, act: 'upload' }
}
