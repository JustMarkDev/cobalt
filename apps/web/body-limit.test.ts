import { describe, expect, test } from 'bun:test'
import { isBigBody, limitBody } from './body-limit'

const oid = 'a'.repeat(64)
const at = (path: string) => new URL(`https://cb.test${path}`)

describe('which requests may be big', () => {
  test('pushes and LFS files, and nothing else', () => {
    expect(isBigBody(at('/dana/gitfs.git/git-receive-pack'), 'POST')).toBe(true)
    expect(
      isBigBody(at(`/dana/gitfs.git/info/lfs/objects/${oid}`), 'PUT'),
    ).toBe(true)
    expect(
      isBigBody(at('/dana/gitfs.git/info/lfs/objects/batch'), 'POST'),
    ).toBe(false)
    expect(isBigBody(at('/dana/gitfs.git/git-upload-pack'), 'POST')).toBe(false)
    expect(isBigBody(at('/v1/uploads'), 'POST')).toBe(false)
    expect(isBigBody(at('/dana/gitfs.git/git-receive-pack'), 'GET')).toBe(false)
    expect(
      isBigBody(at('/x/../dana/gitfs.git/git-receive-pack/more'), 'POST'),
    ).toBe(false)
  })
})

describe('holding a body to a size', () => {
  const post = (body: BodyInit, headers: HeadersInit = {}) =>
    new Request('https://cb.test/v1/x', {
      method: 'POST',
      body,
      headers,
    })

  test('a request with no body, or a small one, passes untouched', async () => {
    const get = new Request('https://cb.test/')
    expect(limitBody(get, 10)).toBe(get)
    const ok = limitBody(post('hello'), 10)
    expect(ok).toBeInstanceOf(Request)
    expect(await (ok as Request).text()).toBe('hello')
  })

  test('a length that says it is too much is turned away before any byte is read', () => {
    const res = limitBody(post('x'.repeat(50), { 'content-length': '50' }), 10)
    expect(res).toBeInstanceOf(Response)
    expect((res as Response).status).toBe(413)
  })

  test('a body that grows past it while streaming is cut off', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < 10; i++) c.enqueue(new Uint8Array(5))
        c.close()
      },
    })
    const req = limitBody(
      new Request('https://cb.test/v1/x', {
        method: 'POST',
        body: stream,
        duplex: 'half',
      } as RequestInit),
      20,
    ) as Request
    await expect(req.arrayBuffer()).rejects.toThrow()
  })
})
