import { CbError, exit } from './output'
import { version } from './help'
import { resolve } from './config'
import {
  clearCredentials,
  readCredentials,
  writeCredentials,
} from './credentials'

export type Transport = (req: Request) => Promise<Response>

export type Reply = {
  status: number
  headers: Headers

  json: any
}

type Init = {
  query?: Record<string, string | number | boolean | undefined>
  body?: unknown
  /** Bytes sent as they are, with their content type. */
  raw?: { bytes: Uint8Array; type: string }
  headers?: Record<string, string>
  dryRun?: boolean
}

function toSxError(status: number, problem: Record<string, unknown>): CbError {
  const code = typeof problem.code === 'string' ? problem.code : 'api_error'
  const detail =
    typeof problem.detail === 'string' ? problem.detail : 'The request failed.'
  const hint = typeof problem.hint === 'string' ? problem.hint : undefined
  const exitCode =
    typeof problem.exit_code === 'number' ? problem.exit_code : exit.error
  const e = new CbError(code, detail, hint, exitCode)
  Object.assign(e, { problem, httpStatus: status })
  return e
}

export const declared: { tool: string; model: string | null } = {
  tool: process.env.CB_TOOL || 'cb',
  model: process.env.CB_MODEL || null,
}

export class ApiClient {
  tool: string | undefined
  constructor(
    readonly base: string,
    private readonly token: string | null | (() => Promise<string | null>),
    private readonly transport: Transport,
    readonly mode: 'network' | 'sample',
  ) {}

  async call(method: string, path: string, init: Init = {}): Promise<Reply> {
    const query = new URLSearchParams()
    for (const [k, v] of Object.entries(init.query ?? {}))
      if (v !== undefined) query.set(k, String(v))
    if (init.dryRun) query.set('dry_run', 'true')
    const qs = query.size ? `?${query}` : ''
    const headers: Record<string, string> = {
      accept: 'application/json',
      'user-agent': `cb-cli/${version}`,
      'cb-tool': this.tool ?? declared.tool,
      ...(declared.model ? { 'cb-model': declared.model } : {}),
      ...init.headers,
    }
    const token =
      typeof this.token === 'function' ? await this.token() : this.token
    if (token) headers.authorization = `Bearer ${token}`
    let body: BodyInit | undefined
    if (init.raw) {
      body = init.raw.bytes as BodyInit
      headers['content-type'] = init.raw.type
    } else if (init.body !== undefined) {
      body = JSON.stringify(init.body)
      headers['content-type'] = 'application/json'
    }
    let url = `${this.base}${path}${qs}`
    for (let hop = 0; hop < 3; hop++) {
      let res: Response
      try {
        res = await this.transport(
          new Request(url, { method, headers, body, redirect: 'manual' }),
        )
      } catch (e) {
        if (e instanceof CbError) throw e
        throw new CbError(
          'network',
          `Could not reach ${this.base}: ${e instanceof Error ? e.message : String(e)}`,
          'Check CB_API and your connection.',
          exit.error,
        )
      }
      const to = res.status === 308 ? res.headers.get('location') : null
      if (to) {
        const next = new URL(to, url)
        if (next.origin !== new URL(url).origin)
          throw new CbError(
            'redirect_refused',
            `The server pointed to another host (${next.origin}); cb does not send your login there.`,
            'Check CB_API.',
            exit.error,
          )
        url = next.href
        continue
      }
      const text = await res.text()
      let json: unknown = null
      if (text) {
        try {
          json = JSON.parse(text)
        } catch {
          json = null
        }
      }
      if (res.status >= 400)
        throw toSxError(
          res.status,
          (json as Record<string, unknown> | null) ?? {
            detail: text.slice(0, 200),
          },
        )
      return { status: res.status, headers: res.headers, json }
    }
    throw new CbError(
      'too_many_redirects',
      'The address kept moving.',
      'Check the repository name.',
      exit.error,
    )
  }

  /** Send bytes to an address the API handed out (an upload's `upload_url`). */
  send(url: string, init: RequestInit) {
    return this.transport(new Request(url, init))
  }

