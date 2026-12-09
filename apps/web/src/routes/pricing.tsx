import * as React from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { CheckIcon } from '@phosphor-icons/react'
import { cn } from 'cn'
import { CheckoutButton, useEurope } from '~/components/forge/checkout-button'
import { Button, buttonVariants } from '~/components/ui/button'
import { SUPPORT_EMAIL } from '~/lib/site'
import { Segmented } from '~/components/ui/tabs'
import {
  PRIVATE_ON_FREE,
  bullets,
  enterpriseBullets,
  freeLimits,
  limitRows,
  megabytes,
  money,
  pro,
  rate,
  size,
  team10,
  team5,
} from '~/lib/pricing'

export const Route = createFileRoute('/pricing')({
  head: () => ({ meta: [{ title: 'Pricing · cobalt' }] }),
  component: Pricing,
})

const reasons: Array<[string, string]> = [
  [
    'We do not resell compute or tokens',
    'There are no CI minutes or AI credits in these plans, and none to run out of. Run your pipelines on any runner and your agents on any model, and pay those providers directly, without our markup on top.',
  ],
  [
    'Agents work here the way people do',
    'An agent signs in, takes a seat, opens changes and waits for the same approvals and policies as everyone else. The CLI, the MCP server and the agent skill come with every plan, Free included.',
  ],
  [
    'Your history always lives somewhere else too',
    'Every plan mirrors to as many hosts as you like, with no limit. If you leave, or we go away, a full copy of every repository is already on GitHub, GitLab or wherever you chose.',
  ],
]

const questions: Array<[string, string]> = [
  [
    'Can I keep private repositories on Free?',
    `Yes, on your own account, for as long as cobalt is in public beta and everything fits in ${size(freeLimits.storageGb)}. An organization needs Team 5× or Team 10× for private repositories; on Free it can host public ones.`,
  ],
  [
    'Who needs a seat?',
    'Everyone who belongs to an organization on Team 5× or Team 10×, people and agents alike. You choose how many seats to buy. Each seat adds to the organization’s storage and transfer, on top of the plan’s base amount, and the whole organization shares them.',
  ],
  [
    'Team 5× or Team 10×?',
    `Pick Team 10× when your repositories are large, when you push big files, or when your agents and scripts make a lot of API calls. It allows ${size(team10.limits.repoGb)} repositories, ${megabytes(team10.limits.objectMb)} Git objects and ${rate(team10.limits.apiRate)} the API rate limits. Team 5× is for most teams.`,
  ],
  [
    'Is Git LFS supported?',
    'Yes, on every plan. Each repository has an LFS allowance and a largest file, both in the table above. LFS storage counts toward the account’s storage, and downloads count as transfer.',
  ],
  [
    'What counts as transfer?',
    'Data leaving cobalt: clones, fetches, LFS downloads and mirror pushes. Release downloads do not count.',
  ],
  [
    'What happens if I go over?',
    'On Free, pushes pause until you make room; nothing is deleted. On a paid plan the account is never paused. A single push that is past your plan’s repository, Git object or LFS file size is refused with a message that says which limit it hit.',
  ],
  [
    'Which currency will I pay in?',
    'Euros in Europe, at the same number as in dollars, and dollars everywhere else. Prices exclude tax.',
  ],
  [
    'What happens if I stop paying?',
    'You move to Free. Your history stays readable, cloneable and exportable for 90 days, and we tell you before anything is deleted. Mirrors on other hosts keep their copy.',
  ],
]

const columns = ['Free', 'Pro', 'Team 5×', 'Team 10×']

