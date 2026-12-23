import { followDeliveries } from './convex-hooks'
import type { StoreDue } from './store-worker'

export type WorkDue = StoreDue & {
  items: number | null
  provider: number | null
  index: boolean
}

export type Work = {
  key: (next: WorkDue) => unknown
  at: (next: WorkDue, now: number) => number | null
  run: () => Promise<void>
}

const POLL_MS = 30_000
const RECHECK_MAX_MS = 15 * 60_000

export function followWork(
  subscribe: (
    onAnswer: (next: WorkDue) => void,
    onError: () => void,
  ) => unknown,
  work: Array<Work>,
  o: Parameters<typeof followDeliveries>[2] = {},
) {
  const now = o.now ?? Date.now
  const followers = work.map((w) => {
    let answer: (at: number | null) => void = () => {}
    let fail: () => void = () => {}
    let last: string | undefined
    const follower = followDeliveries(
      (onAnswer, onError) => {
        answer = onAnswer
        fail = onError
      },
      w.run,
      { pollMs: POLL_MS, recheckMaxMs: RECHECK_MAX_MS, ...o },
    )
    return {
      answer(next: WorkDue) {
        const key = JSON.stringify(w.key(next))
        if (key === last) return
        last = key
        answer(w.at(next, now()))
      },
      fail() {
        last = undefined
        fail()
      },
      stop: () => follower.stop(),
    }
  })
  subscribe(
    (next) => {
      for (const f of followers) f.answer(next)
    },
    () => {
      for (const f of followers) f.fail()
    },
  )
  return {
    stop() {
      for (const f of followers) f.stop()
    },
  }
}
