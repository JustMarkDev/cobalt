import { principalOf } from './auth'
import { ApiError } from './problem'
import { bytesText } from './size'
import {
  acceptedOf,
  capabilitiesOf,
  commandsOf,
  readAll,
  readHead,
  refusal,
  reportOf,
} from '@cobaltforge/git/receive'
import { PackScanner } from '@cobaltforge/git/pack'
import type { PackFinding } from '@cobaltforge/git/pack'
import type { createLfs } from './lfs'
import type { RefUpdate } from '@cobaltforge/git/receive'
import type { GitRemotes } from '@cobaltforge/git/remote'
import type { Principal } from './auth'
import type { DomainPort } from './domain/port'

type Access = 'read' | 'write'

const routes = new Map<string, Access>([
  ['GET info/refs?service=git-upload-pack', 'read'],
  ['POST git-upload-pack', 'read'],
  ['GET info/refs?service=git-receive-pack', 'write'],
  ['POST git-receive-pack', 'write'],
])

const requestHeaders = [
  'accept',
  'content-type',
  'content-encoding',
  'git-protocol',
  'user-agent',
]
const responseHeaders = ['content-type', 'cache-control']

export type GitHttpOptions = {
  verifyToken: (
    token: string,
    audience: 'api',
  ) => Promise<
    | { ok: true; record: Parameters<typeof principalOf>[0] }
    | { ok: false; reason: string }
  >
  domain: Pick<DomainPort, 'gitAccess'>
  remotes: GitRemotes
  beforeGit?: (full: string, write: boolean) => Promise<void>
  /**
   * After a push through here: the refs the server took. Code Storage's
   * webhook says the same later; recording is idempotent per ref and commit.
   */
  afterPush?: (
    at: { full: string; storeId: string; by: string },
    updates: Array<RefUpdate>,
  ) => Promise<void>
  /**
   * Push protection: given the refs the store took, the ones to refuse (each
   * already moved back), with lines that say why.
   */
  guardPush?: (
    at: { full: string; by: string; defaultBranch: string },
    updates: Array<RefUpdate>,
  ) => Promise<Map<string, Array<string>>>
  /** Git LFS, served under each repository's info/lfs. */
  lfs?: ReturnType<typeof createLfs>
  fetch?: typeof fetch
  log?: (line: Record<string, unknown>) => void
}

const notFound = () =>
  new Response('Not found\n', {
    status: 404,
    headers: { 'content-type': 'text/plain' },
  })

const challenge = () =>
  new Response('Sign in with your cobalt token as the password.\n', {
    status: 401,
    headers: {
      'content-type': 'text/plain',
      'www-authenticate': 'Basic realm="cobalt"',
    },
  })

function tokenOf(req: Request): string | null {
  const header = req.headers.get('authorization')
  if (!header) return null
  const [scheme = '', value = ''] = header.split(' ')
  if (scheme.toLowerCase() === 'bearer') return value || null
  if (scheme.toLowerCase() !== 'basic') return null
  try {
    const text = atob(value)
    const at = text.indexOf(':')
    const pass = at < 0 ? '' : text.slice(at + 1)
    return pass || null
  } catch {
    return null
  }
}

function matchRoute(url: URL) {
  const m = /^\/([^/]+)\/([^/]+?)\.git\/(.+)$/.exec(url.pathname)
  if (!m) return null
  const [, owner = '', name = '', endpoint = ''] = m
  const path = endpoint + url.search
  return { owner, name, path, access: routes.get(path) }
}

