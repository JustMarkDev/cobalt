import { planLimits, seatPool } from '@cobaltforge/api/plans'
import type { PaidPlanId, PlanLimits, Pool } from '@cobaltforge/api/plans'

export type { PaidPlanId, PlanId } from '@cobaltforge/api/plans'

export type Limits = PlanLimits

export type Plan = {
  id: PaidPlanId
  name: string
  // What one seat (or the one person on Pro) costs a month.
  monthly: number
  perSeat: boolean
  limits: Limits
  // Added once for every seat.
  seat: Pool
}

export const freeLimits = planLimits.free

export const pro: Plan = {
  id: 'solo',
  name: 'Pro',
  monthly: 20,
  perSeat: false,
  limits: planLimits.solo,
  seat: seatPool.solo,
}

// The stored ids are `team` and `business`; the plans are Team 5x and Team 10x.
export const team5: Plan = {
  id: 'team',
  name: 'Team 5×',
  monthly: 40,
  perSeat: true,
  limits: planLimits.team,
  seat: seatPool.team,
}

export const team10: Plan = {
  id: 'business',
  name: 'Team 10×',
  monthly: 80,
  perSeat: true,
  limits: planLimits.business,
  seat: seatPool.business,
}

export const personalPlans: Array<Plan> = [pro]
export const organizationPlans: Array<Plan> = [team5, team10]
export const plans: Array<Plan> = [...personalPlans, ...organizationPlans]

// Enterprise is by contract, so its numbers are a starting point, not a limit.
export const enterprise = {
  repoGb: 100,
  lfsGb: 1_000,
  storage: { storageGb: 5_000, perSeatGb: 250 },
  apiRate: 20,
}

export const planName = (id: PaidPlanId | 'free'): string =>
  id === 'free' ? 'Free' : (plans.find((p) => p.id === id)?.name ?? id)

export function money(n: number, currency: '$' | '€'): string {
  const v = Number.isInteger(n) ? n.toLocaleString('en-US') : n.toFixed(2)
  return `${currency}${v}`
}

// Sizes are decimal, as the limits are: 1 GB is a billion bytes.
export function size(gb: number): string {
  if (gb >= 1000) return `${+(gb / 1000).toFixed(1)} TB`
  return gb < 1 ? `${Math.round(gb * 1000)} MB` : `${+gb.toFixed(1)} GB`
}

export const megabytes = (mb: number): string => size(mb / 1000)

// A pool as the page says it: "50 GB + 10 GB per seat".
export function pool(base: number, seat: number): string {
  return seat > 0 ? `${size(base)} + ${size(seat)} per seat` : size(base)
}

export const rate = (x: number): string => `${x}×`

// The lines on a plan's card, in the order they appear on every card.
export function bullets(
  l: Limits,
  seat: Pool,
  opts: { privateRepos: string },
): Array<string> {
  return [
    opts.privateRepos,
    `${size(l.repoGb)} per repository`,
    `${size(l.lfsGb)} LFS per repository`,
    `${pool(l.storageGb, seat.storageGb)} storage`,
    l.apiRate === 1
      ? 'Standard API rate limits'
      : `${rate(l.apiRate)} API rate limits`,
  ]
}

export const enterpriseBullets = (): Array<string> => [
  'Private repositories',
  `${size(enterprise.repoGb)} per repository`,
  `${size(enterprise.lfsGb)} LFS per repository`,
  `${pool(enterprise.storage.storageGb, enterprise.storage.perSeatGb)} storage`,
  `${rate(enterprise.apiRate)} API rate limits`,
]

export const PRIVATE_ON_FREE = 'Private repositories free during the beta'

// The Plan limits table: one row per limit, one cell per plan.
export function limitRows(): Array<[string, Array<string>]> {
  const cols = [
    { l: planLimits.free, s: seatPool.free },
    { l: pro.limits, s: pro.seat },
    { l: team5.limits, s: team5.seat },
    { l: team10.limits, s: team10.seat },
  ]
  const row = (f: (l: Limits, s: Pool) => string) =>
    cols.map(({ l, s }) => f(l, s))
  return [
    ['Private repositories', ['Free during the beta', 'Yes', 'Yes', 'Yes']],
    ['Repository size', row((l) => size(l.repoGb))],
    ['Largest Git object', row((l) => megabytes(l.objectMb))],
    ['LFS storage per repository', row((l) => size(l.lfsGb))],
    ['Largest LFS file', row((l) => megabytes(l.lfsFileMb))],
    ['Account storage', row((l, s) => pool(l.storageGb, s.storageGb))],
    [
      'Monthly outbound transfer',
      row((l, s) => pool(l.transferGb, s.transferGb)),
    ],
    ['Monthly push', row((l, s) => pool(l.pushGb, s.pushGb))],
    ['API rate limits', row((l) => rate(l.apiRate))],
  ]
}
