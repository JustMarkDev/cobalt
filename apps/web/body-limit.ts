// Bun cuts every request body at one size. Git pushes and Git LFS files are
// the only requests that are meant to be bigger than the default, so the
// server is opened wide and everything else is held to the old limit here.

export const SMALL_BODY = 128 * 1024 * 1024
/** The largest LFS file any plan allows, with room for the request around it. */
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

/** The request itself, or a 413 if its body is more than `max` bytes. */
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
