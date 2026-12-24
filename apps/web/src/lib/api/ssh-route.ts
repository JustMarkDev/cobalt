import { getApi } from './instance'

export const serveSsh = async ({ request }: { request: Request }) => {
  const api = getApi(request.url)
  if (!api.sshBridge) return new Response('Not found\n', { status: 404 })
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return api.sshBridge(request, ip)
}
