import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'
import { bootWithRetry } from './boot'

let errors: ReturnType<typeof spyOn<Console, 'error'>>
let lines: ReturnType<typeof spyOn<Console, 'log'>>
beforeEach(() => {
  errors = spyOn(console, 'error').mockImplementation(() => {})
  lines = spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => {
  errors.mockRestore()
  lines.mockRestore()
})

function clock() {
  let at = 0
  const timers = new Set<{ at: number; fn: () => void }>()
  const delays: Array<number> = []
  return {
    delays,
    now: () => at,
    setTimer(fn: () => void, ms: number) {
      const t = { at: at + ms, fn }
      timers.add(t)
      delays.push(ms)
      return () => void timers.delete(t)
    },
    async advance(ms: number) {
      const end = at + ms
      for (;;) {
        await Bun.sleep(0)
        const next = [...timers].sort((a, b) => a.at - b.at).at(0)
        if (!next || next.at > end) break
        at = next.at
        timers.delete(next)
        next.fn()
      }
      at = end
    },
    get pending() {
      return timers.size
    },
  }
}

const refused = new Error('connection refused')

test('retries with a growing, capped delay and starts exactly once', async () => {
  const c = clock()
  let down = true
  let reads = 0
  let starts = 0
  const boot = bootWithRetry(
    () => {
      reads++
      return down ? Promise.reject(refused) : Promise.resolve()
    },
    () => void starts++,
    c,
  )
  await c.advance(200_000)
  expect(c.delays).toEqual([
    5_000, 1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000, 60_000,
  ])
  expect(starts).toBe(0)
  expect(await boot.isUp()).toBe(false)

  down = false
  await c.advance(60_000)
  await boot.ready
  expect(await boot.isUp()).toBe(true)
  const settled = reads
  await c.advance(24 * 60 * 60_000)
  expect(reads).toBe(settled)
  expect(starts).toBe(1)
  expect(c.pending).toBe(0)
})

test('logs the first failure whole, then a reminder at most every ten minutes, then the recovery', async () => {
  const c = clock()
  let down = true
  const boot = bootWithRetry(
    () => (down ? Promise.reject(refused) : Promise.resolve()),
    () => {},
    c,
  )
  await c.advance(60 * 60_000)
  for (let i = 0; i < 100; i++) expect(await boot.isUp()).toBe(false)
  const [first, ...reminders] = errors.mock.calls
  expect(first).toContain(refused)
  expect(reminders.length).toBeGreaterThanOrEqual(4)
  expect(reminders.length).toBeLessThanOrEqual(6)
  for (const r of reminders) {
    expect(r).toHaveLength(1)
    expect(String(r[0])).not.toContain('\n')
  }
  expect(lines).not.toHaveBeenCalled()

  down = false
  await c.advance(60_000)
  await boot.ready
  expect(lines).toHaveBeenCalledTimes(1)
  expect(errors).toHaveBeenCalledTimes(1 + reminders.length)
})

test('a healthy start is waited for and logs nothing', async () => {
  const c = clock()
  const reading = Promise.withResolvers<void>()
  const boot = bootWithRetry(
    () => reading.promise,
    () => {},
    c,
  )
  const up = boot.isUp()
  reading.resolve()
  expect(await up).toBe(true)
  expect(c.pending).toBe(0)
  expect(errors).not.toHaveBeenCalled()
  expect(lines).not.toHaveBeenCalled()
})

test('a first read that hangs does not hold requests', async () => {
  const c = clock()
  const reading = Promise.withResolvers<void>()
  const boot = bootWithRetry(
    () => reading.promise,
    () => {},
    c,
  )
  const up = boot.isUp()
  await c.advance(5_000)
  expect(await up).toBe(false)
  reading.resolve()
  await boot.ready
  expect(await boot.isUp()).toBe(true)
})

test('a start that throws is not run again', async () => {
  const c = clock()
  let starts = 0
  const boot = bootWithRetry(
    async () => {},
    () => {
      starts++
      throw new Error('bad configuration')
    },
    c,
  )
  await c.advance(10 * 60_000)
  expect(starts).toBe(1)
  expect(await boot.isUp()).toBe(false)
  await expect(boot.ready).rejects.toThrow('bad configuration')
  expect(errors).toHaveBeenCalledTimes(1)
})
