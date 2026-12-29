import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createSampleApi } from '@cobaltforge/api'
import { sampleTokens } from '@cobaltforge/api/sample'
import { clientFor } from './client'
import { createSxMcpServer } from './mcp'

let server: ReturnType<typeof Bun.serve>
let base = ''
const api = createSampleApi({
  mount: '/v1',
  base: 'http://placeholder/v1',
  ephemeralSecrets: true,
})

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (req) => api.fetch(req),
  })
  base = `http://127.0.0.1:${server.port}/v1`
})
afterAll(() => void server.stop(true))

describe('MCP carries the caller’s token', () => {
  async function connect(token: string) {
    const { Client, StreamableHTTPClientTransport } =
      await import('@modelcontextprotocol/client')
    const { createMcpHandler } = await import('@modelcontextprotocol/server')
    const mcp = createMcpHandler(() =>
      createSxMcpServer({
        client: clientFor(base, token, (req) => fetch(req)),
      }),
    )
    const c = new Client(
      { name: 'test', version: '0' },
      { versionNegotiation: { mode: { pin: '2026-07-28' } } },
    )
    await c.connect(
      new StreamableHTTPClientTransport(new URL('http://mcp.test/mcp'), {
        fetch: (input, init) => mcp.fetch(new Request(input, init)),
      }),
    )
    return c
  }
  const text = (r: unknown) =>
    (r as { content: Array<{ text: string }> }).content[0].text

  test('a tool does what the token allows and no more', async () => {
    const dana = await connect(sampleTokens.dana)
    const ok = await dana.callTool({
      name: 'get_change',
      arguments: { repo: 'dana/gitfs', id: '216' },
    })
    expect(JSON.parse(text(ok)).number).toBe(216)
    const triage = await connect(sampleTokens.issuesOnly)
    const denied = await triage.callTool({
      name: 'land_change',
      arguments: { repo: 'dana/gitfs', id: '216' },
    })
    expect((denied as { isError?: boolean }).isError).toBe(true)
    expect(JSON.parse(text(denied)).error.code).toBe('insufficient_scope')
    const issue = await triage.callTool({
      name: 'create_issue',
      arguments: { repo: 'dana/gitfs', title: 'From the triage bot' },
    })
    expect((issue as { isError?: boolean }).isError).toBeUndefined()
  })

  test('check_policy answers a blocked policy without isError, but keeps permission errors', async () => {
    const dana = await connect(sampleTokens.dana)
    const blocked = await dana.callTool({
      name: 'check_policy',
      arguments: { repo: 'dana/gitfs', change: '216' },
    })
    expect((blocked as { isError?: boolean }).isError).toBeUndefined()
    const body = JSON.parse(text(blocked))
    expect(body.allowed).toBe(false)
    expect(body.requirements.length).toBeGreaterThan(0)

    const triage = await connect(sampleTokens.issuesOnly)
    const denied = await triage.callTool({
      name: 'check_policy',
      arguments: { repo: 'dana/gitfs', change: '216' },
    })
    expect((denied as { isError?: boolean }).isError).toBe(true)
    expect(JSON.parse(text(denied)).error.code).toBe('insufficient_scope')
  })

  test('an agent reads what a change affects and says what it meant', async () => {
    const dana = await connect(sampleTokens.dana)
    const impact = async (args: Record<string, unknown>) =>
      JSON.parse(
        text(
          await dana.callTool({
            name: 'change_impact',
            arguments: { repo: 'dana/gitfs', id: '215', ...args },
          }),
        ),
      )
    expect(await impact({})).toMatchObject({
      state: 'unconfirmed',
      summary: 'Changes dependencies',
    })
    expect(
      await impact({ touches: ['dependencies'], checks: ['test'] }),
    ).toMatchObject({ state: 'expected', checks: [{ kind: 'test' }] })
    expect(await impact({ touches: [] })).toMatchObject({
      state: 'unexpected',
      unexpected: ['dependencies'],
      checks: [{ kind: 'test' }],
    })
  })

  test('search_operations finds any operation and describes it in full', async () => {
    const dana = await connect(sampleTokens.dana)
    const found = JSON.parse(
      text(
        await dana.callTool({
          name: 'search_operations',
          arguments: { query: 'label delete' },
        }),
      ),
    )
    expect(found.total).toBeGreaterThan(100)
    expect(found.operations[0].id).toBe('labels.delete')
    const one = JSON.parse(
      text(
        await dana.callTool({
          name: 'search_operations',
          arguments: { id: 'issues.create' },
        }),
      ),
    )
    expect(one.method).toBe('POST')
    expect(one.params.map((p: { name: string }) => p.name)).toEqual([
      'owner',
      'repo',
    ])
    expect(one.body.properties.title.type).toBe('string')
    const secret = JSON.parse(
      text(
        await dana.callTool({
          name: 'search_operations',
          arguments: { id: 'tokens.create' },
        }),
      ),
    )
    expect(secret.callable).toBe(false)
  })

  test('call_operation runs any operation as the token, and asks before destroying', async () => {
    const dana = await connect(sampleTokens.dana)
    const call = async (args: Record<string, unknown>) => {
      const r = (await dana.callTool({
        name: 'call_operation',
        arguments: args,
      })) as { isError?: boolean }
      return { error: r.isError === true, body: JSON.parse(text(r)) }
    }
    const read = await call({
      id: 'issues.list',
      params: { owner: 'dana', repo: 'gitfs', state: 'open' },
    })
    expect(read.error).toBe(false)
    expect(read.body.status).toBe(200)
    expect(read.body.data.data.length).toBeGreaterThan(0)

    const made = await call({
      id: 'labels.create',
      params: { owner: 'dana', repo: 'gitfs' },
      body: { name: 'from-mcp', color: 'blue' },
    })
    expect(made.error).toBe(false)
    expect(made.body.data.name).toBe('from-mcp')

    const unasked = await call({
      id: 'labels.delete',
      params: { owner: 'dana', repo: 'gitfs', label: 'from-mcp' },
    })
    expect(unasked.error).toBe(true)
    expect(unasked.body.error.code).toBe('confirmation_required')
    const dry = await call({
      id: 'labels.delete',
      params: { owner: 'dana', repo: 'gitfs', label: 'from-mcp' },
      dry_run: true,
    })
    expect(dry.error).toBe(false)
    expect(dry.body.dry_run).toBe(true)
    const gone = await call({
      id: 'labels.delete',
      params: { owner: 'dana', repo: 'gitfs', label: 'from-mcp' },
      confirm: true,
    })
    expect(gone.error).toBe(false)

    expect(
      (await call({ id: 'labels.delete', params: {} })).body.error.code,
    ).toBe('confirmation_required')
    const missing = await call({
      id: 'labels.list',
      params: { owner: 'dana' },
    })
    expect(missing.body.error.code).toBe('missing_parameter')
    const secret = await call({ id: 'tokens.create', body: { name: 'x' } })
    expect(secret.body.error.code).toBe('not_callable')

    const triage = await connect(sampleTokens.issuesOnly)
    const denied = (await triage.callTool({
      name: 'call_operation',
      arguments: {
        id: 'changes.land',
        params: { owner: 'dana', repo: 'gitfs', number: '216' },
        confirm: true,
      },
    })) as { isError?: boolean }
    expect(denied.isError).toBe(true)
    expect(JSON.parse(text(denied)).error.code).toBe('insufficient_scope')
  })
})
