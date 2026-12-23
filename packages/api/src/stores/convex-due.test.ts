import { expect, test } from 'bun:test'
import { followWork } from './convex-due'
import { StoreWorker } from './store-worker'
import { MemoryGitAdmin } from '@cobaltforge/git/admin'
import type { WorkDue } from './convex-due'

const idle: WorkDue = {
  items: null,
  provider: null,
  git: null,
  blob: null,
  lfs: null,
  measure: false,
  index: false,
}

function setup() {
  let t = 1_000_000
  const timers: Array<{ at: number; fn: () => void; live: boolean }> = []
  const polls = new Set<object>()
  let answer: (next: WorkDue) => void = () => {}
  let fail: () => void = () => {}
  const ran = { items: 0, index: 0 }
  const follow = followWork(
    (onAnswer, onError) => {
      answer = onAnswer
      fail = onError
    },
    [
      {
        key: (n) => n.items,
        at: (n) => n.items,
        run: () => {
          ran.items++
          return Promise.resolve()
        },
      },
      {
        key: (n) => n.index,
        at: (n, now) => (n.index ? now + 60_000 : null),
        run: () => {
          ran.index++
          return Promise.resolve()
        },
      },
    ],
    {
      now: () => t,
      setTimer(fn, ms) {
        const timer = { at: t + ms, fn, live: true }
        timers.push(timer)
        return () => (timer.live = false)
      },
      every: () => {
        const poll = {}
        polls.add(poll)
        return () => polls.delete(poll)
      },
    },
  )
  return {
    ran,
    follow,
    polls,
    answer: (next: Partial<WorkDue>) => answer({ ...idle, ...next }),
    fail: () => fail(),
    now: () => t,
    async advance(ms: number) {
      t += ms
      for (const x of timers.slice())
        if (x.live && x.at <= t) {
          x.live = false
          x.fn()
        }
      for (let i = 0; i < 5; i++) await Promise.resolve()
    },
  }
}

test('nothing to do means one look an hour, not a poll', async () => {
  const s = setup()
  expect(s.polls.size).toBe(2)
  s.answer({})
  expect(s.polls.size).toBe(0)
  await s.advance(59 * 60_000)
  expect(s.ran).toEqual({ items: 0, index: 0 })
  await s.advance(60_000)
  expect(s.ran).toEqual({ items: 1, index: 1 })
})

test('each kind of work runs when its own time comes', async () => {
  const s = setup()
  s.answer({ items: s.now() + 5_000 })
  await s.advance(5_000)
  expect(s.ran).toEqual({ items: 1, index: 0 })
})

test('news about other work does not push a waiting one back', async () => {
  const s = setup()
  s.answer({ index: true })
  await s.advance(40_000)
  s.answer({ index: true, items: s.now() + 600_000 })
  await s.advance(20_000)
  expect(s.ran.index).toBe(1)
})

test('while the subscription fails it polls, and the same answer resumes it', () => {
  const s = setup()
  s.answer({})
  s.fail()
  expect(s.polls.size).toBe(2)
  s.answer({})
  expect(s.polls.size).toBe(0)
  s.follow.stop()
})

test('the store worker waits only for what it can do', () => {
  const call = () => Promise.resolve(null)
  const next = { ...idle, git: 5, measure: true }
  expect(new StoreWorker({ call, secret: 'x' }).dueAt(next, 100)).toBeNull()
  const git = new MemoryGitAdmin()
  const worker = new StoreWorker({ call, secret: 'x', git })
  expect(worker.dueAt(next, 100)).toBe(5)
  expect(worker.dueAt({ ...next, git: null }, 100)).toBe(60_100)
})