/** What git is told when a push is turned away, in the shape it prints. */
function turnedAway(
  finding: PackFinding,
  scanner: PackScanner,
  route: { owner: string; name: string },
  limits: { maxObjectBytes: number; maxPackBytes: number },
): Response {
  const updates = scanner.updates
  const full = `${route.owner}/${route.name}`
  let reason: string
  let message: Array<string>
  if (finding.kind === 'object_too_large') {
    reason = 'file too large'
    message = [
      `${full}: this push has a ${finding.type === 'delta' ? 'file' : finding.type} of ${bytesText(finding.size)}, and the most one object may be is ${bytesText(finding.limit)}.`,
      'Keep big files out of Git history with Git LFS: git lfs track "<pattern>", then commit it again.',
      'If it is already in older commits, rewrite them first (git lfs migrate import).',
    ]
  } else if (finding.kind === 'pack_too_large') {
    reason = 'no room'
    message = [
      `${full}: this push is more than the ${bytesText(limits.maxPackBytes)} this repository and its account have room for.`,
      'Free up space, move large files to Git LFS, or move the account to a bigger plan. See /pricing.',
    ]
  } else {
    reason = 'bad pack'
    message = [
      `${full}: this push could not be read as a Git pack (${finding.reason}).`,
    ]
  }
  return new Response(
    refusal(updates, reason, message, scanner.sideband) as BodyInit,
    {
      status: 200,
      headers: {
        'content-type': 'application/x-git-receive-pack-result',
        'cache-control': 'no-cache',
      },
    },
  )
}