function Pricing() {
  const [tier, setTier] = React.useState<'team' | 'business'>('team')
  const currency = useEurope() ? '€' : '$'
  const team = tier === 'team' ? team5 : team10
  return (
    <div className="space-y-24">
      <header className="mx-auto max-w-2xl space-y-4 text-center">
        <h1 className="text-4xl font-semibold tracking-tight text-balance">
          Start free. Pay as your code and your team grow.
        </h1>
        <p className="text-balance text-muted-foreground">
          Private repositories are free during the public beta. Paid plans add
          room and higher API rate limits.
        </p>
      </header>

      <section className="-mt-12 grid grid-cols-1 gap-x-5 gap-y-5 md:grid-cols-2 xl:grid-cols-4">
        <PlanCard
          name="Free"
          price={`${currency}0`}
          unit="per month"
          blurb="For public projects and trying cobalt."
          items={bullets(
            freeLimits,
            { storageGb: 0, transferGb: 0, pushGb: 0 },
            {
              privateRepos: PRIVATE_ON_FREE,
            },
          )}
          action={
            <Button
              size="lg"
              variant="outline"
              className="w-full"
              render={<Link to="/sign-up" />}
              nativeButton={false}
            >
              Create account
            </Button>
          }
        />
        <PlanCard
          name="Pro"
          featured
          price={money(pro.monthly, currency)}
          unit="per month"
          blurb="For individuals with private work."
          items={bullets(pro.limits, pro.seat, {
            privateRepos: 'Private repositories',
          })}
          action={
            <CheckoutButton plan={pro.id} variant="brand">
              Start with Pro
            </CheckoutButton>
          }
        />
        <PlanCard
          name="Team"
          price={money(team.monthly, currency)}
          unit="per seat / month"
          blurb="For organizations, billed per seat."
          switcher={
            <Segmented
              label="How much room a seat has"
              value={tier}
              onChange={setTier}
              options={[
                ['team', '5×'],
                ['business', '10×'],
              ]}
            />
          }
          items={bullets(team.limits, team.seat, {
            privateRepos: 'Private repositories',
          })}
          action={
            <Button
              size="lg"
              variant="outline"
              className="w-full"
              render={
                <Link
                  to="/organizations/new"
                  search={{ plan: tier, seats: 3 }}
                />
              }
              nativeButton={false}
            >
              Start a team
            </Button>
          }
        />
        <PlanCard
          name="Enterprise"
          price="Custom"
          blurb="Custom terms and invoicing."
          items={enterpriseBullets()}
          action={
            <a
              href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('cobalt Enterprise')}`}
              className={buttonVariants({
                variant: 'outline',
                size: 'lg',
                className: 'w-full',
              })}
            >
              Email us
            </a>
          }
        />
      </section>

      <section className="-mt-8 space-y-5">
        <h2 className="text-2xl font-semibold tracking-tight">Plan limits</h2>
        <div
          role="region"
          aria-label="Plan limits"
          tabIndex={0}
          className="surface overflow-x-auto rounded-2xl border bg-card focus-ring"
        >
          <table className="w-full min-w-[40rem] table-fixed border-collapse text-left text-sm">
            <caption className="sr-only">What each plan allows</caption>
            <thead>
              <tr className="border-b">
                <th
                  scope="col"
                  className="p-4 font-medium text-muted-foreground"
                >
                  Limit
                </th>
                {columns.map((c) => (
                  <th key={c} scope="col" className="p-4 font-semibold">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {limitRows().map(([label, cells]) => (
                <tr key={label}>
                  <th
                    scope="row"
                    className="p-4 font-normal text-muted-foreground"
                  >
                    {label}
                  </th>
                  {cells.map((c, i) => (
                    <td key={columns[i]} className="p-4 tabular-nums">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-muted-foreground">
          Prices are in {currency === '€' ? 'euros' : 'US dollars'}. Checkout
          shows the final price, the seats and the tax before you pay.
        </p>
      </section>

      <section className="grid grid-cols-1 gap-x-10 gap-y-8 md:grid-cols-3">
        <h2 className="text-2xl font-semibold tracking-tight md:col-span-3">
          What the price pays for
        </h2>
        {reasons.map(([title, body]) => (
          <div key={title} className="space-y-2">
            <h3 className="font-medium">{title}</h3>
            <p className="text-sm text-muted-foreground">{body}</p>
          </div>
        ))}
      </section>

      <section className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <h2 className="text-2xl font-semibold tracking-tight">Questions</h2>
        <div className="surface divide-y overflow-hidden rounded-2xl border bg-card lg:col-span-2">
          {questions.map(([q, a]) => (
            <details key={q} className="group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                {q}
                <span
                  aria-hidden
                  className="text-muted-foreground transition-transform group-open:rotate-45 motion-reduce:transition-none"
                >
                  +
                </span>
              </summary>
              <p className="mt-3 max-w-[65ch] text-sm text-muted-foreground">
                {a}
              </p>
            </details>
          ))}
        </div>
      </section>
    </div>
  )
}

// A plan is nine rows of the page's grid (name, price, blurb, button, five
// limits), so the same row sits at the same height in every card, whatever
// wraps or is missing in another one.
function PlanCard({
  name,
  price,
  unit,
  blurb,
  items,
  action,
  switcher,
  featured,
}: {
  name: string
  price: string
  unit?: string
  blurb: string
  items: Array<string>
  action: React.ReactNode
  switcher?: React.ReactNode
  featured?: boolean
}) {
  return (
    <article
      className={cn(
        'surface row-span-9 grid grid-rows-subgrid gap-y-0 rounded-2xl bg-card',
        featured
          ? 'border-2 border-brand-ink p-[calc(1.5rem-1px)] dark:border-brand/45'
          : 'border p-6',
      )}
    >
      <div className="flex h-9 items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{name}</h2>
        {switcher}
      </div>
      <p className="flex items-baseline gap-x-2 pt-4">
        <span className="text-4xl font-semibold tracking-tight tabular-nums">
          {price}
        </span>
        {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
      </p>
      <p className="pt-2 pb-6 text-sm text-muted-foreground">{blurb}</p>
      <div className="pb-6">{action}</div>
      {items.map((x, i) => (
        <p
          key={x}
          className={cn(
            'flex items-start gap-2.5 py-2.5 text-sm',
            i === 0 ? 'border-t pt-5' : '',
          )}
        >
          <CheckIcon
            aria-hidden
            weight="bold"
            className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
          />
          {x}
        </p>
      ))}
    </article>
  )
}
