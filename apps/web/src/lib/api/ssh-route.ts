import { getApi } from './instance'

/** What the SSH service asks of the app: who holds a key, and git on their behalf. */
export const serveSsh = async ({ request }: { request: Request }) => {
  const api = getApi(request.url)
  if (!api.sshBridge) return new Response('Not found\n', { status: 404 })
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return api.sshBridge(request, ip)
}
