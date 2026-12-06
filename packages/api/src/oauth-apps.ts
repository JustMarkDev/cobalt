/**
 * OAuth applications an account registers here: a name, where people are
 * sent back after approving, and a home page. Public clients with PKCE,
 * like every client of this server; the id is not a secret.
 */
import { randomBuffer } from './ids'
import { validRedirect } from './oauth'
import type { Client } from './oauth'

export const MAX_APPS = 20

export type AppRec = {
  id: string
  owner: string
  name: string
  redirectUris: Array<string>
  homepage: string | null
  description: string
  created: number
  updated: number
}

export const newClientId = () => `cla_${randomBuffer(18).toString('base64url')}`

/** Why these fields are refused, with where, or null. */
export function appProblem(body: {
  redirect_uris?: Array<string>
  homepage?: string | null
}): { pointer: string; message: string } | null {
  if (body.redirect_uris)
    for (const [i, u] of body.redirect_uris.entries())
      if (!validRedirect(u))
        return {
          pointer: `/body/redirect_uris/${i}`,
          message: `${u} cannot be a redirect address: use https, or http on 127.0.0.1, [::1] or localhost, with no fragment or wildcard.`,
        }
  if (body.homepage) {
    let ok = false
    try {
      ok = new URL(body.homepage).protocol === 'https:'
    } catch {
      ok = false
    }
    if (!ok)
      return {
        pointer: '/body/homepage',
        message: 'The home page is an https address.',
      }
  }
  return null
}

export const presentApp = (a: AppRec, authorizeUrl: string) => ({
  object: 'oauth_app' as const,
  id: a.id,
  client_id: a.id,
  owner: a.owner,
  name: a.name,
  description: a.description,
  homepage: a.homepage,
  redirect_uris: a.redirectUris,
  authorize_url: authorizeUrl,
  created_at: new Date(a.created).toISOString(),
  updated_at: new Date(a.updated).toISOString(),
})

/** For the OAuth server: a registered app as one of its clients. */
export const appClients =
  (port: { appClient: (id: string) => Promise<AppRec | null> }) =>
  async (clientId: string): Promise<Client | undefined> => {
    const a = await port.appClient(clientId).catch(() => null)
    return a
      ? {
          id: a.id,
          name: a.name,
          redirectUris: a.redirectUris,
          createdAt: a.created,
          owner: a.owner,
          homepage: a.homepage,
        }
      : undefined
  }
