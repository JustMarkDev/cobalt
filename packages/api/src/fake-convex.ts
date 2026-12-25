import { exportJWK, generateKeyPair } from 'jose'

const START_TS = 'AAAAAAAAAAA='

type Version = { querySet: number; identity: number; ts: string }
type ClientMessage = {
  type: string
  newVersion?: number
  modifications?: Array<{ type: string; queryId: number; udfPath?: string }>
}
type Socket = { version: Version; head: number | null; ticks: number }

const answers: Record<string, unknown> = {
  'forge/events:head': { head: 0, oldest: 1, access: 1 },
  'forge/events:since': [],
  'forge/search:docs': { docs: [], next: null },
  'seed:loadSample': true,
}

export async function fakeConvex(port = 0) {
  const calls: Array<string> = []
  const subscriptions: Array<string> = []
  const down = new Set<string>()
  const sockets = new Set<Bun.ServerWebSocket<Socket>>()
  let opened = 0
  let up = false

  const transition = (
    ws: Bun.ServerWebSocket<Socket>,
    next: Partial<Version>,
    modifications: Array<Record<string, unknown>> = [],
  ) => {
    const startVersion = ws.data.version
    const ts = Buffer.alloc(8)
    ts.writeUInt32LE(++ws.data.ticks)
    ws.data.version = { ...startVersion, ...next, ts: ts.toString('base64') }
    ws.send(
      JSON.stringify({
        type: 'Transition',
        startVersion,
        endVersion: ws.data.version,
        modifications,
      }),
    )
  }

  const server = Bun.serve<Socket>({
    port,
    hostname: '127.0.0.1',
    async fetch(req, self) {
      const path = new URL(req.url).pathname
      if (path.endsWith('/sync')) {
        const data: Socket = {
          version: { querySet: 0, identity: 0, ts: START_TS },
          head: null,
          ticks: 0,
        }
        if (self.upgrade(req, { data })) return undefined
      }
      const { path: name } = (await req.json()) as { path: string }
      const fn = name.replace('.js:', ':')
      calls.push(fn)
      if (!up || down.has(fn))
        return new Response('The deployment is unavailable.', { status: 503 })
      return Response.json({
        status: 'success',
        value: JSON.stringify(answers[fn] ?? null),
        logLines: [],
      })
    },
    websocket: {
      open(ws) {
        opened++
        sockets.add(ws)
      },
      close(ws) {
        sockets.delete(ws)
      },
      message(ws, text) {
        const m = JSON.parse(String(text)) as ClientMessage
        if (m.type === 'Authenticate')
          transition(ws, { identity: ws.data.version.identity + 1 })
        if (m.type !== 'ModifyQuerySet') return
        for (const q of m.modifications ?? []) {
          if (q.type !== 'Add' || !q.udfPath) continue
          const fn = q.udfPath.replace('.js:', ':')
          subscriptions.push(fn)
          if (fn === 'forge/events:head') ws.data.head = q.queryId
        }
        transition(ws, { querySet: m.newVersion })
      },
    },
  })

  const { privateKey } = await generateKeyPair('ES256', { extractable: true })
  return {
    url: `http://127.0.0.1:${server.port}`,
    privateJwk: { ...(await exportJWK(privateKey)), kid: 'test' },
    calls,
    subscriptions,
    down,
    get opened() {
      return opened
    },
    set up(value: boolean) {
      up = value
    },
    sendHead(failed: boolean) {
      for (const ws of sockets)
        if (ws.data.head !== null)
          transition(ws, {}, [
            {
              queryId: ws.data.head,
              logLines: [],
              journal: null,
              ...(failed
                ? { type: 'QueryFailed', errorMessage: 'head failed' }
                : {
                    type: 'QueryUpdated',
                    value: JSON.stringify(answers['forge/events:head']),
                  }),
            },
          ])
    },
    stop: () => server.stop(true),
  }
}
