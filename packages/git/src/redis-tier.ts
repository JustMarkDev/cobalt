import type { SharedTier } from './cached'

export interface RedisLike {
  get: (key: string) => Promise<string | null>
  set: (
    key: string,
    value: string,
    ex: 'EX',
    seconds: number,
  ) => Promise<unknown>
}

export type RedisTierOptions = {
  prefix?: string
  ttlSeconds?: number
  timeoutMs?: number
  coolOffMs?: number
  now?: () => number
}

export function redisTier(
  client: RedisLike,
  o: RedisTierOptions = {},
): SharedTier {
  const prefix = o.prefix ?? 'cb:git:v1:'
  const ttl = o.ttlSeconds ?? 30 * 86_400
  const timeoutMs = o.timeoutMs ?? 150
  const coolOffMs = o.coolOffMs ?? 10_000
  const now = o.now ?? Date.now
  let skipUntil = 0

  async function guarded<T>(call: () => Promise<T>, fallback: T): Promise<T> {
    if (now() < skipUntil) return fallback
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        call(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), timeoutMs)
        }),
      ])
    } catch {
      skipUntil = now() + coolOffMs
      return fallback
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    get: (key) => guarded(() => client.get(prefix + key), null),
    async set(key, value) {
      await guarded(() => client.set(prefix + key, value, 'EX', ttl), null)
    },
  }
}

export function sharedTierFromEnv(
  env: Record<string, string | undefined> = process.env,
  open: (url: string) => RedisLike = (url) =>
    new (
      globalThis as unknown as {
        Bun: { RedisClient: new (url: string) => RedisLike }
      }
    ).Bun.RedisClient(url),
): SharedTier | undefined {
  const url = env.GIT_CACHE_REDIS_URL
  if (!url) return undefined
  try {
    return redisTier(open(url))
  } catch {
    return undefined
  }
}