export function createGitHttp(o: GitHttpOptions) {
  const send = o.fetch ?? fetch
  const log = o.log ?? (() => undefined)

  return async function gitHttp(req: Request, ip = 'unknown', as?: Principal) {
    const url = new URL(req.url)
    const route = matchRoute(url)
    if (!route) return notFound()
    const lfs = o.lfs ? /^info\/lfs\/([^?]*)/.exec(route.path)?.[1] : undefined
    const need = routes.get(`${req.method} ${route.path}`)
    if (!need && lfs === undefined) return notFound()

    let principal: Principal
    if (as) principal = as
    else {
      const token = tokenOf(req)
      if (!token) return challenge()
      const found = await o.verifyToken(token, 'api')
      if (!found.ok) return challenge()
      principal = principalOf(found.record)
    }
    if (lfs !== undefined && o.lfs) {
      if (principal.paths) return notFound()
      const res = await o.lfs(
        req,
        { owner: route.owner, name: route.name, rest: lfs },
        principal,
      )
      log({
        user: principal.handle,
        ip,
        repo: `${route.owner}/${route.name}`,
        path: `lfs/${lfs}`,
        status: res.status,
      })
      return res
    }
    if (!need) return notFound()
    const scope = need === 'write' ? 'repo:write' : 'repo:read'
    if (!principal.scopes.has(scope) || principal.paths) return notFound()

    let access: Awaited<ReturnType<DomainPort['gitAccess']>>
    try {
      access = await o.domain.gitAccess(
        route.owner,
        route.name,
        principal,
        need,
      )
    } catch (e) {
      const code = e instanceof ApiError ? e.code : null
      if (code === 'not_found' || code === 'moved') return notFound()
      if (code === 'forbidden')
        return new Response('You can read this repository but not push.\n', {
          status: 403,
          headers: { 'content-type': 'text/plain' },
        })
      if (
        e instanceof ApiError &&
        (code === 'read_only' || code === 'plan_required')
      )
        return new Response(`${e.detail}${e.hint ? `\n${e.hint}` : ''}\n`, {
          status: 403,
          headers: { 'content-type': 'text/plain' },
        })
      throw e
    }

    if (o.beforeGit && route.path.startsWith('info/refs'))
      try {
        await o.beforeGit(`${route.owner}/${route.name}`, need === 'write')
      } catch (e) {
        if (!(e instanceof ApiError)) throw e
        const hint = e.hint ? `\n${e.hint}` : ''
        return new Response(`${e.detail}${hint}\n`, {
          status: 403,
          headers: { 'content-type': 'text/plain' },
        })
      }

    const remote = await o.remotes.open(access.storeId, {
      write: need === 'write',
      subject: principal.handle,
      protect: need === 'write' ? access.defaultBranch : undefined,
    })
    const headers = new Headers({ authorization: remote.authorization })
    for (const name of requestHeaders) {
      const value = req.headers.get(name)
      if (value) headers.set(name, value)
    }
    const receiving =
      req.method === 'POST' && route.path === 'git-receive-pack' && !!req.body
    const pushing =
      req.method === 'POST' &&
      route.path === 'git-receive-pack' &&
      o.afterPush &&
      req.body
    let body = req.method === 'GET' ? null : req.body
    // Git never gzips a push, but the protocol allows it: read it plain, so
    // that what is checked is exactly what Code Storage gets.
    if (receiving && body && req.headers.get('content-encoding') === 'gzip') {
      body = body.pipeThrough(new DecompressionStream('gzip'))
      headers.delete('content-encoding')
    }
    let asked: Promise<Array<RefUpdate> | null> = Promise.resolve(null)
    let head: Promise<Uint8Array> = Promise.resolve(new Uint8Array(0))
    if (pushing && body && !headers.get('content-encoding')) {
      const [up, look] = body.tee()
      body = up
      head = readHead(look, (b) => commandsOf(b) !== null)
      asked = head.then(commandsOf)
    }

    // What a push may bring in is checked as it streams through, and nothing
    // is passed on before it has been read: the pack is never kept, and the
    // first object that is too big ends the push before Code Storage has it.
    const limits = access.pushLimits
    const scanner = limits ? new PackScanner(limits) : null
    let finding: PackFinding | null = null
    if (scanner && body && receiving)
      body = body.pipeThrough(
        new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
          async transform(chunk, ctl) {
            finding = await scanner.push(chunk)
            if (finding) ctl.error(new Error('refused'))
            else ctl.enqueue(chunk)
          },
          flush(ctl) {
            finding = scanner.end()
            if (finding) ctl.error(new Error('refused'))
          },
        }),
      )
    const turnedBack = () =>
      finding && scanner && limits
        ? turnedAway(finding, scanner, route, limits)
        : null
    let res: Response
    try {
      res = await send(`${remote.url}/${route.path}`, {
        method: req.method,
        headers,
        body: body ?? undefined,
        ...(req.method === 'GET' ? {} : { duplex: 'half' }),
      })
    } catch (e) {
      // The stream was ended on purpose, which is why the request failed.
      const turned = turnedBack()
      if (turned) return turned
      throw e
    }
    let answer: ReadableStream<Uint8Array> | Uint8Array | null = res.body
    const full = `${route.owner}/${route.name}`
    if (pushing && res.ok && answer && o.guardPush) {
      // Held until the new commits are scanned: a refused ref is moved back
      // before the pusher hears it was taken.
      const report = await readAll(answer)
      answer = report
      const updates = (await asked) ?? []
      const took = acceptedOf(report)
      const done = updates.filter((u) => took?.has(u.ref))
      const at = { full, storeId: access.storeId, by: principal.handle }
      let refused = new Map<string, Array<string>>()
      try {
        refused = await o.guardPush(
          { full, by: principal.handle, defaultBranch: access.defaultBranch },
          done,
        )
      } catch (e) {
        log({ msg: 'push not scanned', error: String(e) })
      }
      if (refused.size && took) {
        const why = new Map(
          [...refused.keys()].map(
            (ref) => [ref, 'push protection: a secret'] as const,
          ),
        )
        answer = reportOf(
          updates.filter((u) => took.has(u.ref)),
          why,
          capabilitiesOf(await head),
          [...refused.entries()].flatMap(([ref, lines]) => [
            `${ref}:`,
            ...lines,
          ]),
        )
      }
      const kept = done.filter((u) => !refused.has(u.ref))
      if (kept.length)
        void o.afterPush!(at, kept).catch((e: unknown) =>
          log({ msg: 'push not recorded', error: String(e) }),
        )
    } else if (pushing && res.ok && answer) {
      const [down, look] = answer.tee()
      answer = down
      void Promise.all([asked, readAll(look)])
        .then(async ([updates, report]) => {
          const took = acceptedOf(report)
          const done = (updates ?? []).filter((u) => took?.has(u.ref))
          if (done.length)
            await o.afterPush!(
              {
                full: `${route.owner}/${route.name}`,
                storeId: access.storeId,
                by: principal.handle,
              },
              done,
            )
        })
        .catch((e: unknown) =>
          log({ msg: 'push not recorded', error: String(e) }),
        )
    }
    const out = new Headers()
    for (const name of responseHeaders) {
      const value = res.headers.get(name)
      if (value) out.set(name, value)
    }
    log({
      user: principal.handle,
      ip,
      repo: `${route.owner}/${route.name}`,
      path: route.path,
      status: res.status,
    })
    return new Response(
      answer instanceof Uint8Array ? new Blob([answer as BlobPart]) : answer,
      { status: res.status, headers: out },
    )
  }
}
