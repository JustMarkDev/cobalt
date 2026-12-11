import { concat } from './pkt'

export type Repo = { owner: string; name: string }
export type Service = 'git-upload-pack' | 'git-receive-pack'

export type Backend = {
  /** The handle that holds the SSH key with this fingerprint, if any. */
  authenticate: (fingerprint: string) => Promise<string | null>
  /** The ref advertisement of a repository, as the HTTP endpoint serves it. */
  refs: (
    user: string,
    repo: Repo,
    service: Service,
    protocol: string | null,
  ) => Promise<Response>
  /** One request of the protocol, answered as the HTTP endpoint answers it. */
  rpc: (
    user: string,
    repo: Repo,
    service: Service,
    protocol: string | null,
    body: Uint8Array | ReadableStream<Uint8Array>,
  ) => Promise<Response>
}

export type BackendOptions = {
  /** The address of the web app, such as `https://cobaltforge.dev`. */
  base: string
  secret: string
  fetch?: typeof fetch
}

export function httpBackend(o: BackendOptions): Backend {
  const send = o.fetch ?? fetch
  const root = o.base.replace(/\/+$/, '')
  const headers = (user: string | null, protocol: string | null) => {
    const h = new Headers({ authorization: `Bearer ${o.secret}` })
    if (user) h.set('x-cobalt-ssh-user', user)
    if (protocol) h.set('git-protocol', protocol)
    return h
  }
  const at = (repo: Repo, path: string) =>
    `${root}/api/ssh/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}.git/${path}`
  return {
    async authenticate(fingerprint) {
      const res = await send(`${root}/api/ssh/auth`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${o.secret}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ fingerprint }),
      })
      if (!res.ok) return null
      const json = (await res.json()) as { handle?: unknown }
      return typeof json.handle === 'string' ? json.handle : null
    },
    refs: (user, repo, service, protocol) =>
      send(at(repo, `info/refs?service=${service}`), {
        headers: headers(user, protocol),
      }),
    rpc(user, repo, service, protocol, body) {
      const h = headers(user, protocol)
      h.set('content-type', `application/x-${service}-request`)
      h.set('accept', `application/x-${service}-result`)
      const streaming = !(body instanceof Uint8Array)
      return send(at(repo, service), {
        method: 'POST',
        headers: h,
        body: body instanceof Uint8Array ? concat([body]) : body,
        ...(streaming ? { duplex: 'half' } : {}),
      } as RequestInit)
    },
  }
}
