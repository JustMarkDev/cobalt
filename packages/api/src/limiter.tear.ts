import { assert, choice, host, test } from '@anomaly/tear/mbt'
import type { Choice } from '@anomaly/tear/mbt'
import { Limiter, MemoryLimitStore } from './limiter'
import type { Policy } from './limiter'

const policy: Policy = { limit: 10, windowMs: 10_000 }

type Act = { op: 'check'; cost: number }
type Reply = { allowed: boolean; remaining: number; resetSeconds: number }
type Snap = { nowMs: number }

type App = { limiter: Limiter; clock: { t: number } }

const limiter = host<App, Act, Reply, Snap>({
  open: () => {
    const clock = { t: 0 }
    return {
      limiter: new Limiter(new MemoryLimitStore(), { now: () => clock.t }),
      clock,
    }
  },
  act: (app, a) => app.limiter.check('repo', policy, a.cost),
  observe: (app) => ({ nowMs: app.clock.t }),
})

export default test<Act, { used: number }, { limiter: typeof limiter }>({
  id: 'limiter-leases',
  maxSteps: 10,
  concurrency: 2,
  hosts: { limiter },
  state: () => ({ used: 0 }),
  choices(): Array<Choice<Act>> {
    return [
      choice<Act>({ op: 'check', cost: 1 }, 3),
      choice<Act>({ op: 'check', cost: 3 }, 2),
    ]
  },
  act(w, a) {
    w.hosts.limiter.send(a)
  },
  reply(w, sent, reply) {
    const r = reply as Reply
    const cost = sent.action.cost
    if (r.allowed) {
      assert(
        w.state.used + cost <= policy.limit,
        'within-limit',
        `granted ${cost} after ${w.state.used} of ${policy.limit}`,
      )
      w.state.used += cost
      return
    }
    assert(
      w.state.used + cost > policy.limit,
      'refused-only-when-full',
      `refused ${cost} after only ${w.state.used} of ${policy.limit}`,
    )
  },
  check(w) {
    assert(
      w.state.used <= policy.limit,
      'used-never-exceeds-limit',
      `${w.state.used} of ${policy.limit} used`,
    )
  },
})
