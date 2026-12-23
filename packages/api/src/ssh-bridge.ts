import { timingSafeEqual } from 'node:crypto'
import { principalOf } from './auth'
import type { Principal, TokenRecord } from './auth'

const SESSION_MS = 15 * 60_000

const plain = (status: number, text: string) =>
  new Response(`${text}\n`, {
    status,
    headers: { 'content-type': 'text/plain' },
  })

function same(a: string, b: string) {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export type SshBridgeOptions = {
  /** Shared with the SSH service. Without one (or a short one) nothing is served. */
  secret: string | undefined
  /** The handle holding the SSH key with this fingerprint. */
  owner: (fingerprint: string) => Promise<string | null>
  /** The git endpoint, called as the person who signed in over SSH. */
  git: (req: Request, ip?: string, as?: Principal) => Promise<Response>
  mount: string
  now?: () => number
}

/** What a person who signed in over SSH may do through the bridge: read and push, nothing else. */
export function sshPrincipal(handle: string, now: number): Principal {
  const record: TokenRecord = {
    id: `ssh:${handle}`,
    name: 'git over SSH',
    kind: 'personal',
    handle,
    actingAs: handle,
    scopes: ['repo:read', 'repo:write'],
    repos: null,
    device: 'git over SSH',
    audience: ['api'],
    prefix: 'ssh',
    createdAt: now,
    expiresAt: now + SESSION_MS,
    lastUsedAt: null,
    revokedAt: null,
  }
  return principalOf(record)
}

/**
 * The two requests the SSH service makes: who holds a key, and git itself on
 * their behalf. Both carry the shared secret; the second names the person the
 * service has already signed in by their key.
 */
export function sshBridge(o: SshBridgeOptions) {
  const now = o.now ?? Date.now
  return async function bridge(req: Request, ip?: string): Promise<Response> {
    if (!o.secret || o.secret.length < 32) return plain(404, 'Not found')
    const header = req.headers.get('authorization') ?? ''
    const given = header.startsWith('Bearer ') ? header.slice(7) : ''
    if (!given || !same(given, o.secret)) return plain(401, 'Not allowed')
    const url = new URL(req.url)
    const path = url.pathname.slice(o.mount.length)
    if (path === '/auth') {
      if (req.method !== 'POST') return plain(405, 'Use POST')
      const body = (await req.json().catch(() => null)) as {
        fingerprint?: unknown
      } | null
      const fingerprint =
        typeof body?.fingerprint === 'string' ? body.fingerprint : ''
      if (!/^SHA256:[A-Za-z0-9+/]{43}$/.test(fingerprint))
        return plain(400, 'A fingerprint is SHA256: and 43 base64 characters')
      const handle = await o.owner(fingerprint)
      if (!handle) return plain(404, 'No account holds that key')
      return Response.json({ handle })
    }
    const user = req.headers.get('x-cobalt-ssh-user')
    if (!user) return plain(400, 'Say who signed in')
    const inner = new URL(url)
    inner.pathname = path
    const forwarded = new Request(inner, req)
    return o.git(forwarded, ip, sshPrincipal(user, now()))
  }
}
