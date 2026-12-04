import { ApiError } from './problem'
import { isOid } from './lfs-rules'
import { lfsKey } from './stores/lfs-store'
import type { Principal } from './auth'
import type { DomainPort } from './domain/port'
import type { LfsStore } from './stores/lfs-store'

// Git LFS over HTTP: the batch API, and the "basic" transfer that goes with
// it. A client finds this at <repository>.git/info/lfs and signs in with the
// same token it uses for Git, so every address below is checked the way a
// clone or a push is. https://github.com/git-lfs/git-lfs/blob/main/docs/api

export type LfsOptions = {
  domain: Pick<DomainPort, 'lfsBatch' | 'lfsObject' | 'lfsStored'>
  store: LfsStore
  /** Where clients are sent to move bytes. Defaults to where they asked. */
  origin?: string
}

const TYPE = 'application/vnd.git-lfs+json'

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': TYPE, 'cache-control': 'no-store' },
  })
}

const problem = (status: number, message: string) => json(status, { message })

function originOf(req: Request): string {
  const url = new URL(req.url)
  const proto =
    req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ||
    url.protocol.slice(0, -1)
  const host =
    req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || url.host
  return `${proto}://${host}`
}

// What the domain refuses with, in the words an LFS client prints.
function failure(e: unknown): Response {
  if (!(e instanceof ApiError)) throw e
  const hint = e.hint ? ` ${e.hint}` : ''
  if (e.code === 'not_found' || e.code === 'moved')
    return problem(404, 'Repository not found.')
  if (e.code === 'forbidden')
    return problem(403, 'You can read this repository but not write to it.')
  if (e.code === 'read_only' || e.code === 'plan_required')
    return problem(403, `${e.detail}${hint}`)
  throw e
}

type Route = { owner: string; name: string; rest: string }

export function createLfs(o: LfsOptions) {
  const batch = async (req: Request, r: Route, p: Principal) => {
    let body: { operation?: unknown; objects?: unknown; transfers?: unknown }
    try {
      body = (await req.json()) as typeof body
    } catch {
      return problem(422, 'The request is not valid JSON.')
    }
    const operation = body.operation
    if (operation !== 'upload' && operation !== 'download')
      return problem(422, 'operation must be "upload" or "download".')
    if (!Array.isArray(body.objects))
      return problem(422, 'objects must be a list.')
    if (
      Array.isArray(body.transfers) &&
      body.transfers.length > 0 &&
      !body.transfers.includes('basic')
    )
      return problem(422, 'Only the "basic" transfer is supported.')
    if (body.objects.length > 1000)
      return problem(413, 'Ask for at most 1000 objects at a time.')
    const objects = (body.objects as Array<unknown>)
      .filter(
        (x): x is { oid?: unknown; size?: unknown } =>
          !!x && typeof x === 'object',
      )
      .map((x) => ({
        oid: typeof x.oid === 'string' ? x.oid : '',
        size: Number(x.size),
      }))
    const scope = operation === 'upload' ? 'repo:write' : 'repo:read'
    if (!p.scopes.has(scope)) return problem(403, `This token has no ${scope}.`)
    let out
    try {
      out = await o.domain.lfsBatch(r.owner, r.name, p, operation, objects)
    } catch (e) {
      return failure(e)
    }
    const base = `${o.origin ?? originOf(req)}/${r.owner}/${r.name}.git/info/lfs/objects`
    return json(200, {
      transfer: 'basic',
      hash_algo: 'sha256',
      objects: out.verdicts.map((v) => {
        if ('error' in v) return { oid: v.oid, size: v.size, error: v.error }
        if (v.act === 'have') return { oid: v.oid, size: v.size }
        // No `authenticated`: that tells a client the address carries its own
        // sign-in, and ours wants the token it already used for the batch.
        return {
          oid: v.oid,
          size: v.size,
          actions: {
            [v.act]: { href: `${base}/${v.oid}`, expires_in: 3600 },
          },
        }
      }),
    })
  }

  const download = async (r: Route, oid: string, p: Principal) => {
    if (!p.scopes.has('repo:read'))
      return problem(403, 'This token has no repo:read.')
    let at
    try {
      at = await o.domain.lfsObject(r.owner, r.name, p, oid, 'download')
    } catch (e) {
      return failure(e)
    }
    if (!at.found) return problem(404, 'This object does not exist.')
    const file = await o.store.get(lfsKey(at.storeId, oid))
    if (!file) return problem(404, 'This object is not available.')
    return new Response(file.body, {
      headers: {
        'content-type': 'application/octet-stream',
        'content-length': String(file.size),
        'cache-control': 'private, no-store',
      },
    })
  }

  const upload = async (req: Request, r: Route, oid: string, p: Principal) => {
    if (!p.scopes.has('repo:write'))
      return problem(403, 'This token has no repo:write.')
    let at
    try {
      at = await o.domain.lfsObject(r.owner, r.name, p, oid, 'upload')
    } catch (e) {
      return failure(e)
    }
    if (!at.found)
      return problem(
        404,
        'This upload was not asked for. Start with a batch request.',
      )
    if (at.ready) {
      await req.body?.cancel().catch(() => undefined)
      return new Response(null, { status: 200 })
    }
    const length = req.headers.get('content-length')
    if (length !== null && Number(length) !== at.size)
      return problem(422, `Expected ${at.size} bytes, got ${length}.`)
    if (!req.body) return problem(422, 'There is no file in this request.')
    const key = lfsKey(at.storeId, oid)
    const result = await o.store.put(key, req.body, { oid, size: at.size })
    if (result === 'size')
      return problem(422, `The file is not ${at.size} bytes.`)
    if (result === 'hash')
      return problem(422, 'The file does not match its id (its sha-256).')
    let kept
    try {
      kept = await o.domain.lfsStored(r.owner, r.name, p, oid)
    } catch (e) {
      await o.store.delete(key)
      return failure(e)
    }
    if (!kept.ok) {
      await o.store.delete(key)
      return problem(507, kept.message)
    }
    return new Response(null, { status: 200 })
  }

  return async function lfs(req: Request, r: Route, p: Principal) {
    const rest = r.rest
    if (rest === 'objects/batch') {
      if (req.method !== 'POST') return problem(405, 'Use POST.')
      return batch(req, r, p)
    }
    const m = /^objects\/([^/]+)$/.exec(rest)
    if (m) {
      const oid = m[1]
      if (!isOid(oid)) return problem(404, 'This object does not exist.')
      if (req.method === 'GET') return download(r, oid, p)
      if (req.method === 'PUT') return upload(req, r, oid, p)
      return problem(405, 'Use GET or PUT.')
    }
    // File locking is not offered; clients learn it from this and carry on.
    return problem(501, 'File locking is not supported.')
  }
}
