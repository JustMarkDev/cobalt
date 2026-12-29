import { describe, expect, test } from 'bun:test'
import { parse } from './args'

describe('parse', () => {
  test('flags, shorts and positionals', () => {
    const p = parse(['change', 'view', '-R', 'dana/gitfs', '--json', 'ch_1'])
    expect(p.positionals).toEqual(['change', 'view', 'ch_1'])
    expect(p.flags).toEqual({ repo: 'dana/gitfs', json: true })
  })

  test('--private is a boolean even before the name', () => {
    const p = parse(['repo', 'create', '--private', 'notes'])
    expect(p.positionals).toEqual(['repo', 'create', 'notes'])
    expect(p.flags.private).toBe(true)
  })
})

describe('mcp', () => {
  async function client() {
    const { Client } = await import('@modelcontextprotocol/client')
    const { InMemoryTransport } = await import('@modelcontextprotocol/server')
    const { createSxMcpServer } = await import('./mcp')
    const [a, b] = InMemoryTransport.createLinkedPair()
    await createSxMcpServer().connect(b)
    const c = new Client({ name: 'test', version: '0' })
    await c.connect(a)
    return c
  }
  const text = (r: unknown) =>
    (r as { content: Array<{ text: string }> }).content[0].text

  test('lists tools with read-only hints and reads a change', async () => {
    const c = await client()
    const { tools } = await c.listTools()
    expect(tools.map((t) => t.name)).toContain('get_change')
    expect(
      tools.find((t) => t.name === 'get_change')?.annotations?.readOnlyHint,
    ).toBe(true)
    expect(
      tools.find((t) => t.name === 'land_change')?.annotations?.destructiveHint,
    ).toBe(true)
    const r = await c.callTool({
      name: 'get_change',
      arguments: { repo: 'dana/gitfs', id: '216' },
    })
    expect(JSON.parse(text(r)).blockers.length).toBeGreaterThan(0)
  })

  test('a blocked landing is an error with a hint, not a crash', async () => {
    const c = await client()
    const r = await c.callTool({
      name: 'land_change',
      arguments: { repo: 'dana/gitfs', id: '216' },
    })
    expect((r as { isError?: boolean }).isError).toBe(true)
    expect(JSON.parse(text(r)).error.code).toBe('policy_blocked')
  })

  test('working on a change puts the agent in its room', async () => {
    const c = await client()
    await c.callTool({
      name: 'get_change',
      arguments: { repo: 'dana/gitfs', id: '216' },
    })
    const r = await c.callTool({
      name: 'get_presence',
      arguments: { repo: 'dana/gitfs', kind: 'change', id: '216' },
    })
    const p = JSON.parse(text(r))
    expect(p.object).toBe('presence')
    expect(p.viewers.length).toBe(1)
  })

  test('tool schemas are compact and a timeline comes a page at a time', async () => {
    const c = await client()
    const listed = JSON.stringify((await c.listTools()).tools)
    expect(listed).not.toContain('$schema')
    expect(listed).not.toContain('9007199254740991')
    const page = (args: Record<string, unknown>) =>
      c
        .callTool({
          name: 'get_timeline',
          arguments: { repo: 'dana/gitfs', kind: 'change', id: '216', ...args },
        })
        .then(
          (r) =>
            JSON.parse(text(r)) as {
              total: number
              from: number
              entries: Array<unknown>
              earlier: { count: number } | null
            },
        )
    const newest = await page({ limit: 4 })
    expect(newest.entries).toHaveLength(4)
    expect(newest.from).toBe(newest.total - 4)
    expect(newest.earlier?.count).toBe(newest.from)
    const older = await page({ limit: 4, before: newest.from })
    expect(older.from).toBe(newest.from - 4)
    const all = await page({})
    expect(all.entries).toHaveLength(all.total)
  })

  test('serves the skill as a resource', async () => {
    const c = await client()
    const r = await c.readResource({ uri: 'cb://skill' })
    expect((r.contents[0] as { text: string }).text).toContain('cb context')
  })
})

describe('remotes', () => {
  test('a clone of the public site or of the server cb talks to', async () => {
    const { slugOfRemote } = await import('./repo')
    const hosts = ['cobaltforge.dev', 'localhost:3000', 'git.example.com']
    for (const [url, slug] of [
      ['https://cobaltforge.dev/dana/gitfs.git', 'dana/gitfs'],
      ['git@cobaltforge.dev:dana/gitfs.git', 'dana/gitfs'],
      ['http://x:cbp_secret@localhost:3000/mark/notes.git', 'mark/notes'],
      ['http://localhost:3000/mark/notes', 'mark/notes'],
      ['https://git.example.com/team/app.git/', 'team/app'],
      ['https://github.com/dana/gitfs.git', undefined],
      ['http://localhost:30001/mark/notes.git', undefined],
    ] as const)
      expect(slugOfRemote(url, hosts)).toBe(slug)
  })
})