  get = (path: string, init?: Init) => this.call('GET', path, init)
  post = (path: string, init?: Init) => this.call('POST', path, init)
  patch = (path: string, init?: Init) => this.call('PATCH', path, init)
  put = (path: string, init?: Init) => this.call('PUT', path, init)
  del = (path: string, init?: Init) => this.call('DELETE', path, init)

  private memo = new Map<string, Promise<Reply>>()
  once(path: string) {
    let p = this.memo.get(path)
    if (!p) this.memo.set(path, (p = this.get(path)))
    return p
  }
}

type SampleApi = { fetch: (req: Request) => Promise<Response> }
let sample: Promise<SampleApi> | undefined

function sampleApi(): Promise<SampleApi> {
  sample ??= import('@cobaltforge/api').then(
    (m) =>
      m.createSampleApi({
        mount: '/v1',
        base: 'https://api.cobaltforge.dev/v1',
        allowPrivateWebhooks: false,
        ephemeralSecrets: true,
      }) as SampleApi,
    () => {
      throw new CbError(
        'unauthenticated',
        'You are not signed in.',
        'Run cb auth login, or set CB_TOKEN to a token from Settings, Agents.',
        exit.auth,
      )
    },
  )
  return sample
}

export const SAMPLE_BASE = 'https://api.cobaltforge.dev/v1'

const SAMPLE_PERSON = 'cbp_dana_full_access_0001'
const SAMPLE_SCOPED = 'cbp_dana_scoped_gitfs_03'

function storedToken(api: string): (() => Promise<string | null>) | null {
  if (!readCredentials(api)) return null
  let refreshing: Promise<string> | undefined
  return async () => {
    const c = readCredentials(api)
    if (!c) return null
    if (c.expires_at - Date.now() > 60_000) return c.access_token
    refreshing ??= refresh(api, c).finally(() => (refreshing = undefined))
    return await refreshing
  }
}

async function refresh(
  api: string,
  c: NonNullable<ReturnType<typeof readCredentials>>,
): Promise<string> {
  const res = await fetch(`${api}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: c.refresh_token,
      client_id: c.client_id,
    }),
  })
  if (!res.ok) {
    clearCredentials()
    throw new CbError(
      'unauthenticated',
      'Your sign-in expired.',
      'Run cb auth login.',
      exit.auth,
    )
  }
  const t = (await res.json()) as {
    access_token: string
    refresh_token: string
    expires_in: number
    scope: string
  }
  writeCredentials({
    ...c,
    access_token: t.access_token,
    refresh_token: t.refresh_token,
    expires_at: Date.now() + t.expires_in * 1000,
    scope: t.scope,
  })
  return t.access_token
}

export function makeClient(): ApiClient {
  const api = resolve('api').value
  const token = process.env.CB_TOKEN
  if (api) {
    const base = api.replace(/\/$/, '')
    const provider = token ? token : storedToken(base)
    if (!provider)
      throw new CbError(
        'unauthenticated',
        'You are not signed in.',
        'Run cb auth login, or set CB_TOKEN to a token from Settings, Agents.',
        exit.auth,
      )
    return new ApiClient(base, provider, (req) => fetch(req), 'network')
  }
  const scoped = process.env.CB_SAMPLE_TOKEN === 'scoped'
  return new ApiClient(
    SAMPLE_BASE,
    scoped ? SAMPLE_SCOPED : SAMPLE_PERSON,
    async (req) => (await sampleApi()).fetch(req),
    'sample',
  )
}

export function clientFor(base: string, token: string, transport: Transport) {
  return new ApiClient(base, token, transport, 'network')
}

export function runnerClient(token: string): ApiClient {
  const api = resolve('api').value
  if (api) {
    const base = api.replace(/\/$/, '')
    return new ApiClient(base, token, (req) => fetch(req), 'network')
  }
  return new ApiClient(
    SAMPLE_BASE,
    token,
    async (req) => (await sampleApi()).fetch(req),
    'sample',
  )
}
