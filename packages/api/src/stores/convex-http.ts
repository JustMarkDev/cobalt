import { ConvexHttpClient } from 'convex/browser'
import { SignJWT, importJWK } from 'jose'
import { makeFunctionReference } from 'convex/server'
import { claimsOf } from '../domain/convex'
import type { ConvexCall } from '../domain/convex'
import type { JWK } from 'jose'

export type ApiSigner = {
  issuer: string
  privateJwk: JWK
}

const TTL = 60
const SUBSCRIPTION_TTL = 60 * 60
type Key = Awaited<ReturnType<typeof importJWK>>

export type ConvexHttpCall = ConvexCall & {
  token: (
    who: Parameters<ConvexCall>[3],
    fresh?: boolean,
  ) => Promise<string | null>
  subscriptionToken: (fresh?: boolean) => Promise<string | null>
}

export function convexHttpCall(url: string, signer: ApiSigner): ConvexHttpCall {
  let key: Promise<Key> | undefined
  const minted = new Map<string, { jwt: string; until: number }>()
  const sign = async (
    who: Parameters<ConvexCall>[3],
    fresh = false,
    ttl = TTL,
  ) => {
    if (who === null) return null
    const claims = claimsOf(who)
    const cacheKey = JSON.stringify([claims, ttl])
    const at = Math.floor(Date.now() / 1000)
    const have = minted.get(cacheKey)
    if (!fresh && have && have.until - 15 > at) return have.jwt
    key ??= importJWK(signer.privateJwk, 'ES256')
    const { subject, ...rest } = claims
    const jwt = await new SignJWT(rest)
      .setProtectedHeader({ alg: 'ES256', kid: signer.privateJwk.kid })
      .setIssuer(signer.issuer)
      .setAudience('convex-forge')
      .setSubject(subject)
      .setIssuedAt(at)
      .setExpirationTime(at + ttl)
      .sign(await key)
    if (minted.size > 10_000) minted.clear()
    minted.set(cacheKey, { jwt, until: at + ttl })
    return jwt
  }
  const call: ConvexCall = async (kind, name, args, who) => {
    const client = new ConvexHttpClient(url)
    const jwt = await sign(who)
    if (jwt) client.setAuth(jwt)
    const ref = makeFunctionReference(name as never) as never
    if (kind === 'query') return await client.query(ref, args as never)
    if (kind === 'mutation') return await client.mutation(ref, args as never)
    return await client.action(ref, args as never)
  }
  return Object.assign(call, {
    token: (who: Parameters<ConvexCall>[3], fresh?: boolean) =>
      sign(who, fresh),
    subscriptionToken: (fresh?: boolean) =>
      sign('system', fresh, SUBSCRIPTION_TTL),
  })
}
