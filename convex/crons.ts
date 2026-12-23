import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'

const crons = cronJobs()

crons.interval('sweep api stores', { hours: 3 }, internal.apiStores.sweep, {})

crons.interval('sweep tokens', { hours: 6 }, internal.forge.tokens.sweep, {})
crons.interval(
  'requeue runner jobs',
  { minutes: 30 },
  internal.forge.pipelines.sweepLeases,
  {},
)
crons.interval('sweep oauth', { hours: 6 }, internal.forge.oauth.sweep, {})
crons.interval('sweep mail', { hours: 6 }, internal.mail.sweep, {})
crons.interval('sweep audit log', { hours: 24 }, internal.forge.audit.sweep, {})
crons.interval(
  'sweep operations',
  { hours: 6 },
  internal.forge.operations.sweep,
  {},
)

crons.interval('sweep health', { hours: 6 }, internal.forge.health.sweep, {})
crons.interval(
  'seed tallies',
  { hours: 6 },
  internal.forge.health.startSeed,
  {},
)

crons.interval(
  'purge deleted accounts',
  { hours: 6 },
  internal.deletion.purgeDue,
  {},
)

crons.interval('send analytics', { hours: 1 }, internal.analytics.send, {})

export default crons
