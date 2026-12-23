import { PackScanner } from '@cobaltforge/git/pack'
import { PktReader, concat, pktOf } from './pkt'
import type { Backend, Repo, Service } from './backend'
import type { Pkt } from './pkt'

export type Out = {
  write: (chunk: Uint8Array) => Promise<void>
  stderr: (text: string) => void
}

export class Refusal extends Error {}

/** `git-upload-pack '/owner/name.git'` as the client sends it. */
export function parseCommand(
  command: string,
): { service: Service; repo: Repo } | null {
  const m =
    /^(git-upload-pack|git-receive-pack)\s+(?:'([^']*)'|"([^"]*)"|(\S+))$/.exec(
      command.trim(),
    )
  if (!m) return null
  const path = (m[2] || m[3] || m[4] || '').replace(/^\/+/, '')
  const parts = path.replace(/\.git$/, '').split('/')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(parts[0]) ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(parts[1])
  )
    return null
  return { service: m[1] as Service, repo: { owner: parts[0], name: parts[1] } }
}

async function failure(res: Response): Promise<Refusal> {
  if (res.status === 404 || res.status === 401)
    return new Refusal('ERROR: Repository not found.')
  const text = (await res.text().catch(() => '')).trim()
  return new Refusal(
    text ? `ERROR: ${text}` : `ERROR: the server answered ${res.status}.`,
  )
}

/** An advertisement without the `# service=` line HTTP puts in front of it. */
async function advertisement(res: Response): Promise<Uint8Array> {
  if (!res.ok) throw await failure(res)
  const body = new Uint8Array(await res.arrayBuffer())
  const len = parseInt(new TextDecoder().decode(body.subarray(0, 4)), 16)
  if (
    len > 4 &&
    new TextDecoder().decode(body.subarray(4, len)).startsWith('# service=')
  ) {
    let at = len
    if (new TextDecoder().decode(body.subarray(at, at + 4)) === '0000') at += 4
    return body.subarray(at)
  }
  return body
}

/** HTTP ends each answer of protocol v2 with a response-end packet; over SSH there is none. */
async function pipe(res: Response, out: Out, trimEnd = false) {
  if (!res.body) return
  let held: Uint8Array = new Uint8Array(0)
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    if (!trimEnd) {
      await out.write(chunk)
      continue
    }
    const all = concat([held, chunk])
    const keep = Math.min(4, all.length)
    held = all.subarray(all.length - keep)
    if (all.length > keep) await out.write(all.subarray(0, all.length - keep))
  }
  if (trimEnd && new TextDecoder().decode(held) !== '0002')
    await out.write(held)
}

type Request = { pkts: Array<Pkt>; raw: Uint8Array }

async function readRequest(r: PktReader): Promise<Request | null> {
  const pkts: Array<Pkt> = []
  for (;;) {
    const p = await r.next()
    if (!p) return null
    if (p.kind === 'flush') {
      if (pkts.length === 0) return null
      pkts.push(p)
      return { pkts, raw: concat(pkts.map((x) => x.raw)) }
    }
    pkts.push(p)
  }
}

/**
 * A fetch over SSH is one conversation, and the HTTP endpoint answers each
 * request on its own, so a request carries everything the client has said it
 * has so far: the `have` lines of earlier rounds go into the next one.
 */
export function withHaves(req: Request, seen: Set<string>): Uint8Array {
  const command = req.pkts.find((p) => p.kind === 'data')
  if (command?.kind !== 'data' || command.text.trim() !== 'command=fetch')
    return req.raw
  const mine = new Set<string>()
  for (const p of req.pkts)
    if (p.kind === 'data') {
      const m = /^have ([0-9a-f]{40,64})$/.exec(p.text.trim())
      if (m) mine.add(m[1])
    }
  const missing = [...seen].filter((h) => !mine.has(h))
  for (const h of mine) seen.add(h)
  if (missing.length === 0) return req.raw
  const last = req.pkts.length - 1
  const doneAt = req.pkts.findIndex(
    (p) => p.kind === 'data' && p.text.trim() === 'done',
  )
  const at = doneAt >= 0 ? doneAt : last
  return concat([
    ...req.pkts.slice(0, at).map((p) => p.raw),
    ...missing.map((h) => pktOf(`have ${h}\n`)),
    ...req.pkts.slice(at).map((p) => p.raw),
  ])
}

export async function serveUpload(o: {
  backend: Backend
  user: string
  repo: Repo
  protocol: string | null
  input: AsyncIterable<Uint8Array>
  out: Out
}) {
  if (o.protocol !== 'version=2')
    throw new Refusal(
      'ERROR: git over SSH here needs protocol version 2 (git 2.26 or newer). Run: git config --global protocol.version 2',
    )
  await o.out.write(
    await advertisement(
      await o.backend.refs(o.user, o.repo, 'git-upload-pack', o.protocol),
    ),
  )
  const reader = new PktReader(o.input)
  const seen = new Set<string>()
  for (;;) {
    const req = await readRequest(reader)
    if (!req) return
    const res = await o.backend.rpc(
      o.user,
      o.repo,
      'git-upload-pack',
      o.protocol,
      withHaves(req, seen),
    )
    if (!res.ok) throw await failure(res)
    await pipe(res, o.out, true)
  }
}

export async function serveReceive(o: {
  backend: Backend
  user: string
  repo: Repo
  protocol: string | null
  input: AsyncIterable<Uint8Array>
  out: Out
}) {
  await o.out.write(
    await advertisement(
      await o.backend.refs(o.user, o.repo, 'git-receive-pack', o.protocol),
    ),
  )
  const scanner = new PackScanner({
    maxObjectBytes: Number.MAX_SAFE_INTEGER,
    maxPackBytes: Number.MAX_SAFE_INTEGER,
  })
  const it = o.input[Symbol.asyncIterator]()
  // Nothing tells the server a push is over: the client waits for the answer.
  // The request ends where the pack does, which is found by reading it.
  async function* request() {
    while (!scanner.complete) {
      const r = await it.next()
      if (r.done) return
      const bad = await scanner.push(r.value)
      if (bad) throw new Refusal(`ERROR: ${describe(bad)}`)
      yield r.value
    }
  }
  const res = await o.backend.rpc(
    o.user,
    o.repo,
    'git-receive-pack',
    o.protocol,
    streamOf(request()),
  )
  if (!res.ok) throw await failure(res)
  await pipe(res, o.out)
}

function streamOf(gen: AsyncGenerator<Uint8Array>) {
  return new ReadableStream<Uint8Array>({
    async pull(ctl) {
      try {
        const r = await gen.next()
        if (r.done) ctl.close()
        else ctl.enqueue(r.value)
      } catch (e) {
        ctl.error(e)
      }
    },
    cancel: () => void gen.return(undefined),
  })
}

function describe(f: { kind: string; reason?: string }) {
  return f.kind === 'malformed' && f.reason
    ? f.reason
    : 'The push could not be read.'
}
