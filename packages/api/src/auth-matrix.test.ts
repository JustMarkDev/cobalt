import { describe, expect, test } from 'bun:test'
import { allOperations } from './index'
import { harness } from './testing'

const fill = (path: string) => path.replace(/\{[^}]+\}/g, 'x')

const UNSCOPED_WRITES = ['api.batch']

const operations = allOperations()
const needsToken = operations.filter((o) => o.auth === 'required')
const scoped = needsToken.filter((o) => (o.scopes ?? []).length > 0)

describe('who may call what', () => {
  test('every operation that needs a token refuses a call without one', async () => {
    const { call } = harness()
    const wrong: Array<string> = []
    for (const op of needsToken) {
      const r = await call(op.method, fill(op.path), { token: null })
      if (r.status !== 401 || r.json?.code !== 'unauthenticated')
        wrong.push(`${op.id} answered ${r.status} ${r.json?.code ?? ''}`)
    }
    expect(wrong).toEqual([])
  })

  test('every scoped operation refuses a token that has no scopes', async () => {
    const { api, call } = harness()
    const bare = (
      await api.port.svc.auth.create({
        name: 'no scopes',
        kind: 'personal',
        handle: 'dana',
        scopes: [],
        device: 'test',
        ttlMs: 3_600_000,
      })
    ).secret
    const wrong: Array<string> = []
    for (const op of scoped) {
      const r = await call(op.method, fill(op.path), { token: bare })
      if (r.status !== 403 || r.json?.code !== 'insufficient_scope')
        wrong.push(`${op.id} answered ${r.status} ${r.json?.code ?? ''}`)
    }
    expect(wrong).toEqual([])
  })

  test('a write that declares no scope is on the known list, and the list has nothing else', () => {
    const open = needsToken
      .filter((o) => o.safety !== 'read' && !(o.scopes ?? []).length)
      .map((o) => o.id)
      .sort()
    expect(open).toEqual([...UNSCOPED_WRITES].sort())
  })
})
