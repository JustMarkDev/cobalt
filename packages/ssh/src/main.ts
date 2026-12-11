import { readFileSync } from 'node:fs'
import { utils } from 'ssh2'
import { httpBackend } from './backend'
import { createSshServer } from './server'

const env = process.env
const base = env.COBALT_URL
const secret = env.SSH_BRIDGE_SECRET
if (!base || !secret || secret.length < 32) {
  console.error(
    'COBALT_URL and SSH_BRIDGE_SECRET (at least 32 characters, the same as the web app has) are required.',
  )
  process.exit(1)
}

const keyText =
  env.SSH_HOST_KEY ??
  (env.SSH_HOST_KEY_FILE ? readFileSync(env.SSH_HOST_KEY_FILE, 'utf8') : null)
let hostKey: string
if (keyText) hostKey = keyText.replace(/\\n/g, '\n')
else {
  console.warn(
    '[ssh] No SSH_HOST_KEY: using a key made now. Clients will see a changed host key each time the server restarts.',
  )
  hostKey = utils.generateKeyPairSync('ed25519').private
}

const port = Number(env.PORT ?? env.SSH_PORT ?? 2222)
createSshServer({
  backend: httpBackend({ base, secret }),
  hostKeys: [hostKey],
  log: (line) => console.log('[ssh]', JSON.stringify(line)),
}).listen(port, '0.0.0.0', () => console.log(`[ssh] listening on ${port}`))
