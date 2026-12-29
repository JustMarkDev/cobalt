import { createSampleApi } from '@cobaltforge/api'
import { run } from '@cobaltforge/api/domain/convex'
import { sampleTokenStore } from '@cobaltforge/api/sample'
import { exportWorld } from '@cobaltforge/api/seed-export'
import { convexHttpCall } from '@cobaltforge/api/stores/convex-http'
import { AuthStore } from '@cobaltforge/api/auth'
import { devEnv } from './env'

const env = devEnv()
const auth = sampleTokenStore(Date.now(), new AuthStore())
const api = createSampleApi({ now: Date.now, tokens: auth })
const loaded = await run<boolean>(
  convexHttpCall(env.convexUrl, env.signer),
  'mutation',
  'seed:loadSample',
  { world: JSON.stringify(exportWorld(api.domain, auth)) },
  'system',
)
console.log(loaded ? 'Sample data loaded.' : 'There is data already.')
process.exit(0)
