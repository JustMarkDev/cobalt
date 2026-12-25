const RETRY_MS = 1_000
const RETRY_MAX_MS = 60_000
const REMIND_MS = 10 * 60_000
const FIRST_TRY_MS = 5_000

export type BootOptions = {
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => () => void
  retryMs?: number
  retryMaxMs?: number
  remindMs?: number
  firstTryMs?: number
}

const unrefTimer = (fn: () => void, ms: number) => {
  const t = setTimeout(fn, ms)
  t.unref()
  return () => clearTimeout(t)
}

export function bootWithRetry(
  read: () => Promise<void>,
  start: () => void,
  o: BootOptions = {},
) {
  const now = o.now ?? Date.now
  const setTimer = o.setTimer ?? unrefTimer
  const remindMs = o.remindMs ?? REMIND_MS
  const retryMaxMs = o.retryMaxMs ?? RETRY_MAX_MS
  const began = now()
  const ready = Promise.withResolvers<void>()
  const firstTry = Promise.withResolvers<void>()
  let up = false
  let failures = 0
  let loggedAt = 0
  let delay = o.retryMs ?? RETRY_MS

  const failed = (e: unknown) => {
    failures++
    if (failures === 1) {
      loggedAt = now()
      console.error('[api] could not read from Convex at start; retrying', e)
    } else if (now() - loggedAt >= remindMs) {
      loggedAt = now()
      console.error(
        `[api] still cannot read from Convex after ${failures} attempts`,
      )
    }
    setTimer(() => void attempt(), delay)
    delay = Math.min(delay * 2, retryMaxMs)
  }

  const attempt = async () => {
    try {
      await read()
    } catch (e) {
      failed(e)
      firstTry.resolve()
      return
    }
    try {
      start()
      up = true
      ready.resolve()
      if (failures)
        console.log(
          `[api] Convex answered after ${failures} failed attempts, ${Math.round((now() - began) / 1000)} s after the start`,
        )
    } catch (e) {
      console.error('[api] could not start', e)
      ready.reject(e)
    }
    firstTry.resolve()
  }

  ready.promise.catch(() => {})
  const stopWaiting = setTimer(firstTry.resolve, o.firstTryMs ?? FIRST_TRY_MS)
  void firstTry.promise.then(stopWaiting)
  void attempt()

  return {
    ready: ready.promise,
    async isUp() {
      if (!up) await firstTry.promise
      return up
    },
  }
}
