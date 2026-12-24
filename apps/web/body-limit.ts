export const SMALL_BODY = 128 * 1024 * 1024
export const BIG_BODY = 6 * 1024 * 1024 * 1024

const big = [
  /^\/[^/]+\/[^/]+\.git\/git-receive-pack$/,
  /^\/[^/]+\/[^/]+\.git\/info\/lfs\/objects\/[0-9a-f]{64}$/,
]

export const isBigBody = (url: URL, method: string): boolean =>
  method === 'POST' || method === 'PUT'
    ? big.some((r) => r.test(url.pathname))
    : false

const tooBig = () =>
  new Response('That request is too large.\n', {
    status: 413,
    headers: { 'content-type': 'text/plain' },
  })

export function limitBody(req: Request, max = SMALL_BODY): Request | Response {
  if (!req.body) return req
  const length = req.headers.get('content-length')
  if (length !== null && Number(length) > max) return tooBig()
  let seen = 0
  const counted = req.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, ctl) {
        seen += chunk.length
        if (seen > max) ctl.error(new Error('request body too large'))
        else ctl.enqueue(chunk)
      },
    }),
  )
  return new Request(req, { body: counted, duplex: 'half' } as RequestInit)
}
