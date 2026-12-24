import { getApi } from './instance'

export const serveGit = async ({ request }: { request: Request }) => {
  const api = getApi(request.url)
  if (!api.gitHttp) return new Response('Not found\n', { status: 404 })
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return api.gitHttp(request, ip)
}
